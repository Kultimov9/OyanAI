<template>
  <!-- «Следующий шаг»: одна карточка, контурная кнопка и крестик. Вид шага
       выбирает nextStep() в src/lib/homeFeed.js. -->
  <div class="step">
    <p class="text">{{ t(`home.next.${kind}.text`) }}</p>
    <button class="btn" @click="go">{{ t(`home.next.${kind}.btn`) }}</button>
    <button class="close" :aria-label="t('home.hide')" @click="hide">×</button>
  </div>
</template>

<script setup>
import { watch } from 'vue'
import { useRouter } from 'vue-router'
import { logEvent } from '../composables/useAnalytics'
import { t } from '../i18n'

const props = defineProps({ kind: { type: String, required: true } })
const emit = defineEmits(['hide'])

const router = useRouter()

const ROUTES = {
  // Вечером — сразу в «Итог дня»; from — источник для reflection_opened.
  reflection: '/reflection?from=next_step',
  antiscroll: '/antiscroll',
  challenge: '/challenge/new',
  goal: '/tasks?tab=goals',
}

// Показ — одно событие на смену вида, а не на каждую перерисовку.
watch(
  () => props.kind,
  (kind) => logEvent('next_step_shown', { kind }),
  { immediate: true },
)

function go() {
  logEvent('next_step_tap', { kind: props.kind })
  router.push(ROUTES[props.kind])
}

function hide() {
  logEvent('next_step_dismissed', { kind: props.kind })
  emit('hide', props.kind)
}
</script>

<style scoped>
.step {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  padding: 16px 44px 16px 16px;
  border-radius: 16px;
  border: 1px solid var(--line);
  background: var(--surface);
}
.text {
  margin: 0;
  font-size: 15px;
  line-height: 1.45;
  color: var(--text-mild);
}
.btn {
  padding: 9px 16px;
  border: 1px solid var(--line-2);
  border-radius: 12px;
  background: transparent;
  color: var(--accent);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}
.btn:active {
  background: var(--surface-2);
}
.close {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 32px;
  height: 32px;
  background: none;
  border: none;
  color: var(--text-3);
  font-size: 22px;
  line-height: 1;
  cursor: pointer;
}
</style>
