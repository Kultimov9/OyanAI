// Общие подписи и шаринг для экранов челленджей.
import { Capacitor } from '@capacitor/core'
import { Share } from '@capacitor/share'
import { t, plural, formatDay } from '../i18n'
import { challengeDay, challengeLink, challengeToday } from '../lib/challenges'
import { logEvent } from './useAnalytics'
import { copyText } from './share'

// «День 4 из 30» / «Старт через 2 дня» / «Старт завтра» / «Завершён».
export function statusText(c, today = challengeToday()) {
  const d = challengeDay(c.start_date, c.days, today)
  if (d.state === 'ended') return t('challenge.ended')
  if (d.state === 'soon') {
    if (d.startsIn === 1) return t('challenge.startsTomorrow')
    return t('challenge.startsIn', { n: d.startsIn, word: plural(d.startsIn, 'challenge.dayWord') })
  }
  return t('challenge.dayOf', { n: d.day, total: c.days })
}

export const isStarted = (c, today = challengeToday()) => challengeDay(c.start_date, c.days, today).state === 'active'

// «Сегодня сделали 5 из 8».
export const doneText = (c) =>
  t('challenge.doneToday', { done: c.done_today ?? 0, total: c.members_count ?? 0 })

// «Старт 1 января» / «Старт сегодня».
export function startText(c, today = challengeToday()) {
  if (c.start_date === today) return t('challenge.startsToday')
  return t('challenge.startsOn', { date: formatDay(c.start_date, { month: 'long' }) })
}

// Приглашение: системное «Поделиться» с текстом и ссылкой. Возвращает
// 'shared' | 'copied' | false.
export async function shareChallenge(c) {
  const text = t('challenge.shareText', { title: c.title, url: challengeLink(c.code), code: c.code })
  try {
    if (Capacitor.isNativePlatform()) {
      await Share.share({ text })
      logEvent('challenge_invite_shared', { challenge_id: c.id })
      return 'shared'
    }
    if (navigator.share) {
      await navigator.share({ text })
      logEvent('challenge_invite_shared', { challenge_id: c.id })
      return 'shared'
    }
  } catch {
    // Меню закрыли, ничего не выбрав, — не ошибка.
    return false
  }
  if (await copyText(text)) {
    logEvent('challenge_invite_shared', { challenge_id: c.id, via: 'copy' })
    return 'copied'
  }
  return false
}

// Текст ошибки RPC. В лимитах подставляется число из базы (challenge_limits).
export function errorText(key, limits) {
  const n = key.endsWith('limit_joined') ? limits?.max_joined : limits?.max_created
  return t(key, { n: n ?? '' })
}
