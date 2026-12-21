<template>
  <div class="reflection-view">
    <div class="page-header">
      <button v-if="!isToday" class="back-btn" @click="router.replace('/reflection')">
        {{ t('common.back') }}
      </button>
      <h1 class="title">{{ t('reflection.title') }}</h1>
      <p class="subtitle">
        {{ isToday ? `${t('reflection.today')}, ${dayTitle(day)}` : dayTitle(day) }}
      </p>
    </div>

    <div class="content">
      <!-- Итог, собранный сам: человеку ничего не надо вспоминать. -->
      <section class="recap">
        <p class="section-label">
          {{ isToday ? t('reflection.recapToday') : t('reflection.recapPast') }}
        </p>
        <p v-if="!recap.items.length" class="recap-empty">
          {{ isToday ? t('reflection.recapEmpty') : t('reflection.pastEmpty') }}
        </p>
        <template v-else>
          <p class="recap-main">{{ doneText(recap.items.length) }}</p>
          <ul class="done-list">
            <li v-for="(item, i) in recap.items" :key="i">
              <span class="tick">✓</span><span class="done-name">{{ item }}</span>
            </li>
          </ul>
        </template>
        <p v-if="recap.challenge" class="recap-line">
          {{ recap.challenge.emoji }} {{ challengeText(recap.challenge) }}
          <span v-if="recap.challenge.checked" class="tick">✓</span>
        </p>
        <p v-if="recap.minutes" class="recap-line">{{ minutesText(recap.minutes) }}</p>
        <p v-if="recap.wins" class="recap-line">{{ winsText(recap.wins) }}</p>
        <div v-if="recap.discipline.eligible_days" class="disc">
          <p class="recap-line">{{ disciplineText(recap.discipline) }}</p>
          <div class="cells" role="img" :aria-label="disciplineText(recap.discipline)">
            <span v-for="(cell, i) in recap.discipline.days" :key="i" class="cell" :class="cell" />
          </div>
        </div>
      </section>

      <!-- Сегодня без итога или «Изменить» — форма в один тап. -->
      <template v-if="editing">
        <section class="section">
          <p class="section-label">{{ t('reflection.mood') }}</p>
          <div class="mood-row">
            <button
              v-for="m in moods"
              :key="m.value"
              class="mood-btn"
              :class="{ selected: selectedMood === m.value }"
              :aria-pressed="selectedMood === m.value"
              @click="selectedMood = m.value"
            >
              <span class="mood-emoji">{{ m.emoji }}</span>
              <span class="mood-label">{{ t(`reflection.moods.${m.value}`) }}</span>
            </button>
          </div>
        </section>

        <section class="section">
          <p class="section-label">{{ t('reflection.obstaclesLabel') }}</p>
          <div class="chips">
            <button
              v-for="key in OBSTACLES"
              :key="key"
              class="chip"
              :class="{ selected: selectedObstacles.includes(key) }"
              :aria-pressed="selectedObstacles.includes(key)"
              @click="toggleObstacle(key)"
            >
              {{ t(`reflection.obstacles.${key}`) }}
            </button>
          </div>
        </section>

        <section class="section">
          <p class="section-label">{{ t('reflection.noteLabel') }}</p>
          <input
            v-model="note"
            class="note-input"
            type="text"
            maxlength="140"
            enterkeyhint="done"
            :placeholder="notePrompt"
            @keydown.enter="$event.target.blur()"
          />
        </section>

        <button class="primary" :disabled="!selectedMood" @click="save">
          {{ selectedMood ? t('reflection.save') : t('reflection.pickMood') }}
        </button>
      </template>

      <!-- Итог уже есть (или прошлый день) — просмотр и «Поделиться днём». -->
      <template v-else>
        <section v-if="reflection" class="saved">
          <p class="section-label">
            {{ isToday ? t('reflection.savedTitle') : t('reflection.mood') }}
          </p>
          <p v-if="isMood(reflection.mood)" class="saved-mood">
            <span class="mood-emoji">{{ moodEmoji(reflection.mood) }}</span>
            {{ t(`reflection.moods.${reflection.mood}`) }}
          </p>
          <div v-if="reflection.obstacles?.length" class="chips">
            <span v-for="o in reflection.obstacles" :key="o" class="chip static">{{
              obstacleLabel(o)
            }}</span>
          </div>
          <p v-if="reflection.note" class="saved-note">{{ reflection.note }}</p>
        </section>
        <p v-else class="recap-empty">{{ t('reflection.noReflection') }}</p>

        <div class="actions">
          <button v-if="reflection" class="primary" @click="openStory">
            {{ t('reflection.shareDay') }}
          </button>
          <button v-if="isToday" class="secondary" @click="startEdit">
            {{ t('reflection.edit') }}
          </button>
        </div>
      </template>

      <!-- История: календарь настроения и прошлые дни. Только на сегодняшнем
           экране — с прошлого дня назад ведёт «Назад». -->
      <template v-if="isToday">
        <section class="section">
          <p class="section-label">{{ t('reflection.calendar') }}</p>
          <div class="calendar">
            <button
              v-for="c in calendar"
              :key="c.day"
              class="cal-cell"
              :class="[c.mood ? `m-${c.mood}` : 'm-empty', { today: c.day === today }]"
              :aria-label="calendarLabel(c)"
              @click="openDay(c.day)"
            />
          </div>
          <div class="legend">
            <span v-for="m in moods" :key="m.value" class="legend-item">
              <i class="cal-cell" :class="`m-${m.value}`" />{{ t(`reflection.moods.${m.value}`) }}
            </span>
          </div>
          <p class="hint">{{ t('reflection.calendarHint') }}</p>
        </section>

        <section v-if="pastReflections.length" class="section">
          <p class="section-label">{{ t('reflection.history') }}</p>
          <div class="history">
            <button
              v-for="r in pastReflections"
              :key="r.date"
              class="history-row"
              @click="openDay(r.date)"
            >
              <span class="history-mood">{{ moodEmoji(r.mood) }}</span>
              <span class="history-info">
                <span class="history-date">{{ dayTitle(r.date) }}</span>
                <span v-if="r.note" class="history-note">{{ r.note }}</span>
              </span>
              <span class="history-meta">{{ pastDone(r.date) }}</span>
            </button>
          </div>
        </section>
      </template>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useHabitsStore } from '../stores/habits'
import { useChallengesStore } from '../stores/challenges'
import { statusPill } from '../composables/uiState'
import { logEvent } from '../composables/useAnalytics'
import {
  fetchDayStats,
  recapOf,
  reflectionOf,
  disciplineText,
  winsText,
  minutesText,
  doneText,
  challengeText,
  dayTitle,
} from '../composables/useDayRecap'
import {
  isMood,
  OBSTACLES,
  MOODS,
  obstacleKey,
  isObstacleKey,
  moodCalendar,
  notePromptIndex,
} from '../lib/reflection'
import { dayKey } from '../lib/discipline'
import { t } from '../i18n'

const route = useRoute()
const router = useRouter()
const store = useHabitsStore()
const challenges = useChallengesStore()

const EMOJI = { great: '💪', good: '🙂', neutral: '😐', tired: '😴' }
const moods = MOODS.map((value) => ({ value, emoji: EMOJI[value] }))
const moodEmoji = (v) => EMOJI[v] || '—'

// День — та же конвенция, что у отметок привычек (UTC, dayKey).
const today = dayKey()
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const day = computed(() => {
  const d = String(route.query.day || '')
  return DAY_RE.test(d) && d < today ? d : today
})
const isToday = computed(() => day.value === today)

const recap = computed(() => recapOf(day.value))
const reflection = computed(() => reflectionOf(day.value))

// Форма открыта, пока за сегодня нет итога, или после «Изменить».
const editRequested = ref(false)
const editing = computed(() => isToday.value && (!reflection.value || editRequested.value))

const selectedMood = ref(null)
const selectedObstacles = ref([])
const note = ref('')

function fillForm() {
  const r = reflectionOf(today)
  selectedMood.value = r?.mood || null
  selectedObstacles.value = (r?.obstacles || []).filter(isObstacleKey)
  note.value = r?.note || ''
}
fillForm()

function startEdit() {
  fillForm()
  editRequested.value = true
}

function toggleObstacle(key) {
  const i = selectedObstacles.value.indexOf(key)
  if (i === -1) selectedObstacles.value.push(key)
  else selectedObstacles.value.splice(i, 1)
}

// t() читает язык сам — подсказка сменится вместе с ним.
const notePrompt = computed(() => {
  const list = t('reflection.notePrompts')
  return list[notePromptIndex(today, list.length)]
})

async function save() {
  if (!selectedMood.value) return
  editRequested.value = false
  statusPill.value = { text: t('reflection.savedBanner'), tone: 'good' }
  await store.saveReflection({
    date: today,
    mood: selectedMood.value,
    obstacles: selectedObstacles.value,
    note: note.value,
  })
}

// Незнакомая строка (не ключ) показывается как есть.
function obstacleLabel(o) {
  const k = obstacleKey(o)
  return isObstacleKey(k) ? t(`reflection.obstacles.${k}`) : o
}

const calendar = computed(() => moodCalendar(store.reflections, today, 30))
function calendarLabel(c) {
  const mood =
    c.mood && c.mood !== 'none' ? t(`reflection.moods.${c.mood}`) : t('reflection.noReflection')
  return `${dayTitle(c.day)}: ${mood}`
}

const pastReflections = computed(() =>
  store.reflections.filter((r) => r.date < today).sort((a, b) => b.date.localeCompare(a.date)),
)
function pastDone(d) {
  const n = recapOf(d).items.length
  return n ? doneText(n) : ''
}

function openDay(d) {
  if (d === today) return
  logEvent('reflection_opened', { source: 'history', day: d })
  router.push({ path: '/reflection', query: { day: d } })
}

function openStory() {
  router.push(`/reflection/story/${day.value}`)
}

// Прокручивается #app, а не окно (см. style.css).
watch(day, () => {
  editRequested.value = false
  document.getElementById('app')?.scrollTo({ top: 0 })
})

onMounted(() => {
  // Пришли из истории — событие уже записано в openDay.
  if (!route.query.day) {
    logEvent('reflection_opened', {
      source: String(route.query.from || 'tab'),
      has_reflection: Boolean(reflection.value),
    })
  }
  fetchDayStats()
  if (!challenges.loaded) challenges.fetchMine()
})
</script>

<style scoped>
.page-header {
  position: sticky;
  top: 0;
  background: var(--bg);
  padding: var(--safe-top) 24px 12px;
  z-index: 10;
}
.back-btn {
  background: none;
  border: none;
  color: var(--accent);
  font-size: 15px;
  cursor: pointer;
  padding: 0 0 8px;
}
.title {
  font-size: 28px;
  font-weight: 600;
  color: var(--strong);
  margin: 0;
}
.subtitle {
  font-size: 14px;
  color: var(--text-2);
  margin: 4px 0 0;
}
.content {
  padding: 4px 24px 100px;
  display: flex;
  flex-direction: column;
  gap: 22px;
}
.section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.section-label {
  font-size: 12px;
  color: var(--text-2);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  margin: 0;
}

.recap,
.saved {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 16px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.recap-main {
  margin: 2px 0 0;
  font-size: 17px;
  font-weight: 600;
  color: var(--strong);
}
.recap-empty {
  margin: 0;
  font-size: 14px;
  line-height: 1.45;
  color: var(--text-2);
}
.done-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.done-list li {
  display: flex;
  gap: 10px;
  font-size: 15px;
  color: var(--text-mild);
  min-width: 0;
}
.done-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tick {
  color: var(--text-2);
  flex: none;
}
.recap-line {
  margin: 0;
  font-size: 14px;
  color: var(--text-2);
}
.disc {
  margin-top: 4px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cells {
  display: grid;
  grid-template-columns: repeat(30, 1fr);
  gap: 3px;
}
.cell {
  height: 12px;
  border-radius: 3px;
  background: var(--line);
  box-sizing: border-box;
}
.cell.done {
  background: var(--accent);
}
.cell.today {
  background: transparent;
  border: 1.5px solid var(--accent);
}
.cell.before_signup {
  opacity: 0.35;
}

.mood-row {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
}
.mood-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  background: var(--surface-2);
  border: 2px solid var(--line);
  border-radius: 16px;
  padding: 14px 4px 12px;
  cursor: pointer;
  color: var(--text-2);
}
.mood-btn.selected {
  border-color: var(--accent);
  color: var(--accent);
}
.mood-emoji {
  font-size: 30px;
  line-height: 1;
}
.mood-label {
  font-size: 13px;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.chip {
  background: var(--surface-2);
  border: 1.5px solid var(--line-2);
  border-radius: 20px;
  padding: 8px 14px;
  font-size: 14px;
  color: var(--text-2);
  cursor: pointer;
}
.chip.selected {
  border-color: var(--accent);
  color: var(--accent);
}
.chip.static {
  cursor: default;
  padding: 5px 12px;
  font-size: 13px;
}
.note-input {
  border: 1px solid var(--line-2);
  border-radius: 12px;
  padding: 14px;
  font-size: 15px;
  color: var(--strong);
  outline: none;
  font-family: inherit;
  background: var(--surface-2);
}
.primary {
  background: var(--accent);
  color: var(--bg);
  border: none;
  border-radius: 16px;
  padding: 17px;
  font-size: 17px;
  font-weight: 600;
  cursor: pointer;
}
.primary:disabled {
  opacity: 0.45;
}
.primary:active:not(:disabled) {
  transform: scale(0.98);
}
.secondary {
  background: transparent;
  color: var(--accent);
  border: 1px solid var(--line-2);
  border-radius: 14px;
  padding: 14px;
  font-size: 15px;
  cursor: pointer;
}
.actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.saved-mood {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 18px;
  font-weight: 600;
  color: var(--strong);
}
.saved-note {
  margin: 0;
  font-size: 15px;
  line-height: 1.45;
  color: var(--text-soft);
}

/* Календарь настроения: оттенки монохрома от «Без сил» до «Отлично». */
.calendar {
  display: grid;
  grid-template-columns: repeat(10, 1fr);
  gap: 6px;
}
.cal-cell {
  aspect-ratio: 1;
  border-radius: 6px;
  border: none;
  padding: 0;
  cursor: pointer;
  background: var(--track);
  box-sizing: border-box;
}
.cal-cell.m-empty {
  background: transparent;
  border: 1px solid var(--line);
}
.cal-cell.m-none,
.cal-cell.m-tired {
  background: var(--heat-0);
}
.cal-cell.m-neutral {
  background: var(--heat-1);
}
.cal-cell.m-good {
  background: var(--heat-2);
}
.cal-cell.m-great {
  background: var(--heat-3);
}
.cal-cell.today {
  outline: 1.5px solid var(--accent);
  outline-offset: 2px;
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
}
.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-2);
}
.legend-item .cal-cell {
  width: 12px;
  height: 12px;
  border-radius: 3px;
  cursor: default;
}
.hint {
  margin: 0;
  font-size: 12px;
  color: var(--text-3);
}
.history {
  display: flex;
  flex-direction: column;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 14px;
  overflow: hidden;
}
.history-row {
  display: flex;
  align-items: center;
  gap: 12px;
  background: none;
  border: none;
  padding: 12px 14px;
  text-align: left;
  cursor: pointer;
  min-width: 0;
}
.history-row + .history-row {
  border-top: 1px solid var(--line);
}
.history-mood {
  font-size: 22px;
  flex: none;
}
.history-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.history-date {
  font-size: 15px;
  color: var(--strong);
}
.history-note {
  font-size: 13px;
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.history-meta {
  flex: none;
  font-size: 12px;
  color: var(--text-3);
}
</style>
