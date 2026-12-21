// Челленджи: шаблоны, даты старта, коды и перевод ошибок RPC. Без Vue и сети.
// Сами лимиты живут в базе (challenge_limits() в supabase/challenges.sql).

import { addDays, dayDiff, parseDay } from './dates.js'

export const CHALLENGE_DAYS = [7, 14, 21, 30]

// Шаблоны «в одно нажатие». Тексты — в i18n (challenge.templates.<id>).
export const TEMPLATES = [
  { id: 'read', emoji: '📚', minutes: 10, days: 30 },
  { id: 'warmup', emoji: '💪', minutes: 5, days: 21 },
  { id: 'english', emoji: '📘', minutes: 10, days: 30 },
  { id: 'morning', emoji: '🌅', minutes: 10, days: 30 },
  { id: 'walk', emoji: '🚶', minutes: 15, days: 14 },
]

export const EMOJIS = ['🔥', '📚', '💪', '📘', '🌅', '🚶', '🧘', '🏃', '💧', '✍️', '🎯', '🌙']

// «Сегодня» челленджа — в той же конвенции, что отметки привычек
// (completed_dates пишутся как toISOString().slice(0, 10), то есть по UTC):
// иначе день чекина и день отметки разойдутся. Пара в базе — challenge_today().
export const challengeToday = () => new Date().toISOString().slice(0, 10)

// Адрес приглашения: страница лендинга, оттуда — в приложение или в App Store.
export const SITE = 'https://oyan-app.netlify.app'
export const challengeLink = (code) => `${SITE}/c/${code}`

// Код из ввода или ссылки: «k7m2qx», «K7M2QX», «…/c/K7M2QX», «oyan://join?c=K7M2QX».
export function normalizeCode(input) {
  const s = String(input || '').trim()
  const fromLink = s.match(/(?:\/c\/|[?&]c=)([A-Za-z0-9]+)/)
  return (fromLink ? fromLink[1] : s).replace(/[\s-]/g, '').toUpperCase()
}

// Состояние по дням: до старта, идёт (день N), закончился.
export function challengeDay(start, days, today = challengeToday()) {
  const n = dayDiff(today, start) + 1
  if (n < 1) return { state: 'soon', startsIn: 1 - n }
  if (n > days) return { state: 'ended' }
  return { state: 'active', day: n }
}

// Варианты старта при создании: сегодня, завтра, ближайший понедельник и
// 1 января — если он в пределах полутора месяцев.
export function startOptions(today = challengeToday()) {
  const d = parseDay(today)
  const toMonday = ((8 - d.getDay()) % 7) || 7
  const opts = [
    { id: 'today', date: today },
    { id: 'tomorrow', date: addDays(today, 1) },
    { id: 'monday', date: addDays(today, toMonday) },
  ]
  const jan1 = `${d.getFullYear() + 1}-01-01`
  const toJan1 = dayDiff(jan1, today)
  if (toJan1 > 1 && toJan1 <= 45) opts.push({ id: 'jan1', date: jan1 })
  // Понедельник может совпасть с завтра — второй раз не показываем.
  return opts.filter((o, i) => opts.findIndex((x) => x.date === o.date) === i)
}

// Коды ошибок из RPC (текст исключения) → ключ перевода.
const ERRORS = [
  'challenge_not_found',
  'challenge_deleted',
  'challenge_ended',
  'challenge_closed',
  'challenge_full',
  'challenge_blocked',
  'challenge_removed',
  'limit_created',
  'limit_joined',
  'already_nudged',
  'already_done',
  'owner_cannot_leave',
  'bad_title',
  'bad_habit',
  'bad_start',
]

export function errorKey(error) {
  const msg = String(error?.message || error || '')
  const code = ERRORS.find((c) => msg.includes(c))
  return `challenge.errors.${code || 'generic'}`
}
