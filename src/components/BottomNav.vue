<template>
  <!-- Таб-бар в духе Liquid Glass (iOS 26): плавающая стеклянная капсула,
       под активной вкладкой — «линза». Линза одна на все вкладки: при
       переходе она переезжает на новую и на ходу чуть вытягивается, как
       капля. -->
  <nav class="tabbar" :style="{ '--i': Math.max(active, 0), '--n': TABS.length }">
    <i class="lens" :class="{ hidden: active < 0, moving }" aria-hidden="true" />
    <router-link
      v-for="(tab, i) in TABS"
      :key="tab.to"
      :to="tab.to"
      class="tab"
      :class="{ on: i === active }"
    >
      <component :is="tab.icon" :size="23" :stroke-width="i === active ? 2.3 : 1.8" />
      <span class="label">{{ tab.label() }}</span>
    </router-link>
  </nav>
</template>

<script setup>
import { ref, computed, watch, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { Home, CheckSquare, MessageCircle, ListTodo, Sparkles } from 'lucide-vue-next'
import { t } from '../i18n'

// Подписи — функциями: при смене языка они перерисуются.
const TABS = [
  { to: '/', icon: Home, label: () => t('nav.home') },
  { to: '/tasks', icon: ListTodo, label: () => t('nav.tasks') },
  { to: '/habits', icon: CheckSquare, label: () => t('nav.habits') },
  { to: '/ai', icon: Sparkles, label: () => 'AI' },
  { to: '/reflection', icon: MessageCircle, label: () => t('nav.reflection') },
]

const route = useRoute()
// -1 — открыт экран не из таб-бара: линзу прячем.
const active = computed(() => TABS.findIndex((tab) => tab.to === route.path))

// Пока линза едет к новой вкладке, она немного вытянута — 220 мс.
const moving = ref(false)
let timer = 0
watch(active, (now, before) => {
  if (now < 0 || before < 0) return
  moving.value = true
  clearTimeout(timer)
  timer = setTimeout(() => (moving.value = false), 220)
})
onUnmounted(() => clearTimeout(timer))
</script>

<style scoped>
.tabbar {
  position: fixed;
  left: 50%;
  bottom: var(--nav-bottom);
  transform: translateX(-50%);
  width: calc(100% - 28px);
  max-width: calc(430px - 28px);
  height: var(--nav-height);
  padding: 4px;
  display: flex;
  border-radius: 999px;
  background: var(--glass-bg);
  backdrop-filter: blur(24px) saturate(1.8);
  -webkit-backdrop-filter: blur(24px) saturate(1.8);
  border: 0.5px solid var(--glass-line);
  box-shadow:
    inset 0 1px 0 var(--glass-rim),
    0 12px 32px var(--glass-shadow);
}
/* Блик сверху — стекло на свету. */
.tabbar::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: linear-gradient(180deg, var(--glass-sheen), transparent 55%);
  pointer-events: none;
}

/* Линза под активной вкладкой. Ширина — одна вкладка, сдвиг — на номер
   вкладки. Пружинящая кривая даёт лёгкий перелёт и возврат. */
.lens {
  position: absolute;
  top: 4px;
  bottom: 4px;
  left: 4px;
  width: calc((100% - 8px) / var(--n));
  border-radius: 999px;
  background: var(--glass-pill);
  box-shadow:
    inset 0 1px 0 var(--glass-pill-rim),
    inset 0 0 0 0.5px var(--glass-line);
  transform: translateX(calc(var(--i) * 100%));
  transition:
    transform 0.5s cubic-bezier(0.3, 1.35, 0.5, 1),
    scale 0.22s ease,
    opacity 0.2s ease;
  pointer-events: none;
}
.lens.moving {
  scale: 1.12 0.9;
}
.lens.hidden {
  opacity: 0;
}

.tab {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  text-decoration: none;
  color: var(--text-2);
  transition:
    color 0.2s ease,
    transform 0.15s ease;
}
.tab.on {
  color: var(--accent);
}
/* Нажатие: вкладка чуть проседает. */
.tab:active {
  transform: scale(0.92);
}
/* Самая длинная подпись — «Тапсырмалар»: на экране шириной 375 вкладке
   достаётся ~68px, поэтому на узких экранах шрифт чуть меньше 10px. */
.label {
  max-width: 100%;
  font-size: clamp(9px, 2.55vw, 10px);
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
