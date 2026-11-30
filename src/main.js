import { createApp } from 'vue'
import { createPinia } from 'pinia'
import piniaPluginPersistedstate from 'pinia-plugin-persistedstate'
import { Capacitor } from '@capacitor/core'
import { SplashScreen } from '@capacitor/splash-screen'
import router from './router'
import App from './App.vue'
import { initTheme } from './composables/useTheme'
import { applyDocumentLang } from './i18n'
import './style.css'

// Класс платформы на <html> — от него зависят верхние отступы (см. style.css).
// На iOS webview уходит под статус-бар и нужен большой отступ, на Android он
// начинается ниже статус-бара, и тот же отступ давал пустую полосу сверху.
document.documentElement.classList.add(`platform-${Capacitor.getPlatform()}`)

// Тема — до монтирования: первый кадр сразу в выбранной теме.
initTheme()
// Язык документа (язык интерфейса выбирается в i18n.js при загрузке).
applyDocumentLang()

const pinia = createPinia()
pinia.use(piniaPluginPersistedstate)

createApp(App).use(pinia).use(router).mount('#app')

// Заставку скрываем, как только приложение смонтировалось, а не через
// фиксированные 2 секунды: при открытии из автоматизации «Команд» (анти-скролл)
// каждая лишняя секунда перед экраном перехвата особенно заметна.
// Кадр ожидания — чтобы успел отрисоваться тёмный фон, а не пустой WebView.
requestAnimationFrame(() => {
  SplashScreen.hide().catch(() => {})
})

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
