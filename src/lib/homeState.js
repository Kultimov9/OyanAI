// Главный блок главного экрана: состояние, одна привычка для кнопки и порядок
// остальных невыполненных (список «Сегодня» — src/lib/homeFeed.js).
// Без Vue и сети — только данные стора и дисциплина (discipline.ts).
//
// Состояния:
//   none     — привычек нет вовсе (кнопка «Добавить первую привычку»);
//   first    — ни одной отметки за всё время;
//   twice    — вчера пусто, сегодня ещё не засчитано;
//   today    — сегодня ещё не засчитано;
//   counted  — сегодня засчитано, есть невыполненные привычки;
//   all_done — все привычки на сегодня сделаны.

import { shiftDay } from './discipline'

// «Чаще всего выполнялась» считаем за столько последних дней.
const RECENT_DAYS = 14
// В варианте «не два подряд» — короткая планка.
const TWICE_MAX_MIN = 2

// Сколько раз привычка выполнена за последние RECENT_DAYS дней (включая сегодня).
function recentCount(habit, today) {
  const from = shiftDay(today, -(RECENT_DAYS - 1))
  return (habit.completedDates || []).filter((d) => d >= from && d <= today).length
}

// Порядок предложения невыполненных привычек:
//   сначала те, что можно сделать где угодно; «дома» — после них;
//   twice — самая короткая; иначе — чаще всего за 14 дней, при равенстве короче.
// Пропущенные сегодня («Пропустить сегодня») уходят в конец.
export function rankHabits(pending, { state, today, skipped = {} }) {
  const dur = (h) => h.duration || 0
  return [...pending].sort((a, b) => {
    const skipA = skipped[a.id] === today ? 1 : 0
    const skipB = skipped[b.id] === today ? 1 : 0
    if (skipA !== skipB) return skipA - skipB
    const homeA = a.context === 'home' ? 1 : 0
    const homeB = b.context === 'home' ? 1 : 0
    if (homeA !== homeB) return homeA - homeB
    if (state !== 'twice') {
      const diff = recentCount(b, today) - recentCount(a, today)
      if (diff) return diff
    }
    return dur(a) - dur(b)
  })
}

// Всё для главного блока.
//   habits     — привычки стора ({ id, duration, context, completedDates });
//   tasks      — задачи стора ({ done }) — для «первой отметки за всё время»;
//   discipline — результат discipline() за сегодня;
//   today      — строка дня (dayKey);
//   skipped    — store.skippedHabits.
export function homeState({ habits, tasks, discipline, today, skipped }) {
  const pending = (habits || []).filter((h) => !(h.completedDates || []).includes(today))
  const everDone =
    (habits || []).some((h) => (h.completedDates || []).length > 0) || (tasks || []).some((t) => t.done)

  let state
  if (!habits?.length) state = 'none'
  else if (!everDone) state = 'first'
  else if (!pending.length) state = 'all_done'
  else if (discipline.done_today) state = 'counted'
  else if (discipline.missed_yesterday) state = 'twice'
  else state = 'today'

  const ranked = rankHabits(pending, { state, today, skipped })
  const habit = ranked[0] || null
  const minutes = habit ? (state === 'twice' ? Math.min(TWICE_MAX_MIN, habit.duration || TWICE_MAX_MIN) : habit.duration || 5) : 0
  return {
    state,
    habit,
    minutes,
    // Все невыполненные в порядке предложения; первая — на кнопке.
    ranked,
    pendingCount: pending.length,
  }
}
