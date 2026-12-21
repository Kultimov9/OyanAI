// Сторис дня: 1080×1920 (9:16), Canvas API — та же техника и тот же стиль,
// что у карточки недели (src/lib/weekCard.js): монохром, цвет — только в
// знаке Oyan со свечением. Сверху и снизу ~250px свободны — там в Instagram
// лежат шапка профиля и поле ответа.

import {
  CARD_W,
  CARD_H,
  BG,
  CREAM,
  MUTED,
  SOFT,
  LINE,
  font,
  drawRing,
  drawFooter,
} from './weekCard'

const SIDE = 150
const MAX_W = CARD_W - SIDE * 2

// Строка, которая не помещается, обрезается с многоточием.
function fit(ctx, text, maxWidth) {
  const s = String(text || '')
  if (ctx.measureText(s).width <= maxWidth) return s
  let lo = 0
  let hi = s.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (ctx.measureText(`${s.slice(0, mid).trimEnd()}…`).width <= maxWidth) lo = mid
    else hi = mid - 1
  }
  return `${s.slice(0, lo).trimEnd()}…`
}

// Текст по словам в несколько строк; лишнее — многоточием в последней.
function wrapWords(ctx, text, maxWidth, maxLines) {
  const words = String(text || '')
    .split(/\s+/)
    .filter(Boolean)
  const lines = []
  let line = ''
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i]
    if (!line || ctx.measureText(next).width <= maxWidth) {
      line = next
      continue
    }
    if (lines.length + 1 === maxLines) {
      lines.push(fit(ctx, `${line} ${words.slice(i).join(' ')}`, maxWidth))
      return lines
    }
    lines.push(line)
    line = words[i]
  }
  if (line) lines.push(fit(ctx, line, maxWidth))
  return lines
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

// Галочка в кружке — отметка сделанного дела.
function drawCheck(ctx, x, y, size) {
  ctx.fillStyle = LINE
  ctx.beginPath()
  ctx.arc(x, y, size / 2, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = CREAM
  ctx.lineWidth = size * 0.12
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(x - size * 0.2, y + size * 0.01)
  ctx.lineTo(x - size * 0.05, y + size * 0.16)
  ctx.lineTo(x + size * 0.22, y - size * 0.14)
  ctx.stroke()
}

// card:
//   label      — «Итог дня»;
//   date       — «21 декабря»;
//   challenge  — «Январь дисциплины · день 5 из 31» или null;
//   mood       — «Хороший день» или null;
//   items      — сделанные дела (уже не больше пяти) или null — список скрыт;
//   more       — «и ещё 2» или null;
//   note       — заметка уже в кавычках языка или null — скрыта;
//   footer     — [«Дисциплина 80%», «3 раза — дело вместо ленты»]: части
//                нижней строки, через « · », не влезают — в две строки;
//   tagline, site — подпись под знаком Oyan.
export function drawDayCard(canvas, card) {
  canvas.width = CARD_W
  canvas.height = CARD_H
  const ctx = canvas.getContext('2d')
  const cx = CARD_W / 2

  ctx.fillStyle = BG
  ctx.fillRect(0, 0, CARD_W, CARD_H)
  drawRing(ctx, cx, 370, 200)

  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = MUTED
  ctx.font = font(500, 40)
  ctx.fillText(card.label, cx, 548)
  ctx.fillStyle = CREAM
  ctx.font = font(700, 76)
  ctx.fillText(fit(ctx, card.date, MAX_W), cx, 632)
  let headerBottom = 632
  if (card.challenge) {
    ctx.fillStyle = SOFT
    ctx.font = font(500, 40)
    ctx.fillText(fit(ctx, card.challenge, MAX_W), cx, 700)
    headerBottom = 700
  }

  // Середина: настроение, дела, заметка — блоки разной высоты, собираются
  // по центру отведённого места; не помещаются — сжимаются целиком.
  const ITEM = 66
  const blocks = []
  if (card.mood) blocks.push({ kind: 'mood', h: 104 })
  if (card.items?.length) {
    blocks.push({ kind: 'items', h: card.items.length * ITEM + (card.more ? 54 : 0) })
  }
  let noteLines = []
  if (card.note) {
    ctx.font = font(500, 42)
    noteLines = wrapWords(ctx, card.note, MAX_W, 3)
    blocks.push({ kind: 'note', h: noteLines.length * 58 })
  }
  const GAP = 64
  const top = headerBottom + 70
  const bottom = 1340
  const total = blocks.reduce((sum, b) => sum + b.h, 0) + GAP * Math.max(0, blocks.length - 1)
  const k = total > 0 ? Math.min(1, (bottom - top) / total) : 1
  let y = top + Math.max(0, (bottom - top - total * k) / 2)

  for (const b of blocks) {
    if (b.kind === 'mood') {
      ctx.font = font(600, 50 * k)
      const w = ctx.measureText(card.mood).width + 96 * k
      const h = 104 * k
      roundRect(ctx, cx - w / 2, y, w, h, h / 2)
      ctx.strokeStyle = '#3a3a36'
      ctx.lineWidth = 3
      ctx.stroke()
      ctx.fillStyle = CREAM
      ctx.textAlign = 'center'
      ctx.fillText(card.mood, cx, y + h / 2 + 18 * k)
    } else if (b.kind === 'items') {
      // Столбик слева направо, сам столбик — по центру карточки.
      ctx.font = font(500, 44 * k)
      const widths = card.items.map((s) => ctx.measureText(s).width)
      const colW = Math.min(MAX_W - 70 * k, Math.max(...widths))
      const left = cx - (colW + 70 * k) / 2
      card.items.forEach((item, i) => {
        const rowY = y + (i * ITEM + ITEM / 2) * k
        drawCheck(ctx, left + 22 * k, rowY, 44 * k)
        ctx.fillStyle = CREAM
        ctx.textAlign = 'left'
        ctx.font = font(500, 44 * k)
        ctx.fillText(fit(ctx, item, colW), left + 70 * k, rowY + 15 * k)
      })
      if (card.more) {
        ctx.fillStyle = MUTED
        ctx.font = font(500, 38 * k)
        ctx.fillText(card.more, left + 70 * k, y + (card.items.length * ITEM + 42) * k)
      }
      ctx.textAlign = 'center'
    } else if (b.kind === 'note') {
      ctx.fillStyle = SOFT
      ctx.textAlign = 'center'
      ctx.font = font(500, 42 * k)
      noteLines.forEach((line, i) => ctx.fillText(line, cx, y + (44 + i * 58) * k))
    }
    y += (b.h + GAP) * k
  }

  // Нижняя строка над подписью: дисциплина и победы над лентой.
  const parts = (card.footer || []).filter(Boolean)
  if (parts.length) {
    ctx.textAlign = 'center'
    ctx.fillStyle = SOFT
    ctx.font = font(500, 38)
    const one = parts.join('  ·  ')
    if (ctx.measureText(one).width <= CARD_W - 160) ctx.fillText(one, cx, 1440)
    else
      parts
        .slice(0, 2)
        .forEach((p, i) => ctx.fillText(fit(ctx, p, CARD_W - 160), cx, 1400 + i * 50))
  }

  drawFooter(ctx, card.tagline, card.site)
}
