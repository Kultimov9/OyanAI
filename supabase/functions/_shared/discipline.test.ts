// Тесты правила дисциплины. Запуск: npm test
// (node --experimental-strip-types --test; Deno этот файл не деплоит — его
// никто не импортирует).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { discipline, shiftDay, dayKey, countedDays } from './discipline.ts'

const TODAY = '2026-12-07'
const ago = (n: number) => shiftDay(TODAY, -n)

test('dayKey и shiftDay: UTC-день и сдвиг через границу месяца', () => {
  assert.equal(dayKey(new Date('2026-12-07T23:30:00Z')), '2026-12-07')
  assert.equal(shiftDay('2026-12-01', -1), '2026-11-30')
  assert.equal(shiftDay('2026-02-28', 1), '2026-03-01')
})

test('новичок без отметок: 0 из 0, сегодня не портит процент', () => {
  const r = discipline({ habitDates: [[]], taskDates: [], signupDay: TODAY, today: TODAY })
  assert.equal(r.done_days, 0)
  assert.equal(r.eligible_days, 0)
  assert.equal(r.pct, 0)
  assert.equal(r.done_today, false)
  assert.equal(r.missed_yesterday, false)
  assert.equal(r.days.length, 30)
  assert.equal(r.days[29], 'today')
  assert.equal(r.days.filter((c) => c === 'before_signup').length, 29)
})

test('новичок с отметкой сегодня: 1 из 1, 100%', () => {
  const r = discipline({ habitDates: [[TODAY]], signupDay: TODAY, today: TODAY })
  assert.deepEqual([r.done_days, r.eligible_days, r.pct, r.done_today], [1, 1, 100, true])
  assert.equal(r.days[29], 'done')
})

test('30 дней с пропусками', () => {
  // Зарегистрирован давно; засчитаны все дни, кроме 1, 5, 6, 10 и 20 дней назад.
  const gaps = new Set([1, 5, 6, 10, 20])
  const dates = Array.from({ length: 30 }, (_, i) => i).filter((i) => !gaps.has(i)).map(ago)
  const r = discipline({ habitDates: [dates], signupDay: '2026-01-01', today: TODAY })
  assert.equal(r.eligible_days, 30)
  assert.equal(r.done_days, 25)
  assert.equal(r.pct, 83)
  assert.equal(r.missed_yesterday, true)
  assert.equal(r.days[28], 'missed') // вчера
  assert.equal(r.days[0], 'done') // 29 дней назад
})

test('сегодня не сделано — процент не падает', () => {
  const dates = Array.from({ length: 29 }, (_, i) => ago(i + 1))
  const r = discipline({ habitDates: [dates], signupDay: '2026-01-01', today: TODAY })
  assert.equal(r.done_days, 29)
  assert.equal(r.eligible_days, 29)
  assert.equal(r.pct, 100)
  assert.equal(r.done_today, false)
  assert.equal(r.days[29], 'today')
})

test('день только с выполненной задачей засчитан', () => {
  const r = discipline({ habitDates: [[]], taskDates: [ago(1)], signupDay: ago(2), today: TODAY })
  assert.equal(r.days[28], 'done')
  assert.equal(r.missed_yesterday, false)
  assert.deepEqual([r.done_days, r.eligible_days], [1, 2]) // 2 дня назад пусто
})

test('день только с привычкой челленджа засчитан', () => {
  // Привычка челленджа — обычная строка habits, её даты идут отдельным массивом.
  const own = [ago(3)]
  const challenge = [ago(2), TODAY]
  const r = discipline({ habitDates: [own, challenge], signupDay: ago(3), today: TODAY })
  assert.deepEqual(r.days.slice(-4), ['done', 'done', 'missed', 'done'])
  assert.deepEqual([r.done_days, r.eligible_days, r.pct], [3, 4, 75])
})

test('дубли дат считаются один раз', () => {
  const r = discipline({
    habitDates: [[ago(1), ago(1)], [ago(1)]],
    taskDates: [ago(1), ago(1)],
    signupDay: ago(1),
    today: TODAY,
  })
  assert.deepEqual([r.done_days, r.eligible_days], [1, 1])
  assert.equal(countedDays([[ago(1), ago(1)], [ago(1)]], [ago(1)]).size, 1)
})

test('окно не раньше регистрации; отметка раньше регистрации сдвигает начало', () => {
  const r = discipline({ habitDates: [[ago(3)]], signupDay: ago(2), today: TODAY })
  assert.equal(r.days.filter((c) => c !== 'before_signup').length, 4)
  assert.equal(r.days[26], 'done')
})

test('отметки старше окна в окно не попадают; будущие дни игнорируются', () => {
  const r = discipline({ habitDates: [[ago(40), shiftDay(TODAY, 1)]], signupDay: ago(60), today: TODAY })
  assert.deepEqual([r.done_days, r.eligible_days], [0, 29])
})

test('неделя: окно 7 дней, засчитанные дни', () => {
  const r = discipline({ habitDates: [[ago(0), ago(2), ago(3), ago(6), ago(7)]], signupDay: ago(30), today: TODAY, days: 7 })
  assert.equal(r.days.length, 7)
  assert.equal(r.done_days, 4)
})
