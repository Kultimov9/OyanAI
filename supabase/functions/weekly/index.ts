// weekly — пуш «Дисциплина недели» в воскресенье в 19:00 по местному времени
// пользователя. Вызывается кроном раз в час (см. supabase/weekly.sql).
//
// AI здесь не вызывается: текст — шаблон по числу засчитанных дней недели
// (то же правило, что в приложении: _shared/discipline.ts), а сами итоги
// приложение показывает на экране /week. Кому слать, решает SQL-функция
// weekly_push_candidates: у кого сейчас воскресенье 19:00–19:59, неделя не
// слабая и пуш ещё не уходил.
//
// dry_run: { "dry_run": true, "user_id": "…", "lang"?: "ru" | "kk" | "en" } с тем
// же секретом — считает неделю и текст для одного пользователя, ничего не
// отправляет и не пишет в push_log. lang — проверить тексты на другом языке.

import { admin, sendPush, checkSecret, json } from '../_shared/push.ts'
import { dict, fill, langOf } from '../_shared/i18n.ts'
import { canSend, logPush, unlogPush } from '../_shared/limits.ts'
import { discipline, shiftDay } from '../_shared/discipline.ts'

// Час отправки по местному времени — для сводки в админке.
const LOCAL_HOUR = 19
// Пусто в профиле — считаем UTC+5, как weekly_push_candidates.
const DEFAULT_OFFSET_MIN = 300

type Candidate = { user_id: string; lang: string; tz_offset_min: number }
type Db = ReturnType<typeof admin>

// Начало местных суток пользователя в UTC — от него считается суточный лимит.
function dayStartIso(now: Date, offsetMin: number) {
  const local = new Date(now.getTime() + offsetMin * 60_000)
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate())
  return new Date(midnight - offsetMin * 60_000).toISOString()
}

// Неделя пользователя: понедельник–воскресенье по его местному календарю.
// В воскресенье вечером (время пуша) это только что закончившаяся неделя.
function localWeek(now: Date, offsetMin: number) {
  const local = new Date(now.getTime() + offsetMin * 60_000)
  const day = local.toISOString().slice(0, 10)
  const start = shiftDay(day, -((local.getUTCDay() + 6) % 7))
  return { start, end: shiftDay(start, 6) }
}

// Текст по числу засчитанных дней. 0 — старый нейтральный текст: пуш мог
// уйти за выборы дела в перехвате, а «0 из 7» звучало бы упрёком.
function weeklyText(lang: string, done: number) {
  const d = dict(lang)
  if (done <= 0) return { title: d.weeklyTitle, body: d.weeklyBody }
  const body = done >= 7 ? d.weeklyBody7 : done >= 5 ? d.weeklyBody5 : done >= 2 ? d.weeklyBody2 : d.weeklyBody1
  return { title: fill(d.weeklyDisciplineTitle, { done }), body }
}

// Засчитанные дни недели пользователя — тем же правилом, что в приложении:
// все привычки (включая челленджи) и выполненные задачи.
async function weekDiscipline(db: Db, userId: string, week: { start: string; end: string }) {
  const [habits, tasks, profile] = await Promise.all([
    db.from('habits').select('completed_dates').eq('user_id', userId),
    db
      .from('tasks')
      .select('date')
      .eq('user_id', userId)
      .eq('done', true)
      .gte('date', week.start)
      .lte('date', week.end),
    db.from('profiles').select('created_at').eq('id', userId).maybeSingle(),
  ])
  if (habits.error) throw habits.error
  return discipline({
    habitDates: (habits.data || []).map((h: { completed_dates: string[] | null }) => h.completed_dates || []),
    taskDates: (tasks.data || []).map((t: { date: string }) => t.date),
    signupDay: profile.data?.created_at || null,
    today: week.end,
    days: 7,
  })
}

async function dryRun(db: Db, now: Date, userId: string, langOverride?: string) {
  const { data: profile } = await db
    .from('profiles')
    .select('lang, tz_offset_min')
    .eq('id', userId)
    .maybeSingle()
  const offset = profile?.tz_offset_min ?? DEFAULT_OFFSET_MIN
  const lang = langOverride || (await langOf(db, userId))
  const week = localWeek(now, offset)
  const d = await weekDiscipline(db, userId, week)
  return json({
    ok: true,
    dry_run: true,
    user_id: userId,
    lang,
    week,
    done: d.done_days,
    days: d.days,
    ...weeklyText(lang, d.done_days),
  })
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  if (!checkSecret(req)) return json({ error: 'forbidden' }, 403)

  const now = new Date()
  const db = admin()
  const params = await req.json().catch(() => ({}))
  if (params?.dry_run) {
    if (!params.user_id) return json({ error: 'user_id required' }, 400)
    try {
      return await dryRun(db, now, String(params.user_id), params.lang ? String(params.lang) : undefined)
    } catch (e) {
      return json({ error: String((e as Error)?.message || e) }, 500)
    }
  }

  const stats = { candidates: 0, sent: 0, skipped: {} as Record<string, number> }
  const skip = (reason: string) => {
    stats.skipped[reason] = (stats.skipped[reason] || 0) + 1
  }

  const { data, error } = await db.rpc('weekly_push_candidates', { p_now: now.toISOString() })
  if (error) return json({ error: error.message }, 500)

  for (const c of (data || []) as Candidate[]) {
    stats.candidates++

    // Общий антиспам: не больше двух пушей в сутки, слот под соц. события и
    // замедление после пяти непрочитанных подряд.
    const decision = await canSend(db, c.user_id, 'weekly', dayStartIso(now, c.tz_offset_min))
    if (!decision.allow) {
      skip(decision.reason)
      continue
    }

    // Текст считаем до записи в журнал: при ошибке чтения пуш не уходит, а
    // слот не занимается.
    let text: { title: string; body: string }
    try {
      const d = await weekDiscipline(db, c.user_id, localWeek(now, c.tz_offset_min))
      text = weeklyText(c.lang, d.done_days)
    } catch (e) {
      console.error('weekly discipline failed', c.user_id, e)
      skip('discipline_failed')
      continue
    }

    // Строку журнала создаём до отправки: её id уходит в payload, чтобы клиент
    // мог отметить открытие.
    const logId = await logPush(db, c.user_id, 'weekly', LOCAL_HOUR)
    if (!logId) {
      skip('log_failed')
      continue
    }

    const res = await sendPush({
      user_id: c.user_id,
      title: text.title,
      body: text.body,
      data: { screen: 'week', push_id: logId, push_type: 'weekly' },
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
