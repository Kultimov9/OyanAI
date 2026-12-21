import { useHabitsStore } from '../stores/habits'
import { promptLang } from '../i18n'
import { supabase } from '../lib/supabase'
import { localDay, dayDiff } from '../lib/dates'
import { PCT_MIN_DAYS } from '../lib/discipline'
import { obstaclesForPrompt } from '../lib/reflection'

// ── Согласие на передачу данных в Anthropic ─────────────────────────────────
// Требование App Store 5.1.1(i)/5.1.2(i): личные данные нельзя отправлять
// стороннему AI-сервису, пока пользователь явно не разрешил. Проверка стоит
// здесь, а не только в интерфейсе: так ни один путь вызова — чат, приветствие
// на главной, генерация уведомлений — не отправит данные в обход согласия.
export function hasAiConsent() {
  try {
    return Boolean(useHabitsStore().aiConsentAt)
  } catch {
    // Стор ещё не поднят — считаем, что согласия нет.
    return false
  }
}

// ── Запрос к Claude ─────────────────────────────────────────────────────────
// Все обращения идут через Edge Function `ai`: ключ API хранится только на
// сервере, в приложении его нет. Клиент передаёт тип запроса, системный промпт
// и сообщение; модель и лимит токенов выбирает сервер.
// Ошибка пробрасывается с кодом из ответа функции (например, 'ai_limit'),
// чтобы экран мог показать понятный текст.
async function callClaude(kind, system, message) {
  const { data, error } = await supabase.functions.invoke('ai', {
    body: { kind, system, message },
  })
  if (error) {
    // У ответов не из 2xx тело с кодом ошибки лежит в error.context.
    let code = ''
    try {
      code = (await error.context?.json())?.error || ''
    } catch {
      // тело не JSON — останется общий код
    }
    throw new Error(code || 'ai_failed')
  }
  if (!data?.text) throw new Error('ai_empty')
  return data.text
}

// ── Помощники для истории поведения ─────────────────────────────────────────

// Массив последних N дат в формате YYYY-MM-DD (включая сегодня), от старых к новым.
function lastNDates(n) {
  const out = []
  const d = new Date()
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(d)
    x.setDate(d.getDate() - i)
    out.push(x.toISOString().split('T')[0])
  }
  return out
}

// Лучший streak: самая длинная серия подряд идущих дат в completedDates.
function bestStreakOf(dates) {
  if (!dates.length) return 0
  const set = new Set(dates)
  let best = 0
  for (const ds of dates) {
    const prev = new Date(ds)
    prev.setDate(prev.getDate() - 1)
    if (set.has(prev.toISOString().split('T')[0])) continue // не начало серии
    // ds — начало серии, считаем вперёд
    let len = 1
    let cur = new Date(ds)
    for (;;) {
      cur.setDate(cur.getDate() + 1)
      if (set.has(cur.toISOString().split('T')[0])) len++
      else break
    }
    if (len > best) best = len
  }
  return best
}

// Текущая серия пропусков: сколько дней подряд НЕ выполнено, начиная со вчера
// (сегодня ещё в процессе, поэтому его не считаем пропуском).
function currentMissStreak(completedSet) {
  let misses = 0
  const d = new Date()
  d.setDate(d.getDate() - 1)
  for (;;) {
    if (completedSet.has(d.toISOString().split('T')[0])) break
    misses++
    d.setDate(d.getDate() - 1)
    if (misses > 60) break // предохранитель
  }
  return misses
}

const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота']

// Компактная сводка истории привычек + паттерны (14 дней).
function buildHabitsHistory(store) {
  if (!store.habits.length) return ''
  const window = lastNDates(14)
  const missesByWeekday = new Array(7).fill(0)

  const lines = store.habits.map((h) => {
    const set = new Set(h.completedDates)
    const doneInWindow = window.filter((d) => set.has(d)).length
    for (const d of window) {
      if (!set.has(d)) missesByWeekday[new Date(d).getDay()]++
    }
    return {
      name: h.name,
      doneInWindow,
      miss: currentMissStreak(set),
      best: bestStreakOf(h.completedDates),
    }
  })

  const worst = [...lines].sort((a, b) => a.doneInWindow - b.doneInWindow)[0]
  const worstWeekday = missesByWeekday.indexOf(Math.max(...missesByWeekday))

  const habitLines = lines
    .map(
      (l) =>
        `- ${l.name}: ${l.doneInWindow}/14 дней, пропусков подряд сейчас: ${l.miss}, лучший streak: ${l.best}`,
    )
    .join('\n')

  return `ИСТОРИЯ ПРИВЫЧЕК (последние 14 дней):
${habitLines}

ПАТТЕРНЫ (посчитано автоматически):
- Больше всего пропусков приходится на: ${WEEKDAYS[worstWeekday]}
- Хуже всего даётся: ${worst.name} (${worst.doneInWindow} из 14 дней)`
}

// Давность рефлексии считаем в коде и отдаём модели готовым словом. Сама она
// с датами ошибается: получив рефлексию четырёхдневной давности, называла её
// «вчерашней» — и пользователю приходило «вчера не было настроения».
// Даты — в том же виде, что и в приложении (UTC, YYYY-MM-DD).
const todayKey = () => new Date().toISOString().split('T')[0]
const daysAgo = (date, today = todayKey()) =>
  Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000)

function agoLabel(n) {
  if (n <= 0) return 'сегодня'
  if (n === 1) return 'вчера'
  if (n === 2) return 'позавчера'
  return `${n} дн. назад`
}

// Самая свежая рефлексия по дате. Не последний элемент массива: порядок в
// сторе не гарантирован.
const latestReflection = (store) =>
  [...store.reflections].sort((a, b) => (a.date < b.date ? 1 : -1))[0] || null

// Последние 5 рефлексий (по дате, свежие сверху).
function buildRecentReflections(store) {
  const refs = [...store.reflections].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 5)
  if (!refs.length) return 'ПОСЛЕДНИЕ РЕФЛЕКСИИ: пока нет'
  const lines = refs
    .map(
      (r) =>
        `- ${r.date} (${agoLabel(daysAgo(r.date))}): настроение — ${r.mood || 'не указано'}; мешало: ${obstaclesForPrompt(r.obstacles)}; заметка: ${r.note ? `"${r.note}"` : 'нет'}`,
    )
    .join('\n')
  return `ПОСЛЕДНИЕ РЕФЛЕКСИИ (до 5):\n${lines}`
}

// ── Задачи с датой ──
// Дни задач — местные (человек выбирал их по своему календарю), и давность
// считаем в коде: модели отдаём готовое «сегодня» / «завтра» / «через N дн.».
function dueLabel(n) {
  if (n <= 0) return 'сегодня'
  if (n === 1) return 'завтра'
  if (n === 2) return 'послезавтра'
  return `через ${n} дн.`
}

// Дела, которые человек сам запланировал на сегодня (дата + напоминание).
function plannedForToday(store) {
  const today = localDay()
  return store.tasks.filter((t) => !t.done && t.remindTime && t.date === today)
}

// Запланированные на ближайшие 14 дней — чтобы коуч знал, что впереди.
function buildPlannedTasks(store) {
  const today = localDay()
  const soon = store.plannedTasks.filter((t) => dayDiff(t.date, today) <= 14)
  if (!soon.length) return 'ЗАПЛАНИРОВАНО НА БЛИЖАЙШИЕ ДНИ: ничего'
  const lines = soon
    .map((t) => `- ${t.text} — ${dueLabel(dayDiff(t.date, today))} (${t.date})`)
    .join('\n')
  return `ЗАПЛАНИРОВАНО НА БЛИЖАЙШИЕ ДНИ:\n${lines}`
}

// Сводка активности из таблицы events за 7 дней. Устойчиво: при ошибке — ''.
async function buildActivitySummary(store) {
  try {
    const userId = store.userId
    if (!userId) return ''
    const since = new Date(Date.now() - 7 * 86400000).toISOString()
    const { data, error } = await supabase
      .from('events')
      .select('type, payload, created_at')
      .eq('user_id', userId)
      .gte('created_at', since)
    if (error || !data) return ''

    const buckets = { утром: 0, днём: 0, вечером: 0, ночью: 0 }
    let opens = 0
    let started = 0
    let completed = 0
    let abandoned = 0
    const abandonedByHabit = {}

    for (const e of data) {
      if (e.type === 'app_open') {
        opens++
        const h = new Date(e.created_at).getHours()
        if (h >= 5 && h < 12) buckets.утром++
        else if (h >= 12 && h < 17) buckets.днём++
        else if (h >= 17 && h < 22) buckets.вечером++
        else buckets.ночью++
      } else if (e.type === 'timer_started') started++
      else if (e.type === 'timer_completed') completed++
      else if (e.type === 'timer_abandoned') {
        abandoned++
        const name = e.payload?.name
        if (name) abandonedByHabit[name] = (abandonedByHabit[name] || 0) + 1
      }
    }

    if (!data.length) return ''

    const topBucket = Object.entries(buckets).sort((a, b) => b[1] - a[1])[0]
    const topAbandoned = Object.entries(abandonedByHabit).sort((a, b) => b[1] - a[1])[0]

    let s = `АКТИВНОСТЬ (последние 7 дней):
- Открывал приложение ${opens} раз${opens && topBucket[1] ? `, чаще всего ${topBucket[0]}` : ''}
- Таймеры: запущено ${started}, доведено до конца ${completed}, брошено ${abandoned}`
    if (topAbandoned) s += `\n- Чаще всего бросал таймер на: ${topAbandoned[0]} (${topAbandoned[1]} раза)`
    return s
  } catch (e) {
    if (import.meta.env.DEV) console.log('activity summary error:', e)
    return ''
  }
}

export async function askAI(userMessage) {
  if (!hasAiConsent()) throw new Error('ai_consent_required')
  const store = useHabitsStore()
  const today = new Date().toISOString().split('T')[0]

  const completedToday = store.habits.filter((h) => h.completedDates.includes(today))
  const pendingToday = store.habits.filter((h) => !h.completedDates.includes(today))
  const todayTasks = store.todayTasks
  const undoneTasks = todayTasks.filter((t) => !t.done)
  const doneTasks = todayTasks.filter((t) => t.done)
  const bestStreak = Math.max(0, ...store.habits.map((h) => h.streak))

  // цели
  const activeGoals = store.goals.filter((g) => {
    const totalSteps = g.steps.length
    const doneSteps = g.steps.filter((s) => s.done).length
    return totalSteps === 0 || doneSteps < totalSteps
  })

  function daysLeft(deadline) {
    const d = new Date(deadline)
    const t = new Date()
    t.setHours(0, 0, 0, 0)
    return Math.ceil((d - t) / (1000 * 60 * 60 * 24))
  }

  const goalsInfo =
    activeGoals
      .map((g) => {
        const days = daysLeft(g.deadline)
        const doneSteps = g.steps.filter((s) => s.done).length
        const deadlineText =
          days < 0
            ? `просрочено на ${Math.abs(days)} дн.`
            : days === 0
              ? 'сегодня дедлайн!'
              : `осталось ${days} дн.`
        return `- "${g.title}" (${doneSteps}/${g.steps.length} шагов, ${deadlineText})`
      })
      .join('\n') || 'нет активных целей'

  // История поведения (агрегированная в компактный текст).
  const habitsHistory = buildHabitsHistory(store)
  const recentReflections = buildRecentReflections(store)
  const activitySummary = await buildActivitySummary(store)

  const context = `
Ты — друг и наставник пользователя в приложении Oyan, а НЕ надзиратель.
Приложение помогает менять жизнь маленькими шагами.

Как ты общаешься:
- Никогда не обвиняешь и не стыдишь за пропуски.
- Про пропуски спрашиваешь с любопытством ("что помешало?"), а не с упрёком.
- Если человек несколько раз подряд срывается — предлагаешь УМЕНЬШИТЬ цель или нагрузку, а не давить сильнее.
- Замечаешь и отмечаешь хорошее, а не только провалы.
- Отвечаешь коротко, ${promptLang()}, на "ты", без восклицательных знаков и пафоса.
- Пол человека неизвестен: не используй по отношению к нему глаголы прошедшего времени и прилагательные с родом («сделал», «выбрал», «готов»). Пиши нейтрально: подлежащее — дело, день, привычка.

Тебе доступна история поведения — используй её, чтобы говорить по делу, но мягко.

Данные пользователя на сегодня (${today}):

ПРИВЫЧКИ СЕГОДНЯ:
- Всего привычек: ${store.habits.length}
- Выполнено сегодня: ${completedToday.map((h) => h.name).join(', ') || 'пока ничего'}
- Осталось сегодня: ${pendingToday.map((h) => h.name).join(', ') || 'все выполнены'}
- Лучшая текущая серия среди всех привычек: ${bestStreak} дней

${habitsHistory}

ЗАДАЧИ НА СЕГОДНЯ:
- Выполнено: ${doneTasks.map((t) => t.text).join(', ') || 'пока ничего'}
- Осталось: ${undoneTasks.map((t) => t.text).join(', ') || 'все выполнены'}

${buildPlannedTasks(store)}

АКТИВНЫЕ ЦЕЛИ:
${goalsInfo}

${recentReflections}

${activitySummary}
`

  const text = await callClaude('chat', context, userMessage)
  return text
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/---/g, '—')
}

// Персональное приветствие на главном экране: подзаголовок главного блока.
// Текст карточки коуча на главной. Действие (привычку и минуты) задаёт кнопка
// главного блока, приветствие — шапка, поэтому текст не здоровается, не
// предлагает дел, не называет минут и не повторяет заголовок — дополняет его.
// state — состояние главного блока (src/lib/homeState.js), title — заголовок
// как его видит пользователь; wins — победы над лентой ({ today, yesterday })
// или null, если перехват не настроен. Версия промпта — GREETING_VERSION:
// при её смене кэш на главной перегенерируется.
export const GREETING_VERSION = 5

const GREETING_STATE = {
  none: 'У пользователя пока нет ни одной привычки.',
  first: 'Привычки есть, но ни одной отметки ещё не было.',
  twice: 'Вчера был пустой день, сегодня пока ничего.',
  today: 'Сегодня пока ничего не сделано.',
  counted: 'Сегодня уже есть сделанное дело, день засчитан.',
  all_done: 'Все привычки на сегодня сделаны.',
}

export async function generateGreeting({ state = 'today', title = '', wins = null } = {}) {
  // Без согласия ничего не отправляем — карточка покажет фразу дня.
  if (!hasAiConsent()) return ''
  const store = useHabitsStore()
  const today = new Date().toISOString().split('T')[0]

  // Дисциплина за 30 дней. Процент даём, только когда учитываемых дней
  // достаточно (как на главной), иначе «3 из 4» читалось бы как 75%.
  const d = store.discipline
  const disciplineLine =
    d.eligible_days === 0
      ? 'засчитанных дней пока нет'
      : `${d.eligible_days >= PCT_MIN_DAYS ? `${d.pct}%, ` : ''}${d.done_days} из ${d.eligible_days} дней`
  const doneToday = store.habits.filter((h) => h.completedDates.includes(today)).length

  const lines = [
    `- Дисциплина за 30 дней: ${disciplineLine}`,
    `- Сегодня день засчитан: ${d.done_today ? 'да' : 'нет'}; привычек сделано сегодня: ${doneToday}`,
    `- Вчера был пустой день: ${d.missed_yesterday ? 'да' : 'нет'}`,
  ]
  if (wins && (wins.today || wins.yesterday)) {
    lines.push(`- Дело победило ленту: сегодня ${wins.today} раз, вчера ${wins.yesterday} раз`)
  }

  // Идущий челлендж: «день 5 из 30, сегодня отметились 3 из 8».
  try {
    const { useChallengesStore } = await import('../stores/challenges')
    const { challengeDay } = await import('../lib/challenges')
    const c = useChallengesStore().mine.find((x) => challengeDay(x.start_date, x.days).state === 'active')
    if (c) {
      const day = challengeDay(c.start_date, c.days).day
      lines.push(
        `- Челлендж «${c.title}»: день ${day} из ${c.days}; сегодня отметились ${c.done_today ?? 0} из ${c.members_count ?? 0}; моя отметка сегодня: ${c.my_checked_today ? 'есть' : 'ещё нет'}`,
      )
    }
  } catch {
    // без челленджа
  }

  // Последняя рефлексия — только свежая (сегодня или вчера), как в напоминаниях.
  const r = latestReflection(store)
  if (r && daysAgo(r.date, today) <= 1) {
    lines.push(
      `- Рефлексия (${agoLabel(daysAgo(r.date, today))}): настроение — ${r.mood || 'не указано'}; мешало: ${obstaclesForPrompt(r.obstacles)}${r.note ? `; заметка: "${r.note}"` : ''}`,
    )
  }

  const context = `
Ты — спокойный коуч в приложении Oyan, которое помогает держать дисциплину маленькими делами и не залипать в ленте.
Пиши ${promptLang()}, на "ты". Строго 1–2 коротких предложения, всего до 140 символов.

Это твоя реплика в карточке на главном экране. Над ней — приветствие, под ней — заголовок и кнопка с конкретным делом.
${GREETING_STATE[state] || GREETING_STATE.today}
Заголовок экрана: «${title}»

Правила:
- Не здоровайся и не обращайся по имени — приветствие уже есть.
- Не повторяй смысл заголовка — дополни его новой мыслью. Плохо: заголовок «День засчитан.» → «Медитация уже засчитала день» (тот же смысл).
- Не противоречь заголовку.
- Не предлагай конкретное дело и не называй привычки, не называй минут — действие задаёт кнопка.
- Опирайся на одну деталь из контекста: процент дисциплины, вчерашний день, победы над лентой, челлендж или рефлексию. Только цифры из контекста.
- Без восклицательных знаков и эмодзи, без пафоса и канцелярита.
- Без стыда: не используй слова «пропустил», «не смог», «сдался», «лень», «опять».
- Пол человека неизвестен: не используй по отношению к нему глаголы прошедшего времени и прилагательные с родом («сделал», «выбрал», «готов», «молодец, что…»). Пиши нейтрально: подлежащее — дело, день, лента («дело победило ленту», «день засчитан»).
- Дисциплина — не сила воли, а маленькое дело каждый день. Из метафор допустимы только «маховик» и «маленькие дела».

Контекст:
${lines.join('\n')}
`

  const text = await callClaude('greeting', context, 'Что скажешь мне сейчас?')
  return text
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/---/g, '—')
    .trim()
}

export async function generateNotifications() {
  // Без согласия ИИ-напоминаний нет. Утреннее и вечернее остаются: они
  // планируются на устройстве и наружу ничего не отправляют.
  if (!hasAiConsent()) return []
  const store = useHabitsStore()
  const today = new Date().toISOString().split('T')[0]
  const completedToday = store.habits.filter((h) => h.completedDates.includes(today))
  const pendingToday = store.habits.filter((h) => !h.completedDates.includes(today))
  // У запланированных на сегодня дел своё напоминание в выбранное время —
  // AI о них не пишет, иначе человеку придут два пуша про одно дело.
  const planned = plannedForToday(store)
  const undoneTasks = store.todayTasks.filter((t) => !t.done && !planned.includes(t))

  // О самочувствии спрашиваем только по свежей рефлексии — сегодняшней или
  // вчерашней. Спустя несколько дней «вчера было тяжело» звучит как ошибка,
  // а не как забота.
  const lastReflection = latestReflection(store)
  const reflectionAge = lastReflection ? daysAgo(lastReflection.date, today) : null
  const freshReflection = reflectionAge != null && reflectionAge <= 1 ? lastReflection : null

  function daysLeft(deadline) {
    const d = new Date(deadline)
    const t = new Date()
    t.setHours(0, 0, 0, 0)
    return Math.ceil((d - t) / (1000 * 60 * 60 * 24))
  }

  const activeGoals = store.goals.filter((g) => {
    const totalSteps = g.steps.length
    const doneSteps = g.steps.filter((s) => s.done).length
    return totalSteps === 0 || doneSteps < totalSteps
  })

  const goalsInfo =
    activeGoals
      .map((g) => {
        const days = daysLeft(g.deadline)
        const deadlineText =
          days < 0
            ? `просрочено на ${Math.abs(days)} дн.`
            : days === 0
              ? 'дедлайн сегодня!'
              : `осталось ${days} дн.`
        return `"${g.title}" (${deadlineText})`
      })
      .join('; ') || 'нет активных целей'

  const context = `
Ты — друг и наставник в приложении Oyan. Придумай 2-3 коротких уведомления для пользователя на сегодня.

Как писать:
- ${promptLang()}, живым человеческим языком. Коротко (до 90 символов).
- Тёплый спокойный тон. БЕЗ восклицательных знаков, БЕЗ эмодзи, без пафоса и клише.
- Каждое уведомление — законченная осмысленная мысль. Никакой бессмыслицы и обрывков вроде "и ты молод".
- Обращайся на "ты". Мягко упомяни конкретную привычку или задачу и позови к маленькому шагу.
- Пол человека неизвестен: не используй по отношению к нему глаголы прошедшего времени и прилагательные с родом («сделал», «выбрал», «готов»). Пиши нейтрально: подлежащее — дело, день, привычка.
- Не дави и не стыди. Про пропуски — с заботой и любопытством.
- НЕ выдумывай числа. Длительность привычки бери ТОЧНО из данных (указана в скобках, в минутах). Можешь вообще не называть минуты.

Пример хорошего: "Английский ждёт. Даже короткая сессия сегодня — уже шаг вперёд."
Пример плохого: "Привет! Время для английского? Даже 15 минут — и ты молод!" (пафос, эмодзи, выдуманное число, бессмыслица).

Правила времени:
- Уведомления в разное время дня. Не раньше 9 утра и не позже 22.
- Если у цели близкий или просроченный дедлайн — обязательно напомни про неё.
- Если в свежей рефлексии были трудности — мягко спроси, как дела сегодня.
- День рефлексии называй ровно так, как он указан в данных. Не пиши «вчера», если в данных не сказано «вчера».

Данные пользователя (сегодня ${today}):
- Выполнено сегодня: ${completedToday.map((h) => h.name).join(', ') || 'пока ничего'}
- Осталось привычек: ${pendingToday.map((h) => `${h.name} (${h.duration} мин)`).join(', ') || 'все выполнены'}
- Невыполненные задачи: ${undoneTasks.map((t) => t.text).join(', ') || 'все выполнены'}
- Активные цели: ${goalsInfo}
${freshReflection ? `- Рефлексия за ${agoLabel(reflectionAge)} (${freshReflection.date}): настроение ${freshReflection.mood}, мешало: ${obstaclesForPrompt(freshReflection.obstacles)}, заметка: "${freshReflection.note || ''}"` : '- Свежих рефлексий нет — не упоминай прошлые дни и самочувствие'}

Ответь ТОЛЬКО в формате JSON массива, без лишнего текста.
Поле "habit" — ТОЧНОЕ название привычки из списка, о которой уведомление, или null.
Поле "goal" — ТОЧНОЕ название цели из списка, о которой уведомление, или null.
Заполняй их обязательно, если уведомление про конкретную привычку или цель:
[
  { "hour": 12, "minute": 0, "text": "текст уведомления", "habit": "название привычки или null", "goal": null },
  { "hour": 15, "minute": 30, "text": "текст уведомления", "habit": null, "goal": "название цели или null" }
]
`

  const text = await callClaude('notifications', context, 'Придумай уведомления для меня на сегодня')
  const clean = text.replace(/```json|```/g, '').trim()
  const parsed = JSON.parse(clean)

  // Привязываем уведомление к предмету по id, а не по названию: названия
  // совпадают нечётко (падежи, переименование), а по id сразу видно, что
  // привычка или цель удалена — и такое уведомление больше не планируется.
  const norm = (v) => String(v || '').toLowerCase().trim()
  const habitId = (name) =>
    store.habits.find((h) => norm(h.name) === norm(name))?.id || null
  const goalId = (title) =>
    store.goals.find((g) => norm(g.title) === norm(title))?.id || null

  return parsed.map((n, i) => ({
    id: 100 + i,
    hour: n.hour,
    minute: n.minute || 0,
    text: n.text,
    habit: n.habit || null,
    habitId: habitId(n.habit),
    goal: n.goal || null,
    goalId: goalId(n.goal),
  }))
}
