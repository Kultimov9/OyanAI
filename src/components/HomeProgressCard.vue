<template>
  <!-- Прогресс на главной — одна карточка.
       Верх: дисциплина за 30 дней (крупно процент, подпись, полоса) → «Прогресс».
       Низ (только если есть победы): «3 раза сегодня — дело вместо ленты →» → «Мои недели».
       Новичок (ни одного учитываемого дня): 30 пустых клеток, сегодняшняя
       обведена, «Первая клетка — сегодня.» — без процента и нулей.
       Правило подсчёта — supabase/functions/_shared/discipline.ts. -->
  <div class="progress">
    <button class="top" @click="openProgress">
      <p v-if="novice" class="first">{{ t('home.firstCell') }}</p>
      <p v-else-if="d.eligible_days < PCT_MIN_DAYS" class="short">
        {{ t('discipline.short', { done: d.done_days, total: d.eligible_days, word: dayWord }) }}
      </p>
      <p v-else class="pct-row">
        <span class="pct">{{ d.pct }}%</span>
        <span class="pct-label">{{ t('home.disciplineLabel') }}</span>
      </p>
      <div class="cells" :aria-label="ariaLabel" role="img">
        <span v-for="(cell, i) in cells" :key="i" class="cell" :class="cell" />
      </div>
    </button>
    <button v-if="wins" class="wins" @click="openWeek">
      {{ t(wins.period === 'today' ? 'home.winsTodayRow' : 'home.winsWeekRow', { n: wins.n, word: timesWord }) }}
    </button>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useHabitsStore } from '../stores/habits'
import { PCT_MIN_DAYS } from '../lib/discipline'
import { logEvent } from '../composables/useAnalytics'
import { t, plural } from '../i18n'

// wins — { n, period: 'today' | 'week' } из winsCard() (src/lib/homeFeed.js) или null.
const props = defineProps({ wins: { type: Object, default: null } })

const DAYS = 30
const router = useRouter()
const store = useHabitsStore()
const d = computed(() => store.discipline)
const novice = computed(() => !d.value.eligible_days)
// У новичка все клетки пустые (без приглушения «до регистрации»), последняя — сегодня.
const cells = computed(() =>
  novice.value ? [...Array(DAYS - 1).fill('empty'), 'today'] : d.value.days,
)
const dayWord = computed(() => plural(d.value.eligible_days, 'discipline.dayWordOf'))
const timesWord = computed(() => (props.wins ? plural(props.wins.n, 'home.timesWord') : ''))
const ariaLabel = computed(() =>
  novice.value
    ? t('home.firstCell')
    : t('discipline.ofDays', { done: d.value.done_days, total: d.value.eligible_days, word: dayWord.value }),
)

function openProgress() {
  router.push('/habits?tab=progress')
}
function openWeek() {
  logEvent('wins_card_tap')
  router.push('/week')
}
</script>

<style scoped>
.progress {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 16px;
  overflow: hidden;
}
.top,
.wins {
  display: block;
  width: 100%;
  background: none;
  border: none;
  text-align: left;
  font: inherit;
  color: inherit;
  cursor: pointer;
}
.top {
  padding: 14px 16px 16px;
}
.top:active,
.wins:active {
  background: var(--surface-hover);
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
.short,
.first {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--strong);
}
.cells {
  display: grid;
  grid-template-columns: repeat(30, 1fr);
  gap: 3px;
  margin-top: 12px;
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
/* Строка побед — под тонким разделителем. */
.wins {
  padding: 13px 16px;
  border-top: 1px solid var(--line);
  font-size: 14px;
  line-height: 1.4;
  color: var(--text-mild);
}
</style>
