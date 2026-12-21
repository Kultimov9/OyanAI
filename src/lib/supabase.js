import { createClient } from '@supabase/supabase-js'
import { fetchWithTimeout } from './net'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

// У каждого запроса — таймаут (src/lib/net.js): без него зависший запрос
// держал старт приложения и обновление токена бесконечно.
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  global: { fetch: fetchWithTimeout },
})

// Сессия с устройства, без сети: { user, expires_at, refresh_token } или null.
// auth.getSession() при просроченном токене идёт обновлять его в сеть и ждёт
// ответа (с повторами до 30 с) — для решения «показать экран или вход» это
// не нужно: сохранённой сессии достаточно, токен обновится в фоне.
export function storedSession() {
  try {
    const raw = localStorage.getItem(supabase.auth.storageKey)
    const s = raw ? JSON.parse(raw) : null
    // Старый формат хранилища: { currentSession, expiresAt }.
    const session = s?.currentSession || s
    return session?.user?.id && session.refresh_token ? session : null
  } catch {
    return null
  }
}
