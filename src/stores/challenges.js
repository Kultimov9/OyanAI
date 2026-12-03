import { defineStore } from 'pinia'
import { supabase } from '../lib/supabase'
import { logEvent } from '../composables/useAnalytics'
import { challengeToday, errorKey } from '../lib/challenges'

// Групповые челленджи. Таблицы клиент только читает, все изменения — через
// RPC (supabase/challenges.sql). Не персистится: данные всегда свежие из базы.
//
// Код из ссылки-приглашения, пришедший до входа и онбординга, лежит в
// localStorage: после онбординга экран «Тебя пригласили?» подставит его сам.
// Код приглашения, открытого без входа: ссылка, deep link или /c/CODE.
// Живёт до показа превью — после входа, регистрации и онбординга.
const PENDING_KEY = 'pendingChallengeCode'

// Realtime-каналы экранов челленджей живут вне state.
const channels = new Map()

const fail = (error) => {
  console.log('challenge error:', error)
  return { ok: false, error: errorKey(error) }
}

export const useChallengesStore = defineStore('challenges', {
  state: () => ({
    // Мои активные челленджи (my_challenges.mine).
    mine: [],
    // Официальные, куда ещё можно вступить.
    official: [],
    loaded: false,
    // Лимиты из базы — только для текстов ошибок.
    limits: null,
  }),

  getters: {
    // Челлендж, к которому привязана привычка.
    byHabit: (state) => (habitId) => state.mine.find((c) => c.habit_id === habitId) || null,
  },

  actions: {
    async fetchMine() {
      const { data, error } = await supabase.rpc('my_challenges', { p_today: challengeToday() })
      if (error) {
        // Миграция ещё не применена или нет сети — вкладка покажет пустое состояние.
        console.log('my_challenges error:', error)
        return
      }
      this.mine = data?.mine || []
      this.official = data?.official || []
      this.loaded = true
    },

    async fetchLimits() {
      if (this.limits) return this.limits
      const { data } = await supabase.rpc('challenge_limits')
      this.limits = data || null
      return this.limits
    },

    async preview(code, source) {
      const { data, error } = await supabase.rpc('challenge_preview', { p_code: code })
      if (error) return fail(error)
      logEvent('challenge_preview_opened', { source, challenge_id: data.id })
      return { ok: true, challenge: data }
    },

    async join(code, source) {
      const { data, error } = await supabase.rpc('join_challenge', { p_code: code })
      if (error) return fail(error)
      if (!data.already) {
        logEvent('challenge_joined', {
          challenge_id: data.challenge_id,
          source,
          members_count: data.members,
        })
      }
      await this.afterChange()
      return { ok: true, ...data }
    },

    async create({ title, emoji, habitName, minutes, days, start, template }) {
      const { data, error } = await supabase.rpc('create_challenge', {
        p_title: title,
        p_emoji: emoji,
        p_habit_name: habitName,
        p_duration: minutes,
        p_days: days,
        p_start: start,
      })
      if (error) return fail(error)
      logEvent('challenge_created', {
        challenge_id: data.id,
        template: template || 'custom',
        days,
        is_official: false,
      })
      await this.afterChange()
      return { ok: true, ...data }
    },

    async get(id) {
      const { data, error } = await supabase.rpc('get_challenge', { p_id: id, p_today: challengeToday() })
      if (error) return fail(error)
      return { ok: true, challenge: data }
    },

    async leave(id) {
      const { error } = await supabase.rpc('leave_challenge', { p_id: id })
      if (error) return fail(error)
      logEvent('challenge_left', { challenge_id: id })
      await this.afterChange()
      return { ok: true }
    },

    async removeMember(id, userId) {
      const { error } = await supabase.rpc('remove_member', { p_id: id, p_user: userId })
      if (error) return fail(error)
      logEvent('challenge_member_removed', { challenge_id: id, user_id: userId })
      return { ok: true }
    },

    async remove(id) {
      const { error } = await supabase.rpc('delete_challenge', { p_id: id })
      if (error) return fail(error)
      logEvent('challenge_deleted', { challenge_id: id })
      await this.afterChange()
      return { ok: true }
    },

    async nudge(id, userId) {
      const { error } = await supabase.rpc('nudge_member', { p_id: id, p_to: userId })
      if (error) return fail(error)
      logEvent('challenge_nudge_sent', { challenge_id: id, to_user: userId })
      return { ok: true }
    },

    // Жалоба на сам челлендж — на его создателя, с id и названием в деталях.
    async report(challenge) {
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user || !challenge.creator_id) return { ok: false, error: 'challenge.errors.generic' }
      const { error } = await supabase.from('reports').insert({
        reporter_id: user.id,
        reported_user_id: challenge.creator_id,
        reason: 'challenge',
        details: `${challenge.id} · ${challenge.title}`,
      })
      if (error) return fail(error)
      logEvent('challenge_reported', { challenge_id: challenge.id })
      return { ok: true }
    },

    // Отметки участников приходят в challenge_checkins (их пишет триггер в
    // базе). Слушаем только новые — снятая отметка подтянется при обновлении
    // экрана: события DELETE в Realtime не фильтруются по челленджу.
    subscribe(id, onChange) {
      this.unsubscribe(id)
      const channel = supabase
        .channel(`challenge-${id}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'challenge_checkins', filter: `challenge_id=eq.${id}` },
          () => onChange?.(),
        )
        .subscribe()
      channels.set(id, channel)
    },

    unsubscribe(id) {
      const channel = channels.get(id)
      if (channel) {
        supabase.removeChannel(channel)
        channels.delete(id)
      }
    },

    // Привычку челленджа выполнили: первая отметка после вступления — событие
    // (главная метрика функции), и обновляем «сегодня сделали» на карточках.
    async onHabitCompleted(habit, day) {
      const c = this.byHabit(habit.id)
      if (c) {
        const earlier = habit.completedDates.filter((d) => d !== day && d >= c.start_date)
        if (!earlier.length) {
          logEvent('challenge_first_checkin', {
            challenge_id: c.id,
            minutes_since_join: Math.round((Date.now() - new Date(c.joined_at).getTime()) / 60000),
          })
        }
      }
      // Чекин пишет триггер при сохранении привычки — к этому моменту он уже есть.
      this.fetchMine()
    },

    // После вступления, создания, выхода и удаления меняется и список
    // привычек: в нём появляется или отвязывается привычка челленджа. Именно
    // fetchAll, а не refresh: идущий параллельно refresh мог начаться до
    // вступления и вернуть список ещё без новой привычки.
    async afterChange() {
      const { useHabitsStore } = await import('./habits')
      await Promise.all([this.fetchMine(), useHabitsStore().fetchAll()])
    },

    savePendingCode(code) {
      try {
        localStorage.setItem(PENDING_KEY, code)
      } catch {
        // не запомним — человек введёт код руками
      }
    },

    pendingCode() {
      try {
        return localStorage.getItem(PENDING_KEY) || ''
      } catch {
        return ''
      }
    },

    // Куда вести после входа или онбординга, если ждёт приглашение; иначе ''.
    // Единая точка для входа в существующий аккаунт и для новой регистрации.
    pendingPath() {
      const code = this.pendingCode()
      return code ? `/c/${code}?src=link` : ''
    },

    clearPendingCode() {
      try {
        localStorage.removeItem(PENDING_KEY)
      } catch {
        // нечего чистить
      }
    },
  },
})
