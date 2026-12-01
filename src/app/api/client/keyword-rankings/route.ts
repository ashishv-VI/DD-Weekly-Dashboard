export const dynamic = "force-dynamic"
import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { verifyClientToken, COOKIE_NAME } from "@/lib/auth/client-auth"
import { db } from "@/lib/db"
import { keywordRankings } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { ensureKeywordRankingColumns } from "@/lib/keyword-rankings-sync"

// GET /api/client/keyword-rankings
// {
//   keywords: string[],
//   months: string[],                                   // newest first, "YYYY-MM"
//   data: { [keyword]: { [month]: position | null } },
//   meta: { [keyword]: { volume, intent, url, segment } }, // from the newest month that has the keyword
//   lastUpdated: ISO string | null
// }

export async function GET() {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  if (!token) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })

  const payload = await verifyClientToken(token)
  if (!payload) return NextResponse.json({ error: "Invalid session" }, { status: 401 })

  await ensureKeywordRankingColumns()

  const rows = await db
    .select()
    .from(keywordRankings)
    .where(eq(keywordRankings.clientId, payload.sub))
    .orderBy(keywordRankings.month, keywordRankings.keyword)

  const data: Record<string, Record<string, number | null>> = {}
  const meta: Record<string, { volume: number | null; intent: string | null; url: string | null; segment: string | null }> = {}
  const monthSet = new Set<string>()
  let lastUpdated: Date | null = null

  // rows are ascending by month, so later rows overwrite meta with newer values
  for (const row of rows) {
    monthSet.add(row.month)
    if (!data[row.keyword]) data[row.keyword] = {}
    data[row.keyword][row.month] = row.position
    const prev = meta[row.keyword]
    meta[row.keyword] = {
      volume: row.searchVolume ?? prev?.volume ?? null,
      intent: row.searchIntent ?? prev?.intent ?? null,
      url: row.landingUrl ?? prev?.url ?? null,
      segment: row.segment ?? prev?.segment ?? null,
    }
    if (!lastUpdated || row.recordedAt > lastUpdated) lastUpdated = row.recordedAt
  }

  const months = Array.from(monthSet).sort((a, b) => b.localeCompare(a))
  const keywords = Object.keys(data).sort((a, b) => a.localeCompare(b))

  return NextResponse.json(
    { keywords, months, data, meta, lastUpdated: lastUpdated?.toISOString() ?? null },
    { headers: { "Cache-Control": "private, no-store" } },
  )
}
