<template>
  <div class="join-view">
    <div class="page-header">
      <button v-if="!fromOnboarding" class="back-btn" @click="goBack">{{ t('common.back') }}</button>
      <span v-else />
      <span />
      <span />
    </div>

    <div class="content">
      <!-- 1. Ввод кода: «У меня есть код» и шаг после онбординга. -->
      <template v-if="!code">
        <h1 class="title">{{ fromOnboarding ? t('challenge.invitedTitle') : t('challenge.codeTitle') }}</h1>
        <p v-if="fromOnboarding" class="text">{{ t('challenge.invitedText') }}</p>
        <input
          v-model="typed"
          class="code-input"
          :placeholder="t('challenge.codePlaceholder')"
          autocapitalize="characters"
          autocomplete="off"
          autocorrect="off"
          spellcheck="false"
          maxlength="64"
          @keydown.enter="openCode"
        />
        <button class="primary" :disabled="!normalizeCode(typed)" @click="openCode">{{ t('challenge.continue') }}</button>
        <button v-if="fromOnboarding" class="quiet" @click="skipToFirstRun">{{ t('challenge.skip') }}</button>
      </template>

      <!-- 2. Вступили: если челлендж уже идёт — первая отметка прямо сейчас. -->
      <div v-else-if="joined" class="card center">
        <span class="emoji">{{ preview.emoji }}</span>
        <h1 class="title">{{ t('challenge.joinedTitle') }}</h1>
        <template v-if="joined.started">
          <p class="text">{{ t('challenge.joinedText', { n: preview.duration_min }) }}</p>
          <button class="primary" @click="router.replace(`/timer/${joined.habit_id}`)">
            {{ t('challenge.firstNow') }} · {{ preview.duration_min }} {{ t('habits.minutes') }}
          </button>
          <button class="quiet" @click="router.replace(`/challenge/${joined.challenge_id}`)">
            {{ t('challenge.later') }}
          </button>
        </template>
        <template v-else>
          <p class="text">
            {{ t('challenge.joinedSoon', { date: formatDay(preview.start_date, { month: 'long' }), habit: preview.habit_name }) }}
          </p>
          <button class="primary" @click="router.replace(`/challenge/${joined.challenge_id}`)">
            {{ t('challenge.open') }}
          </button>
        </template>
      </div>

      <!-- 3. Превью по коду. -->
      <template v-else>
        <p v-if="loading" class="text center-text">{{ t('friendProfile.loading') }}</p>
        <div v-else-if="error" class="card center">
          <p class="text">{{ errorText(error, store.limits) }}</p>
          <button class="quiet" @click="router.replace(fromOnboarding ? '/c?onboarding=1' : '/c')">
            {{ t('challenge.codeTitle') }}
          </button>
          <button v-if="fromOnboarding" class="quiet" @click="skipToFirstRun">{{ t('challenge.skip') }}</button>
        </div>
        <div v-else-if="preview" class="card center">
          <span class="emoji">{{ preview.emoji }}</span>
          <h1 class="title">{{ preview.title }}</h1>
          <p class="text">{{ t('challenge.each', { habit: preview.habit_name, n: preview.duration_min }) }}</p>
          <div class="facts">
            <span>{{ t('challenge.length', { n: preview.days, word: plural(preview.days, 'challenge.dayWord') }) }}</span>
            <span>{{ whenText }}</span>
            <span>{{ preview.members }} {{ plural(preview.members, 'challenge.memberWord') }}</span>
          </div>
          <p v-if="preview.creator" class="by">{{ t('challenge.by', { nick: preview.creator }) }}</p>
          <p v-if="joinError" class="error">{{ errorText(joinError, store.limits) }}</p>
          <button v-if="preview.is_member" class="primary" @click="router.replace(`/challenge/${preview.id}`)">
            {{ t('challenge.open') }}
          </button>
          <button v-else class="primary" :disabled="busy" @click="join">
            {{ busy ? t('challenge.joining') : t('challenge.join') }}
          </button>
          <button v-if="fromOnboarding" class="quiet" @click="skipToFirstRun">{{ t('challenge.skip') }}</button>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useChallengesStore } from '../stores/challenges'
import { errorText, startText } from '../composables/challengeText'
import { normalizeCode, challengeDay } from '../lib/challenges'
import { t, plural, formatDay } from '../i18n'
import { firstRunPath, TRY_PATH } from '../lib/firstRun'

const route = useRoute()
const router = useRouter()
const store = useChallengesStore()

const code = computed(() => normalizeCode(route.params.code || ''))
// Откуда пришли: link (ссылка-приглашение), code (ввели код), official (карточка).
const source = computed(() => String(route.query.src || 'link'))
const fromOnboarding = computed(() => route.query.onboarding === '1')

const typed = ref('')
const preview = ref(null)
const loading = ref(false)
const error = ref('')
const busy = ref(false)
const joinError = ref('')
const joined = ref(null)

async function load() {
  if (!code.value) return
  loading.value = true
  error.value = ''
  joined.value = null
  store.fetchLimits()
  const res = await store.preview(code.value, source.value)
  loading.value = false
  // Отложенное приглашение показано (или код оказался негодным) — больше не
  // открываем его после входа. Сбой сети (generic) — код оставляем.
  if (store.pendingCode() === code.value && res.error !== 'challenge.errors.generic') store.clearPendingCode()
  if (!res.ok) {
    error.value = res.error
    return
  }
  preview.value = res.challenge
}
watch(code, load, { immediate: true })

const whenText = computed(() => {
  const p = preview.value
  const d = challengeDay(p.start_date, p.days)
  return d.state === 'active' ? t('challenge.running', { n: d.day, total: p.days }) : startText(p)
})

function openCode() {
  const c = normalizeCode(typed.value)
  if (c) router.replace(`/c/${c}?src=code${fromOnboarding.value ? '&onboarding=1' : ''}`)
}

async function join() {
  busy.value = true
  joinError.value = ''
  const res = await store.join(code.value, source.value)
  busy.value = false
  if (!res.ok) {
    joinError.value = res.error
    return
  }
  // Из онбординга: челлендж идёт — первое выполнение его привычки; ещё не
  // начался — «Старт {дата}. Напомним», а оттуда к своей привычке.
  if (fromOnboarding.value) {
    router.replace(res.started ? firstRunPath(res.habit_id) : `/first-run?soon=${res.challenge_id}`)
    return
  }
  joined.value = res
}

// Онбординг: приглашения нет или оно не нужно — дальше по обычному пути:
// первое выполнение своей привычки, а без привычек — «Попробуй прямо сейчас».
function skipToFirstRun() {
  router.replace(firstRunPath('', TRY_PATH))
}

function goBack() {
  if (window.history.state?.back) router.back()
  else router.replace('/habits')
}
</script>

<style scoped>
.join-view {
  min-height: 100vh;
  background: var(--bg);
}
.page-header {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  padding: var(--safe-top) 24px 12px;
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
.content {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 12px 24px calc(env(safe-area-inset-bottom) + 40px);
}
.card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 24px 20px;
  border-radius: 20px;
  border: 1px solid var(--line);
  background: var(--surface);
}
.center {
  align-items: center;
  text-align: center;
}
.emoji {
  font-size: 56px;
  line-height: 1;
}
.title {
  font-size: 24px;
  font-weight: 600;
  line-height: 1.25;
  color: var(--strong);
}
.text {
  font-size: 15px;
  line-height: 1.5;
  color: var(--text-2);
}
.center-text {
  text-align: center;
}
.facts {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 6px;
}
.facts span {
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid var(--line-2);
  font-size: 13px;
  color: var(--text-soft);
}
.by {
  font-size: 13px;
  color: var(--text-3);
}
.code-input {
  padding: 16px;
  border-radius: 14px;
  border: 1px solid var(--line-2);
  background: var(--surface-2);
  color: var(--strong);
  font-size: 22px;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-align: center;
  text-transform: uppercase;
  outline: none;
}
.code-input:focus {
  border-color: var(--accent);
}
.code-input::placeholder {
  font-size: 15px;
  font-weight: 400;
  letter-spacing: 0;
  text-transform: none;
  color: var(--text-3);
}
.primary {
  align-self: stretch;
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
.quiet {
  align-self: center;
  border: none;
  background: none;
  padding: 8px;
  font-size: 14px;
  color: var(--text-2);
  cursor: pointer;
}
.error {
  font-size: 14px;
  color: #ef4444;
}
</style>
