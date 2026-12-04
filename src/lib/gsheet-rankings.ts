/**
 * Read a public Google Sheet of keyword rankings.
 *
 * Expected layout (column order does not matter, headers are auto-detected):
 *   Keyword | Search Volume | Search Intent | Landing URL | Jun'26 | Jul'26 | Aug'26 | ...
 *
 * Tolerates real-world report sheets: title/notes rows above the header, a two-row
 * header band ("Ranking" over dates), month headers without a year ("Sep", "Nov (1–25)"),
 * and several tabs (e.g. "Brand", "Non-Brand") which become keyword groups.
 * Adding a new month = adding a new column. No re-mapping needed.
 */
import * as XLSX from "xlsx"
import { ym, cleanHeader, parseMonthColumn, parseMonthOnly } from "./month-header"
import { builtInGsheetConfig, type GsheetConfig } from "./built-in-sheets"
import { segmentKeywordType } from "./keyword-brand"

export { parseMonthColumn, parseMonthOnly }

export interface SheetKeyword {
  keyword: string
  segment: string | null // tab the keyword came from when several tabs are read
  searchVolume: number | null
  searchIntent: string | null
  landingUrl: string | null
  positions: Record<string, number | null> // "YYYY-MM" → position
}

export interface SheetMonth {
  month: string // "YYYY-MM"
  label: string // header as written in the sheet, e.g. "Jun'26"
  ranked: number // keywords with a position this month
}

export interface SheetColumns {
  keyword: string
  searchVolume: string | null
  searchIntent: string | null
  landingUrl: string | null
}

export interface ParsedRankingSheet {
  keywords: SheetKeyword[]
  months: SheetMonth[] // ascending
  columns: SheetColumns
  tabs: string[]
}

// ─── Cell parsers ─────────────────────────────────────────────────────────────

/** "5", "#5", "5.0" → 5. Blank, "-", "NR", "Not in 100", ">100", "100+" → null (not ranking). */
export function parsePosition(raw: string): number | null {
  const v = (raw ?? "").trim()
  if (!v || /[>+]/.test(v) || !/^#?\d/.test(v)) return null
  const n = parseFloat(v.replace(/^#/, ""))
  if (!isFinite(n) || n < 1) return null
  return Math.round(n)
}

/** "1,200", "1.2K", "12k", "1.5M", "100-1K" (lower bound) → integer. */
export function parseVolume(raw: string): number | null {
  const v = (raw ?? "").trim().toLowerCase().replace(/[,\s]/g, "")
  const m = v.match(/^(\d+(?:\.\d+)?)([km])?/)
  if (!m) return null
  const n = parseFloat(m[1]) * (m[2] === "k" ? 1000 : m[2] === "m" ? 1_000_000 : 1)
  return isFinite(n) ? Math.round(n) : null
}

/** Normalises intent labels: "info", "I", "Informational" → "Informational". */
export function normaliseIntent(raw: string): string | null {
  const v = (raw ?? "").trim()
  if (!v) return null
  const l = v.toLowerCase()
  if (l === "i" || l.startsWith("info")) return "Informational"
  if (l === "c" || l.startsWith("comm")) return "Commercial"
  if (l === "t" || l.startsWith("trans")) return "Transactional"
  if (l === "n" || l.startsWith("nav")) return "Navigational"
  if (l.startsWith("local")) return "Local"
  return v.charAt(0).toUpperCase() + v.slice(1)
}

// ─── Single tab parser ────────────────────────────────────────────────────────

const KEYWORD_HEADER = /^(key ?words?|kewords?|key ?phrases?|search terms?|search quer(y|ies)|quer(y|ies))$/

/**
 * Parse one tab's rows. `today` anchors the year for month-only headers:
 * the last month column holding data is taken to be the most recent such month not after today.
 */
export function parseRankingRows(rows: string[][], segment: string | null = null, today = new Date(), currentRankCol?: string): { sheet?: ParsedRankingSheet; error?: string } {
  const norm = (s: string) => (s ?? "").trim().toLowerCase()

  // Header row = first of the top 15 rows that has a Keyword-like cell
  const hi = rows.slice(0, 15).findIndex(r => r.some(c => KEYWORD_HEADER.test(norm(c)) || /\bkeywords?\b/.test(norm(c)) && norm(c).length <= 20))
  if (hi < 0) return { error: `No "Keyword" column found${segment ? ` in tab "${segment}"` : ""}.` }

  // A band row above the header ("Search Volume" over several columns, "Ranking" over dates) is merged in
  const own = rows[hi].map(h => (h ?? "").trim())
  const above = hi > 0 ? rows[hi - 1].map(h => (h ?? "").trim()) : []
  const useBand = above.filter(Boolean).length >= 2
  let carry = ""
  const headers = own.map((h, i) => {
    if (!useBand) return h
    if (above[i]) carry = above[i]
    return [carry, h].filter(Boolean).join(" ")
  })
  const lower = headers.map(norm)
  const isMonth = (i: number) => parseMonthColumn(headers[i]) !== null || parseMonthOnly(own[i]) !== null
  const findCol = (patterns: RegExp[], exclude: number[] = []) =>
    lower.findIndex((h, i) => !exclude.includes(i) && !isMonth(i) && patterns.some(p => p.test(h)))

  const ki = own.findIndex(c => KEYWORD_HEADER.test(norm(c)) || /\bkeywords?\b/.test(norm(c)) && norm(c).length <= 20)
  const vi = findCol([/volume/, /\bmsv\b/, /\bsv\b/, /searches/], [ki])
  const ii = findCol([/intent/], [ki, vi])
  const ui = findCol([/url/, /landing/, /target page/, /^page$/], [ki, vi, ii])
  const fixed = [ki, vi, ii, ui]

  const dataRows = rows.slice(hi + 1).filter(r => (r[ki] ?? "").trim())
  const hasData = (col: number) => dataRows.some(r => parsePosition(r[col] ?? "") !== null)

  // Explicit "month + year" headers
  const monthCols: { index: number; label: string; month: string }[] = []
  own.forEach((_, i) => {
    if (fixed.includes(i)) return
    const month = parseMonthColumn(headers[i]) ?? parseMonthColumn(own[i])
    if (month) monthCols.push({ index: i, label: own[i] || headers[i], month })
  })

  // Month-only headers: years roll forward left→right, anchored on the latest column that has data
  const onlyCols = own.map((h, i) => ({ i, mo: fixed.includes(i) || monthCols.some(c => c.index === i) ? null : parseMonthOnly(h) }))
    .filter((c): c is { i: number; mo: number } => c.mo !== null)
  if (onlyCols.length) {
    let rel = 0
    const seq = onlyCols.map((c, k) => {
      if (k > 0 && c.mo <= onlyCols[k - 1].mo) rel++
      return { ...c, rel }
    })
    const last = [...seq].reverse().find(c => hasData(c.i))
    if (last) {
      const lastYear = last.mo <= today.getMonth() + 1 ? today.getFullYear() : today.getFullYear() - 1
      const base = lastYear - last.rel
      for (const c of seq) monthCols.push({ index: c.i, label: own[c.i], month: ym(base + c.rel, c.mo)! })
    }
  }

  // Older configs mapped a single "current rank" column; with no month columns it counts as this month
  if (monthCols.length === 0 && currentRankCol) {
    const ci = own.findIndex(h => norm(h) === norm(currentRankCol))
    if (ci >= 0 && !fixed.includes(ci)) monthCols.push({ index: ci, label: own[ci], month: ym(today.getFullYear(), today.getMonth() + 1)! })
  }

  const seen = new Set<string>()
  const uniqueMonthCols = monthCols.filter(c => !seen.has(c.month) && seen.add(c.month))
  if (uniqueMonthCols.length === 0)
    return { error: `No month columns found${segment ? ` in tab "${segment}"` : ""}. Name ranking columns like Sep'26, Oct'26 (or Sep, Oct, or 2026-10).` }

  const byKeyword = new Map<string, SheetKeyword>()
  for (const row of dataRows) {
    const keyword = (row[ki] ?? "").trim().replace(/\s+/g, " ")
    const key = keyword.toLowerCase()
    if (!keyword || byKeyword.has(key)) continue
    const positions: Record<string, number | null> = {}
    for (const c of uniqueMonthCols) positions[c.month] = parsePosition(row[c.index] ?? "")
    byKeyword.set(key, {
      keyword,
      segment,
      searchVolume: vi >= 0 ? parseVolume(row[vi] ?? "") : null,
      searchIntent: ii >= 0 ? normaliseIntent(row[ii] ?? "") : null,
      landingUrl: ui >= 0 ? ((row[ui] ?? "").trim() || null) : null,
      positions,
    })
  }
  const keywords = Array.from(byKeyword.values())
  if (keywords.length === 0) return { error: `No keyword rows${segment ? ` in tab "${segment}"` : ""}.` }

  // A month column with no positions yet (e.g. next month added in advance) is not history yet
  const months: SheetMonth[] = uniqueMonthCols
    .map(c => ({ month: c.month, label: c.label, ranked: keywords.filter(k => k.positions[c.month] !== null).length }))
    .filter(m => m.ranked > 0)
    .sort((a, b) => a.month.localeCompare(b.month))
  if (months.length === 0) return { error: `Month columns were found${segment ? ` in tab "${segment}"` : ""} but they contain no ranking positions yet.` }

  return {
    sheet: {
      keywords,
      months,
      tabs: segment ? [segment] : [],
      columns: {
        keyword: own[ki],
        searchVolume: vi >= 0 ? headers[vi] : null,
        searchIntent: ii >= 0 ? headers[ii] : null,
        landingUrl: ui >= 0 ? headers[ui] : null,
      },
    },
  }
}

// ─── Workbook download ────────────────────────────────────────────────────────

export function extractSheetId(url: string): string | null {
  if (/\/spreadsheets\/d\/e\//.test(url)) return url.match(/\/spreadsheets\/d\/e\/([a-zA-Z0-9_-]+)/)?.[1] ?? null
  return url.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] ?? null
}

/**
 * Whole-workbook .xlsx download URL. Handles:
 *   - normal links     …/spreadsheets/d/<id>/edit             ("Anyone with the link can view")
 *   - published links  …/spreadsheets/d/e/2PACX-…/pubhtml     ("File → Share → Publish to web")
 */
function workbookUrl(gsheetUrl: string): string | null {
  const pub = gsheetUrl.match(/\/spreadsheets\/d\/e\/([a-zA-Z0-9_-]+)/)
  if (pub) return `https://docs.google.com/spreadsheets/d/e/${pub[1]}/pub?output=xlsx`
  const id = gsheetUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1]
  return id ? `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx` : null
}

/** Single-tab CSV URL, used by the admin column preview for Excel-style mapping. */
export function sheetCsvUrl(gsheetUrl: string, gsheetTab: string): string | null {
  const pub = gsheetUrl.match(/\/spreadsheets\/d\/e\/([a-zA-Z0-9_-]+)/)
  if (pub) {
    const gid = gsheetUrl.match(/[?&#]gid=(\d+)/)?.[1]
    return `https://docs.google.com/spreadsheets/d/e/${pub[1]}/pub?output=csv${gid ? `&gid=${gid}` : ""}`
  }
  const match = gsheetUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)
  if (!match) return null
  return `https://docs.google.com/spreadsheets/d/${match[1]}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(gsheetTab || "Sheet1")}`
}

const pad2 = (n: number) => String(n).padStart(2, "0")

/** Cell → text as shown in Sheets; date-formatted cells become "YYYY-MM-DD" so headers parse reliably. */
function sheetToRows(ws: XLSX.WorkSheet): string[][] {
  if (!ws["!ref"]) return []
  const range = XLSX.utils.decode_range(ws["!ref"])
  const rows: string[][] = []
  for (let r = range.s.r; r <= range.e.r; r++) {
    const row: string[] = []
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined
      if (!cell || cell.v === undefined || cell.v === null) { row.push(""); continue }
      if (cell.t === "n" && cell.z && XLSX.SSF.is_date(String(cell.z))) {
        const d = XLSX.SSF.parse_date_code(cell.v as number)
        row.push(`${d.y}-${pad2(d.m)}-${pad2(d.d)}`)
      } else {
        row.push(String(cell.w ?? cell.v).trim())
      }
    }
    rows.push(row)
  }
  return rows
}

/**
 * Downloads the whole sheet as .xlsx (works for "Anyone with the link can view").
 * Unlike the gviz CSV endpoint this does not coerce column types, which would blank
 * text headers like "Sep" sitting in a numeric column.
 */
async function fetchWorkbook(gsheetUrl: string, timeoutMs: number): Promise<{ wb?: XLSX.WorkBook; error?: string }> {
  const url = workbookUrl(gsheetUrl)
  if (!url) return { error: "Invalid Google Sheets link. It should look like https://docs.google.com/spreadsheets/d/…" }

  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    const res = await fetch(url, {
      signal: ctrl.signal, headers: { "User-Agent": "Mozilla/5.0" }, cache: "no-store", redirect: "follow",
    })
    clearTimeout(timer)
    const buf = Buffer.from(await res.arrayBuffer())
    // xlsx files are zip archives ("PK"); anything else is Google's sign-in / error page
    if (!res.ok || buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
      return { error: "Google refused access to this sheet. Set sharing to 'Anyone with the link → Viewer' and try again." }
    }
    return { wb: XLSX.read(buf, { type: "buffer", cellNF: true }) }
  } catch (e) {
    const aborted = e instanceof Error && e.name === "AbortError"
    return { error: aborted ? "Google Sheets took too long to respond. Try again." : (e instanceof Error ? e.message : "Could not fetch sheet") }
  }
}

/**
 * Parse the chosen tabs and merge them. `tabSpec`:
 *   ""                    → every tab that looks like a ranking table (Keyword column + 2 or more month columns)
 *   "Sheet1"              → that tab only
 *   "Non-Brand, Brand"    → those tabs; each tab name becomes the keyword's group
 */
export function parseWorkbook(wb: XLSX.WorkBook, tabSpec: string, today = new Date(), currentRankCol?: string): { sheet?: ParsedRankingSheet; error?: string } {
  const wanted = tabSpec.split(",").map(t => t.trim()).filter(Boolean)
  const byLower = new Map(wb.SheetNames.map(n => [n.toLowerCase(), n]))

  let tabs: string[]
  if (wanted.length) {
    const missing = wanted.filter(t => !byLower.has(t.toLowerCase()))
    if (missing.length) return { error: `Tab ${missing.map(t => `"${t}"`).join(", ")} not found. Tabs in this sheet: ${wb.SheetNames.join(", ")}` }
    tabs = wanted.map(t => byLower.get(t.toLowerCase())!)
  } else {
    tabs = wb.SheetNames
  }

  const parsed: ParsedRankingSheet[] = []
  const errors: string[] = []
  const multi = tabs.length > 1
  for (const name of tabs) {
    const { sheet, error } = parseRankingRows(sheetToRows(wb.Sheets[name]), multi ? name : null, today, currentRankCol)
    if (sheet && (wanted.length || sheet.months.length >= 2)) parsed.push({ ...sheet, tabs: [name] })
    else if (error) errors.push(`${name}: ${error}`)
  }

  if (!parsed.length) {
    return { error: wanted.length || tabs.length === 1
      ? errors[0]?.replace(/^[^:]+: /, "") ?? "No ranking data found."
      : `No ranking table found in any tab (${wb.SheetNames.join(", ")}). Enter the tab name(s) to read.` }
  }

  // When auto-detection found exactly one tab, it is not a "group"
  if (!wanted.length && parsed.length === 1) parsed[0].keywords.forEach(k => { k.segment = null })

  // A keyword listed in several tabs is kept once. If one of those tabs is a "Brand" tab it wins:
  // brand rows are often copied into the Non-Brand tab too, and they are still brand searches.
  const byKeyword = new Map<string, SheetKeyword>()
  for (const k of parsed.flatMap(p => p.keywords)) {
    const key = k.keyword.toLowerCase()
    const prev = byKeyword.get(key)
    if (!prev) byKeyword.set(key, k)
    else if (segmentKeywordType(k.segment) === "brand" && segmentKeywordType(prev.segment) !== "brand") byKeyword.set(key, k)
  }
  const keywords = Array.from(byKeyword.values())
  const monthMap = new Map<string, SheetMonth>()
  for (const m of parsed.flatMap(p => p.months)) if (!monthMap.has(m.month)) monthMap.set(m.month, m)
  const months = Array.from(monthMap.values())
    .map(m => ({ ...m, ranked: keywords.filter(k => (k.positions[m.month] ?? null) !== null).length }))
    .sort((a, b) => a.month.localeCompare(b.month))

  return { sheet: { keywords, months, columns: parsed[0].columns, tabs: parsed.flatMap(p => p.tabs) } }
}

export async function fetchRankingSheet(cfg: GsheetConfig, timeoutMs = 20000): Promise<{ sheet?: ParsedRankingSheet; error?: string }> {
  const { wb, error } = await fetchWorkbook(cfg.gsheetUrl, timeoutMs)
  if (error || !wb) return { error }
  return parseWorkbook(wb, cfg.gsheetTab, new Date(), cfg.currentRankCol)
}

// ─── Config ───────────────────────────────────────────────────────────────────

export { builtInGsheetConfig, type GsheetConfig }

/**
 * The client's Google Sheet: the one saved in the admin panel, otherwise the built-in
 * sheet for its slug. Null when rankings were uploaded as Excel/CSV, so a built-in sheet
 * can't overwrite uploaded months.
 */
export function extractGsheetConfig(notes: string | null, slug?: string | null): GsheetConfig | null {
  if (notes) {
    try {
      const p = JSON.parse(notes)
      if (p?._v === 1 && p.rankingConfig?.type === "excel") return null
      if (p?._v === 1 && p.rankingConfig?.type === "gsheet" && p.rankingConfig.gsheetUrl) {
        return {
          gsheetUrl: p.rankingConfig.gsheetUrl,
          gsheetTab: p.rankingConfig.gsheetTab ?? "",
          currentRankCol: p.rankingConfig.mapping?.currentRank || undefined,
        }
      }
    } catch {}
  }
  return builtInGsheetConfig(slug)
}
