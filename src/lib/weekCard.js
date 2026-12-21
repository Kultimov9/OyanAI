// Карточка итогов недели для сторис: 1080×1920 (9:16), рисуется через Canvas
// API. Не html2canvas: в WebView он нестабилен со шрифтами. Знак Oyan
// рисуется кодом, а не картинкой — нечего загружать и нечему не успеть.
//
// Сверху и снизу оставлено по ~250px: в сторис Instagram там лежат шапка
// профиля и поле ответа, они закрыли бы содержимое.

export const CARD_W = 1080
export const CARD_H = 1920

// Цвета и шрифт — общие с картинкой дня (src/lib/dayCard.js).
export const BG = '#0a0a0a'
export const CREAM = '#f5f0e8'
export const MUTED = '#9a9a92'
export const SOFT = '#c9c4bb'
// Пустая ячейка — тот же цвет, что у пустых клеток полосы дисциплины (--line).
export const LINE = '#242424'
const FONT = 'Inter, -apple-system, "SF Pro Display", system-ui, sans-serif'

export const font = (weight, size) => `${weight} ${size}px ${FONT}`

// Шрифт должен быть загружен до отрисовки: canvas не перерисуется сам, когда
// шрифт подъедет, и карточка осталась бы набранной запасным. Inter грузится
// из сети, поэтому ждём недолго — без интернета рисуем системным шрифтом.
export async function ensureCardFont(timeoutMs = 2500) {
  if (!document.fonts?.load) return
  const wait = new Promise((resolve) => setTimeout(resolve, timeoutMs))
  try {
    await Promise.race([
      Promise.all([700, 600, 500].map((w) => document.fonts.load(font(w, 48)))),
      wait,
    ])
  } catch {
    // нет шрифта — нарисуем запасным
  }
}

// Знак Oyan: дуга с разрывом и точка в центре — та же геометрия, что у иконки
// приложения (радиус 39.7% и толщина 16.5% от размера, дуга 83.5% окружности).
export function drawRing(ctx, cx, cy, size) {
  const r = size * 0.397
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.49)
  glow.addColorStop(0, 'rgba(78, 43, 125, 0.95)')
  glow.addColorStop(0.7, 'rgba(42, 22, 71, 0.75)')
  glow.addColorStop(1, 'rgba(30, 15, 48, 0)')
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.arc(cx, cy, size * 0.49, 0, Math.PI * 2)
  ctx.fill()

  const half = size / 2
  const grad = ctx.createLinearGradient(cx - half * 0.76, cy - half * 0.76, cx + half * 0.76, cy + half * 0.76)
  grad.addColorStop(0, '#7c5cff')
  grad.addColorStop(1, '#ce5cff')
  ctx.strokeStyle = grad
  ctx.lineWidth = size * 0.165
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * 0.835)
  ctx.stroke()

  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.arc(cx, cy, size * 0.083, 0, Math.PI * 2)
  ctx.fill()
}

// Раскладывает названия по строкам (не больше maxLines), не разрывая одно
// название между строками. Что не поместилось — заменяется многоточием.
const SEP = '  ·  '

export function wrapItems(ctx, items, maxWidth, maxLines) {
  const lines = []
  let line = ''
  let rest = false
  for (const item of items) {
    const next = line ? `${line}${SEP}${item}` : item
    if (!line || ctx.measureText(next).width <= maxWidth) {
      line = next
    } else if (lines.length + 1 < maxLines) {
      lines.push(line)
      line = item
    } else {
      rest = true
      break
    }
  }
  if (line) lines.push(rest ? `${line} …` : line)
  return lines
}

// card:
//   title   — «Моя неделя»;
//   range   — «3–9 ноября»;
//   discipline — главная строка: { title: «Дисциплина недели», value: «5 из 7 дней»,
//             dots: семь ячеек 'done' | 'missed' | 'today' | 'before_signup' };
//             null — по-старому, главной становится первая цифра;
//   stats   — цифры { value, label }; без discipline первая — главная и крупнее;
//   note    — мелкая строка под цифрами или null;
//   habits  — названия привычек или null (по умолчанию не показываем: бывают личные);
//   tagline — что такое Oyan, одной строкой под словом oyan;
//   site    — адрес сайта.
export function drawWeekCard(canvas, card) {
  canvas.width = CARD_W
  canvas.height = CARD_H
  const ctx = canvas.getContext('2d')
  const cx = CARD_W / 2

  ctx.fillStyle = BG
  ctx.fillRect(0, 0, CARD_W, CARD_H)

  // Фиолетовый — только в самом знаке Oyan, остальное монохром.
  drawRing(ctx, cx, 400, 240)

  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'

  ctx.fillStyle = CREAM
  ctx.font = font(600, 52)
  ctx.fillText(card.title, cx, 620)
  ctx.fillStyle = MUTED
  ctx.font = font(500, 40)
  ctx.fillText(card.range, cx, 682)

  // Цифры: главная крупно, остальные меньше, под ними — мелкая строка.
  // Строк бывает от одной до трёх, поэтому блок собирается по высоте и
  // встаёт по центру отведённого места; не помещается — сжимается целиком.
  // Главная — дисциплина недели («5 из 7 дней» и семь точек), если она есть.
  const withHabits = Boolean(card.habits?.length)
  const areaTop = 740
  const areaBottom = withHabits ? 1360 : 1450
  const disc = card.discipline || null
  // С блоком дисциплины строк больше — промежутки чуть меньше.
  const GAP = disc ? 34 : 44
  // Блок дисциплины: подпись, «5 из 7 дней», ряд из семи точек.
  const DISC = { label: 44, value: 124, dot: 20, step: 74 }
  const discHeight = disc ? DISC.label * 1.6 + DISC.value * 0.78 + 40 + DISC.dot * 2 : 0
  // Базовая линия цифры — на 0.78 её кегля ниже верха строки.
  const rows = card.stats.map((s, i) => {
    const main = i === 0 && !disc
    const num = main ? 220 : disc ? 96 : 132
    const label = main ? 46 : disc ? 34 : 40
    return { value: s.value, text: s.label, num, label, height: num * 0.78 + label * 1.5 }
  })
  const noteHeight = card.note ? 46 : 0
  const total =
    (disc ? discHeight + (rows.length ? GAP : 0) : 0) +
    rows.reduce((sum, r) => sum + r.height, 0) +
    GAP * Math.max(0, rows.length - 1) +
    (card.note ? GAP + noteHeight : 0)
  const k = Math.min(1, (areaBottom - areaTop) / total)

  let y = areaTop + (areaBottom - areaTop - total * k) / 2
  if (disc) {
    ctx.fillStyle = MUTED
    ctx.font = font(500, DISC.label * k)
    ctx.fillText(disc.title, cx, y + DISC.label * k)
    const valueY = y + (DISC.label * 1.6 + DISC.value * 0.78) * k
    ctx.fillStyle = CREAM
    ctx.font = font(700, DISC.value * k)
    ctx.fillText(disc.value, cx, valueY)
    // Семь точек недели — как полоса дисциплины: засчитанный день кремовый,
    // пустой — LINE, до регистрации — ещё темнее.
    const dotY = valueY + (40 + DISC.dot) * k
    const n = disc.dots.length
    for (let i = 0; i < n; i++) {
      const x = cx + (i - (n - 1) / 2) * DISC.step * k
      ctx.beginPath()
      ctx.arc(x, dotY, DISC.dot * k, 0, Math.PI * 2)
      ctx.fillStyle = disc.dots[i] === 'done' ? CREAM : disc.dots[i] === 'before_signup' ? '#161616' : LINE
      ctx.fill()
    }
    y += (discHeight + GAP) * k
  }
  for (const r of rows) {
    ctx.fillStyle = CREAM
    ctx.font = font(700, r.num * k)
    ctx.fillText(String(r.value), cx, y + r.num * 0.78 * k)
    ctx.fillStyle = MUTED
    ctx.font = font(500, r.label * k)
    ctx.fillText(r.text, cx, y + (r.num * 0.78 + r.label * 1.25) * k)
    y += (r.height + GAP) * k
  }
  if (card.note) {
    ctx.fillStyle = '#6f6f68'
    ctx.font = font(500, 36 * k)
    ctx.fillText(card.note, cx, y + 34 * k)
  }

  if (withHabits) {
    ctx.fillStyle = '#c9c4bb'
    ctx.font = font(500, 36)
    const lines = wrapItems(ctx, card.habits, CARD_W - 200, 2)
    lines.forEach((line, i) => ctx.fillText(line, cx, 1410 + i * 48))
  }

  drawFooter(ctx, card.tagline, card.site)
}

// Подпись внизу карточки: маленький знак и слово oyan, под ними — что это
// за приложение и адрес сайта.
export function drawFooter(ctx, tagline, site) {
  const cx = CARD_W / 2
  ctx.font = font(700, 60)
  const word = 'oyan'
  const wordWidth = ctx.measureText(word).width
  const mark = 54
  const gap = 18
  const left = cx - (mark + gap + wordWidth) / 2
  drawRing(ctx, left + mark / 2, 1532, mark)
  ctx.fillStyle = CREAM
  ctx.textAlign = 'left'
  ctx.font = font(700, 60)
  ctx.fillText(word, left + mark + gap, 1552)

  ctx.textAlign = 'center'
  ctx.fillStyle = MUTED
  ctx.font = font(500, 34)
  ctx.fillText(tagline, cx, 1610)
  ctx.fillStyle = SOFT
  ctx.font = font(600, 34)
  ctx.fillText(site, cx, 1662)
}

// PNG без префикса data: — в таком виде его принимает @capacitor/filesystem.
export const cardBase64 = (canvas) => canvas.toDataURL('image/png').split(',')[1]
