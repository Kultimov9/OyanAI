import { LocalNotifications } from '@capacitor/local-notifications'
import { useHabitsStore } from '../stores/habits'
import { t, plural } from '../i18n'
import { dayTime } from '../lib/dates'
import { dayKey, shiftDay, shortestHabit, REMINDER_MAX_MIN } from '../lib/discipline'

// Относится ли уведомление к привычке. Надёжный путь — поле habit из AI;
// фолбэк — поиск названия в тексте. Для русских падежей («разминка» /
// «разминку») длинные названия сравниваем без последней буквы.
function mentionsHabit(n, habitName) {
  const name = habitName.toLowerCase().trim()
  if (n.habit && n.habit.toLowerCase().trim() === name) return true
  const text = (n.text || '').toLowerCase()
  const stem = name.length > 4 ? name.slice(0, -1) : name
  return text.includes(stem)
}

const norm = (v) => String(v || '').toLowerCase().trim()

// Цель считается достигнутой, когда все её шаги отмечены.
function goalDone(goal) {
  const steps = goal?.steps || []
  return steps.length > 0 && steps.every((s) => s.done)
}

// Уведомление потеряло смысл: его предмет удалён или уже выполнен.
//
// AI-уведомления живут в персистентном сторе и перепланируются при каждом
// открытии приложения, поэтому без этой проверки пуш про удалённую привычку
// или достигнутую цель пришёл бы снова. Сверяемся по id — он проставляется при
// генерации; для уведомлений, сохранённых до этой правки, id нет, и тогда
// сверяемся по названию.
export function isObsolete(notification, store, today) {
  const n = notification

  if (n.habitId || n.habit) {
    const habit = n.habitId
      ? store.habits.find((h) => h.id === n.habitId)
      : store.habits.find((h) => norm(h.name) === norm(n.habit))
    if (!habit) return true
    if (habit.completedDates.includes(today)) return true
  }

  if (n.goalId || n.goal) {
    const goal = n.goalId
      ? store.goals.find((g) => g.id === n.goalId)
      : store.goals.find((g) => norm(g.title) === norm(n.goal))
    if (!goal) return true
    if (goalDone(goal)) return true
  }

  return false
}

// Час напоминания. Считаем от активного часа пользователя: зовём за час ДО
// того, как он обычно берётся за дело, а не в фиксированное время.
// Ночь исключена жёстко — 22:00–09:00 не трогаем ни при каких данных.
const QUIET_FROM = 22
const QUIET_TO = 9

function reminderHour(activeHour, fallback) {
  if (activeHour == null) return clampAwake(fallback)
  return clampAwake(activeHour - 1)
}

function clampAwake(h) {
  const x = ((h % 24) + 24) % 24
  if (x >= QUIET_FROM || x < QUIET_TO) return QUIET_TO
  return x
}

// Диапазон id AI-уведомлений: generateNotifications выдаёт 100, 101, 102…
const AI_ID_FROM = 100
const AI_ID_RANGE = 20

export async function setupNotifications() {
  const store = useHabitsStore()
  const permission = await LocalNotifications.requestPermissions()
  if (permission.display !== 'granted') return

  // Снимаем весь диапазон AI-уведомлений, а не только текущие id: если сегодня
  // сгенерировалось меньше, чем вчера, лишнее вчерашнее иначе осталось бы
  // запланированным и приходило бы дальше.
  const aiIds = Array.from({ length: AI_ID_RANGE }, (_, i) => ({ id: AI_ID_FROM + i }))
  await LocalNotifications.cancel({ notifications: aiIds })

  const today = new Date().toISOString().split('T')[0]
  const doneToday = store.habits.filter((h) => h.completedDates.includes(today))
  // Старый фолбэк по тексту — для уведомлений без привязки к id вообще.
  const isAboutDoneHabit = (n) => doneToday.some((h) => mentionsHabit(n, h.name))

  // Утро и вечер — разовые на неделю вперёд, своя функция: её же зовут после
  // каждого выполнения и при возврате в приложение.
  await scheduleDailyReminders()

  const notifications = [
    // AI-тексты написаны про конкретный день («сегодня», «вчера», сегодняшние
    // привычки), поэтому планируем их один раз на сегодня. С повтором каждый
    // день в дни, когда Oyan не открывали, приходили бы вчерашние тексты.
    // Сгенерированные не сегодня не планируем вовсе; прошедшее время — тоже.
    ...(store.lastNotifGenDate === today ? store.customNotifications : [])
      .filter((n) => !isObsolete(n, store, today) && !isAboutDoneHabit(n))
      .map((n) => {
        const at = new Date()
        at.setHours(n.hour, n.minute || 0, 0, 0)
        return { n, at }
      })
      .filter(({ at }) => at > new Date())
      .map(({ n, at }) => ({
        id: n.id,
        title: 'Oyan ✨',
        body: n.text,
        schedule: { at, allowWhileIdle: true },
      })),
  ]

  console.log('scheduling notifications:', JSON.stringify(notifications))
  if (notifications.length) await LocalNotifications.schedule({ notifications })

  await scheduleTaskReminders()
  await logPending()
}

// === Утро и вечер: напоминания о дисциплине ===
//
// Раньше это были два повторяющихся уведомления (id 1 и 2). Повторяющееся
// нельзя снять на один день, а вечернее не должно приходить, если день уже
// засчитан. Поэтому — разовые на DAILY_DAYS дней вперёд; перепланируются при
// каждом запуске, возврате в приложение и после каждого выполнения (все
// выполнения происходят в приложении, так что состояние дня здесь известно).
//
// Текст строится при планировании: {habit} — самая короткая привычка,
// {minutes} — её длительность, но не больше пяти. Варианты чередуются по дням.
const LEGACY_IDS = [1, 2]
const MORNING_ID = 500 // 500–506
const EVENING_ID = 510 // 510–516
const DAILY_DAYS = 7
const DAY_MS = 86_400_000

const dailyIds = () =>
  [
    ...LEGACY_IDS,
    ...Array.from({ length: DAILY_DAYS }, (_, i) => MORNING_ID + i),
    ...Array.from({ length: DAILY_DAYS }, (_, i) => EVENING_ID + i),
  ].map((id) => ({ id }))

// Вариант текста дня: один и тот же весь день, назавтра — следующий.
const rotate = (day, len) => Math.floor(Date.parse(day + 'T00:00:00Z') / DAY_MS) % len

// Вечер дня i (0 — сегодня) идёт в варианте «дважды», если перед ним ровно
// один пустой день:
//   сегодня — вчера не засчитано (то же условие, что у баннера на главной);
//   завтра  — сегодня пока не засчитано, а вчера засчитано. Если пусты и
//             вчера, и сегодня, завтра будет уже третий день, и «один пустой
//             день — нормально» прозвучит неправдой.
// Дальше вперёд — обычный вариант: любое выполнение перепланирует всё заново.
export function eveningVariant(i, d) {
  if (i === 0) return d.missed_yesterday ? 'twice' : 'generic'
  if (i === 1) return !d.done_today && !d.missed_yesterday ? 'twice' : 'generic'
  return 'generic'
}

function reminderText(kind, variant, day, habit) {
  if (!habit) return t(`discipline.reminders.${kind}NoHabit`)
  const list = variant === 'twice' ? 'twice' : kind
  const texts = t(`discipline.reminders.${list}`)
  const minutes = Math.min(REMINDER_MAX_MIN, habit.duration || REMINDER_MAX_MIN)
  return t(`discipline.reminders.${list}.${rotate(day, texts.length)}`, { habit: habit.name, minutes })
}

export async function scheduleDailyReminders() {
  const store = useHabitsStore()
  try {
    // Только проверка: перепланирование после выполнения не должно вызывать
    // системный запрос разрешения. Спрашивает setupNotifications при запуске.
    const { display } = await LocalNotifications.checkPermissions()
    if (display !== 'granted') return
    await LocalNotifications.cancel({ notifications: dailyIds() })
    if (!store.userId) return

    const today = dayKey()
    const d = store.discipline
    const habit = shortestHabit(store.habits)
    const morningHour = reminderHour(store.activeHour, store.notifications.morningHour)
    const eveningHour = clampAwake(store.notifications.eveningHour)
    const now = new Date()

    const notifications = []
    for (let i = 0; i < DAILY_DAYS; i++) {
      // Сегодня уже засчитано — ни утреннего, ни вечернего на сегодня.
      if (i === 0 && d.done_today) continue
      const day = shiftDay(today, i)
      const at = (hour) => {
        const x = new Date(now)
        x.setDate(x.getDate() + i)
        x.setHours(hour, 0, 0, 0)
        return x
      }
      const morning = at(morningHour)
      if (morning > now) {
        notifications.push({
          id: MORNING_ID + i,
          title: 'Oyan',
          body: reminderText('morning', 'generic', day, habit),
          schedule: { at: morning, allowWhileIdle: true },
          extra: { kind: 'morning', variant: 'generic' },
        })
      }
      const evening = at(eveningHour)
      if (evening > now) {
        const variant = eveningVariant(i, d)
        notifications.push({
          id: EVENING_ID + i,
          title: 'Oyan',
          body: reminderText('evening', variant, day, habit),
          schedule: { at: evening, allowWhileIdle: true },
          extra: { kind: 'evening', variant },
        })
      }
    }
    if (notifications.length) await LocalNotifications.schedule({ notifications })
    if (import.meta.env.DEV) await logPending()
  } catch (e) {
    console.log('scheduleDailyReminders error:', e)
  }
}

// В dev-режиме — список запланированного: видно, что вечернее снялось после
// выполнения и какой вариант текста стоит на завтра.
async function logPending() {
  if (!import.meta.env.DEV) return
  try {
    const { notifications } = await LocalNotifications.getPending()
    console.log(
      '[notifications] pending:',
      notifications
        .map((n) => `${n.id} ${n.schedule?.at ? new Date(n.schedule.at).toLocaleString() : ''} ${n.extra?.kind || ''}/${n.extra?.variant || ''} ${n.body}`)
        .join('\n'),
    )
  } catch (e) {
    console.log('getPending error:', e)
  }
}

// Напоминания о задачах с датой: одно уведомление в запланированный день и
// время. Задачи на один и тот же момент собираются в одно уведомление.
// Своя полоса id, чтобы перепланирование не задевало остальные уведомления.
// iOS держит не больше 64 запланированных уведомлений на приложение, поэтому
// берём только ближайшие — остальные доберутся при следующих запусках.
const TASK_ID_FROM = 300
const TASK_ID_RANGE = 30

export async function scheduleTaskReminders() {
  const store = useHabitsStore()
  try {
    const ids = Array.from({ length: TASK_ID_RANGE }, (_, i) => ({ id: TASK_ID_FROM + i }))
    await LocalNotifications.cancel({ notifications: ids })

    const now = new Date()
    const groups = new Map()
    for (const task of store.tasks) {
      if (task.done || !task.remindTime) continue
      const at = dayTime(task.date, task.remindTime)
      if (at <= now) continue
      const key = at.getTime()
      if (!groups.has(key)) groups.set(key, { at, texts: [] })
      groups.get(key).texts.push(task.text)
    }
    if (!groups.size) return

    // Разрешение спрашиваем только когда напоминать действительно есть о чём:
    // человек сам попросил напомнить. Если уже отвечал — диалога не будет.
    const permission = await LocalNotifications.requestPermissions()
    if (permission.display !== 'granted') return

    const notifications = [...groups.values()]
      .sort((a, b) => a.at - b.at)
      .slice(0, TASK_ID_RANGE)
      .map(({ at, texts }, i) => ({
        id: TASK_ID_FROM + i,
        title:
          texts.length === 1
            ? t('tasks.remindTitle')
            : t('tasks.remindTitleMany', { n: texts.length, word: plural(texts.length, 'tasks.taskWord') }),
        body: texts.join(', '),
        schedule: { at, allowWhileIdle: true },
        extra: { screen: 'tasks' },
      }))
    await LocalNotifications.schedule({ notifications })
  } catch (e) {
    console.log('scheduleTaskReminders error:', e)
  }
}

// Снимает конкретные запланированные уведомления по их id.
export async function cancelNotificationIds(ids) {
  const list = (ids || []).filter((id) => id != null).map((id) => ({ id }))
  if (!list.length) return
  try {
    await LocalNotifications.cancel({ notifications: list })
  } catch (e) {
    console.log('cancelNotificationIds error:', e)
  }
}

// Отменяет сегодняшние запланированные пуши о конкретной привычке — вызывается,
// когда привычка выполнена. Отменённые кастомные уведомления вернутся при
// следующем открытии приложения (setupNotifications перепланирует всё заново).
export async function cancelNotificationsForHabit(habitName) {
  if (!habitName) return
  const store = useHabitsStore()

  const ids = store.customNotifications
    .filter((n) => mentionsHabit(n, habitName))
    .map((n) => ({ id: n.id }))

  // Разовое вечернее напоминание тоже может быть про эту привычку.
  if (store.eveningReminderHabit && mentionsHabit({ habit: store.eveningReminderHabit }, habitName)) {
    ids.push({ id: 99 })
    store.eveningReminderHabit = ''
  }

  if (ids.length === 0) return
  try {
    await LocalNotifications.cancel({ notifications: ids })
    console.log('cancelled notifications for done habit:', habitName, ids)
  } catch (e) {
    console.log('cancel for habit error:', e)
  }
}

// Мгновенный локальный пуш о подталкивании (когда друг зовёт).
// id 98 — разовый, не пересекается с 1/2/99/кастомными (100+).
export async function notifyNudge(fromName, habitName) {
  try {
    const permission = await LocalNotifications.requestPermissions()
    if (permission.display !== 'granted') return
    await LocalNotifications.schedule({
      notifications: [
        {
          id: 98,
          title: 'Oyan',
          body: t('notify.nudge', { nick: fromName, habit: habitName }),
          schedule: { at: new Date(Date.now() + 300) },
        },
      ],
    })
  } catch (e) {
    console.log('notifyNudge error:', e)
  }
}

// Мгновенный локальный пуш общего вида (запрос дружбы / приглашение в пару).
// id 97 — разовый, не пересекается с прочими.
export async function notifyInfo(body) {
  try {
    const permission = await LocalNotifications.requestPermissions()
    if (permission.display !== 'granted') return
    await LocalNotifications.schedule({
      notifications: [
        { id: 97, title: 'Oyan', body, schedule: { at: new Date(Date.now() + 300) } },
      ],
    })
  } catch (e) {
    console.log('notifyInfo error:', e)
  }
}

// Напоминание в день старта челленджа, 9:00 по местному времени. id —
// 400–449 по челленджу: повторный вызов для того же челленджа перезаписывает
// своё, а не чужое. Нажатие открывает экран челленджа.
const CH_START_FROM = 400
const CH_START_RANGE = 50

export async function scheduleChallengeStart({ id, title, start_date: start }) {
  try {
    const at = dayTime(start, '09:00')
    if (!(at > new Date())) return
    const permission = await LocalNotifications.requestPermissions()
    if (permission.display !== 'granted') return
    let hash = 0
    for (const ch of String(id)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
    await LocalNotifications.schedule({
      notifications: [
        {
          id: CH_START_FROM + (hash % CH_START_RANGE),
          title: 'Oyan 🔥',
          body: t('notify.challengeStart', { title }),
          schedule: { at, allowWhileIdle: true },
          extra: { screen: 'challenge', challengeId: id },
        },
      ],
    })
  } catch (e) {
    console.log('scheduleChallengeStart error:', e)
  }
}

// Разовое вечернее напоминание. Если 20:00 ещё впереди — ставим на 20:00 сегодня.
// Если уже позже (нажали вечером) — НЕ переносим на завтра, а напоминаем через 2 часа,
// чтобы напоминание пришло этим же вечером. Возвращаем время, на которое поставили.
// id 99 не пересекается с фиксированными (1, 2) и кастомными (100+) уведомлениями.
export async function scheduleEveningReminder(habitName) {
  const permission = await LocalNotifications.requestPermissions()
  if (permission.display !== 'granted') return null

  const store = useHabitsStore()
  const now = new Date()
  let at = new Date()
  at.setHours(20, 0, 0, 0)
  // 20:00 уже прошло (или вот-вот) — напомним через 2 часа от текущего момента.
  if (at.getTime() <= now.getTime() + 60 * 1000) {
    at = new Date(now.getTime() + 2 * 60 * 60 * 1000)
  }

  await LocalNotifications.cancel({ notifications: [{ id: 99 }] })
  await LocalNotifications.schedule({
    notifications: [
      {
        id: 99,
        title: 'Oyan',
        body: habitName ? t('notify.timeFor', { habit: habitName }) : t('notify.timeForAny'),
        schedule: { at, allowWhileIdle: true },
      },
    ],
  })
  // Запоминаем, о какой привычке напоминание — чтобы отменить, если её выполнят раньше.
  store.eveningReminderHabit = habitName || ''
  return at
}
