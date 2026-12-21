import { defineStore } from 'pinia'
import { supabase, storedSession } from '../lib/supabase'
import { isNetworkError } from '../lib/net'
import { readOutbox, enqueue, removeFromOutbox, applyPending, clearOutbox } from '../lib/outbox'
import { statusPill } from '../composables/uiState'
import { logEvent } from '../composables/useAnalytics'
import { t, syncProfileLocale } from '../i18n'
import { useFriendsStore } from './friends'
import { usePairsStore } from './pairs'
import { localDay, dayDiff, addDays } from '../lib/dates'
import { userDiscipline, WINDOW_DAYS } from '../lib/discipline'
import { normalizeObstacles } from '../lib/reflection'

// Кэш промиса загрузки данных. Живёт вне state, поэтому не персистится и не
// сериализуется. Гарантирует, что fetchAll() выполнится один раз, а параллельные
// вызовы (router guard + App.vue) переиспользуют один и тот же промис.
let loadPromise = null

// Промис текущего обновления. В отличие от loadPromise сбрасывается сразу после
// завершения: нужен только чтобы схлопнуть параллельные refresh() (переход между
// экранами + возврат из фона), а не чтобы кэшировать результат навсегда.
let refreshPromise = null

// Текущая отправка очереди изменений без сети (src/lib/outbox.js).
let flushPromise = null
// Сообщение «сохраним, когда появится интернет» — не чаще раза в полминуты.
let queuedNoticeAt = 0

// Итог дня: обновить запись за этот день или создать. Возвращает ответ
// Supabase ({ error, status }) — по нему решают, ставить ли в очередь.
async function writeReflection(userId, data) {
  const found = await supabase
    .from('reflections')
    .select('id')
    .eq('user_id', userId)
    .eq('date', data.date)
    .maybeSingle()
  if (found.error) return found
  const values = { mood: data.mood, obstacles: data.obstacles, note: data.note }
  if (found.data) return supabase.from('reflections').update(values).eq('id', found.data.id)
  return supabase.from('reflections').insert({ user_id: userId, date: data.date, ...values })
}

// Одно изменение из очереди. Задача — upsert: если прошлая попытка дошла до
// базы, а ответ потерялся, повтор не упадёт на дубликате.
function sendOp(op, userId) {
  if (op.kind === 'reflection') return writeReflection(userId, op.values)
  if (op.kind === 'insert') {
    return supabase.from(op.table).upsert({ id: op.id, user_id: userId, ...op.values })
  }
  return supabase.from(op.table).update(op.values).eq('id', op.id)
}

export const useHabitsStore = defineStore('habits', {
  state: () => ({
    userId: null,
    email: null,
    // Час, в который пользователь обычно активен. Считается на сервере раз в
    // неделю; null — данных мало, работают дефолтные времена напоминаний.
    activeHour: null,
    // Согласие на передачу данных в Anthropic (App Store 5.1.1(i)/5.1.2(i)).
    // Источник истины — profiles.ai_consent_at, здесь зеркало для проверок.
    aiConsentAt: null,
    username: null,
    avatarUrl: null,
    // Регистрация (profiles.created_at): с неё начинается окно дисциплины.
    signupAt: null,
    habits: [],
    tasks: [],
    goals: [],
    reflections: [],
    onboarded: false,
    notifications: {
      morningHour: 9,
      eveningHour: 21,
    },
    customNotifications: [],
    lastNotifGenDate: '',
    aiMessages: [],
    aiMessagesDate: '',
    aiGreeting: '',
    aiGreetingDate: '',
    aiGreetingDismissedDate: '',
    aiGreetingHabitId: null,
    // Ключ кэша приветствия: версия промпта, язык, день и состояние главного
    // блока. Сменилось что-то из этого — текст генерируется заново.
    aiGreetingKey: '',
    eveningReminderHabit: '',
    // Активный таймер привычки: { habitId, startedAt, elapsedBefore, running }.
    // Живёт в сторе, чтобы случайный переход на другую вкладку не сбрасывал время.
    activeTimer: null,
    // Пропущенные сегодня привычки: { [habitId]: 'YYYY-MM-DD' }. Такую привычку
    // «Начать прямо сейчас» больше не предлагает сегодня.
    skippedHabits: {},
  }),

  getters: {
    todayCompleted: (state) => {
      const today = new Date().toISOString().split('T')[0]
      return state.habits.filter((h) => h.completedDates.includes(today))
    },
    todayPending: (state) => {
      const today = new Date().toISOString().split('T')[0]
      return state.habits.filter((h) => !h.completedDates.includes(today))
    },
    // Привычки, которые «Начать прямо сейчас» может открыть: не выполнены и не
    // пропущены сегодня. Первая из них — следующая на очереди.
    todayStartable: (state) => {
      const today = new Date().toISOString().split('T')[0]
      return state.habits.filter(
        (h) => !h.completedDates.includes(today) && state.skippedHabits[h.id] !== today,
      )
    },
    // Задачи на сегодня: запланированные на сегодня и невыполненные прошлых дней
    // (они висят, пока их не сделают), плюс сделанные сегодня. Дни — местные.
    todayTasks: (state) => {
      const today = localDay()
      return state.tasks.filter((t) => (t.done ? t.date === today : t.date <= today))
    },
    // Запланированные на будущие дни — ближайшие сверху.
    plannedTasks: (state) => {
      const today = localDay()
      return state.tasks
        .filter((t) => !t.done && t.date > today)
        .sort((a, b) =>
          a.date === b.date
            ? (a.remindTime || '').localeCompare(b.remindTime || '')
            : a.date.localeCompare(b.date),
        )
    },
    // Дисциплина за 30 дней: засчитанные дни (привычка или задача), процент,
    // ячейки для полосы. Правило — supabase/functions/_shared/discipline.ts.
    discipline: (state) => userDiscipline(state),
    // Общий счётчик для бейджей: входящие заявки в друзья + приглашения в пары.
    // Сторы подключаются внутри геттера — на верхнем уровне это дало бы цикл
    // импортов (pairs/friends сами дёргают habits при выходе из аккаунта).
    pendingCount() {
      return useFriendsStore().incomingCount + usePairsStore().pendingInvites.length
    },
  },

  actions: {
    // === Загрузка всех данных пользователя ===
    // true — данные загружены; false — нет сессии или сети: тогда всё, что
    // на устройстве, остаётся как было (кэш не затирается пустыми списками).
    async fetchAll() {
      // Пользователь — из сессии на устройстве. auth.getUser() — это запрос в
      // сеть, а без ответа на него старт приложения стоял на пустом экране.
      // Подлинность токена всё равно проверяет база на каждом запросе ниже.
      const user = storedSession()?.user
      if (!user) return false
      this.userId = user.id

      // Сначала — то, что ждало сети: иначе свежая загрузка вернула бы старое.
      await this.flushOutbox()

      const results = await Promise.all([
        supabase.from('habits').select('*').eq('user_id', user.id),
        supabase.from('tasks').select('*').eq('user_id', user.id),
        supabase.from('goals').select('*').eq('user_id', user.id),
        supabase.from('reflections').select('*').eq('user_id', user.id),
        supabase.from('profiles').select('*').eq('id', user.id).maybeSingle(),
      ])
      const failed = results.find((r) => r.error)
      if (failed) {
        console.log('fetchAll error:', failed.error)
        return false
      }
      const [habitsRes, tasksRes, goalsRes, reflectionsRes, profileRes] = results

      const habits = (habitsRes.data || []).map((h) => ({
        id: h.id,
        name: h.name,
        emoji: h.emoji,
        duration: h.duration,
        streak: h.streak,
        completedDates: h.completed_dates || [],
        isPublic: h.is_public || false,
        // Где привычку можно выполнить: 'anywhere' | 'home'.
        context: h.context || 'anywhere',
        // Привычка группового челленджа: название и длительность задаёт он.
        challengeId: h.challenge_id || null,
      }))
      const tasks = (tasksRes.data || []).map((t) => ({
        id: t.id,
        text: t.text,
        done: t.done,
        date: t.date,
        // time из Postgres приходит как 'HH:MM:SS'
        remindTime: t.remind_time ? t.remind_time.slice(0, 5) : null,
      }))
      this.goals = (goalsRes.data || []).map((g) => ({
        id: g.id,
        title: g.title,
        deadline: g.deadline,
        steps: g.steps || [],
      }))
      const reflections = (reflectionsRes.data || []).map((r) => ({
        date: r.date,
        mood: r.mood,
        // Ключи (no_time, phone…); строки от старых версий тоже переводятся.
        obstacles: normalizeObstacles(r.obstacles),
        note: r.note,
      }))
      // Изменения, которые ещё не дошли до базы, — поверх загруженного.
      applyPending({ habits, tasks, reflections })
      this.habits = habits
      this.tasks = tasks
      this.reflections = reflections
      this.onboarded = profileRes.data?.onboarded || false
      this.username = profileRes.data?.username || null
      this.avatarUrl = profileRes.data?.avatar_url || null
      this.signupAt = profileRes.data?.created_at || null
      this.email = user.email || null
      // Язык сверяем с профилем: выбранный на другом устройстве применится
      // здесь, а язык интерфейса уйдёт в профиль — на нём сервер пишет пуши.
      // Профиль не загрузился — ничего не трогаем.
      if (profileRes.data) syncProfileLocale(profileRes.data.lang, user.id)
      this.activeHour = profileRes.data?.active_hour ?? null
      this.aiConsentAt = profileRes.data?.ai_consent_at ?? null

      // Парные привычки — грузим отдельным стором, не блокируя роутинг.
      import('./pairs')
        .then(({ usePairsStore }) => usePairsStore().fetchPairs())
        .catch((e) => console.log('fetchPairs error:', e))

      // Сохраняем почту в profiles для идентификации юзеров в админке.
      // Fire-and-forget, только если ещё не записана или изменилась.
      if (user.email && profileRes.data?.email !== user.email) {
        supabase
          .from('profiles')
          .upsert({ id: user.id, email: user.email })
          .then(({ error }) => {
            if (error) console.log('profile email upsert error:', error)
          })
      }
      return true
    },

    // Есть ли на устройстве данные этого пользователя, чтобы сразу показать
    // экран, не дожидаясь сети.
    hasCacheFor(userId) {
      return Boolean(userId) && this.userId === userId && (this.onboarded || this.habits.length > 0)
    },

    // Отправить то, что ждало сети. Сетевая ошибка — остановиться и ждать
    // следующего раза; другая ошибка (данные не приняты) — выбросить
    // изменение, иначе оно повторялось бы вечно.
    async flushOutbox() {
      if (flushPromise) return flushPromise
      if (!this.userId || !readOutbox().length) return
      flushPromise = (async () => {
        for (const op of readOutbox()) {
          const res = await sendOp(op, this.userId)
          if (!res.error) {
            removeFromOutbox(op.key)
            continue
          }
          if (isNetworkError(res.error, res.status)) break
          console.error('outbox: dropped', op.key, res.error)
          removeFromOutbox(op.key)
        }
      })().finally(() => {
        flushPromise = null
      })
      return flushPromise
    },

    // Записать изменение в базу, а без сети — поставить в очередь и сказать
    // об этом. Если по этому объекту что-то уже ждёт в очереди, пишем туда
    // же: прямая запись обогнала бы ждущую, и та потом затёрла бы новое.
    // silent — без плашки (служебные записи, о которых человек не знает).
    async writeOrQueue(op, write, { silent = false } = {}) {
      if (readOutbox().some((o) => o.key === op.key)) {
        enqueue(op)
        this.flushOutbox()
        return { queued: true }
      }
      const res = await write()
      if (res.error && isNetworkError(res.error, res.status)) {
        enqueue(op)
        if (!silent && Date.now() - queuedNoticeAt > 30_000) {
          queuedNoticeAt = Date.now()
          statusPill.value = { text: t('common.savedOffline'), tone: 'bad' }
        }
        return { queued: true }
      }
      return res
    },

    // Загружает данные из Supabase один раз за сессию. Используется роутером и
    // App.vue, чтобы решение о редиректе принималось только после загрузки.
    // force=true сбрасывает кэш (например, после входа под другим аккаунтом).
    // Неудачная загрузка (нет сети) не запоминается: следующий вызов
    // попробует снова, а не вернёт навсегда зависший или пустой результат.
    async ensureLoaded(force = false) {
      if (force) loadPromise = null
      if (!loadPromise) {
        loadPromise = this.fetchAll().then(
          (ok) => {
            if (!ok) loadPromise = null
            return ok
          },
          (e) => {
            loadPromise = null
            throw e
          },
        )
      }
      return loadPromise
    },

    // Перезагрузка данных при входе на экран и возврате из фона. В отличие от
    // ensureLoaded кэш не используется — данные могли измениться на другом
    // устройстве. Параллельные вызовы схлопываются в один запрос.
    async refresh() {
      if (refreshPromise) return refreshPromise
      refreshPromise = this.fetchAll().finally(() => {
        refreshPromise = null
      })
      return refreshPromise
    },

    async logout() {
      // Снимаем Realtime-подписки (подталкивания, приглашения в пару, друзья).
      import('./pairs')
        .then(({ usePairsStore }) => {
          const p = usePairsStore()
          p.unsubscribeNudges()
          p.unsubscribePairInvites()
        })
        .catch(() => {})
      import('./friends')
        .then(({ useFriendsStore }) => useFriendsStore().unsubscribeFriends())
        .catch(() => {})
      import('./challenges')
        .then(({ useChallengesStore }) => useChallengesStore().$reset())
        .catch(() => {})
      // Снимаем подписку на пуши до signOut: удаление строки в device_tokens
      // идёт под RLS и требует ещё живой сессии.
      try {
        const { removePushToken } = await import('../composables/usePush')
        await removePushToken()
      } catch (e) {
        console.log('removePushToken error:', e)
      }
      await supabase.auth.signOut()
      loadPromise = null
      clearOutbox()
      this.userId = null
      this.email = null
      this.username = null
      this.avatarUrl = null
      this.signupAt = null
      this.habits = []
      this.tasks = []
      this.goals = []
      this.reflections = []
      this.onboarded = false
      this.aiConsentAt = null
    },

    // Согласие на отправку данных в Anthropic. Храним в профиле, а не только
    // локально: иначе на втором устройстве или после переустановки данные
    // ушли бы без спроса.
    async setAiConsent(granted) {
      const at = granted ? new Date().toISOString() : null
      const { error } = await supabase
        .from('profiles')
        .upsert({ id: this.userId, ai_consent_at: at })
      if (error) {
        console.error('setAiConsent error:', error)
        return { ok: false, error: error.message }
      }
      this.aiConsentAt = at
      logEvent(granted ? 'ai_consent_granted' : 'ai_consent_revoked', {})
      return { ok: true }
    },

    // Удаление аккаунта (требование App Store 5.1.1(v)).
    // Данные сносит Edge Function под service_role: клиенту такие права не дать,
    // а auth.admin.deleteUser иначе недоступен. Кого удалять, функция берёт из
    // токена, поэтому id отсюда не передаём.
    async deleteAccount() {
      const { data, error } = await supabase.functions.invoke('delete-account', { body: {} })
      if (error) {
        console.error('deleteAccount error:', error)
        return { ok: false, error: error.message || t('profile.deleteFailed') }
      }
      if (!data?.ok) {
        return { ok: false, error: data?.error || t('profile.deleteFailed') }
      }
      // Аккаунта уже нет, но локальное состояние и сохранённая сессия остались —
      // переиспользуем обычный выход, чтобы почистить всё то же самое.
      await this.logout()
      return { ok: true }
    },

    // === Профиль ===
    // Валидация: 3-20 символов, только a-z, 0-9, _, приводим к lowercase.
    async updateUsername(name) {
      const clean = (name || '').trim().toLowerCase()
      if (!/^[a-z0-9_]{3,20}$/.test(clean)) {
        return { ok: false, error: t('profile.nicknameHint') }
      }
      const { error } = await supabase.from('profiles').upsert({ id: this.userId, username: clean })
      if (error) {
        if (error.code === '23505') return { ok: false, error: t('profile.nicknameTaken') }
        return { ok: false, error: error.message || t('profile.saveFailed') }
      }
      this.username = clean
      logEvent('username_updated', {})
      return { ok: true }
    },

    // Загружает аватар: ресайз до 512 jpeg → bucket avatars/{uid}/avatar.jpg (upsert).
    async uploadAvatar(dataUrl) {
      try {
        const { resizeToJpegBlob } = await import('../composables/image')
        const blob = await resizeToJpegBlob(dataUrl, 512, 0.8)
        const path = `${this.userId}/avatar.jpg`
        const { error: upErr } = await supabase.storage
          .from('avatars')
          .upload(path, blob, { upsert: true, contentType: 'image/jpeg' })
        if (upErr) return { ok: false, error: upErr.message || t('profile.uploadFailed') }

        const { data } = supabase.storage.from('avatars').getPublicUrl(path)
        // cache-buster ?t — иначе iOS покажет старую закэшированную картинку.
        const url = `${data.publicUrl}?t=${Date.now()}`
        await supabase.from('profiles').upsert({ id: this.userId, avatar_url: url })
        this.avatarUrl = url
        logEvent('avatar_updated', {})
        return { ok: true }
      } catch (e) {
        return { ok: false, error: e.message || t('profile.uploadFailed') }
      }
    },

    // === Привычки ===
    async addHabit(name, emoji, duration, isPublic = false, context = 'anywhere') {
      const id = crypto.randomUUID()
      this.habits.push({
        id,
        name,
        emoji,
        duration,
        streak: 0,
        completedDates: [],
        isPublic,
        context,
      })
      logEvent('habit_created', { id, name, context })
      const { error } = await supabase.from('habits').insert({
        id,
        user_id: this.userId,
        name,
        emoji,
        duration,
        streak: 0,
        completed_dates: [],
        is_public: isPublic,
        // Значение по умолчанию ставит база: так привычка сохранится и там,
        // где колонку context ещё не добавили.
        ...(context !== 'anywhere' ? { context } : {}),
      })
      if (error) console.error('addHabit error:', error)
      return id
    },

    // day — какой день засчитать (по умолчанию сегодня). Прошлый день — только
    // для таймера, который закончился, пока приложение было закрыто.
    async completeHabit(id, day = null) {
      const today = day || new Date().toISOString().split('T')[0]
      const habit = this.habits.find((h) => h.id === id)
      if (habit && !habit.completedDates.includes(today)) {
        habit.completedDates.push(today)
        habit.streak += 1
        logEvent('habit_completed', { id, name: habit.name })

        // Привычка сделана — сегодняшние пуши о ней больше не нужны.
        // Динамический импорт, чтобы не создавать циклическую зависимость.
        import('../composables/useNotifications')
          .then(({ cancelNotificationsForHabit }) => cancelNotificationsForHabit(habit.name))
          .catch((e) => console.log('cancel notifications error:', e))

        // День засчитан — перепланируем утро и вечер: сегодняшнее вечернее
        // больше не нужно, завтрашнее — обычный вариант, а не «дважды».
        this.rescheduleDailyReminders()

        // Если привычку выполнили вскоре после открытия пуша — засчитываем это
        // пушу. Метрика показывает, какие уведомления реально приводят к делу.
        import('../composables/usePush')
          .then(({ notePushLedToCompletion }) => notePushLedToCompletion())
          .catch(() => {})

        const values = { completed_dates: [...habit.completedDates], streak: habit.streak }
        const res = await this.writeOrQueue({ key: `habit:${id}`, table: 'habits', kind: 'update', id, values }, () =>
          supabase.from('habits').update(values).eq('id', id),
        )
        if (res.error) console.error('completeHabit error:', res.error)

        // Привычка челленджа: чекин уже записал триггер в базе — обновляем
        // «сегодня сделали» и ловим первую отметку после вступления.
        if (habit.challengeId && !res.error && !res.queued) {
          import('./challenges')
            .then(({ useChallengesStore }) => useChallengesStore().onHabitCompleted(habit, today))
            .catch(() => {})
        }
      }
    },

    // Сессия таймера (supabase/habit_sessions.sql): kind 'insert' при старте,
    // 'update' в конце. Без сети — в очередь; пока таблицы нет на сервере,
    // ошибка просто пишется в консоль.
    async saveSession(id, kind, values) {
      if (!id || !this.userId) return
      const op = { key: `session:${id}`, table: 'habit_sessions', kind, id, values }
      const res = await this.writeOrQueue(
        op,
        () =>
          kind === 'insert'
            ? supabase.from('habit_sessions').upsert({ id, user_id: this.userId, ...values })
            : supabase.from('habit_sessions').update(values).eq('id', id),
        { silent: true },
      )
      if (res.error) console.log('saveSession error:', res.error.message)
    },

    // Пометить привычку пропущенной на сегодня (кнопка «Пропустить сегодня»).
    skipHabitToday(id) {
      const today = new Date().toISOString().split('T')[0]
      this.skippedHabits = { ...this.skippedHabits, [id]: today }
    },

    async removeHabit(id) {
      const removed = this.habits.find((h) => h.id === id)
      this.habits = this.habits.filter((h) => h.id !== id)
      this.dropNotificationsAbout({ habitId: id, name: removed?.name })
      logEvent('habit_deleted', { id, name: removed?.name })
      const { error } = await supabase.from('habits').delete().eq('id', id)
      if (error) console.error('removeHabit error:', error)
    },

    // Видна ли привычка друзьям. Оптимистично переключаем локально, при ошибке
    // возвращаем как было — иначе иконка соврёт про реальную приватность.
    async setHabitVisibility(id, isPublic) {
      const habit = this.habits.find((h) => h.id === id)
      if (!habit) return { ok: false }
      const before = habit.isPublic
      habit.isPublic = isPublic
      logEvent('habit_visibility_changed', { habit_id: id, is_public: isPublic })

      const { error } = await supabase
        .from('habits')
        .update({ is_public: isPublic })
        .eq('id', id)

      if (error) {
        habit.isPublic = before
        console.error('setHabitVisibility error:', error)
        return { ok: false, error: error.message }
      }
      return { ok: true }
    },

    // Где привычку можно выполнить ('anywhere' | 'home'). От этого зависит,
    // предложит ли её анти-скролл. Оптимистично, с откатом при ошибке.
    async setHabitContext(id, context) {
      const habit = this.habits.find((h) => h.id === id)
      if (!habit) return { ok: false }
      const before = habit.context
      habit.context = context
      logEvent('habit_context_changed', { habit_id: id, context })

      const { error } = await supabase.from('habits').update({ context }).eq('id', id)

      if (error) {
        habit.context = before
        console.error('setHabitContext error:', error)
        return { ok: false, error: error.message }
      }
      return { ok: true }
    },

    // Убирает запланированные AI-уведомления о предмете, который только что
    // удалили. Без этого пуш придёт по расписанию: уведомления планируются с
    // repeats: true и живут до следующего запуска приложения.
    dropNotificationsAbout({ habitId = null, goalId = null, name = null }) {
      const norm = (v) => String(v || '').toLowerCase().trim()
      const isAbout = (n) =>
        (habitId && (n.habitId === habitId || (!n.habitId && norm(n.habit) === norm(name)))) ||
        (goalId && (n.goalId === goalId || (!n.goalId && norm(n.goal) === norm(name))))

      const doomed = this.customNotifications.filter(isAbout)
      if (!doomed.length) return
      this.customNotifications = this.customNotifications.filter((n) => !isAbout(n))

      import('../composables/useNotifications')
        .then(({ cancelNotificationIds }) => cancelNotificationIds(doomed.map((n) => n.id)))
        .catch((e) => console.log('cancel notifications error:', e))
    },

    // === Задачи ===
    // date — день, на который задача запланирована (по умолчанию сегодня).
    // remindTime — 'HH:MM', когда напомнить в этот день; null — без напоминания.
    async addTask(text, { date = localDay(), remindTime = null } = {}) {
      const id = crypto.randomUUID()
      this.tasks.push({ id, text, done: false, date, remindTime })
      logEvent('task_created', {
        id,
        planned_days: dayDiff(date, localDay()),
        remind: Boolean(remindTime),
      })
      if (remindTime) this.rescheduleTaskReminders()
      const values = {
        text,
        done: false,
        date,
        // Поле только при напоминании: обычные задачи сохраняются и там, где
        // колонку remind_time ещё не добавили.
        ...(remindTime ? { remind_time: remindTime } : {}),
      }
      const res = await this.writeOrQueue({ key: `task:${id}`, table: 'tasks', kind: 'insert', id, values }, () =>
        supabase.from('tasks').insert({ id, user_id: this.userId, ...values }),
      )
      if (res.error) console.error('addTask error:', res.error)
    },

    async toggleTask(id) {
      const task = this.tasks.find((t) => t.id === id)
      if (task) {
        task.done = !task.done
        const patch = { done: task.done }
        if (task.done) {
          logEvent('task_done', { id })
          // Сделанная задача относится к дню, когда её сделали: так
          // просроченная или запланированная наперёд попадает в «Готово»
          // сегодня, а завтра уходит из списка.
          const today = localDay()
          if (task.date !== today) {
            task.date = today
            patch.date = today
          }
        }
        // Выполненная задача тоже засчитывает день (и снятая — может «отменить»).
        this.rescheduleDailyReminders()
        if (task.remindTime) this.rescheduleTaskReminders()
        const res = await this.writeOrQueue({ key: `task:${id}`, table: 'tasks', kind: 'update', id, values: patch }, () =>
          supabase.from('tasks').update(patch).eq('id', id),
        )
        if (res.error) console.error('toggleTask error:', res.error)
      }
    },

    async removeTask(id) {
      const removed = this.tasks.find((t) => t.id === id)
      this.tasks = this.tasks.filter((t) => t.id !== id)
      if (removed?.remindTime) this.rescheduleTaskReminders()
      const { error } = await supabase.from('tasks').delete().eq('id', id)
      if (error) console.error('removeTask error:', error)
    },

    // Сделанные в прошлые дни задачи больше не показываются — убираем из
    // локального состояния старые, чтобы оно не разрасталось. Сделанные за
    // окно дисциплины (30 дней) оставляем: они засчитывают дни. Невыполненные
    // не трогаем: дата у них остаётся той, на которую их планировали.
    clearOldTasks() {
      const from = addDays(localDay(), -(WINDOW_DAYS + 1))
      this.tasks = this.tasks.filter((t) => !t.done || t.date >= from)
    },

    // Напоминания по задачам планируются на устройстве. Динамический импорт —
    // useNotifications сам импортирует этот стор.
    // Утреннее и вечернее напоминания зависят от того, засчитан ли день.
    rescheduleDailyReminders() {
      import('../composables/useNotifications')
        .then(({ scheduleDailyReminders }) => scheduleDailyReminders())
        .catch((e) => console.log('daily reminders error:', e))
    },

    rescheduleTaskReminders() {
      import('../composables/useNotifications')
        .then(({ scheduleTaskReminders }) => scheduleTaskReminders())
        .catch((e) => console.log('task reminders error:', e))
    },

    // === Цели ===
    async addGoal(title, deadline) {
      const id = crypto.randomUUID()
      this.goals.push({ id, title, deadline, steps: [] })
      const { error } = await supabase.from('goals').insert({
        id,
        user_id: this.userId,
        title,
        deadline,
        steps: [],
      })
      if (error) console.error('addGoal error:', error)
    },

    async removeGoal(id) {
      const removed = this.goals.find((g) => g.id === id)
      this.goals = this.goals.filter((g) => g.id !== id)
      this.dropNotificationsAbout({ goalId: id, name: removed?.title })
      const { error } = await supabase.from('goals').delete().eq('id', id)
      if (error) console.error('removeGoal error:', error)
    },

    async addStep(goalId, text) {
      const goal = this.goals.find((g) => g.id === goalId)
      if (!goal) return
      goal.steps.push({ id: Date.now(), text, done: false })
      const { error } = await supabase.from('goals').update({ steps: goal.steps }).eq('id', goalId)
      if (error) console.error('addStep error:', error)
    },

    async toggleStep(goalId, stepId) {
      const goal = this.goals.find((g) => g.id === goalId)
      if (!goal) return
      const step = goal.steps.find((s) => s.id === stepId)
      if (step) step.done = !step.done
      const { error } = await supabase.from('goals').update({ steps: goal.steps }).eq('id', goalId)
      if (error) console.error('toggleStep error:', error)
    },

    async removeStep(goalId, stepId) {
      const goal = this.goals.find((g) => g.id === goalId)
      if (!goal) return
      goal.steps = goal.steps.filter((s) => s.id !== stepId)
      const { error } = await supabase.from('goals').update({ steps: goal.steps }).eq('id', goalId)
      if (error) console.error('removeStep error:', error)
    },

    // === Рефлексия ===
    async saveReflection(input) {
      const data = {
        date: input.date,
        mood: input.mood,
        obstacles: normalizeObstacles(input.obstacles),
        note: String(input.note || '').trim(),
      }
      const existingIndex = this.reflections.findIndex((r) => r.date === data.date)
      if (existingIndex !== -1) this.reflections[existingIndex] = data
      else this.reflections.push(data)
      logEvent('reflection_saved', {
        date: data.date,
        mood: data.mood,
        obstacles_count: data.obstacles.length,
        has_note: Boolean(data.note),
      })

      const res = await this.writeOrQueue({ key: `reflection:${data.date}`, kind: 'reflection', values: data }, () =>
        writeReflection(this.userId, data),
      )
      if (res.error) console.error('saveReflection error:', res.error)
    },

    // === Онбординг ===
    async setOnboarded() {
      this.onboarded = true
      const { error } = await supabase.from('profiles').upsert({
        id: this.userId,
        onboarded: true,
      })
      if (error) console.error('setOnboarded error:', error)
    },

    // === Уведомления (остаются локально) ===
    setNotificationTime(type, hour) {
      this.notifications[type] = hour
    },
    setCustomNotifications(notifications) {
      this.customNotifications = notifications
    },
    saveAIMessages(messages) {
      this.aiMessages = messages
      this.aiMessagesDate = new Date().toISOString().split('T')[0]
    },
    clearAIMessages() {
      this.aiMessages = []
      this.aiMessagesDate = ''
    },
    setAiGreeting(text, habitId = null) {
      this.aiGreeting = text
      this.aiGreetingDate = new Date().toISOString().split('T')[0]
      this.aiGreetingHabitId = habitId
    },
    setAiGreetingFor(text, key) {
      this.aiGreeting = text
      this.aiGreetingKey = key
    },
    dismissAiGreeting() {
      this.aiGreetingDismissedDate = new Date().toISOString().split('T')[0]
    },
  },

  persist: true,
})
