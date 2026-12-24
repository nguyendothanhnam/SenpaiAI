export const adminEmail = 'admin@senpai.com'

export function adminDestination(pathname: string) {
  return pathname === '/admin/ai' || pathname.startsWith('/admin/ai/') ? pathname : '/admin/ai'
}

export function positiveInteger(value: string) {
  if (!value.trim()) return null
  const amount = Number(value)
  return /^\d+$/.test(value) && Number.isSafeInteger(amount) && amount > 0 && amount <= 2147483647
    ? amount : undefined
}

function dateParts(date: Date, zone: string) {
  const format = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  })
  return Object.fromEntries(format.formatToParts(date).map(({ type, value }) => [type, value]))
}

export function localInput(value: string, zone: string) {
  const { year, month, day, hour, minute } = dateParts(new Date(value), zone)
  return `${year}-${month}-${day}T${hour}:${minute}`
}

export function parseLocalTime(value: string, zone: string) {
  if (!value) return null
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return undefined
  const wanted = Date.parse(value + ':00Z')
  if (!Number.isFinite(wanted)) return undefined
  let candidate = wanted
  for (let index = 0; index < 3; index++) {
    const displayed = Date.parse(localInput(new Date(candidate).toISOString(), zone) + ':00Z')
    if (displayed === wanted && localInput(new Date(candidate).toISOString(), zone) === value) {
      return new Date(candidate).toISOString()
    }
    candidate += wanted - displayed
  }
  return undefined
}

export function dateRange(start: string, end: string, today: string) {
  if (!start || !end || start > end || end > today) return false
  return Date.parse(end) - Date.parse(start) < 366 * 86400000
}

export function progress(used: number, limit: number | null) {
  return limit === null ? null : Math.max(0, Math.min(100, used / limit * 100))
}

export function barWidths(values: number[]) {
  const max = Math.max(1, ...values)
  return values.map(value => Math.max(0, value) / max * 100)
}

export function dailyValues(start: string, end: string, rows: { day?: string; total_tokens: number }[]) {
  const amounts = new Map(rows.map(row => [row.day, row.total_tokens]))
  const days: { day: string; value: number }[] = []
  for (let day = Date.parse(start); day <= Date.parse(end) && days.length < 366; day += 86400000) {
    const key = new Date(day).toISOString().slice(0, 10)
    days.push({ day: key, value: amounts.get(key) ?? 0 })
  }
  return days
}
