// Дисциплина: засчитанные дни за окно (по умолчанию 30 дней, включая сегодня).
//
// Один файл для сервера (Edge Functions weekly, reengage) и для приложения:
// Vite импортирует его как есть. Поэтому здесь нет зависимостей и только
// стираемый TypeScript — типы без enum/namespace, чтобы файл читали и Deno,
// и Vite, и `node --experimental-strip-types` в тестах (discipline.test.ts).
//
// Засчитанный день — день, в котором есть хоть одна отметка привычки (включая
// привычки челленджей) или выполненная задача. Пропуск одного дня не обнуляет
// метрику, в отличие от серии.

export const WINDOW_DAYS = 30

const DAY_MS = 86_400_000

// Строка дня YYYY-MM-DD в той же конвенции, что completed_dates привычек
// (сейчас — UTC). Единственное место, где «сегодня» превращается в строку:
// перевод на местное время поменяет только эту функцию.
export function dayKey(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10)
}

// День, сдвинутый на n дней. Считаем в UTC: у дня-строки нет часового пояса,
// и так сдвиг не зависит от перехода на летнее время.
export function shiftDay(day: string, n: number): string {
  return new Date(Date.parse(day + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10)
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

// Все засчитанные дни. habitDates — completed_dates каждой привычки (массив
// массивов) или уже плоский список; taskDates — даты выполненных задач.
// Дубли схлопываются: две привычки в один день — один день.
export function countedDays(habitDates: (string | null)[][] | (string | null)[], taskDates: (string | null)[] = []) {
  const set = new Set<string>()
  const add = (d: unknown) => {
    const s = typeof d === 'string' ? d.slice(0, 10) : ''
    if (DAY_RE.test(s)) set.add(s)
  }
  for (const item of habitDates || []) {
    if (Array.isArray(item)) item.forEach(add)
    else add(item)
  }
  for (const d of taskDates || []) add(d)
  return set
}

export type DayCell = 'done' | 'missed' | 'today' | 'before_signup'

export type DisciplineInput = {
  habitDates: (string | null)[][] | (string | null)[]
  taskDates?: (string | null)[]
  // День регистрации (YYYY-MM-DD или timestamp). null — неизвестен: тогда
  // окно начинается с первой отметки.
  signupDay?: string | null
  today: string
  days?: number
}

export type Discipline = {
  done_days: number
  eligible_days: number
  pct: number
  done_today: boolean
  missed_yesterday: boolean
  // Ячейки окна от старой к новой; последняя — сегодня.
  days: DayCell[]
}

export function discipline(input: DisciplineInput): Discipline {
  const today = input.today
  const size = input.days || WINDOW_DAYS
  const counted = countedDays(input.habitDates, input.taskDates)

  // Начало истории: день регистрации, но не позже первой отметки — отметки
  // из-за разницы часовых поясов бывают «раньше» регистрации, и тогда день
  // с отметкой не должен оказаться «до регистрации».
  let start = input.signupDay ? String(input.signupDay).slice(0, 10) : ''
  if (!DAY_RE.test(start)) start = ''
  for (const d of counted) {
    if (d <= today && (!start || d < start)) start = d
  }
  // Ни регистрации, ни отметок — вся история начинается сегодня.
  if (!start) start = today

  const doneToday = counted.has(today)
  const cells: DayCell[] = []
  let done = 0
  let eligible = 0
  for (let i = size - 1; i >= 0; i--) {
    const day = shiftDay(today, -i)
    if (day < start) {
      cells.push('before_signup')
      continue
    }
    if (day === today) {
      // Незаконченный день не портит процент: в знаменатель он идёт, только
      // когда уже засчитан.
      if (doneToday) {
        done++
        eligible++
        cells.push('done')
      } else {
        cells.push('today')
      }
      continue
    }
    eligible++
    if (counted.has(day)) {
      done++
      cells.push('done')
    } else {
      cells.push('missed')
    }
  }

  const yesterday = shiftDay(today, -1)
  return {
    done_days: done,
    eligible_days: eligible,
    pct: eligible ? Math.round((done / eligible) * 100) : 0,
    done_today: doneToday,
    missed_yesterday: size > 1 && yesterday >= start && !counted.has(yesterday),
    days: cells,
  }
}
