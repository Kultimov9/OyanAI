<template>
  <!-- Главная: одно главное действие, один голос, одна выбранная привычка.
       Состояние главного блока и привычку для кнопки выбирает src/lib/homeState.js. -->
  <div class="home">
    <div class="header-top">
      <p class="greeting">{{ greeting }}</p>
      <button class="profile-chip" @click="router.push('/profile')">
        <span class="nick">{{ displayName }}</span>
        <span class="avatar-wrap">
          <span class="avatar" :class="{ img: store.avatarUrl }">
            <img v-if="store.avatarUrl" :src="store.avatarUrl" alt="" />
            <span v-else>{{ avatarLetter }}</span>
          </span>
          <span v-if="store.pendingCount" class="badge">{{ store.pendingCount }}</span>
        </span>
      </button>
    </div>

    <!-- Главный блок: заголовок по состоянию, под ним текст наставника (или
         статичный), одна заполненная кнопка и чипы остальных дел. -->
    <section class="main" :data-state="main.state">
      <h1 class="title">{{ title }}</h1>
      <Transition name="fade" mode="out-in">
        <p :key="subtitle" class="subtitle">{{ subtitle }}</p>
      </Transition>

      <button v-if="main.state === 'none'" class="primary" @click="router.push('/habits')">
        {{ t('home.btnAddHabit') }}
      </button>
      <button v-else-if="main.habit" class="primary" @click="startPrimary">{{ primaryLabel }}</button>
      <button v-else-if="main.state === 'all_done'" class="text-link" @click="router.push('/week')">
        {{ t('home.seeWeek') }}
      </button>

      <div v-if="main.chips.length" class="chips">
        <button v-for="h in main.chips" :key="h.id" class="chip" @click="startChip(h)">
          {{ h.emoji }} {{ h.name }}
        </button>
      </div>
    </section>

    <DisciplineCard v-if="store.habits.length" compact />

    <section v-if="completedHabits.length > 0" class="completed-section">
      <p class="section-label">{{ t('home.doneToday') }}</p>
      <div class="completed-list">
        <div v-for="habit in completedHabits" :key="habit.id" class="completed-item">
          <span class="check">✓</span>
          <span>{{ habit.emoji }} {{ habit.name }}</span>
          <span class="streak">{{ t('home.streakShort', { n: habit.streak }) }}</span>
        </div>
      </div>
    </section>

    <ChallengeHomeCard />

    <!-- Анти-скролл: баннер висит, пока автоматизация не заработает. Включается
         прямо здесь, в листе снизу, — без перехода в профиль. -->
    <div v-if="showAntiScrollAnnounce" class="announce">
      <div class="announce-body" role="button" tabindex="0" @click="openAntiScroll" @keydown.enter="openAntiScroll">
        <span class="announce-badge">{{ t('home.antiscrollBadge') }}</span>
        <p class="announce-title">{{ t('home.antiscrollTitle') }}</p>
        <p class="announce-text">{{ t('home.antiscrollText') }}</p>
        <span class="announce-cta">{{ t('home.antiscrollCta') }}</span>
      </div>
      <button class="announce-close" :aria-label="t('common.cancel')" @click="dismissAntiScroll">×</button>
    </div>
    <AntiScrollSetup :open="antiScrollSetupOpen" @close="antiScrollSetupOpen = false" @done="antiScrollDone" />

    <button v-if="store.habits.length" class="text-link all-habits" @click="router.push('/habits')">
      {{ t('home.allHabits') }}
    </button>
  </div>
</template>

<script setup>
import { computed, ref, watch, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useHabitsStore } from '../stores/habits'
import { useScreenRefresh } from '../composables/useScreenRefresh'
import { t, plural, locale } from '../i18n'
import { generateGreeting, hasAiConsent, GREETING_VERSION } from '../composables/useAI'
import { logEvent } from '../composables/useAnalytics'
import AntiScrollSetup from '../components/AntiScrollSetup.vue'
import ChallengeHomeCard from '../components/ChallengeHomeCard.vue'
import DisciplineCard from '../components/DisciplineCard.vue'
import { dayKey } from '../lib/discipline'
import { homeState } from '../lib/homeState'
import {
  antiScrollSupported,
  antiScrollConfigured,
  announceSnoozed,
  snoozeAnnounce,
} from '../composables/useAntiScroll'

const router = useRouter()
const store = useHabitsStore()

// Данные могли измениться на другом устройстве — обновляем при каждом входе.
useScreenRefresh(() => store.refresh())

// === Шапка ===
const greeting = computed(() => {
  const h = new Date().getHours()
  if (h < 12) return t('home.greetMorning')
  if (h < 18) return t('home.greetDay')
  return t('home.greetEvening')
})
// Имя = ник или часть email до @; буква для запасного аватара.
const displayName = computed(
  () => store.username || (store.email ? store.email.split('@')[0] : t('home.profileFallback')),
)
const avatarLetter = computed(() => (store.username || store.email || '?').charAt(0).toUpperCase())
const completedHabits = computed(() => store.todayCompleted)

// === Главный блок ===
const main = computed(() =>
  homeState({
    habits: store.habits,
    tasks: store.tasks,
    discipline: store.discipline,
    today: dayKey(),
    skipped: store.skippedHabits,
  }),
)

const title = computed(() => {
  const { state, pendingCount: n } = main.value
  if (state === 'today') {
    return `${t('home.todayLeft', { n, word: plural(n, 'home.caseWord') })} ${t('home.startSmall')}`
  }
  return t(`home.state.${state}.title`)
})

const primaryLabel = computed(() => {
  const { state, habit, minutes } = main.value
  const key = state === 'twice' ? 'home.btnTwice' : state === 'counted' ? 'home.btnNext' : 'home.btnStart'
  return t(key, { habit: habit.name, n: minutes })
})

// Кнопка и чипы сразу запускают таймер (?auto=1). «Не два подряд» — короткий
// таймер на 2 минуты, как в первом выполнении (?from=discipline).
function startPrimary() {
  const { state, habit, minutes } = main.value
  if (!habit) return
  logEvent('home_primary_tap', { state, habit_id: habit.id, minutes })
  router.push(
    state === 'twice' ? `/timer/${habit.id}?min=${minutes}&from=discipline` : `/timer/${habit.id}?auto=1`,
  )
}

function startChip(habit) {
  logEvent('home_chip_tap', { habit_id: habit.id })
  router.push(`/timer/${habit.id}?auto=1`)
}

onMounted(() => logEvent('home_viewed', { state: main.value.state }))

// === Подзаголовок: текст наставника ===
// Кэш на день по ключу «версия промпта | язык | день | состояние»: сменилось
// состояние (например, день засчитан) — текст перегенерируется и не спорит с
// заголовком и кнопкой. Пока текста нет или нет согласия на AI — статичный.
const greetingKey = computed(() => `v${GREETING_VERSION}|${locale.value}|${dayKey()}|${main.value.state}`)
const subtitle = computed(() =>
  store.aiGreetingKey === greetingKey.value && store.aiGreeting
    ? store.aiGreeting
    : t(`home.state.${main.value.state}.sub`),
)

let pendingKey = ''
watch(
  greetingKey,
  (key) => {
    if (store.aiGreetingKey === key || !hasAiConsent()) return
    // Пауза: при входе данные сначала из кэша, потом с сервера, и состояние
    // может смениться за долю секунды — генерируем уже для устоявшегося.
    pendingKey = key
    setTimeout(async () => {
      if (pendingKey !== key || greetingKey.value !== key) return
      try {
        const text = await generateGreeting({ state: main.value.state, title: title.value })
        if (text && greetingKey.value === key) store.setAiGreetingFor(text, key)
      } catch (e) {
        // Нет сети или лимит — остаётся статичный текст, ошибку не показываем.
        console.log('greeting error:', e)
      }
    }, 800)
  },
  { immediate: true },
)

// === Анти-скролл: баннер только на iOS и пока автоматизация ни разу не сработала ===
const showAntiScrollAnnounce = ref(false)
const antiScrollSetupOpen = ref(false)

async function refreshAntiScrollAnnounce() {
  if (!antiScrollSupported() || announceSnoozed()) return
  showAntiScrollAnnounce.value = !(await antiScrollConfigured())
}
useScreenRefresh(refreshAntiScrollAnnounce)

function dismissAntiScroll() {
  snoozeAnnounce()
  showAntiScrollAnnounce.value = false
}

function openAntiScroll() {
  antiScrollSetupOpen.value = true
}

function antiScrollDone() {
  antiScrollSetupOpen.value = false
  showAntiScrollAnnounce.value = false
}
</script>

<style scoped>
/* Между блоками — 24px, внутри блоков — 12px, радиус карточек — 16px. */
.home {
  padding: var(--home-top) 24px 100px;
  display: flex;
  flex-direction: column;
  gap: 24px;
}

/* === Шапка === */
.header-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.greeting {
  font-size: 14px;
  color: var(--text-2);
  margin: 0;
}
.profile-chip {
  display: flex;
  align-items: center;
  gap: 8px;
  background: none;
  border: none;
  cursor: pointer;
  padding: 0;
  max-width: 55%;
}
.profile-chip .nick {
  font-size: 14px;
  color: var(--accent);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.profile-chip .avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--surface-2);
  border: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--accent);
  font-size: 15px;
  font-weight: 600;
  overflow: hidden;
}
.profile-chip .avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
/* Обёртка нужна, чтобы бейдж позиционировался от аватара: у самого аватара
   overflow: hidden, внутри него бейдж обрезался бы по краю круга. */
.avatar-wrap {
  position: relative;
  display: inline-flex;
  flex-shrink: 0;
}
.avatar-wrap .badge {
  position: absolute;
  top: -4px;
  right: -4px;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: #ff4444;
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  /* Обводка цветом фона экрана — иначе точка сливается с краем аватара. */
  border: 2px solid var(--bg);
  box-sizing: content-box;
}

/* === Главный блок === */
.main {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.title {
  font-size: 28px;
  font-weight: 600;
  line-height: 1.25;
  color: var(--strong);
  margin: 0;
  text-wrap: balance;
}
.subtitle {
  font-size: 15px;
  line-height: 1.5;
  color: var(--text-2);
  margin: 0;
}
.primary {
  margin-top: 4px;
  background: var(--accent);
  color: var(--bg);
  border: none;
  border-radius: 16px;
  padding: 17px 18px;
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.primary:active {
  opacity: 0.85;
  transform: scale(0.98);
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.chip {
  background: transparent;
  border: 1px solid var(--line-2);
  color: var(--accent);
  font-size: 13px;
  padding: 7px 12px;
  border-radius: 20px;
  cursor: pointer;
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.chip:active {
  background: var(--surface-2);
}
.text-link {
  align-self: flex-start;
  background: none;
  border: none;
  padding: 4px 0;
  font-size: 15px;
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}
.all-habits {
  align-self: center;
  color: var(--text-2);
}
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

/* === Сделано сегодня === */
.completed-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.section-label {
  font-size: 12px;
  color: var(--text-2);
  margin: 0;
}
.completed-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.completed-item {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 14px;
  color: var(--text-2);
}
.check {
  color: var(--accent);
  font-weight: 600;
}
.streak {
  margin-left: auto;
  font-size: 12px;
  color: var(--accent);
}

/* === Анти-скролл === */
.announce {
  position: relative;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 16px;
}
.announce-body {
  padding: 16px 44px 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  cursor: pointer;
}
.announce-badge {
  align-self: flex-start;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-2);
  border: 1px solid var(--line-2);
  border-radius: 999px;
  padding: 3px 8px;
}
.announce-title {
  margin: 4px 0 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--accent);
}
.announce-text {
  margin: 0;
  font-size: 14px;
  line-height: 1.5;
  color: var(--text-2);
}
/* Контурная: заполненная кнопка на главной одна — главное действие. */
.announce-cta {
  align-self: flex-start;
  margin-top: 8px;
  border: 1px solid var(--line-2);
  color: var(--accent);
  border-radius: 12px;
  padding: 9px 16px;
  font-size: 14px;
  font-weight: 600;
}
.announce-close {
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
