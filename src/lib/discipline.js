// Дисциплина в приложении: правило одно с сервером — общий файл
// supabase/functions/_shared/discipline.ts (Vite импортирует .ts напрямую).
// Здесь только сбор входа из стора и выбор привычки для напоминаний.

import { discipline, dayKey, shiftDay, WINDOW_DAYS } from '../../supabase/functions/_shared/discipline.ts'

export { discipline, dayKey, shiftDay, WINDOW_DAYS }

// Меньше стольких учитываемых дней — процент ничего не говорит, показываем
// «3 из 4 дней» без него.
export const PCT_MIN_DAYS = 7

// Минуты в текстах напоминаний: длительность привычки, но не больше пяти.
export const REMINDER_MAX_MIN = 5

// Дисциплина пользователя по данным стора.
//   habits  — [{ completedDates }], включая привычки челленджей;
//   tasks   — [{ done, date }]: засчитываются выполненные;
//   signupAt — profiles.created_at (или null, если профиль ещё не загружен).
export function userDiscipline({ habits, tasks, signupAt }, { today = dayKey(), days } = {}) {
  return discipline({
    habitDates: (habits || []).map((h) => h.completedDates || []),
    taskDates: (tasks || []).filter((t) => t.done).map((t) => t.date),
    signupDay: signupAt || null,
    today,
    days,
  })
}

// Дисциплина недели (понедельник — start, воскресенье — start + 6): сколько из
// семи дней засчитано и ячейки для точек на карточке. Тот же расчёт, что у
// пуша weekly на сервере.
export function weekDiscipline(state, start) {
  const r = userDiscipline(state, { today: shiftDay(start, 6), days: 7 })
  return { done: r.done_days, days: r.days }
}

// Самая короткая привычка; при равной длительности — первая в списке.
export function shortestHabit(habits) {
  let best = null
  for (const h of habits || []) {
    if (!best || (h.duration || 0) < (best.duration || 0)) best = h
  }
  return best
}
