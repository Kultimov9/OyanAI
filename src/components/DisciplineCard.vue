<template>
  <!-- Дисциплина за 30 дней: процент, «25 из 30 дней» и полоса из 30 ячеек.
       Правило подсчёта — supabase/functions/_shared/discipline.ts.
       large — крупнее, для «Привычки → Прогресс»;
       compact — для главной: крупно процент, рядом подпись, без «25 из 30 дней»;
       нажатие ведёт в «Прогресс». -->
  <component
    :is="compact ? 'button' : 'div'"
    class="discipline"
    :class="{ large, compact }"
    @click="compact && router.push('/habits?tab=progress')"
  >
    <template v-if="d.eligible_days === 0">
      <p class="empty">{{ t('discipline.empty') }}</p>
    </template>
    <template v-else-if="d.eligible_days < PCT_MIN_DAYS">
      <p class="main">
        {{ t('discipline.short', { done: d.done_days, total: d.eligible_days, word: dayWord }) }}
      </p>
    </template>
    <p v-else-if="compact" class="pct-row">
      <span class="pct">{{ d.pct }}%</span>
      <span class="pct-label">{{ t('home.disciplineLabel') }}</span>
    </p>
    <template v-else>
      <p class="main">{{ t('discipline.pct', { pct: d.pct }) }}</p>
      <p class="sub">{{ t('discipline.ofDays', { done: d.done_days, total: d.eligible_days, word: dayWord }) }}</p>
    </template>

    <div class="cells" :aria-label="ariaLabel" role="img">
      <span v-for="(cell, i) in d.days" :key="i" class="cell" :class="cell" />
    </div>
    <p v-if="large" class="hint">{{ t('discipline.hint') }}</p>
  </component>
</template>

<script setup>
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useHabitsStore } from '../stores/habits'
import { PCT_MIN_DAYS } from '../lib/discipline'
import { t, plural } from '../i18n'

defineProps({
  large: { type: Boolean, default: false },
  compact: { type: Boolean, default: false },
})

const router = useRouter()
const store = useHabitsStore()
const d = computed(() => store.discipline)
const dayWord = computed(() => plural(d.value.eligible_days, 'discipline.dayWordOf'))
const ariaLabel = computed(() =>
  t('discipline.ofDays', { done: d.value.done_days, total: d.value.eligible_days, word: dayWord.value }),
)
</script>

<style scoped>
.discipline {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 16px;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.main {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--strong);
}
.sub {
  margin: 0;
  font-size: 13px;
  color: var(--text-2);
}
.empty {
  margin: 0;
  font-size: 14px;
  line-height: 1.45;
  color: var(--text-2);
}
.cells {
  display: grid;
  grid-template-columns: repeat(30, 1fr);
  gap: 3px;
  margin-top: 8px;
}
.cell {
  height: 14px;
  border-radius: 3px;
  background: var(--line);
  box-sizing: border-box;
}
.cell.done {
  background: var(--accent);
}
/* Сегодня ещё не засчитано — пустая ячейка с обводкой. */
.cell.today {
  background: transparent;
  border: 1.5px solid var(--accent);
}
/* Засчитанное сегодня — тоже с обводкой, чтобы было видно, где «сегодня». */
.cell.done:last-child {
  outline: 1.5px solid var(--accent);
  outline-offset: 1px;
}
.cell.before_signup {
  opacity: 0.35;
}

.large {
  padding: 18px;
  gap: 6px;
}
.large .main {
  font-size: 20px;
}
.large .sub {
  font-size: 14px;
}
.large .cells {
  gap: 4px;
  margin-top: 12px;
}
.large .cell {
  height: 26px;
  border-radius: 4px;
}
.compact {
  width: 100%;
  text-align: left;
  font: inherit;
  color: inherit;
  cursor: pointer;
  gap: 0;
}
.compact:active {
  background: var(--surface-hover);
}
.compact .cells {
  margin-top: 12px;
}
.compact .main {
  font-size: 15px;
}
.pct-row {
  margin: 0;
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.pct {
  font-size: 30px;
  font-weight: 700;
  line-height: 1;
  color: var(--strong);
}
.pct-label {
  font-size: 13px;
  color: var(--text-2);
}
.hint {
  margin: 10px 0 0;
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-3);
}
</style>
