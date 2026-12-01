import { sql, and, eq, inArray } from "drizzle-orm"
import { db } from "@/lib/db"
import { keywordRankings } from "@/lib/db/schema"
import { fetchRankingSheet, type ParsedRankingSheet } from "@/lib/gsheet-rankings"

let columnsReady: Promise<void> | null = null

/**
 * Adds the volume / intent / URL columns on first use so deploys don't need a manual
 * `drizzle-kit push`. Runs once per server instance.
 */
export function ensureKeywordRankingColumns(): Promise<void> {
  columnsReady ??= db.execute(sql`
    ALTER TABLE keyword_rankings
      ADD COLUMN IF NOT EXISTS search_volume integer,
      ADD COLUMN IF NOT EXISTS search_intent text,
      ADD COLUMN IF NOT EXISTS landing_url text,
      ADD COLUMN IF NOT EXISTS segment text
  `).then(() => undefined).catch(e => { columnsReady = null; throw e })
  return columnsReady
}

export interface SyncResult {
  keywords: number
  months: { month: string; label: string; ranked: number }[]
  columns: ParsedRankingSheet["columns"]
  tabs: string[]
}

/**
 * Fetch the sheet and replace stored history for every month present in it.
 * Months that exist in the database but were removed from the sheet are kept,
 * so history survives even if old columns are deleted from the sheet.
 */
export async function syncKeywordRankingsFromSheet(
  clientId: string,
  gsheetUrl: string,
  gsheetTab: string,
): Promise<{ result?: SyncResult; error?: string }> {
  const { sheet, error } = await fetchRankingSheet(gsheetUrl, gsheetTab)
  if (error || !sheet) return { error: error ?? "Could not read sheet" }

  await ensureKeywordRankingColumns()

  const now = new Date()
  const monthKeys = sheet.months.map(m => m.month)
  // A keyword is only stored for months its own tab has a column for
  const rows = sheet.months.flatMap(({ month }) =>
    sheet.keywords.filter(k => month in k.positions).map(k => ({
      clientId,
      keyword: k.keyword,
      position: k.positions[month] ?? null,
      month,
      segment: k.segment,
      searchVolume: k.searchVolume,
      searchIntent: k.searchIntent,
      landingUrl: k.landingUrl,
      recordedAt: now,
    })),
  )

  // Postgres caps a statement at 65,535 bind params; ~10 columns per row → chunk well below that
  const CHUNK = 2000
  const inserts = []
  for (let i = 0; i < rows.length; i += CHUNK) inserts.push(db.insert(keywordRankings).values(rows.slice(i, i + CHUNK)))

  // neon-http batch runs as one transaction, so a failed insert never leaves a month wiped
  await db.batch([
    db.delete(keywordRankings).where(and(eq(keywordRankings.clientId, clientId), inArray(keywordRankings.month, monthKeys))),
    ...inserts,
  ])

  return { result: { keywords: sheet.keywords.length, months: sheet.months, columns: sheet.columns, tabs: sheet.tabs } }
}
