import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildDayRecap, challengeOfDay, storyItems } from './dayRecap.js'
import {
  obstacleKey,
  normalizeObstacles,
  moodCalendar,
  obstaclesForPrompt,
  notePromptIndex,
} from './reflection.js'

const DAY = '2026-01-05'

const habits = [
  { id: 'h1', name: 'Зарядка', emoji: '🏃', completedDates: ['2026-01-04', DAY] },
  { id: 'h2', name: 'Чтение', emoji: '📚', completedDates: ['2026-01-03'] },
  { id: 'h3', name: '10 минут дисциплины', emoji: '🔥', completedDates: [DAY] },
]
const tasks = [
  { id: 't1', text: 'Позвонить маме', done: true, date: DAY },
  { id: 't2', text: 'Отчёт', done: false, date: DAY },
  { id: 't3', text: 'Вчерашнее', done: true, date: '2026-01-04' },
]
const january = {
  id: 'c1',
  title: 'Январь дисциплины',
  emoji: '🔥',
  start_date: '2026-01-01',
  days: 31,
  habit_id: 'h3',
}

test('итог дня: сделанные привычки и задачи за этот день', () => {
  const r = buildDayRecap({
    day: DAY,
    habits,
    tasks,
    signupAt: '2026-01-01',
    challenges: [],
    stats: null,
  })
  assert.deepEqual(r.items, ['🏃 Зарядка', '🔥 10 минут дисциплины', 'Позвонить маме'])
  assert.equal(r.minutes, 0)
  assert.equal(r.wins, 0)
  assert.equal(r.challenge, null)
})

test('итог дня: минуты и победы над лентой из базы', () => {
  const r = buildDayRecap({
    day: DAY,
    habits,
    tasks,
    signupAt: null,
    challenges: [],
    stats: { wins: 3, minutes: 12.6 },
  })
  assert.equal(r.wins, 3)
  assert.equal(r.minutes, 13)
})

test('итог дня: дисциплина считается на этот день, а не на сегодня', () => {
  const r = buildDayRecap({
    day: DAY,
    habits,
    tasks,
    signupAt: '2026-01-01',
    challenges: [],
    stats: null,
  })
  // 1–5 января: отметки 3, 4, 5 → 3 из 5.
  assert.equal(r.discipline.done_days, 3)
  assert.equal(r.discipline.eligible_days, 5)
  assert.equal(r.discipline.days.at(-1), 'done')
})

test('челлендж: день N из M и отметка своей привычки', () => {
  const r = buildDayRecap({
    day: DAY,
    habits,
    tasks,
    signupAt: null,
    challenges: [january],
    stats: null,
  })
  assert.deepEqual(r.challenge, {
    id: 'c1',
    title: 'Январь дисциплины',
    emoji: '🔥',
    day: 5,
    total: 31,
    checked: true,
  })
})

test('челлендж: до старта и после конца — не в итоге', () => {
  assert.equal(challengeOfDay([january], '2025-12-31'), null)
  assert.equal(challengeOfDay([january], '2026-02-01'), null)
  assert.equal(challengeOfDay([january], '2026-01-31').day, 31)
})

test('челлендж: из нескольких — тот, где отмечена привычка', () => {
  const other = { ...january, id: 'c2', title: 'Другой', habit_id: 'hx' }
  assert.equal(challengeOfDay([other, january], DAY, new Set(['h3'])).id, 'c1')
  assert.equal(challengeOfDay([other, january], DAY, new Set()).id, 'c2')
})

test('сторис: не больше пяти дел, остаток числом', () => {
  const items = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
  assert.deepEqual(storyItems(items), { shown: ['a', 'b', 'c', 'd', 'e'], more: 2 })
  assert.deepEqual(storyItems(['a']), { shown: ['a'], more: 0 })
})

test('препятствия: старые строки на трёх языках → ключи', () => {
  assert.equal(obstacleKey('Забыл'), 'forgot')
  assert.equal(obstacleKey('Ұмыттым'), 'forgot')
  assert.equal(obstacleKey('Отвлёкся на телефон'), 'phone')
  assert.equal(obstacleKey('Distracted by my phone'), 'phone')
  assert.equal(obstacleKey(' Не было времени '), 'no_time')
  assert.equal(obstacleKey('no_mood'), 'no_mood')
  // Незнакомое не теряется.
  assert.equal(obstacleKey('Гости'), 'Гости')
})

test('препятствия: без повторов и пустых, в порядке экрана', () => {
  assert.deepEqual(
    normalizeObstacles(['Не было времени', 'Забыл', 'forgot', '', null, 'Гости', 'Не было сил']),
    ['no_energy', 'no_time', 'forgot', 'Гости'],
  )
  assert.deepEqual(normalizeObstacles(null), [])
})

test('препятствия в AI-промпте — по-русски', () => {
  assert.equal(obstaclesForPrompt(['phone', 'Ұмыттым']), 'отвлекал телефон, вылетело из головы')
  assert.equal(obstaclesForPrompt([]), 'ничего')
})

test('календарь настроения: 30 дней до сегодня, пустые — null', () => {
  const cells = moodCalendar(
    [
      { date: '2026-01-05', mood: 'great' },
      { date: '2026-01-01', mood: 'tired' },
      { date: '2026-01-03', mood: null },
    ],
    '2026-01-05',
  )
  assert.equal(cells.length, 30)
  assert.deepEqual(cells.at(-1), { day: '2026-01-05', mood: 'great' })
  assert.deepEqual(cells.at(-3), { day: '2026-01-03', mood: 'none' })
  assert.deepEqual(cells.at(-5), { day: '2026-01-01', mood: 'tired' })
  assert.equal(cells.at(-2).mood, null)
  assert.equal(cells[0].day, '2025-12-07')
})

test('подсказка заметки: одна на день, в пределах списка', () => {
  assert.equal(notePromptIndex(DAY, 3), notePromptIndex(DAY, 3))
  for (const d of ['2026-01-01', '2026-01-02', '2026-01-03']) {
    const i = notePromptIndex(d, 3)
    assert.ok(i >= 0 && i < 3)
  }
  assert.notEqual(notePromptIndex('2026-01-01', 3), notePromptIndex('2026-01-02', 3))
})
