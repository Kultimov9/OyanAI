<template>
  <!-- Первое выполнение сразу после онбординга. Режимы:
       ?habit=ID       — своя привычка (самая короткая из выбранных), &done=1 — итог;
       ?try=1          — привычек не выбрали: официальный челлендж или разминка;
       ?soon=ID        — вступил в ещё не начавшийся челлендж: «Старт {дата}». -->
  <div class="first-run">
    <!-- Своя привычка: предложение и итог. -->
    <div v-if="mode === 'habit' && habit" class="content">
      <template v-if="!done">
        <span class="label">{{ t('firstRun.label') }}</span>
        <span class="emoji">{{ habit.emoji }}</span>
        <h1 class="title">{{ t('firstRun.title') }}</h1>
        <p class="habit">{{ habit.name }}</p>
        <p class="text">{{ t('firstRun.text', { n: minutes, word: minuteWord }) }}</p>
        <button class="primary" @click="start">{{ t('firstRun.start', { n: minutes, word: minuteWord }) }}</button>
        <button class="quiet" @click="later">{{ t('firstRun.later') }}</button>
        <button class="code-link small" @click="haveCode">{{ t('firstRun.haveCode') }}</button>
      </template>

      <template v-else>
        <span class="emoji">{{ habit.emoji }}</span>
        <h1 class="title">{{ t('firstRun.doneTitle') }}</h1>
        <p class="habit">{{ habit.name }}</p>
        <p class="text">{{ t('firstRun.doneText') }}</p>
        <button class="primary" @click="home">{{ t('firstRun.home') }}</button>
      </template>
    </div>

    <!-- Привычек не выбрали: общий челлендж, если в него можно вступить, иначе разминка. -->
    <div v-else-if="mode === 'try' && ready" class="content">
      <template v-if="official">
        <span class="label">{{ t('challenge.officialLabel') }}</span>
        <span class="emoji">{{ official.emoji }}</span>
        <h1 class="title">{{ official.title }}</h1>
        <p class="habit">{{ t('challenge.each', { habit: official.habit_name, n: official.duration_min }) }}</p>
        <p class="text">
          {{ statusText(official) }} ·
          {{ official.members_count }} {{ plural(official.members_count, 'challenge.memberWord') }}
        </p>
        <p v-if="error" class="error">{{ errorText(error, challenges.limits) }}</p>
        <button class="primary" :disabled="busy" @click="joinOfficial">
          {{ busy ? t('challenge.joining') : t('challenge.participate') }}
        </button>
      </template>
      <template v-else>
        <span class="label">{{ t('firstRun.label') }}</span>
        <span class="emoji">{{ WARMUP.emoji }}</span>
        <h1 class="title">{{ t('firstRun.tryTitle') }}</h1>
        <p class="habit">{{ warmupName }}</p>
        <p class="text">{{ t('firstRun.tryText') }}</p>
        <button class="primary" :disabled="busy" @click="startWarmup">{{ t('firstRun.tryStart') }}</button>
      </template>
      <button class="quiet" @click="later">{{ t('firstRun.later') }}</button>
      <button class="code-link small" @click="haveCode">{{ t('firstRun.haveCode') }}</button>
    </div>

    <!-- Вступил, но челлендж ещё не начался. -->
    <div v-else-if="mode === 'soon' && soon" class="content">
      <span class="emoji">{{ soon.emoji }}</span>
      <h1 class="title">{{ t('firstRun.soonTitle', { date: formatDay(soon.start_date, { month: 'long' }) }) }}</h1>
      <p class="habit">{{ soon.title }}</p>
      <p class="text">{{ t('firstRun.soonText') }}</p>
      <button class="primary" @click="afterSoon">{{ t('firstRun.continue') }}</button>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useHabitsStore } from '../stores/habits'
import { useChallengesStore } from '../stores/challenges'
import { logEvent } from '../composables/useAnalytics'
import { scheduleChallengeStart } from '../composables/useNotifications'
import { statusText, errorText } from '../composables/challengeText'
import {
  firstRunMinutes,
  firstRunTimerPath,
  firstRunPath,
  clearFirstRun,
  rememberFirstRunHabit,
  WARMUP,
} from '../lib/firstRun'
import { t, plural, formatDay } from '../i18n'

const route = useRoute()
const router = useRouter()
const store = useHabitsStore()
const challenges = useChallengesStore()

const mode = computed(() => (route.query.soon ? 'soon' : route.query.try === '1' ? 'try' : 'habit'))
const habit = computed(() => store.habits.find((h) => h.id === route.query.habit) || null)
const done = computed(() => route.query.done === '1')
const minutes = computed(() => firstRunMinutes(habit.value?.duration))
const minuteWord = computed(() => plural(minutes.value, 'firstRun.minuteWord'))
const warmupName = computed(() => t('challenge.templates.warmup.habit'))

const ready = ref(false) // try: список официальных загружен
const official = ref(null)
const soon = ref(null)
const busy = ref(false)
const error = ref('')

const today = () => new Date().toISOString().split('T')[0]

// Не onMounted: переход внутри экрана (?try=1 → ?soon=ID) переиспользует
// компонент, и инициализация должна пройти заново.
watch(() => route.fullPath, init, { immediate: true })

async function init() {
  if (route.path !== '/first-run') return
  busy.value = false
  error.value = ''
  if (mode.value === 'soon') return showSoon()
  if (mode.value === 'try') return showTry()

  // Экран одноразовый: что бы ни выбрал человек, повторно не предлагаем.
  clearFirstRun()
  const h = habit.value
  // Привычки нет или она уже сделана сегодня — предлагать нечего.
  if (!h || (!done.value && h.completedDates.includes(today()))) {
    router.replace('/')
    return
  }
  if (!done.value) {
    logEvent('onboarding_first_run_shown', {
      mode: 'habit',
      habitId: h.id,
      minutes: minutes.value,
      challenge: Boolean(h.challengeId),
    })
  }
}

async function showTry() {
  await challenges.fetchMine()
  // my_challenges отдаёт только официальные, в которые ещё можно вступить.
  official.value = challenges.official[0] || null
  ready.value = true
  logEvent('onboarding_first_run_shown', {
    mode: official.value ? 'official' : 'warmup',
    ...(official.value ? { challenge_id: official.value.id } : {}),
  })
}

async function showSoon() {
  const res = await challenges.get(String(route.query.soon))
  if (!res.ok) {
    afterSoon()
    return
  }
  soon.value = res.challenge
  scheduleChallengeStart(res.challenge)
}

// После «Старт {дата}»: первое выполнение своей привычки или главная.
function afterSoon() {
  router.replace(firstRunPath())
}

function start() {
  logEvent('onboarding_first_run_started', { mode: 'habit', habitId: habit.value.id, minutes: minutes.value })
  // Обычный таймер этой привычки с укороченной планкой; длительность самой
  // привычки не меняется.
  router.replace(firstRunTimerPath(habit.value.id, habit.value.duration))
}

// Разминка создаётся только по «Начать»: «Позже» не оставляет лишней привычки.
async function startWarmup() {
  if (busy.value) return
  busy.value = true
  const id = await store.addHabit(warmupName.value, WARMUP.emoji, WARMUP.duration, false, WARMUP.context)
  logEvent('onboarding_first_run_started', { mode: 'warmup', habitId: id, minutes: WARMUP.duration })
  router.replace(firstRunTimerPath(id, WARMUP.duration))
}

async function joinOfficial() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  const o = official.value
  const res = await challenges.join(o.code, 'onboarding')
  busy.value = false
  if (!res.ok) {
    error.value = res.error
    return
  }
  if (!res.started) {
    router.replace(`/first-run?soon=${res.challenge_id}`)
    return
  }
  logEvent('onboarding_first_run_started', {
    mode: 'official',
    habitId: res.habit_id,
    challenge_id: res.challenge_id,
    minutes: firstRunMinutes(o.duration_min),
  })
  router.replace(firstRunTimerPath(res.habit_id, o.duration_min))
}

function later() {
  logEvent('onboarding_first_run_skipped', {
    mode: mode.value === 'habit' ? 'habit' : official.value ? 'official' : 'warmup',
    ...(habit.value ? { habitId: habit.value.id } : {}),
    reason: 'later',
  })
  router.replace('/')
}

// Код челленджа без ссылки: шаг ввода кода. Свою привычку запоминаем снова —
// «Пропустить» там вернёт сюда, а вступление предложит привычку челленджа.
function haveCode() {
  if (habit.value) rememberFirstRunHabit(habit.value.id)
  router.replace('/c?onboarding=1')
}

function home() {
  router.replace('/')
}
</script>

<style scoped>
.first-run {
  min-height: 100vh;
  display: flex;
  align-items: center;
  background: var(--bg);
}
.content {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: calc(var(--safe-top) + 24px) 28px calc(env(safe-area-inset-bottom) + 40px);
  text-align: center;
}
.label {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-2);
}
.emoji {
  font-size: 84px;
  line-height: 1;
  margin: 8px 0;
}
.title {
  font-size: 28px;
  font-weight: 700;
  line-height: 1.2;
  color: var(--strong);
}
.habit {
  font-size: 17px;
  font-weight: 500;
  color: var(--strong);
}
.text {
  max-width: 300px;
  font-size: 15px;
  line-height: 1.5;
  color: var(--text-2);
}
.primary {
  align-self: stretch;
  margin-top: 16px;
  padding: 17px;
  border: none;
  border-radius: 16px;
  background: var(--accent);
  color: var(--bg);
  font-size: 17px;
  font-weight: 600;
  cursor: pointer;
}
.primary:active {
  transform: scale(0.98);
}
.error {
  font-size: 14px;
  color: #ef4444;
}
.primary:disabled {
  opacity: 0.6;
}
.code-link.small {
  margin-top: 20px;
  font-size: 13px;
  color: var(--text-3);
}
.code-link {
  margin-top: 12px;
  border: none;
  background: none;
  padding: 8px;
  font-size: 14px;
  color: var(--accent);
  cursor: pointer;
}
.quiet {
  border: none;
  background: none;
  padding: 10px;
  font-size: 14px;
  color: var(--text-3);
  cursor: pointer;
}
</style>
