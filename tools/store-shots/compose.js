// Собирает один кадр для App Store: compose.html?lang=ru&frame=01-story.
// Снимки экранов берёт из out/raw (их делает shoot.mjs). Когда картинки и
// шрифты загружены, ставит window.__ready = true.

import { FRAMES, EXTRAS } from './frames.js'

const params = new URLSearchParams(location.search)
const lang = params.get('lang') || 'ru'
const frame = FRAMES.find((f) => f.id === params.get('frame')) || FRAMES[0]
const ex = EXTRAS[lang]
const root = document.getElementById('frame')
document.documentElement.lang = lang

// Верх телефона: ниже уже не помещается целиком (телефон 960×2029).
const PHONE_TOP = 740

// Кадр под размер окна: ширина макета 1290, остальное — масштаб. Высота
// растягивается, поэтому кадр 1206×2622 (средний дисплей iPhone) выходит без
// полос, хотя пропорции у него чуть другие, чем у 1290×2796.
const DESIGN_W = 1290
function fitToWindow() {
  const zoom = innerWidth / DESIGN_W
  const height = `${innerHeight / zoom}px`
  document.body.style.zoom = zoom
  document.body.style.height = height
  root.style.height = height
}
fitToWindow()

const raw = (name) => `./out/raw/${lang}-${name}.png`

function el(tag, cls, text) {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text != null) node.textContent = text
  return node
}

// Знак Oyan — та же геометрия, что у иконки и на лендинге.
let ringId = 0
function ring() {
  const id = `r${++ringId}`
  return `<svg viewBox="0 0 100 100" aria-hidden="true">
    <defs>
      <linearGradient id="${id}" x1="0.12" y1="0.12" x2="0.88" y2="0.88">
        <stop offset="0" stop-color="#7c5cff"/><stop offset="1" stop-color="#ce5cff"/>
      </linearGradient>
    </defs>
    <path d="M50,10.3 a39.7,39.7 0 1,1 0,79.4 a39.7,39.7 0 1,1 0,-79.4" fill="none" stroke="url(#${id})"
      stroke-width="16.5" stroke-linecap="round" pathLength="100" stroke-dasharray="83.5 100"/>
    <circle cx="50" cy="50" r="8.3" fill="#fff"/>
  </svg>`
}

// ── Заголовок ──
const head = el('div', 'head')
if (frame.eyebrow) head.append(el('span', 'eyebrow', frame.eyebrow[lang]))
const title = el('h1', 'title')
frame.title[lang].split('\n').forEach((line, i) => {
  if (i) title.append(el('br'))
  title.append(el('span', i === 1 ? 'accent' : '', line))
})
head.append(title, el('p', 'sub', frame.sub[lang]))
root.append(head)

const images = []
function img(src) {
  const node = el('img')
  node.src = src
  images.push(node.decode().catch(() => {}))
  return node
}

if (frame.layout === 'story') {
  // ── Карточка недели в виде сторис ──
  const story = el('div', 'story')
  for (const side of ['l', 'r']) {
    const fan = el('div', `scard fan fan-${side}`)
    fan.append(img(raw('card')))
    story.append(fan)
  }
  const main = el('div', 'scard main')
  main.append(img(raw('card')))
  const top = el('div', 'story-top')
  top.innerHTML = '<div class="story-bar"><i></i></div>'
  const who = el('p', 'story-who')
  who.append(el('span', 'story-ava', 'D'), el('b', '', ex.storyName), el('span', '', ex.storyNow))
  top.append(who)
  const views = el('p', 'story-views')
  views.innerHTML = `<span class="faces">
      <i style="background:linear-gradient(135deg,#ffb347,#ff5f6d)"></i>
      <i style="background:linear-gradient(135deg,#43e97b,#38b6f9)"></i>
      <i style="background:linear-gradient(135deg,#f9d423,#ff7e5f)"></i>
    </span>
    <svg viewBox="0 0 24 24"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="2.8"/></svg>
    <span>48</span>`
  main.append(top, views)
  story.append(main)
  root.append(story)

  // Ответы друзей — у краёв, ниже главной цифры: её и адрес сайта не закрывают.
  const faces = ['#ffb347,#ff5f6d', '#43e97b,#38b6f9', '#f9d423,#ff7e5f']
  const spots = [
    { right: '56px', top: '2160px' },
    { left: '56px', top: '2290px' },
    { right: '120px', top: '2420px' },
  ]
  ex.reactions.forEach((text, i) => {
    const r = el('p', 'react')
    const face = el('i')
    face.style.background = `linear-gradient(135deg, ${faces[i]})`
    r.append(face, el('span', '', text))
    Object.assign(r.style, spots[i])
    root.append(r)
  })

  const brand = el('div', 'brand')
  brand.innerHTML = `${ring()}<span>OYAN</span>`
  root.append(brand)
} else {
  // ── Телефон с экраном приложения ──
  const phone = el('div', 'phone')
  phone.style.top = `${PHONE_TOP}px`
  phone.append(img(raw(frame.shot)))
  root.append(phone)

  if (frame.banner) {
    // Баннер анти-скролла, который привёл на этот экран.
    const banner = el('div', 'banner')
    banner.style.top = '1180px'
    const icon = el('div', 'banner-icon')
    icon.innerHTML = ring()
    const text = el('div', 'banner-text')
    const top = el('p', 'banner-top')
    top.append(el('b', '', ex.bannerTitle), el('span', '', ex.bannerNow))
    text.append(top, el('p', 'banner-body', ex.bannerBody))
    banner.append(icon, text)
    root.append(banner)
  }
}

await Promise.all(images)
await document.fonts.ready

// Длинный заголовок (чаще казахский) уменьшаем, пока самая длинная строка не
// встанет в ширину кадра.
for (let size = 100; title.scrollWidth > title.clientWidth && size > 64; size -= 2) {
  title.style.fontSize = `${size}px`
}

// Над телефоном заголовок стоит посередине свободного места: короткий
// заголовок не прилипает к верху, оставляя пустоту над телефоном.
if (frame.layout !== 'story') {
  head.style.top = `${Math.max(110, (PHONE_TOP - head.offsetHeight) / 2 + 10)}px`
}
window.__ready = true
