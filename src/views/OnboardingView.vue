<template>
  <!-- Онбординг — фирменный, тёмный при любой теме (см. style.css). -->
  <div class="onboarding" data-theme="dark" :class="step === 2 ? 'light' : 'dark'">
    <!-- Язык можно поменять на любом шаге онбординга. -->
    <LangSwitch class="lang-corner" />
    <div class="slide" v-if="step === 0">
      <div class="icon-wrap">🚀</div>
      <h1 class="title">{{ t('onboarding.title1') }}</h1>
      <p class="desc">
        {{ t('onboarding.desc1') }}
      </p>
      <button class="btn" @click="step++">{{ t('onboarding.next') }}</button>
    </div>

    <div class="slide" v-if="step === 1">
      <div class="icon-wrap">⚡</div>
      <h1 class="title">{{ t('onboarding.title2') }}</h1>
      <p class="desc">
        {{ t('onboarding.desc2') }}
      </p>
      <button class="btn" @click="step++">{{ t('onboarding.next') }}</button>
    </div>

    <div class="slide" v-if="step === 2">
      <div class="slide-header">
        <div class="icon-wrap light-icon">✨</div>
        <h1 class="title light-title">{{ t('onboarding.title3') }}</h1>
        <p class="desc light-desc">{{ t('onboarding.desc3') }}</p>
      </div>
      <div class="habit-grid">
        <button
          v-for="habit in defaultHabits"
          :key="habit.name"
          class="habit-option"
          :class="{ selected: selectedIdx.includes(defaultHabits.indexOf(habit)) }"
          @click="toggleHabit(habit)"
        >
          <span class="habit-emoji">{{ habit.emoji }}</span>
          <span class="habit-name">{{ habit.name }}</span>
          <span class="habit-duration">{{ habit.duration }} {{ t('onboarding.minutes') }}</span>
        </button>
      </div>
      <p v-if="selectedHabits.length === 0" class="hint">{{ t('onboarding.pickAtLeastOne') }}</p>
      <button
        class="btn light-btn"
        :disabled="selectedHabits.length === 0 || busy"
        @click="finish"
      >
        {{ t('onboarding.start') }}
      </button>
      <button class="skip-link" :disabled="busy" @click="skipOnboarding">
        {{ t('onboarding.skip') }}
      </button>
    </div>

    <div class="dots">
      <span
        v-for="i in 3"
        :key="i"
        class="dot"
        :class="{ active: step === i - 1, 'dot-light': step === 2 }"
      />
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { useHabitsStore } from '../stores/habits'
import { logEvent } from '../composables/useAnalytics'
import { requestPushPermission } from '../composables/usePush'
import { t } from '../i18n'
import LangSwitch from '../components/LangSwitch.vue'
import { useChallengesStore } from '../stores/challenges'
import { rememberFirstRunHabit, clearFirstRun, firstRunPath, shortestHabitId, TRY_PATH } from '../lib/firstRun'

const router = useRouter()
const store = useHabitsStore()
const step = ref(0)

// Названия берутся из словаря: они попадают в базу как имена привычек, поэтому
// человек, начавший на казахском, должен получить казахские названия.
const PRESET_META = [
  { emoji: '🏃', duration: 5 },
  { emoji: '💧', duration: 1 },
  { emoji: '📝', duration: 3 },
  { emoji: '🧘', duration: 5 },
  { emoji: '📚', duration: 10 },
  { emoji: '💪', duration: 7 },
  { emoji: '🚶', duration: 15 },
  { emoji: '😴', duration: 1 },
]

const defaultHabits = computed(() =>
  PRESET_META.map((h, i) => ({ ...h, name: t('onboarding.presets')[i] })),
)

// Выбор храним по индексу, а не по объекту: при смене языка defaultHabits
// пересоздаётся, и сравнение по ссылке перестало бы находить выбранное.
const selectedIdx = ref([])
const selectedHabits = computed(() => selectedIdx.value.map((i) => defaultHabits.value[i]))

function toggleHabit(habit) {
  const i = defaultHabits.value.indexOf(habit)
  const pos = selectedIdx.value.indexOf(i)
  if (pos === -1) selectedIdx.value.push(i)
  else selectedIdx.value.splice(pos, 1)
}

// Пока идёт сохранение, повторные нажатия игнорируются: иначе каждое нажатие
// создаёт полный набор привычек заново.
const busy = ref(false)

async function finish() {
  if (busy.value) return
  busy.value = true
  try {
    const created = []
    for (const h of selectedHabits.value) {
      created.push({ id: await store.addHabit(h.name, h.emoji, h.duration), duration: h.duration })
    }
    // Сделать сразу предложим самую короткую — первый раз должен быть лёгким.
    rememberFirstRunHabit(shortestHabitId(created))
    logEvent('onboarding_completed', { count: selectedHabits.value.length })
    await store.setOnboarded()
    afterOnboarding()
    // Момент для системного диалога: привычки уже созданы, ценность напоминаний
    // понятна. iOS показывает его один раз за установку. Не ждём ответа: если
    // промис плагина не вернётся, человек не должен застрять на этом экране.
    requestPushPermission('onboarding')
  } finally {
    busy.value = false
  }
}

// Пришёл по приглашению — сразу превью челленджа (тот же механизм, что после
// входа); метка onboarding=1 доводит оттуда до первого выполнения. Иначе —
// «Сделай первый раз» со своей привычкой, а без привычек — «Попробуй прямо
// сейчас» (официальный челлендж или разминка). Код челленджа — ссылкой там же.
function afterOnboarding() {
  const invite = useChallengesStore().pendingPath()
  if (invite) return router.replace(`${invite}&onboarding=1`)
  router.replace(firstRunPath('', TRY_PATH))
}

// Пропустить онбординг: без создания привычек, сразу на главную.
async function skipOnboarding() {
  if (busy.value) return
  busy.value = true
  try {
    logEvent('onboarding_skipped', { count: selectedHabits.value.length })
    clearFirstRun()
    await store.setOnboarded()
    afterOnboarding()
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.onboarding {
  position: relative;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  transition: background 0.4s ease;
}

.onboarding.dark {
  background: linear-gradient(160deg, var(--bg) 0%, var(--surface-2) 50%, var(--line-2) 100%);
}

.onboarding.light {
  background: var(--bg);
}

.lang-corner {
  position: absolute;
  top: calc(var(--safe-top) + 6px);
  right: 16px;
  z-index: 5;
}

.slide {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 60px 28px 20px;
  text-align: center;
  gap: 16px;
}

.icon-wrap {
  font-size: 90px;
  line-height: 1;
  filter: drop-shadow(0 8px 24px rgba(0, 0, 0, 0.2));
  animation: float 3s ease-in-out infinite;
}

@keyframes float {
  0%,
  100% {
    transform: translateY(0px);
  }
  50% {
    transform: translateY(-10px);
  }
}

.title {
  font-size: 32px;
  font-weight: 700;
  color: var(--strong);
  margin: 0;
  line-height: 1.2;
}

.desc {
  font-size: 17px;
  color: rgba(255, 255, 255, 0.7);
  line-height: 1.6;
  margin: 0;
  max-width: 300px;
}

.btn {
  width: 100%;
  background: rgba(255, 255, 255, 0.15);
  backdrop-filter: blur(10px);
  color: var(--strong);
  border: 1px solid rgba(255, 255, 255, 0.3);
  border-radius: 18px;
  padding: 18px;
  font-size: 17px;
  font-weight: 600;
  cursor: pointer;
  margin-top: 12px;
  transition: all 0.2s;
}

.btn:active {
  transform: scale(0.97);
  background: rgba(255, 255, 255, 0.25);
}

.slide-header {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding-top: 60px;
  padding-bottom: 8px;
}

.light-icon {
  filter: none;
  animation: none;
}

.light-title {
  color: var(--strong) !important;
  font-size: 28px;
}

.light-desc {
  color: var(--text-2) !important;
  font-size: 15px;
}

.habit-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
  width: 100%;
  padding: 0 24px;
}

.habit-option {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  background: var(--surface-2);
  border: 2px solid transparent;
  border-radius: 16px;
  padding: 14px 10px;
  cursor: pointer;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
  transition: all 0.2s;
}

.habit-option.selected {
  border-color: var(--accent);
  background: var(--line-2);
}

.habit-option:active {
  transform: scale(0.97);
}
.habit-emoji {
  font-size: 28px;
}
.habit-name {
  font-size: 13px;
  font-weight: 500;
  color: var(--strong);
}
.habit-duration {
  font-size: 11px;
  color: var(--text-2);
}

.hint {
  font-size: 13px;
  color: var(--text-2);
  margin: 0;
  padding: 0 24px;
}

.light-btn {
  background: var(--accent) !important;
  border: none !important;
  color: var(--bg) !important;
  margin: 0 24px;
  width: calc(100% - 48px);
}

.light-btn:disabled {
  background: var(--line-2) !important;
  cursor: default;
}

.skip-link {
  background: none;
  border: none;
  color: var(--text-3);
  font-size: 14px;
  cursor: pointer;
  padding: 12px;
  margin-top: 4px;
}

.dots {
  display: flex;
  justify-content: center;
  gap: 8px;
  padding: 16px 0 48px;
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.3);
  transition: all 0.3s;
}

.dot.active {
  background: var(--strong);
  width: 24px;
  border-radius: 4px;
}
.dot.dot-light {
  background: var(--line-2);
}
.dot.dot-light.active {
  background: var(--accent);
}
</style>
