import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  todayHabits,
  todayTasks,
  wakeWins,
  winsCard,
  nextStep,
  hideUntil,
  dailyIndex,
  localDayOf,
  countedStreak,
  coachTemplate,
} from './homeFeed.js'

const NOW = new Date(2026, 11, 10, 14, 0).getTime() // 10 декабря, 14:00 местного
const H = 3_600_000

const ev = (type, msAgo, extra = {}) => ({
  type,
  payload: extra.payload || {},
  created_at: new Date(NOW - msAgo).toISOString(),
})

test('todayHabits: невыполненные сверху, выполненные внизу, не больше 6', () => {
  const p = (id) => ({ id })
  const r = todayHabits({ ranked: [p(1), p(2), p(3), p(4), p(5)], done: [p(6), p(7)] })
  assert.deepEqual(
    r.items.map((i) => [i.habit.id, i.done]),
    [[1, false], [2, false], [3, false], [4, false], [5, false], [6, true]],
  )
  assert.equal(r.more, 1)
  assert.equal(todayHabits({ ranked: [p(1)], done: [] }).more, 0)
})

test('todayTasks: невыполненные первыми, максимум 3', () => {
  const r = todayTasks([
    { id: 'a', done: true },
    { id: 'b', done: false },
    { id: 'c', done: false },
    { id: 'd', done: false },
  ])
  assert.deepEqual(r.items.map((t) => t.id), ['b', 'c', 'd'])
  assert.equal(r.more, 1)
})

test('wakeWins: считает только выбор дела, по местным дням', () => {
  const w = wakeWins(
    [
      ev('wake_shown', 2 * H),
      ev('wake_habit_started', 1 * H),
      ev('wake_action_started', 2 * H),
      ev('wake_habit_completed', 1 * H), // выполнение не считается отдельной победой
      ev('wake_habit_started', 24 * H), // вчера
      ev('wake_action_started', 5 * 24 * H), // в пределах недели
      ev('wake_habit_started', 8 * 24 * H), // старше недели
    ],
    NOW,
  )
  assert.deepEqual(w, { shownRecently: true, today: 2, yesterday: 1, week: 4 })
})

test('wakeWins: время баннера берётся из payload.at', () => {
  const at = NOW - 26 * H // позавчера по местному времени при created_at «сейчас»
  const w = wakeWins([{ type: 'wake_habit_started', payload: { at }, created_at: new Date(NOW).toISOString() }], NOW)
  assert.equal(w.today, 0)
  assert.equal(w.week, 1)
  assert.equal(localDayOf(at) < localDayOf(NOW), true)
})

test('wakeWins: без wake_shown за 14 дней перехват не считается показанным', () => {
  assert.equal(wakeWins([ev('wake_shown', 15 * 24 * H)], NOW).shownRecently, false)
})

test('winsCard: без настройки или без побед — нет карточки; сегодня важнее недели', () => {
  assert.equal(winsCard({ wins: { today: 0, week: 3 }, configured: false }), null)
  assert.equal(winsCard({ wins: { today: 0, week: 0 }, configured: true }), null)
  assert.deepEqual(winsCard({ wins: { today: 2, week: 5 }, configured: true }), { n: 2, period: 'today' })
  assert.deepEqual(winsCard({ wins: { today: 0, week: 5 }, configured: true }), { n: 5, period: 'week' })
})

test('nextStep: приоритет и скрытие', () => {
  const base = {
    hour: 20,
    reflectedToday: false,
    antiScrollSupported: true,
    antiScrollConfigured: false,
    inChallenge: false,
    everJoined: false,
    goals: 0,
    hidden: {},
    now: NOW,
  }
  assert.equal(nextStep(base), 'reflection')
  assert.equal(nextStep({ ...base, hour: 10 }), 'antiscroll')
  assert.equal(nextStep({ ...base, hour: 10, antiScrollSupported: false }), 'challenge')
  assert.equal(nextStep({ ...base, hour: 10, antiScrollConfigured: true, everJoined: true }), 'goal')
  assert.equal(nextStep({ ...base, hour: 10, antiScrollConfigured: true, inChallenge: true, goals: 2 }), null)
  // Скрытый шаг уступает следующему.
  assert.equal(nextStep({ ...base, hidden: { reflection: NOW + 1 } }), 'antiscroll')
  assert.equal(nextStep({ ...base, hidden: { reflection: NOW - 1 } }), 'reflection')
})

test('hideUntil: рефлексия — до полуночи, остальное — на 7 дней', () => {
  const midnight = new Date(2026, 11, 11, 0, 0).getTime()
  assert.equal(hideUntil('reflection', NOW), midnight)
  assert.equal(hideUntil('goal', NOW), NOW + 7 * 24 * H)
})

test('dailyIndex: одна фраза на день, по кругу', () => {
  const a = dailyIndex(6, NOW)
  assert.equal(dailyIndex(6, NOW + 3 * H), a)
  assert.equal(dailyIndex(6, NOW + 24 * H), (a + 1) % 6)
})

test('countedStreak: серия до сегодня, незасчитанный сегодня её не обрывает', () => {
  assert.equal(countedStreak(['done', 'missed', 'done', 'done', 'today']), 2)
  assert.equal(countedStreak(['done', 'done', 'done']), 3)
  assert.equal(countedStreak(['done', 'missed', 'today']), 0)
  assert.equal(countedStreak([]), 0)
})

test('coachTemplate: первый подходящий с позиции дня, иначе null', () => {
  const cells = (n) => [...Array(30 - n).fill('missed'), ...Array(n).fill('done')]
  const base = {
    state: 'counted',
    wins: { yesterday: 2 },
    challenge: { title: 'Чтение', day: 5, days: 30, done: 3, members: 8 },
    discipline: { pct: 90, eligible_days: 20, days: cells(5) },
  }
  // За четыре дня подряд — все четыре шаблона по разу.
  const DAY = 24 * H
  const keys = [0, 1, 2, 3].map((i) => coachTemplate({ ...base, now: NOW + i * DAY }).key).sort()
  assert.deepEqual(keys, ['challengeDone', 'pct', 'streak', 'wins'])
  // Ничего не подошло.
  assert.equal(
    coachTemplate({ state: 'today', wins: null, challenge: null, discipline: { pct: 50, eligible_days: 3, days: cells(1) }, now: NOW }),
    null,
  )
  // В челлендже сегодня ещё никого — без второй фразы.
  const onlyChallenge = { ...base, wins: null, discipline: { pct: 0, eligible_days: 0, days: [] } }
  assert.equal(coachTemplate({ ...onlyChallenge, challenge: { ...base.challenge, done: 0 }, now: NOW }).key, 'challenge')
  // twice: про вчерашние победы не пишем.
  const twice = { ...base, state: 'twice', challenge: null, discipline: { pct: 0, eligible_days: 0, days: [] } }
  for (let i = 0; i < 4; i++) assert.equal(coachTemplate({ ...twice, now: NOW + i * DAY }), null)
})

test('todayHabits: привычка из главной кнопки в список не попадает', () => {
  const p = (id) => ({ id: `h${id}` })
  const r = todayHabits({ ranked: [p(1), p(2)], done: [p(3)], exclude: 'h1' })
  assert.deepEqual(r.items.map((i) => i.habit.id), ['h2', 'h3'])
  assert.equal(todayHabits({ ranked: [p(1)], done: [], exclude: 'h1' }).items.length, 0)
})
