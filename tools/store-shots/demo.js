// Демо-данные для скриншотов в App Store: правдоподобный пользователь с
// парой месяцев истории. Даты считаются от сегодняшнего дня, поэтому снимки
// можно пересобрать в любой момент — картинка останется той же.

import { localDay, addDays } from '@/lib/dates'

export const ME = '00000000-0000-4000-8000-000000000001'
export const FRIEND = '00000000-0000-4000-8000-000000000002'

const today = localDay()
const ago = (n) => addDays(today, -n)

// Детерминированный «случай»: одинаковый результат при каждой съёмке.
const rand = (seed) => {
  const x = Math.sin(seed * 9301 + 49297) * 233280
  return x - Math.floor(x)
}

// streak — сколько последних дней подряд выполнено (сегодня включительно,
// если doneToday), rate — как часто привычка делалась раньше.
function dates({ seed, streak, rate, doneToday, days = 70 }) {
  const out = []
  for (let i = doneToday ? 0 : 1; i < days; i++) {
    const inStreak = i < streak + (doneToday ? 0 : 1)
    if (inStreak || rand(seed * 100 + i) < rate) out.push(ago(i))
  }
  return out
}

const TEXT = {
  ru: {
    habits: [
      ['Чтение', '📚'],
      ['Разминка', '💪'],
      ['Английский', '📘'],
      ['Медитация', '🧘'],
      ['Прогулка', '🚶'],
    ],
    tasks: [
      'Позвонить в банк',
      'Купить подарок маме',
      'Отправить отчёт',
      'Записаться к врачу',
      'Продлить страховку',
    ],
    goal: 'Прочитать 12 книг',
    steps: ['«Атомные привычки»', '«Путь Абая», том 1', '«Думай медленно… решай быстро»', '«Сила воли»'],
    note: 'Лента почти не тянула, вечер получился спокойным.',
    ai: [
      'Как мне не бросить чтение?',
      'Ты читаешь 12 дней подряд — это уже привычка, а не усилие. Держи планку низкой: 5 минут в день. Лучшее время у тебя — вечер, когда тянет в ленту. В такие моменты Oyan и будет предлагать книгу.',
      'А если совсем нет сил?',
      'Тогда одна страница. Серия важнее объёма: открыть книгу на минуту — всё равно победа над скроллом. Сегодня разминка уже сделана, так что настрой есть 💪',
    ],
    friend: 'aruzhan',
    pair: ['Бег по утрам', '🏃'],
  },
  kk: {
    habits: [
      ['Оқу', '📚'],
      ['Жаттығу', '💪'],
      ['Ағылшын', '📘'],
      ['Медитация', '🧘'],
      ['Серуен', '🚶'],
    ],
    tasks: [
      'Банкке қоңырау шалу',
      'Анама сыйлық алу',
      'Есепті жіберу',
      'Дәрігерге жазылу',
      'Сақтандыруды ұзарту',
    ],
    goal: '12 кітап оқу',
    steps: ['«Атомдық әдеттер»', '«Абай жолы», 1-том', '«Ойлау: жылдам және баяу»', '«Ерік-жігер»'],
    note: 'Лентаны аз аштым, кешім тыныш өтті.',
    ai: [
      'Оқуды қалай тастамаймын?',
      'Сен 12 күн қатарынан оқып жүрсің — бұл енді күш емес, әдет. Мақсатты төмен ұста: күніне 5 минут. Ең жақсы уақытың — кеш, лентаға тартатын кез. Дәл сол сәтте Oyan кітапты ұсынады.',
      'Ал мүлде күш болмаса ше?',
      'Онда бір бет. Серия көлемнен маңызды: кітапты бір минутқа ашудың өзі — скроллды жеңу. Бүгін жаттығып та үлгердің, демек көңіл күй бар 💪',
    ],
    friend: 'aruzhan',
    pair: ['Таңғы жүгіру', '🏃'],
  },
  en: {
    habits: [
      ['Reading', '📚'],
      ['Warm-up', '💪'],
      ['Spanish', '📘'],
      ['Meditation', '🧘'],
      ['Walk', '🚶'],
    ],
    tasks: [
      'Call the bank',
      'Buy a gift for Mom',
      'Send the report',
      'Book a doctor’s appointment',
      'Renew insurance',
    ],
    goal: 'Read 12 books',
    steps: ['“Atomic Habits”', '“Deep Work”', '“Thinking, Fast and Slow”', '“The Willpower Instinct”'],
    note: 'Barely opened the feed, the evening felt calm.',
    ai: [
      'How do I keep up my reading?',
      'You’ve read 12 days in a row — that’s a habit now, not an effort. Keep the bar low: 5 minutes a day. Your best time is the evening, when the feed pulls at you. That’s exactly when Oyan will suggest your book.',
      'What if I have no energy at all?',
      'Then one page. The streak matters more than the amount: opening the book for a minute is still a win over scrolling. You’ve already warmed up today, so the mood is there 💪',
    ],
    friend: 'emma',
    pair: ['Morning run', '🏃'],
  },
}

export function demoData(lang) {
  const tx = TEXT[lang] || TEXT.ru
  const [read, warm, english, meditate, walk] = tx.habits

  const habits = [
    { name: read[0], emoji: read[1], duration: 10, streak: 12, seed: 1, rate: 0.75, doneToday: true },
    { name: warm[0], emoji: warm[1], duration: 5, streak: 6, seed: 2, rate: 0.7, doneToday: true },
    { name: english[0], emoji: english[1], duration: 15, streak: 4, seed: 3, rate: 0.55, doneToday: false },
    { name: meditate[0], emoji: meditate[1], duration: 5, streak: 3, seed: 4, rate: 0.5, doneToday: false },
    { name: walk[0], emoji: walk[1], duration: 20, streak: 0, seed: 5, rate: 0.45, doneToday: false, context: 'anywhere' },
  ].map((h, i) => ({
    id: `h${i + 1}`,
    name: h.name,
    emoji: h.emoji,
    duration: h.duration,
    streak: h.streak,
    completedDates: dates(h),
    isPublic: true,
    context: h.context || 'anywhere',
  }))

  const tasks = [
    { id: 't1', text: tx.tasks[0], done: true, date: today, remindTime: null },
    { id: 't2', text: tx.tasks[1], done: false, date: today, remindTime: '18:00' },
    { id: 't3', text: tx.tasks[2], done: false, date: today, remindTime: null },
    { id: 't4', text: tx.tasks[3], done: false, date: addDays(today, 2), remindTime: '09:00' },
    { id: 't5', text: tx.tasks[4], done: false, date: addDays(today, 5), remindTime: '10:00' },
  ]

  const goals = [
    {
      id: 'g1',
      title: tx.goal,
      deadline: addDays(today, 60),
      steps: tx.steps.map((text, i) => ({ id: `s${i + 1}`, text, done: i < 2 })),
    },
  ]

  const reflections = Array.from({ length: 30 }, (_, i) => ({
    date: ago(i + 1),
    mood: [4, 5, 3, 4, 4, 2, 5][i % 7],
    obstacles: i % 3 === 0 ? ['phone'] : [],
    note: i === 0 ? tx.note : '',
  })).filter((_, i) => rand(500 + i) < 0.8)

  const aiMessages = tx.ai.map((text, i) => ({
    id: i + 1,
    role: i % 2 ? 'assistant' : 'user',
    text,
  }))

  // Парная привычка: оба делают почти каждый день, сегодня друг уже отметился.
  const completions = []
  for (let i = 0; i < 12; i++) {
    const day = ago(i)
    if (i > 0) completions.push({ pair_id: 'p1', user_id: ME, date: day, created_at: `${day}T07:20:00` })
    completions.push({ pair_id: 'p1', user_id: FRIEND, date: day, created_at: `${day}T07:05:00` })
  }
  const pairs = [
    {
      id: 'p1',
      habit_name: tx.pair[0],
      emoji: tx.pair[1],
      status: 'active',
      creator_id: ME,
      partner_id: FRIEND,
      duration: 20,
      created_at: `${ago(30)}T07:00:00`,
      completions,
    },
  ]

  return {
    habits,
    tasks,
    goals,
    reflections,
    aiMessages,
    pairs,
    friendName: tx.friend,
  }
}

// Анти-скролл по неделям — то, что в приложении отдаёт weekly_wake_stats.
// Последняя закрытая неделя — главная на карточке: 7 раз выбрал дело,
// 35 минут вместо ленты, 23 раза тянулся в ленту.
export function demoWakeWeeks(weeks) {
  const rows = [
    { shown: 23, chosen: 7, other_actions: 1, minutes: 35 },
    { shown: 26, chosen: 5, other_actions: 0, minutes: 25 },
    { shown: 31, chosen: 4, other_actions: 1, minutes: 18 },
    { shown: 29, chosen: 2, other_actions: 0, minutes: 10 },
  ]
  return weeks.slice(0, rows.length).map((week_start, i) => ({ week_start, ...rows[i] }))
}
