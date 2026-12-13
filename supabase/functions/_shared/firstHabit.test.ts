// Тесты пуша «первое дело». Запуск: npm test
// (node --experimental-strip-types --test; Deno этот файл не деплоит — его
// никто не импортирует).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planFirstHabit, pickFirstHabit, firstHabitMinutes, type FirstHabitHabit } from './firstHabit.ts'
import { dict, fill, plural } from './i18n.ts'

const NOW = new Date('2026-12-12T14:00:00Z')
const H = 3600_000
const D = 24 * H
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()

const habit = (p: Partial<FirstHabitHabit> = {}): FirstHabitHabit => ({
  id: p.id || 'h1',
  name: p.name || 'Чтение',
  duration: p.duration === undefined ? 10 : p.duration,
    context: p.context === undefined ? 'anywhere' : p.context,
  completed_dates: p.completed_dates || [],
  created_at: p.created_at || ago(3 * D),
})

const plan = (o: { habits?: FirstHabitHabit[]; created?: string | null; sent?: string[]; update?: boolean } = {}) =>
  planFirstHabit({
    habits: o.habits || [habit()],
    accountCreatedAt: o.created === undefined ? ago(3 * D) : o.created,
    sentAt: o.sent || [],
    now: NOW,
    updateEnabled: !!o.update,
  })

test('есть хоть одна отметка — не кандидат', () => {
  const r = plan({ habits: [habit(), habit({ id: 'h2', completed_dates: ['2026-12-01'] })] })
  assert.equal(r.candidate, false)
})

test('без привычек — пропуск', () => {
  const r = plan({ habits: [] })
  assert.equal(r.candidate, true)
  assert.equal(r.skip, 'no_habits')
})

test('аккаунт моложе суток — пропуск', () => {
  assert.equal(plan({ created: ago(20 * H) }).skip, 'account_too_new')
  assert.equal(plan({ created: null }).skip, 'no_signup_date')
})

test('новый аккаунт: первый пуш', () => {
  const r = plan({ created: ago(2 * D) })
  assert.equal(r.skip, null)
  assert.equal(r.variant, 'first')
  assert.equal(r.minutes, 2)
})

test('второй — не раньше чем через 2 дня, с допуском на сдвиг крона', () => {
  assert.equal(plan({ sent: [ago(1 * D)] }).skip, 'first_habit_too_soon')
  const ok = plan({ sent: [ago(2 * D - 5 * 60_000)] })
  assert.equal(ok.skip, null)
  assert.equal(ok.variant, 'second')
})

test('больше двух — никогда', () => {
  assert.equal(plan({ created: ago(6 * D), sent: [ago(4 * D), ago(2 * D)] }).skip, 'first_habit_limit')
})

test('старый аккаунт: только «обновление», только с флагом и только один раз', () => {
  const off = plan({ created: ago(30 * D) })
  assert.equal(off.variant, 'update')
  assert.equal(off.skip, 'update_disabled')
  assert.equal(plan({ created: ago(30 * D), update: true }).skip, null)
  assert.equal(plan({ created: ago(30 * D), update: true, sent: [ago(10 * D)] }).skip, 'first_habit_limit')
})

test('привычка: самая короткая из «где угодно» от 2 минут', () => {
  const water = habit({ id: 'water', duration: 1 })
  const home = habit({ id: 'home', duration: 3, context: 'home' })
  const long = habit({ id: 'long', duration: 20 })
  const short = habit({ id: 'short', duration: 5 })
  const none = habit({ id: 'none', duration: null })
  assert.equal(pickFirstHabit([long, water, home, none, short])?.id, 'short')
})

test('нет «где угодно» от 2 минут — любая самая короткая', () => {
  const water = habit({ id: 'water', duration: 1 })
  const home = habit({ id: 'home', duration: 3, context: 'home' })
  assert.equal(pickFirstHabit([home, water])?.id, 'water')
  assert.equal(pickFirstHabit([home, habit({ id: 'home2', duration: 15, context: 'home' })])?.id, 'home')
})

test('минуты: 2, но не больше привычки; у галочки — 0', () => {
  assert.equal(firstHabitMinutes(habit({ duration: 10 })), 2)
  assert.equal(firstHabitMinutes(habit({ duration: 2 })), 2)
  assert.equal(firstHabitMinutes(habit({ duration: 1 })), 0)
  assert.equal(firstHabitMinutes(habit({ duration: null })), 0)
})

test('галочка: план помечен checkbox, таймерная — нет', () => {
  const water = plan({ habits: [habit({ id: 'water', duration: 1 }), habit({ id: 'h', duration: 3, context: 'home' })] })
  assert.equal(water.habit?.id, 'water')
  assert.equal(water.checkbox, true)
  assert.equal(water.minutes, 0)
  const timed = plan({ habits: [habit({ duration: 7 })] })
  assert.equal(timed.checkbox, false)
  assert.equal(timed.minutes, 2)
})

test('тексты на трёх языках подставляют привычку и минуты', () => {
  for (const lang of ['ru', 'kk', 'en']) {
    const d = dict(lang)
    for (const key of ['firstHabit1', 'firstHabit2', 'firstHabitUpdate'] as const) {
      // Цифра минут — только из {minutes}, не зашита в текст.
      assert.ok(!/\d/.test(d[key]), `${lang}.${key}`)
      const text = fill(d[key], { habit: 'X', minutes: 3, minuteWord: plural(3, d.minuteWordNom) })
      assert.ok(!/\{\w+\}/.test(text), `${lang}.${key}: ${text}`)
      assert.ok(text.includes('X') && text.includes('3'), `${lang}.${key}: ${text}`)
    }
    for (const key of ['firstHabit1Check', 'firstHabit2Check', 'firstHabitUpdateCheck'] as const) {
      assert.ok(!/\d|\{minutes\}|\{minuteWord\}/.test(d[key]), `${lang}.${key}`)
      const text = fill(d[key], { habit: 'X' })
      assert.ok(!/\{\w+\}/.test(text) && text.includes('X'), `${lang}.${key}: ${text}`)
    }
  }
  const ru = dict('ru')
  assert.equal(
    fill(ru.firstHabit1, { habit: 'Чтение', minutes: 2, minuteWord: plural(2, ru.minuteWordNom) }),
    'Первая клетка ждёт. 2 минуты «Чтение» — и день засчитан.',
  )
  assert.equal(plural(1, ru.minuteWordNom), 'минута')
})
