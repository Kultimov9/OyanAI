// «Итог дня»: настроения, препятствия и календарь настроения.
// Без зависимостей от Vue и i18n — подписи берёт экран по ключам.

import { shiftDay } from './discipline.js'

// Порядок — как на экране, от лучшего к худшему. Значения те же, что были
// у рефлексии раньше: старые записи читаются без миграции.
export const MOODS = ['great', 'good', 'neutral', 'tired']

// Препятствия храним ключами: подпись меняется с языком, а ключ — нет.
export const OBSTACLES = ['no_energy', 'phone', 'no_time', 'forgot', 'no_mood']

// Строки, которые писали прошлые версии приложения на трёх языках. Та же
// таблица — в supabase/reflection_obstacles.sql (миграция и триггер для
// старых версий). Здесь — чтобы запись, пришедшая строкой, показалась
// правильно, пока миграцию не применили.
const LEGACY = {
  'Не было сил': 'no_energy',
  'Күш болмады': 'no_energy',
  'No energy': 'no_energy',
  'Отвлёкся на телефон': 'phone',
  'Отвлекал телефон': 'phone',
  'Телефонға алаңдадым': 'phone',
  'Distracted by my phone': 'phone',
  'Не было времени': 'no_time',
  'Уақыт болмады': 'no_time',
  'No time': 'no_time',
  Забыл: 'forgot',
  'Вылетело из головы': 'forgot',
  Ұмыттым: 'forgot',
  Forgot: 'forgot',
  'Не было настроения': 'no_mood',
  'Көңіл күй болмады': 'no_mood',
  'Not in the mood': 'no_mood',
}

// Ключ препятствия; незнакомая строка остаётся как есть — экран покажет её
// текстом, а не потеряет.
export function obstacleKey(value) {
  const s = String(value || '').trim()
  if (OBSTACLES.includes(s)) return s
  return LEGACY[s] || s
}

// Список без пустых и повторов, в порядке OBSTACLES; незнакомые — в конце.
export function normalizeObstacles(list) {
  const keys = [...new Set((list || []).map(obstacleKey).filter(Boolean))]
  const known = OBSTACLES.filter((k) => keys.includes(k))
  return [...known, ...keys.filter((k) => !OBSTACLES.includes(k))]
}

export const isObstacleKey = (k) => OBSTACLES.includes(k)

export const isMood = (m) => MOODS.includes(m)

// Календарь настроения: count дней до today включительно, от старых к новым.
// Ячейка — { day, mood } (mood = null, если рефлексии за день нет).
export function moodCalendar(reflections, today, count = 30) {
  const byDay = new Map(
    (reflections || []).map((r) => [r.date, MOODS.includes(r.mood) ? r.mood : null]),
  )
  const cells = []
  for (let i = count - 1; i >= 0; i--) {
    const day = shiftDay(today, -i)
    cells.push({ day, mood: byDay.has(day) ? byDay.get(day) || 'none' : null })
  }
  return cells
}

// Подсказка в поле заметки — меняется по дням, одна на весь день.
export function notePromptIndex(day, count) {
  const n = [...String(day)].reduce((sum, ch) => sum + ch.charCodeAt(0), 0)
  return n % count
}

// Препятствия для AI-промптов: промпты написаны по-русски (см. promptLang в
// i18n.js), поэтому и подписи — русские, независимо от языка интерфейса.
const PROMPT_RU = {
  no_energy: 'не было сил',
  phone: 'отвлекал телефон',
  no_time: 'не было времени',
  forgot: 'вылетело из головы',
  no_mood: 'не было настроения',
}

export function obstaclesForPrompt(list) {
  const keys = normalizeObstacles(list)
  return keys.length ? keys.map((k) => PROMPT_RU[k] || k).join(', ') : 'ничего'
}
