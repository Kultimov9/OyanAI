// Блоки главной под главным: список «Сегодня», победы над лентой,
// «Следующий шаг», фраза коуча без AI. Без Vue, сети и импортов — только
// данные, поэтому проверяется тестами (homeFeed.test.js).

// В списке «Сегодня» — не больше стольких привычек, остальное — «ещё N →».
export const LIST_HABITS = 6
// Задач под привычками — не больше стольких.
export const LIST_TASKS = 3

// Привычки на сегодня: сначала невыполненные в порядке главного блока
// (ranked — из homeState), потом выполненные. Возвращает { items, more }.
// exclude — id привычки из главной кнопки: в списке её не повторяем.
export function todayHabits({ ranked, done, exclude = null }) {
  const pending = ranked.filter((h) => h.id !== exclude)
  const all = [...pending.map((h) => ({ habit: h, done: false })), ...done.map((h) => ({ habit: h, done: true }))]
  return { items: all.slice(0, LIST_HABITS), more: Math.max(0, all.length - LIST_HABITS) }
}

// Задачи на сегодня: невыполненные сверху, сделанные ниже. { items, more }.
export function todayTasks(tasks) {
  const sorted = [...tasks.filter((t) => !t.done), ...tasks.filter((t) => t.done)]
  return { items: sorted.slice(0, LIST_TASKS), more: Math.max(0, sorted.length - LIST_TASKS) }
}

// === Победы над лентой ===
// «Дело победило ленту» — то же правило, что у карточки недели
// (supabase/weekly.sql, weekly_wake_stats → chosen): из перехвата начата
// привычка или переход к задаче/рефлексии.
export const WIN_TYPES = ['wake_habit_started', 'wake_action_started']
// Перехват считается настроенным, если показывался за столько дней.
export const WAKE_CONFIGURED_DAYS = 14
const WEEK_DAYS = 7
const DAY_MS = 86_400_000

// Местный день (YYYY-MM-DD) момента в миллисекундах.
export function localDayOf(ms) {
  const d = new Date(ms)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

// Момент события: у баннеров перехвата настоящее время — в payload.at
// (created_at — время отправки журнала), как в weekly_wake_stats.
export function eventTime(e) {
  const at = Number(e.payload?.at)
  return Number.isFinite(at) && at > 1e9 ? (at < 1e12 ? at * 1000 : at) : new Date(e.created_at).getTime()
}

// events — [{ type, payload, created_at }] за последние WAKE_CONFIGURED_DAYS дней.
// → { shownRecently, today, yesterday, week }; week — последние 7 дней с сегодня.
export function wakeWins(events, now = Date.now()) {
  const today = localDayOf(now)
  const yesterday = localDayOf(now - DAY_MS)
  const weekFrom = localDayOf(now - (WEEK_DAYS - 1) * DAY_MS)
  const shownFrom = now - WAKE_CONFIGURED_DAYS * DAY_MS
  const res = { shownRecently: false, today: 0, yesterday: 0, week: 0 }
  for (const e of events || []) {
    const ms = eventTime(e)
    if (e.type === 'wake_shown') {
      if (ms >= shownFrom) res.shownRecently = true
      continue
    }
    if (!WIN_TYPES.includes(e.type)) continue
    const day = localDayOf(ms)
    if (day === today) res.today++
    if (day === yesterday) res.yesterday++
    if (day >= weekFrom && day <= today) res.week++
  }
  return res
}

// Карточка «Вместо ленты»: только при настроенном перехвате и хотя бы одной
// победе за неделю. Сегодняшние победы важнее недельных. null — не показывать.
export function winsCard({ wins, configured }) {
  if (!configured || !wins || wins.week < 1) return null
  return wins.today > 0 ? { n: wins.today, period: 'today' } : { n: wins.week, period: 'week' }
}

// === «Следующий шаг» ===
export const EVENING_HOUR = 19
// Скрытие крестиком: рефлексия — до завтра, остальное — на неделю.
export const HIDE_DAYS = 7

// Одна карточка по приоритету или null.
//   hour             — час по времени телефона;
//   reflectedToday   — рефлексия за сегодня уже есть;
//   antiScrollSupported, antiScrollConfigured;
//   inChallenge      — есть активный (идущий или будущий) челлендж;
//   everJoined       — вступал или создавал челлендж хоть раз;
//   goals            — сколько целей;
//   hidden           — { kind: до какого момента скрыто, мс };
//   now              — мс.
export function nextStep(s) {
  const hidden = (kind) => Number(s.hidden?.[kind] || 0) > s.now
  const steps = [
    ['reflection', s.hour >= EVENING_HOUR && !s.reflectedToday],
    ['antiscroll', s.antiScrollSupported && !s.antiScrollConfigured],
    ['challenge', !s.inChallenge && !s.everJoined],
    ['goal', s.goals === 0],
  ]
  const found = steps.find(([kind, ok]) => ok && !hidden(kind))
  return found ? found[0] : null
}

// До какого момента скрыть шаг после крестика.
export function hideUntil(kind, now = Date.now()) {
  if (kind === 'reflection') {
    const d = new Date(now)
    d.setHours(24, 0, 0, 0)
    return d.getTime()
  }
  return now + HIDE_DAYS * DAY_MS
}

// Фраза коуча без AI: одна в день, по кругу. count — сколько фраз.
export function dailyIndex(count, now = Date.now()) {
  const d = new Date(now)
  const dayNum = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS)
  return ((dayNum % count) + count) % count
}

// === Коуч без AI ===
// Фраза собирается из данных на устройстве — в Anthropic ничего не уходит.
// Шаблоны по порядку; стартовая позиция сдвигается по дню, чтобы фразы
// менялись, и берётся первый подходящий. Ничего не подошло — null (тогда
// фраза дня из общего списка).
export const COACH_STREAK_MIN = 3
export const COACH_PCT_MIN = 80
export const COACH_PCT_DAYS = 7

// Сколько засчитанных дней подряд до сегодня включительно. Сегодняшний
// незасчитанный день серию не обрывает — день ещё идёт.
export function countedStreak(days) {
  const cells = [...(days || [])]
  if (cells[cells.length - 1] === 'today') cells.pop()
  let k = 0
  for (let i = cells.length - 1; i >= 0 && cells[i] === 'done'; i--) k++
  return k
}

//   state      — состояние главного блока (homeState);
//   wins       — { yesterday } или null, если перехват не настроен;
//   challenge  — { title, day, days, done, members } идущего челленджа или null;
//   discipline — { pct, eligible_days, days };
//   now        — мс (для сдвига по дню).
// → { key, params } — ключ i18n в home.coach.* и подстановки.
export function coachTemplate({ state, wins, challenge, discipline, now = Date.now() }) {
  const streak = countedStreak(discipline?.days)
  const candidates = [
    // Про вчера не пишем, когда заголовок как раз про вчерашний пустой день.
    () => (state !== 'twice' && wins?.yesterday > 0 ? { key: 'wins', params: { n: wins.yesterday } } : null),
    () =>
      challenge
        ? {
            key: challenge.done > 0 ? 'challengeDone' : 'challenge',
            params: { x: challenge.day, n: challenge.days, title: challenge.title, done: challenge.done, members: challenge.members },
          }
        : null,
    () => (streak >= COACH_STREAK_MIN ? { key: 'streak', params: { k: streak } } : null),
    () =>
      discipline?.eligible_days >= COACH_PCT_DAYS && discipline.pct >= COACH_PCT_MIN
        ? { key: 'pct', params: { pct: discipline.pct } }
        : null,
  ]
  const start = dailyIndex(candidates.length, now)
  for (let i = 0; i < candidates.length; i++) {
    const found = candidates[(start + i) % candidates.length]()
    if (found) return found
  }
  return null
}
