// Очередь изменений, которые не дошли до базы из-за сети: отметка привычки,
// новая или отмеченная задача, итог дня. Приложение работает из кэша, поэтому
// такие действия не должны теряться молча: они ждут здесь (в localStorage —
// переживают перезапуск) и отправляются, когда сеть вернётся.
//
// Одна запись на объект (key): более позднее изменение того же объекта
// заменяет или дополняет раннее, а не встаёт в очередь следом.
//   { key: 'habit:<id>',  table: 'habits',  kind: 'update', id, values }
//   { key: 'task:<id>',   table: 'tasks',   kind: 'insert' | 'update', id, values }
//   { key: 'reflection:<date>', kind: 'reflection', values }

const KEY = 'oyan-outbox'

export function readOutbox() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function write(list) {
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list))
    else localStorage.removeItem(KEY)
  } catch {
    // переполнено хранилище — изменение останется только в памяти стора
  }
}

// Добавить или слить с уже ждущим изменением того же объекта.
export function enqueue(op) {
  const list = readOutbox()
  const i = list.findIndex((o) => o.key === op.key)
  if (i === -1) {
    list.push({ ...op, at: Date.now() })
  } else {
    const prev = list[i]
    // Задача создана без сети, потом отмечена: это всё ещё вставка,
    // просто с новыми полями.
    const kind = prev.kind === 'insert' ? 'insert' : op.kind
    list[i] = { ...prev, ...op, kind, values: { ...prev.values, ...op.values }, at: Date.now() }
  }
  write(list)
}

export function removeFromOutbox(key) {
  write(readOutbox().filter((o) => o.key !== key))
}

export const outboxSize = () => readOutbox().length

// Выход из аккаунта: чужие изменения следующему аккаунту не отправляем.
export const clearOutbox = () => write([])

// Ждущие изменения поверх данных из базы: пока они не отправлены, свежая
// загрузка не должна их затирать.
export function applyPending({ habits, tasks, reflections }) {
  for (const op of readOutbox()) {
    if (op.table === 'habits') {
      const h = habits.find((x) => x.id === op.id)
      if (h) {
        if (op.values.completed_dates) h.completedDates = [...op.values.completed_dates]
        if (op.values.streak != null) h.streak = op.values.streak
      }
    } else if (op.table === 'tasks') {
      const v = op.values
      const t = tasks.find((x) => x.id === op.id)
      const patch = {
        ...('text' in v ? { text: v.text } : {}),
        ...('done' in v ? { done: v.done } : {}),
        ...('date' in v ? { date: v.date } : {}),
        ...('remind_time' in v
          ? { remindTime: v.remind_time ? String(v.remind_time).slice(0, 5) : null }
          : {}),
      }
      if (t) Object.assign(t, patch)
      else if (op.kind === 'insert')
        tasks.push({ id: op.id, done: false, remindTime: null, ...patch })
    } else if (op.kind === 'reflection') {
      const i = reflections.findIndex((r) => r.date === op.values.date)
      if (i === -1) reflections.push({ ...op.values })
      else reflections[i] = { ...op.values }
    }
  }
}
