/** Month-header parsing shared by the sheet reader (server) and the admin column mapper (browser). */

const MONTH_MAP: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
}

export const ym = (y: string | number, m: string | number): string | null => {
  const mi = typeof m === "number" ? m : parseInt(m, 10)
  if (!(mi >= 1 && mi <= 12)) return null
  const ys = String(y)
  const year = ys.length === 2 ? `20${ys}` : ys
  return `${year}-${String(mi).padStart(2, "0")}`
}

export function cleanHeader(col: string): string {
  return col.trim().toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(rank|ranks|ranking|rankings|position|positions|pos|avg|average)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * Headers that name a month AND year → "YYYY-MM":
 * "Jun'26", "Jul 26", "Sept'26", "June 2026", "Sep-2026", "2026 Jun", "2026-09", "09/2026",
 * "2026-09-01", "28-Jan-25", "1 Nov 2026", "Jan 28, 2025", "Rank Sep'26", "Oct'26 Position".
 */
export function parseMonthColumn(col: string): string | null {
  const c = cleanHeader(col)
  if (!c) return null
  let m: RegExpMatchArray | null

  if ((m = c.match(/^(\d{4})[-/.](\d{1,2})(?:[-/.]\d{1,2})?$/))) return ym(m[1], m[2])
  if ((m = c.match(/^(\d{1,2})[-/.](\d{4})$/))) return ym(m[2], m[1])
  if ((m = c.match(/^\d{1,2}[\s\-/.]+([a-z]{3,9})[\s\-/.',’]*(\d{2}|\d{4})$/)) && MONTH_MAP[m[1]]) return ym(m[2], MONTH_MAP[m[1]])
  if ((m = c.match(/^([a-z]{3,9})\s+\d{1,2},?\s+(\d{4})$/)) && MONTH_MAP[m[1]]) return ym(m[2], MONTH_MAP[m[1]])
  if ((m = c.match(/^([a-z]{3,9})[\s'’\-_.,/]*(\d{2}|\d{4})$/)) && MONTH_MAP[m[1]]) return ym(m[2], MONTH_MAP[m[1]])
  if ((m = c.match(/^(\d{4})[\s\-_/]+([a-z]{3,9})$/)) && MONTH_MAP[m[2]]) return ym(m[1], MONTH_MAP[m[2]])
  return null
}

/** Headers that are only a month name ("Sep", "Nov (1–25)", "October rank") → month number. */
export function parseMonthOnly(col: string): number | null {
  return MONTH_MAP[cleanHeader(col)] ?? null
}
