import { createRouter, createWebHistory, START_LOCATION } from 'vue-router'
import { useHabitsStore } from '../stores/habits'
import { useChallengesStore } from '../stores/challenges'
import { normalizeCode } from '../lib/challenges'
import { storedSession } from '../lib/supabase'
import { withTimeout } from '../lib/net'
import { bootStage } from '../lib/boot'
import { RESTORE_MAX_MS } from '../lib/flywheel'
import HomeView from '../views/HomeView.vue'
import TimerView from '../views/TimerView.vue'
import HabitsView from '../views/HabitsView.vue'
import ReflectionView from '../views/ReflectionView.vue'
import DayStoryView from '../views/DayStoryView.vue'
import OnboardingView from '../views/OnboardingView.vue'
import FirstRunView from '../views/FirstRunView.vue'
import TasksView from '../views/TasksView.vue'
import AIView from '../views/AIView.vue'
import AuthView from '../views/AuthView.vue'
import ProfileView from '../views/ProfileView.vue'
import FriendsView from '../views/FriendsView.vue'
import FriendProfileView from '../views/FriendProfileView.vue'
import BlockedView from '../views/BlockedView.vue'
import WakeView from '../views/WakeView.vue'
import AntiScrollView from '../views/AntiScrollView.vue'
import WeekView from '../views/WeekView.vue'
import ChallengeView from '../views/ChallengeView.vue'
import ChallengeCreateView from '../views/ChallengeCreateView.vue'
import ChallengeJoinView from '../views/ChallengeJoinView.vue'

const routes = [
  { path: '/', component: HomeView },
  { path: '/timer/:id', component: TimerView },
  { path: '/habits', component: HabitsView },
  { path: '/reflection', component: ReflectionView },
  { path: '/reflection/story/:day', component: DayStoryView },
  { path: '/onboarding', component: OnboardingView },
  { path: '/first-run', component: FirstRunView },
  { path: '/tasks', component: TasksView },
  { path: '/ai', component: AIView },
  { path: '/auth', component: AuthView },
  { path: '/profile', component: ProfileView },
  { path: '/friends', component: FriendsView },
  { path: '/friend/:id', component: FriendProfileView },
  { path: '/blocked', component: BlockedView },
  { path: '/wake', component: WakeView },
  { path: '/antiscroll', component: AntiScrollView },
  { path: '/week', component: WeekView },
  // Групповые челленджи. /c/:code — приглашение (тот же путь, что на лендинге).
  { path: '/challenge/new', component: ChallengeCreateView },
  { path: '/challenge/:id', component: ChallengeView },
  { path: '/c', component: ChallengeJoinView },
  { path: '/c/:code', component: ChallengeJoinView },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
})

// Приглашение в челлендж, которое сейчас не открыть (нет входа или впереди
// онбординг): запоминаем код — превью откроется сразу после входа,
// регистрации или онбординга (см. challenges.pendingPath).
function rememberInvite(to) {
  const m = to.path.match(/^\/c\/([^/]+)/)
  const code = m ? normalizeCode(decodeURIComponent(m[1])) : ''
  if (code) useChallengesStore().savePendingCode(code)
}

// Без данных на телефоне (первый вход, переустановка) ждём загрузку, но не
// дольше этого: дальше — экран как есть, данные подтянутся сами.
const COLD_LOAD_WAIT_MS = 5000

// Экраны, которые существуют только внутри одного действия. После перезапуска
// приложения или перезагрузки WebView их не открываем по адресу: таймер
// восстанавливается из сохранённого состояния, остальные — на главную.
const TRANSIENT = ['/wake', '/first-run']

const isToday = (ms) => new Date(ms).toDateString() === new Date().toDateString()

// Таймер, который можно продолжить или закрыть: не старше двух суток
// (закончившийся вчера экран таймера переспросит), привычка есть в кэше.
function savedTimer(store) {
  const t = store.activeTimer
  const began = t?.firstAt || t?.startedAt
  if (!t?.habitId || !began || Date.now() - began > RESTORE_MAX_MS) return null
  return store.habits.some((h) => h.id === t.habitId) ? t : null
}

// Первая навигация после старта или перезагрузки WebView.
function firstRoute(to, store) {
  const timer = savedTimer(store)
  const timerRoute = timer && { path: `/timer/${timer.habitId}`, query: timer.query || {} }
  if (to.path.startsWith('/timer/')) {
    if (timer && to.path === `/timer/${timer.habitId}`) return
    return '/'
  }
  if (TRANSIENT.includes(to.path)) return timerRoute || '/'
  // Холодный старт на главную, а таймер шёл — к таймеру (пауза — нет:
  // её человек поставил сам и вернётся, когда захочет).
  if (to.path === '/' && timer?.running) return timerRoute
}

router.beforeEach(async (to, from) => {
  const store = useHabitsStore()

  // Сессия — с устройства, без сети. Просроченный токен обновится в фоне;
  // если обновить нельзя (сессию отозвали), App.vue получит SIGNED_OUT и
  // отправит на вход. Раньше здесь ждали auth.getSession(), а оно при
  // просроченном токене ходит в сеть с повторами — экран оставался пустым.
  const session = storedSession()
  bootStage('auth_ready')

  if (!session && to.path !== '/auth') {
    rememberInvite(to)
    // Перехват открыт без входа: после авторизации вернём на тот же экран
    // с тем же приложением, иначе смысл перехвата теряется.
    if (to.path === '/wake') return { path: '/auth', query: { redirect: to.fullPath } }
    return '/auth'
  }

  if (session && to.path === '/auth') {
    return '/'
  }

  if (session) {
    // Данные этого аккаунта уже на телефоне — показываем сразу, свежие
    // подтянутся в фоне. Иначе ждём загрузку: без неё после переустановки
    // onboarded=false увёл бы на онбординг ещё до загрузки данных аккаунта.
    if (store.hasCacheFor(session.user.id)) {
      store.ensureLoaded().catch(() => {})
    } else {
      const loaded = await withTimeout(
        store.ensureLoaded().catch(() => false),
        COLD_LOAD_WAIT_MS,
        false,
      )
      // Не загрузилось (нет сети) — об онбординге судить не по чему.
      if (!loaded) return from === START_LOCATION ? firstRoute(to, store) : undefined
    }

    const needsOnboarding = store.habits.length === 0 && !store.onboarded
    if (needsOnboarding && to.path !== '/onboarding') {
      rememberInvite(to)
      return '/onboarding'
    }

    if (from === START_LOCATION) {
      const redirect = firstRoute(to, store)
      if (redirect) return redirect
    }

    // Идёт таймер привычки — вкладка «Привычки» возвращает к текущему таймеру,
    // а не к списку. Только для сегодняшнего запущенного (не на паузе) таймера.
    if (to.path === '/habits') {
      const t = store.activeTimer
      if (t?.running && isToday(t.startedAt)) {
        return { path: `/timer/${t.habitId}`, query: t.query || {} }
      }
    }
  }
})

export default router
