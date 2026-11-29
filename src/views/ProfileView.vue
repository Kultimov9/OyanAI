<template>
  <div class="profile-view">
    <div class="page-header">
      <button class="back-btn" @click="router.replace('/')">{{ t('common.back') }}</button>
      <h1 class="title">{{ t('profile.title') }}</h1>
    </div>

    <div class="content">
      <!-- Аватар -->
      <!-- Нажатие на фото открывает его на весь экран; пока фото нет — сразу
           выбор. Сменить фото — отдельной кнопкой под аватаром. -->
      <button class="avatar-big" :class="{ img: store.avatarUrl }" @click="openAvatar">
        <img v-if="store.avatarUrl" :src="store.avatarUrl" alt="" />
        <span v-else class="avatar-letter">{{ avatarLetter }}</span>
      </button>
      <button class="avatar-change" :disabled="uploading" @click="pickAvatar">
        {{ uploading ? '...' : t('profile.changePhoto') }}
      </button>
      <p v-if="avatarError" class="field-error">{{ avatarError }}</p>

      <!-- Никнейм -->
      <div class="section">
        <p class="section-label">{{ t('profile.nickname') }}</p>
        <div class="nick-row">
          <input
            v-model="nick"
            class="nick-input"
            :placeholder="t('profile.nicknamePlaceholder')"
            autocapitalize="off"
            autocomplete="off"
            @input="nickError = ''; nickSaved = false"
          />
          <button class="save-btn" :disabled="saving || !nick.trim()" @click="saveNick">
            {{ saving ? '...' : t('common.save') }}
          </button>
        </div>
        <p v-if="nickError" class="field-error">{{ nickError }}</p>
        <p v-else-if="nickSaved" class="field-ok">{{ t('common.saved') }}</p>
        <p v-else class="field-hint">{{ t('profile.nicknameHint') }}</p>
      </div>

      <div class="nav-group">
        <button class="nav-row" @click="router.push('/friends')">
        <span class="nav-icon"><Users :size="18" /></span>
        <span class="nav-label">{{ t('profile.friends') }}</span>
        <span class="nav-right">
          <span v-if="friends.incomingCount" class="badge">{{ friends.incomingCount }}</span>
          <span class="chevron">›</span>
        </span>
        </button>

        <!-- Язык: такая же строка, текущий выбор виден справа -->
        <button class="nav-row" @click="showLangPicker = true">
          <span class="nav-icon"><Globe :size="18" /></span>
          <span class="nav-label">{{ t('profile.language') }}</span>
          <span class="nav-right">
            <span class="nav-value">{{ localeLabel() }}</span>
            <span class="chevron">›</span>
          </span>
        </button>

        <!-- Тема: тёмная, светлая или как в системе -->
        <button class="nav-row" @click="showThemePicker = true">
          <span class="nav-icon"><SunMoon :size="18" /></span>
          <span class="nav-label">{{ t('profile.theme') }}</span>
          <span class="nav-right">
            <span class="nav-value">{{ t(`profile.themes.${themeChoice}`) }}</span>
            <span class="chevron">›</span>
          </span>
        </button>

        <button class="nav-row" @click="router.push('/blocked')">
          <span class="nav-icon"><Ban :size="18" /></span>
          <span class="nav-label">{{ t('profile.blocked') }}</span>
          <span class="nav-right">
            <span class="chevron">›</span>
          </span>
        </button>

        <!-- Анти-скролл: настройка перехвата через «Команды». Только iOS —
             на Android такого приложения нет. -->
        <button v-if="antiScroll" class="nav-row" @click="router.push('/antiscroll')">
          <span class="nav-icon"><Hand :size="18" /></span>
          <span class="nav-label">{{ t('profile.antiscroll') }}</span>
          <span class="nav-right">
            <span class="chevron">›</span>
          </span>
        </button>

        <!-- Итоги прошлых недель и карточка, которой можно поделиться. -->
        <button class="nav-row" @click="router.push('/week')">
          <span class="nav-icon"><CalendarDays :size="18" /></span>
          <span class="nav-label">{{ t('profile.weeks') }}</span>
          <span class="nav-right">
            <span class="chevron">›</span>
          </span>
        </button>

        <!-- Управление согласием на передачу данных в Anthropic -->
        <button class="nav-row" @click="openAi">
          <span class="nav-icon"><Sparkles :size="18" /></span>
          <span class="nav-label">{{ t('profile.aiData') }}</span>
          <span class="nav-right">
            <span class="nav-value">
              {{ store.aiConsentAt ? t('profile.aiAllowed') : t('profile.aiDenied') }}
            </span>
            <span class="chevron">›</span>
          </span>
        </button>
      </div>

      <p class="email">{{ store.email }}</p>

      <button class="logout-btn" @click="logout">{{ t('profile.logout') }}</button>
      <button class="delete-btn" @click="showDelete = true">{{ t('profile.deleteAccount') }}</button>
    </div>

    <!-- Согласие на передачу данных в AI: выдать или отозвать.
         Вид окна выбирается один раз при открытии (aiMode), а не реактивно по
         store.aiConsentAt: иначе сразу после выдачи согласия окно перерисуется
         в вариант «Отозвать» прямо под пользователем. -->
    <div v-if="aiMode" class="modal-overlay" @click="closeAi">
      <div class="modal wide" @click.stop>
        <template v-if="aiMode === 'revoke'">
          <p class="modal-title">{{ t('profile.aiData') }}</p>
          <p class="modal-desc">{{ t('profile.aiRevokeDesc') }}</p>
          <div class="modal-actions">
            <button class="modal-cancel" :disabled="aiBusy" @click="closeAi">
              {{ t('common.cancel') }}
            </button>
            <button class="modal-confirm" :disabled="aiBusy" @click="revokeAi">
              {{ t('profile.aiRevoke') }}
            </button>
          </div>
        </template>
        <AiConsent v-else @granted="closeAi" @decline="closeAi" />
      </div>
    </div>

    <!-- Удаление аккаунта: необратимое действие, поэтому с подтверждением
         и перечислением того, что именно пропадёт. -->
    <div v-if="showDelete" class="modal-overlay" @click="closeDelete">
      <div class="modal" @click.stop>
        <p class="modal-title">{{ t('profile.deleteTitle') }}</p>
        <p class="modal-desc">{{ t('profile.deleteDesc') }}</p>
        <p class="modal-desc warn">{{ t('profile.deleteWarn') }}</p>
        <p v-if="deleteError" class="modal-error">{{ deleteError }}</p>
        <div class="modal-actions">
          <button class="modal-cancel" :disabled="deleting" @click="closeDelete">
            {{ t('common.cancel') }}
          </button>
          <button class="modal-confirm" :disabled="deleting" @click="confirmDelete">
            {{ deleting ? t('profile.deleting') : t('profile.deleteConfirm') }}
          </button>
        </div>
      </div>
    </div>

    <!-- Выбор языка -->
    <div v-if="showLangPicker" class="modal-overlay" @click="showLangPicker = false">
      <div class="modal" @click.stop>
        <p class="modal-title">{{ t('profile.language') }}</p>
        <button
          v-for="l in LOCALES"
          :key="l.code"
          class="lang-option"
          :class="{ on: locale === l.code }"
          @click="chooseLang(l.code)"
        >
          <span>{{ l.label }}</span>
          <Check v-if="locale === l.code" :size="18" />
        </button>
        <button class="modal-cancel" @click="showLangPicker = false">
          {{ t('common.cancel') }}
        </button>
      </div>
    </div>

    <!-- Выбор темы. Тема меняется сразу по нажатию — видно за окном. -->
    <div v-if="showThemePicker" class="modal-overlay" @click="showThemePicker = false">
      <div class="modal" @click.stop>
        <p class="modal-title">{{ t('profile.theme') }}</p>
        <button
          v-for="opt in THEME_OPTIONS"
          :key="opt.id"
          class="lang-option"
          :class="{ on: themeChoice === opt.id }"
          @click="chooseTheme(opt.id)"
        >
          <span class="theme-name">
            <component :is="opt.icon" :size="18" />
            <span>
              {{ t(`profile.themes.${opt.id}`) }}
              <small v-if="opt.id === 'system'" class="theme-hint">{{ t('profile.themeSystemHint') }}</small>
            </span>
          </span>
          <Check v-if="themeChoice === opt.id" :size="18" />
        </button>
        <button class="modal-cancel" @click="showThemePicker = false">
          {{ t('common.cancel') }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera'
import {
  Users,
  Globe,
  Check,
  Ban,
  Sparkles,
  Hand,
  CalendarDays,
  SunMoon,
  Moon,
  Sun,
  Smartphone,
} from 'lucide-vue-next'
import { useHabitsStore } from '../stores/habits'
import { useFriendsStore } from '../stores/friends'
import AiConsent from '../components/AiConsent.vue'
import { antiScrollSupported } from '../composables/useAntiScroll'
import { logEvent } from '../composables/useAnalytics'
import { avatarViewer } from '../composables/uiState'
import { t, locale, setLocale, localeLabel, LOCALES } from '../i18n'
import { useScreenRefresh } from '../composables/useScreenRefresh'
import { themeChoice, setTheme } from '../composables/useTheme'

const router = useRouter()
const store = useHabitsStore()
const friends = useFriendsStore()

const showLangPicker = ref(false)
const showThemePicker = ref(false)

const THEME_OPTIONS = [
  { id: 'dark', icon: Moon },
  { id: 'light', icon: Sun },
  { id: 'system', icon: Smartphone },
]

function chooseTheme(id) {
  if (id !== themeChoice.value) logEvent('theme_changed', { theme: id })
  setTheme(id)
  showThemePicker.value = false
}
const antiScroll = antiScrollSupported()

// null — окно закрыто, 'grant' — экран согласия, 'revoke' — подтверждение отзыва.
const aiMode = ref(null)
const aiBusy = ref(false)

function openAi() {
  aiMode.value = store.aiConsentAt ? 'revoke' : 'grant'
}

function closeAi() {
  if (aiBusy.value) return
  aiMode.value = null
}

async function revokeAi() {
  aiBusy.value = true
  await store.setAiConsent(false)
  aiBusy.value = false
  aiMode.value = null
}

const showDelete = ref(false)
const deleting = ref(false)
const deleteError = ref('')

function closeDelete() {
  if (deleting.value) return
  showDelete.value = false
  deleteError.value = ''
}

async function confirmDelete() {
  deleting.value = true
  deleteError.value = ''
  // Событие пишем до удаления: после него строки в events уже не будет.
  logEvent('account_delete_requested', {})
  const res = await store.deleteAccount()
  deleting.value = false
  if (!res.ok) {
    // Окно не закрываем: иначе непонятно, почему аккаунт на месте.
    deleteError.value = res.error
    return
  }
  showDelete.value = false
  router.replace('/auth')
}

function chooseLang(code) {
  setLocale(code)
  showLangPicker.value = false
}

const nick = ref(store.username || '')
const saving = ref(false)
const nickError = ref('')
const nickSaved = ref(false)
const uploading = ref(false)
const avatarError = ref('')

const avatarLetter = computed(() =>
  (store.username || store.email || '?').charAt(0).toUpperCase(),
)

useScreenRefresh(() => {
  store.refresh()
  friends.fetchFriends()
})

onMounted(() => logEvent('profile_opened', {}))

function openAvatar() {
  if (store.avatarUrl) avatarViewer.value = store.avatarUrl
  else pickAvatar()
}

async function pickAvatar() {
  if (uploading.value) return
  avatarError.value = ''
  try {
    const photo = await Camera.getPhoto({
      source: CameraSource.Photos,
      resultType: CameraResultType.DataUrl,
      quality: 90,
    })
    if (!photo?.dataUrl) return
    uploading.value = true
    const res = await store.uploadAvatar(photo.dataUrl)
    if (!res.ok) avatarError.value = res.error
  } catch (e) {
    const msg = e?.message || String(e)
    // Пользователь отменил выбор — не ошибка.
    if (/cancel/i.test(msg)) return
    // Показываем реальную причину, чтобы диагностировать.
    avatarError.value = msg
    console.error('pickAvatar error:', e)
  } finally {
    uploading.value = false
  }
}

async function saveNick() {
  nickError.value = ''
  nickSaved.value = false
  saving.value = true
  const res = await store.updateUsername(nick.value)
  saving.value = false
  if (res.ok) {
    nick.value = store.username
    nickSaved.value = true
  } else {
    nickError.value = res.error
  }
}

async function logout() {
  await store.logout()
  router.replace('/auth')
}
</script>

<style scoped>
.profile-view {
  min-height: 100vh;
  background: var(--bg);
}
.page-header {
  position: sticky;
  top: 0;
  background: var(--bg);
  padding: var(--safe-top) 24px 12px;
  z-index: 10;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
}
.back-btn {
  justify-self: start;
  background: none;
  border: none;
  color: var(--accent);
  font-size: 15px;
  cursor: pointer;
  padding: 0;
}
.title {
  justify-self: center;
  font-size: 18px;
  font-weight: 600;
  color: var(--strong);
  margin: 0;
}
.content {
  padding: 24px 24px 100px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
}
.avatar-big {
  width: 96px;
  height: 96px;
  border-radius: 50%;
  background: var(--surface);
  border: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  position: relative;
  overflow: hidden;
  padding: 0;
  margin-top: 8px;
}
.avatar-big img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.avatar-letter {
  font-size: 40px;
  font-weight: 700;
  color: var(--accent);
}
.avatar-change {
  margin-top: -6px;
  background: none;
  border: none;
  padding: 4px 10px;
  font-size: 14px;
  color: var(--text-2);
  cursor: pointer;
}
.section {
  width: 100%;
  margin-top: 8px;
}
.section-label {
  font-size: 13px;
  color: var(--text-2);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  margin: 0 0 10px;
}
.nick-row {
  display: flex;
  gap: 8px;
}
.nick-input {
  flex: 1;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 12px 14px;
  font-size: 15px;
  color: var(--strong);
  outline: none;
}
.nick-input::placeholder {
  color: var(--text-3);
}
.save-btn {
  background: var(--accent);
  color: var(--bg);
  border: none;
  border-radius: 12px;
  padding: 12px 18px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}
.save-btn:disabled {
  opacity: 0.5;
}
.field-error {
  color: var(--accent);
  font-size: 13px;
  margin: 8px 0 0;
  align-self: flex-start;
}
.field-ok {
  color: var(--ok);
  font-size: 13px;
  margin: 8px 0 0;
}
.field-hint {
  color: var(--text-3);
  font-size: 13px;
  margin: 8px 0 0;
}
.nav-value {
  font-size: 14px;
  color: var(--text-2);
}
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.7);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  z-index: 100;
}
.modal {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 18px;
  padding: 20px;
  width: 100%;
  max-width: 320px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.modal-title {
  font-size: 17px;
  font-weight: 600;
  color: var(--strong);
  margin: 0 0 6px;
}
.lang-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: var(--surface-2);
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 14px 16px;
  font-size: 15px;
  color: var(--accent);
  cursor: pointer;
}
.lang-option.on {
  border-color: var(--accent);
}
.theme-name {
  display: flex;
  align-items: center;
  gap: 12px;
  text-align: left;
}
.theme-name svg {
  flex: none;
  color: var(--text-2);
}
.theme-hint {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  color: var(--text-3);
}
.modal-cancel {
  margin-top: 6px;
  background: transparent;
  border: none;
  color: var(--text-2);
  font-size: 14px;
  padding: 10px 0;
  cursor: pointer;
}
.nav-group {
  width: 100%;
  margin-top: 20px;
}
/* Соседние строки делят одну линию — иначе между ними двойная граница */
.nav-group .nav-row + .nav-row {
  border-top: none;
}
.nav-row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  background: none;
  border: none;
  border-top: 1px solid var(--line-faint);
  border-bottom: 1px solid var(--line-faint);
  border-radius: 0;
  padding: 16px 4px;
  color: var(--strong);
  font-size: 15px;
  cursor: pointer;
  text-align: left;
}
.nav-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-2);
}
.nav-label {
  flex: 1;
}
.nav-right {
  display: flex;
  align-items: center;
  gap: 8px;
}
.badge {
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
}
.chevron {
  color: var(--text-3);
  font-size: 20px;
}
.email {
  color: var(--text-3);
  font-size: 14px;
  margin: 16px 0 0;
}
.logout-btn {
  margin-top: 24px;
  background: none;
  border: none;
  color: var(--text-2);
  font-size: 15px;
  cursor: pointer;
  padding: 12px;
}
/* Удаление аккаунта необратимо, поэтому цветом отделено от выхода,
   но приглушённым — чтобы не тянуло нажать по ошибке. */
.delete-btn {
  background: none;
  border: none;
  color: #ef4444;
  font-size: 14px;
  cursor: pointer;
  padding: 8px 12px 24px;
}
/* Экран согласия шире обычного диалога: в нём два списка. */
.modal.wide {
  max-width: 360px;
  padding: 0;
}
.modal.wide .modal-title,
.modal.wide .modal-desc,
.modal.wide .modal-actions {
  padding-left: 20px;
  padding-right: 20px;
}
.modal.wide .modal-title {
  padding-top: 20px;
}
.modal.wide .modal-actions {
  padding-bottom: 20px;
}
.modal-desc {
  font-size: 14px;
  line-height: 1.5;
  color: var(--text-2);
  margin: 0;
}
.modal-desc.warn {
  color: #ef4444;
}
.modal-error {
  font-size: 13px;
  line-height: 1.45;
  color: #ef4444;
  margin: 4px 0 0;
}
.modal-actions {
  display: flex;
  gap: 10px;
  margin-top: 12px;
}
.modal-actions .modal-cancel {
  flex: 1;
  margin: 0;
}
.modal-confirm {
  flex: 1;
  background: #ef4444;
  border: none;
  color: #ffffff;
  border-radius: 12px;
  padding: 12px 0;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}
.modal-cancel:disabled,
.modal-confirm:disabled {
  opacity: 0.6;
}
</style>
