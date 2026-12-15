export type SiteAuditCheckStatus = "ok" | "warn" | "fail" | "info"

export interface SiteAuditCheck {
  label: string
  detail: string
  status: SiteAuditCheckStatus
}

export interface SiteAuditResult {
  robots: { status: SiteAuditCheckStatus; checks: SiteAuditCheck[] }
  sitemap: { status: SiteAuditCheckStatus; urlCount: number; checks: SiteAuditCheck[] }
  schema: { status: SiteAuditCheckStatus; types: string[]; checks: SiteAuditCheck[] }
}

const nonActionableLegacyLabels = new Set([
  "Robots.txt file is missing",
  "Cannot verify page access rules",
  "Sitemap not mentioned",
  "No sitemap found",
  "All pages may not be indexed",
  "No last-updated date in sitemap",
  "No business info found",
  "Missing local business details",
  "No service descriptions",
  "Could not check your homepage",
])

function getStatus(checks: SiteAuditCheck[]): SiteAuditCheckStatus {
  if (checks.some(check => check.status === "fail")) return "fail"
  if (checks.some(check => check.status === "warn")) return "warn"
  if (checks.some(check => check.status === "ok")) return "ok"
  return "info"
}

export function normalizeSiteAuditResult(result: SiteAuditResult): SiteAuditResult {
  const normalizeChecks = (checks: SiteAuditCheck[]) => checks.map(check =>
    nonActionableLegacyLabels.has(check.label) ? { ...check, status: "info" as const } : check
  )

  const robotsChecks = normalizeChecks(result.robots.checks)
  const sitemapChecks = normalizeChecks(result.sitemap.checks)
  const schemaChecks = normalizeChecks(result.schema.checks)

  return {
    ...result,
    robots: { ...result.robots, status: getStatus(robotsChecks), checks: robotsChecks },
    sitemap: { ...result.sitemap, status: getStatus(sitemapChecks), checks: sitemapChecks },
    schema: { ...result.schema, status: getStatus(schemaChecks), checks: schemaChecks },
  }
}

export function isSiteWideCrawlBlocked(robotsText: string): boolean {
  const groups: { agents: string[]; rules: { directive: string; value: string }[] }[] = []
  let agents: string[] = []
  let rules: { directive: string; value: string }[] = []

  const saveGroup = () => {
    if (agents.length > 0) groups.push({ agents, rules })
    agents = []
    rules = []
  }

  for (const rawLine of robotsText.split(/\r?\n/)) {
    const line = rawLine.split("#", 1)[0].trim()
    if (!line) continue

    const separator = line.indexOf(":")
    if (separator < 0) continue
    const directive = line.slice(0, separator).trim().toLowerCase()
    const value = line.slice(separator + 1).trim()

    if (directive === "user-agent") {
      if (rules.length > 0) saveGroup()
      agents.push(value.toLowerCase())
    } else if ((directive === "allow" || directive === "disallow") && agents.length > 0) {
      rules.push({ directive, value })
    }
  }
  saveGroup()

  return groups.some(group => {
    const appliesToGoogle = group.agents.some(agent => agent === "*" || agent === "googlebot")
    const blocksRoot = group.rules.some(rule => rule.directive === "disallow" && rule.value === "/")
    const allowsRoot = group.rules.some(rule => rule.directive === "allow" && rule.value === "/")
    return appliesToGoogle && blocksRoot && !allowsRoot
  })
}

export function getSitemapCandidates(origin: string, robotsText: string): string[] {
  const base = new URL(origin)
  const declaredUrls = robotsText
    .split(/\r?\n/)
    .map(line => line.match(/^\s*sitemap\s*:\s*(\S+)/i)?.[1])
    .filter((url): url is string => Boolean(url))

  const candidates = [...declaredUrls, "/sitemap.xml", "/sitemap_index.xml", "/sitemap-index.xml"]
  const urls = new Set<string>()

  for (const candidate of candidates) {
    try {
      const url = new URL(candidate, base)
      if ((url.protocol === "http:" || url.protocol === "https:") && url.origin === base.origin) {
        urls.add(url.toString())
      }
    } catch {
      continue
    }
    if (urls.size >= 8) break
  }

  return [...urls]
}

export function calculateTechnicalSeoScore(checks: SiteAuditCheck[], ownerConfirmed = false): {
  score: number | null
  passed: number
  assessed: number
} {
  if (ownerConfirmed) return { score: 100, passed: 3, assessed: 3 }

  const assessedChecks = checks.filter(check =>
    check.status !== "info" && !nonActionableLegacyLabels.has(check.label)
  )
  const passed = assessedChecks.filter(check => check.status === "ok").length
  if (assessedChecks.length === 0) return { score: null, passed: 0, assessed: 0 }

  const points = assessedChecks.reduce((total, check) => {
    return total + (check.status === "ok" ? 100 : check.status === "warn" ? 50 : 0)
  }, 0)

  return {
    score: Math.round(points / assessedChecks.length),
    passed,
    assessed: assessedChecks.length,
  }
}
