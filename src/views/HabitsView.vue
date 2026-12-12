<template>
  <div class="habits-view">
    <div class="page-header">
      <h1 class="title">{{ t('habits.title') }}</h1>
    </div>
    <div class="content">
      <div class="tabs">
        <button
          class="tab"
          :class="{ active: activeTab === 'habits' }"
          @click="activeTab = 'habits'"
        >
          {{ t('habits.tabHabits') }}
        </button>
        <button
          class="tab"
          :class="{ active: activeTab === 'challenges' }"
          @click="activeTab = 'challenges'"
        >
          {{ t('challenge.tab') }}
        </button>
        <button
          class="tab"
          :class="{ active: activeTab === 'progress' }"
          @click="activeTab = 'progress'"
        >
          {{ t('habits.tabProgress') }}
        </button>
      </div>

      <ChallengesTab v-if="activeTab === 'challenges'" />

      <template v-if="activeTab === 'habits'">
        <PairHabits />

        <!-- Один раз: у привычек, созданных до появления отметки, стоит «где
             угодно» — просим отметить те, что делаются только дома. -->
        <div v-if="showContextHint" class="context-hint">
          <House :size="18" class="hint-icon" />
          <div class="hint-body">
            <p class="hint-title">{{ t('habits.contextHintTitle') }}</p>
            <p class="hint-text">{{ t('habits.contextHintText') }}</p>
          </div>
          <button class="hint-close" :aria-label="t('habits.gotIt')" @click="showContextHint = false">
            <X :size="16" />
          </button>
        </div>

        <div class="section">
          <p class="section-label">{{ t('habits.todayLeft') }}</p>
          <div class="habit-list">
            <div
              v-for="habit in pendingHabits"
              :key="habit.id"
              class="habit-card"
              @click="router.push(`/timer/${habit.id}`)"
            >
              <span class="emoji">{{ habit.emoji }}</span>
              <div class="info">
                <p class="name">
                  {{ habit.name }}
                  <span v-if="habit.challengeId" class="ch-badge">🏆 {{ t('challenge.badge') }}</span>
                </p>
                <p class="duration">
                  {{ habit.duration }} {{ t('habits.minutes')
                  }}<template v-if="contextSupported && habit.context === 'home'">
                    · {{ t('habits.whereHome').toLowerCase() }}</template
                  >
                </p>
              </div>
              <button
                v-if="contextSupported"
                class="vis-btn ctx-btn"
                :class="{ on: habit.context === 'home' }"
                :title="habit.context === 'home' ? t('habits.whereHome') : t('habits.whereAnywhere')"
                :aria-label="t('habits.whereLabel')"
                :aria-pressed="habit.context === 'home'"
                @click.stop="toggleContext(habit)"
              >
                <House :size="16" />
              </button>
              <button
                class="vis-btn"
                :class="{ on: habit.isPublic }"
                :title="habit.isPublic ? t('habits.visiblePublic') : t('habits.visiblePrivate')"
                @click.stop="toggleVisibility(habit)"
              >
                <Eye v-if="habit.isPublic" :size="16" />
                <Lock v-else :size="16" />
              </button>
              <button class="delete-btn" @click.stop="confirmDelete(habit)">
                <Trash2 :size="16" />
              </button>
            </div>
          </div>
        </div>

        <div v-if="completedHabits.length > 0" class="section">
          <p class="section-label">{{ t('habits.doneToday') }}</p>
          <div class="habit-list">
            <div v-for="habit in completedHabits" :key="habit.id" class="habit-card done">
              <span class="emoji">{{ habit.emoji }}</span>
              <div class="info">
                <p class="name">
                  {{ habit.name }}
                  <span v-if="habit.challengeId" class="ch-badge">🏆 {{ t('challenge.badge') }}</span>
                </p>
                <p class="streak">{{ t('habits.streakDays', { n: habit.streak }) }}</p>
              </div>
              <button
                v-if="contextSupported"
                class="vis-btn ctx-btn"
                :class="{ on: habit.context === 'home' }"
                :title="habit.context === 'home' ? t('habits.whereHome') : t('habits.whereAnywhere')"
                :aria-label="t('habits.whereLabel')"
                :aria-pressed="habit.context === 'home'"
                @click.stop="toggleContext(habit)"
              >
                <House :size="16" />
              </button>
              <button
                class="vis-btn"
                :class="{ on: habit.isPublic }"
                :title="habit.isPublic ? t('habits.visiblePublic') : t('habits.visiblePrivate')"
                @click.stop="toggleVisibility(habit)"
              >
                <Eye v-if="habit.isPublic" :size="16" />
                <Lock v-else :size="16" />
              </button>
              <button class="delete-btn" @click.stop="confirmDelete(habit)">
                <Trash2 :size="16" />
              </button>
            </div>
          </div>
        </div>

        <div class="section">
          <p class="section-label">{{ t('habits.addHabit') }}</p>
          <div class="add-form">
            <div class="form-row">
              <button
                type="button"
                class="emoji-btn"
                :class="{ open: showEmojiPicker }"
                @click="showEmojiPicker = !showEmojiPicker"
              >
                {{ newEmoji }}
              </button>
              <input v-model="newName" class="name-input" :placeholder="t('habits.namePlaceholder')" />
            </div>
            <div v-if="showEmojiPicker" class="emoji-picker">
              <button
                v-for="e in EMOJIS"
                :key="e"
                type="button"
                class="emoji-option"
                :class="{ sel: e === newEmoji }"
                @click="pickEmoji(e)"
              >
                {{ e }}
              </button>
            </div>
            <div class="form-row">
              <label class="duration-label">{{ t('habits.minutesLabel', { n: newDuration }) }}</label>
              <input v-model="newDuration" type="range" min="1" max="60" class="slider" />
            </div>
            <!-- Где привычку можно выполнить: анти-скролл предлагает только
                 «где угодно». У парных привычек этой отметки нет. -->
            <div v-if="contextSupported && !pairMode" class="where-row">
              <span class="pair-toggle-label">{{ t('habits.whereLabel') }}</span>
              <div class="where-seg">
                <button
                  class="seg-btn"
                  :class="{ on: newContext === 'anywhere' }"
                  @click="newContext = 'anywhere'"
                >
                  {{ t('habits.whereAnywhere') }}
                </button>
                <button
                  class="seg-btn"
                  :class="{ on: newContext === 'home' }"
                  @click="newContext = 'home'"
                >
                  {{ t('habits.whereHome') }}
                </button>
              </div>
            </div>

            <div class="pair-toggle-row" @click="newIsPublic = !newIsPublic">
              <span class="pair-toggle-label">{{ t('habits.visiblePublic') }}</span>
              <span class="pair-toggle" :class="{ on: newIsPublic }"><span class="knob" /></span>
            </div>

            <div class="pair-toggle-row" @click="pairMode = !pairMode">
              <span class="pair-toggle-label">{{ t('habits.pairHabit') }}</span>
              <span class="pair-toggle" :class="{ on: pairMode }"><span class="knob" /></span>
            </div>

            <template v-if="pairMode">
              <!-- Из друзей / По коду -->
              <div class="pair-source">
                <button
                  class="src-btn"
                  :class="{ on: pairSource === 'friends' }"
                  @click="pairSource = 'friends'"
                >
                  {{ t('habits.fromFriends') }}
                </button>
                <button
                  class="src-btn"
                  :class="{ on: pairSource === 'code' }"
                  @click="pairSource = 'code'"
                >
                  {{ t('habits.byCode') }}
                </button>
              </div>

              <!-- Выбор друга -->
              <div v-if="pairSource === 'friends'">
                <div v-if="friends.friends.length" class="friend-chips">
                  <button
                    v-for="f in friends.friends"
                    :key="f.other_id"
                    class="friend-chip"
                    :class="{ sel: selectedFriendId === f.other_id }"
                    @click="selectedFriendId = f.other_id"
                  >
                    <span class="fc-av">{{ (f.username || '?').charAt(0).toUpperCase() }}</span>
                    <span class="fc-name">{{ f.username || t('habits.friend') }}</span>
                  </button>
                </div>
                <p v-else class="friend-empty">
                  {{ t('habits.noFriends') }}
                  <span class="friend-link" @click="router.push('/friends')">{{ t('habits.findFriends') }}</span>
                </p>
              </div>
            </template>

            <button class="add-btn" @click="addHabit">
              {{ pairBtnLabel }}
            </button>
            <p v-if="pairSent" class="pair-sent">{{ t('habits.inviteSent') }}</p>
          </div>
        </div>

        <div class="section">
          <p class="section-label">{{ t('habits.notifications') }}</p>
          <div class="notif-card">
            <div class="notif-row">
              <span class="notif-label">{{ t('habits.morningReminder') }}</span>
              <select
                class="time-select"
                :value="store.notifications.morningHour"
                @change="updateNotif('morningHour', $event.target.value)"
              >
                <option v-for="h in hours" :key="h" :value="h">{{ h }}:00</option>
              </select>
            </div>
            <div class="notif-row">
              <span class="notif-label">{{ t('habits.eveningReminder') }}</span>
              <select
                class="time-select"
                :value="store.notifications.eveningHour"
                @change="updateNotif('eveningHour', $event.target.value)"
              >
                <option v-for="h in hours" :key="h" :value="h">{{ h }}:00</option>
              </select>
            </div>
          </div>
        </div>
      </template>

      <template v-if="activeTab === 'progress'">
        <!-- Главная метрика — дисциплина за 30 дней; серии и счётчики ниже. -->
        <DisciplineCard large class="discipline-progress" />
        <div class="section">
          <p class="section-label">{{ t('progress.heatmapLabel') }}</p>
          <HeatMap no-label />
        </div>
        <div class="stats-grid">
          <div class="stat-card">
            <p class="stat-num">{{ totalCompleted }}</p>
            <p class="stat-label">{{ t('progress.totalDone') }}</p>
          </div>
          <div class="stat-card">
            <p class="stat-num">{{ bestStreak }}</p>
            <p class="stat-label">{{ t('progress.bestStreak') }}</p>
          </div>
          <div class="stat-card">
            <p class="stat-num">{{ activeDays }}</p>
            <p class="stat-label">{{ t('progress.activeDays') }}</p>
          </div>
          <div class="stat-card">
            <p class="stat-num">{{ store.habits.length }}</p>
            <p class="stat-label">{{ t('progress.habitsCount') }}</p>
          </div>
        </div>

        <div class="section">
          <p class="section-label">{{ t('habits.chart14') }}</p>
          <ProgressChart />
        </div>

        <div class="section">
          <p class="section-label">{{ t('progress.last7') }}</p>
          <div class="bar-chart">
            <div v-for="day in last7Days" :key="day.date" class="bar-col">
              <div class="bar-wrap">
                <div
                  class="bar"
                  :style="{ height: barHeight(day.count) }"
                  :class="{ active: day.count > 0 }"
                />
              </div>
              <span class="bar-label">{{ day.label }}</span>
            </div>
          </div>
        </div>

        <div class="section">
          <p class="section-label">{{ t('progress.byHabit') }}</p>
          <div class="habit-stats">
            <div v-for="habit in habitStats" :key="habit.id" class="habit-stat-card">
              <div class="habit-stat-top">
                <span class="habit-emoji">{{ habit.emoji }}</span>
                <span class="habit-name-stat">{{ habit.name }}</span>
                <span class="habit-streak-stat">🔥 {{ habit.streak }}</span>
              </div>
              <div class="progress-bar-wrap">
                <div
                  class="progress-bar"
                  :style="{ width: habitProgress(habit.completedDates.length) }"
                />
              </div>
              <p class="habit-count">{{ habit.completedDates.length }} {{ t('progress.daysDone') }}</p>
            </div>
          </div>
        </div>
      </template>

      <div v-if="habitToDelete" class="modal-overlay" @click="habitToDelete = null">
        <div class="modal" @click.stop>
          <!-- Привычка челленджа: удалить её — значит выйти из челленджа (а
               создателю — удалить челлендж у всех). -->
          <template v-if="habitToDelete.challengeId">
            <p class="modal-title">{{ t('challenge.deleteHabitTitle') }}</p>
            <p class="modal-desc">{{ deleteChallengeText }}</p>
          </template>
          <template v-else>
            <p class="modal-title">{{ t('habits.deleteTitle') }}</p>
            <p class="modal-desc">{{ t('habits.deleteDesc', { name: habitToDelete.name }) }}</p>
          </template>
          <div class="modal-actions">
            <button class="modal-cancel" @click="habitToDelete = null">{{ t('common.cancel') }}</button>
            <button class="modal-confirm" :disabled="deleting" @click="deleteHabit">
              {{ habitToDelete.challengeId ? t('challenge.deleteHabitConfirm') : t('common.delete') }}
            </button>
          </div>
        </div>
      </div>

      <!-- Пояснение при первом открытии привычки друзьям -->
      <div v-if="showVisibilityHint" class="modal-overlay" @click="showVisibilityHint = false">
        <div class="modal" @click.stop>
          <p class="modal-title">{{ t('habits.visibilityHintTitle') }}</p>
          <p class="modal-desc">
            {{ t('habits.visibilityHintDesc') }}
          </p>
          <div class="modal-actions">
            <button class="modal-confirm alt" @click="showVisibilityHint = false">{{ t('habits.gotIt') }}</button>
          </div>
        </div>
      </div>

      <!-- Модалка приглашения после создания парной привычки -->
      <div v-if="inviteCode" class="modal-overlay" @click="closeInvite">
        <div class="modal" @click.stop>
          <p class="modal-title">{{ t('habits.pairCreated') }}</p>
          <p class="modal-desc">
            {{ t('habits.pairCreatedDesc') }}
          </p>
          <div class="invite-link">{{ inviteLinkText }}</div>
          <div class="modal-actions">
            <button class="modal-cancel" @click="copyCode">{{ t('habits.copyCode') }}</button>
            <button class="modal-confirm alt" @click="doShare">{{ t('habits.share') }}</button>
          </div>
          <p v-if="copied" class="copied-hint">{{ t('habits.copied') }}</p>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useHabitsStore } from '../stores/habits'
import { useChallengesStore } from '../stores/challenges'
import { usePairsStore } from '../stores/pairs'
import { useFriendsStore } from '../stores/friends'
import { setupNotifications } from '../composables/useNotifications'
import DisciplineCard from '../components/DisciplineCard.vue'
import { shareInvite, copyText, inviteLink } from '../composables/share'
import { pendingPairFriend } from '../composables/uiState'
import { t } from '../i18n'
import { useScreenRefresh } from '../composables/useScreenRefresh'
import { antiScrollSupported } from '../composables/useAntiScroll'
import { Trash2, Eye, Lock, House, X } from 'lucide-vue-next'
import ProgressChart from '../components/ProgressChart.vue'
import HeatMap from '../components/HeatMap.vue'
import PairHabits from '../components/PairHabits.vue'
import ChallengesTab from '../components/ChallengesTab.vue'

const router = useRouter()
const store = useHabitsStore()
const pairsStore = usePairsStore()
const friends = useFriendsStore()
const route = useRoute()
const challenges = useChallengesStore()
// ?tab=challenges — сюда возвращают после выхода из челленджа.
const activeTab = ref(['challenges', 'progress'].includes(route.query.tab) ? route.query.tab : 'habits')

// Парная привычка
const pairMode = ref(false)
const pairSource = ref('friends') // 'friends' | 'code'
const selectedFriendId = ref(null)
const pairSent = ref(false)
const inviteCode = ref('')
const copied = ref(false)
const inviteLinkText = computed(() => (inviteCode.value ? inviteLink(inviteCode.value) : ''))

const pairBtnLabel = computed(() => {
  if (!pairMode.value) return t('habits.add')
  return pairSource.value === 'code' ? t('habits.createByCode') : t('habits.inviteFriend')
})

// Обновление при каждом входе на экран, а не только при первом монтировании.
useScreenRefresh(() => {
  store.refresh()
  pairsStore.fetchPairs()
  friends.fetchFriends()
  challenges.fetchMine()
})

// Подхват друга, выбранного на экране «Друзья» («Создать общую привычку»).
onMounted(() => {
  if (pendingPairFriend.value) {
    pairMode.value = true
    pairSource.value = 'friends'
    selectedFriendId.value = pendingPairFriend.value.id
    activeTab.value = 'habits'
    pendingPairFriend.value = null
  }
})

function closeInvite() {
  inviteCode.value = ''
  copied.value = false
}
async function copyCode() {
  copied.value = (await copyText(inviteCode.value)) === true
}
function doShare() {
  shareInvite(inviteCode.value)
}

const pendingHabits = computed(() => store.todayPending)
const completedHabits = computed(() => store.todayCompleted)

// Видимость для друзей. По умолчанию выключено — приватность не должна
// включаться сама.
const VIS_HINT_KEY = 'oyan-visibility-hint'
const newIsPublic = ref(false)
const showVisibilityHint = ref(false)

async function toggleVisibility(habit) {
  const next = !habit.isPublic
  // Пояснение показываем один раз и только при открытии, не при скрытии.
  if (next) {
    try {
      if (!localStorage.getItem(VIS_HINT_KEY)) {
        showVisibilityHint.value = true
        localStorage.setItem(VIS_HINT_KEY, '1')
      }
    } catch {
      // приватный режим — просто не запомним, что подсказку уже показывали
    }
  }
  await store.setHabitVisibility(habit.id, next)
}

// Где привычку можно выполнить. Отметка нужна только анти-скроллу, а он есть
// лишь на iOS — на остальных платформах её не показываем.
const CONTEXT_HINT_KEY = 'oyan-context-hint'
const contextSupported = antiScrollSupported()
const newContext = ref('anywhere')
const showContextHint = ref(false)

onMounted(() => {
  if (!contextSupported || !store.habits.length) return
  try {
    if (!localStorage.getItem(CONTEXT_HINT_KEY)) {
      showContextHint.value = true
      localStorage.setItem(CONTEXT_HINT_KEY, '1')
    }
  } catch {
    // приватный режим — подсказку не показываем, чтобы не всплывала каждый раз
  }
})

function toggleContext(habit) {
  store.setHabitContext(habit.id, habit.context === 'home' ? 'anywhere' : 'home')
}

const newEmoji = ref('⭐')
const newName = ref('')
const newDuration = ref(5)
const habitToDelete = ref(null)
const showEmojiPicker = ref(false)

// Набор эмодзи для привычек (спорт, здоровье, учёба, быт и т.п.)
const EMOJIS = [
  '⭐', '💪', '🏃', '🧘', '🚶', '🏋️', '🚴', '⚽',
  '📚', '✍️', '🧠', '🎯', '💻', '🎨', '🎸', '🎧',
  '💧', '🥗', '🍎', '☕', '💊', '😴', '🦷', '🚭',
  '🌅', '🌙', '🧹', '💰', '📵', '🙏', '🔥', '❤️',
]

function pickEmoji(e) {
  newEmoji.value = e
  showEmojiPicker.value = false
}

async function addHabit() {
  const name = newName.value.trim()
  if (!name) return
  pairSent.value = false

  if (pairMode.value && pairSource.value === 'friends') {
    // Приглашение конкретного друга (карточка-инвайт появится у него).
    if (!selectedFriendId.value) return
    const code = await pairsStore.createPair(
      name,
      newEmoji.value,
      Number(newDuration.value),
      selectedFriendId.value,
    )
    if (code) pairSent.value = true
  } else if (pairMode.value) {
    // По коду: создаём пару и показываем модалку с приглашением.
    const code = await pairsStore.createPair(name, newEmoji.value, Number(newDuration.value))
    if (code) inviteCode.value = code
  } else {
    store.addHabit(
      name,
      newEmoji.value,
      Number(newDuration.value),
      newIsPublic.value,
      newContext.value,
    )
  }

  newName.value = ''
  newEmoji.value = '⭐'
  newDuration.value = 5
  newContext.value = 'anywhere'
  showEmojiPicker.value = false
  pairMode.value = false
  newIsPublic.value = false
  selectedFriendId.value = null
}

function confirmDelete(habit) {
  habitToDelete.value = habit
}

const deleting = ref(false)
const deleteChallengeText = computed(() => {
  const c = challenges.byHabit(habitToDelete.value?.id)
  const title = c?.title || habitToDelete.value?.name
  return c?.role === 'owner'
    ? t('challenge.deleteHabitOwnerDesc', { title })
    : t('challenge.deleteHabitDesc', { title })
})

async function deleteHabit() {
  const habit = habitToDelete.value
  if (habit.challengeId) {
    // Сначала выйти из челленджа (создатель — удалить его), потом удалить
    // уже отвязанную привычку.
    deleting.value = true
    const c = challenges.byHabit(habit.id)
    const res = c?.role === 'owner' ? await challenges.remove(habit.challengeId) : await challenges.leave(habit.challengeId)
    deleting.value = false
    if (!res.ok) return
  }
  store.removeHabit(habit.id)
  habitToDelete.value = null
}

const hours = Array.from({ length: 24 }, (_, i) => i)
function updateNotif(type, value) {
  store.setNotificationTime(type, Number(value))
  setupNotifications()
}

// прогресс
const totalCompleted = computed(() =>
  store.habits.reduce((sum, h) => sum + h.completedDates.length, 0),
)
const bestStreak = computed(() => Math.max(0, ...store.habits.map((h) => h.streak)))
const activeDays = computed(() => new Set(store.habits.flatMap((h) => h.completedDates)).size)

const last7Days = computed(() => {
  const labels = t('progress.weekdays')
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date()
    d.setDate(d.getDate() - (6 - i))
    const dateStr = d.toISOString().split('T')[0]
    return {
      date: dateStr,
      count: store.habits.filter((h) => h.completedDates.includes(dateStr)).length,
      label: labels[d.getDay()],
    }
  })
})

const maxCount = computed(() => Math.max(1, ...last7Days.value.map((d) => d.count)))
function barHeight(count) {
  if (count === 0) return '4px'
  return `${Math.round((count / maxCount.value) * 100)}%`
}

const habitStats = computed(() =>
  [...store.habits].sort((a, b) => b.completedDates.length - a.completedDates.length),
)
const maxCompleted = computed(() =>
  Math.max(1, ...store.habits.map((h) => h.completedDates.length)),
)
function habitProgress(count) {
  return `${Math.round((count / maxCompleted.value) * 100)}%`
}
</script>

<style scoped>
.habits-view {
  padding: 0 0 100px;
  /* display: flex;
  flex-direction: column;
  gap: 20px; */
}
.title {
  font-size: 28px;
  font-weight: 600;
  color: var(--strong);
  margin: 0;
}
.tabs {
  display: flex;
  background: var(--line-2);
  border-radius: 12px;
  padding: 4px;
  gap: 4px;
}
.tab {
  flex: 1;
  padding: 10px;
  border: none;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  background: transparent;
  color: var(--text-2);
  transition: all 0.2s;
}
.tab.active {
  background: var(--surface-2);
  color: var(--accent);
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
.habit-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.habit-card {
  display: flex;
  align-items: center;
  gap: 14px;
  background: var(--surface-2);
  border-radius: 16px;
  padding: 14px 16px;
  border: 1px solid var(--line-2);
  cursor: pointer;
}
.habit-card:active {
  transform: scale(0.98);
}
.habit-card.done {
  opacity: 0.5;
  cursor: default;
}
.emoji {
  font-size: 28px;
}
.info {
  flex: 1;
}
.name {
  font-size: 15px;
  font-weight: 500;
  color: var(--strong);
  margin: 0;
}
/* Привычка группового челленджа. */
.ch-badge {
  display: inline-block;
  margin-left: 6px;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--line-2);
  color: var(--text-2);
  font-size: 11px;
  font-weight: 600;
  vertical-align: 2px;
}
.duration,
.streak {
  font-size: 12px;
  color: var(--text-2);
  margin: 2px 0 0;
}
.streak {
  color: var(--accent);
}
.delete-btn {
  background: none;
  border: none;
  color: var(--text-3);
  cursor: pointer;
  padding: 4px;
  display: flex;
  align-items: center;
}
.delete-btn:active {
  color: var(--text-2);
}
/* Переключатель видимости: тихий, не спорит за внимание с самой привычкой.
   Открытая привычка подсвечивается, закрытая остаётся приглушённой. */
.vis-btn {
  background: none;
  border: none;
  color: var(--text-3);
  cursor: pointer;
  padding: 4px;
  display: flex;
  align-items: center;
}
.vis-btn.on {
  color: var(--text-2);
}
.ctx-btn.on {
  color: var(--accent);
}
.context-hint {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  background: var(--surface-2);
  border: 1px solid var(--line-2);
  border-radius: 16px;
  padding: 14px 14px 14px 16px;
}
.hint-icon {
  color: var(--accent);
  flex-shrink: 0;
  margin-top: 2px;
}
.hint-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.hint-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--strong);
  line-height: 1.35;
}
.hint-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--text-2);
}
.hint-close {
  background: none;
  border: none;
  color: var(--text-3);
  padding: 4px;
  cursor: pointer;
  display: flex;
  flex-shrink: 0;
}
.where-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.where-seg {
  display: flex;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 3px;
  gap: 3px;
}
.seg-btn {
  background: none;
  border: none;
  border-radius: 9px;
  padding: 7px 12px;
  font-size: 13px;
  color: var(--text-2);
  white-space: nowrap;
  cursor: pointer;
  transition:
    background 0.15s,
    color 0.15s;
}
.seg-btn.on {
  background: var(--accent);
  color: var(--bg);
  font-weight: 600;
}
.add-form {
  background: var(--surface-2);
  border-radius: 16px;
  padding: 16px;
  border: 1px solid var(--line-2);
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.form-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.emoji-btn {
  width: 48px;
  height: 44px;
  font-size: 24px;
  line-height: 1;
  text-align: center;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  padding: 0;
  outline: none;
  background: var(--surface-2);
  color: var(--strong);
  cursor: pointer;
  flex-shrink: 0;
}
.emoji-btn.open {
  border-color: var(--accent);
}
.emoji-picker {
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  gap: 4px;
  background: var(--surface-2);
  border: 1px solid var(--line-2);
  border-radius: 12px;
  padding: 8px;
}
.emoji-option {
  aspect-ratio: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 22px;
  background: transparent;
  border: none;
  border-radius: 8px;
  cursor: pointer;
  padding: 0;
}
.emoji-option:active {
  transform: scale(0.9);
}
.emoji-option.sel {
  background: var(--line-2);
}
.name-input {
  flex: 1;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  padding: 10px 12px;
  font-size: 15px;
  outline: none;
  background: var(--surface-2);
  color: var(--strong);
}
.name-input::placeholder {
  color: var(--text-3);
}
.duration-label {
  font-size: 13px;
  color: var(--text-2);
  min-width: 70px;
}
.slider {
  flex: 1;
  accent-color: var(--accent);
}
.add-btn {
  background: var(--accent);
  color: var(--bg);
  border: none;
  border-radius: 12px;
  padding: 14px;
  font-size: 15px;
  font-weight: 500;
  cursor: pointer;
}
.pair-toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  cursor: pointer;
  padding: 2px 0;
}
.pair-toggle-label {
  font-size: 14px;
  color: var(--text-2);
}
.pair-toggle {
  width: 44px;
  height: 26px;
  border-radius: 999px;
  background: var(--line-2);
  border: 1px solid var(--line);
  position: relative;
  transition: background 0.2s;
  flex-shrink: 0;
}
.pair-toggle .knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--text-2);
  transition: transform 0.2s, background 0.2s;
}
.pair-toggle.on {
  background: var(--accent);
}
.pair-toggle.on .knob {
  transform: translateX(18px);
  background: var(--bg);
}
.pair-source {
  display: flex;
  gap: 8px;
  margin-top: 4px;
}
.src-btn {
  flex: 1;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 10px 0;
  font-size: 14px;
  color: var(--text-2);
  cursor: pointer;
  transition: background 0.15s, color 0.15s, border-color 0.15s;
}
.src-btn.on {
  background: var(--accent);
  color: var(--bg);
  border-color: var(--accent);
  font-weight: 600;
}
.friend-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}
.friend-chip {
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 6px 12px 6px 6px;
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
}
.friend-chip.sel {
  border-color: var(--accent);
  background: var(--line);
}
.fc-av {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--line-2);
  color: var(--accent);
  font-size: 12px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.fc-name {
  font-size: 14px;
  color: var(--accent);
}
.friend-empty {
  font-size: 13px;
  color: var(--text-3);
  margin: 8px 0 0;
}
.friend-link {
  color: var(--accent);
  cursor: pointer;
  text-decoration: underline;
}
.pair-sent {
  font-size: 13px;
  color: var(--ok);
  margin: 8px 0 0;
  text-align: center;
}
.notif-card {
  background: var(--surface-2);
  border-radius: 16px;
  padding: 16px;
  border: 1px solid var(--line-2);
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.notif-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.notif-label {
  font-size: 14px;
  color: var(--strong);
}
.time-select {
  border: 1px solid var(--line-2);
  border-radius: 10px;
  padding: 8px 12px;
  font-size: 14px;
  color: var(--accent);
  outline: none;
  background: var(--surface-2);
}
.stats-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}
.stat-card {
  background: var(--surface-2);
  border-radius: 16px;
  padding: 16px;
  border: 1px solid var(--line-2);
  text-align: center;
}
.stat-num {
  font-size: 32px;
  font-weight: 600;
  color: var(--accent);
  margin: 0;
}
.stat-label {
  font-size: 12px;
  color: var(--text-2);
  margin: 4px 0 0;
}
.bar-chart {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  background: var(--surface-2);
  border-radius: 16px;
  padding: 16px;
  border: 1px solid var(--line-2);
  height: 140px;
}
.bar-col {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  height: 100%;
}
.bar-wrap {
  flex: 1;
  width: 100%;
  display: flex;
  align-items: flex-end;
}
.bar {
  width: 100%;
  background: var(--line-2);
  border-radius: 6px;
  min-height: 4px;
}
.bar.active {
  background: var(--accent);
}
.bar-label {
  font-size: 11px;
  color: var(--text-2);
}
.habit-stats {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.habit-stat-card {
  background: var(--surface-2);
  border-radius: 16px;
  padding: 14px 16px;
  border: 1px solid var(--line-2);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.habit-stat-top {
  display: flex;
  align-items: center;
  gap: 10px;
}
.habit-emoji {
  font-size: 22px;
}
.habit-name-stat {
  flex: 1;
  font-size: 14px;
  font-weight: 500;
  color: var(--strong);
}
.habit-streak-stat {
  font-size: 13px;
  color: var(--accent);
}
.progress-bar-wrap {
  width: 100%;
  height: 6px;
  background: var(--line-2);
  border-radius: 10px;
  overflow: hidden;
}
.progress-bar {
  height: 100%;
  background: var(--accent);
  border-radius: 10px;
  min-width: 4px;
}
.habit-count {
  font-size: 11px;
  color: var(--text-2);
  margin: 0;
}
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.4);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
  padding: 24px;
}
.modal {
  background: var(--surface-2);
  border-radius: 20px;
  padding: 24px;
  width: 100%;
  max-width: 320px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.modal-title {
  font-size: 17px;
  font-weight: 600;
  color: var(--strong);
  margin: 0;
}
.modal-desc {
  font-size: 14px;
  color: var(--text-2);
  margin: 0;
}
.modal-actions {
  display: flex;
  gap: 10px;
  margin-top: 4px;
}
.modal-cancel {
  flex: 1;
  background: var(--fill);
  border: none;
  border-radius: 12px;
  padding: 14px;
  font-size: 15px;
  color: var(--text-2);
  cursor: pointer;
}
.modal-confirm {
  flex: 1;
  background: var(--text-2);
  border: none;
  border-radius: 12px;
  padding: 14px;
  font-size: 15px;
  color: var(--bg);
  font-weight: 500;
  cursor: pointer;
}
.modal-confirm.alt {
  background: var(--accent);
}
.invite-link {
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 12px;
  font-size: 13px;
  color: var(--accent);
  word-break: break-all;
  text-align: center;
  margin: 4px 0 14px;
}
.copied-hint {
  text-align: center;
  color: var(--ok);
  font-size: 12px;
  margin: 10px 0 0;
}
.page-header {
  position: sticky;
  top: 0;
  background: var(--bg);
  padding: var(--safe-top) 24px 12px;
  z-index: 10;
}
.content {
  padding: 0 24px 100px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}
</style>
