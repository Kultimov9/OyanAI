<template>
  <!-- Переключатель языка для первых экранов — входа и онбординга. Язык там
       выбран по телефону; если он не тот, человек меняет его в одно касание, не
       добираясь до профиля. Шторка — внутри компонента, а не в <body>: так она
       берёт тему экрана (вход и онбординг всегда тёмные). -->
  <div class="lang-switch">
    <button class="pill" type="button" :aria-label="`${TITLE}: ${current}`" @click="open = true">
      <Globe :size="15" :stroke-width="2" />
      <span>{{ current }}</span>
      <ChevronDown :size="14" :stroke-width="2" />
    </button>

    <Transition name="sheet">
      <div v-if="open" class="overlay" @click="open = false">
        <div class="sheet" role="dialog" aria-modal="true" :aria-label="TITLE" @click.stop>
          <i class="grabber" aria-hidden="true" />
          <p class="title">{{ TITLE }}</p>
          <button
            v-for="l in LOCALES"
            :key="l.code"
            class="option"
            :class="{ on: l.code === locale }"
            :lang="l.code"
            @click="choose(l.code)"
          >
            <span>{{ l.label }}</span>
            <Check v-if="l.code === locale" :size="18" />
          </button>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { Globe, ChevronDown, Check } from 'lucide-vue-next'
import { LOCALES, locale, setLocale, localeLabel } from '../i18n'

// Заголовок сразу на трёх языках: его поймёт любой, кто открыл шторку, —
// даже если интерфейс сейчас на незнакомом ему языке.
const TITLE = 'Language · Тіл · Язык'

const open = ref(false)
const current = computed(() => localeLabel())

function choose(code) {
  setLocale(code)
  open.value = false
}
</script>

<style scoped>
.pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 11px 0 12px;
  border-radius: 999px;
  border: 0.5px solid var(--glass-line);
  background: var(--glass-bg);
  backdrop-filter: blur(20px) saturate(1.6);
  -webkit-backdrop-filter: blur(20px) saturate(1.6);
  box-shadow: inset 0 1px 0 var(--glass-rim);
  color: var(--accent);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: transform 0.15s ease;
}
.pill:active {
  transform: scale(0.95);
}
.pill svg {
  flex: none;
  color: var(--text-2);
}

.overlay {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.55);
}
.sheet {
  width: 100%;
  max-width: 430px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 20px max(32px, env(safe-area-inset-bottom));
  border-radius: 24px 24px 0 0;
  border-top: 0.5px solid var(--line);
  background: var(--surface);
}
.grabber {
  align-self: center;
  width: 36px;
  height: 5px;
  margin-bottom: 6px;
  border-radius: 3px;
  background: var(--line-2);
}
.title {
  margin-bottom: 6px;
  text-align: center;
  font-size: 13px;
  letter-spacing: 0.02em;
  color: var(--text-2);
}
.option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 18px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: var(--surface-2);
  color: var(--accent);
  font-size: 17px;
  font-weight: 500;
  cursor: pointer;
}
.option.on {
  border-color: var(--accent);
}

/* Затемнение проявляется, шторка выезжает снизу. */
.sheet-enter-active,
.sheet-leave-active {
  transition: opacity 0.25s ease;
}
.sheet-enter-active .sheet,
.sheet-leave-active .sheet {
  transition: transform 0.3s cubic-bezier(0.2, 0.9, 0.3, 1);
}
.sheet-enter-from,
.sheet-leave-to {
  opacity: 0;
}
.sheet-enter-from .sheet,
.sheet-leave-to .sheet {
  transform: translateY(100%);
}
</style>
