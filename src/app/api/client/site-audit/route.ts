export const dynamic = "force-dynamic"
import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { verifyClientToken, COOKIE_NAME } from "@/lib/auth/client-auth"
import { db } from "@/lib/db"
import { clients } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { getSitemapCandidates, isSiteWideCrawlBlocked, type SiteAuditCheck, type SiteAuditCheckStatus } from "@/lib/site-audit"

interface SiteAuditResult {
  robots: { status: SiteAuditCheckStatus; checks: SiteAuditCheck[] }
  sitemap: { status: SiteAuditCheckStatus; urlCount: number; checks: SiteAuditCheck[] }
  schema: { status: SiteAuditCheckStatus; types: string[]; checks: SiteAuditCheck[] }
}

export async function GET() {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  if (!token) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
  const payload = await verifyClientToken(token)
  if (!payload) return NextResponse.json({ error: "Invalid session" }, { status: 401 })
  const [client] = await db.select().from(clients).where(eq(clients.id, payload.sub)).limit(1)
  if (!client?.domain) return NextResponse.json({ error: "No domain" }, { status: 400 })

  const base = client.domain.startsWith("http") ? client.domain : `https://${client.domain}`
  const origin = base.replace(/\/$/, "")

  const [robotsRes, htmlRes] = await Promise.allSettled([
    fetch(`${origin}/robots.txt`, { headers: { "User-Agent": "Googlebot" }, signal: AbortSignal.timeout(8000) }),
    fetch(`${origin}/`, { headers: { "User-Agent": "Googlebot" }, signal: AbortSignal.timeout(8000) }),
  ])

  // ── Robots.txt ──────────────────────────────────────────────────────────────
  const robotsChecks: SiteAuditCheck[] = []
  let robotsText = ""
  if (robotsRes.status === "fulfilled" && robotsRes.value.ok) {
    robotsText = await robotsRes.value.text()
    if (/<(?:!doctype\s+html|html\b)/i.test(robotsText)) {
      robotsChecks.push({ label: "Could not verify robots.txt", detail: "The server returned an HTML challenge instead of robots.txt contents, so crawl rules could not be checked.", status: "info" })
    } else if (isSiteWideCrawlBlocked(robotsText)) {
      robotsChecks.push({ label: "Google is blocked from your entire site", detail: "Your robots.txt has 'Disallow: /' which prevents Google from indexing anything.", status: "fail" })
    } else {
      robotsChecks.push({ label: "No site-wide crawl block found", detail: "Your robots.txt does not disallow the entire site.", status: "ok" })
    }
    if (!/<(?:!doctype\s+html|html\b)/i.test(robotsText)) {
      robotsChecks.push({ label: "Sitemap discovery", detail: /sitemap\s*:/i.test(robotsText) ? "A sitemap is declared in robots.txt." : "No sitemap is declared in robots.txt; common sitemap locations will also be checked.", status: "info" })
    }
  } else if (robotsRes.status === "fulfilled" && robotsRes.value.status === 404) {
    robotsChecks.push({ label: "No robots.txt file", detail: "This is optional. Google can crawl by default when no robots.txt is present.", status: "info" })
  } else if (robotsRes.status === "fulfilled") {
    robotsChecks.push({ label: "Could not verify robots.txt", detail: `The server returned HTTP ${robotsRes.value.status}; this does not confirm that robots.txt is missing.`, status: "info" })
  } else {
    robotsChecks.push({ label: "Could not verify robots.txt", detail: "The audit request failed before it could read the response, so crawl rules could not be confirmed.", status: "info" })
  }
  const getStatus = (checks: SiteAuditCheck[]): SiteAuditCheckStatus =>
    checks.some(c => c.status === "fail") ? "fail" : checks.some(c => c.status === "warn") ? "warn" : checks.some(c => c.status === "ok") ? "ok" : "info"
  const robotsStatus = getStatus(robotsChecks)

  // ── Sitemap ──────────────────────────────────────────────────────────────────
  const sitemapChecks: SiteAuditCheck[] = []
  let urlCount = 0
  const sitemapCandidates = getSitemapCandidates(origin, robotsText)
  const sitemapResults = await Promise.allSettled(sitemapCandidates.map(async url => {
    const response = await fetch(url, { headers: { "User-Agent": "Googlebot" }, signal: AbortSignal.timeout(8000) })
    return { url, status: response.status, xml: response.ok ? await response.text() : null }
  }))
  const availableSitemaps = sitemapResults.flatMap(result =>
    result.status === "fulfilled" && result.value.status >= 200 && result.value.status < 300 && result.value.xml !== null
      ? [{ url: result.value.url, xml: result.value.xml }]
      : []
  )
  const htmlChallenges = availableSitemaps.filter(({ xml }) => /<(?:!doctype\s+html|html\b)/i.test(xml))
  const parseableSitemaps = availableSitemaps.filter(({ xml }) => !/<(?:!doctype\s+html|html\b)/i.test(xml))
  const validSitemap = parseableSitemaps.find(({ xml }) => /<(?:[\w.-]+:)?(?:urlset|sitemapindex)\b/i.test(xml))
  const sitemap = validSitemap ?? parseableSitemaps[0]
  if (sitemap) {
    const { xml } = sitemap
    const matches = xml.match(/<(?:[\w.-]+:)?loc\b/gi)
    urlCount = matches ? matches.length : 0
    sitemapChecks.push({ label: "Sitemap exists and is working", detail: `Found at ${sitemap.url} — ${urlCount} entries listed.`, status: "ok" })
    const isValidXml = /<(?:[\w.-]+:)?(?:urlset|sitemapindex)\b/i.test(xml)
    sitemapChecks.push(isValidXml
      ? { label: "Format is correct", detail: "Google can read it without any errors.", status: "ok" }
      : { label: "Sitemap format has issues", detail: "The response does not look like a valid sitemap XML document.", status: "fail" }
    )
  } else {
    const failedRequests = sitemapResults.filter(result => result.status === "rejected").length
    const blockedResponses = sitemapResults.flatMap(result =>
      result.status === "fulfilled" && result.value.status !== 404 ? [result.value.status] : []
    )
    const wasBlocked = blockedResponses.length > 0 || htmlChallenges.length > 0
    const failureDetail = wasBlocked
      ? `The server blocked or challenged the audit request${blockedResponses.length > 0 ? ` (HTTP ${[...new Set(blockedResponses)].join(", ")})` : ""}; this does not confirm that the sitemap is missing.`
      : failedRequests > 0
        ? "The audit could not reach one or more sitemap locations, so it cannot confirm whether a sitemap exists."
        : "A sitemap was not found at the checked locations. A sitemap can help discovery, but is optional and its absence does not prevent crawling."
    sitemapChecks.push({
      label: wasBlocked || failedRequests > 0 ? "Could not verify a sitemap" : "No sitemap found at checked locations",
      detail: failureDetail,
      status: "info",
    })
  }
  const sitemapStatus = getStatus(sitemapChecks)

  // ── Schema ───────────────────────────────────────────────────────────────────
  const schemaChecks: SiteAuditCheck[] = []
  const schemaTypes: string[] = []
  if (htmlRes.status === "fulfilled" && htmlRes.value.ok) {
    const html = await htmlRes.value.text()
    if (/<(?:!doctype\s+html|html\b)/i.test(html)) {
      const scripts = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
      if (scripts.length > 0) {
        let invalidJson = false
        for (const s of scripts) {
          try {
            const parsed = JSON.parse(s[1])
            const records = Array.isArray(parsed) ? parsed : [parsed]
            for (const record of records) {
              const graph = record && typeof record === "object" ? (record as { "@graph"?: unknown })["@graph"] : undefined
              for (const item of graph ? [record, ...(Array.isArray(graph) ? graph : [graph])] : [record]) {
                const type = item && typeof item === "object" ? (item as { "@type"?: unknown })["@type"] : undefined
                if (typeof type === "string") schemaTypes.push(type)
                else if (Array.isArray(type)) schemaTypes.push(...type.filter((value): value is string => typeof value === "string"))
              }
            }
          } catch {
            invalidJson = true
          }
        }
        schemaChecks.push({ label: "Structured data is present", detail: `Found: ${schemaTypes.join(", ") || "JSON-LD data"}.`, status: "ok" })
        schemaChecks.push(invalidJson
          ? { label: "Some structured data is invalid JSON", detail: "At least one JSON-LD script could not be parsed.", status: "fail" }
          : { label: "Structured data is valid JSON", detail: "The JSON-LD scripts could be parsed successfully.", status: "ok" }
        )
      } else {
        schemaChecks.push({ label: "No structured data detected", detail: "Structured data can enhance eligible search results, but it is optional and its absence does not prevent crawling or indexing.", status: "info" })
      }
    } else {
      schemaChecks.push({ label: "Could not check structured data", detail: "The server returned a non-HTML response for the homepage, so structured data could not be checked.", status: "info" })
    }
  } else {
    const detail = htmlRes.status === "fulfilled"
      ? `The server returned HTTP ${htmlRes.value.status}; structured data could not be verified.`
      : "The audit request failed before it could read the homepage response, so structured data could not be verified."
    schemaChecks.push({ label: "Could not check structured data", detail, status: "info" })
  }
  const schemaStatus = getStatus(schemaChecks)

  const result: SiteAuditResult = {
    robots: { status: robotsStatus, checks: robotsChecks },
    sitemap: { status: sitemapStatus, urlCount, checks: sitemapChecks },
    schema: { status: schemaStatus, types: schemaTypes, checks: schemaChecks },
  }
  return NextResponse.json(result, {
    headers: { "Cache-Control": "no-store, max-age=0" },
  })
}
