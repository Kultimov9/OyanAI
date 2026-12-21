// «Итог дня»: загрузка побед над лентой и минут таймера из базы, сборка
// итога из сторов и подписи для экрана и сторис. Подсчёты — src/lib/dayRecap.js,
// отрисовка картинки — src/lib/dayCard.js.

import { ref } from 'vue'
import { supabase } from '../lib/supabase'
import { buildDayRecap, storyItems } from '../lib/dayRecap'
import { PCT_MIN_DAYS } from '../lib/discipline'
import { isMood } from '../lib/reflection'
import { useHabitsStore } from '../stores/habits'
import { useChallengesStore } from '../stores/challenges'
import { t, plural, formatDay } from '../i18n'

// Сколько дней истории берём из базы: месяц календаря настроения и запас.
const STATS_DAYS = 31

// { 'YYYY-MM-DD': { wins, minutes } }. Одна загрузка на открытие экрана;
// до ответа (и без SQL day_stats) итог показывается без этих строк.
export const dayStats = ref({})

export async function fetchDayStats() {
  try {
    const { data, error } = await supabase.rpc('day_stats', { p_days: STATS_DAYS })
    if (error) throw error
    dayStats.value = Object.fromEntries(
      (data || []).map((r) => [
        String(r.day).slice(0, 10),
        { wins: r.wins || 0, minutes: r.minutes || 0 },
      ]),
    )
  } catch (e) {
    console.log('day stats error:', e)
  }
}

export function recapOf(day) {
  const store = useHabitsStore()
  const challenges = useChallengesStore()
  return buildDayRecap({
    day,
    habits: store.habits,
    tasks: store.tasks,
    signupAt: store.signupAt,
    challenges: challenges.mine,
    stats: dayStats.value[day] || null,
  })
}

export const reflectionOf = (day) =>
  useHabitsStore().reflections.find((r) => r.date === day) || null

// «Дисциплина 80%», а пока учитываемых дней мало — «Дисциплина: 3 из 4 дней».
export function disciplineText(d) {
  if (!d || d.eligible_days === 0) return ''
  if (d.eligible_days < PCT_MIN_DAYS) {
    return t('discipline.short', {
      done: d.done_days,
      total: d.eligible_days,
      word: plural(d.eligible_days, 'discipline.dayWordOf'),
    })
  }
  return t('reflection.disciplinePct', { pct: d.pct })
}

export const winsText = (n) =>
  n > 0 ? t('reflection.wins', { n, word: plural(n, 'reflection.timesWord') }) : ''

export const minutesText = (n) =>
  n > 0 ? t('reflection.minutes', { n, word: plural(n, 'reflection.minuteWord') }) : ''

export const doneText = (n) => t('reflection.done', { n, word: plural(n, 'reflection.doneWord') })

export function challengeText(c) {
  return c ? t('reflection.challenge', { title: c.title, n: c.day, total: c.total }) : ''
}

export const dayTitle = (day) => formatDay(day, { month: 'long' })

// Адрес сайта на картинке — одинаковый на всех языках (как на карточке недели).
const SITE = 'oyan-app.netlify.app'

// Что рисовать на сторис. showNote / showList — переключатели предпросмотра.
export function storyCard(recap, reflection, { showNote, showList }) {
  const list = storyItems(recap.items)
  return {
    label: t('dayStory.cardLabel'),
    date: dayTitle(recap.day),
    challenge: challengeText(recap.challenge) || null,
    mood: isMood(reflection?.mood) ? t(`dayStory.moods.${reflection.mood}`) : null,
    items: showList && list.shown.length ? list.shown : null,
    more: showList && list.more ? t('dayStory.more', { n: list.more }) : null,
    note: showNote && reflection?.note ? t('dayStory.quote', { text: reflection.note }) : null,
    footer: [disciplineText(recap.discipline), winsText(recap.wins)],
    tagline: t('week.cardTagline'),
    site: SITE,
  }
}
