// Пуш «первое дело» — для тех, кто завёл привычки, но не отметил ни одной.
//
// Обычный reengage их не трогает: он зовёт вернуться к привычке, которую
// человек уже делал (MIN_PAST_COMPLETIONS). Здесь возвращаться не к чему —
// зовём сделать самое первое дело, коротко и без давления.
//
// Модуль чистый: решение принимается по уже загруженным данным, поэтому его
// можно проверить тестами без базы (firstHabit.test.ts, npm test).

const DAY_MS = 86_400_000

// Не больше двух таких пушей на человека за всё время.
export const FIRST_HABIT_MAX = 2
// Между первым и вторым — не меньше двух дней.
export const FIRST_HABIT_GAP_DAYS = 2
// Аккаунту не меньше суток: в день регистрации человек ещё осматривается.
export const FIRST_HABIT_MIN_AGE_DAYS = 1
// Зарегистрированным раньше — только один пуш, вариант «обновление».
export const FIRST_HABIT_FRESH_DAYS = 7
// Планка первого дела в минутах. Привычки короче — «галочки» («Выпить воду»,
// «Режим сна»): их не засекают таймером, а просто отмечают.
export const FIRST_HABIT_MINUTES = 2

export type FirstHabitVariant = 'first' | 'second' | 'update'

export type FirstHabitHabit = {
  id: string
  name: string
  duration: number | null
  context?: string | null
  completed_dates: string[] | null
  created_at?: string
}

export type FirstHabitPlan = {
  // false — у человека уже есть отметки, это не его ветка.
  candidate: boolean
  // Причина не отправлять; null — можно отправлять.
  skip: string | null
  // Какой текст ушёл бы. Считается и при skip — чтобы dry_run показывал текст.
  variant: FirstHabitVariant | null
  habit: FirstHabitHabit | null
  // Привычка-галочка: текст без минут, пуш открывает главную, а не таймер.
  checkbox: boolean
  // Минуты для таймера; у галочки — 0.
  minutes: number
}

export const hasAnyCompletion = (habits: FirstHabitHabit[]) =>
  habits.some((h) => (h.completed_dates || []).some(Boolean))

// Без длительности привычку таймером не засечь — считаем её галочкой.
export const isCheckbox = (h: FirstHabitHabit | null) => !h?.duration || h.duration < FIRST_HABIT_MINUTES

const len = (h: FirstHabitHabit) => (h.duration && h.duration > 0 ? h.duration : Infinity)
const shortest = (pool: FirstHabitHabit[]) =>
  [...pool].sort((a, b) => len(a) - len(b) || String(a.created_at || '').localeCompare(String(b.created_at || '')))[0]

// Сначала — самая короткая из тех, что можно сделать где угодно и засечь
// таймером (от 2 минут). Если таких нет — любая самая короткая.
export function pickFirstHabit(habits: FirstHabitHabit[]): FirstHabitHabit | null {
  if (!habits.length) return null
  const timed = habits.filter((h) => (h.context || 'anywhere') === 'anywhere' && !isCheckbox(h))
  return shortest(timed.length ? timed : habits)
}

// Две минуты, но не больше самой привычки; у галочки минут нет.
export const firstHabitMinutes = (h: FirstHabitHabit | null) =>
  isCheckbox(h) ? 0 : Math.min(FIRST_HABIT_MINUTES, h!.duration as number)

export function planFirstHabit(input: {
  habits: FirstHabitHabit[]
  // profiles.created_at; без него возраст аккаунта не проверить — не шлём.
  accountCreatedAt: string | null
  // sent_at прошлых пушей first_habit, в любом порядке.
  sentAt: string[]
  now: Date
  // Вариант «обновление» включается флагом после релиза.
  updateEnabled: boolean
}): FirstHabitPlan {
  const { habits, accountCreatedAt, now, updateEnabled } = input
  const none: FirstHabitPlan = {
    candidate: false,
    skip: 'has_completions',
    variant: null,
    habit: null,
    checkbox: false,
    minutes: 0,
  }
  if (hasAnyCompletion(habits)) return none

  const habit = pickFirstHabit(habits)
  const minutes = firstHabitMinutes(habit)
  const sent = [...input.sentAt].sort().reverse()
  const ageMs = accountCreatedAt ? now.getTime() - new Date(accountCreatedAt).getTime() : NaN
  const fresh = ageMs <= FIRST_HABIT_FRESH_DAYS * DAY_MS

  const variant: FirstHabitVariant = !fresh ? 'update' : sent.length ? 'second' : 'first'
  const checkbox = Boolean(habit) && isCheckbox(habit)
  const plan = (skip: string | null): FirstHabitPlan => ({ candidate: true, skip, variant, habit, checkbox, minutes })

  if (!habit) return plan('no_habits')
  if (!Number.isFinite(ageMs)) return plan('no_signup_date')
  if (ageMs < FIRST_HABIT_MIN_AGE_DAYS * DAY_MS) return plan('account_too_new')
  if (sent.length >= FIRST_HABIT_MAX) return plan('first_habit_limit')

  if (!fresh) {
    // Старым аккаунтам — один пуш за всё время, и только после релиза.
    if (sent.length) return plan('first_habit_limit')
    if (!updateEnabled) return plan('update_disabled')
    return plan(null)
  }

  // Крон ходит раз в сутки в одно и то же время, но запуск может сдвинуться на
  // секунды или минуты — допуск в час, чтобы второй пуш не съезжал на день.
  if (sent.length && now.getTime() - new Date(sent[0]).getTime() < FIRST_HABIT_GAP_DAYS * DAY_MS - 3600_000) {
    return plan('first_habit_too_soon')
  }
  return plan(null)
}
