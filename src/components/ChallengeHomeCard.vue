<template>
  <!-- Главная: прогресс группы в моём челлендже, а если челленджа нет —
       приглашение в общий челлендж Oyan. -->
  <button v-if="active" class="ch-card" @click="router.push(`/challenge/${active.id}`)">
    <span class="emoji">{{ active.emoji }}</span>
    <span class="info">
      <span class="name">{{ active.title }}</span>
      <span class="meta">{{ statusText(active) }}</span>
      <template v-if="isStarted(active)">
        <span class="bar"><i :style="{ width: pct }" /></span>
        <span class="meta">{{ doneText(active) }}</span>
      </template>
    </span>
    <span v-if="active.my_checked_today" class="check">✓</span>
  </button>

  <div v-else-if="official" class="ch-card promo">
    <span class="emoji">{{ official.emoji }}</span>
    <span class="info">
      <span class="label">{{ t('challenge.officialLabel') }}</span>
      <span class="name">{{ official.title }}</span>
      <span class="meta">
        {{ official.members_count }} {{ plural(official.members_count, 'challenge.memberWord') }}
      </span>
    </span>
    <button class="join" @click="router.push(`/c/${official.code}?src=official`)">
      {{ t('challenge.participate') }}
    </button>
  </div>
</template>

<script setup>
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useChallengesStore } from '../stores/challenges'
import { statusText, doneText, isStarted } from '../composables/challengeText'
import { t, plural } from '../i18n'

const router = useRouter()
const store = useChallengesStore()

onMounted(() => store.fetchMine())

// Из нескольких — тот, что уже идёт и где я сегодня ещё не отметился.
const active = computed(() => {
  const list = store.mine
  return list.find((c) => isStarted(c) && !c.my_checked_today) || list.find((c) => isStarted(c)) || list[0] || null
})
const official = computed(() => store.official[0] || null)
const pct = computed(() => {
  const c = active.value
  return `${c?.members_count ? Math.round((c.done_today / c.members_count) * 100) : 0}%`
})
</script>

<style scoped>
.ch-card {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px;
  border-radius: 16px;
  border: 1px solid var(--line);
  background: var(--surface-2);
  text-align: left;
  cursor: pointer;
}
.promo {
  border-color: rgba(124, 92, 255, 0.35);
  background: linear-gradient(160deg, rgba(124, 92, 255, 0.12), transparent 70%), var(--surface);
  cursor: default;
}
.emoji {
  flex: none;
  font-size: 30px;
}
.info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #a98bff;
}
.name {
  font-size: 16px;
  font-weight: 600;
  color: var(--strong);
}
.meta {
  font-size: 13px;
  color: var(--text-2);
}
.bar {
  display: block;
  height: 5px;
  margin-top: 4px;
  border-radius: 5px;
  background: var(--line-2);
  overflow: hidden;
}
.bar i {
  display: block;
  height: 100%;
  border-radius: 5px;
  background: linear-gradient(90deg, #7c5cff, #ce5cff);
}
.check {
  flex: none;
  width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--ok);
  color: #ffffff;
  font-size: 14px;
  font-weight: 700;
}
/* Контурная: на главной заполненная кнопка одна — главное действие. */
.join {
  flex: none;
  padding: 10px 14px;
  border: 1px solid var(--line-2);
  border-radius: 12px;
  background: transparent;
  color: var(--accent);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}
</style>
