import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { clients, keywordRankings } from "@/lib/db/schema"
import { extractGsheetConfig, fetchRankingSheet } from "@/lib/gsheet-rankings"
import { ensureKeywordRankingColumns } from "@/lib/keyword-rankings-sync"

export type KeywordMeta = { volume: number | null; intent: string | null; url: string | null; segment: string | null }

export interface KeywordHistory {
  keywords: string[]
  months: string[] // newest first, "YYYY-MM"
  data: Record<string, Record<string, number | null>>
  meta: Record<string, KeywordMeta>
  lastUpdated: string | null
}

/**
 * Saved history, with the client's Google Sheet read live on top: every month in the sheet
 * overrides the saved copy of that month, so sheet edits show up immediately. Months only in
 * the database (removed from the sheet, old uploads) are kept. A failed sheet read falls back
 * to saved history.
 */
export async function getKeywordHistory(clientId: string): Promise<KeywordHistory> {
  await ensureKeywordRankingColumns()

  const [rows, [client]] = await Promise.all([
    db.select().from(keywordRankings).where(eq(keywordRankings.clientId, clientId)).orderBy(keywordRankings.month, keywordRankings.keyword),
    db.select({ notes: clients.notes, slug: clients.slug }).from(clients).where(eq(clients.id, clientId)).limit(1),
  ])

  const cfg = extractGsheetConfig(client?.notes ?? null, client?.slug)
  const sheet = cfg ? (await fetchRankingSheet(cfg, 8000).catch(() => ({ sheet: undefined }))).sheet : undefined
  const liveMonths = new Set(sheet?.months.map(m => m.month) ?? [])

  const data: KeywordHistory["data"] = {}
  const meta: KeywordHistory["meta"] = {}
  const monthSet = new Set<string>()
  let lastUpdated: Date | null = null

  const put = (keyword: string, month: string, position: number | null, m: Partial<KeywordMeta>) => {
    monthSet.add(month)
    if (!data[keyword]) data[keyword] = {}
    data[keyword][month] = position
    const prev = meta[keyword]
    meta[keyword] = {
      volume: m.volume ?? prev?.volume ?? null,
      intent: m.intent ?? prev?.intent ?? null,
      url: m.url ?? prev?.url ?? null,
      segment: m.segment ?? prev?.segment ?? null,
    }
  }

  // Saved rows ascend by month, so later rows overwrite meta with newer values
  for (const row of rows) {
    if (!lastUpdated || row.recordedAt > lastUpdated) lastUpdated = row.recordedAt
    if (liveMonths.has(row.month)) continue
    put(row.keyword, row.month, row.position, { volume: row.searchVolume, intent: row.searchIntent, url: row.landingUrl, segment: row.segment })
  }
  if (sheet) {
    for (const { month } of sheet.months) {
      for (const k of sheet.keywords) {
        if (month in k.positions) put(k.keyword, month, k.positions[month], { volume: k.searchVolume, intent: k.searchIntent, url: k.landingUrl, segment: k.segment })
      }
    }
    lastUpdated = new Date()
  }

  return {
    keywords: Object.keys(data).sort((a, b) => a.localeCompare(b)),
    months: Array.from(monthSet).sort((a, b) => b.localeCompare(a)),
    data,
    meta,
    lastUpdated: lastUpdated?.toISOString() ?? null,
  }
}
