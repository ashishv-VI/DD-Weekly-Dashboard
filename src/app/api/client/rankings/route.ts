export const dynamic = "force-dynamic"
import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { verifyClientToken, COOKIE_NAME } from "@/lib/auth/client-auth"
import { db } from "@/lib/db"
import { clients } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { getKeywordHistory } from "@/lib/keyword-history"

interface RankingRow { keyword: string; prevRank: number | null; currentRank: number | null; baselineRank?: number | null; volume: number | null; url: string; location: string }

const monthLabel = (m: string) => {
  const [y, mo] = m.split("-")
  return new Date(parseInt(y), parseInt(mo) - 1, 1).toLocaleDateString("en-GB", { month: "short", year: "numeric" })
}

/**
 * Latest month vs previous month, one row per keyword. Feeds the health score and the
 * older rankings view. Built from ranking history (Google Sheet, live + saved); clients
 * that only have an old Excel snapshot without history fall back to that snapshot.
 */
export async function GET(req: Request) {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  if (!token) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
  const payload = await verifyClientToken(token)
  if (!payload) return NextResponse.json({ error: "Invalid session" }, { status: 401 })

  const noCache = { headers: { "Cache-Control": "private, no-store" } }
  const history = await getKeywordHistory(payload.sub)

  if (history.months.length > 0) {
    const requestedScoreMonth = new URL(req.url).searchParams.get("scoreMonth")
    const validRequestedMonth = requestedScoreMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(requestedScoreMonth)
    const requestedIndex = validRequestedMonth ? history.months.indexOf(requestedScoreMonth) : 0
    const nearestOlderIndex = validRequestedMonth
      ? history.months.findIndex(month => month < requestedScoreMonth)
      : 0
    const scoreMonthIndex = requestedIndex >= 0 ? requestedIndex : nearestOlderIndex

    const rowsForMonth = (index: number): RankingRow[] => {
      const currentMonth = history.months[index]
      const previousMonth = history.months[index + 1]
      const monthsThroughCurrent = history.months.slice(index).reverse()
      return history.keywords
        .filter(keyword => currentMonth in history.data[keyword])
        .map(keyword => ({
          keyword,
          currentRank: history.data[keyword][currentMonth],
          prevRank: previousMonth ? (history.data[keyword][previousMonth] ?? null) : null,
          baselineRank: monthsThroughCurrent.map(month => history.data[keyword][month]).find(rank => rank !== null) ?? null,
          volume: history.meta[keyword]?.volume ?? null,
          url: history.meta[keyword]?.url ?? "",
          location: "",
        }))
    }

    const data = rowsForMonth(0)
    return NextResponse.json({
      data,
      scoreData: scoreMonthIndex >= 0 ? rowsForMonth(scoreMonthIndex) : [],
      previousScoreData: scoreMonthIndex >= 0 && scoreMonthIndex + 1 < history.months.length
        ? rowsForMonth(scoreMonthIndex + 1)
        : [],
      config: { mapping: { prevRank: history.months[1] ? monthLabel(history.months[1]) : "", currentRank: monthLabel(history.months[0]) } },
    }, noCache)
  }

  const [client] = await db.select({ notes: clients.notes }).from(clients).where(eq(clients.id, payload.sub)).limit(1)
  if (!client) return NextResponse.json({ error: "Not found" }, { status: 404 })

  let cfg: { type?: string; data?: RankingRow[]; mapping?: { prevRank: string; currentRank: string } } | null = null
  try { if (client.notes) { const p = JSON.parse(client.notes); if (p?._v === 1) cfg = p.rankingConfig ?? null } } catch {}

  if (cfg?.type === "excel" && Array.isArray(cfg.data)) {
    return NextResponse.json({ data: cfg.data, scoreData: cfg.data, previousScoreData: [], config: { mapping: cfg.mapping } }, noCache)
  }
  return NextResponse.json({ data: [], config: null }, noCache)
}
