<template>
  <div class="timer-view">
    <button v-if="!expired" class="back-btn" @click="back">{{ t('common.back') }}</button>

    <div class="habit-info">
      <span class="habit-emoji">{{ habit?.emoji }}</span>
      <h2 class="habit-name">{{ habit?.name }}</h2>
      <p v-if="expired" class="hint">
        {{ t('timer.expired') }}<br />
        {{ t('timer.expiredAsk', { habit: habit?.name }) }}
      </p>
      <p v-else class="hint">
        {{ extended ? t('timer.shortDone', { n: overrideMinutes }) : t('timer.hint') }}
      </p>
    </div>

    <div class="circle-wrap">
      <svg viewBox="0 0 120 120" class="circle-svg">
        <!-- Цвета — через style, а не атрибут stroke: так они берутся из темы. -->
        <circle cx="60" cy="60" r="54" fill="none" style="stroke: var(--track)" stroke-width="8" />
        <circle
          cx="60"
          cy="60"
          r="54"
          fill="none"
          stroke-width="8"
          stroke-linecap="round"
          stroke-dasharray="339.3"
          :stroke-dashoffset="dashOffset"
          transform="rotate(-90 60 60)"
          style="stroke: var(--accent); transition: stroke-dashoffset 1s linear"
        />
      </svg>
      <div class="timer-text">{{ formattedTime }}</div>
    </div>

    <!-- Укороченный таймер досижен, привычка уже засчитана: можно досидеть до
         обычной длительности или закончить. «Отложить» и «Пропустить» тут
         не нужны — откладывать нечего. -->
    <!-- Таймер закончился, пока приложение было закрыто: не засчитываем молча,
         спрашиваем. -->
    <div v-if="expired" class="actions">
      <button class="main-btn" @click="confirmExpired">{{ t('timer.expiredYes') }}</button>
      <button class="secondary-btn" @click="declineExpired">{{ t('timer.expiredNo') }}</button>
    </div>

    <div v-else-if="extended" class="actions">
      <button v-if="offerFull" class="main-btn" @click="continueFull">
        {{ t('timer.continueTo', { n: habit?.duration }) }}
      </button>
      <button v-else-if="running" class="main-btn pause" @click="pause">{{ t('timer.pause') }}</button>
      <button v-else class="main-btn" @click="resume">{{ t('timer.resume') }}</button>

      <button class="secondary-btn" @click="enough">{{ t('timer.enough') }}</button>
    </div>

    <div v-else class="actions">
      <button v-if="!started" class="main-btn" @click="start">{{ t('timer.start') }}</button>
      <button v-else-if="running" class="main-btn pause" @click="pause">{{ t('timer.pause') }}</button>
      <button v-else class="main-btn" @click="resume">{{ t('timer.resume') }}</button>

      <button class="secondary-btn" @click="postpone">{{ t('timer.postpone') }}</button>
      <button class="skip-btn" @click="skip">{{ t('timer.skipToday') }}</button>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useHabitsStore } from '../stores/habits'
import { logEvent } from '../composables/useAnalytics'
import { isFirstScreen } from '../lib/boot'
import { t } from '../i18n'

const router = useRouter()
const route = useRoute()
const store = useHabitsStore()

const habit = computed(() => store.habits.find((h) => h.id === route.params.id))

// Переход из пуша-возвращения: ?min=N задаёт уменьшенную планку, ?re=<id> —
// строку в reengagement_log, которую надо отметить открытой.
const reengageId = computed(() => route.query.re || null)
const overrideMinutes = computed(() => {
  const m = Number(route.query.min)
  return Number.isFinite(m) && m > 0 && m <= 180 ? m : null
})
// Уменьшенная планка короче самой привычки (анти-скролл и пуши-возвращения
// дают 5 минут на 19-минутный «Подкаст»). Досидев её, человек может продолжить
// до обычной длительности — тогда таймер считает уже от полной.
// Первое выполнение из онбординга (?from=first): 2-минутная планка без
// предложения досидеть, после неё — экран «Готово. День 1».
const firstRun = computed(() => route.query.from === 'first')
// Короткий таймер «сразу, без вопросов»: первое выполнение и баннер «не два
// подряд» на главной (?from=discipline). Запускается сам, досидеть не
// предлагает, а прерывание не помечает привычку пропущенной.
const quickRun = computed(() => firstRun.value || route.query.from === 'discipline')

const canExtend = computed(
  () =>
    !quickRun.value && overrideMinutes.value != null && overrideMinutes.value < (habit.value?.duration || 0),
)
const extended = ref(false)
// Экран выбора «продолжить / хватит» сразу после укороченного таймера.
const offerFull = ref(false)

const totalSeconds = computed(
  () =>
    ((extended.value ? habit.value?.duration : overrideMinutes.value || habit.value?.duration) ||
      5) * 60,
)

const secondsLeft = ref(totalSeconds.value)
const started = ref(false)
const running = ref(false)
// Время вышло, пока приложение было закрыто, — ждём ответа «засчитать?».
const expired = ref(false)

// Параметры запуска (планка из пуша, откуда пришли) — вместе с таймером в
// сторе: после перезапуска приложения таймер открывается с ними же.
const QUERY_KEYS = ['min', 're', 'from', 'app', 'test']
const timerQuery = () =>
  Object.fromEntries(QUERY_KEYS.filter((k) => route.query[k] != null).map((k) => [k, String(route.query[k])]))
let interval = null
let startTime = null
let elapsed = 0

// Восстановление таймера после случайного ухода на другую вкладку: состояние
// лежит в сторе и привязано к метке старта, поэтому время «идёт» даже пока
// экран был закрыт. Восстанавливаем только сегодняшний таймер этой привычки.
onMounted(() => {
  const saved = store.activeTimer

  // Привычки нет на телефоне (удалена, кэш пуст) — показывать нечего.
  if (!habit.value) {
    if (saved?.habitId === route.params.id) store.activeTimer = null
    router.replace('/')
    return
  }

  markReengageOpened()

  if (!saved || saved.habitId !== route.params.id) {
    // «Начать» уже нажато на предыдущем экране (первое выполнение, кнопка или
    // чип на главной — ?auto=1) — второй «Старт» не просим.
    if ((quickRun.value || route.query.auto === '1') && habit.value) start()
    return
  }
  if (new Date(saved.startedAt).toDateString() !== new Date().toDateString()) {
    store.activeTimer = null
    return
  }

  started.value = true
  // Таймер уже был продлён до полной длительности — считаем от неё.
  if (saved.extra) extended.value = true
  elapsed = saved.elapsedBefore
  // Открыт первым экраном после запуска или перезагрузки WebView — значит,
  // таймер восстановлен, а не открыт с другой вкладки.
  const restored = isFirstScreen()
  if (saved.running) {
    startTime = saved.startedAt
    const delta = Math.floor((Date.now() - startTime) / 1000)
    secondsLeft.value = Math.max(0, totalSeconds.value - elapsed - delta)
    if (secondsLeft.value <= 0) {
      // Продление уже после засчитанной привычки — спрашивать не о чем.
      if (restored && !extended.value) {
        expired.value = true
        running.value = false
        return
      }
      complete()
    } else {
      running.value = true
      tick()
      enableWakeLock()
      if (restored) logEvent('timer_restored', { result: 'continued' })
    }
  } else {
    secondsLeft.value = Math.max(0, totalSeconds.value - elapsed)
    if (restored) logEvent('timer_restored', { result: 'continued' })
  }
})

function confirmExpired() {
  expired.value = false
  logEvent('timer_restored', { result: 'expired_confirmed' })
  complete()
}

function declineExpired() {
  expired.value = false
  store.activeTimer = null
  logEvent('timer_restored', { result: 'expired_declined' })
  if (firstRun.value) logFirstRunAbandoned()
  router.replace('/')
}

// Уход со страницы НЕ сбрасывает store.activeTimer — только глушим интервал
// этого экземпляра, чтобы не было двойных тиков при возврате.
onUnmounted(() => {
  clearInterval(interval)
  disableWakeLock()
})

const formattedTime = computed(() => {
  const m = Math.floor(secondsLeft.value / 60)
  const s = secondsLeft.value % 60
  return `${m}:${s.toString().padStart(2, '0')}`
})

const dashOffset = computed(() => {
  const progress = secondsLeft.value / totalSeconds.value
  return 339.3 * (1 - progress)
})

function start() {
  started.value = true
  running.value = true
  startTime = Date.now()
  store.activeTimer = {
    habitId: route.params.id,
    startedAt: startTime,
    elapsedBefore: 0,
    running: true,
    // Первое нажатие «Старт» — для onboarding_first_run_completed {seconds}.
    firstAt: startTime,
    query: timerQuery(),
  }
  logEvent('timer_started', { habitId: route.params.id, name: habit.value?.name })
  tick()
  enableWakeLock()
}

function tick() {
  interval = setInterval(() => {
    const now = Date.now()
    const delta = Math.floor((now - startTime) / 1000)
    secondsLeft.value = Math.max(0, totalSeconds.value - elapsed - delta)
    if (secondsLeft.value <= 0) {
      clearInterval(interval)
      running.value = false
      disableWakeLock()
      complete()
    }
  }, 1000)
}

function pause() {
  clearInterval(interval)
  elapsed += Math.floor((Date.now() - startTime) / 1000)
  running.value = false
  if (store.activeTimer) {
    store.activeTimer = { ...store.activeTimer, elapsedBefore: elapsed, running: false }
  }
}

function resume() {
  startTime = Date.now()
  running.value = true
  if (store.activeTimer) {
    store.activeTimer = { ...store.activeTimer, startedAt: startTime, running: true }
  }
  tick()
}

// Пришли из пуша-возвращения. Саму отметку об открытии ставит usePush — она
// общая для всех типов пушей, здесь только событие для аналитики.
function markReengageOpened() {
  if (!reengageId.value) return
  logEvent('reengage_opened', { habitId: route.params.id, minutes: overrideMinutes.value })
}

function complete() {
  if (extended.value) return finishExtended()
  const firstAt = store.activeTimer?.firstAt
  store.activeTimer = null
  // minutes — сколько реально отсижено (планка или полная длительность):
  // из них «Итог дня» считает минуты на себя (supabase/day_stats.sql).
  logEvent('timer_completed', {
    habitId: route.params.id,
    name: habit.value?.name,
    minutes: overrideMinutes.value ?? habit.value?.duration ?? null,
  })
  // Человек не просто открыл пуш, а досидел таймер — самый ценный сигнал.
  if (reengageId.value) {
    logEvent('reengage_completed', {
      habitId: route.params.id,
      minutes: overrideMinutes.value,
    })
  }
  // Таймер запущен с экрана перехвата и досижен: вместо ленты — привычка.
  // Проверочные запуски из настроек (test=1) в статистику не идут.
  if (route.query.from === 'wake' && route.query.test !== '1') {
    logEvent('wake_habit_completed', {
      app: route.query.app || 'unknown',
      habitId: route.params.id,
      minutes: overrideMinutes.value,
    })
  }
  // Привычку удалили, пока шёл таймер, — засчитывать некуда.
  if (!habit.value) {
    router.replace('/')
    return
  }
  // Тот же путь, что у обычного выполнения: серия, чекин челленджа, пуши.
  store.completeHabit(habit.value.id)
  if (firstRun.value) {
    logEvent('onboarding_first_run_completed', {
      habitId: route.params.id,
      seconds: firstAt ? Math.round((Date.now() - firstAt) / 1000) : totalSeconds.value,
    })
    router.replace(`/first-run?habit=${encodeURIComponent(route.params.id)}&done=1`)
    return
  }
  // Привычка засчитана в любом случае. Если она длиннее планки — предлагаем
  // досидеть: таймер встаёт на паузу на остатке полной длительности.
  if (canExtend.value) {
    elapsed = overrideMinutes.value * 60
    extended.value = true
    offerFull.value = true
    secondsLeft.value = Math.max(0, totalSeconds.value - elapsed)
    return
  }
  router.replace('/')
}

function continueFull() {
  offerFull.value = false
  started.value = true
  running.value = true
  startTime = Date.now()
  store.activeTimer = {
    habitId: route.params.id,
    startedAt: startTime,
    elapsedBefore: elapsed,
    running: true,
    // Метка для восстановления: считать от полной длительности, а не от планки.
    extra: true,
    query: timerQuery(),
  }
  logEvent('timer_extended', {
    habitId: route.params.id,
    from: overrideMinutes.value,
    to: habit.value?.duration,
  })
  tick()
  enableWakeLock()
}

function finishExtended() {
  store.activeTimer = null
  // extra — досиженное сверх планки: идёт в минуты «Итога дня». С fromWake
  // эти же минуты считаются в итогах недели как «дело вместо скролла».
  const fromWake = route.query.from === 'wake' && route.query.test !== '1'
  logEvent('timer_extended_completed', {
    habitId: route.params.id,
    minutes: habit.value?.duration,
    extra: Math.max(0, (habit.value?.duration || 0) - (overrideMinutes.value ?? habit.value?.duration ?? 0)),
    ...(fromWake ? { fromWake: true } : {}),
  })
  router.replace('/')
}

// «Хватит на сегодня»: привычка уже засчитана, просто выходим.
function enough() {
  clearInterval(interval)
  disableWakeLock()
  store.activeTimer = null
  router.replace('/')
}

function postpone() {
  clearInterval(interval)
  disableWakeLock()
  store.activeTimer = null
  logEvent('timer_abandoned', { habitId: route.params.id, name: habit.value?.name, reason: 'postpone' })
  if (firstRun.value) logFirstRunAbandoned()
  router.replace('/')
}

// Первое выполнение прервано — без упрёков на главную, где «Начать» уже есть.
function logFirstRunAbandoned() {
  logEvent('onboarding_first_run_skipped', { habitId: route.params.id, reason: 'abandoned' })
}

function back() {
  // После перезапуска приложения истории нет — «Назад» ведёт на главную.
  if (!quickRun.value) return window.history.state?.back ? router.back() : router.replace('/')
  clearInterval(interval)
  disableWakeLock()
  store.activeTimer = null
  if (firstRun.value) logFirstRunAbandoned()
  router.replace('/')
}

function skip() {
  // В коротком таймере «Пропустить» = прервать: день не помечаем пропущенным,
  // иначе с главной исчезнет кнопка «Начать прямо сейчас».
  if (quickRun.value) return back()
  clearInterval(interval)
  disableWakeLock()
  store.activeTimer = null
  store.skipHabitToday(route.params.id)
  logEvent('timer_abandoned', { habitId: route.params.id, name: habit.value?.name, reason: 'skip' })
  router.replace('/')
}

// экран не гаснет пока таймер идёт
let wakeLock = null

async function enableWakeLock() {
  try {
    if ('wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen')
    }
  } catch (e) {
    console.log('WakeLock error:', e)
  }
}

function disableWakeLock() {
  if (wakeLock) {
    wakeLock.release()
    wakeLock = null
  }
}

</script>

<style scoped>
.timer-view {
  padding: 60px 24px 100px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 24px;
  min-height: 100vh;
}
.back-btn {
  align-self: flex-start;
  background: none;
  border: none;
  font-size: 15px;
  color: var(--accent);
  cursor: pointer;
  padding: 0;
}
.habit-info {
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}
.habit-emoji {
  font-size: 48px;
}
.habit-name {
  font-size: 22px;
  font-weight: 600;
  color: var(--strong);
  margin: 0;
}
.hint {
  font-size: 13px;
  color: var(--text-2);
  margin: 0;
  text-align: center;
}
.circle-wrap {
  position: relative;
  width: 200px;
  height: 200px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.circle-svg {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
}
.timer-text {
  font-size: 42px;
  font-weight: 600;
  color: var(--accent);
  z-index: 1;
}
.actions {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 16px;
}
.main-btn {
  background: var(--accent);
  color: var(--bg);
  border: none;
  border-radius: 16px;
  padding: 18px;
  font-size: 17px;
  font-weight: 500;
  cursor: pointer;
}
.main-btn.pause {
  background: var(--fill);
  color: var(--accent);
}
.main-btn:active {
  transform: scale(0.98);
}
.secondary-btn {
  background: var(--fill);
  border: none;
  border-radius: 12px;
  padding: 14px;
  font-size: 15px;
  color: var(--text-2);
  cursor: pointer;
}
.skip-btn {
  background: none;
  border: none;
  font-size: 14px;
  color: var(--text-3);
  cursor: pointer;
  padding: 8px;
}
</style>
