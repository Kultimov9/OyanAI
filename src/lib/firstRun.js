// Первое выполнение привычки прямо в онбординге.
//
// Онбординг запоминает самую короткую из выбранных привычек; экран /first-run
// предлагает сделать её сейчас — коротким таймером. Если привычек не выбрали,
// /first-run?try=1 предлагает официальный челлендж или готовую разминку.
// Вступил по приглашению в ещё не начавшийся челлендж — /first-run?soon=ID
// («Старт {дата}. Напомним в этот день»), затем первое выполнение своей
// привычки или главная.

const KEY = 'oyan-first-run-habit'

// Планка первого раза: 2 минуты или длительность привычки, если она короче.
export const FIRST_RUN_MAX_MIN = 2
export const firstRunMinutes = (duration) => Math.min(FIRST_RUN_MAX_MIN, duration || FIRST_RUN_MAX_MIN)

// Готовая привычка для ветки «Пропустить — настрою позже».
export const WARMUP = { emoji: '💪', duration: 2, context: 'anywhere' }

export const TRY_PATH = '/first-run?try=1'

export function rememberFirstRunHabit(id) {
  try {
    if (id) localStorage.setItem(KEY, id)
    else localStorage.removeItem(KEY)
  } catch {
    // не запомнили — человек просто попадёт на главную
  }
}

export function firstRunHabit() {
  try {
    return localStorage.getItem(KEY) || ''
  } catch {
    return ''
  }
}

export function clearFirstRun() {
  rememberFirstRunHabit('')
}

// Самая короткая из созданных привычек: первый раз должен быть самым лёгким.
// habits — [{ id, duration }] в порядке выбора; при равенстве — первая.
export function shortestHabitId(habits) {
  let best = null
  for (const h of habits) {
    if (h?.id && (!best || h.duration < best.duration)) best = h
  }
  return best?.id || ''
}

// Куда идти дальше в онбординге. habitId — привычка челленджа, если человек
// только что вступил в идущий; иначе запомненная. Без привычки — fallback.
export function firstRunPath(habitId = '', fallback = '/') {
  const id = habitId || firstRunHabit()
  return id ? `/first-run?habit=${encodeURIComponent(id)}` : fallback
}

// Таймер первого выполнения для привычки.
export function firstRunTimerPath(habitId, duration) {
  return `/timer/${habitId}?min=${firstRunMinutes(duration)}&from=first`
}
