<template>
  <!-- «Сегодня» на главной: привычки (невыполненные — нажатие сразу запускает
       таймер, выполненные — внизу, приглушённые) и до трёх задач с чекбоксом.
       Привычки из главной кнопки здесь нет; пусто — блок скрыт вместе с заголовком.
       Строки списка, без заполненных кнопок. -->
  <section v-if="habits.items.length || tasks.items.length" class="today">
    <p class="label">{{ t('home.todayLabel') }}</p>

    <div v-if="habits.items.length" class="rows">
      <component
        :is="item.done ? 'div' : 'button'"
        v-for="item in habits.items"
        :key="item.habit.id"
        class="row"
        :class="{ done: item.done }"
        @click="!item.done && startHabit(item.habit)"
      >
        <span class="lead">{{ item.done ? '✓' : item.habit.emoji }}</span>
        <span class="name">
          <span class="text">{{ item.done ? `${item.habit.emoji} ${item.habit.name}` : item.habit.name }}</span>
          <span v-if="item.habit.challengeId" class="tag">{{ t('home.challengeTag') }}</span>
        </span>
        <span class="meta">{{ t('home.minShort', { n: item.habit.duration || 5 }) }}</span>
      </component>
      <button v-if="habits.more" class="more" @click="router.push('/habits')">
        {{ t('home.more', { n: habits.more }) }}
      </button>
    </div>

    <template v-if="tasks.items.length">
      <p class="sublabel">{{ t('home.tasksLabel') }}</p>
      <div class="rows">
        <button
          v-for="task in tasks.items"
          :key="task.id"
          class="row task"
          :class="{ done: task.done }"
          role="checkbox"
          :aria-checked="task.done"
          @click="toggleTask(task)"
        >
          <span class="box" :class="{ checked: task.done }">{{ task.done ? '✓' : '' }}</span>
          <span class="name"><span class="text">{{ task.text }}</span></span>
        </button>
        <button v-if="tasks.more" class="more" @click="router.push('/tasks')">
          {{ t('home.more', { n: tasks.more }) }}
        </button>
      </div>
    </template>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useHabitsStore } from '../stores/habits'
import { todayHabits, todayTasks } from '../lib/homeFeed'
import { logEvent } from '../composables/useAnalytics'
import { t } from '../i18n'

// ranked — невыполненные в порядке главного блока (homeState);
// excludeId — привычка из главной кнопки, в списке её не повторяем.
const props = defineProps({
  ranked: { type: Array, required: true },
  excludeId: { type: [String, Number], default: null },
})

const router = useRouter()
const store = useHabitsStore()

const habits = computed(() => todayHabits({ ranked: props.ranked, done: store.todayCompleted, exclude: props.excludeId }))
const tasks = computed(() => todayTasks(store.todayTasks))

function startHabit(habit) {
  logEvent('home_list_tap', { type: 'habit', id: habit.id })
  router.push(`/timer/${habit.id}?auto=1`)
}

function toggleTask(task) {
  logEvent('home_list_tap', { type: 'task', id: task.id })
  store.toggleTask(task.id)
}
</script>

<style scoped>
.today {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.label,
.sublabel {
  margin: 0;
  font-size: 12px;
  color: var(--text-2);
}
.sublabel {
  margin-top: 4px;
}
.rows {
  display: flex;
  flex-direction: column;
}
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 48px;
  padding: 10px 0;
  background: none;
  border: none;
  border-bottom: 1px solid var(--line-faint);
  text-align: left;
  font: inherit;
  color: var(--strong);
  cursor: pointer;
}
.row:active {
  opacity: 0.6;
}
.row.done {
  cursor: default;
  color: var(--text-3);
}
.row.done:active {
  opacity: 1;
}
.lead {
  flex: none;
  width: 24px;
  text-align: center;
  font-size: 18px;
}
.row.done .lead {
  font-size: 15px;
  color: var(--text-2);
}
.name {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
}
.text {
  font-size: 15px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tag {
  flex: none;
  font-size: 11px;
  color: var(--text-2);
  border: 1px solid var(--line-2);
  border-radius: 999px;
  padding: 1px 7px;
}
.meta {
  flex: none;
  font-size: 13px;
  color: var(--text-2);
}
.row.done .meta {
  color: var(--text-3);
}
.box {
  flex: none;
  width: 22px;
  height: 22px;
  margin: 0 1px;
  border-radius: 7px;
  border: 1.5px solid var(--line-2);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 700;
  color: var(--bg);
}
.box.checked {
  background: var(--text-2);
  border-color: var(--text-2);
}
.task .text {
  font-size: 15px;
}
.more {
  align-self: flex-start;
  margin-top: 8px;
  padding: 4px 0;
  background: none;
  border: none;
  font-size: 14px;
  color: var(--text-2);
  cursor: pointer;
}
</style>
