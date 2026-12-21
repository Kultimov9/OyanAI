// «Маховик» — логика экрана таймера без Vue: источник запуска, строка смысла,
// следующая привычка, формат времени. Тесты — flywheel.test.js.

// Откуда открыт таймер — поле source в habit_sessions и timer_started.
export const SOURCES = ['home', 'wake', 'reengage', 'challenge', 'onboarding']

export function timerSource(query = {}, habit = null) {
  if (query.from === 'first') return 'onboarding'
  if (query.re) return 'reengage'
  if (query.from === 'wake') return 'wake'
  if (habit?.challengeId) return 'challenge'
  return 'home'
}

// Сколько дел сделано сегодня: привычки (UTC-день, как completedDates) и
// задачи (локальный день, как task.date).
export function deedsToday({ habits = [], tasks = [] }, today, localToday = today) {
  const h = habits.filter((x) => (x.completedDates || []).includes(today)).length
  const t = tasks.filter((x) => x.done && x.date === localToday).length
  return h + t
}

// Строка под циферблатом: ключ i18n и параметры.
//   challenge     — { title, done, total } для привычки челленджа, иначе null;
//   dayDone       — день уже засчитан (до этой привычки);
//   deeds         — дел сегодня, не считая текущего;
//   habitDoneToday — эту привычку сегодня уже отмечали (повтор);
//   remainingSec  — сколько осталось.
export function meaningLine({ challenge, dayDone, deeds, habitDoneToday, remainingSec }) {
  if (challenge && challenge.total > 0) {
    return { key: 'timer.meaningChallenge', params: { title: challenge.title, done: challenge.done, total: challenge.total } }
  }
  if (!dayDone) return { key: 'timer.meaningLeft', params: { time: formatClock(remainingSec) } }
  const n = deeds + (habitDoneToday ? 0 : 1)
  if (n >= 2) return { key: 'timer.meaningNth', params: { n } }
  return { key: 'timer.meaningTurn', params: {} }
}

// Порядковое числительное цифрами: ru «3-е», kk «3-ші», en «3rd».
// Казахский суффикс по сингармонизму последнего слова числа.
const KK_ONES = ['', 'ші', 'ші', 'ші', 'ші', 'ші', 'шы', 'ші', 'ші', 'шы']
const KK_TENS = ['', 'шы', 'шы', 'шы', 'шы', 'ші', 'шы', 'ші', 'ші', 'шы']
export function ordinal(n, locale) {
  if (locale === 'en') {
    const v = n % 100
    const s = v >= 11 && v <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'
    return `${n}${s}`
  }
  if (locale === 'kk') {
    const ones = n % 10
    const tens = Math.floor(n / 10) % 10
    const suffix = ones ? KK_ONES[ones] : tens ? KK_TENS[tens] : 'ші' // 100, 1000 — жүз, мың
    return `${n}-${suffix}`
  }
  return `${n}-е`
}

// Следующая привычка для кнопки «Дальше»: не сделана и не пропущена сегодня,
// не текущая; самая короткая (при равной длительности — первая в списке).
export function nextHabit(habits = [], { today, skipped = {}, currentId }) {
  let best = null
  for (const h of habits) {
    if (h.id === currentId) continue
    if ((h.completedDates || []).includes(today)) continue
    if (skipped[h.id] === today) continue
    if (!best || (h.duration || 0) < (best.duration || 0)) best = h
  }
  return best
}

// 125 → «2:05».
export function formatClock(sec) {
  const s = Math.max(0, Math.round(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// Скорость вращения маховика: в начале — оборот за минуту, к концу — в
// четыре раза быстрее.
export const SPIN_PERIOD_S = 60
export const spinRate = (progress) => 1 + 3 * Math.min(1, Math.max(0, progress))

// «Ещё 5 минут»: деления заполняются за 5 минут; через час — стоп.
export const OVERTIME_GOAL_SEC = 5 * 60
export const OVERTIME_MAX_SEC = 60 * 60

// Таймер, закончившийся в прошлые дни, молча не засчитываем, а спрашиваем.
// Восстанавливаем не старше этого.
export const RESTORE_MAX_MS = 48 * 3600 * 1000
