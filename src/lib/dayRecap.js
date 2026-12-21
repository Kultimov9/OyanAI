// Итог дня, собранный без участия человека: что сделано, минуты на себя,
// победы над лентой, день челленджа и дисциплина. Тот же итог рисует сторис
// дня (src/lib/dayCard.js). Чистые функции — подписи и язык на экране.

import { userDiscipline } from './discipline.js'
import { challengeDay } from './challenges.js'

// Сколько дел помещается на сторис.
export const STORY_ITEMS = 5

// Челлендж, который шёл в этот день: из нескольких — тот, чья привычка в
// этот день отмечена, иначе первый идущий.
export function challengeOfDay(challenges, day, doneHabitIds = new Set()) {
  const running = (challenges || [])
    .map((c) => ({ c, d: challengeDay(c.start_date, c.days, day) }))
    .filter(({ d }) => d.state === 'active')
  if (!running.length) return null
  const pick = running.find(({ c }) => doneHabitIds.has(c.habit_id)) || running[0]
  return {
    id: pick.c.id,
    title: pick.c.title,
    emoji: pick.c.emoji || '',
    day: pick.d.day,
    total: pick.c.days,
    checked: doneHabitIds.has(pick.c.habit_id),
  }
}

// day       — YYYY-MM-DD (та же конвенция, что completed_dates и дисциплина);
// habits    — [{ id, name, emoji, completedDates }];
// tasks     — [{ id, text, done, date }]: в итог идут выполненные за этот день;
// signupAt  — profiles.created_at;
// challenges — мои челленджи (my_challenges.mine);
// stats     — { wins, minutes } из базы за этот день или null (не загрузилось).
export function buildDayRecap({ day, habits, tasks, signupAt, challenges, stats }) {
  const doneHabits = (habits || []).filter((h) => (h.completedDates || []).includes(day))
  const doneTasks = (tasks || []).filter((t) => t.done && t.date === day)
  const doneIds = new Set(doneHabits.map((h) => h.id))
  const items = [
    ...doneHabits.map((h) => `${h.emoji || ''} ${h.name || ''}`.trim()),
    ...doneTasks.map((t) => String(t.text || '').trim()),
  ].filter(Boolean)
  return {
    day,
    habits: doneHabits.map((h) => ({ id: h.id, emoji: h.emoji || '', name: h.name || '' })),
    tasks: doneTasks.map((t) => ({ id: t.id, text: t.text || '' })),
    items,
    minutes: Math.max(0, Math.round(stats?.minutes || 0)),
    wins: Math.max(0, stats?.wins || 0),
    challenge: challengeOfDay(challenges, day, doneIds),
    discipline: userDiscipline({ habits, tasks, signupAt }, { today: day }),
  }
}

// Список дел для сторис: не больше max, остаток — числом («и ещё 2»).
export function storyItems(items, max = STORY_ITEMS) {
  const list = items || []
  return { shown: list.slice(0, max), more: Math.max(0, list.length - max) }
}
