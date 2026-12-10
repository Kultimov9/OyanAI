<template>
  <!-- Подложка под статус-баром: прокручиваемый контент уходит под неё, а не
       наезжает на часы. Высота — --status-h (см. style.css: в iOS-сборке
       env(safe-area-inset-top) всегда 0, поэтому там константа). Ниже неё —
       короткий градиент, чтобы край не выглядел срезанным.
       z-index ниже липких шапок экранов (10) — у них свой фон, градиент на
       заголовок не ложится; и ниже шторок и модалок (50+). -->
  <div v-if="show" class="status-scrim" aria-hidden="true" />
</template>

<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'

// Полноэкранные экраны без прокрутки со своей раскладкой — подложка не нужна.
const FULLSCREEN = ['/auth', '/onboarding', '/first-run', '/wake']

const route = useRoute()
const show = computed(() => !FULLSCREEN.includes(route.path) && !route.path.startsWith('/timer/'))
</script>

<style scoped>
.status-scrim {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  max-width: 430px;
  margin: 0 auto;
  height: calc(var(--status-h) + 14px);
  background: linear-gradient(to bottom, var(--bg) 0, var(--bg) var(--status-h), transparent 100%);
  pointer-events: none;
  z-index: 5;
}
/* На Android WebView ниже статус-бара — контент под часы не заезжает. */
:global(html.platform-android) .status-scrim {
  display: none;
}
</style>
