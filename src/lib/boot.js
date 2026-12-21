// Старт приложения: этапы загрузки, телеметрия и экран «Что-то пошло не так».
//
// Белый (пустой) экран не должен быть возможен: если интерфейс не поднялся за
// BOOT_WATCHDOG_MS или упал так, что экран пуст, показываем экран с кнопкой
// «Перезапустить». Экран нарисован обычным DOM, без Vue: он должен работать,
// даже когда сломан сам Vue.
//
// Телеметрия — в таблицу events, без личных данных:
//   app_boot      { ms_to_ui, cold, reason: launch|resume|webview_reload, route }
//   boot_stuck    { last_stage, route, version } — прошлый старт не дошёл до mounted
//   client_error  { message, stack, route, version } — не больше 10 в минуту
//   timer_restored — см. TimerView.vue

import { logEvent } from '../composables/useAnalytics'
import { getAppVersion } from './loginEvents'
import { t } from '../i18n'

export const BOOT_WATCHDOG_MS = 8000

// Порядок этапов. В localStorage хранится последний пройденный: если старт
// оборвался (WebView выгрузили, JS завис), следующий старт это увидит.
const STAGES = ['js_start', 'auth_ready', 'router_ready', 'mounted', 'data_loaded']
const STAGE_KEY = 'oyan-boot'
const ERRORS_KEY = 'oyan-client-errors'
const ERRORS_PER_MIN = 10
// Метка в sessionStorage: «Перезапустить» перезагружает страницу сама.
const RESTART_KEY = 'oyan-restart'
// Возврат из фона считаем отдельным стартом, только если приложение было
// в фоне дольше этого (как и заходы в loginEvents.js).
const RESUME_MIN_AWAY_MS = 5 * 60 * 1000

let previous = null
let reason = 'launch'
let uiReady = false
let crashShown = false
let watchdog = null
let router = null

const routePath = () => {
  try {
    return router?.currentRoute.value.path || location.pathname
  } catch {
    return location.pathname
  }
}

const version = () => getAppVersion().then((v) => v || 'web')

// Сколько переходов было с начала работы страницы. 1 — открыт первый экран
// после запуска или перезагрузки WebView (таймер так узнаёт, что его
// восстановили, а не открыли с другой вкладки).
let navigations = 0
export const isFirstScreen = () => navigations <= 1

// Самое начало: до создания приложения.
export function bootStart(r) {
  router = r
  router.afterEach((to, from, failure) => {
    if (!failure) navigations += 1
  })
  try {
    previous = JSON.parse(localStorage.getItem(STAGE_KEY) || 'null')
  } catch {
    previous = null
  }
  // WebView перезагрузил страницу (iOS выгрузил процесс в фоне) или
  // «Перезапустить» — это перезагрузка, а не новый запуск приложения.
  const nav = performance.getEntriesByType?.('navigation')?.[0]
  let restarted = false
  try {
    restarted = sessionStorage.getItem(RESTART_KEY) === '1'
    sessionStorage.removeItem(RESTART_KEY)
  } catch {
    // sessionStorage недоступен — не страшно
  }
  if (nav?.type === 'reload' || restarted) reason = 'webview_reload'
  writeStage({ stage: 'js_start', route: location.pathname, at: Date.now() })

  watchdog = setTimeout(() => {
    if (!uiReady) showCrashScreen('watchdog')
  }, BOOT_WATCHDOG_MS)
}

function writeStage(state) {
  try {
    localStorage.setItem(STAGE_KEY, JSON.stringify(state))
  } catch {
    // хранилище переполнено — без телеметрии
  }
}

// Отметить этап. Только вперёд: повторные навигации auth_ready не откатят.
export function bootStage(stage) {
  let cur
  try {
    cur = JSON.parse(localStorage.getItem(STAGE_KEY) || 'null')
  } catch {
    cur = null
  }
  if (cur && STAGES.indexOf(stage) <= STAGES.indexOf(cur.stage)) return
  writeStage({ ...(cur || {}), stage, route: routePath() })
}

// Интерфейс на экране: первый кадр с экраном маршрута.
export function markUiReady() {
  if (uiReady) return
  uiReady = true
  clearTimeout(watchdog)
  const msToUi = Math.round(performance.now())
  // Отчёт — когда есть сессия (events пишутся от имени пользователя):
  // logEvent сам молча пропустит, если входа нет.
  const prev = previous
  previous = null
  version().then((v) => {
    if (prev && STAGES.indexOf(prev.stage) < STAGES.indexOf('mounted')) {
      logEvent('boot_stuck', { last_stage: prev.stage, route: prev.route || null, version: v })
    }
    logEvent('app_boot', { ms_to_ui: msToUi, cold: true, reason, route: routePath() })
  })
}

// Возврат из фона: сколько до первого кадра после возвращения.
let hiddenAt = null
export function trackResume() {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now()
      return
    }
    if (!hiddenAt || Date.now() - hiddenAt < RESUME_MIN_AWAY_MS) return
    hiddenAt = null
    const from = performance.now()
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        logEvent('app_boot', {
          ms_to_ui: Math.round(performance.now() - from),
          cold: false,
          reason: 'resume',
          route: routePath(),
        })
      }),
    )
  })
}

// Без почты и длинных чисел — на случай, если они попали в текст ошибки.
const scrub = (s) =>
  String(s || '')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>')
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<jwt>')

function allowError() {
  const now = Date.now()
  let list = []
  try {
    list = JSON.parse(localStorage.getItem(ERRORS_KEY) || '[]').filter((ts) => now - ts < 60_000)
  } catch {
    list = []
  }
  if (list.length >= ERRORS_PER_MIN) return false
  list.push(now)
  try {
    localStorage.setItem(ERRORS_KEY, JSON.stringify(list))
  } catch {
    // без лимита в этот раз
  }
  return true
}

export function reportError(err) {
  const e =
    err instanceof Error ? err : new Error(typeof err === 'string' ? err : JSON.stringify(err))
  if (import.meta.env.DEV) console.error(e)
  if (!allowError()) return
  const route = routePath()
  version().then((v) =>
    logEvent('client_error', {
      message: scrub(e.message).slice(0, 300),
      stack: scrub(e.stack).slice(0, 1500),
      route,
      version: v,
    }),
  )
}

// Экран маршрута на месте? Компонент текущего маршрута смонтирован и в DOM.
function screenAlive() {
  try {
    const matched = router?.currentRoute.value.matched
    const inst = matched?.[matched.length - 1]?.instances?.default
    return Boolean(inst?.$el?.isConnected)
  } catch {
    return false
  }
}

// Ошибка — всегда отчёт. Экран ошибки — если после неё экран пуст (упала
// отрисовка экрана). Если интерфейс жив (упал обработчик кнопки, фоновый
// запрос без сети), человек продолжает пользоваться. До готовности
// интерфейса решает сторож: старт мог споткнуться о фоновую ошибку и всё
// равно дойти до экрана.
export function handleError(err) {
  reportError(err)
  if (crashShown || !uiReady) return
  setTimeout(() => {
    if (!screenAlive()) showCrashScreen('error')
  }, 300)
}

export function installGlobalHandlers(app) {
  app.config.errorHandler = (err) => handleError(err)
  window.addEventListener('error', (e) => {
    // Ошибки загрузки картинок и т.п. приходят без error — это не падение.
    if (e.error) handleError(e.error)
  })
  window.addEventListener('unhandledrejection', (e) =>
    handleError(e.reason || 'unhandledrejection'),
  )
}

// Перезапуск: перезагрузка страницы на главную.
export function restartApp() {
  try {
    sessionStorage.setItem(RESTART_KEY, '1')
  } catch {
    // ничего
  }
  // Корень того же адреса: capacitor://localhost/ в приложении, / в вебе.
  window.location.replace('/')
}

export function showCrashScreen(why) {
  if (crashShown) return
  crashShown = true
  clearTimeout(watchdog)
  // Сплэш мог ещё висеть — прячем, иначе экран ошибки под ним не видно.
  import('@capacitor/splash-screen').then(({ SplashScreen }) => SplashScreen.hide()).catch(() => {})
  if (why === 'watchdog') {
    version().then((v) => {
      let stage = null
      try {
        stage = JSON.parse(localStorage.getItem(STAGE_KEY) || 'null')?.stage || null
      } catch {
        stage = null
      }
      // Отправится, только если сессия есть; иначе — boot_stuck при следующем старте.
      logEvent('boot_watchdog', { last_stage: stage, route: routePath(), version: v })
    })
  }

  const text = (key, fallback) => {
    try {
      const v = t(key)
      return v && v !== key ? v : fallback
    } catch {
      return fallback
    }
  }
  const el = document.createElement('div')
  el.className = 'crash-screen'
  el.setAttribute('role', 'alert')
  const title = document.createElement('h1')
  title.textContent = text('crash.title', 'Что-то пошло не так')
  const sub = document.createElement('p')
  sub.textContent = text('crash.text', 'Перезапустите приложение — данные на месте.')
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.textContent = text('crash.restart', 'Перезапустить')
  btn.addEventListener('click', restartApp)
  el.append(title, sub, btn)
  document.body.appendChild(el)
}

// Отладочная сборка (Xcode Debug, npm run dev): еле заметная кнопка в левом
// нижнем углу перезагружает WebView — так проверяется восстановление.
export function mountDevReload() {
  const debug = import.meta.env.DEV || window.Capacitor?.DEBUG === true
  if (!debug) return
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'dev-reload'
  b.setAttribute('aria-label', 'Перезагрузить WebView')
  b.title = 'Перезагрузить WebView'
  b.textContent = '↻'
  b.addEventListener('click', () => window.location.reload())
  document.body.appendChild(b)
}
