export const dynamic = "force-dynamic"
import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { clients } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { extractGsheetConfig } from "@/lib/gsheet-rankings"
import { syncKeywordRankingsFromSheet } from "@/lib/keyword-rankings-sync"

/**
 * Cron: 1st of every month at 06:00 UTC.
 * Same as pressing "Fetch Data" for every active client that has a Google Sheet linked.
 */
export async function GET(req: Request) {
  const authHeader = req.headers.get("authorization")
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const allClients = await db.select({ id: clients.id, name: clients.name, notes: clients.notes })
    .from(clients)
    .where(eq(clients.status, "active"))

  const results: { client: string; status: string; keywords?: number; months?: number }[] = []

  for (const client of allClients) {
    const cfg = extractGsheetConfig(client.notes)
    if (!cfg) continue
    try {
      const { result, error } = await syncKeywordRankingsFromSheet(client.id, cfg.gsheetUrl, cfg.gsheetTab)
      if (error || !result) results.push({ client: client.name, status: `skipped: ${error}` })
      else results.push({ client: client.name, status: "ok", keywords: result.keywords, months: result.months.length })
    } catch (e) {
      results.push({ client: client.name, status: `db error: ${e instanceof Error ? e.message : String(e)}` })
    }
  }

  return NextResponse.json({ processed: results.length, results })
}
