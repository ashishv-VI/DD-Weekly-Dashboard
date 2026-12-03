export const dynamic = "force-dynamic"
import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/auth"
import { db } from "@/lib/db"
import { clients, users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { getSuperAdminToken } from "@/lib/auth/get-super-admin-token"
import { getGSCProperties, gscHost, pickGSCSiteUrl } from "@/lib/google/gsc"

/**
 * Real connection check for a client's Google integrations, using the same Google
 * account the dashboard fetches data with. "Connected" on the admin page used to mean
 * only "an ID was typed in"; this asks Google whether the data can actually be read.
 */

type State = "ok" | "not_set" | "no_access" | "not_found" | "error"
interface ServiceStatus { state: State; message: string; hint?: string; resolvedSiteUrl?: string }

const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10)

async function googleError(res: Response): Promise<string> {
  try {
    const j = await res.json()
    return j?.error?.message ?? `HTTP ${res.status}`
  } catch { return `HTTP ${res.status}` }
}

async function checkGA4(token: string, propertyId: string | null, account: string, domain: string): Promise<ServiceStatus> {
  if (!propertyId) return { state: "not_set", message: "No Property ID entered." }
  const id = propertyId.trim().replace(/^properties\//, "")
  if (!/^\d+$/.test(id)) return { state: "not_found", message: `"${propertyId}" is not a GA4 Property ID. It should be a number like 390504767 (GA4 → Admin → Property details).` }

  const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${id}:runReport`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ dateRanges: [{ startDate: daysAgo(28), endDate: daysAgo(1) }], metrics: [{ name: "sessions" }] }),
  })
  if (res.ok) {
    const j = await res.json()
    const sessions = Number(j?.rows?.[0]?.metricValues?.[0]?.value ?? 0)
    return { state: "ok", message: `Data is readable — ${sessions.toLocaleString()} sessions in the last 28 days.` }
  }

  const msg = await googleError(res)
  if (res.status === 403 || res.status === 404) {
    // Look for a property the account CAN read that matches this client, to suggest the right ID.
    let hint: string | undefined
    try {
      const s = await fetch("https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200", { headers: { Authorization: `Bearer ${token}` } })
      if (s.ok) {
        const j = await s.json() as { accountSummaries?: { displayName?: string; propertySummaries?: { property?: string; displayName?: string }[] }[] }
        const brand = gscHost(domain).split(".")[0]
        const matches = (j.accountSummaries ?? []).flatMap(a => (a.propertySummaries ?? []).map(p => ({ id: (p.property ?? "").replace("properties/", ""), name: `${a.displayName ?? ""} / ${p.displayName ?? ""}` })))
          .filter(p => brand.length >= 4 && p.name.toLowerCase().replace(/[^a-z0-9]/g, "").includes(brand.replace(/[^a-z0-9]/g, "")))
        if (matches.length) hint = `The account can read: ${matches.map(m => `${m.name} (${m.id})`).join(", ")}. If one of these is this client, use that Property ID.`
      }
    } catch { /* hint is optional */ }
    return {
      state: "no_access",
      message: `${account} cannot read GA4 property ${id}. Add it in GA4 → Admin → Property access management → Add users (Viewer).`,
      hint: hint ?? `Google said: ${msg}`,
    }
  }
  return { state: "error", message: `Google returned an error: ${msg}` }
}

async function checkGSC(token: string, siteUrl: string | null, account: string): Promise<ServiceStatus> {
  if (!siteUrl) return { state: "not_set", message: "No Site URL entered." }
  let available: string[] = []
  try {
    available = (await getGSCProperties(token)).map(s => s.siteUrl ?? "").filter(Boolean)
  } catch (e) {
    return { state: "error", message: `Could not list Search Console properties: ${e instanceof Error ? e.message : String(e)}` }
  }
  const resolved = pickGSCSiteUrl(siteUrl, available)
  if (!available.includes(resolved)) {
    return {
      state: "no_access",
      message: `${account} has no access to "${siteUrl}" in Search Console. Add it in Search Console → Settings → Users and permissions → Add user (Full).`,
      hint: `Tip: for a Domain property the Site URL looks like sc-domain:${gscHost(siteUrl)}`,
    }
  }
  const res = await fetch(`https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(resolved)}/searchAnalytics/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ startDate: daysAgo(30), endDate: daysAgo(3), dimensions: [] }),
  })
  if (!res.ok) return { state: res.status === 403 ? "no_access" : "error", message: `Google returned an error: ${await googleError(res)}`, resolvedSiteUrl: resolved }
  const j = await res.json()
  const clicks = Number(j?.rows?.[0]?.clicks ?? 0), impressions = Number(j?.rows?.[0]?.impressions ?? 0)
  return {
    state: "ok",
    message: `Data is readable — ${clicks.toLocaleString()} clicks, ${impressions.toLocaleString()} impressions in the last ~4 weeks.`,
    resolvedSiteUrl: resolved,
    hint: resolved !== siteUrl ? `Saved URL "${siteUrl}" is not an exact property; the dashboard uses "${resolved}".` : undefined,
  }
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions)
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const [client] = await db.select({ domain: clients.domain, ga4PropertyId: clients.ga4PropertyId, gscSiteUrl: clients.gscSiteUrl })
    .from(clients).where(eq(clients.id, id)).limit(1)
  if (!client) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const [admin] = await db.select({ email: users.email }).from(users).where(eq(users.role, "super_admin")).limit(1)
  const account = admin?.email ?? "The dashboard's Google account"
  const token = await getSuperAdminToken()
  if (!token) {
    const down: ServiceStatus = { state: "error", message: `No Google sign-in available for ${account}. Sign in again at /login.` }
    return NextResponse.json({ account, ga4: down, gsc: down })
  }

  const [ga4, gsc] = await Promise.all([
    checkGA4(token, client.ga4PropertyId, account, client.domain).catch(e => ({ state: "error" as const, message: String(e) })),
    checkGSC(token, client.gscSiteUrl, account).catch(e => ({ state: "error" as const, message: String(e) })),
  ])
  return NextResponse.json({ account, ga4, gsc }, { headers: { "Cache-Control": "no-store" } })
}
