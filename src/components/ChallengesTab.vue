<template>
  <!-- Вкладка «Челленджи» на экране «Привычки»: мои активные, общий челлендж
       Oyan и кнопки «Создать» / «У меня есть код». -->
  <div class="challenges-tab">
    <div v-if="store.mine.length" class="section">
      <p class="section-label">{{ t('challenge.mine') }}</p>
      <div class="list">
        <button v-for="c in store.mine" :key="c.id" class="item" @click="router.push(`/challenge/${c.id}`)">
          <span class="emoji">{{ c.emoji }}</span>
          <span class="info">
            <span class="name">{{ c.title }}</span>
            <span class="meta">{{ statusText(c) }}<template v-if="isStarted(c)"> · {{ doneText(c) }}</template></span>
          </span>
          <span v-if="c.my_checked_today" class="check">✓</span>
          <ChevronRight v-else :size="18" class="chev" />
        </button>
      </div>
    </div>
    <p v-else-if="store.loaded" class="empty">{{ t('challenge.empty') }}</p>

    <!-- Общий челлендж Oyan — пока в нём не участвуешь. -->
    <div v-for="o in store.official" :key="o.id" class="official">
      <p class="official-label">{{ t('challenge.officialLabel') }}</p>
      <div class="official-row">
        <span class="emoji">{{ o.emoji }}</span>
        <span class="info">
          <span class="name">{{ o.title }}</span>
          <span class="meta">
            {{ statusText(o) }} · {{ o.members_count }} {{ plural(o.members_count, 'challenge.memberWord') }}
          </span>
        </span>
      </div>
      <button class="primary" @click="router.push(`/c/${o.code}?src=official`)">{{ t('challenge.participate') }}</button>
    </div>

    <div class="actions">
      <button class="primary" @click="router.push('/challenge/new')">{{ t('challenge.create') }}</button>
      <button class="secondary" @click="router.push('/c?src=code')">{{ t('challenge.haveCode') }}</button>
    </div>
  </div>
</template>

<script setup>
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { ChevronRight } from 'lucide-vue-next'
import { useChallengesStore } from '../stores/challenges'
import { statusText, doneText, isStarted } from '../composables/challengeText'
import { t, plural } from '../i18n'

const router = useRouter()
const store = useChallengesStore()

onMounted(() => store.fetchMine())
</script>

<style scoped>
.challenges-tab {
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.section-label {
  margin-bottom: 10px;
  font-size: 13px;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--text-2);
}
.list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  border-radius: 16px;
  border: 1px solid var(--line);
  background: var(--surface-2);
  text-align: left;
  cursor: pointer;
}
.emoji {
  flex: none;
  font-size: 26px;
}
.info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.name {
  font-size: 16px;
  font-weight: 500;
  color: var(--strong);
}
.meta {
  font-size: 13px;
  color: var(--text-2);
}
.check {
  flex: none;
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--ok);
  color: #ffffff;
  font-size: 13px;
  font-weight: 700;
}
.chev {
  flex: none;
  color: var(--text-3);
}
.empty {
  font-size: 15px;
  line-height: 1.5;
  color: var(--text-2);
}
.official {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border-radius: 16px;
  border: 1px solid rgba(124, 92, 255, 0.35);
  background: linear-gradient(160deg, rgba(124, 92, 255, 0.12), transparent 70%), var(--surface);
}
.official-label {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #a98bff;
}
.official-row {
  display: flex;
  align-items: center;
  gap: 12px;
}
.actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.primary,
.secondary {
  padding: 15px;
  border-radius: 14px;
  font-size: 16px;
  cursor: pointer;
}
.primary {
  border: none;
  background: var(--accent);
  color: var(--bg);
  font-weight: 600;
}
.secondary {
  border: 1px solid var(--line-2);
  background: transparent;
  color: var(--accent);
}
</style>
