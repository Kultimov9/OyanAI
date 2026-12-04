// Тема оформления: тёмная (по умолчанию), светлая или как в системе.
// Цвета — CSS-переменные в style.css; здесь только выбор темы, атрибут
// data-theme на <html> и цвет значков статус-бара.
//
// Выбор хранится на устройстве (localStorage), как и ручной выбор языка.

import { ref, computed, watch } from 'vue'
import { Capacitor } from '@capacitor/core'
import { StatusBar, Style } from '@capacitor/status-bar'

const KEY = 'oyan-theme'
export const THEMES = ['dark', 'light', 'system']

function saved() {
  try {
    const value = localStorage.getItem(KEY)
    return THEMES.includes(value) ? value : 'dark'
  } catch {
    return 'dark'
  }
}

// Что выбрал человек: 'dark' | 'light' | 'system'.
export const themeChoice = ref(saved())

// Тема системы — для варианта «Как в системе». WebView на iOS сообщает её
// через prefers-color-scheme и присылает change, когда её меняют.
const media = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: light)') : null
const systemLight = ref(Boolean(media?.matches))
media?.addEventListener?.('change', (e) => (systemLight.value = e.matches))

// Тема, которая сейчас на экране: 'dark' | 'light'.
export const theme = computed(() =>
  themeChoice.value === 'system' ? (systemLight.value ? 'light' : 'dark') : themeChoice.value,
)

// Экран, который всегда тёмный при любой теме: вход, онбординг, просмотр фото.
// Над ним значки статус-бара должны быть светлыми.
export const darkScreen = ref(false)

// Фон экрана для статус-бара на Android (на iOS он прозрачный).
const BG = { dark: '#0a0a0a', light: '#f4efe7' }

function syncStatusBar() {
  if (!Capacitor.isNativePlatform()) return
  const dark = theme.value === 'dark' || darkScreen.value
  // Style.Dark — светлые значки для тёмного фона, Style.Light — наоборот.
  StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {})
  if (Capacitor.getPlatform() === 'android') {
    StatusBar.setBackgroundColor({ color: dark ? BG.dark : BG.light }).catch(() => {})
  }
}

// Всегда-тёмный экран красит и фон страницы: на широких iPhone (440pt при
// .app до 430px) по краям видна полоска фона <html> — при светлой теме она
// была светлой вокруг тёмного входа.
function syncDarkScreen() {
  document.documentElement.classList.toggle('dark-screen', darkScreen.value)
  syncStatusBar()
}

function apply() {
  document.documentElement.dataset.theme = theme.value
  syncStatusBar()
}

export function setTheme(choice) {
  if (!THEMES.includes(choice)) return
  themeChoice.value = choice
  try {
    localStorage.setItem(KEY, choice)
  } catch {
    // не запомним выбор — не страшно, тема всё равно сменится
  }
}

// Вызывается до монтирования приложения (main.js), чтобы первый же кадр был
// в нужной теме, без вспышки тёмного экрана.
export function initTheme() {
  apply()
  watch(theme, apply)
  watch(darkScreen, syncDarkScreen)
}
