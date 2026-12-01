export const dynamic = "force-dynamic"
import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { verifyClientToken, COOKIE_NAME } from "@/lib/auth/client-auth"
import { db } from "@/lib/db"
import { clients } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { getKeywordHistory } from "@/lib/keyword-history"

interface RankingRow { keyword: string; prevRank: number | null; currentRank: number | null; volume: number | null; url: string; location: string }

const monthLabel = (m: string) => {
  const [y, mo] = m.split("-")
  return new Date(parseInt(y), parseInt(mo) - 1, 1).toLocaleDateString("en-GB", { month: "short", year: "numeric" })
}

/**
 * Latest month vs previous month, one row per keyword. Feeds the health score and the
 * older rankings view. Built from ranking history (Google Sheet, live + saved); clients
 * that only have an old Excel snapshot without history fall back to that snapshot.
 */
export async function GET() {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  if (!token) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
  const payload = await verifyClientToken(token)
  if (!payload) return NextResponse.json({ error: "Invalid session" }, { status: 401 })

  const noCache = { headers: { "Cache-Control": "private, no-store" } }
  const history = await getKeywordHistory(payload.sub)

  if (history.months.length > 0) {
    const [curM, prevM] = history.months
    const data: RankingRow[] = history.keywords
      .filter(kw => curM in history.data[kw])
      .map(kw => ({
        keyword: kw,
        currentRank: history.data[kw][curM],
        prevRank: prevM ? (history.data[kw][prevM] ?? null) : null,
        volume: history.meta[kw]?.volume ?? null,
        url: history.meta[kw]?.url ?? "",
        location: "",
      }))
    return NextResponse.json({
      data,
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
