<template>
  <!-- Главная: шапка → коуч → главное действие → прогресс (дисциплина и победы
       над лентой одной карточкой) → «Сегодня» → челлендж → «Следующий шаг».
       Пустые блоки не показываются. Заполненная кнопка одна — в главном блоке. -->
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

    <!-- Коуч: текст от AI (с согласием) или фраза из данных на устройстве. Без кнопок. -->
    <div class="coach">
      <div class="coach-head">
        <img :src="logoUrl" class="coach-eye" alt="" />
        <span class="coach-brand">OYAN</span>
      </div>
      <Transition name="fade" mode="out-in">
        <p :key="coachText" class="coach-text">{{ coachText }}</p>
      </Transition>
    </div>

    <!-- Главный блок: заголовок по состоянию и одна заполненная кнопка. -->
    <section class="main" :data-state="main.state">
      <h1 class="title">{{ title }}</h1>
      <button v-if="main.state === 'none'" class="primary" @click="router.push('/habits')">
        {{ t('home.btnAddHabit') }}
      </button>
      <button v-else-if="main.habit" class="primary" @click="startPrimary">{{ primaryLabel }}</button>
      <button v-else-if="main.state === 'all_done'" class="text-link" @click="router.push('/week')">
        {{ t('home.seeWeek') }}
      </button>
    </section>

    <HomeProgressCard :wins="wins" />

    <!-- Привычка из кнопки в списке не повторяется. -->
    <HomeTodayList :ranked="main.ranked" :exclude-id="main.habit?.id" />

    <!-- Дальше. -->
    <ChallengeHomeCard />
    <NextStepCard v-if="nextKind" :kind="nextKind" @hide="hideStep" />
  </div>
</template>

<script setup>
import { computed, ref, watch, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useHabitsStore } from '../stores/habits'
import { useChallengesStore } from '../stores/challenges'
import { useScreenRefresh } from '../composables/useScreenRefresh'
import { t, plural, locale } from '../i18n'
import { generateGreeting, hasAiConsent, GREETING_VERSION } from '../composables/useAI'
import { logEvent } from '../composables/useAnalytics'
import { homeFeed, refreshHomeFeed } from '../composables/useHomeFeed'
import { antiScrollSupported, antiScrollConfigured } from '../composables/useAntiScroll'
import logoUrl from '@/assets/logo-wordmark.png'
import ChallengeHomeCard from '../components/ChallengeHomeCard.vue'
import HomeTodayList from '../components/HomeTodayList.vue'
import HomeProgressCard from '../components/HomeProgressCard.vue'
import NextStepCard from '../components/NextStepCard.vue'
import { dayKey } from '../lib/discipline'
import { challengeDay } from '../lib/challenges'
import { homeState } from '../lib/homeState'
import { winsCard, nextStep, hideUntil, dailyIndex, coachTemplate } from '../lib/homeFeed'

const router = useRouter()
const store = useHabitsStore()
const challenges = useChallengesStore()

// Час по времени телефона — для «Следующего шага» и приветствия в шапке.
const hour = ref(new Date().getHours())
// Данные дополнения (победы над лентой, история челленджей) загружены или
// загрузка не удалась — до этого «Следующий шаг» не показываем, чтобы карточка
// не сменилась у человека на глазах.
const feedReady = ref(homeFeed.loaded)
// Автоматизация перехвата хоть раз срабатывала (iOS, «Команды»).
const intentRan = ref(false)

// Данные могли измениться на другом устройстве — обновляем при каждом входе.
useScreenRefresh(async () => {
  hour.value = new Date().getHours()
  store.refresh()
  if (antiScrollSupported()) antiScrollConfigured().then((v) => (intentRan.value = v))
  await refreshHomeFeed()
  feedReady.value = true
})

// === Шапка ===
const greeting = computed(() => {
  if (hour.value < 12) return t('home.greetMorning')
  if (hour.value < 18) return t('home.greetDay')
  return t('home.greetEvening')
})
// Имя = ник или часть email до @; буква для запасного аватара.
const displayName = computed(
  () => store.username || (store.email ? store.email.split('@')[0] : t('home.profileFallback')),
)
const avatarLetter = computed(() => (store.username || store.email || '?').charAt(0).toUpperCase())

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

// Кнопка сразу запускает таймер (?auto=1). «Не два подряд» — короткий таймер
// на 2 минуты, как в первом выполнении (?from=discipline).
function startPrimary() {
  const { state, habit, minutes } = main.value
  if (!habit) return
  logEvent('home_primary_tap', { state, habit_id: habit.id, minutes })
  router.push(
    state === 'twice' ? `/timer/${habit.id}?min=${minutes}&from=discipline` : `/timer/${habit.id}?auto=1`,
  )
}

onMounted(() => logEvent('home_viewed', { state: main.value.state }))

// === Прогресс ===
const wakeConfigured = computed(() => homeFeed.wins.shownRecently || intentRan.value)
const wins = computed(() => winsCard({ wins: homeFeed.wins, configured: wakeConfigured.value }))

// === «Следующий шаг» ===
const HIDE_KEY = 'oyan-next-step-hidden'
function readHidden() {
  try {
    return JSON.parse(localStorage.getItem(HIDE_KEY) || '{}') || {}
  } catch {
    return {}
  }
}
const hidden = ref(readHidden())

function hideStep(kind) {
  hidden.value = { ...hidden.value, [kind]: hideUntil(kind) }
  try {
    localStorage.setItem(HIDE_KEY, JSON.stringify(hidden.value))
  } catch {
    // без localStorage скроется до перезапуска
  }
}

// Рефлексия хранится по дню UTC — как на экране рефлексии.
const reflectedToday = computed(() => {
  const today = new Date().toISOString().split('T')[0]
  return store.reflections.some((r) => r.date === today)
})

const nextKind = computed(() => {
  if (!feedReady.value || !store.habits.length) return null
  return nextStep({
    hour: hour.value,
    reflectedToday: reflectedToday.value,
    antiScrollSupported: antiScrollSupported(),
    antiScrollConfigured: wakeConfigured.value,
    inChallenge: challenges.mine.length > 0,
    everJoined: homeFeed.everJoined || store.habits.some((h) => h.challengeId),
    goals: store.goals.length,
    hidden: hidden.value,
    now: Date.now(),
  })
})

// === Коуч ===
// Без согласия на AI — фраза из данных на устройстве (в Anthropic ничего не
// уходит): победы вчера, идущий челлендж, серия, процент за месяц; ничего не
// подошло — фраза дня по кругу. С согласием — текст от AI с кэшем по ключу
// «версия промпта | язык | день | состояние»: сменилось состояние (например,
// день засчитан) — текст перегенерируется и не спорит с заголовком. Пока
// текста нет — та же фраза из данных.
const activeChallenge = computed(() => {
  for (const c of challenges.mine) {
    const s = challengeDay(c.start_date, c.days)
    if (s.state === 'active') {
      return { title: c.title, day: s.day, days: c.days, done: c.done_today || 0, members: c.members_count || 0 }
    }
  }
  return null
})
const coachLine = computed(() => {
  const found = coachTemplate({
    state: main.value.state,
    wins: wakeConfigured.value ? homeFeed.wins : null,
    challenge: activeChallenge.value,
    discipline: store.discipline,
  })
  if (found) {
    const { key, params } = found
    const words = {
      wins: () => ({ word: plural(params.n, 'home.timesWord') }),
      streak: () => ({ word: plural(params.k, 'home.dayWord') }),
    }
    return t(`home.coach.${key}`, { ...params, ...(words[key]?.() || {}) })
  }
  // Фраза дня не повторяет заголовок («Начни с малого.» уже крупно ниже).
  const all = t('home.coachLines')
  if (!Array.isArray(all)) return ''
  const sentences = title.value.split(/(?<=[.!?])\s+/).filter(Boolean)
  const lines = all.filter((l) => !sentences.some((x) => l.includes(x)))
  const pool = lines.length ? lines : all
  return pool[dailyIndex(pool.length)]
})
const greetingKey = computed(() => `v${GREETING_VERSION}|${locale.value}|${dayKey()}|${main.value.state}`)
const coachText = computed(() =>
  hasAiConsent() && store.aiGreetingKey === greetingKey.value && store.aiGreeting ? store.aiGreeting : coachLine.value,
)

let pendingKey = ''
watch(
  [greetingKey, feedReady],
  ([key, ready]) => {
    if (!ready || store.aiGreetingKey === key || !hasAiConsent()) return
    // Пауза: при входе данные сначала из кэша, потом с сервера, и состояние
    // может смениться за долю секунды — генерируем уже для устоявшегося.
    pendingKey = key
    setTimeout(async () => {
      if (pendingKey !== key || greetingKey.value !== key) return
      try {
        const text = await generateGreeting({
          state: main.value.state,
          title: title.value,
          wins: wakeConfigured.value ? homeFeed.wins : null,
        })
        if (text && greetingKey.value === key) store.setAiGreetingFor(text, key)
      } catch (e) {
        // Нет сети или лимит — остаётся фраза дня, ошибку не показываем.
        console.log('greeting error:', e)
      }
    }, 800)
  },
  { immediate: true },
)
</script>

<style scoped>
/* Между блоками — 24px, внутри блоков — 12px, радиус карточек — 16px.
   Ровно одна заполненная кнопка — в главном блоке. */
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
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

/* === Коуч === */
.coach {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 16px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.coach-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.coach-eye {
  width: 26px;
  height: auto;
}
.coach-brand {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.18em;
  color: var(--text-2);
}
.coach-text {
  font-size: 15px;
  line-height: 1.55;
  color: var(--text-mild);
  margin: 0;
}
</style>

