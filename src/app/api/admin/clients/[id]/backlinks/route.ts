export const dynamic = "force-dynamic"
import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/auth"
import { db } from "@/lib/db"
import { clients } from "@/lib/db/schema"
import { eq } from "drizzle-orm"

interface BacklinkMonth {
  month: string
  count: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isBacklinkMonth(value: unknown): value is BacklinkMonth {
  return isRecord(value)
    && typeof value.month === "string"
    && /^\d{4}-(0[1-9]|1[0-2])$/.test(value.month)
    && typeof value.count === "number"
    && Number.isInteger(value.count)
    && value.count >= 0
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 })
  }
  const values = isRecord(body) ? body.months : null
  if (!Array.isArray(values) || !values.every(isBacklinkMonth)) {
    return NextResponse.json({ error: "Backlink months must include valid YYYY-MM months and non-negative whole-number counts" }, { status: 400 })
  }

  const months = values as BacklinkMonth[]
  if (new Set(months.map(month => month.month)).size !== months.length) {
    return NextResponse.json({ error: "Each month can only have one backlink count" }, { status: 400 })
  }

  const { id } = await params
  const [client] = await db.select({ notes: clients.notes }).from(clients).where(eq(clients.id, id)).limit(1)
  if (!client) return NextResponse.json({ error: "Client not found" }, { status: 404 })

  let parsedNotes: unknown
  try {
    parsedNotes = client.notes ? JSON.parse(client.notes) : null
  } catch {
    parsedNotes = null
  }
  const notes = isRecord(parsedNotes) && parsedNotes._v === 1
    ? parsedNotes
    : {
        _v: 1,
        industry: "",
        country: "",
        assignedTo: "",
        notes: client.notes ?? "",
        logoUrl: "",
        themeColor: "",
        textOnTheme: "",
        rankingConfig: null,
        backlinkMonths: [],
      }

  notes.backlinkMonths = months
  await db.update(clients)
    .set({ notes: JSON.stringify(notes), updatedAt: new Date() })
    .where(eq(clients.id, id))

  return NextResponse.json({ months })
}
