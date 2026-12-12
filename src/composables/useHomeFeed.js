// Данные главной, которых нет в сторе: победы над лентой (события перехвата
// за 14 дней) и «вступал ли в челлендж хоть раз». Читаем свои события из
// events (RLS: users read own events) — новый SQL не нужен.
// Состояние на уровне модуля: переживает переключение вкладок; при ошибке
// сети остаются прежние значения, а без данных блоки просто не показываются.

import { reactive } from 'vue'
import { supabase } from '../lib/supabase'
import { WIN_TYPES, WAKE_CONFIGURED_DAYS, wakeWins } from '../lib/homeFeed'

export const homeFeed = reactive({
  loaded: false,
  wins: { shownRecently: false, today: 0, yesterday: 0, week: 0 },
  everJoined: false,
})

// Не чаще раза в столько миллисекунд (вход на главную бывает частым).
const THROTTLE_MS = 60_000
let lastAt = 0
let inflight = null

export function refreshHomeFeed({ force = false } = {}) {
  if (inflight) return inflight
  if (!force && Date.now() - lastAt < THROTTLE_MS) return Promise.resolve(homeFeed)
  inflight = (async () => {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession()
      const userId = session?.user?.id
      if (!userId) return homeFeed
      const since = new Date(Date.now() - (WAKE_CONFIGURED_DAYS + 1) * 86_400_000).toISOString()
      const [wake, joined] = await Promise.all([
        supabase
          .from('events')
          .select('type, payload, created_at')
          .eq('user_id', userId)
          .in('type', ['wake_shown', ...WIN_TYPES])
          .gte('created_at', since)
          .order('created_at', { ascending: false })
          .limit(3000),
        supabase
          .from('events')
          .select('id')
          .eq('user_id', userId)
          .in('type', ['challenge_joined', 'challenge_created'])
          .limit(1),
      ])
      if (!wake.error) homeFeed.wins = wakeWins(wake.data || [])
      if (!joined.error) homeFeed.everJoined = (joined.data || []).length > 0
      homeFeed.loaded = true
      lastAt = Date.now()
    } catch (e) {
      console.log('home feed error:', e)
    } finally {
      inflight = null
    }
    return homeFeed
  })()
  return inflight
}
