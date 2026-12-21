import { createApp } from 'vue'
import { createPinia } from 'pinia'
import piniaPluginPersistedstate from 'pinia-plugin-persistedstate'
import { Capacitor } from '@capacitor/core'
import { SplashScreen } from '@capacitor/splash-screen'
import router from './router'
import App from './App.vue'
import { initTheme } from './composables/useTheme'
import { applyDocumentLang } from './i18n'
import { useHabitsStore } from './stores/habits'
import {
  bootStart,
  bootStage,
  markUiReady,
  installGlobalHandlers,
  showCrashScreen,
  reportError,
  trackResume,
  mountDevReload,
} from './lib/boot'
import './assets/fonts/inter.css'
import './style.css'

// Класс платформы на <html> — от него зависят верхние отступы (см. style.css).
// На iOS webview уходит под статус-бар и нужен большой отступ, на Android он
// начинается ниже статус-бара, и тот же отступ давал пустую полосу сверху.
document.documentElement.classList.add(`platform-${Capacitor.getPlatform()}`)

// Тема — до монтирования: первый кадр сразу в выбранной теме.
initTheme()
// Язык документа (язык интерфейса выбирается в i18n.js при загрузке).
applyDocumentLang()

// Этапы старта и сторож: не поднялись за 8 с — экран «Что-то пошло не так».
bootStart(router)

const pinia = createPinia()
pinia.use(piniaPluginPersistedstate)

const app = createApp(App)
installGlobalHandlers(app)
app.use(pinia).use(router)

// Монтируем, когда роутер выбрал первый экран: так первый кадр — сразу
// экран, а не пустой каркас. Роутер решает по данным на телефоне и сеть не
// ждёт (кроме первого входа без кэша — и то не дольше 5 с).
router
  .isReady()
  .then(() => {
    bootStage('router_ready')
    app.mount('#app')
    bootStage('mounted')
    // Заставку скрываем, как только экран отрисован, а не через
    // фиксированные 2 секунды: при открытии из автоматизации «Команд»
    // (анти-скролл) каждая лишняя секунда перед экраном перехвата заметна.
    requestAnimationFrame(() => {
      markUiReady()
      SplashScreen.hide().catch(() => {})
    })
    useHabitsStore()
      .ensureLoaded()
      .then((ok) => ok && bootStage('data_loaded'))
      .catch(() => {})
  })
  .catch((e) => {
    reportError(e)
    showCrashScreen('error')
  })

trackResume()
mountDevReload()

// Отключить bounce на iOS
document.addEventListener(
  'touchmove',
  (e) => {
    if (e.target === document.documentElement || e.target === document.body) {
      e.preventDefault()
    }
  },
  { passive: false },
)
