<template>
  <!-- Циферблат-маховик: 60 делений, пройденные светятся, на конце прогресса —
       яркая точка. Весь диск медленно вращается и разгоняется к концу.
       Вращается обычный div (слой видеокарты), а не SVG: так анимация идёт
       без перерисовки и не дёргается на старых iPhone. -->
  <div class="dial" :class="{ burst }">
    <div ref="rotor" class="rotor" :class="{ spin: animated }">
      <svg viewBox="0 0 240 240" aria-hidden="true">
        <defs>
          <radialGradient :id="glowId">
            <stop offset="0" class="glow-stop" stop-opacity="0.55" />
            <stop offset="1" class="glow-stop" stop-opacity="0" />
          </radialGradient>
        </defs>
        <line
          v-for="i in 60"
          :key="i"
          class="tick"
          :class="{ on: i - 1 < lit, major: (i - 1) % 5 === 0 }"
          x1="120"
          :y1="(i - 1) % 5 === 0 ? 6 : 9"
          x2="120"
          y2="21"
          :transform="`rotate(${(i - 1) * 6} 120 120)`"
        />
        <g v-if="showHead" class="head" :style="{ transform: `rotate(${headAngle}deg)` }">
          <circle :fill="`url(#${glowId})`" cx="120" cy="14" r="13" />
          <circle class="dot" cx="120" cy="14" r="3.5" />
        </g>
      </svg>
    </div>
    <div class="center"><slot /></div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { spinRate } from '../lib/flywheel'
import { reducedMotion } from '../lib/device'

const props = defineProps({
  // 0…1 — сколько пройдено.
  progress: { type: Number, default: 0 },
  // Таймер идёт — диск вращается; на паузе стоит.
  running: { type: Boolean, default: false },
  // Завершение: короткий разгон, все деления загораются.
  burst: { type: Boolean, default: false },
})

const rotor = ref(null)
// Свой id градиента на экземпляр: два циферблата на странице не перепутаются.
const glowId = `dial-glow-${Math.random().toString(36).slice(2, 8)}`
const animated = !reducedMotion()

const lit = computed(() => (props.burst ? 60 : Math.min(60, Math.floor(props.progress * 60))))
const showHead = computed(() => !props.burst && props.progress > 0)
const headAngle = computed(() => Math.min(1, props.progress) * 360)

let anim = null
let burstFrame = null

const rate = () => spinRate(props.progress)

function sync() {
  if (!anim) return
  if (props.running || props.burst) {
    if (!props.burst) anim.updatePlaybackRate(rate())
    anim.play()
  } else {
    anim.pause()
  }
}

// Разгон: скорость за долю секунды вырастает в несколько раз и плавно
// возвращается — как маховик, который толкнули напоследок.
function runBurst() {
  if (!anim) return
  cancelAnimationFrame(burstFrame)
  const from = performance.now()
  const DURATION = 1400
  anim.play()
  const step = (now) => {
    const k = Math.min(1, (now - from) / DURATION)
    const boost = 14 * Math.sin(Math.PI * Math.min(1, k * 1.4)) * (1 - k)
    anim.updatePlaybackRate(Math.max(0.0001, rate() + boost))
    if (k < 1) burstFrame = requestAnimationFrame(step)
    else anim.pause()
  }
  burstFrame = requestAnimationFrame(step)
}

onMounted(() => {
  if (!animated) return
  anim = rotor.value?.getAnimations?.()[0] || null
  sync()
})
onUnmounted(() => cancelAnimationFrame(burstFrame))

watch(() => [props.running, props.progress], sync)
watch(
  () => props.burst,
  (b) => b && runBurst(),
)
</script>

<style scoped>
.dial {
  position: relative;
  width: min(78vw, 300px);
  aspect-ratio: 1;
}
.rotor {
  position: absolute;
  inset: 0;
  will-change: transform;
}
.rotor.spin {
  animation: spin 60s linear infinite;
  animation-play-state: paused;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
svg {
  width: 100%;
  height: 100%;
  overflow: visible;
}
.tick {
  stroke: var(--line);
  stroke-width: 1.6;
  stroke-linecap: round;
  transition: stroke 0.35s ease;
}
.tick.major {
  stroke-width: 2;
}
.tick.on {
  stroke: var(--accent);
}
.head {
  transform-origin: 120px 120px;
  transition: transform 1s linear;
}
.glow-stop {
  stop-color: var(--accent);
}
.dot {
  fill: var(--strong);
}
.burst .tick {
  transition-duration: 0.6s;
}
.center {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
@media (prefers-reduced-motion: reduce) {
  .head,
  .tick {
    transition: none;
  }
}
</style>
