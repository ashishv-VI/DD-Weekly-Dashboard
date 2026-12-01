export const dynamic = "force-dynamic"
import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { verifyClientToken, COOKIE_NAME } from "@/lib/auth/client-auth"
import { getKeywordHistory } from "@/lib/keyword-history"

// GET /api/client/keyword-rankings — month-by-month ranking history (see getKeywordHistory)
export async function GET() {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  if (!token) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })

  const payload = await verifyClientToken(token)
  if (!payload) return NextResponse.json({ error: "Invalid session" }, { status: 401 })

  return NextResponse.json(await getKeywordHistory(payload.sub), { headers: { "Cache-Control": "private, no-store" } })
}
