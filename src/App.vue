<template>
  <div class="app">
    <router-view />
    <StatusScrim />
    <NudgeToast />
    <AppToast />
    <StatusPill />
    <AvatarViewer />
    <BottomNav v-if="!hideNav" />
  </div>
</template>

<script setup>
import { onMounted, computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { App as CapApp } from '@capacitor/app'
import { LocalNotifications } from '@capacitor/local-notifications'
import BottomNav from './components/BottomNav.vue'
import StatusScrim from './components/StatusScrim.vue'
import NudgeToast from './components/NudgeToast.vue'
import AppToast from './components/AppToast.vue'
import StatusPill from './components/StatusPill.vue'
import AvatarViewer from './components/AvatarViewer.vue'
import { setupNotifications, scheduleDailyReminders, notifyNudge, notifyInfo } from './composables/useNotifications'
import { generateNotifications } from './composables/useAI'
import { initPush } from './composables/usePush'
import { useHabitsStore } from './stores/habits'
import { usePairsStore } from './stores/pairs'
import { useFriendsStore } from './stores/friends'
import { supabase, storedSession } from './lib/supabase'
import { logLoginEvent, setupResumeTracking } from './lib/loginEvents'
import { logEvent } from './composables/useAnalytics'
import { nudgeToast, appToast, avatarViewer, timerFocus } from './composables/uiState'
import { darkScreen } from './composables/useTheme'
import { locale, t } from './i18n'
import { syncTimezone } from './composables/useWeekly'
import { useChallengesStore } from './stores/challenges'
import { normalizeCode } from './lib/challenges'
import {
  APPS,
  UNKNOWN_APP,
  parseWakeUrl,
  passActive,
  isLooping,
  wakeStartRequested,
  wakeTarget,
} from './lib/antiscroll'
import {
  getPassUntil,
  grantPass,
  recordBounce,
  openExternal,
  antiScrollSupported,
  syncWakeSuggestion,
  syncNotifiedLog,
} from './composables/useAntiScroll'

const route = useRoute()
const router = useRouter()

// Не чаще раза в 30 секунд на возврат из фона.
const RESUME_THROTTLE_MS = 30_000

// Подэкраны без таб-бара. Профиль друга — с параметром в пути, поэтому
// проверяется префиксом, а не точным совпадением.
const hideNav = computed(
  () =>
    timerFocus.value ||
    ['/onboarding', '/first-run', '/auth', '/profile', '/friends', '/wake', '/antiscroll', '/week', '/c'].includes(route.path) ||
    route.path.startsWith('/friend/') ||
    route.path.startsWith('/reflection/story/') ||
    route.path.startsWith('/challenge/') ||
    route.path.startsWith('/c/'),
)

// Вход, онбординг и просмотр фото всегда тёмные (data-theme="dark" на их
// корне), поэтому над ними значки статус-бара светлые при любой теме.
watch(
  () => ['/auth', '/onboarding'].includes(route.path) || Boolean(avatarViewer.value),
  (dark) => (darkScreen.value = dark),
  { immediate: true },
)

// Deep-link приёма парной привычки: oyan://join/CODE (или https .../join/CODE).
// Берём весь код до слэша/?/# как есть (регистр важен, код может содержать -/_).
// Анти-скролл: oyan://wake?app=instagram открывает автоматизация «Команд»,
// когда пользователь запускает отвлекающее приложение.
// На холодном старте ссылка может прийти дважды — и через getLaunchUrl, и через
// appUrlOpen. Повтор той же ссылки в пределах пары секунд пропускаем, иначе
// двойной отскок раньше времени сработал бы как «цикл».
let lastWake = { url: '', at: 0 }

function routeWake(url) {
  const app = parseWakeUrl(url)
  if (!app) return false
  const now = Date.now()
  if (url === lastWake.url && now - lastWake.at < 2000) return true
  lastWake = { url, at: now }

  // Тап по баннеру анти-скролла: человек сам выбрал предложенное — сразу к
  // делу. Пропуск тут не мешает: это не автоматизация, а его решение.
  if (wakeStartRequested(url)) {
    // kind и id — что именно предлагал баннер: привычку, задачу или рефлексию.
    const { kind, id } = wakeTarget(url)
    router.replace({
      path: '/wake',
      query: { app, start: '1', ...(kind ? { kind } : {}), ...(id ? { id } : {}) },
    })
    return true
  }

  // Пропуск активен: человек сам решил открыть приложение — сразу возвращаем
  // его туда, не показывая экран. Для незнакомого приложения вернуть некуда.
  if (app !== UNKNOWN_APP && passActive(getPassUntil(), now)) {
    if (!isLooping(recordBounce(now), now)) {
      // На эту секунду — тёмный пустой экран, а не главная.
      router.replace({ path: '/wake', query: { app, bounce: '1' } })
      openExternal(APPS[app].scheme)
      return true
    }
    // Слишком много отскоков подряд — это цикл: возврат в приложение снова
    // запускает автоматизацию. Останавливаемся и объясняем, как выйти.
    router.replace({ path: '/wake', query: { app, loop: '1' } })
    return true
  }

  router.replace({ path: '/wake', query: { app } })
  return true
}

// Тап по баннеру анти-скролла. Баннер показывает нативная часть, а ссылку
// кладёт в cap_extra — плагин отдаёт её как notification.extra.wake.
// Событие удерживается до подписки, поэтому тап не теряется и на холодном старте.
// Напоминание о задаче с датой ведёт на экран задач.
LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) => {
  const extra = notification?.extra || {}
  // Утреннее и вечернее напоминания о дисциплине: какой вариант текста привёл
  // человека в приложение.
  if (extra.kind) logEvent('reminder_opened', { kind: extra.kind, variant: extra.variant || 'generic' })
  if (extra.wake) routeWake(extra.wake)
  else if (extra.screen === 'tasks') {
    logEvent('task_reminder_opened')
    router.push('/tasks')
  } else if (extra.screen === 'challenge' && extra.challengeId) {
    router.push(`/challenge/${extra.challengeId}`)
  }
})

// Приглашение в челлендж: oyan://join?c=CODE или https://oyan-app.netlify.app/c/CODE.
// Код запоминаем: если человек ещё не вошёл, превью откроется само после
// входа или онбординга (challenges.pendingPath).
function routeChallenge(url) {
  const m = url.match(/[?&]c=([A-Za-z0-9]+)/) || url.match(/\/c\/([A-Za-z0-9]+)/)
  if (!m) return false
  const code = normalizeCode(m[1])
  useChallengesStore().savePendingCode(code)
  router.push(`/c/${code}?src=link`)
  return true
}

CapApp.addListener('appUrlOpen', ({ url }) => {
  if (routeWake(url)) return
  if (routeChallenge(url)) return
  const m = url.match(/join\/([^/?#]+)/)
  if (m) {
    usePairsStore().pendingJoinCode = decodeURIComponent(m[1])
    router.push('/habits')
  }
})

// Ушёл из Oyan с экрана перехвата — при следующем обычном запуске должна
// открыться главная, а не старый «Ты открыл Instagram».
CapApp.addListener('pause', () => {
  if (route.path !== '/wake') return
  const q = route.query
  // Ушёл сам, не нажав кнопку, — стрелкой «◀ Instagram» или через переключатель
  // приложений. Это тоже выбор открыть приложение: даём пропуск. Иначе следующее
  // же открытие Instagram снова перехватит, и получится круг
  // «Instagram → Oyan → Instagram → Oyan». Если пропуск уже есть — кнопку нажали.
  if (
    APPS[q.app] &&
    q.test !== '1' &&
    q.loop !== '1' &&
    !passActive(getPassUntil(), Date.now())
  ) {
    grantPass()
    logEvent('wake_passthrough', { app: q.app, via: 'leave' })
  }
  router.replace('/')
})

// Сессию не удалось обновить (отозвана, пароль сменён) — на вход, а не
// пустой экран. Смотрим не только на SIGNED_OUT: он может прийти ещё до
// подписки (при старте), тогда первым событием будет INITIAL_SESSION без
// сессии. Решаем по хранилищу: без сети сессия в нём остаётся — приложение
// работает из кэша. Внутри обработчика никаких запросов к auth: только переход.
supabase.auth.onAuthStateChange(() => {
  if (!storedSession() && router.currentRoute.value.path !== '/auth') router.replace('/auth')
})

onMounted(async () => {
  const store = useHabitsStore()

  // Холодный старт по ссылке перехвата: appUrlOpen к этому моменту мог уже
  // пройти мимо, поэтому ссылку запуска спрашиваем явно. После перезагрузки
  // WebView getLaunchUrl отдаёт ту же старую ссылку — её не повторяем
  // (sessionStorage переживает перезагрузку, но не новый запуск).
  try {
    const launch = await CapApp.getLaunchUrl()
    let seen = null
    try {
      seen = sessionStorage.getItem('oyan-launch-url')
      if (launch?.url) sessionStorage.setItem('oyan-launch-url', launch.url)
    } catch {
      // без sessionStorage — как раньше
    }
    if (launch?.url && launch.url !== seen) routeWake(launch.url)
  } catch {
    // в браузере ссылки запуска нет — это нормально
  }

  // Возврат из фона считается заходом (с антидребезгом). Регистрируем один раз.
  setupResumeTracking()

  document.body.style.position = 'fixed'
  document.body.style.width = '100%'
  document.body.style.height = '100%'
  document.body.style.overflow = 'hidden'

  // Сессия с устройства: сеть не ждём (см. router/index.js).
  const session = storedSession()
  if (session) {
    // Открытие приложения с активной сессией — считаем как вход (для аналитики).
    logLoginEvent()
    logEvent('app_open')

    const pairs = usePairsStore()
    const friends = useFriendsStore()

    // Возврат из фона: данные могли измениться на другом устройстве. Троттлинг,
    // чтобы частые переключения приложений не устраивали шквал запросов.
    // Регистрируем до любых ожиданий: раньше слушатель появлялся только после
    // загрузки данных, и если она зависала, возврат из фона ничего не чинил.
    let lastResumeFetch = Date.now()
    CapApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) return
      // Напоминания перепланируем при каждом возврате: за время в фоне мог
      // смениться день, и тогда «засчитано сегодня» и вариант «дважды» другие.
      scheduleDailyReminders()
      if (Date.now() - lastResumeFetch < RESUME_THROTTLE_MS) return
      lastResumeFetch = Date.now()
      // Данные с другого устройства могли засчитать день — перепланируем ещё раз.
      store
        .refresh()
        .then(() => scheduleDailyReminders())
        .catch(() => {})
      pairs.fetchPairs()
      friends.fetchFriends()
    })

    // Сеть вернулась — отправляем то, что сделано без неё (src/lib/outbox.js).
    window.addEventListener('online', () => store.flushOutbox().catch(() => {}))

    // Анти-скролл: баннер показывает нативная часть, а привычки, задачи и
    // рефлексии живут здесь. Держим снимок в актуальном виде: при любой их
    // смене, смене языка и при уходе в фон — мог наступить новый день.
    if (antiScrollSupported()) {
      watch(
        () => [store.habits, store.skippedHabits, store.tasks, store.reflections, locale.value],
        () => syncWakeSuggestion(store),
        { deep: true, immediate: true },
      )
      CapApp.addListener('pause', () => syncWakeSuggestion(store))
      // Баннеры нативная часть показывает без нас — журнал отправляем в events
      // при каждом возвращении в приложение.
      syncNotifiedLog()
      CapApp.addListener('resume', () => syncNotifiedLog())
    }

    // Часовой пояс — в профиль: по нему сервер шлёт «Итоги недели» в
    // воскресенье в 19:00 по местному времени.
    syncTimezone(session.user.id)

    // Remote push: инициализация и переход по тапу. Разрешение здесь НЕ
    // запрашиваем — только в конце онбординга и на экране «Друзья».
    initPush({
      onOpen: (data) => {
        // Возвращение: ведём сразу в таймер с уменьшенной длительностью, чтобы
        // от пуша до начала действия был один тап, без экрана выбора.
        if (data?.screen === 'reengage' && data.habit_id) {
          router.push({
            path: `/timer/${data.habit_id}`,
            query: { min: String(data.minutes || ''), re: String(data.push_id || '') },
          })
        } else if (data?.screen === 'friends') router.push('/friends')
        else if (data?.screen === 'pair') router.push('/habits')
        // «Итоги недели готовы» — воскресный пуш.
        else if (data?.screen === 'week') router.push('/week')
        // «Первое дело» для привычки-галочки: таймер не нужен, ведём на главную.
        else if (data?.screen === 'home') router.push('/')
        // Пинок в челлендже или кто-то вступил в мой челлендж.
        else if (data?.screen === 'challenge' && data.challenge_id) router.push(`/challenge/${data.challenge_id}`)
      },
    })

    // Подписка на подталкивания друзей: тост в приложении + локальный пуш.
    pairs.subscribeNudges(({ pairId, challengeId, habitId, habitName, fromName }) => {
      nudgeToast.value = { pairId, challengeId, habitId, habitName, fromName }
      notifyNudge(fromName, habitName)
    })

    // Приглашения в пару от друзей.
    pairs.subscribePairInvites(({ habitName, fromName }) => {
      const text = t('pairs.inviteText', { nick: fromName, habit: habitName })
      appToast.value = { text, to: '/habits' }
      notifyInfo(text)
    })

    // Друзья: запросы в друзья.
    friends.fetchFriends()
    friends.subscribeFriends(() => {
      const text = t('toast.friendRequest')
      appToast.value = { text, to: '/friends' }
      notifyInfo(text)
    })

    // Уведомления (и AI-уведомления на сегодня) — по свежим данным, когда
    // они загрузятся; экран их не ждёт.
    await store.ensureLoaded().catch(() => false)
    await refreshNotifications()

    // Сменили язык — уведомления, запланированные на старом, переписываем на
    // новом: утреннее, вечернее, напоминания о задачах и AI-уведомления.
    // Только если уведомления уже разрешены: смена языка не должна вызывать
    // системный запрос разрешения. Приветствие наставника на главной тоже
    // сгенерируется заново.
    watch(locale, async () => {
      store.aiGreetingDate = ''
      store.lastNotifGenDate = ''
      try {
        const { display } = await LocalNotifications.checkPermissions()
        if (display === 'granted') await refreshNotifications()
      } catch (e) {
        console.log('relocalize notifications error:', e)
      }
    })
  }
})

// Локальные уведомления: утреннее, вечернее и напоминания о задачах, плюс раз
// в день — AI-уведомления на сегодня.
async function refreshNotifications() {
  const store = useHabitsStore()
  const today = new Date().toISOString().split('T')[0]
  await setupNotifications()

  if (store.lastNotifGenDate !== today && store.onboarded) {
    try {
      const notifications = await generateNotifications()
      store.setCustomNotifications(notifications)
      store.lastNotifGenDate = today
      await setupNotifications()
    } catch (e) {
      console.log('AI notifs error:', e)
    }
  }
}
</script>

<style scoped>
.app {
  max-width: 430px;
  margin: 0 auto;
  min-height: 100vh;
  position: relative;
  background: var(--bg);
  padding-bottom: env(safe-area-inset-bottom);
}
</style>
