export const dynamic = "force-dynamic"
import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { verifyClientToken, COOKIE_NAME } from "@/lib/auth/client-auth"
import { db } from "@/lib/db"
import { clients, keywordRankings } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { ensureKeywordRankingColumns } from "@/lib/keyword-rankings-sync"

interface RankingRow { keyword: string; prevRank: number | null; currentRank: number | null; volume: number | null; url: string; location: string }

const monthLabel = (m: string) => {
  const [y, mo] = m.split("-")
  return new Date(parseInt(y), parseInt(mo) - 1, 1).toLocaleDateString("en-GB", { month: "short", year: "numeric" })
}

/**
 * Latest month vs previous month, one row per keyword. Feeds the health score and the
 * older rankings view. Built from the saved monthly history (Google Sheet → Fetch Data);
 * clients that only have an old Excel upload fall back to that stored snapshot.
 */
export async function GET() {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  if (!token) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
  const payload = await verifyClientToken(token)
  if (!payload) return NextResponse.json({ error: "Invalid session" }, { status: 401 })

  const noCache = { headers: { "Cache-Control": "private, no-store" } }

  await ensureKeywordRankingColumns()
  const history = await db.select().from(keywordRankings).where(eq(keywordRankings.clientId, payload.sub))

  if (history.length > 0) {
    const months = Array.from(new Set(history.map(r => r.month))).sort((a, b) => b.localeCompare(a))
    const [curM, prevM] = months
    const byKw = new Map<string, RankingRow>()
    for (const r of history) {
      if (r.month !== curM && r.month !== prevM) continue
      const row = byKw.get(r.keyword) ?? { keyword: r.keyword, prevRank: null, currentRank: null, volume: null, url: "", location: "" }
      if (r.month === curM) {
        row.currentRank = r.position
        row.volume = r.searchVolume ?? row.volume
        row.url = r.landingUrl ?? row.url
      } else {
        row.prevRank = r.position
        row.volume ??= r.searchVolume
        row.url ||= r.landingUrl ?? ""
      }
      byKw.set(r.keyword, row)
    }
    return NextResponse.json({
      data: Array.from(byKw.values()),
      config: { mapping: { prevRank: prevM ? monthLabel(prevM) : "", currentRank: monthLabel(curM) } },
    }, noCache)
  }

  const [client] = await db.select({ notes: clients.notes }).from(clients).where(eq(clients.id, payload.sub)).limit(1)
  if (!client) return NextResponse.json({ error: "Not found" }, { status: 404 })

  let cfg: { type?: string; data?: RankingRow[]; mapping?: { prevRank: string; currentRank: string } } | null = null
  try { if (client.notes) { const p = JSON.parse(client.notes); if (p?._v === 1) cfg = p.rankingConfig ?? null } } catch {}

  if (cfg?.type === "excel" && Array.isArray(cfg.data)) {
    return NextResponse.json({ data: cfg.data, config: { mapping: cfg.mapping } }, noCache)
  }
  return NextResponse.json({ data: [], config: null }, noCache)
}
