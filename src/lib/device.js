// Тактильный отклик и «экран не гаснет» для таймера. В браузере и при любой
// ошибке плагина — тихо ничего: таймер от этого работать не должен перестать.
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { KeepAwake } from '@capacitor-community/keep-awake'

export const tick = () => Haptics.impact({ style: ImpactStyle.Light }).catch(() => {})
export const success = () => Haptics.notification({ type: NotificationType.Success }).catch(() => {})

// Экран не гаснет, пока идёт таймер. navigator.wakeLock во встроенном
// браузере iOS не работает — нужен нативный плагин.
export const keepAwake = () => KeepAwake.keepAwake().catch(() => {})
export const allowSleep = () => KeepAwake.allowSleep().catch(() => {})

// «Уменьшение движения» в настройках iOS.
export const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
