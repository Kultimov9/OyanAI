// Снимает скриншоты для App Store.
//
// 1. Запусти стенд (без плавающей кнопки Vue DevTools):
//      NO_DEVTOOLS=1 npm run dev -- --port 5199 --strictPort
// 2. node tools/store-shots/shoot.mjs [ru kk]
//
// Переменные окружения:
//   THEME=light     — снять экраны в светлой теме (в out/raw-light);
//   RAW_ONLY=1      — только экраны, без кадров для стора;
//   SCREENS=all     — ещё и экраны для проверки темы (профиль, друзья, …),
//                     или список через запятую: SCREENS=home,profile
//
// Результат — tools/store-shots/out:
//   raw/<lang>-<экран>.png — чистые экраны приложения, 1290×2796;
//   <lang>/<кадр>.png      — готовые кадры с заголовками, 1206×2622: столько
//                            просит App Store Connect для iPhone с Dynamic
//                            Island (средний дисплей). Другой размер:
//                            FRAME_SIZE=1290x2796 node tools/store-shots/shoot.mjs
//
// Chrome управляется через DevTools Protocol напрямую (WebSocket есть в
// Node 22), без puppeteer: ставить ничего не нужно.

import { spawn } from 'node:child_process'
import { mkdir, writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FRAMES } from './frames.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT = join(HERE, 'out')
const BASE = process.env.SHOTS_URL || 'http://localhost:5199/tools/store-shots'
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const LANGS = process.argv.slice(2).length ? process.argv.slice(2) : ['ru', 'kk']

// Экраны стенда: путь в приложении и, если нужно, на что нажать.
const SHOTS = {
  week: { path: '/week' },
  wake: { path: '/wake?app=instagram' },
  timer: { path: '/timer/h1?min=5' },
  home: { path: '/' },
  habits: { path: '/habits' },
  progress: { path: '/habits', click: '.tab:nth-child(2)' },
  ai: { path: '/ai' },
  tasks: { path: '/tasks' },
}

// Экраны, которых нет в кадрах для стора, — для проверки тем.
const EXTRA = {
  goals: { path: '/tasks', click: '.tab:nth-child(2)' },
  reflection: { path: '/reflection' },
  profile: { path: '/profile' },
  friends: { path: '/friends' },
  antiscroll: { path: '/antiscroll' },
  blocked: { path: '/blocked' },
  onboarding: { path: '/onboarding' },
  onboardingHabits: { path: '/onboarding', click: '.btn' },
  auth: { path: '/auth' },
  authLang: { path: '/auth', click: '.pill' },
}

const THEME = process.env.THEME || ''
const RAW_ONLY = Boolean(process.env.RAW_ONLY)
const ALL = { ...SHOTS, ...EXTRA }
const SCREENS = !process.env.SCREENS
  ? SHOTS
  : process.env.SCREENS === 'all'
    ? ALL
    : Object.fromEntries(process.env.SCREENS.split(',').map((n) => [n, ALL[n]]))
const RAW_DIR = join(OUT, THEME ? `raw-${THEME}` : 'raw')

// ── Chrome ──
const profile = await mkdtemp(join(tmpdir(), 'oyan-shots-'))
const chrome = spawn(CHROME, [
  '--headless=new',
  '--remote-debugging-port=0',
  `--user-data-dir=${profile}`,
  '--hide-scrollbars',
  '--no-first-run',
  '--no-default-browser-check',
  'about:blank',
])
const wsUrl = await new Promise((resolve, reject) => {
  let log = ''
  chrome.stderr.on('data', (d) => {
    log += d
    const m = log.match(/DevTools listening on (ws:\/\/\S+)/)
    if (m) resolve(m[1])
  })
  chrome.on('exit', (code) => reject(new Error(`Chrome exited (${code}):\n${log}`)))
})

const ws = new WebSocket(wsUrl)
await new Promise((r, j) => {
  ws.onopen = r
  ws.onerror = j
})
let seq = 0
const pending = new Map()
ws.onmessage = ({ data }) => {
  const msg = JSON.parse(data)
  const p = pending.get(msg.id)
  if (!p) return
  pending.delete(msg.id)
  if (msg.error) p.reject(new Error(msg.error.message))
  else p.resolve(msg.result)
}
const send = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params, sessionId }))
  })

const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
const page = (method, params) => send(method, params, sessionId)
await page('Page.enable')
await page('Runtime.enable')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function capture(url, { width, height, scale, mobile }, file) {
  await page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile })
  await page('Page.navigate', { url })
  for (let i = 0; ; i++) {
    await sleep(250)
    const { result } = await page('Runtime.evaluate', { expression: 'window.__ready === true', returnByValue: true })
    if (result.value) break
    if (i > 80) throw new Error(`Страница не готова: ${url}`)
  }
  const { data } = await page('Page.captureScreenshot', { format: 'png' })
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, Buffer.from(data, 'base64'))
  console.log('  ', file.replace(`${HERE}/`, ''))
}

const PHONE = { width: 430, height: 932, scale: 3, mobile: true }
const [frameW, frameH] = (process.env.FRAME_SIZE || '1206x2622').split('x').map(Number)
const FRAME = { width: frameW, height: frameH, scale: 1, mobile: false }

try {
  for (const lang of LANGS) {
    console.log(`${lang}: экраны`)
    for (const [name, shot] of Object.entries(SCREENS)) {
      const q = new URLSearchParams({
        lang,
        path: shot.path,
        ...(shot.click ? { click: shot.click } : {}),
        ...(THEME ? { theme: THEME } : {}),
      })
      await capture(`${BASE}/index.html?${q}`, PHONE, join(RAW_DIR, `${lang}-${name}.png`))
      // Карточка недели в полном размере — для кадра со сторис.
      if (name === 'week') {
        const { result } = await page('Runtime.evaluate', { expression: 'window.__card', returnByValue: true })
        if (!result.value) throw new Error('Карточка недели не нарисовалась')
        await writeFile(join(RAW_DIR, `${lang}-card.png`), Buffer.from(result.value.split(',')[1], 'base64'))
      }
    }
    if (RAW_ONLY) continue
    console.log(`${lang}: кадры`)
    for (const f of FRAMES) {
      const q = new URLSearchParams({ lang, frame: f.id })
      await capture(`${BASE}/compose.html?${q}`, FRAME, join(OUT, lang, `${f.id}.png`))
    }
  }
} finally {
  ws.close()
  chrome.kill()
  await rm(profile, { recursive: true, force: true }).catch(() => {})
}
