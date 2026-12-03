<template>
  <div class="challenge-view" v-on="ptr.handlers">
    <div class="page-header">
      <button class="back-btn" @click="goBack">{{ t('common.back') }}</button>
      <span />
      <button v-if="c" class="menu-btn" :aria-label="t('moderation.actions')" @click="menuOpen = true">
        <MoreHorizontal :size="22" />
      </button>
    </div>
    <!-- Pull-to-refresh: снятая кем-то отметка приходит только перечитыванием. -->
    <div class="ptr" :style="{ height: `${ptr.refreshing.value ? 44 : ptr.pull.value}px` }">
      <RefreshCw
        :size="20"
        class="ptr-icon"
        :class="{ spin: ptr.refreshing.value }"
        :style="{ transform: `rotate(${ptr.pull.value * 4}deg)`, opacity: ptr.refreshing.value ? 1 : ptr.pull.value / 56 }"
      />
    </div>

    <p v-if="error" class="error">{{ errorText(error, store.limits) }}</p>

    <div v-else-if="c" class="content">
      <div class="hero">
        <span class="hero-emoji">{{ c.emoji }}</span>
        <h1 class="hero-title">{{ c.title }}</h1>
        <p class="hero-sub">{{ statusText(c) }}</p>
      </div>

      <!-- Мой прогресс и главная кнопка: сделать сегодняшнее прямо отсюда. -->
      <section v-if="c.is_member" class="card">
        <p class="label">{{ t('challenge.myProgress') }}</p>
        <div class="progress-row">
          <p class="big">{{ t('challenge.daysDone', { done: c.my_days, total: c.days }) }}</p>
          <p v-if="c.my_streak > 1" class="muted">🔥 {{ t('challenge.streak', { n: c.my_streak }) }}</p>
        </div>
        <div class="bar"><i :style="{ width: pct(c.my_days, c.days) }" /></div>
        <button v-if="canDoNow" class="primary" @click="doNow">
          {{ t('challenge.doNow') }} · {{ c.duration_min }} {{ t('habits.minutes') }}
        </button>
        <p v-else-if="c.my_checked_today" class="done-me">{{ t('challenge.doneMe') }}</p>
      </section>

      <section class="card">
        <div class="progress-row">
          <p class="big">{{ doneText(c) }}</p>
        </div>
        <div class="bar group"><i :style="{ width: pct(c.done_today, c.members_count) }" /></div>
      </section>

      <p v-if="c.is_official" class="note">{{ t('challenge.officialNote') }}</p>

      <section v-else class="members">
        <div class="members-head">
          <p class="section-label">{{ t('challenge.members') }} · {{ c.members_count }}</p>
          <button v-if="removeMode" class="link-btn" @click="removeMode = false">
            {{ t('challenge.removeDone') }}
          </button>
        </div>
        <div class="member-list">
          <div v-for="m in c.members" :key="m.user_id" class="member">
            <span class="ava" :class="{ img: m.avatar_url }">
              <img v-if="m.avatar_url" :src="m.avatar_url" alt="" />
              <template v-else>{{ initial(m) }}</template>
              <i v-if="m.checked_today" class="ava-check">✓</i>
            </span>
            <div class="m-info">
              <p class="m-name">
                {{ m.username || t('moderation.noNick') }}
                <span v-if="m.user_id === myId" class="m-you">· {{ t('challenge.you') }}</span>
              </p>
              <p class="m-days">{{ m.days_done }}/{{ c.days }}<template v-if="m.streak > 1"> · 🔥 {{ m.streak }}</template></p>
            </div>
            <template v-if="m.user_id !== myId">
              <button v-if="removeMode" class="danger-btn" @click="ask('remove', m)">
                {{ t('challenge.remove') }}
              </button>
              <template v-else>
                <button
                  v-if="canNudge(m)"
                  class="nudge-btn"
                  :disabled="nudged.has(m.user_id)"
                  @click="nudge(m)"
                >
                  {{ nudged.has(m.user_id) ? t('challenge.nudged') : t('challenge.nudge') }}
                </button>
                <UserActions :user-id="m.user_id" :username="m.username" @blocked="load" />
              </template>
            </template>
          </div>
        </div>
      </section>
    </div>

    <!-- Меню «⋯» -->
    <div v-if="menuOpen" class="overlay" @click="menuOpen = false">
      <div class="sheet" @click.stop>
        <button class="sheet-item" @click="invite">{{ t('challenge.invite') }}</button>
        <button v-if="c.my_role === 'member'" class="sheet-item" @click="ask('leave')">
          {{ t('challenge.leave') }}
        </button>
        <button v-if="c.my_role !== 'owner' && c.creator_id" class="sheet-item" @click="ask('report')">
          {{ t('challenge.reportChallenge') }}
        </button>
        <template v-if="c.my_role === 'owner'">
          <button v-if="!c.is_official && c.members.length > 1" class="sheet-item" @click="startRemove">
            {{ t('challenge.removeMember') }}
          </button>
          <button class="sheet-item danger" @click="ask('delete')">{{ t('challenge.deleteChallenge') }}</button>
        </template>
        <button class="sheet-item quiet" @click="menuOpen = false">{{ t('common.cancel') }}</button>
      </div>
    </div>

    <!-- Подтверждения -->
    <div v-if="confirm" class="overlay center" @click="confirm = null">
      <div class="modal" @click.stop>
        <p class="modal-title">{{ confirmText.title }}</p>
        <p class="modal-desc">{{ confirmText.desc }}</p>
        <p v-if="confirmError" class="modal-error">{{ errorText(confirmError, store.limits) }}</p>
        <div class="modal-actions">
          <button class="modal-cancel" :disabled="busy" @click="confirm = null">{{ t('common.cancel') }}</button>
          <button class="modal-confirm" :disabled="busy" @click="runConfirm">{{ confirmText.action }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { MoreHorizontal, RefreshCw } from 'lucide-vue-next'
import { App as CapApp } from '@capacitor/app'
import UserActions from '../components/UserActions.vue'
import { useChallengesStore } from '../stores/challenges'
import { useHabitsStore } from '../stores/habits'
import { useScreenRefresh } from '../composables/useScreenRefresh'
import { usePullToRefresh } from '../composables/usePullToRefresh'
import { statusPill } from '../composables/uiState'
import { statusText, doneText, isStarted, shareChallenge, errorText } from '../composables/challengeText'
import { t } from '../i18n'

const route = useRoute()
const router = useRouter()
const store = useChallengesStore()
const habits = useHabitsStore()

const id = computed(() => String(route.params.id))
const c = ref(null)
const error = ref('')
const menuOpen = ref(false)
const removeMode = ref(false)
const nudged = ref(new Set())
const confirm = ref(null) // { kind: 'leave' | 'delete' | 'remove' | 'report', member? }
const confirmError = ref('')
const busy = ref(false)

const myId = computed(() => habits.userId)

async function load() {
  const res = await store.get(id.value)
  if (!res.ok) {
    error.value = res.error
    return
  }
  error.value = ''
  c.value = res.challenge
}

// Отметки других приходят пачкой — перечитываем не чаще раза в секунду.
let reloadTimer = 0
function reloadSoon() {
  clearTimeout(reloadTimer)
  reloadTimer = setTimeout(load, 1000)
}

// Realtime присылает только новые отметки: снятую (DELETE) он не отдаёт с
// фильтром по челленджу. Поэтому данные перечитываем сами — при входе на
// экран, при возврате в приложение и по pull-to-refresh.
const ptr = usePullToRefresh(load)

function onVisible() {
  if (document.visibilityState === 'visible') reloadSoon()
}
let appStateSub = null

onMounted(async () => {
  store.subscribe(id.value, reloadSoon)
  store.fetchLimits()
  document.addEventListener('visibilitychange', onVisible)
  // В приложении visibilitychange срабатывает не всегда — слушаем и Capacitor.
  // Оба события при возврате схлопываются в один запрос через reloadSoon.
  appStateSub = await CapApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive) reloadSoon()
  }).catch(() => null)
})
onUnmounted(() => {
  clearTimeout(reloadTimer)
  store.unsubscribe(id.value)
  document.removeEventListener('visibilitychange', onVisible)
  appStateSub?.remove()
})
// Вход на экран (в том числе возврат с таймера).
useScreenRefresh(load)

function goBack() {
  if (window.history.state?.back) router.back()
  else router.replace('/habits?tab=challenges')
}

const pct = (a, b) => `${b ? Math.min(100, Math.round((a / b) * 100)) : 0}%`
const initial = (m) => (m.username || '?').charAt(0).toUpperCase()

const canDoNow = computed(
  () => c.value?.is_member && c.value.habit_id && !c.value.my_checked_today && isStarted(c.value),
)

function doNow() {
  router.push(`/timer/${c.value.habit_id}`)
}

const canNudge = (m) => !m.checked_today && isStarted(c.value)

async function nudge(m) {
  const res = await store.nudge(c.value.id, m.user_id)
  if (res.ok || res.error === 'challenge.errors.already_nudged') {
    nudged.value = new Set([...nudged.value, m.user_id])
  }
  if (!res.ok) statusPill.value = { text: errorText(res.error, store.limits), tone: 'bad' }
}

async function invite() {
  menuOpen.value = false
  const res = await shareChallenge(c.value)
  if (res === 'copied') statusPill.value = { text: t('habits.copied'), tone: 'good' }
}

function startRemove() {
  menuOpen.value = false
  removeMode.value = true
}

function ask(kind, member = null) {
  menuOpen.value = false
  confirmError.value = ''
  confirm.value = { kind, member }
}

const confirmText = computed(() => {
  const k = confirm.value?.kind
  const nick = confirm.value?.member?.username || t('moderation.noNick')
  if (k === 'leave')
    return {
      title: t('challenge.leaveTitle'),
      desc: t('challenge.leaveDesc', { habit: c.value.habit_name }),
      action: t('challenge.leave'),
    }
  if (k === 'delete')
    return { title: t('challenge.deleteTitle'), desc: t('challenge.deleteDesc'), action: t('common.delete') }
  if (k === 'remove')
    return { title: t('challenge.removeTitle', { nick }), desc: t('challenge.removeDesc'), action: t('challenge.remove') }
  return { title: t('challenge.reportTitle'), desc: t('challenge.reportDesc'), action: t('moderation.send') }
})

async function runConfirm() {
  const { kind, member } = confirm.value
  busy.value = true
  let res
  if (kind === 'leave') res = await store.leave(c.value.id)
  else if (kind === 'delete') res = await store.remove(c.value.id)
  else if (kind === 'remove') res = await store.removeMember(c.value.id, member.user_id)
  else res = await store.report(c.value)
  busy.value = false
  if (!res.ok) {
    confirmError.value = res.error
    return
  }
  confirm.value = null
  if (kind === 'leave' || kind === 'delete') {
    router.replace('/habits?tab=challenges')
  } else if (kind === 'remove') {
    await load()
  } else {
    statusPill.value = { text: t('challenge.reported'), tone: 'good' }
  }
}
</script>

<style scoped>
.challenge-view {
  min-height: 100vh;
  background: var(--bg);
}
.ptr {
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  transition: height 0.2s;
}
.ptr-icon {
  color: var(--text-2);
}
.ptr-icon.spin {
  animation: ptr-spin 0.8s linear infinite;
}
@keyframes ptr-spin {
  to {
    transform: rotate(360deg);
  }
}
.page-header {
  position: sticky;
  top: 0;
  z-index: 10;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  padding: var(--safe-top) 20px 8px 24px;
  background: var(--bg);
}
.back-btn {
  justify-self: start;
  background: none;
  border: none;
  padding: 0;
  font-size: 15px;
  color: var(--accent);
  cursor: pointer;
}
.menu-btn {
  justify-self: end;
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 50%;
  background: none;
  color: var(--accent);
  cursor: pointer;
}
.error {
  padding: 40px 24px;
  text-align: center;
  color: var(--text-2);
  font-size: 15px;
}
.content {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 4px 24px calc(env(safe-area-inset-bottom) + 40px);
}
.hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 4px 0 8px;
  text-align: center;
}
.hero-emoji {
  font-size: 52px;
  line-height: 1;
}
.hero-title {
  font-size: 24px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--strong);
}
.hero-sub {
  font-size: 14px;
  color: var(--text-2);
}
.card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  border-radius: 16px;
  border: 1px solid var(--line);
  background: var(--surface);
}
.label,
.section-label {
  font-size: 13px;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--text-2);
}
.progress-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.big {
  font-size: 17px;
  font-weight: 600;
  color: var(--strong);
}
.muted {
  font-size: 13px;
  color: var(--text-2);
}
.bar {
  height: 6px;
  border-radius: 6px;
  background: var(--line-2);
  overflow: hidden;
}
.bar i {
  display: block;
  height: 100%;
  border-radius: 6px;
  background: var(--accent);
  transition: width 0.4s ease;
}
.bar.group i {
  background: linear-gradient(90deg, #7c5cff, #ce5cff);
}
.primary {
  margin-top: 4px;
  padding: 14px;
  border: none;
  border-radius: 14px;
  background: var(--accent);
  color: var(--bg);
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
}
.done-me {
  font-size: 15px;
  color: var(--ok);
}
.note {
  padding: 0 4px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--text-3);
}
.members-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 6px 0 10px;
}
.link-btn {
  border: none;
  background: none;
  padding: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--accent);
  cursor: pointer;
}
.member-list {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 16px;
  border: 1px solid var(--line);
  background: var(--surface);
}
.member {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 10px 12px 14px;
}
.member + .member {
  border-top: 1px solid var(--line);
}
.ava {
  position: relative;
  flex: none;
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--line-2);
  color: var(--accent);
  font-size: 16px;
  font-weight: 600;
}
.ava img {
  width: 100%;
  height: 100%;
  border-radius: 50%;
  object-fit: cover;
}
.ava-check {
  position: absolute;
  right: -3px;
  bottom: -3px;
  width: 18px;
  height: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  border: 2px solid var(--surface);
  background: var(--ok);
  color: #ffffff;
  font-size: 10px;
  font-style: normal;
  font-weight: 700;
}
.m-info {
  flex: 1;
  min-width: 0;
}
.m-name {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 15px;
  color: var(--strong);
}
.m-you {
  color: var(--text-3);
}
.m-days {
  margin-top: 2px;
  font-size: 13px;
  color: var(--text-2);
}
.nudge-btn,
.danger-btn {
  flex: none;
  padding: 7px 12px;
  border-radius: 999px;
  border: 1px solid var(--line-2);
  background: var(--fill);
  color: var(--accent);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.nudge-btn:disabled {
  opacity: 0.6;
}
.danger-btn {
  color: #ef4444;
}

.overlay {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.6);
}
.overlay.center {
  align-items: center;
  padding: 24px;
}
.sheet {
  width: 100%;
  max-width: 430px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 16px 16px max(28px, env(safe-area-inset-bottom));
  border-radius: 24px 24px 0 0;
  background: var(--surface);
}
.sheet-item {
  padding: 15px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--surface-2);
  color: var(--accent);
  font-size: 16px;
  text-align: center;
  cursor: pointer;
}
.sheet-item.danger {
  color: #ef4444;
}
.sheet-item.quiet {
  border: none;
  background: none;
  color: var(--text-2);
}
.modal {
  width: 100%;
  max-width: 360px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 22px;
  border-radius: 20px;
  border: 1px solid var(--line);
  background: var(--surface);
}
.modal-title {
  font-size: 18px;
  font-weight: 600;
  color: var(--strong);
}
.modal-desc {
  font-size: 14px;
  line-height: 1.5;
  color: var(--text-2);
}
.modal-error {
  font-size: 13px;
  color: #ef4444;
}
.modal-actions {
  display: flex;
  gap: 10px;
  margin-top: 6px;
}
.modal-cancel,
.modal-confirm {
  flex: 1;
  padding: 13px;
  border-radius: 12px;
  font-size: 15px;
  cursor: pointer;
}
.modal-cancel {
  border: 1px solid var(--line-2);
  background: none;
  color: var(--text-2);
}
.modal-confirm {
  border: none;
  background: #ef4444;
  color: #ffffff;
  font-weight: 600;
}
</style>
