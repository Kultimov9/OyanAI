import { test } from 'node:test'
import assert from 'node:assert/strict'
import { timerSource, deedsToday, meaningLine, ordinal, nextHabit, formatClock, spinRate } from './flywheel.js'

test('timerSource: онбординг, пуш, перехват, челлендж, главная', () => {
  assert.equal(timerSource({ from: 'first', min: '2' }), 'onboarding')
  assert.equal(timerSource({ min: '5', re: 'abc' }), 'reengage')
  assert.equal(timerSource({ from: 'wake', app: 'instagram' }), 'wake')
  assert.equal(timerSource({}, { challengeId: 'c1' }), 'challenge')
  assert.equal(timerSource({ auto: '1' }, { challengeId: null }), 'home')
  assert.equal(timerSource({ from: 'discipline', min: '2' }), 'home')
})

test('deedsToday: привычки по UTC-дню, задачи по локальному', () => {
  const s = {
    habits: [{ completedDates: ['2026-12-21'] }, { completedDates: ['2026-12-20'] }],
    tasks: [
      { done: true, date: '2026-12-22' },
      { done: false, date: '2026-12-22' },
      { done: true, date: '2026-12-21' },
    ],
  }
  assert.equal(deedsToday(s, '2026-12-21', '2026-12-22'), 2)
})

test('meaningLine: день не засчитан — сколько осталось', () => {
  const r = meaningLine({ challenge: null, dayDone: false, deeds: 0, habitDoneToday: false, remainingSec: 90 })
  assert.deepEqual(r, { key: 'timer.meaningLeft', params: { time: '1:30' } })
})

test('meaningLine: день засчитан — порядковый номер дела или оборот маховика', () => {
  assert.deepEqual(meaningLine({ dayDone: true, deeds: 2, habitDoneToday: false, remainingSec: 60 }), {
    key: 'timer.meaningNth',
    params: { n: 3 },
  })
  // Повтор уже отмеченной привычки — номер не растёт.
  assert.deepEqual(meaningLine({ dayDone: true, deeds: 1, habitDoneToday: true, remainingSec: 60 }), {
    key: 'timer.meaningTurn',
    params: {},
  })
})

test('meaningLine: челлендж важнее остального', () => {
  const r = meaningLine({ challenge: { title: '30 дней чтения', done: 4, total: 6 }, dayDone: false, deeds: 0, remainingSec: 10 })
  assert.equal(r.key, 'timer.meaningChallenge')
  assert.deepEqual(r.params, { title: '30 дней чтения', done: 4, total: 6 })
})

test('ordinal: ru, kk, en', () => {
  assert.equal(ordinal(3, 'ru'), '3-е')
  assert.deepEqual([1, 2, 3, 6, 9, 10, 20, 50, 100].map((n) => ordinal(n, 'kk')), [
    '1-ші', '2-ші', '3-ші', '6-шы', '9-шы', '10-шы', '20-шы', '50-ші', '100-ші',
  ])
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22].map((n) => ordinal(n, 'en')), [
    '1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd',
  ])
})

test('nextHabit: самая короткая из несделанных и непропущенных', () => {
  const habits = [
    { id: 'a', duration: 10, completedDates: [] },
    { id: 'b', duration: 3, completedDates: ['2026-12-21'] },
    { id: 'c', duration: 5, completedDates: [] },
    { id: 'd', duration: 2, completedDates: [] },
    { id: 'e', duration: 1, completedDates: [] },
  ]
  const r = nextHabit(habits, { today: '2026-12-21', skipped: { e: '2026-12-21' }, currentId: 'd' })
  assert.equal(r.id, 'c')
  assert.equal(nextHabit([{ id: 'x', completedDates: ['2026-12-21'] }], { today: '2026-12-21', currentId: 'y' }), null)
})

test('formatClock и spinRate', () => {
  assert.equal(formatClock(0), '0:00')
  assert.equal(formatClock(125), '2:05')
  assert.equal(formatClock(-4), '0:00')
  assert.equal(spinRate(0), 1)
  assert.equal(spinRate(1), 4)
  assert.equal(spinRate(2), 4)
})
