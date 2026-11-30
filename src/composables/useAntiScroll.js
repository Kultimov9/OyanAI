// Анти-скролл: хранение настроек на устройстве и переход в другие приложения.
// Логика без побочных эффектов — в src/lib/antiscroll.js.
//
// Настройки живут только на этом телефоне, как и время уведомлений:
// автоматизация «Команд» тоже настраивается на каждом устройстве отдельно.

import { Capacitor } from '@capacitor/core'
import { AppLauncher } from '@capacitor/app-launcher'
import { Preferences } from '@capacitor/preferences'
import {
  APP_KEYS,
  PASS_MINUTES,
  SNOOZE_MINUTES,
  nextTemplateIndex,
  recentBounces,
  wakeMinutes,
  MAX_WAKE_MINUTES,
  fillTemplate,
} from '../lib/antiscroll'
import { t, plural, deviceLocale } from '../i18n'
import { logEvent } from './useAnalytics'

const KEYS = {
  apps: 'oyan-antiscroll-apps',
  pass: 'oyan-wake-pass-until',
  bounces: 'oyan-wake-bounces',
  template: 'oyan-wake-template',
  announceUntil: 'oyan-antiscroll-announce-until',
  notifiedSynced: 'oyan-antiscroll-notified-synced',
}

// localStorage может быть недоступен (приватный режим, сбой WebView) —
// тогда фича просто работает без памяти, а не падает.
function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    return raw == null ? fallback : JSON.parse(raw)
  } catch {
    return fallback
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // нет хранилища — настройка не запомнится, но экран продолжит работать
  }
}

// «Команды» есть только на iOS, поэтому настройка и анонс показываются там.
export const antiScrollSupported = () => Capacitor.getPlatform() === 'ios'

// По умолчанию отмечен Instagram — с него обычно и начинают.
export function getSelectedApps() {
  const saved = read(KEYS.apps, null)
  return Array.isArray(saved) ? saved.filter((k) => APP_KEYS.includes(k)) : ['instagram']
}

export function setSelectedApps(list) {
  write(KEYS.apps, list.filter((k) => APP_KEYS.includes(k)))
}

export const getPassUntil = () => Number(read(KEYS.pass, 0)) || 0

// Пропуск пишется в два места:
//  • localStorage — его синхронно читает веб-часть (способ со ссылкой);
//  • Preferences (это UserDefaults) — его читает нативное действие «Анти-скролл»
//    в AntiScrollIntent.swift, ключ CapacitorStorage.oyan-wake-pass-until.
// Промис ждём до перехода в Instagram: иначе автоматизация может сработать
// раньше, чем запись дойдёт, и Oyan откроется, хотя пропуск уже дан.
async function setPass(minutes) {
  const until = Date.now() + minutes * 60_000
  write(KEYS.pass, until)
  try {
    await Preferences.set({ key: KEYS.pass, value: String(until) })
  } catch (e) {
    console.log('pass sync error:', e)
  }
}
export const grantPass = () => setPass(PASS_MINUTES)
export const grantSnooze = () => setPass(SNOOZE_MINUTES)

// Запоминает отскок и возвращает свежий список — по нему решается, не цикл ли это.
export function recordBounce(now = Date.now()) {
  const list = [...recentBounces(read(KEYS.bounces, []), now), now]
  write(KEYS.bounces, list)
  return list
}

export function nextTemplate(count) {
  const i = nextTemplateIndex(count, Number(read(KEYS.template, -1)))
  write(KEYS.template, i)
  return i
}

// След последнего срабатывания нативного действия «Анти-скролл» — пишет
// AntiScrollIntent.swift в формате «время|приложение|решение». Нужен, чтобы
// было видно, запускает ли iPhone действие вообще.
export async function getIntentLastRun() {
  try {
    const { value } = await Preferences.get({ key: 'oyan-intent-last-run' })
    if (!value) return null
    const [at, app, decision] = value.split('|')
    return { at: Number(at), app, decision }
  } catch {
    return null
  }
}

// === Баннер вместо перехода в Oyan ===
// Нативное действие показывает уведомление без веб-части, а привычки и задачи
// живут здесь. Поэтому заранее складываем в Preferences (UserDefaults) снимок
// с готовыми текстами — AntiScrollIntent.swift читает его по ключу
// oyan-wake-suggestion и сам выбирает, что предложить.

// Дата в том же виде, что и отметки привычек (UTC): иначе «сделано сегодня»
// в приложении и в баннере разошлись бы около полуночи.
const todayKey = () => new Date().toISOString().split('T')[0]

// Тексты предложения привычки — все шаблоны сразу, нативная часть берёт любой.
// Привычку длиннее планки за эти минуты не выполнить («Подкаст» на 19 минут —
// «всего 5 минут» звучало бы как ошибка), поэтому для неё зовём начать.
export function habitOfferBodies(habit) {
  const minutes = wakeMinutes(habit)
  const params = { n: minutes, word: plural(minutes, 'wake.minuteWord'), habit: habit.name }
  const long = Number(habit.duration) > MAX_WAKE_MINUTES
  return t(long ? 'wake.offersLong' : 'wake.offers').map((tpl) => fillTemplate(tpl, params))
}

// В снимок кладём не больше стольких задач: баннеру хватит, а UserDefaults
// не место для длинных списков.
const SNAPSHOT_TASKS = 12

// Снимок всего, из чего выбирается предложение (см. pickSuggestion). Выбор
// делается в момент перехвата, а не здесь: «после 18:00» и «не то же, что в
// прошлый раз» заранее не посчитать.
export function buildWakeSnapshot(store) {
  const today = todayKey()
  const latestReflection = store.reflections.reduce((max, r) => (r.date > max ? r.date : max), '')
  return {
    v: 2,
    // День, к которому относятся done и skipped (UTC, как отметки привычек).
    day: today,
    // {app} оставляем как есть — название подставит нативная часть.
    title: t('wake.opened', { app: '{app}' }),
    // Только то, что можно сделать где угодно: «дома» в дороге не предложишь.
    habits: store.habits
      .filter((h) => (h.context || 'anywhere') === 'anywhere')
      .map((h) => ({ id: h.id, bodies: habitOfferBodies(h) })),
    done: store.habits.filter((h) => h.completedDates.includes(today)).map((h) => h.id),
    skipped: Object.keys(store.skippedHabits || {}).filter((id) => store.skippedHabits[id] === today),
    // Невыполненные задачи с датами: нативная часть сама отсеет будущие.
    tasks: store.tasks
      .filter((task) => !task.done)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, SNAPSHOT_TASKS)
      .map((task) => ({ id: task.id, date: task.date, body: t('wake.taskOffer', { task: task.text }) })),
    reflectionDay: latestReflection || null,
    reflectionBody: t('wake.reflectionOffer'),
    pickTaskBody: t('wake.pickTaskOffer'),
  }
}

// Что предлагали в прошлый раз. Хранится в Preferences (UserDefaults): его
// читают и пишут и экран перехвата, и нативный баннер — иначе после баннера
// экран мог бы предложить то же самое.
const LAST_SUGGESTION_KEY = 'oyan-antiscroll-last-suggestion'

export async function getLastSuggestionId() {
  try {
    return (await Preferences.get({ key: LAST_SUGGESTION_KEY })).value || ''
  } catch {
    return ''
  }
}

export async function setLastSuggestionId(id) {
  try {
    await Preferences.set({ key: LAST_SUGGESTION_KEY, value: id })
  } catch (e) {
    console.log('last suggestion save error:', e)
  }
}

let lastSuggestion = ''

// Пишем, только если данные изменились: вызывается часто (смена привычек,
// задач, языка, уход в фон), а каждая запись — вызов в нативную часть.
export async function syncWakeSuggestion(store) {
  const json = JSON.stringify(buildWakeSnapshot(store))
  if (json === lastSuggestion) return
  try {
    await Preferences.set({ key: 'oyan-wake-suggestion', value: json })
    lastSuggestion = json
  } catch (e) {
    console.log('wake suggestion sync error:', e)
  }
}

// Баннеры показывает нативная часть без веб-части, поэтому в events они сами
// не попадают. Журнал копится в UserDefaults, а мы при каждом входе отправляем
// новые записи — иначе в админке у режима уведомлений было бы ноль перехватов.
export async function syncNotifiedLog() {
  let list = []
  try {
    const { value } = await Preferences.get({ key: 'oyan-antiscroll-notified-log' })
    list = value ? JSON.parse(value) : []
  } catch {
    return
  }
  const synced = Number(read(KEYS.notifiedSynced, 0)) || 0
  const fresh = list.filter((e) => Number(e.at) > synced)
  if (!fresh.length) return
  for (const e of fresh) {
    logEvent('wake_shown', {
      app: e.app,
      via: 'notification',
      at: e.at,
      // У записей, сделанных до обновления, типа нет: тогда предлагались
      // только привычки.
      suggestion_type: e.type || 'habit',
    })
  }
  write(KEYS.notifiedSynced, Math.max(...fresh.map((e) => Number(e.at))))
}

// Баннер на главной висит, пока анти-скролл не заработает. Крестик прячет его
// не навсегда, а на несколько дней: фича главная, но и надоедать не должна.
const ANNOUNCE_SNOOZE_DAYS = 3

export const announceSnoozed = (now = Date.now()) => Number(read(KEYS.announceUntil, 0)) > now
export const snoozeAnnounce = (now = Date.now()) =>
  write(KEYS.announceUntil, now + ANNOUNCE_SNOOZE_DAYS * 86_400_000)

// Настроен ли анти-скролл: действие «Анти-скролл» хотя бы раз запускалось.
// Открыть настройку ещё не значит довести автоматизацию до конца.
export const antiScrollConfigured = async () => Boolean(await getIntentLastRun())

// Открывает другое приложение по схеме. Возвращает false, если не вышло —
// например, приложение не установлено.
export async function openExternal(url) {
  try {
    const { completed } = await AppLauncher.openUrl({ url })
    return completed !== false
  } catch (e) {
    console.log('openExternal error:', e)
    return false
  }
}

// Название действия Oyan в «Командах» — так, как его покажет iPhone. «Команды»
// берут его из локализации приложения по языку телефона, а не по языку,
// выбранному в Oyan: на английском iPhone — «Anti-scroll», иначе — «Анти-скролл»
// (см. ios/App/App/Localizable.xcstrings).
export function intentTitle(appLabel) {
  return `${deviceLocale() === 'en' ? 'Anti-scroll' : 'Анти-скролл'}: ${appLabel}`
}

// Шаг инструкции с подставленными приложением и названием действия.
export function setupStep(step, appLabel) {
  return step.replaceAll('{app}', appLabel).replaceAll('{action}', intentTitle(appLabel))
}
