import { createRouter, createWebHistory } from 'vue-router'
import { useHabitsStore } from '../stores/habits'
import { useChallengesStore } from '../stores/challenges'
import { normalizeCode } from '../lib/challenges'
import { supabase } from '../lib/supabase'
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

router.beforeEach(async (to) => {
  const store = useHabitsStore()

  const {
    data: { session },
  } = await supabase.auth.getSession()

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

  // Данные должны быть загружены из Supabase до решения об онбординге, иначе
  // после переустановки (пустой localStorage) onboarded=false уведёт на онбординг
  // ещё до загрузки реальных данных аккаунта.
  if (session) {
    // Экран перехвата должен появиться сразу, пока человек не ушёл в ленту.
    // Если данные уже есть на телефоне, сеть не ждём — свежие подтянутся фоном.
    if (to.path === '/wake' && store.habits.length) {
      store.ensureLoaded().catch(() => {})
      return
    }

    await store.ensureLoaded()

    const needsOnboarding = store.habits.length === 0 && !store.onboarded
    if (needsOnboarding && to.path !== '/onboarding') {
      rememberInvite(to)
      return '/onboarding'
    }

    // Идёт таймер привычки — вкладка «Привычки» возвращает к текущему таймеру,
    // а не к списку. Только для сегодняшнего запущенного (не на паузе) таймера.
    if (to.path === '/habits') {
      const t = store.activeTimer
      if (t?.running && new Date(t.startedAt).toDateString() === new Date().toDateString()) {
        return `/timer/${t.habitId}`
      }
    }
  }
})

export default router
