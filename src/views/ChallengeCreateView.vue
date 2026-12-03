<template>
  <div class="create-view">
    <div class="page-header">
      <button class="back-btn" @click="goBack">{{ t('common.back') }}</button>
      <h1 class="title">{{ t('challenge.newTitle') }}</h1>
      <span />
    </div>

    <div class="content">
      <!-- Шаблоны: создать челлендж в одно нажатие. -->
      <p class="label">{{ t('challenge.templatesLabel') }}</p>
      <div class="templates">
        <button
          v-for="tpl in TEMPLATES"
          :key="tpl.id"
          class="tpl"
          :class="{ on: template === tpl.id }"
          @click="pick(tpl)"
        >
          <span class="tpl-emoji">{{ tpl.emoji }}</span>
          <span class="tpl-title">{{ t(`challenge.templates.${tpl.id}.title`) }}</span>
          <span class="tpl-days">{{ tpl.days }} {{ plural(tpl.days, 'challenge.dayWord') }}</span>
        </button>
        <button class="tpl" :class="{ on: template === 'custom' }" @click="pickCustom">
          <span class="tpl-emoji">✏️</span>
          <span class="tpl-title">{{ t('challenge.custom') }}</span>
        </button>
      </div>

      <label class="field">
        <span class="label">{{ t('challenge.titleLabel') }}</span>
        <input v-model="title" class="input" maxlength="40" :placeholder="t('challenge.titlePlaceholder')" />
      </label>

      <label class="field">
        <span class="label">{{ t('challenge.habitLabel') }}</span>
        <div class="habit-row">
          <button class="emoji-btn" type="button" @click="showEmoji = !showEmoji">{{ emoji }}</button>
          <input v-model="habitName" class="input" maxlength="40" :placeholder="t('challenge.habitPlaceholder')" />
        </div>
      </label>
      <div v-if="showEmoji" class="emojis">
        <button v-for="e in EMOJIS" :key="e" class="emoji-opt" :class="{ on: emoji === e }" @click="chooseEmoji(e)">
          {{ e }}
        </button>
      </div>

      <div class="field">
        <span class="label">{{ t('challenge.minutesLabel', { n: minutes }) }}</span>
        <input v-model.number="minutes" class="slider" type="range" min="1" max="60" />
      </div>

      <div class="field">
        <span class="label">{{ t('challenge.daysLabel') }}</span>
        <div class="seg">
          <button v-for="d in CHALLENGE_DAYS" :key="d" class="seg-btn" :class="{ on: days === d }" @click="days = d">
            {{ d }}
          </button>
        </div>
      </div>

      <div class="field">
        <span class="label">{{ t('challenge.startLabel') }}</span>
        <div class="seg wrap">
          <button
            v-for="o in starts"
            :key="o.id"
            class="seg-btn"
            :class="{ on: start === o.id }"
            @click="start = o.id"
          >
            {{ t(`challenge.start.${o.id}`) }}
          </button>
        </div>
      </div>

      <p v-if="error" class="error">{{ errorText(error, store.limits) }}</p>

      <button class="primary" :disabled="!valid || busy" @click="create">
        {{ busy ? t('challenge.creating') : t('challenge.createBtn') }}
      </button>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useChallengesStore } from '../stores/challenges'
import { shareChallenge, errorText } from '../composables/challengeText'
import { TEMPLATES, EMOJIS, CHALLENGE_DAYS, startOptions } from '../lib/challenges'
import { t, plural } from '../i18n'

const router = useRouter()
const store = useChallengesStore()

const template = ref('read')
const title = ref('')
const habitName = ref('')
const emoji = ref('📚')
const minutes = ref(10)
const days = ref(30)
const start = ref('today')
const showEmoji = ref(false)
const busy = ref(false)
const error = ref('')

const starts = startOptions()

function pick(tpl) {
  template.value = tpl.id
  title.value = t(`challenge.templates.${tpl.id}.title`)
  habitName.value = t(`challenge.templates.${tpl.id}.habit`)
  emoji.value = tpl.emoji
  minutes.value = tpl.minutes
  days.value = tpl.days
}

function pickCustom() {
  template.value = 'custom'
  title.value = ''
  habitName.value = ''
  emoji.value = '🔥'
}

function chooseEmoji(e) {
  emoji.value = e
  showEmoji.value = false
}

onMounted(() => {
  pick(TEMPLATES[0])
  store.fetchLimits()
})

// Те же правила, что в базе: название 3–40 символов, дело — до 40.
const valid = computed(() => {
  const n = title.value.trim().length
  return n >= 3 && n <= 40 && habitName.value.trim().length >= 1
})

function goBack() {
  if (window.history.state?.back) router.back()
  else router.replace('/habits')
}

async function create() {
  if (!valid.value || busy.value) return
  busy.value = true
  error.value = ''
  const res = await store.create({
    title: title.value.trim(),
    emoji: emoji.value,
    habitName: habitName.value.trim(),
    minutes: minutes.value,
    days: days.value,
    start: starts.find((o) => o.id === start.value)?.date,
    template: template.value,
  })
  busy.value = false
  if (!res.ok) {
    error.value = res.error
    return
  }
  // Челлендж без людей бессмыслен — сразу зовём друзей.
  await shareChallenge({ id: res.id, code: res.code, title: title.value.trim() })
  router.replace(`/challenge/${res.id}`)
}
</script>

<style scoped>
.create-view {
  min-height: 100vh;
  background: var(--bg);
}
.page-header {
  position: sticky;
  top: 0;
  z-index: 10;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  padding: var(--safe-top) 24px 12px;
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
.title {
  font-size: 18px;
  font-weight: 600;
  color: var(--strong);
}
.content {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 4px 24px calc(env(safe-area-inset-bottom) + 40px);
}
.label {
  font-size: 13px;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--text-2);
}
.templates {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: -6px;
}
.tpl {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding: 12px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--strong);
  text-align: left;
  cursor: pointer;
}
.tpl.on {
  border-color: var(--accent);
}
.tpl-emoji {
  font-size: 22px;
}
.tpl-title {
  font-size: 14px;
  font-weight: 500;
  line-height: 1.3;
}
.tpl-days {
  font-size: 12px;
  color: var(--text-2);
}
.field {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.input {
  flex: 1;
  min-width: 0;
  padding: 13px 14px;
  border-radius: 12px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  color: var(--strong);
  font-size: 15px;
  outline: none;
}
.input:focus {
  border-color: var(--accent);
}
.habit-row {
  display: flex;
  gap: 8px;
}
.emoji-btn {
  flex: none;
  width: 48px;
  border-radius: 12px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  font-size: 22px;
  cursor: pointer;
}
.emojis {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 6px;
  margin-top: -8px;
}
.emoji-opt {
  padding: 8px 0;
  border-radius: 10px;
  border: 1px solid transparent;
  background: var(--surface-2);
  font-size: 20px;
  cursor: pointer;
}
.emoji-opt.on {
  border-color: var(--accent);
}
.slider {
  width: 100%;
  accent-color: var(--accent);
}
.seg {
  display: flex;
  gap: 6px;
}
.seg.wrap {
  flex-wrap: wrap;
}
.seg-btn {
  flex: 1;
  min-width: 70px;
  padding: 11px 8px;
  border-radius: 12px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  color: var(--text-2);
  font-size: 14px;
  cursor: pointer;
}
.seg-btn.on {
  border-color: var(--accent);
  background: var(--accent);
  color: var(--bg);
  font-weight: 600;
}
.error {
  font-size: 14px;
  color: #ef4444;
}
.primary {
  padding: 15px;
  border: none;
  border-radius: 14px;
  background: var(--accent);
  color: var(--bg);
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
}
.primary:disabled {
  opacity: 0.5;
}
</style>
