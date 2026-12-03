import { ref } from 'vue'

// Pull-to-refresh: тянем экран вниз, когда он прокручен до самого верха.
// Прокручивается #app (body зафиксирован в App.vue), а нативный отскок iOS
// выключен, поэтому жест считаем сами по touch-событиям.
//
//   const { pull, refreshing, handlers } = usePullToRefresh(load)
//   <div v-on="handlers"> … индикатор по pull / refreshing … </div>
// pull — уже с сопротивлением (половина пути пальца): 56 ≈ 112 px жеста.
const THRESHOLD = 56
const MAX = 90

export function usePullToRefresh(fn) {
  const pull = ref(0)
  const refreshing = ref(false)
  let startY = null

  const scroller = () => document.getElementById('app')

  function onTouchstart(e) {
    if (refreshing.value || (scroller()?.scrollTop ?? 0) > 0) {
      startY = null
      return
    }
    startY = e.touches[0].clientY
  }

  function onTouchmove(e) {
    if (startY === null) return
    const dy = e.touches[0].clientY - startY
    // Сопротивление: чем дальше тянешь, тем медленнее едет.
    pull.value = dy > 0 ? Math.min(MAX, dy * 0.5) : 0
  }

  async function onTouchend() {
    if (startY === null) return
    startY = null
    const fire = pull.value >= THRESHOLD
    pull.value = 0
    if (!fire) return
    refreshing.value = true
    try {
      await fn()
    } finally {
      refreshing.value = false
    }
  }

  return {
    pull,
    refreshing,
    handlers: { touchstart: onTouchstart, touchmove: onTouchmove, touchend: onTouchend, touchcancel: onTouchend },
  }
}
