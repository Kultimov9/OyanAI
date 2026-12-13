// Тексты серверных пушей на языке пользователя.
//
// Язык лежит в profiles.lang и пишется туда приложением при выборе в профиле.
// Если колонки нет, значение пустое или незнакомое — падаем на русский:
// пуш должен уйти в любом случае, молча пропускать отправку нельзя.

import type { admin } from './push.ts'

const DEFAULT_LANG = 'ru'

type Dict = {
  friendFallback: string
  habitFallback: string
  nudge: string
  friendRequest: string
  pairInvite: string
  reengageFallback: string
  // Неделя без засчитанных дней (пуш уходит и за выборы дела в перехвате).
  weeklyTitle: string
  weeklyBody: string
  // Дисциплина недели: заголовок с {done} и текст по числу засчитанных дней.
  weeklyDisciplineTitle: string
  weeklyBody7: string
  weeklyBody5: string // 5–6
  weeklyBody2: string // 2–4
  weeklyBody1: string
  // Челленджи: кто-то вступил (создателю) и пинок от участника.
  challengeJoined: string
  challengeNudge: string
  // «Первое дело» — тем, кто не отметил ни одной привычки: первый и второй
  // пуш новичку и разовый «обновление» для зарегистрированных раньше.
  firstHabit1: string
  firstHabit2: string
  firstHabitUpdate: string
  // То же для привычки-галочки (короче 2 минут): без минут и таймера.
  firstHabit1Check: string
  firstHabit2Check: string
  firstHabitUpdateCheck: string
  // Формы счётных слов: [1, 2-4, 5+]. В английском две: [1, остальные].
  // В казахском форма одна.
  dayWord: string[]
  minuteWord: string[]
  // Именительный падеж: «2 минуты чтения», «1 минута».
  minuteWordNom: string[]
  promptLang: string
  promptExample: string
}

const MESSAGES: Record<string, Dict> = {
  ru: {
    friendFallback: 'Друг',
    habitFallback: 'привычку',
    nudge: '{nick} зовёт сделать {habit} прямо сейчас',
    friendRequest: '{nick} хочет добавить тебя в друзья',
    pairInvite: '{nick} зовёт делать {habit} вместе',
    reengageFallback: '{days} {dayWord} без «{habit}» — бывает. Вернуться — это и есть дисциплина. Начнём с {minutes} {minuteWord}?',
    weeklyTitle: 'Итоги недели готовы',
    weeklyBody: 'Посмотри, что получилось за эти семь дней.',
    weeklyDisciplineTitle: 'Дисциплина недели: {done} из 7 дней',
    weeklyBody7: 'Ни одного пустого дня. Так и выглядит дисциплина.',
    weeklyBody5: 'Маховик раскручивается. Посмотри свою неделю.',
    weeklyBody2: 'Каждый засчитанный день — шаг. Посмотри, что получилось.',
    weeklyBody1: 'Один день — тоже начало. Посмотри свою неделю.',
    challengeJoined: '{nick} теперь в твоём челлендже «{title}»',
    challengeNudge: '{nick} напоминает: сегодня ещё «{title}»',
    firstHabit1: 'Первая клетка ждёт. {minutes} {minuteWord} «{habit}» — и день засчитан.',
    firstHabit2: 'Начать проще, чем кажется: {minutes} {minuteWord} «{habit}». Остальное потом.',
    firstHabitUpdate: 'В Oyan теперь проще начать: {minutes} {minuteWord} на первое дело. «{habit}» — попробуем?',
    firstHabit1Check: 'Первая клетка ждёт. Отметь «{habit}», когда сделаешь, — и день засчитан.',
    firstHabit2Check: 'Начать проще, чем кажется: отметь «{habit}», когда сделаешь. Остальное потом.',
    firstHabitUpdateCheck: 'В Oyan теперь проще начать: первое дело — просто отметить «{habit}». Попробуем?',
    dayWord: ['день', 'дня', 'дней'],
    // Родительный падеж после «с»: с 1 минуты, с 2 минут, с 5 минут.
    minuteWord: ['минуты', 'минут', 'минут'],
    minuteWordNom: ['минута', 'минуты', 'минут'],
    promptLang: 'по-русски',
    promptExample: 'Три дня без чтения — бывает. Вернуться — это и есть дисциплина. 5 минут?',
  },
  kk: {
    friendFallback: 'Дос',
    habitFallback: 'әдетті',
    nudge: '{nick} қазір {habit} жасауға шақырады',
    friendRequest: '{nick} сені досқа қосқысы келеді',
    pairInvite: '{nick} {habit} бірге жасауға шақырады',
    reengageFallback: '«{habit}» жоқ {days} {dayWord} — болады. Қайта оралу — тәртіптің өзі. {minutes} {minuteWord} бастаймыз ба?',
    weeklyTitle: 'Апта қорытындысы дайын',
    weeklyBody: 'Осы жеті күнде не шыққанын қара.',
    weeklyDisciplineTitle: 'Апта тәртібі: 7 күннің {done} күні',
    weeklyBody7: 'Бірде-бір бос күн жоқ. Тәртіп деген осы.',
    weeklyBody5: 'Маховик айнала бастады. Аптаңды қара.',
    weeklyBody2: 'Әр есептелген күн — бір қадам. Не шыққанын қара.',
    weeklyBody1: 'Бір күн де — бастама. Аптаңды қара.',
    challengeJoined: '{nick} сенің «{title}» челленджіңе қосылды',
    challengeNudge: '{nick} еске салады: бүгін әлі «{title}»',
    firstHabit1: 'Алғашқы шаршы күтіп тұр. «{habit}» — {minutes} {minuteWord}, және күн есептеледі.',
    firstHabit2: 'Бастау ойлағаннан оңай: «{habit}» — {minutes} {minuteWord}. Қалғаны кейін.',
    firstHabitUpdate: 'Oyan-да енді бастау оңайырақ: алғашқы іске {minutes} {minuteWord}. «{habit}» — байқап көреміз бе?',
    firstHabit1Check: 'Алғашқы шаршы күтіп тұр. «{habit}» жасағанда белгіле — күн есептеледі.',
    firstHabit2Check: 'Бастау ойлағаннан оңай: «{habit}» жасағанда белгіле. Қалғаны кейін.',
    firstHabitUpdateCheck: 'Oyan-да енді бастау оңайырақ: алғашқы іс — тек «{habit}» белгілеу. Байқап көреміз бе?',
    dayWord: ['күн'],
    minuteWord: ['минуттан'],
    minuteWordNom: ['минут'],
    promptLang: 'на казахском языке (қазақ тілінде)',
    promptExample: 'Оқусыз үш күн — болады. Қайта оралу — тәртіптің өзі. 5 минуттан бастаймыз ба?',
  },
  en: {
    friendFallback: 'A friend',
    habitFallback: 'a habit',
    nudge: '{nick} is nudging you to do {habit} right now',
    friendRequest: '{nick} wants to add you as a friend',
    pairInvite: '{nick} invites you to do {habit} together',
    reengageFallback: '{days} {dayWord} without “{habit}” — it happens. Coming back is what discipline is. Start with {minutes} {minuteWord}?',
    weeklyTitle: 'Your weekly recap is ready',
    weeklyBody: 'See how the last seven days went.',
    weeklyDisciplineTitle: 'Discipline this week: {done} of 7 days',
    weeklyBody7: 'Not a single empty day. This is what discipline looks like.',
    weeklyBody5: 'The flywheel is spinning up. Take a look at your week.',
    weeklyBody2: 'Every day that counts is a step. See how it went.',
    weeklyBody1: 'One day is a start too. Take a look at your week.',
    challengeJoined: '{nick} joined your challenge “{title}”',
    challengeNudge: '{nick} is nudging you: “{title}” is still waiting today',
    firstHabit1: 'The first square is waiting. {minutes} {minuteWord} of “{habit}” and the day counts.',
    firstHabit2: 'Starting is easier than it seems: {minutes} {minuteWord} of “{habit}”. The rest can wait.',
    firstHabitUpdate: 'Starting in Oyan is easier now: {minutes} {minuteWord} for the first step. “{habit}” — shall we try?',
    firstHabit1Check: 'The first square is waiting. Check off “{habit}” when it’s done, and the day counts.',
    firstHabit2Check: 'Starting is easier than it seems: check off “{habit}” when it’s done. The rest can wait.',
    firstHabitUpdateCheck: 'Starting in Oyan is easier now: the first step is just checking off “{habit}”. Shall we try?',
    dayWord: ['day', 'days'],
    minuteWord: ['minute', 'minutes'],
    minuteWordNom: ['minute', 'minutes'],
    promptLang: 'на английском языке (in English)',
    promptExample: 'Three days without reading — it happens. Coming back is what discipline is. 5 minutes?',
  },
}

export function dict(lang: string | null | undefined): Dict {
  return MESSAGES[lang || ''] || MESSAGES[DEFAULT_LANG]
}

// Выбор формы счётного слова. Одна форма (казахский) — она и возвращается;
// две (английский) — единственное и множественное; три — русские правила.
export function plural(n: number, forms: string[]): string {
  if (forms.length === 1) return forms[0]
  if (forms.length === 2) return Math.abs(n) === 1 ? forms[0] : forms[1]
  const abs = Math.abs(n) % 100
  const last = abs % 10
  if (abs > 10 && abs < 20) return forms[2]
  if (last === 1) return forms[0]
  if (last >= 2 && last <= 4) return forms[1]
  return forms[2]
}

export function fill(template: string, params: Record<string, string | number>) {
  return template.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m))
}

// Язык получателя. Ошибку не пробрасываем: без языка отправим на русском,
// это лучше, чем не отправить вовсе.
export async function langOf(db: ReturnType<typeof admin>, userId: string): Promise<string> {
  try {
    const { data } = await db.from('profiles').select('lang').eq('id', userId).maybeSingle()
    return data?.lang || DEFAULT_LANG
  } catch (e) {
    console.error('langOf failed', e)
    return DEFAULT_LANG
  }
}
