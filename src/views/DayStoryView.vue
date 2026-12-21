<template>
  <div class="story">
    <div class="page-header">
      <button class="back-btn" @click="goBack">{{ t('common.back') }}</button>
      <h1 class="title">{{ t('dayStory.title') }}</h1>
      <span />
    </div>

    <div class="content">
      <div class="card-wrap">
        <canvas ref="canvas" class="card" />
      </div>

      <!-- Заметка и названия дел бывают личными: заметка по умолчанию скрыта. -->
      <div v-if="reflection?.note" class="toggle-row">
        <div>
          <p class="toggle-title">{{ t('dayStory.showNote') }}</p>
          <p class="toggle-hint">{{ t('dayStory.showNoteHint') }}</p>
        </div>
        <button
          class="switch"
          :class="{ on: showNote }"
          role="switch"
          :aria-checked="showNote"
          :aria-label="t('dayStory.showNote')"
          @click="showNote = !showNote"
        >
          <span class="knob" />
        </button>
      </div>
      <div v-if="recap.items.length" class="toggle-row">
        <div>
          <p class="toggle-title">{{ t('dayStory.showList') }}</p>
          <p class="toggle-hint">{{ t('dayStory.showListHint') }}</p>
        </div>
        <button
          class="switch"
          :class="{ on: showList }"
          role="switch"
          :aria-checked="showList"
          :aria-label="t('dayStory.showList')"
          @click="showList = !showList"
        >
          <span class="knob" />
        </button>
      </div>

      <div class="actions">
        <button class="primary" :disabled="busy" @click="share">{{ t('dayStory.share') }}</button>
        <button class="secondary" :disabled="busy" @click="save">{{ t('dayStory.save') }}</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, nextTick, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useChallengesStore } from '../stores/challenges'
import { logEvent } from '../composables/useAnalytics'
import { statusPill } from '../composables/uiState'
import { shareCard, saveCard } from '../composables/useWeekly'
import { fetchDayStats, recapOf, reflectionOf, storyCard } from '../composables/useDayRecap'
import { drawDayCard } from '../lib/dayCard'
import { ensureCardFont } from '../lib/weekCard'
import { dayKey } from '../lib/discipline'
import { t, locale } from '../i18n'

const route = useRoute()
const router = useRouter()
const challenges = useChallengesStore()

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const day = computed(() => {
  const d = String(route.params.day || '')
  return DAY_RE.test(d) && d <= dayKey() ? d : dayKey()
})

const recap = computed(() => recapOf(day.value))
const reflection = computed(() => reflectionOf(day.value))
const showNote = ref(false)
const showList = ref(true)
const busy = ref(false)
const canvas = ref(null)

function goBack() {
  if (window.history.state?.back) router.back()
  else router.replace('/reflection')
}

const fileName = computed(() => `oyan-day-${day.value}.png`)

async function draw() {
  await nextTick()
  if (!canvas.value) return
  await ensureCardFont()
  // Пока ждали шрифт, экран могли закрыть.
  if (!canvas.value) return
  drawDayCard(
    canvas.value,
    storyCard(recap.value, reflection.value, {
      showNote: showNote.value,
      showList: showList.value,
    }),
  )
}

watch([recap, reflection, showNote, showList, locale], draw)

const toggles = () => ({
  day: day.value,
  note_shown: showNote.value && Boolean(reflection.value?.note),
  list_shown: showList.value && recap.value.items.length > 0,
})

async function share() {
  if (busy.value) return
  busy.value = true
  try {
    const { ok, target } = await shareCard(canvas.value, fileName.value)
    if (ok) logEvent('reflection_story_shared', { ...toggles(), target })
  } catch (e) {
    console.log('share day story error:', e)
    statusPill.value = { text: t('week.shareFailed'), tone: 'bad' }
  } finally {
    busy.value = false
  }
}

async function save() {
  if (busy.value) return
  busy.value = true
  try {
    await saveCard(canvas.value, fileName.value)
    logEvent('reflection_story_saved', toggles())
    statusPill.value = { text: t('week.saved'), tone: 'good' }
  } catch (e) {
    console.log('save day story error:', e)
    statusPill.value = { text: t('week.saveFailed'), tone: 'bad' }
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  draw()
  logEvent('reflection_story_previewed', {
    day: day.value,
    in_challenge: Boolean(recap.value.challenge),
    has_note: Boolean(reflection.value?.note),
  })
  // Прямой переход (не с экрана итога) — данных дня ещё может не быть.
  fetchDayStats()
  if (!challenges.loaded) challenges.fetchMine()
})
</script>

<style scoped>
.story {
  min-height: 100vh;
  background: var(--bg);
}
.page-header {
  position: sticky;
  top: 0;
  background: var(--bg);
  padding: var(--safe-top) 24px 12px;
  z-index: 10;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
}
.back-btn {
  justify-self: start;
  background: none;
  border: none;
  color: var(--accent);
  font-size: 15px;
  cursor: pointer;
  padding: 0;
}
.title {
  justify-self: center;
  font-size: 18px;
  font-weight: 600;
  color: var(--strong);
  margin: 0;
}
.content {
  padding: 4px 24px calc(env(safe-area-inset-bottom) + 40px);
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.card-wrap {
  display: flex;
  justify-content: center;
}
/* Сама картинка 1080×1920 — на экране уменьшенная. */
.card {
  width: min(64vw, 270px);
  aspect-ratio: 9 / 16;
  border-radius: 20px;
  border: 1px solid var(--line);
  background: var(--bg);
}
.toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 14px;
  padding: 14px 16px;
}
.toggle-title {
  margin: 0;
  font-size: 15px;
  color: var(--accent);
}
.toggle-hint {
  margin: 3px 0 0;
  font-size: 13px;
  color: var(--text-3);
}
.switch {
  width: 46px;
  height: 28px;
  border-radius: 14px;
  border: none;
  background: var(--line-2);
  position: relative;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.2s;
}
.switch.on {
  background: var(--accent);
}
.knob {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--text-3);
  transition:
    transform 0.2s,
    background 0.2s;
}
.switch.on .knob {
  transform: translateX(18px);
  background: var(--bg);
}
.actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.primary {
  background: var(--accent);
  color: var(--bg);
  border: none;
  border-radius: 14px;
  padding: 15px;
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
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
.primary:disabled,
.secondary:disabled {
  opacity: 0.6;
}
</style>
