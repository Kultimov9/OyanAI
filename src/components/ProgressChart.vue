<template>
  <div class="chart-wrap">
    <canvas ref="chartEl" />
  </div>
</template>

<script setup>
import { t } from '../i18n'
import { ref, watch, onMounted, onUnmounted } from 'vue'
import {
  Chart,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Tooltip,
  Legend,
  LineController,
  Filler,
} from 'chart.js'
import { useHabitsStore } from '../stores/habits'
import { theme } from '../composables/useTheme'

Chart.register(
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Tooltip,
  Legend,
  LineController,
  Filler,
)

const store = useHabitsStore()
const chartEl = ref(null)
let chart = null

const last14Days = () => {
  const days = []
  for (let i = 13; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    const dateStr = d.toISOString().split('T')[0]
    const label = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
    const completed = store.habits.filter((h) => h.completedDates.includes(dateStr)).length

    let maxStreak = 0
    store.habits.forEach((h) => {
      if (!h.completedDates.includes(dateStr)) return
      let s = 1
      let checkDate = new Date(d)
      checkDate.setDate(checkDate.getDate() - 1)
      while (true) {
        const checkStr = checkDate.toISOString().split('T')[0]
        if (h.completedDates.includes(checkStr)) {
          s++
          checkDate.setDate(checkDate.getDate() - 1)
        } else break
      }
      if (s > maxStreak) maxStreak = s
    })

    days.push({ label, completed, streak: maxStreak })
  }
  return days
}

// Chart.js рисует на canvas и CSS-переменные сам не видит: цвета берём из
// темы при построении, а при смене темы строим график заново.
function build() {
  const data = last14Days()
  const css = getComputedStyle(chartEl.value)
  const c = (name) => css.getPropertyValue(name).trim()
  const main = c('--accent')
  const second = c('--text-2')

  chart = new Chart(chartEl.value, {
    type: 'line',
    data: {
      labels: data.map((d) => d.label),
      datasets: [
        {
          label: t('progress.chartLabel'),
          data: data.map((d) => d.completed),
          borderColor: main,
          backgroundColor: c('--chart-fill'),
          borderWidth: 2.5,
          pointBackgroundColor: main,
          pointRadius: 4,
          pointHoverRadius: 6,
          tension: 0.4,
          fill: true,
        },
        {
          label: 'Streak',
          data: data.map((d) => d.streak),
          borderColor: second,
          backgroundColor: c('--chart-fill-2'),
          borderWidth: 2.5,
          pointBackgroundColor: second,
          pointRadius: 4,
          pointHoverRadius: 6,
          tension: 0.4,
          fill: true,
        },
      ],
    },
    options: {
      responsive: true,
      interaction: {
        mode: 'index',
        intersect: false,
      },
      plugins: {
        legend: {
          position: 'top',
          labels: {
            font: { family: 'Inter', size: 12 },
            color: second,
            boxWidth: 12,
            padding: 16,
          },
        },
        tooltip: {
          backgroundColor: c('--surface-2'),
          titleColor: c('--strong'),
          bodyColor: second,
          borderColor: c('--line-2'),
          borderWidth: 1,
          padding: 10,
          titleFont: { family: 'Inter', weight: '600' },
          bodyFont: { family: 'Inter' },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: {
            font: { family: 'Inter', size: 10 },
            color: second,
            maxRotation: 0,
            maxTicksLimit: 7,
          },
        },
        y: {
          beginAtZero: true,
          grid: {
            color: c('--chart-grid'),
          },
          ticks: {
            font: { family: 'Inter', size: 11 },
            color: second,
            stepSize: 1,
          },
        },
      },
    },
  })
}

onMounted(build)

watch(theme, () => {
  chart?.destroy()
  build()
})

onUnmounted(() => {
  if (chart) chart.destroy()
})
</script>

<style scoped>
.chart-wrap {
  background: var(--surface-2);
  border-radius: 16px;
  padding: 16px;
  border: 1px solid var(--line-2);
}
</style>
