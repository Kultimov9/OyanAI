<template>
  <div class="timer-view" :class="[`phase-${phase}`, { focus }]">
    <!-- Верх: «Назад» до старта, «⋯» во время таймера. -->
    <div class="top">
      <button v-if="!focus" class="back-btn" @click="back">{{ t('common.back') }}</button>
      <span v-else />
      <button
        v-if="phase === 'running' || phase === 'paused'"
        class="more-btn"
        :aria-label="t('timer.more')"
        @click="menu = !menu"
      >
        ⋯
      </button>
    </div>

    <!-- Меню «⋯»: всё, что не нужно во время дела. -->
    <Transition name="fade">
      <div v-if="menu" class="menu-layer" @click.self="menu = false">
        <div class="menu" role="menu">
          <button role="menuitem" @click="postpone">{{ t('timer.postpone') }}</button>
          <button role="menuitem" class="danger" @click="skip">{{ t('timer.skipToday') }}</button>
        </div>
      </div>
    </Transition>

    <!-- Экран итога. -->
    <Transition name="rise">
      <div v-if="phase === 'done' && resultShown" class="result">
        <p class="result-title">{{ dayWasDone ? t('timer.doneMore') : t('timer.doneDay') }}</p>
        <div class="strip" :aria-label="disciplineLabel">
          <i
            v-for="(cell, i) in stripCells"
            :key="i"
            class="cell"
            :class="[cell, { now: i === stripCells.length - 1 && !dayWasDone, filled: todayFilled }]"
          />
        </div>
        <p class="result-sub">{{ disciplineLabel }}</p>

        <div class="actions">
          <button v-if="next" class="main-btn" @click="goNext">
            {{ t('timer.next', { habit: next.name, n: next.duration || 5 }) }}
          </button>
          <button class="outline-btn" @click="startOvertime">{{ t('timer.more5') }}</button>
          <button v-if="next" class="link-btn" @click="goHome">{{ t('timer.toHome') }}</button>
          <button v-else class="main-btn" @click="goHome">{{ t('timer.toHome') }}</button>
        </div>
      </div>
    </Transition>

    <template v-if="!(phase === 'done' && resultShown)">
      <div class="habit-info">
        <span class="habit-emoji">{{ habit?.emoji }}</span>
        <h2 class="habit-name">{{ habit?.name }}</h2>
      </div>

      <FlywheelDial
        :key="phase === 'overtime' ? 'over' : 'main'"
        :progress="progress"
        :running="phase === 'running' || phase === 'overtime'"
        :burst="phase === 'done'"
      >
        <div class="clock" role="timer" :aria-label="clockText">
          <span v-for="(ch, i) in clockText" :key="i" class="ch" :class="{ sep: ch === ':' || ch === '+' }">
            <Transition name="digit">
              <span :key="ch">{{ ch }}</span>
            </Transition>
          </span>
        </div>
      </FlywheelDial>

      <p class="meaning">{{ meaningText }}</p>

      <div class="actions">
        <template v-if="phase === 'expired'">
          <button class="main-btn" @click="confirmExpired">{{ t('timer.expiredYes') }}</button>
          <button class="secondary-btn" @click="declineExpired">{{ t('timer.expiredNo') }}</button>
        </template>
        <template v-else-if="phase === 'ready'">
          <button class="main-btn" @click="start">{{ t('timer.start') }}</button>
          <button class="secondary-btn" @click="postpone">{{ t('timer.postpone') }}</button>
          <button class="skip-btn" @click="skip">{{ t('timer.skipToday') }}</button>
        </template>
        <button v-else-if="phase === 'running'" class="main-btn pause" @click="pause">
          {{ t('timer.pause') }}
        </button>
        <button v-else-if="phase === 'paused'" class="main-btn" @click="resume">{{ t('timer.resume') }}</button>
        <button v-else-if="phase === 'overtime'" class="main-btn" @click="stopOvertime">
          {{ t('timer.finish') }}
        </button>
      </div>
    </template>
  </div>
</template>

<script setup>
// «Маховик» — экран таймера привычки.
//
// Фазы: ready → running ⇄ paused → done (итог) → overtime («Ещё 5 минут»).
// expired — таймер закончился в прошлый день, пока приложение было закрыто.
//
// Время считается от отметки старта (store.activeTimer.startedAt), а не
// счётчиком интервалов: интервал только перерисовывает. Поэтому таймер
// переживает блокировку экрана, сворачивание и выгрузку WebView.
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import FlywheelDial from '../components/FlywheelDial.vue'
import { useHabitsStore } from '../stores/habits'
import { useChallengesStore } from '../stores/challenges'
import { logEvent } from '../composables/useAnalytics'
import { scheduleTimerEnd, cancelTimerEnd } from '../composables/useNotifications'
import { timerFocus } from '../composables/uiState'
import { isFirstScreen } from '../lib/boot'
import { dayKey, userDiscipline, PCT_MIN_DAYS } from '../lib/discipline'
import { localDay } from '../lib/dates'
import {
  timerSource,
  deedsToday,
  meaningLine,
  ordinal,
  nextHabit,
  formatClock,
  OVERTIME_GOAL_SEC,
  OVERTIME_MAX_SEC,
  RESTORE_MAX_MS,
} from '../lib/flywheel'
import * as device from '../lib/device'
import { t, plural, locale } from '../i18n'

const router = useRouter()
const route = useRoute()
const store = useHabitsStore()
const challenges = useChallengesStore()

const habit = computed(() => store.habits.find((h) => h.id === route.params.id))

// Пуш-возвращение: ?min=N — уменьшенная планка, ?re=<id> — строка в
// reengagement_log. Первое выполнение из онбординга (?from=first) и баннер
// «не два подряд» (?from=discipline) — короткий таймер «сразу»: запускается
// сам, а прерывание не помечает привычку пропущенной.
const reengageId = computed(() => route.query.re || null)
const overrideMinutes = computed(() => {
  const m = Number(route.query.min)
  return Number.isFinite(m) && m > 0 && m <= 180 ? m : null
})
const firstRun = computed(() => route.query.from === 'first')
const quickRun = computed(() => firstRun.value || route.query.from === 'discipline')
const fromWake = computed(() => route.query.from === 'wake' && route.query.test !== '1')

// Параметры запуска — вместе с таймером в сторе: после перезапуска
// приложения таймер открывается с ними же.
const QUERY_KEYS = ['min', 're', 'from', 'app', 'test']
const timerQuery = () =>
  Object.fromEntries(QUERY_KEYS.filter((k) => route.query[k] != null).map((k) => [k, String(route.query[k])]))

const plannedDefault = () => Math.round((overrideMinutes.value ?? habit.value?.duration ?? 5) * 60)

// --- состояние ---
const phase = ref('ready')
const menu = ref(false)
const now = ref(Date.now())
const plannedSec = ref(plannedDefault())
const elapsedBefore = ref(0) // секунды до текущего отрезка
const resultShown = ref(false)
const todayFilled = ref(false)
const dayWasDone = ref(false)
const expiredDay = ref(null)
let sessionId = null
let source = 'home'
let startedAt = 0 // начало текущего отрезка (после старта или паузы)
let firstAt = 0
let overtimeAt = 0
let loop = null
let lastMinute = 0
let overtimeGoalHit = false
let timers = []

// Снимок «до старта» для строки смысла: засчитан ли день, сколько дел.
const snap = ref({ dayDone: false, deeds: 0, habitDoneToday: false })

const focus = computed(() => phase.value !== 'ready')
watch(focus, (v) => (timerFocus.value = v), { immediate: true })

const elapsed = computed(() =>
  phase.value === 'running' ? elapsedBefore.value + (now.value - startedAt) / 1000 : elapsedBefore.value,
)
const remaining = computed(() => Math.max(0, plannedSec.value - elapsed.value))
const overtimeSec = computed(() => (phase.value === 'overtime' ? Math.max(0, (now.value - overtimeAt) / 1000) : 0))

const progress = computed(() => {
  if (phase.value === 'done' || phase.value === 'expired') return 1
  if (phase.value === 'overtime') return Math.min(1, overtimeSec.value / OVERTIME_GOAL_SEC)
  return plannedSec.value ? Math.min(1, elapsed.value / plannedSec.value) : 0
})

// Остаток округляем вверх: «0:00» — только когда время действительно вышло.
const remainingShown = computed(() => Math.max(0, Math.ceil(remaining.value - 0.001)))

const clockText = computed(() =>
  phase.value === 'overtime' ? `+${formatClock(Math.floor(overtimeSec.value))}` : formatClock(remainingShown.value),
)

const challengeInfo = computed(() => {
  const c = habit.value?.challengeId ? challenges.byHabit(habit.value.id) : null
  return c ? { title: c.title, done: c.done_today || 0, total: c.members_count || 0 } : null
})

const meaningText = computed(() => {
  if (phase.value === 'overtime') return t('timer.overtimeHint')
  if (phase.value === 'expired') return t('timer.expiredPast', { habit: habit.value?.name || '' })
  const m = meaningLine({ challenge: challengeInfo.value, ...snap.value, remainingSec: remainingShown.value })
  const params = m.key === 'timer.meaningNth' ? { nth: ordinal(m.params.n, locale.value) } : m.params
  return t(m.key, params)
})

// --- итог ---
const discipline = computed(() => userDiscipline(store))
// Дни до регистрации не показываем — полоса начинается с первого дня.
const stripCells = computed(() => discipline.value.days.filter((c) => c !== 'before_signup'))
const disciplineLabel = computed(() => {
  const d = discipline.value
  if (d.eligible_days < PCT_MIN_DAYS) {
    return t('discipline.short', {
      done: d.done_days,
      total: d.eligible_days,
      word: plural(d.eligible_days, 'discipline.dayWordOf'),
    })
  }
  return t('timer.disciplinePct', { pct: d.pct })
})
const next = computed(() =>
  phase.value === 'done'
    ? nextHabit(store.habits, { today: dayKey(), skipped: store.skippedHabits, currentId: route.params.id })
    : null,
)

// --- жизненный цикл ---
function takeSnapshot() {
  const today = dayKey()
  snap.value = {
    dayDone: userDiscipline(store).done_today,
    deeds: deedsToday(store, today, localDay()),
    habitDoneToday: Boolean(habit.value?.completedDates?.includes(today)),
  }
}

function resetLocal() {
  stopLoop()
  timers.forEach(clearTimeout)
  timers = []
  phase.value = 'ready'
  menu.value = false
  resultShown.value = false
  todayFilled.value = false
  expiredDay.value = null
  sessionId = null
  elapsedBefore.value = 0
  startedAt = 0
  firstAt = 0
  overtimeAt = 0
  overtimeGoalHit = false
  plannedSec.value = plannedDefault()
  now.value = Date.now()
}

function init() {
  resetLocal()
  const saved = store.activeTimer

  // Привычки нет на телефоне (удалена, кэш пуст) — показывать нечего.
  if (!habit.value) {
    if (saved?.habitId === route.params.id) store.activeTimer = null
    router.replace('/')
    return
  }
  takeSnapshot()
  source = timerSource(route.query, habit.value)
  markReengageOpened()

  if (!saved || saved.habitId !== route.params.id) {
    // «Начать» уже нажато на предыдущем экране (первое выполнение, кнопка на
    // главной — ?auto=1) — второй «Старт» не просим.
    if (quickRun.value || route.query.auto === '1') start()
    return
  }
  // Таймер прежнего формата (продление до полной длительности) или слишком
  // старый — не восстанавливаем.
  const began = saved.firstAt || saved.startedAt
  if (saved.extra || !began || Date.now() - began > RESTORE_MAX_MS) {
    store.activeTimer = null
    return
  }

  sessionId = saved.id || null
  source = saved.source || source
  firstAt = began
  plannedSec.value = saved.plannedSec || plannedSec.value
  const restored = isFirstScreen()

  if (saved.phase === 'overtime') {
    overtimeAt = saved.overtimeAt
    elapsedBefore.value = plannedSec.value
    phase.value = 'overtime'
    if ((Date.now() - overtimeAt) / 1000 >= OVERTIME_MAX_SEC) return stopOvertime()
    startLoop()
    device.keepAwake()
    return
  }

  elapsedBefore.value = saved.elapsedBefore || 0
  startedAt = saved.startedAt
  if (!saved.running) {
    phase.value = 'paused'
    if (restored) logEvent('timer_restored', { result: 'continued' })
    return
  }

  const endAt = startedAt + (plannedSec.value - elapsedBefore.value) * 1000
  if (endAt <= Date.now()) {
    const endDay = dayKey(new Date(endAt))
    // Закончился сегодня — засчитываем: уведомление уже сказало «день
    // засчитан». Закончился в прошлый день — спрашиваем.
    if (endDay === dayKey()) {
      phase.value = 'running'
      return finish(restored ? 'expired_auto' : null)
    }
    elapsedBefore.value = plannedSec.value
    expiredDay.value = endDay
    phase.value = 'expired'
    return
  }
  phase.value = 'running'
  lastMinute = Math.floor(elapsed.value / 60)
  startLoop()
  device.keepAwake()
  scheduleTimerEnd(endAt, habit.value.name)
  if (restored) logEvent('timer_restored', { result: 'continued' })
}

onMounted(init)
// «Дальше» открывает другую привычку на том же экране — начинаем заново.
watch(
  () => route.fullPath,
  (to, from) => {
    if (to !== from && route.path.startsWith('/timer/')) init()
  },
)
onUnmounted(() => {
  stopLoop()
  timers.forEach(clearTimeout)
  device.allowSleep()
  timerFocus.value = false
})

function startLoop() {
  stopLoop()
  now.value = Date.now()
  loop = setInterval(onTick, 250)
}
function stopLoop() {
  clearInterval(loop)
  loop = null
}

function onTick() {
  now.value = Date.now()
  if (phase.value === 'running') {
    if (remaining.value <= 0) return finish()
    // Лёгкий отклик каждую минуту — только если человек смотрит на экран.
    const minute = Math.floor(elapsed.value / 60)
    if (minute > lastMinute) {
      lastMinute = minute
      if (!document.hidden) device.tick()
    }
  } else if (phase.value === 'overtime') {
    if (!overtimeGoalHit && overtimeSec.value >= OVERTIME_GOAL_SEC) {
      overtimeGoalHit = true
      if (!document.hidden) device.tick()
    }
    if (overtimeSec.value >= OVERTIME_MAX_SEC) stopOvertime()
  }
}

function persist(extra = {}) {
  store.activeTimer = {
    id: sessionId,
    habitId: route.params.id,
    startedAt,
    elapsedBefore: elapsedBefore.value,
    running: phase.value === 'running' || phase.value === 'overtime',
    firstAt,
    plannedSec: plannedSec.value,
    source,
    query: timerQuery(),
    ...extra,
  }
}

const endAtNow = () => Date.now() + remaining.value * 1000

function start() {
  menu.value = false
  takeSnapshot()
  sessionId = crypto.randomUUID()
  plannedSec.value = plannedDefault()
  startedAt = Date.now()
  now.value = startedAt
  firstAt = startedAt
  elapsedBefore.value = 0
  lastMinute = 0
  phase.value = 'running'
  persist()
  logEvent('timer_started', {
    habit_id: route.params.id,
    planned_sec: plannedSec.value,
    source,
    // Старые поля — их читают отчёты и админка.
    habitId: route.params.id,
    name: habit.value?.name,
  })
  store.saveSession(sessionId, 'insert', {
    habit_id: route.params.id,
    started_at: new Date(startedAt).toISOString(),
    planned_sec: plannedSec.value,
    source,
  })
  startLoop()
  device.keepAwake()
  scheduleTimerEnd(endAtNow(), habit.value?.name)
}

function pause() {
  elapsedBefore.value += (Date.now() - startedAt) / 1000
  phase.value = 'paused'
  stopLoop()
  persist({ running: false })
  cancelTimerEnd()
  device.allowSleep()
}

function resume() {
  startedAt = Date.now()
  now.value = startedAt
  phase.value = 'running'
  persist()
  startLoop()
  device.keepAwake()
  scheduleTimerEnd(endAtNow(), habit.value?.name)
}

// Пришли из пуша-возвращения. Саму отметку об открытии ставит usePush — здесь
// только событие для аналитики.
function markReengageOpened() {
  if (!reengageId.value) return
  logEvent('reengage_opened', { habitId: route.params.id, minutes: overrideMinutes.value })
}

// Время вышло: засчитываем, разгон циферблата, экран итога.
function finish(restoredResult = null) {
  stopLoop()
  cancelTimerEnd()
  device.allowSleep()
  elapsedBefore.value = plannedSec.value
  dayWasDone.value = snap.value.dayDone
  store.activeTimer = null

  const actual = plannedSec.value
  // minutes — сколько отсижено по плану (планка или полная длительность): из
  // них «Итог дня» считает минуты на себя (supabase/day_stats.sql).
  logEvent('timer_completed', {
    habitId: route.params.id,
    name: habit.value?.name,
    minutes: Math.round((actual / 60) * 10) / 10,
    actual_sec: actual,
    overtime_sec: 0,
  })
  if (restoredResult) logEvent('timer_restored', { result: restoredResult })
  // Человек не просто открыл пуш, а досидел таймер — самый ценный сигнал.
  if (reengageId.value) {
    logEvent('reengage_completed', { habitId: route.params.id, minutes: overrideMinutes.value })
  }
  // Таймер запущен с экрана перехвата и досижен: вместо ленты — привычка.
  // Проверочные запуски из настроек (test=1) в статистику не идут.
  if (fromWake.value) {
    logEvent('wake_habit_completed', {
      app: route.query.app || 'unknown',
      habitId: route.params.id,
      minutes: overrideMinutes.value,
    })
  }
  store.saveSession(sessionId, 'update', {
    actual_sec: actual,
    completed: true,
    ended_at: new Date().toISOString(),
  })

  if (!habit.value) {
    router.replace('/')
    return
  }
  // Тот же путь, что у обычного выполнения: серия, чекин челленджа, пуши.
  store.completeHabit(habit.value.id)
  device.success()

  if (firstRun.value) {
    logEvent('onboarding_first_run_completed', {
      habitId: route.params.id,
      seconds: firstAt ? Math.round((Date.now() - firstAt) / 1000) : actual,
    })
    router.replace(`/first-run?habit=${encodeURIComponent(route.params.id)}&done=1`)
    return
  }

  phase.value = 'done'
  // Сначала разгон циферблата, потом итог; сегодняшняя клетка полосы
  // заполняется уже на глазах.
  timers.push(
    setTimeout(() => (resultShown.value = true), 1300),
    setTimeout(() => (todayFilled.value = true), 1900),
  )
}

// Таймер закончился в прошлый день, пока приложение было закрыто.
function confirmExpired() {
  logEvent('timer_restored', { result: 'expired_confirmed' })
  store.activeTimer = null
  if (habit.value) store.completeHabit(habit.value.id, expiredDay.value)
  store.saveSession(sessionId, 'update', {
    actual_sec: plannedSec.value,
    completed: true,
    ended_at: new Date().toISOString(),
  })
  router.replace('/')
}

function declineExpired() {
  logEvent('timer_restored', { result: 'expired_declined' })
  store.activeTimer = null
  store.saveSession(sessionId, 'update', { completed: false, ended_at: new Date().toISOString() })
  if (firstRun.value) logFirstRunAbandoned()
  router.replace('/')
}

// «Ещё 5 минут»: счёт вверх, остановить можно в любой момент.
function startOvertime() {
  overtimeAt = Date.now()
  now.value = overtimeAt
  overtimeGoalHit = false
  resultShown.value = false
  phase.value = 'overtime'
  persist({ phase: 'overtime', overtimeAt, running: true })
  logEvent('timer_overtime_started', { habit_id: route.params.id })
  startLoop()
  device.keepAwake()
}

function stopOvertime() {
  const over = Math.min(OVERTIME_MAX_SEC, Math.round((Date.now() - overtimeAt) / 1000))
  stopLoop()
  device.allowSleep()
  store.activeTimer = null
  // Минуты сверх плана идут в «Итог дня» (extra), а с fromWake — в итоги
  // недели как «дело вместо скролла» (supabase/day_stats.sql, weekly.sql).
  logEvent('timer_extended_completed', {
    habitId: route.params.id,
    minutes: Math.round(((plannedSec.value + over) / 60) * 10) / 10,
    extra: Math.round((over / 60) * 10) / 10,
    overtime_sec: over,
    ...(fromWake.value ? { fromWake: true } : {}),
  })
  store.saveSession(sessionId, 'update', { overtime_sec: over })
  router.replace('/')
}

function goNext() {
  const h = next.value
  if (!h) return goHome()
  logEvent('timer_next_tap', { habit_id: h.id, from_habit_id: route.params.id })
  router.replace({ path: `/timer/${h.id}`, query: { auto: '1' } })
}

function goHome() {
  router.replace('/')
}

// Брошенный таймер: отложен, пропущен или прерван.
function abandon(reason) {
  menu.value = false
  if (phase.value !== 'running' && phase.value !== 'paused') return
  const sec = Math.round(elapsed.value)
  stopLoop()
  cancelTimerEnd()
  device.allowSleep()
  store.activeTimer = null
  logEvent('timer_abandoned', { habitId: route.params.id, name: habit.value?.name, reason, elapsed_sec: sec })
  store.saveSession(sessionId, 'update', { actual_sec: sec, completed: false, ended_at: new Date().toISOString() })
  if (firstRun.value) logFirstRunAbandoned()
}

function postpone() {
  abandon('postpone')
  router.replace('/')
}

// Первое выполнение прервано — без упрёков на главную, где «Начать» уже есть.
function logFirstRunAbandoned() {
  logEvent('onboarding_first_run_skipped', { habitId: route.params.id, reason: 'abandoned' })
}

function back() {
  // После перезапуска приложения истории нет — «Назад» ведёт на главную.
  if (!quickRun.value) return window.history.state?.back ? router.back() : router.replace('/')
  abandon('back')
  router.replace('/')
}

function skip() {
  // В коротком таймере «Пропустить» = прервать: день не помечаем пропущенным,
  // иначе с главной исчезнет кнопка «Начать прямо сейчас».
  if (quickRun.value) {
    abandon('back')
    return router.replace('/')
  }
  abandon('skip')
  store.skipHabitToday(route.params.id)
  router.replace('/')
}
</script>

<style scoped>
.timer-view {
  padding: var(--page-top) 24px calc(env(safe-area-inset-bottom) + 100px);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 24px;
  min-height: 100vh;
  box-sizing: border-box;
}
.timer-view.focus {
  padding-bottom: calc(env(safe-area-inset-bottom) + 32px);
}
.top {
  align-self: stretch;
  display: flex;
  justify-content: space-between;
  align-items: center;
  min-height: 32px;
}
.back-btn {
  background: none;
  border: none;
  font-size: 15px;
  color: var(--accent);
  cursor: pointer;
  padding: 0;
}
.more-btn {
  width: 44px;
  height: 32px;
  border: none;
  border-radius: 16px;
  background: var(--fill);
  color: var(--accent);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}
.menu-layer {
  position: fixed;
  inset: 0;
  z-index: 50;
}
.menu {
  position: absolute;
  top: calc(var(--page-top) + 40px);
  right: 24px;
  min-width: 220px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 14px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.menu button {
  background: none;
  border: none;
  text-align: left;
  padding: 14px 16px;
  font-size: 15px;
  color: var(--accent);
  cursor: pointer;
}
.menu button + button {
  border-top: 1px solid var(--line);
}
.menu .danger {
  color: var(--text-2);
}
.habit-info {
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}
.habit-emoji {
  font-size: 40px;
}
.habit-name {
  font-size: 22px;
  font-weight: 600;
  color: var(--strong);
  margin: 0;
}
.clock {
  display: flex;
  font-size: 56px;
  font-weight: 300;
  letter-spacing: -0.02em;
  color: var(--strong);
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
}
.ch {
  position: relative;
  display: inline-block;
  min-width: 0.6em;
  text-align: center;
  overflow: hidden;
}
.ch.sep {
  min-width: 0.3em;
}
.digit-enter-active,
.digit-leave-active {
  transition:
    transform 0.28s ease,
    opacity 0.28s ease;
}
.digit-leave-active {
  position: absolute;
  inset: 0;
}
.digit-enter-from {
  transform: translateY(40%);
  opacity: 0;
}
.digit-leave-to {
  transform: translateY(-40%);
  opacity: 0;
}
.meaning {
  min-height: 20px;
  font-size: 15px;
  color: var(--text-2);
  margin: 0;
  text-align: center;
}
.actions {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: auto;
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
.main-btn:active,
.outline-btn:active {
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
.outline-btn {
  background: none;
  border: 1px solid var(--line-2);
  border-radius: 16px;
  padding: 16px;
  font-size: 16px;
  color: var(--accent);
  cursor: pointer;
}
.skip-btn,
.link-btn {
  background: none;
  border: none;
  font-size: 14px;
  color: var(--text-3);
  cursor: pointer;
  padding: 8px;
}
.link-btn {
  color: var(--text-2);
  font-size: 15px;
}

/* Итог */
.result {
  flex: 1;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  text-align: center;
}
.result-title {
  font-size: 26px;
  font-weight: 600;
  color: var(--strong);
  margin: 0 0 8px;
}
.strip {
  display: flex;
  gap: 3px;
  width: 100%;
  max-width: 330px;
}
.cell {
  flex: 1;
  height: 22px;
  border-radius: 3px;
  background: var(--track);
}
.cell.done {
  background: var(--text-2);
}
.cell.before_signup {
  background: transparent;
}
/* Сегодняшняя клетка: сначала пустая, потом заполняется на глазах. */
.cell.now {
  background: var(--track);
  box-shadow: inset 0 0 0 1px var(--line-2);
  transition:
    background 0.7s ease,
    box-shadow 0.7s ease;
}
.cell.now.filled {
  background: var(--accent);
  box-shadow: none;
}
.result-sub {
  font-size: 15px;
  color: var(--text-2);
  margin: 0;
}
.result .actions {
  margin-top: 40px;
}

.rise-enter-active {
  transition:
    opacity 0.4s ease,
    transform 0.4s ease;
}
.rise-enter-from {
  opacity: 0;
  transform: translateY(16px);
}
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.15s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .digit-enter-active,
  .digit-leave-active,
  .rise-enter-active {
    transition: none;
  }
}
</style>
