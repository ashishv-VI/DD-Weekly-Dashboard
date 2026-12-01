export const dynamic = "force-dynamic"
import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/auth"
import { db } from "@/lib/db"
import { clients } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { extractGsheetConfig, extractSheetId } from "@/lib/gsheet-rankings"
import { syncKeywordRankingsFromSheet } from "@/lib/keyword-rankings-sync"

/**
 * POST /api/admin/clients/[id]/sync-keyword-rankings
 *
 * Body:
 *   {}                                  → fetch from the saved sheet link
 *   { gsheetUrl, gsheetTab }            → fetch from this link and, if it works, save it as the client's sheet
 *                                         gsheetTab: "" = auto-detect, "Sheet1", or "Non-Brand, Brand"
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const [client] = await db
    .select({ id: clients.id, notes: clients.notes })
    .from(clients)
    .where(eq(clients.id, id))
    .limit(1)
  if (!client) return NextResponse.json({ error: "Client not found" }, { status: 404 })

  const body = await req.json().catch(() => ({})) as { gsheetUrl?: string; gsheetTab?: string }
  const newUrl = body.gsheetUrl?.trim()
  const saved = extractGsheetConfig(client.notes)

  const gsheetUrl = newUrl || saved?.gsheetUrl
  // blank = read every tab that looks like a ranking table
  const gsheetTab = (newUrl ? body.gsheetTab?.trim() : saved?.gsheetTab) ?? ""
  if (!gsheetUrl) return NextResponse.json({ error: "Add a Google Sheet link first." }, { status: 400 })
  if (!extractSheetId(gsheetUrl)) return NextResponse.json({ error: "That is not a Google Sheets link." }, { status: 400 })

  const { result, error } = await syncKeywordRankingsFromSheet(id, gsheetUrl, gsheetTab)
  if (error || !result) return NextResponse.json({ error }, { status: 400 })

  const fetchedAt = new Date().toISOString()
  const rankingConfig = {
    type: "gsheet" as const,
    gsheetUrl,
    gsheetTab,
    columns: result.columns,
    rowCount: result.keywords,
    lastFetchedAt: fetchedAt,
    updatedAt: fetchedAt.slice(0, 10),
  }

  let notesObj: Record<string, unknown>
  try {
    const parsed = client.notes ? JSON.parse(client.notes) : null
    notesObj = parsed && parsed._v === 1 ? parsed : { _v: 1, notes: client.notes ?? "" }
  } catch {
    notesObj = { _v: 1, notes: client.notes ?? "" }
  }
  notesObj.rankingConfig = rankingConfig
  await db.update(clients).set({ notes: JSON.stringify(notesObj), updatedAt: new Date() }).where(eq(clients.id, id))

  return NextResponse.json({ success: true, rankingConfig, ...result })
}
