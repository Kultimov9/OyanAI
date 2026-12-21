// Сеть без зависаний: таймауты для запросов и распознавание сетевых ошибок.
//
// Раньше у запросов не было таймаута: после долгого перерыва (iOS усыпила
// сеть, протух токен) старт ждал Supabase без конца, и экран оставался пустым.

// Обычные запросы к базе и обновление токена.
export const REQUEST_TIMEOUT_MS = 12_000
// Edge Functions (ответ AI) и загрузка файлов — дольше.
export const SLOW_TIMEOUT_MS = 60_000

const isSlow = (url) => /\/functions\/v1\/|\/storage\/v1\//.test(url)

// fetch с таймаутом. Если вызывающий передал свой signal, отменяем по любому
// из двух: по его signal и по таймауту.
export function fetchWithTimeout(input, init = {}) {
  const url = typeof input === 'string' ? input : input?.url || ''
  const ms = isSlow(url) ? SLOW_TIMEOUT_MS : REQUEST_TIMEOUT_MS
  const controller = new AbortController()
  // Без причины — тогда это AbortError: Supabase не повторяет такой запрос, а
  // сразу возвращает { error, status: 0 } (другая ошибка ушла бы на повторы).
  const timer = setTimeout(() => controller.abort(), ms)
  const outer = init.signal
  if (outer) {
    if (outer.aborted) controller.abort(outer.reason)
    else outer.addEventListener('abort', () => controller.abort(outer.reason), { once: true })
  }
  return fetch(input, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer))
}

// Ждём не дольше ms; не дождались — fallback (сам промис продолжает идти).
export function withTimeout(promise, ms, fallback) {
  let timer
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(timer)),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(fallback), ms)
    }),
  ])
}

const NETWORK_RE = /failed to fetch|load failed|network|timeout|timed out|aborted|internet|offline/i

// Ошибка из-за сети, а не из-за данных: запрос стоит повторить позже.
// Supabase в таком случае возвращает { error, status: 0 }.
export function isNetworkError(error, status) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  if (status === 0) return true
  if (!error) return false
  const text = `${error.name || ''} ${error.message || ''} ${error.details || ''}`
  return NETWORK_RE.test(text)
}
