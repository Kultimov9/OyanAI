// Стенд для скриншотов: настоящие экраны приложения на демо-данных, без входа
// и без сети. Supabase подменяется заглушками, стор заполняется из demo.js.
//
//   /tools/store-shots/index.html?lang=ru&path=/week[&theme=light]
//
// Когда экран готов к съёмке, страница ставит window.__ready = true —
// его ждёт shoot.mjs.

import { createApp, h, computed, nextTick } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createMemoryHistory, RouterView, useRoute } from 'vue-router'
import { supabase } from '@/lib/supabase'
import { setLocale } from '@/i18n'
import { useHabitsStore } from '@/stores/habits'
import { usePairsStore } from '@/stores/pairs'
import { closedWeeks } from '@/lib/weekly'
import { setTheme, initTheme } from '@/composables/useTheme'
import BottomNav from '@/components/BottomNav.vue'
import StatusScrim from '@/components/StatusScrim.vue'
import HomeView from '@/views/HomeView.vue'
import TimerView from '@/views/TimerView.vue'
import HabitsView from '@/views/HabitsView.vue'
import TasksView from '@/views/TasksView.vue'
import AIView from '@/views/AIView.vue'
import ReflectionView from '@/views/ReflectionView.vue'
import ProfileView from '@/views/ProfileView.vue'
import WakeView from '@/views/WakeView.vue'
import WeekView from '@/views/WeekView.vue'
import FriendsView from '@/views/FriendsView.vue'
import AntiScrollView from '@/views/AntiScrollView.vue'
import BlockedView from '@/views/BlockedView.vue'
import OnboardingView from '@/views/OnboardingView.vue'
import AuthView from '@/views/AuthView.vue'
import { demoData, demoWakeWeeks, ME, FRIEND } from './demo'
import '@/style.css'

// Значки строки состояния — SVG, чтобы были чёткими на любом масштабе.
const STATUSBAR_ICONS = `
<svg width="18" height="12" viewBox="0 0 18 12" fill="currentColor"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5.5" width="3" height="6.5" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></svg>
<svg width="16" height="12" viewBox="0 0 16 12" fill="currentColor"><path d="M8 2.6c2.2 0 4.2.9 5.7 2.3l1.1-1.1A9.6 9.6 0 0 0 8 1 9.6 9.6 0 0 0 1.2 3.8l1.1 1.1A8 8 0 0 1 8 2.6Zm0 3.2c1.3 0 2.5.5 3.4 1.3l1.1-1.1A6.4 6.4 0 0 0 8 4.2c-1.7 0-3.3.7-4.5 1.8l1.1 1.1c.9-.8 2.1-1.3 3.4-1.3Zm0 3.2c-.5 0-.9.2-1.2.5L8 10.8l1.2-1.3A1.7 1.7 0 0 0 8 9Z"/></svg>
<svg width="27" height="13" viewBox="0 0 27 13"><rect x="0.5" y="0.5" width="23" height="12" rx="3.8" fill="none" stroke="currentColor" stroke-opacity=".4"/><rect x="2" y="2" width="20" height="9" rx="2.5" fill="currentColor"/><path d="M25 4.5v4c.8-.3 1.3-1.1 1.3-2s-.5-1.7-1.3-2Z" fill="currentColor" fill-opacity=".4"/></svg>`
const STATUSBAR = `<span class="sb-time">9:41</span><i class="sb-island"></i><span class="sb-icons">${STATUSBAR_ICONS}</span>`

const params = new URLSearchParams(location.search)
const lang = params.get('lang') || 'ru'
const path = params.get('path') || '/'

// ── Время: 9:41, как в строке состояния ──
// Приветствие на главной зависит от часа. Подменяем час только у «сейчас»:
// даты из истории и таймер считаются как обычно.
const realGetHours = Date.prototype.getHours
Date.prototype.getHours = function () {
  return Math.abs(this - Date.now()) < 60_000 ? 9 : realGetHours.call(this)
}

// ── Supabase: всё из заглушек ──
const user = { id: ME, email: 'demo@oyan.app' }
supabase.auth.getSession = async () => ({ data: { session: { user } }, error: null })
supabase.auth.getUser = async () => ({ data: { user }, error: null })

// Цепочка .from(...).select(...).eq(...) любой длины, которая в конце
// превращается в пустой ответ.
const EMPTY = { data: [], error: null }
function chain() {
  const done = Promise.resolve(EMPTY)
  const q = new Proxy(function () {}, {
    get(_, key) {
      if (key === 'then') return done.then.bind(done)
      if (key === 'catch') return done.catch.bind(done)
      if (key === 'finally') return done.finally.bind(done)
      return () => q
    },
    apply: () => q,
  })
  return q
}
supabase.from = () => chain()

const RPC = {
  weekly_wake_stats: () => demoWakeWeeks(closedWeeks()),
  get_pair_partners: () => [],
  get_friends: () => [
    { friendship_id: 'f1', other_id: FRIEND, username: 'aruzhan', avatar_url: null, status: 'accepted', direction: 'outgoing' },
    { friendship_id: 'f2', other_id: 'u3', username: 'timur', avatar_url: null, status: 'accepted', direction: 'incoming' },
    { friendship_id: 'f3', other_id: 'u4', username: 'aigerim', avatar_url: null, status: 'pending', direction: 'incoming' },
  ],
}
supabase.rpc = async (name) => ({ data: RPC[name]?.() ?? [], error: null })
supabase.channel = () => ({
  on() {
    return this
  },
  subscribe() {
    return this
  },
})
supabase.removeChannel = () => {}
Object.defineProperty(supabase, 'functions', {
  value: { invoke: async () => ({ data: null, error: new Error('demo') }) },
})

// ── Язык, платформа и тема ──
setLocale(lang)
document.documentElement.classList.add('platform-ios')
// Тема: и атрибут для CSS, и выбор в приложении (его показывает профиль).
setTheme(params.get('theme') || 'dark')
initTheme()

// ── Стор ──
const pinia = createPinia()
const app = createApp({
  setup() {
    const route = useRoute()
    const hideNav = computed(
      () =>
        ['/wake', '/week', '/profile', '/friends', '/antiscroll', '/blocked', '/onboarding', '/auth'].includes(route.path) ||
        route.path.startsWith('/timer'),
    )
    return () =>
      h('div', { class: 'app' }, [
        h(RouterView),
        h(StatusScrim),
        hideNav.value ? null : h(BottomNav),
        // Строка состояния iPhone: время, сеть, батарея.
        h('div', { class: 'statusbar', innerHTML: STATUSBAR }),
      ])
  },
})
app.use(pinia)

const data = demoData(lang)
const store = useHabitsStore()
const todayUtc = new Date().toISOString().split('T')[0]
Object.assign(store, {
  userId: ME,
  username: 'dana',
  onboarded: true,
  aiConsentAt: new Date().toISOString(),
  habits: data.habits,
  tasks: data.tasks,
  goals: data.goals,
  reflections: data.reflections,
  aiMessages: data.aiMessages,
  aiMessagesDate: todayUtc,
  // Приветствие наставника на главной уже получено сегодня — в сеть не идём.
  aiGreetingDate: todayUtc,
  aiGreetingDismissedDate: todayUtc,
  lastNotifGenDate: todayUtc,
})
// Загрузка и обновление из базы — не нужны: данные уже на месте.
store.ensureLoaded = async () => {}
store.refresh = async () => {}
store.fetchAll = async () => {}

// Перехват предлагает «Чтение»: остальное на сегодня уже сделано. Текст —
// всегда первый из шаблонов, а не случайный: так он не расходится с баннером
// на кадре.
if (path.startsWith('/wake')) {
  localStorage.removeItem('oyan-wake-template')
  // Прошлое предложение (Preferences в браузере живут в localStorage):
  // иначе на втором языке приложение не повторит «Чтение» и предложит задачу.
  Object.keys(localStorage)
    .filter((k) => k.startsWith('CapacitorStorage.'))
    .forEach((k) => localStorage.removeItem(k))
  Math.random = () => 0
  const today = data.habits[0].completedDates[0]
  store.habits = data.habits.map((h) =>
    h.id === 'h1'
      ? { ...h, completedDates: h.completedDates.filter((d) => d !== today) }
      : { ...h, completedDates: h.completedDates.includes(today) ? h.completedDates : [today, ...h.completedDates] },
  )
}

// Таймер «Чтения» идёт уже 1:48 из пяти минут — как после тапа по баннеру.
if (path.startsWith('/timer')) {
  store.activeTimer = { habitId: 'h1', startedAt: Date.now() - 108_000, elapsedBefore: 0, running: true }
}

const pairs = usePairsStore()
Object.assign(pairs, {
  userId: ME,
  pairs: data.pairs,
  partnerNames: { [FRIEND]: { username: data.friendName, avatar_url: null } },
})
pairs.fetchPairs = async () => {}
pairs.subscribeNudges = () => {}
pairs.subscribePairInvites = () => {}

const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/', component: HomeView },
    { path: '/timer/:id', component: TimerView },
    { path: '/habits', component: HabitsView },
    { path: '/tasks', component: TasksView },
    { path: '/ai', component: AIView },
    { path: '/reflection', component: ReflectionView },
    { path: '/profile', component: ProfileView },
    { path: '/wake', component: WakeView },
    { path: '/week', component: WeekView },
    { path: '/friends', component: FriendsView },
    { path: '/antiscroll', component: AntiScrollView },
    { path: '/blocked', component: BlockedView },
    { path: '/onboarding', component: OnboardingView },
    { path: '/auth', component: AuthView },
  ],
})
app.use(router)
router.push(path)

await router.isReady()
app.mount('#app')

// Готово, когда загружены шрифты, отработали запросы при открытии экрана и
// улеглись анимации появления.
await document.fonts.ready
await nextTick()
await new Promise((r) => setTimeout(r, 600))
// Переключить вкладку на экране (например, «Прогресс» в «Привычках»).
const click = params.get('click')
if (click) document.querySelector(click)?.click()
await new Promise((r) => setTimeout(r, Number(params.get('wait') || 1200)))
// Карточка недели в полном размере (1080×1920) — для отдельного кадра.
const card = document.querySelector('canvas.card')
if (card) window.__card = card.toDataURL('image/png')
window.__ready = true
