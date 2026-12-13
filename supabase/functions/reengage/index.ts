// reengage — ежедневный обход пользователей: находит заброшенную привычку и
// зовёт вернуться. Вызывается кроном (см. supabase/reengagement.sql).
//
// Порядок проверок выбран так, чтобы дорогие шаги (анализ привычек, запрос к
// AI) выполнялись только для тех, кому пуш реально можно отправить.
//
// Вторая ветка — «первое дело» (push_log.type = 'first_habit'): для тех, у кого
// есть привычки, но нет ни одной отметки. Правила — в _shared/firstHabit.ts.
// Вариант «обновление» для старых аккаунтов включается секретом
// FIRST_HABIT_UPDATE=1 (после выхода релиза в App Store); по умолчанию выключен.
//
// dry_run: { "dry_run": true, "user_id": "…", "lang"?: "ru" | "kk" | "en" } с тем
// же секретом — проходит те же проверки для одного пользователя (без окна
// отправки), считает текст и возвращает его. Ничего не отправляет и не пишет:
// ни в push_log, ни в кэш AI-текстов. lang — проверить тексты на другом языке.
// Для пользователя без отметок dry_run идёт по ветке «первое дело» и
// показывает текст варианта, даже если отправка сейчас не прошла бы.

import { admin, sendPush, checkSecret, json } from '../_shared/push.ts'
import { dict, fill, langOf, plural } from '../_shared/i18n.ts'
import { canSend, logPush, unlogPush } from '../_shared/limits.ts'
import { hasAnyCompletion, planFirstHabit, type FirstHabitPlan } from '../_shared/firstHabit.ts'

// Часовой пояс пользователей. Пока один для всех — см. ТЗ.
const TZ_OFFSET_HOURS = 5
// Окно отправки по местному времени.
const HOUR_FROM = 10
const HOUR_TO = 21
// Ограничения частоты.
const MIN_DAYS_BETWEEN = 4
const PAUSE_DAYS_AFTER_IGNORED = 14
// Признаки заброшенной привычки.
const MIN_HABIT_AGE_DAYS = 3
const MIN_IDLE_DAYS = 3
const MIN_PAST_COMPLETIONS = 2

const DAY_MS = 86_400_000

// «Первое дело» для аккаунтов старше 7 дней — только после релиза.
const FIRST_HABIT_UPDATE = Deno.env.get('FIRST_HABIT_UPDATE') === '1'

const HABIT_COLUMNS = 'id, name, duration, context, completed_dates, created_at'

type Habit = {
  id: string
  name: string
  duration: number | null
  context: string | null
  completed_dates: string[] | null
  created_at: string
}

const daysBetween = (a: Date, b: Date) => Math.floor((a.getTime() - b.getTime()) / DAY_MS)

// Местная дата пользователя в виде YYYY-MM-DD.
function localDate(now: Date) {
  return new Date(now.getTime() + TZ_OFFSET_HOURS * 3600_000).toISOString().split('T')[0]
}

function localHour(now: Date) {
  return new Date(now.getTime() + TZ_OFFSET_HOURS * 3600_000).getUTCHours()
}

// Самая длинная серия подряд идущих дней за всю историю привычки.
// В колонке streak лежит ТЕКУЩАЯ серия, а у заброшенной привычки она уже 0 —
// поэтому «лучший streak» считаем здесь.
function bestStreak(dates: string[]): number {
  if (!dates.length) return 0
  const sorted = [...new Set(dates)].sort()
  let best = 1
  let run = 1
  for (let i = 1; i < sorted.length; i++) {
    const prev = new Date(sorted[i - 1] + 'T00:00:00Z')
    const cur = new Date(sorted[i] + 'T00:00:00Z')
    if (daysBetween(cur, prev) === 1) {
      run++
      if (run > best) best = run
    } else {
      run = 1
    }
  }
  return best
}

// Уменьшенная планка: половина от обычной, но не меньше двух минут.
const halfDuration = (d: number | null) => Math.max(2, Math.floor((d || 5) / 2))

function fallbackText(lang: string, name: string, idleDays: number, minutes: number) {
  const d = dict(lang)
  return fill(d.reengageFallback, {
    habit: name,
    days: idleDays,
    dayWord: plural(idleDays, d.dayWord),
    minutes,
    minuteWord: plural(minutes, d.minuteWord),
  })
}

type Pick = { habit: Habit; idleDays: number; best: number }

// ── «Первое дело» ───────────────────────────────────────────────────────────

const FIRST_HABIT_KEYS = { first: 'firstHabit1', second: 'firstHabit2', update: 'firstHabitUpdate' } as const
const FIRST_HABIT_CHECK_KEYS = {
  first: 'firstHabit1Check',
  second: 'firstHabit2Check',
  update: 'firstHabitUpdateCheck',
} as const

function firstHabitText(lang: string, plan: FirstHabitPlan): string {
  const d = dict(lang)
  const keys = plan.checkbox ? FIRST_HABIT_CHECK_KEYS : FIRST_HABIT_KEYS
  return fill(d[keys[plan.variant || 'first']], {
    habit: plan.habit?.name || d.habitFallback,
    minutes: plan.minutes,
    minuteWord: plural(plan.minutes, d.minuteWordNom),
  })
}

// Привычка с таймером — тот же формат, что у reengage: и старые версии
// приложения откроют таймер на нужной привычке с нужными минутами.
// Галочка — screen 'home': таймер не нужен; старые версии такой экран не знают
// и просто открывают приложение.
function firstHabitPayload(plan: FirstHabitPlan, pushId: string | null) {
  const base = { habit_id: plan.habit?.id, push_id: pushId, push_type: 'first_habit' }
  return plan.checkbox ? { screen: 'home', ...base } : { screen: 'reengage', minutes: plan.minutes, ...base }
}

// Дата регистрации и прошлые пуши «первое дело» — всё, что нужно правилу
// сверх привычек.
async function firstHabitPlan(db: ReturnType<typeof admin>, userId: string, habits: Habit[], now: Date) {
  const [{ data: profile }, { data: log }] = await Promise.all([
    db.from('profiles').select('created_at').eq('id', userId).maybeSingle(),
    db.from('push_log').select('sent_at').eq('user_id', userId).eq('type', 'first_habit'),
  ])
  return planFirstHabit({
    habits,
    accountCreatedAt: profile?.created_at || null,
    sentAt: (log || []).map((r: { sent_at: string }) => r.sent_at),
    now,
    updateEnabled: FIRST_HABIT_UPDATE,
  })
}

// Привычки, к которым давно не возвращались: не новые, были выполнены хотя бы
// дважды и простаивают не меньше MIN_IDLE_DAYS дней.
function abandoned(habits: Habit[], now: Date, today: string): Pick[] {
  return habits
    .map((h) => {
      const dates = (h.completed_dates || []).filter(Boolean).sort()
      if (dates.length < MIN_PAST_COMPLETIONS) return null
      if (daysBetween(now, new Date(h.created_at)) < MIN_HABIT_AGE_DAYS) return null
      const last = new Date(dates[dates.length - 1] + 'T00:00:00Z')
      const idleDays = daysBetween(new Date(today + 'T00:00:00Z'), last)
      if (idleDays < MIN_IDLE_DAYS) return null
      return { habit: h, idleDays, best: bestStreak(dates) }
    })
    .filter(Boolean) as Pick[]
}

async function aiText(ctx: {
  lang: string
  name: string
  idleDays: number
  best: number
  minutes: number
  reflection: string | null
}): Promise<string | null> {
  const key = Deno.env.get('ANTHROPIC_API_KEY')
  if (!key) return null

  const system = [
    'Ты пишешь короткое уведомление человеку, который сделал перерыв в привычке.',
    'Ты друг, а не надзиратель. НИКОГДА не упрекай и не стыди.',
    'Не используй слова «забросил», «пропустил», «не смог», «сдался», «лень», «опять».',
    'Пол человека неизвестен: не используй по отношению к нему глаголы прошедшего времени и прилагательные с родом («сделал», «вернулся», «готов»). Пиши нейтрально: подлежащее — дело, день, привычка («пауза была долгой», «вернуться можно с пяти минут»).',
    'Признай, что перерыв — это нормально, без драмы и без пафоса.',
    'Главная мысль: возвращение после перерыва — это и есть дисциплина. Дисциплина — не сила воли, а маленькое дело каждый день.',
    'Слово «дисциплина» можно использовать, но не обязательно. Из метафор допустимы только «маховик» и «маленькие дела».',
    'Предложи вернуться с уменьшенной планкой — ровно столько минут, сколько указано.',
    'Максимум 2 коротких предложения, до 120 символов.',
    `Пиши ${dict(ctx.lang).promptLang}, на «ты», без восклицательных знаков, без эмодзи.`,
    `Хороший пример: «${dict(ctx.lang).promptExample}»`,
    'Плохой пример: «Ты пропустил 3 дня! Не сдавайся!»',
    'В ответе — только текст уведомления, без кавычек и пояснений.',
  ].join(' ')

  const user = [
    `Привычка: ${ctx.name}`,
    `Дней без выполнения: ${ctx.idleDays}`,
    `Лучшая серия в прошлом: ${ctx.best} дней`,
    `Предложить длительность: ${ctx.minutes} минут`,
    ctx.reflection ? `Из недавней рефлексии: ${ctx.reflection}` : null,
  ]
    .filter(Boolean)
    .join('\n')

  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 120,
        system,
        messages: [{ role: 'user', content: user }],
      }),
    })
    if (!res.ok) {
      console.error('anthropic error', res.status, await res.text())
      return null
    }
    const data = await res.json()
    const text = (data?.content?.[0]?.text || '').trim().replace(/^["«]|["»]$/g, '')
    // Слишком длинный ответ обрезать нельзя — оборвётся на полуслове, поэтому
    // просто уходим на заготовленный текст.
    if (!text || text.length > 120) return null
    return text
  } catch (e) {
    console.error('anthropic request failed', e)
    return null
  }
}

// Согласие на передачу данных в Anthropic (App Store 5.1.1(i)/5.1.2(i)).
// Без него название привычки и текст рефлексии в AI не уходят — пуш получает
// заготовленный текст. При ошибке чтения считаем, что согласия нет: лучше
// отправить шаблон, чем данные без разрешения.
async function hasAiConsent(db: ReturnType<typeof admin>, userId: string): Promise<boolean> {
  const { data, error } = await db
    .from('profiles')
    .select('ai_consent_at')
    .eq('id', userId)
    .maybeSingle()
  if (error) {
    console.error('ai consent read failed', error)
    return false
  }
  return Boolean(data?.ai_consent_at)
}

// Текст от AI кэшируется на сутки: за день на пользователя допускается не
// больше одной генерации. Ошибка кэша не должна ронять отправку — при сбое
// просто сгенерируем заново.
async function cachedAiText(
  db: ReturnType<typeof admin>,
  userId: string,
  lang: string,
  ctx: Parameters<typeof aiText>[0],
): Promise<string | null> {
  const since = new Date(Date.now() - DAY_MS).toISOString()
  try {
    const { data } = await db
      .from('notification_cache')
      .select('text, lang')
      .eq('user_id', userId)
      .eq('type', 'reengage')
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(1)
    // Язык мог смениться со вчера — тогда кэш не подходит.
    if (data?.[0]?.text && data[0].lang === lang) return data[0].text
  } catch (e) {
    console.error('notification_cache read failed', e)
  }

  const text = await aiText(ctx)
  if (!text) return null

  try {
    await db.from('notification_cache').insert({ user_id: userId, type: 'reengage', lang, text })
  } catch (e) {
    console.error('notification_cache write failed', e)
  }
  return text
}

// Проверка текста для одного пользователя. Те же шаги, что в обходе, но
// причины пропуска собираются в would_skip, а текст считается всё равно —
// чтобы его можно было прочитать. Если заброшенных привычек нет, для примера
// берётся привычка с самым долгим простоем.
async function dryRun(db: ReturnType<typeof admin>, now: Date, userId: string, langOverride?: string) {
  const hour = localHour(now)
  const today = localDate(now)
  const wouldSkip: string[] = []
  if (hour < HOUR_FROM || hour >= HOUR_TO) wouldSkip.push('outside_window')

  const dayStart = new Date(Date.parse(today + 'T00:00:00Z') - TZ_OFFSET_HOURS * 3600_000)
  const { count: opens } = await db
    .from('login_events')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .gte('created_at', dayStart.toISOString())
  if (opens && opens > 0) wouldSkip.push('opened_today')

  const { data: habits } = await db.from('habits').select(HABIT_COLUMNS).eq('user_id', userId)
  const all = (habits || []) as Habit[]

  if (!hasAnyCompletion(all)) {
    const decision = await canSend(db, userId, 'first_habit', dayStart.toISOString())
    if (!decision.allow) wouldSkip.push(decision.reason)
    const plan = await firstHabitPlan(db, userId, all, now)
    if (plan.skip) wouldSkip.push(plan.skip)
    const lang = langOverride || (await langOf(db, userId))
    return json({
      ok: true,
      dry_run: true,
      branch: 'first_habit',
      user_id: userId,
      lang,
      would_send: wouldSkip.length === 0,
      would_skip: wouldSkip,
      variant: plan.variant,
      update_enabled: FIRST_HABIT_UPDATE,
      habit: plan.habit?.name || null,
      habit_id: plan.habit?.id || null,
      checkbox: plan.checkbox,
      minutes: plan.minutes,
      text: plan.habit ? firstHabitText(lang, plan) : null,
      payload: plan.habit ? firstHabitPayload(plan, null) : null,
    })
  }

  const decision = await canSend(db, userId, 'reengage', dayStart.toISOString())
  if (!decision.allow) wouldSkip.push(decision.reason)

  const { data: log } = await db
    .from('push_log')
    .select('sent_at, opened')
    .eq('user_id', userId)
    .eq('type', 'reengage')
    .order('sent_at', { ascending: false })
    .limit(2)
  const history = log || []
  if (history.length) {
    const sinceLast = daysBetween(now, new Date(history[0].sent_at))
    if (sinceLast < MIN_DAYS_BETWEEN) wouldSkip.push('too_soon')
    else if (history.length === 2 && !history[0].opened && !history[1].opened && sinceLast < PAUSE_DAYS_AFTER_IGNORED) {
      wouldSkip.push('ignored_pause')
    }
  }

  const candidates = abandoned(all, now, today)
  let pick: Pick | null = null
  if (candidates.length) {
    candidates.sort((a, b) => b.best - a.best)
    pick = candidates[0]
  } else {
    wouldSkip.push('no_abandoned_habits')
    // Пример для проверки текста: самый долгий простой (с последней отметки
    // или с создания привычки), но не меньше MIN_IDLE_DAYS.
    const sample = all
      .map((h) => {
        const dates = (h.completed_dates || []).filter(Boolean).sort()
        const from = dates.length ? new Date(dates[dates.length - 1] + 'T00:00:00Z') : new Date(h.created_at)
        const idle = daysBetween(new Date(today + 'T00:00:00Z'), from)
        return { habit: h, idleDays: Math.max(MIN_IDLE_DAYS, idle), best: bestStreak(dates) }
      })
      .sort((a, b) => b.idleDays - a.idleDays)
    pick = sample[0] || null
  }
  if (!pick) return json({ ok: true, dry_run: true, user_id: userId, would_send: false, would_skip: [...wouldSkip, 'no_habits'] })

  const lang = langOverride || (await langOf(db, userId))
  const minutes = halfDuration(pick.habit.duration)
  const fallback = fallbackText(lang, pick.habit.name, pick.idleDays, minutes)
  let ai: string | null = null
  const consent = await hasAiConsent(db, userId)
  if (consent) {
    const weekAgo = new Date(now.getTime() - 7 * DAY_MS).toISOString().split('T')[0]
    const { data: refl } = await db
      .from('reflections')
      .select('note, date')
      .eq('user_id', userId)
      .gte('date', weekAgo)
      .order('date', { ascending: false })
      .limit(1)
    // Без кэша: dry_run ничего не пишет и всегда показывает свежий текст.
    ai = await aiText({
      lang,
      name: pick.habit.name,
      idleDays: pick.idleDays,
      best: pick.best,
      minutes,
      reflection: refl?.[0]?.note || null,
    })
  }

  return json({
    ok: true,
    dry_run: true,
    branch: 'reengage',
    user_id: userId,
    lang,
    would_send: wouldSkip.length === 0,
    would_skip: wouldSkip,
    habit: pick.habit.name,
    idle_days: pick.idleDays,
    minutes,
    ai_consent: consent,
    text: ai || fallback,
    source: ai ? 'ai' : 'fallback',
    fallback,
  })
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  if (!checkSecret(req)) return json({ error: 'forbidden' }, 403)

  const now = new Date()
  const params = await req.json().catch(() => ({}))
  if (params?.dry_run) {
    if (!params.user_id) return json({ error: 'user_id required' }, 400)
    try {
      return await dryRun(admin(), now, String(params.user_id), params.lang ? String(params.lang) : undefined)
    } catch (e) {
      return json({ error: String((e as Error)?.message || e) }, 500)
    }
  }

  const hour = localHour(now)
  if (hour < HOUR_FROM || hour >= HOUR_TO) {
    return json({ skipped: 'outside_window', local_hour: hour })
  }

  const db = admin()
  const today = localDate(now)
  // noConsent — пуши, отправленные с шаблонным текстом из-за отсутствия согласия
  // на AI. Это не пропуск: уведомление всё равно уходит.
  // firstHabit — сколько из sent ушло по ветке «первое дело».
  const stats = { checked: 0, sent: 0, firstHabit: 0, noConsent: 0, skipped: {} as Record<string, number> }
  const skip = (reason: string) => {
    stats.skipped[reason] = (stats.skipped[reason] || 0) + 1
  }

  // Без зарегистрированного устройства слать некуда — с них и начинаем.
  const { data: tokenRows, error: tokenErr } = await db.from('device_tokens').select('user_id')
  if (tokenErr) return json({ error: tokenErr.message }, 500)
  const userIds = [...new Set((tokenRows || []).map((r: { user_id: string }) => r.user_id))]

  for (const userId of userIds) {
    stats.checked++

    // Ограничение: открывал приложение сегодня — не трогаем.
    const dayStart = new Date(Date.parse(today + 'T00:00:00Z') - TZ_OFFSET_HOURS * 3600_000)
    const { count: opens } = await db
      .from('login_events')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .gte('created_at', dayStart.toISOString())
    if (opens && opens > 0) {
      skip('opened_today')
      continue
    }

    const { data: habits } = await db.from('habits').select(HABIT_COLUMNS).eq('user_id', userId)
    const all = (habits || []) as Habit[]

    // Ни одной отметки — возвращаться не к чему, зовём сделать первое дело.
    if (!hasAnyCompletion(all)) {
      const plan = await firstHabitPlan(db, userId, all, now)
      if (plan.skip || !plan.habit) {
        skip(plan.skip || 'no_habits')
        continue
      }
      const decision = await canSend(db, userId, 'first_habit', dayStart.toISOString())
      if (!decision.allow) {
        skip(decision.reason)
        continue
      }
      const lang = await langOf(db, userId)
      const logId = await logPush(db, userId, 'first_habit', hour)
      if (!logId) {
        skip('log_failed')
        continue
      }
      const res = await sendPush({
        user_id: userId,
        body: firstHabitText(lang, plan),
        data: firstHabitPayload(plan, logId),
      })
      if (res.ok && !('skipped' in res)) {
        stats.sent++
        stats.firstHabit++
      } else {
        await unlogPush(db, logId)
        skip('push_failed')
      }
      continue
    }

    // Общий антиспам: суточный потолок, резерв слота под соц. события и
    // замедление после пяти непрочитанных подряд.
    const decision = await canSend(db, userId, 'reengage', dayStart.toISOString())
    if (!decision.allow) {
      skip(decision.reason)
      continue
    }

    // Собственное ограничение возвращающих: не чаще раза в 4 дня и пауза
    // после двух проигнорированных подряд.
    const { data: log } = await db
      .from('push_log')
      .select('sent_at, opened')
      .eq('user_id', userId)
      .eq('type', 'reengage')
      .order('sent_at', { ascending: false })
      .limit(2)

    const history = log || []
    if (history.length) {
      const sinceLast = daysBetween(now, new Date(history[0].sent_at))
      if (sinceLast < MIN_DAYS_BETWEEN) {
        skip('too_soon')
        continue
      }
      // Два пуша подряд без открытия — человек не откликается, делаем паузу.
      if (history.length === 2 && !history[0].opened && !history[1].opened) {
        if (sinceLast < PAUSE_DAYS_AFTER_IGNORED) {
          skip('ignored_pause')
          continue
        }
      }
    }

    // Заброшенные привычки.
    const candidates = abandoned(all, now, today)

    if (!candidates.length) {
      skip('no_abandoned_habits')
      continue
    }

    // Ровно одна привычка на пуш — та, к чему человек был ближе всего.
    candidates.sort((a, b) => b.best - a.best)
    const pick = candidates[0]
    const minutes = halfDuration(pick.habit.duration)

    // Язык получателя: и промпт, и заготовка должны быть на нём.
    const lang = await langOf(db, userId)

    let aiGenerated: string | null = null
    if (await hasAiConsent(db, userId)) {
      // Рефлексия за последнюю неделю — чтобы AI мог мягко сослаться на неё.
      // Читаем только при согласии: без него она никуда не отправляется.
      const weekAgo = new Date(now.getTime() - 7 * DAY_MS).toISOString().split('T')[0]
      const { data: refl } = await db
        .from('reflections')
        .select('note, date')
        .eq('user_id', userId)
        .gte('date', weekAgo)
        .order('date', { ascending: false })
        .limit(1)

      aiGenerated = await cachedAiText(db, userId, lang, {
        lang,
        name: pick.habit.name,
        idleDays: pick.idleDays,
        best: pick.best,
        minutes,
        reflection: refl?.[0]?.note || null,
      })
    } else {
      stats.noConsent++
    }
    const text = aiGenerated || fallbackText(lang, pick.habit.name, pick.idleDays, minutes)

    // Строку журнала создаём до отправки: её id уходит в payload, чтобы клиент
    // мог отметить открытие.
    const logId = await logPush(db, userId, 'reengage', hour)
    if (!logId) {
      skip('log_failed')
      continue
    }

    const res = await sendPush({
      user_id: userId,
      body: text,
      data: {
        screen: 'reengage',
        habit_id: pick.habit.id,
        minutes,
        push_id: logId,
        push_type: 'reengage',
      },
    })

    if (res.ok && !('skipped' in res)) {
      stats.sent++
    } else {
      // Пуш не ушёл — журнальная строка соврала бы про отправку и съела слот.
      await unlogPush(db, logId)
      skip('push_failed')
    }
  }

  return json({ ok: true, ...stats })
})
