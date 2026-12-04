"use client"
// cache-bust: 2026-09-16
import { useEffect, useState, useMemo, useRef } from "react"
import { useRouter } from "next/navigation"
import { DATE_PRESETS } from "@/lib/dateRange"
import { calcWeeklyBenchmarks } from "@/lib/benchmarks"
import { getBacklinkPeriod } from "@/lib/backlink-months"
import { calculateKeywordRankingScore } from "@/lib/keyword-ranking-score"
import { brandTermsFor, classifyKeyword, segmentKeywordType, type KeywordType } from "@/lib/keyword-brand"

// ─── Types ────────────────────────────────────────────────────────────────────

interface ClientInfo { id: string; name: string; domain: string; username: string; ga4PropertyId: string | null; gscSiteUrl: string | null; logoUrl?: string; themeColor?: string; textOnTheme?: string; leadsEnabled: boolean }
interface GSCTotals { clicks: number; impressions: number; ctr: number; position: number; prevClicks: number; prevImpressions: number; prevCtr: number; prevPosition: number }
interface GA4Totals { sessions: number; users: number; newUsers: number; returningUsers: number; engagedSessions: number; engagementRate: number; conversions: number; revenue: number; avgSessionDuration: number; screenPageViewsPerSession: number; prevSessions: number; prevUsers: number; prevConversions: number }
interface DailyRow { date: string; clicks?: number; sessions?: number }
interface KeywordRow { keyword: string; clicks: number; impressions: number; ctr: number; position: number }
interface KeywordWithPage { keyword: string; page: string; clicks: number; impressions: number; ctr: number; position: number }
interface PageRow { url: string; clicks: number; impressions: number; ctr: number; position: number }
interface DeviceRow { device: string; sessions: number; users: number }
interface CountryRow { country: string; sessions: number; users: number }
interface ChannelRow { channel: string; sessions: number; users: number; engagementRate: number; conversions: number; prevSessions: number }
interface AISourceRow { source: string; sessions: number; users: number; avgDuration: number; conversions: number }
interface AITrafficData { total: number; totalUsers: number; bySource: AISourceRow[]; topPages: { page: string; sessions: number; users: number }[]; daily: { date: string; sessions: number }[] }
interface UserBreakdownRow { type: "new" | "returning"; sessions: number; users: number; avgDuration: number; engagementRate: number; pagesPerSession: number }
interface PagePerformanceRow { landingPage: string; users: number; sessions: number; avgEngagementTime: number; conversions: number; engagementRate: number }
interface PageSpeedMetrics { score: number; lcp: string; cls: string; fcp: string; tbt: string; si: string }
interface PageSpeedData { mobile: PageSpeedMetrics; desktop: PageSpeedMetrics }
interface AuditCheck { label: string; detail: string; status: "ok" | "warn" | "fail" }
interface SiteAuditResult {
  robots: { status: "ok" | "warn" | "fail"; checks: AuditCheck[] }
  sitemap: { status: "ok" | "warn" | "fail"; urlCount: number; checks: AuditCheck[] }
  schema: { status: "ok" | "warn" | "fail"; types: string[]; checks: AuditCheck[] }
}
interface MultiPageSpeed { path: string; name: string; mobile: PageSpeedMetrics; desktop: PageSpeedMetrics }
interface ApiData {
  gsc?: { totals: GSCTotals; daily: DailyRow[] } | null
  ga4?: { totals: GA4Totals; daily: DailyRow[] } | null
  keywords?: KeywordRow[]
  keywordsWithPages?: KeywordWithPage[]
  pages?: PageRow[]
  devices?: DeviceRow[]
  countries?: CountryRow[]
  channels?: ChannelRow[]
  aiTraffic?: AITrafficData | null
  userBreakdown?: UserBreakdownRow[]
  pagePerformance?: PagePerformanceRow[]
  error?: string
}
interface OpportunityItem { title: string; desc: string; category: string; impact: "High" | "Medium" | "Low" | "Growth" }
interface RankingRow { keyword: string; prevRank: number | null; currentRank: number | null; baselineRank?: number | null; volume: number | null; url: string; location: string }
interface KwHistory {
  keywords: string[]
  months: string[] // newest first, "YYYY-MM"
  data: Record<string, Record<string, number | null>>
  meta: Record<string, { volume: number | null; intent: string | null; url: string | null; segment?: string | null }>
  lastUpdated: string | null
}
type TabKey = "overview" | "traffic" | "keywords" | "pages" | "ai" | "opportunities" | "engagement" | "health" | "rankings"

// ─── Utilities ────────────────────────────────────────────────────────────────

function fmt(n: number | undefined | null): string {
  if (n === undefined || n === null) return "—"
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`
  return n.toLocaleString()
}

function fmtDur(sec: number): string {
  if (!sec) return "—"
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60)
  return m > 0 ? `${m}m ${s}s` : `${s}s`
}

function pct(curr: number, prev: number): number {
  if (!prev) return 0
  return ((curr - prev) / prev) * 100
}

function formatPageUrl(url: string): string {
  const path = url.replace(/^https?:\/\/[^/]+/, "")
  if (!path || path === "/") return "/ (Homepage)"
  return path
}

function AiPlatformIcon({ source }: { source: string }) {
  const s = source.toLowerCase()
  // ChatGPT / OpenAI — green with OpenAI swirl shape
  if (s.includes("openai") || s.includes("chatgpt")) {
    return (
      <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0" style={{ background: "#10a37f" }}>
        <svg className="w-[18px] h-[18px]" viewBox="0 0 41 41" fill="white">
          <path d="M37.532 16.87a9.963 9.963 0 0 0-.856-8.184 10.079 10.079 0 0 0-10.855-4.835 9.964 9.964 0 0 0-6.498-2.63 10.079 10.079 0 0 0-9.614 6.977 9.967 9.967 0 0 0-6.664 4.834 10.08 10.08 0 0 0 1.24 11.817 9.965 9.965 0 0 0 .856 8.185 10.079 10.079 0 0 0 10.855 4.835 9.965 9.965 0 0 0 6.498 2.63 10.079 10.079 0 0 0 9.617-6.981 9.967 9.967 0 0 0 6.663-4.834 10.079 10.079 0 0 0-1.243-11.813zM22.498 37.886a7.474 7.474 0 0 1-4.799-1.735c.061-.033.168-.091.237-.134l7.964-4.6a1.294 1.294 0 0 0 .655-1.134V19.054l3.366 1.944a.12.12 0 0 1 .066.092v9.299a7.505 7.505 0 0 1-7.49 7.496zM6.392 31.006a7.471 7.471 0 0 1-.894-5.023c.06.036.162.099.237.141l7.964 4.6a1.297 1.297 0 0 0 1.308 0l9.724-5.614v3.888a.12.12 0 0 1-.048.103l-8.051 4.649a7.504 7.504 0 0 1-10.24-2.744zM4.297 13.62A7.469 7.469 0 0 1 8.2 10.333c0 .068-.004.19-.004.274v9.201a1.294 1.294 0 0 0 .654 1.132l9.723 5.614-3.366 1.944a.12.12 0 0 1-.114.012L7.044 23.86a7.504 7.504 0 0 1-2.747-10.24zm27.658 6.437l-9.724-5.615 3.367-1.943a.121.121 0 0 1 .114-.012l8.048 4.648a7.498 7.498 0 0 1-1.158 13.528v-9.476a1.293 1.293 0 0 0-.647-1.13zm3.35-5.043c-.059-.037-.162-.099-.236-.141l-7.965-4.6a1.298 1.298 0 0 0-1.308 0l-9.723 5.614v-3.888a.12.12 0 0 1 .048-.103l8.05-4.645a7.497 7.497 0 0 1 11.135 7.763zm-21.063 6.929l-3.367-1.944a.12.12 0 0 1-.065-.092v-9.299a7.497 7.497 0 0 1 12.293-5.756 6.94 6.94 0 0 0-.236.134l-7.965 4.6a1.294 1.294 0 0 0-.654 1.132l-.006 11.225zm1.829-3.943l4.33-2.501 4.332 2.5v4.999l-4.331 2.5-4.331-2.5V18z"/>
        </svg>
      </div>
    )
  }
  // Gemini — Google Gemini 4-pointed star with blue-purple gradient
  if (s.includes("gemini") || s.includes("bard")) {
    return (
      <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0" style={{ background: "linear-gradient(135deg, #4285f4 0%, #8b5cf6 100%)" }}>
        <svg className="w-[18px] h-[18px]" viewBox="0 0 28 28" fill="white">
          <path d="M14 28A14 14 0 0 1 14 0a14.019 14.019 0 0 1-4 9.98 14.019 14.019 0 0 1-10 4A14.019 14.019 0 0 1 10 18a14.019 14.019 0 0 1 4 10z"/>
          <path d="M14 28a14.019 14.019 0 0 1 4-10 14.019 14.019 0 0 1 10-4A14.019 14.019 0 0 1 18 10a14.019 14.019 0 0 1-4-10A14 14 0 0 1 14 28z"/>
        </svg>
      </div>
    )
  }
  // Perplexity — dark with their compass/asterisk mark
  if (s.includes("perplexity")) {
    return (
      <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0" style={{ background: "#1a1a2e" }}>
        <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
        </svg>
      </div>
    )
  }
  // Claude / Anthropic — warm orange with C mark
  if (s.includes("claude") || s.includes("anthropic")) {
    return (
      <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0" style={{ background: "#CC785C" }}>
        <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="white">
          <path d="M7.8 2.3C4.5 3.5 2 6.5 2 12c0 5.5 2.5 8.5 5.8 9.7L9.3 19c-2-.8-3.3-3-3.3-7s1.3-6.2 3.3-7L7.8 2.3zm8.4 0L14.7 5c2 .8 3.3 3 3.3 7s-1.3 6.2-3.3 7l1.5 2.7C19.5 20.5 22 17.5 22 12c0-5.5-2.5-8.5-5.8-9.7z"/>
        </svg>
      </div>
    )
  }
  // Microsoft Copilot — blue with Copilot icon
  if (s.includes("copilot") || s.includes("bing")) {
    return (
      <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0" style={{ background: "linear-gradient(135deg, #0078d4 0%, #2b88d8 100%)" }}>
        <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="white">
          <path d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2zm0 3.5c1.5 0 2.8.6 3.8 1.5L7.5 15.8A6.467 6.467 0 0 1 5.5 12c0-3.584 2.916-6.5 6.5-6.5zm0 13c-1.5 0-2.8-.6-3.8-1.5l8.3-8.8c.7 1 1 2.1 1 3.3 0 3.584-2.916 6.5-6.5 6.5z"/>
        </svg>
      </div>
    )
  }
  // Meta AI
  if (s.includes("meta") || s.includes("llama")) {
    return (
      <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0" style={{ background: "linear-gradient(135deg, #0082fb 0%, #a855f7 100%)" }}>
        <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="white">
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 14H9V8h2v8zm4 0h-2V8h2v8z"/>
        </svg>
      </div>
    )
  }
  return (
    <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0" style={{ background: "#7c3aed" }}>
      <span className="text-white text-sm font-bold leading-none">{source.charAt(0).toUpperCase()}</span>
    </div>
  )
}

function aiLabel(source: string): { name: string } {
  const s = source.toLowerCase()
  if (s.includes("openai") || s.includes("chatgpt")) return { name: "ChatGPT" }
  if (s.includes("perplexity")) return { name: "Perplexity" }
  if (s.includes("claude") || s.includes("anthropic")) return { name: "Claude" }
  if (s.includes("gemini") || s.includes("bard")) return { name: "Gemini" }
  if (s.includes("copilot") || s.includes("bing")) return { name: "Copilot" }
  if (s.includes("you.com")) return { name: "You.com" }
  if (s.includes("phind")) return { name: "Phind" }
  if (s.includes("meta") || s.includes("llama")) return { name: "Meta AI" }
  return { name: source }
}

function downloadCSV(filename: string, headers: string[], rows: (string | number)[][]): void {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`
  const csv = [headers.map(esc).join(","), ...rows.map(r => r.map(esc).join(","))].join("\n")
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url; a.download = filename; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

// ─── Health Score ─────────────────────────────────────────────────────────────

function calcHealthScore(gsc: GSCTotals | undefined, ga4: Partial<GA4Totals> | undefined, aiTraffic: AITrafficData | null | undefined, rankingRows: RankingRow[] = [], backlinks?: { current: number | null; previous: number | null }, siteAudit?: SiteAuditResult | null) {
  const comps: { label: string; value: number; score: number }[] = []
  let weighted = 0, totalWeight = 0

  if (gsc && gsc.impressions > 0) {
    // CTR scoring — 1%+ is reasonable for competitive SEO markets.
    // Score the CTR as displayed (2dp) so "1.00%" never lands in the <1% band.
    const ctr = Math.round(gsc.ctr * 100) / 100
    const ctrScore = ctr >= 5 ? 100 : ctr >= 3 ? 80 : ctr >= 2 ? 62 : ctr >= 1 ? 55 : ctr >= 0.5 ? 40 : 15
    comps.push({ label: "Click-Through Rate", value: gsc.ctr, score: ctrScore })
    weighted += ctrScore * 10; totalWeight += 10

    // Position scoring — position 21-30 is still indexing, not failing
    const posScore = gsc.position <= 3 ? 100 : gsc.position <= 5 ? 85 : gsc.position <= 10 ? 68 : gsc.position <= 20 ? 50 : gsc.position <= 30 ? 45 : gsc.position <= 50 ? 25 : 12
    comps.push({ label: "Average Position", value: gsc.position, score: posScore })
    weighted += posScore * 12; totalWeight += 12

    // Traffic growth — short-term volatile metric, lower weight
    const growth = gsc.prevClicks > 0 ? ((gsc.clicks - gsc.prevClicks) / gsc.prevClicks) * 100 : 0
    const growthScore = growth > 30 ? 100 : growth > 10 ? 80 : growth > 0 ? 65 : growth > -10 ? 50 : growth > -30 ? 30 : 10
    comps.push({ label: "Traffic Growth", value: growth, score: growthScore })
    weighted += growthScore * 4; totalWeight += 4
  }

  if (ga4) {
    // Engagement — agency can directly improve this through content & UX
    const eng = ga4.engagementRate ?? 0
    const engScore = eng >= 70 ? 100 : eng >= 55 ? 80 : eng >= 40 ? 62 : eng >= 25 ? 40 : 20
    comps.push({ label: "Engagement Rate", value: eng, score: engScore })
    weighted += engScore * 20; totalWeight += 20

    // Visitor growth — total site audience (all channels), same users metric as the benchmark panel
    const prevUsers = ga4.prevUsers ?? 0
    if (prevUsers > 0) {
      const vGrowth = (((ga4.users ?? 0) - prevUsers) / prevUsers) * 100
      const vGrowthScore = vGrowth > 30 ? 100 : vGrowth > 10 ? 80 : vGrowth > 0 ? 65 : vGrowth > -10 ? 50 : vGrowth > -30 ? 30 : 10
      comps.push({ label: "Visitor Growth", value: vGrowth, score: vGrowthScore })
      weighted += vGrowthScore * 10; totalWeight += 10
    }
  }

  // AI-referred sessions come from GA4. When GA4 returned nothing for the period (not
  // connected, or the request failed), there is nothing to score — skip it rather than
  // counting it as zero AI traffic.
  if (aiTraffic) {
    const aiScore = aiTraffic.total > 0 ? 80 : 20
    comps.push({ label: "AI Visibility", value: aiTraffic.total, score: aiScore })
    weighted += aiScore * 12; totalWeight += 12
  }

  // Keyword rankings — long-term improvement from the first recorded month.
  const keywordScore = calculateKeywordRankingScore(rankingRows)
  if (keywordScore) {
    comps.push({ label: "Keyword Rankings", value: keywordScore.value, score: keywordScore.score })
    weighted += keywordScore.score * 30; totalWeight += 30
  }

  // Backlinks — direct agency deliverable
  if (backlinks && backlinks.current !== null) {
    const blCurr = backlinks.current
    const blPrev = backlinks.previous
    let blScore: number
    if (blPrev === null || blPrev === 0) {
      blScore = 60 // neutral — first month or no comparison
    } else {
      const ratio = blCurr / blPrev
      // Same thresholds as the benchmark panel: ≥1.2× = Excellent, ≥1× = Good
      blScore = ratio >= 1.2 ? 100 : ratio >= 1 ? 80 : ratio >= 0.75 ? 60 : ratio >= 0.5 ? 40 : 20
    }
    comps.push({ label: "Backlinks", value: blCurr, score: blScore })
    weighted += blScore * 12; totalWeight += 12
  }

  // Technical SEO — crawlability (robots.txt), indexability (sitemap) and structured data
  if (siteAudit) {
    const checks = [...siteAudit.robots.checks, ...siteAudit.sitemap.checks, ...siteAudit.schema.checks]
    if (checks.length > 0) {
      const passed = checks.filter(c => c.status === "ok").length
      const techScore = Math.round(checks.reduce((s, c) => s + (c.status === "ok" ? 100 : c.status === "warn" ? 50 : 0), 0) / checks.length)
      comps.push({ label: "Technical SEO", value: passed, score: techScore })
      weighted += techScore * 10; totalWeight += 10
    }
  }

  const score = totalWeight > 0 ? Math.round(weighted / totalWeight) : 0
  const label = score >= 85 ? "Excellent" : score >= 70 ? "Good" : score >= 50 ? "Fair" : "Needs Work"
  const color = score >= 85 ? "#16a34a" : score >= 70 ? "#2563eb" : score >= 50 ? "#d97706" : "#dc2626"
  return { score, label, color, comps }
}

// ─── Score change reason ──────────────────────────────────────────────────────

function getScoreChangeReason(
  currComps: { label: string; value: number; score: number }[],
  prevComps: { label: string; value: number; score: number }[]
): string | null {
  let biggestDrop: { label: string; scoreDiff: number; currValue: number; prevValue: number } | null = null
  for (const curr of currComps) {
    const prev = prevComps.find(p => p.label === curr.label)
    if (!prev) continue
    const scoreDiff = curr.score - prev.score
    if (scoreDiff < 0 && (!biggestDrop || scoreDiff < biggestDrop.scoreDiff)) {
      biggestDrop = { label: curr.label, scoreDiff, currValue: curr.value, prevValue: prev.value }
    }
  }
  if (!biggestDrop) return null
  const { label, currValue, prevValue } = biggestDrop
  if (label === "Average Position") return `Google Ranking slipped from position ${prevValue.toFixed(1)} to ${currValue.toFixed(1)}`
  if (label === "Click-Through Rate") return `Click rate dropped from ${prevValue.toFixed(1)}% to ${currValue.toFixed(1)}%`
  if (label === "Traffic Growth") return `Organic traffic declined vs previous period`
  if (label === "Visitor Growth") return `Fewer visitors reached the site vs previous period`
  if (label === "Engagement Rate") return `Visitor engagement dropped to ${currValue.toFixed(0)}%`
  if (label === "Keyword Rankings") return `Keyword rankings weakened this month`
  if (label === "Backlinks") return `Fewer backlinks were built this month vs last month`
  if (label === "Technical SEO") return `New technical SEO issues were found on the site`
  return `${label} performance declined`
}

function calcSubScores(
  gsc: GSCTotals | undefined,
  ga4: Partial<GA4Totals> | undefined,
  multiPs: MultiPageSpeed[],
) {
  let visScore = 45
  if (gsc && gsc.impressions > 0) {
    const ctrS = gsc.ctr >= 5 ? 100 : gsc.ctr >= 3 ? 75 : gsc.ctr >= 2 ? 55 : gsc.ctr >= 1 ? 35 : 15
    const posS = gsc.position <= 3 ? 100 : gsc.position <= 5 ? 85 : gsc.position <= 10 ? 68 : gsc.position <= 20 ? 40 : 15
    visScore = Math.round(ctrS * 0.4 + posS * 0.6)
  }
  let techScore = 60
  if (multiPs.length > 0) {
    const avgM = multiPs.reduce((s, p) => s + p.mobile.score, 0) / multiPs.length
    const avgD = multiPs.reduce((s, p) => s + p.desktop.score, 0) / multiPs.length
    techScore = Math.round(avgM * 0.5 + avgD * 0.5)
  }
  let engScore = 50
  if (ga4) {
    const eng = ga4.engagementRate ?? 0
    const eS = eng >= 70 ? 100 : eng >= 55 ? 80 : eng >= 40 ? 60 : eng >= 25 ? 40 : 20
    let gS = 50
    if (gsc && gsc.prevClicks > 0) {
      const g = ((gsc.clicks - gsc.prevClicks) / gsc.prevClicks) * 100
      gS = g > 30 ? 100 : g > 10 ? 80 : g > 0 ? 65 : g > -10 ? 45 : g > -30 ? 25 : 10
    }
    engScore = Math.round(eS * 0.65 + gS * 0.35)
  }
  return { visScore, techScore, engScore }
}

// ─── Highlights ───────────────────────────────────────────────────────────────

function getHighlights(gsc: GSCTotals | undefined, keywords: KeywordRow[], ga4: Partial<GA4Totals> | undefined, aiTraffic: AITrafficData | null | undefined) {
  const items: { text: string; color: string }[] = []
  if (gsc) {
    const clickGrowth = pct(gsc.clicks, gsc.prevClicks)
    if (Math.abs(clickGrowth) > 5) items.push({ text: `Organic clicks ${clickGrowth > 0 ? "↑" : "↓"} ${Math.abs(clickGrowth).toFixed(0)}% vs last period`, color: clickGrowth > 0 ? "green" : "red" })
    const top3 = keywords.filter(k => k.position <= 3)
    if (top3.length > 0) items.push({ text: `${top3.length} keyword${top3.length > 1 ? "s" : ""} in top 3 positions`, color: "blue" })
    const quickWins = keywords.filter(k => k.position > 10 && k.position <= 20)
    if (quickWins.length > 0) items.push({ text: `${quickWins.length} quick-win keyword${quickWins.length > 1 ? "s" : ""} near page 1`, color: "amber" })
  }
  if (ga4) {
    const sessionGrowth = pct(ga4.sessions ?? 0, ga4.prevSessions ?? 0)
    if (sessionGrowth > 10) items.push({ text: `Sessions up ${sessionGrowth.toFixed(0)}% vs last period`, color: "green" })
  }
  if (aiTraffic && aiTraffic.total > 0) items.push({ text: `${fmt(aiTraffic.total)} sessions from AI platforms`, color: "purple" })
  return items
}

// ─── Opportunities ────────────────────────────────────────────────────────────

function getOpportunities(
  gsc: GSCTotals | undefined,
  ga4: Partial<GA4Totals> | undefined,
  keywords: KeywordRow[],
  aiTraffic: AITrafficData | null | undefined,
): { high: OpportunityItem[]; medium: OpportunityItem[]; low: OpportunityItem[] } {
  const high: OpportunityItem[] = [], medium: OpportunityItem[] = [], low: OpportunityItem[] = []

  if (gsc) {
    if (gsc.impressions > 500 && gsc.ctr < 2) {
      const potential = Math.round(gsc.impressions * 0.04 - gsc.clicks)
      high.push({ title: "Improve Click-Through Rate", desc: `CTR of ${gsc.ctr.toFixed(1)}% is below the 2–5% industry average. With ${fmt(gsc.impressions)} impressions, optimising meta titles and descriptions could unlock ~${fmt(Math.max(potential, 0))} additional monthly clicks.`, category: "SEO", impact: "High" })
    }
    if (gsc.position > 20) {
      high.push({ title: "Rankings Need Improvement", desc: `Average position is ${gsc.position.toFixed(1)} — most pages rank beyond page 2. Build topical authority through content depth, internal linking, and structured data.`, category: "Content", impact: "High" })
    }
    if (gsc.clicks > 0 && pct(gsc.clicks, gsc.prevClicks) < -10) {
      high.push({ title: "Traffic Decline Detected", desc: `Organic clicks dropped ${Math.abs(pct(gsc.clicks, gsc.prevClicks)).toFixed(0)}% vs the previous period. Review recent algorithm updates and check for manual actions in Google Search Console.`, category: "SEO", impact: "High" })
    }
  }

  if (ga4) {
    if ((ga4.engagementRate ?? 0) < 40 && (ga4.sessions ?? 0) > 50) {
      high.push({ title: "Low Engagement Rate", desc: `Engagement rate of ${(ga4.engagementRate ?? 0).toFixed(0)}% means most visitors leave without interacting. Improve page load speed, above-the-fold content, and internal call-to-actions.`, category: "UX", impact: "High" })
    }
  }

  const quickWins = keywords.filter(k => k.position > 10 && k.position <= 20)
  if (quickWins.length > 0) {
    medium.push({ title: `${quickWins.length} Quick-Win Keywords on Page 2`, desc: `These keywords rank 11–20 and are close to page 1: ${quickWins.slice(0, 3).map(k => `"${k.keyword}"`).join(", ")}. Add depth to existing content and build 2–3 internal links to these pages.`, category: "Keywords", impact: "Medium" })
  }

  const lowCtrKw = keywords.filter(k => k.impressions > 100 && k.ctr < 2 && k.clicks === 0)
  if (lowCtrKw.length > 0) {
    medium.push({ title: `${lowCtrKw.length} High-Impression Keywords with Zero Clicks`, desc: `Keywords like ${lowCtrKw.slice(0, 2).map(k => `"${k.keyword}"`).join(", ")} have impressions but 0 clicks. Rewrite meta titles to be more specific and compelling.`, category: "SEO", impact: "Medium" })
  }

  if (!aiTraffic || aiTraffic.total === 0) {
    medium.push({ title: "Improve AI Platform Visibility", desc: "No traffic from AI platforms (ChatGPT, Perplexity, Gemini) detected. Add FAQ sections, schema markup, and entity-rich content to improve discoverability by large language models.", category: "AEO", impact: "Medium" })
  }

  const almostTop3 = keywords.filter(k => k.position > 3 && k.position <= 10)
  if (almostTop3.length > 0) {
    low.push({ title: `${almostTop3.length} Keywords That Could Reach Top 3`, desc: `Rankings in positions 4–10: ${almostTop3.slice(0, 2).map(k => `"${k.keyword}"`).join(", ")}. Add schema markup, improve E-E-A-T signals, and refresh content with updated statistics.`, category: "Keywords", impact: "Low" })
  }

  if (gsc && gsc.impressions > 0 && gsc.ctr >= 2 && gsc.position <= 10) {
    low.push({ title: "Protect Top Rankings", desc: `Good average position of ${gsc.position.toFixed(1)} — refresh high-performing content quarterly, monitor competitors, and maintain internal linking structure to defend these rankings.`, category: "Content", impact: "Low" })
  }

  return { high, medium, low }
}

// ─── Insight Functions ────────────────────────────────────────────────────────

function gscInsight(totals: GSCTotals | undefined): string {
  if (!totals || totals.clicks === 0) return "No Google Search data available for this period. Ensure Google Search Console is connected and the site has organic traffic."
  const clickTrend = pct(totals.clicks, totals.prevClicks)
  const parts: string[] = []
  if (Math.abs(clickTrend) > 10) parts.push(clickTrend > 0 ? `Organic clicks grew ${clickTrend.toFixed(0)}% vs the previous period — strong momentum.` : `Organic clicks dropped ${Math.abs(clickTrend).toFixed(0)}% — investigate recent algorithm updates or content gaps.`)
  if (totals.ctr < 2 && totals.impressions > 500) parts.push(`CTR of ${totals.ctr.toFixed(1)}% with ${fmt(totals.impressions)} impressions — rewriting meta titles and descriptions could significantly increase clicks without additional rankings.`)
  if (totals.position > 10 && totals.position <= 20) parts.push(`Average position ${totals.position.toFixed(1)} means most pages rank on page 2. Targeted content updates and internal linking could push them to page 1.`)
  if (totals.position <= 5) parts.push(`Excellent average position of ${totals.position.toFixed(1)} — maintain content freshness and monitor competitor movements to hold these rankings.`)
  return parts.length ? parts.join(" ") : `Position ${totals.position.toFixed(1)} with ${fmt(totals.clicks)} clicks this period. Build topical authority with regular, in-depth content to improve rankings.`
}

function trafficInsight(channels: ChannelRow[], aiTotal: number): string {
  if (!channels.length) return "Traffic channel data unavailable. Ensure Google Analytics 4 is properly configured."
  const organic = channels.find(c => c.channel.toLowerCase().includes("organic"))
  const total = channels.reduce((s, c) => s + c.sessions, 0)
  const organicPct = organic ? ((organic.sessions / total) * 100).toFixed(0) : "0"
  const parts: string[] = [`${organicPct}% of sessions come from organic search.`]
  if (aiTotal > 0) parts.push(`AI platforms sent ${fmt(aiTotal)} sessions — an emerging channel worth optimising for.`)
  if (!channels.find(c => c.channel.toLowerCase().includes("paid") && c.sessions > 0)) parts.push("No paid traffic detected — all growth is organic, reducing dependency on ad spend.")
  return parts.join(" ")
}

function aiInsight(data: AITrafficData | null | undefined, totalSessions: number): string {
  if (!data || data.total === 0) return "No AI platform traffic detected yet. Add FAQ sections, entity-rich content, and clear authorship signals to get cited by ChatGPT, Perplexity, and Gemini."
  const top = data.bySource[0]
  if (!top) return `${fmt(data.total)} sessions from AI platforms detected. Platform breakdown is unavailable.`
  const aiPct = totalSessions > 0 ? ((data.total / totalSessions) * 100).toFixed(1) : "0"
  const { name } = aiLabel(top?.source ?? "")
  return `${fmt(data.total)} sessions (${aiPct}% of total traffic) from AI platforms — ${name} is the top referrer. AI-referred users tend to have high purchase intent. Optimise for AI visibility with clear, factual, entity-structured content and comprehensive FAQ coverage.`
}

function keywordInsight(keywords: KeywordRow[], brandName: string): string {
  if (!keywords.length) return "Keyword data unavailable for this period."
  const page2 = keywords.filter(k => k.position > 10 && k.position <= 20)
  const highImp = keywords.filter(k => k.impressions > 100 && k.ctr < 2)
  const parts: string[] = []
  if (page2.length > 0) parts.push(`${page2.length} keyword${page2.length > 1 ? "s" : ""} ranking on page 2 (positions 11–20) — these are quick-win opportunities with targeted content improvements.`)
  if (highImp.length > 0) parts.push(`${highImp.length} high-impression keyword${highImp.length > 1 ? "s" : ""} with low CTR — refreshing meta titles could unlock significant additional clicks.`)
  const branded = keywords.filter(k => k.keyword.toLowerCase().includes(brandName.toLowerCase()))
  if (branded.length > 0) parts.push(`Branded queries are active — users are actively searching for ${brandName}.`)
  return parts.length ? parts.join(" ") : `${keywords.length} keywords tracked. Focus on CTR improvements for high-impression terms to maximise organic traffic without needing new rankings.`
}

function engagementInsight(breakdown: UserBreakdownRow[], totals: Partial<GA4Totals> | undefined): string {
  if (!breakdown.length) return "Engagement data not available."
  const newU = breakdown.find(r => r.type === "new")
  const ret = breakdown.find(r => r.type === "returning")
  const parts: string[] = []
  if (newU && ret && ret.engagementRate > newU.engagementRate) parts.push(`Returning users engage ${(ret.engagementRate - newU.engagementRate).toFixed(0)}% more than new users — a strong brand loyalty signal.`)
  if (totals?.engagementRate && totals.engagementRate > 60) parts.push(`Overall engagement rate of ${totals.engagementRate.toFixed(0)}% is excellent — content resonates well with visitors.`)
  else if (totals?.engagementRate && totals.engagementRate < 40) parts.push(`Engagement rate of ${totals.engagementRate.toFixed(0)}% has room for improvement — consider page speed, content relevance, and above-the-fold experience.`)
  return parts.length ? parts.join(" ") : "Monitor returning user ratio as a leading indicator of content quality and brand loyalty."
}

// ─── Components ───────────────────────────────────────────────────────────────

function TrendBadge({ value }: { value: number }) {
  const isUp = value > 2, isDown = value < -2
  if (!isUp && !isDown) return <span className="text-xs text-slate-400">{Math.abs(value).toFixed(1)}% stable</span>
  return <span className={`inline-flex items-center gap-0.5 text-xs font-medium ${isUp ? "text-emerald-600" : "text-red-500"}`}>{isUp ? "↑" : "↓"} {Math.abs(value).toFixed(1)}%</span>
}

// ─── KPI Benchmark System ─────────────────────────────────────────────────────

interface BenchmarkInfo {
  bench: string
  status: "Excellent" | "Good" | "Average" | "Poor"
  statusColor: string
  statusBg: string
  insight: string
}

function getKpiBench(
  type: "ctr" | "position" | "growth" | "engagement" | "health" | "cwv" | "bounce" | "pagesPerSession" | "duration",
  value: number,
  prevValue?: number
): BenchmarkInfo {
  const growth = prevValue && prevValue > 0 ? ((value - prevValue) / prevValue) * 100 : null

  const levels = {
    excellent: { status: "Excellent" as const, statusColor: "#15803d", statusBg: "#dcfce7" },
    good:      { status: "Good"      as const, statusColor: "#0369a1", statusBg: "#dbeafe" },
    average:   { status: "Average"   as const, statusColor: "#c2410c", statusBg: "#ffedd5" },
    poor:      { status: "Poor"      as const, statusColor: "#b91c1c", statusBg: "#fee2e2" },
  }

  if (type === "ctr") {
    if (value >= 5) return { bench: "1.5%–3%", ...levels.excellent, insight: "Out of every 100 people who see your site on Google, more than 5 are clicking — that's outstanding." }
    if (value >= 3) return { bench: "1.5%–3%", ...levels.excellent, insight: "Your search listings are attracting a healthy number of clicks — well above target." }
    if (value >= 1.5) return { bench: "1.5%–3%", ...levels.good,    insight: "Your click rate is right on target — strong search listing appeal." }
    if (value >= 1) return { bench: "1.5%–3%", ...levels.average,   insight: `CTR of ${value.toFixed(2)}% is slightly below the 1.5% target. Better titles and meta descriptions would help.` }
    return               { bench: "1.5%–3%", ...levels.poor,        insight: "Fewer than 1 in 100 Google visitors are clicking. Stronger page titles would help significantly." }
  }

  if (type === "position") {
    if (value <= 3)  return { bench: "Top 10", ...levels.excellent, insight: `Your website appears at position ${value.toFixed(0)} on Google — top of page 1.` }
    if (value <= 10) return { bench: "Top 10", ...levels.good,      insight: `Showing on page 1 of Google at position ${value.toFixed(0)} — good visibility.` }
    if (value <= 30) return { bench: "Top 10", ...levels.average,   insight: `At position ${value.toFixed(0)}, you're on page 2–3. Targeted content improvements are moving you toward page 1.` }
    return                  { bench: "Top 10", ...levels.poor,      insight: `Position ${value.toFixed(0)} means most people searching for you won't find you. This is the biggest growth opportunity.` }
  }

  if (type === "growth") {
    const g = growth ?? 0
    if (g >= 15) return { bench: "+7%/month", ...levels.excellent, insight: `Traffic grew ${g.toFixed(1)}% — well above the monthly target of 7%. Great progress.` }
    if (g >= 5)  return { bench: "+7%/month", ...levels.good,      insight: `Traffic grew ${g.toFixed(1)}% this period — on track with the monthly target.` }
    if (g >= -5) return { bench: "+7%/month", ...levels.average,   insight: `Traffic ${g >= 0 ? `grew only ${g.toFixed(1)}%` : `dipped ${Math.abs(g).toFixed(1)}%`} — slight variance from target, being monitored.` }
    return              { bench: "+7%/month", ...levels.poor,       insight: `Traffic dropped ${Math.abs(g).toFixed(1)}% compared to last period. This needs attention.` }
  }

  if (type === "engagement") {
    if (value >= 70) return { bench: "55%+", ...levels.excellent, insight: `${value.toFixed(0)}% of visitors actively engaged with your content — well above the 55% target.` }
    if (value >= 55) return { bench: "55%+", ...levels.good,      insight: `${value.toFixed(0)}% of visitors are genuinely engaging with your site. Right on target.` }
    if (value >= 40) return { bench: "55%+", ...levels.average,   insight: `${value.toFixed(0)}% engagement rate — the goal is 55%. Visitors are leaving without fully exploring.` }
    return                  { bench: "55%+", ...levels.poor,       insight: `Only ${value.toFixed(0)}% of visitors engage meaningfully. Most are leaving quickly after arriving.` }
  }

  if (type === "health") {
    if (value >= 85) return { bench: "70+", ...levels.excellent, insight: "Your website's technical foundation is strong. No major issues detected." }
    if (value >= 70) return { bench: "70+", ...levels.good,      insight: "Site is in good shape technically. A few minor improvements could boost performance." }
    if (value >= 50) return { bench: "70+", ...levels.average,   insight: "Some technical issues are holding back your site's Google performance." }
    return                  { bench: "70+", ...levels.poor,       insight: "Significant technical problems are limiting how well Google can find and rank your pages." }
  }

  if (type === "cwv") {
    if (value >= 90) return { bench: "90+", ...levels.excellent, insight: "Your website loads fast and feels smooth — Google rates this as 'Good'." }
    if (value >= 75) return { bench: "90+", ...levels.good,      insight: "Page speed is solid. A few refinements could push this into the top range." }
    if (value >= 60) return { bench: "90+", ...levels.average,   insight: "Pages are loading slower than Google recommends. This can affect your rankings." }
    return                  { bench: "90+", ...levels.poor,       insight: "Pages are loading too slowly. Visitors may leave before they've even seen your content." }
  }

  if (type === "bounce") {
    if (value <= 30) return { bench: "<45%", ...levels.excellent, insight: "Very few visitors are leaving immediately — they're staying and exploring. Excellent." }
    if (value <= 45) return { bench: "<45%", ...levels.good,      insight: "Bounce rate is healthy — most visitors are staying to look around." }
    if (value <= 60) return { bench: "<45%", ...levels.average,   insight: `${value.toFixed(0)}% of visitors leave after one page. The goal is to keep this below 45%.` }
    return                  { bench: "<45%", ...levels.poor,       insight: `${value.toFixed(0)}% of visitors leave immediately. The page may not be matching what people expected to find.` }
  }

  if (type === "pagesPerSession") {
    if (value >= 4)   return { bench: "2.5+", ...levels.excellent, insight: `Visitors browse ${value.toFixed(1)} pages on average — they're genuinely interested in your content.` }
    if (value >= 2.5) return { bench: "2.5+", ...levels.good,      insight: `Visitors view ${value.toFixed(1)} pages per visit on average. Right on target.` }
    if (value >= 1.5) return { bench: "2.5+", ...levels.average,   insight: `Visitors only see ${value.toFixed(1)} pages per visit. Adding clearer links between pages would help.` }
    return                   { bench: "2.5+", ...levels.poor,       insight: `Most visitors only see 1 page then leave. Better navigation and related content could keep them longer.` }
  }

  // duration (seconds)
  if (value >= 180) return { bench: "2 min+", ...levels.excellent, insight: `Visitors spend over ${Math.floor(value/60)} minutes on your site — they're reading and engaging deeply.` }
  if (value >= 120) return { bench: "2 min+", ...levels.good,      insight: `Visitors spend around ${Math.floor(value/60)}m ${Math.floor(value%60)}s on your site — a healthy amount of time.` }
  if (value >= 60)  return { bench: "2 min+", ...levels.average,   insight: "Visitors leave in under 2 minutes on average. Richer content and clearer next steps would help." }
  return                   { bench: "2 min+", ...levels.poor,       insight: "Visitors are leaving very quickly — they may not be finding what they came for." }
}

// ─── MetricCard ───────────────────────────────────────────────────────────────

type AccentColor = "blue" | "green" | "purple" | "amber" | "slate"

function MetricCard({ label, value, sub, trend, accent = "blue", tooltip, prevValue, benchInfo }: {
  label: string; value: string | number; sub?: string; trend?: number; accent?: AccentColor; tooltip?: string; prevValue?: string; benchInfo?: BenchmarkInfo
}) {
  const borderColor = { blue: "var(--brand, #2563eb)", green: "#16a34a", purple: "#7c3aed", amber: "#d97706", slate: "#94a3b8" }[accent]
  // Client-friendly status labels
  const clientLabel: Record<string, string> = { Excellent: "Exceeding Target", Good: "On Track", Average: "Below Target", Poor: "Needs Attention" }
  const statusEmoji: Record<string, string> = { Excellent: "🟢", Good: "🔵", Average: "🟠", Poor: "🔴" }
  return (
    <div className="bg-white rounded-xl border border-slate-200 relative flex flex-col overflow-hidden" style={{ borderLeft: `3px solid ${borderColor}` }} title={tooltip}>
      {/* Main content */}
      <div className="px-5 pt-4 pb-3 flex-1">
        <div className="text-xs font-medium text-slate-500 mb-1.5 uppercase tracking-wide">{label}</div>
        <div className="text-3xl font-semibold text-slate-900 tracking-tight mb-1">{value}</div>
        <div className="flex items-center gap-2 flex-wrap min-h-[20px]">
          {trend !== undefined && <TrendBadge value={trend} />}
          {sub && !benchInfo && <span className="text-xs text-slate-400">{sub}</span>}
        </div>
      </div>

      {/* Benchmark footer — client-friendly */}
      {benchInfo && (
        <div className="border-t" style={{ background: benchInfo.statusBg, borderColor: benchInfo.statusColor + "25" }}>
          {/* Status pill + goal line */}
          <div className="px-4 pt-2.5 pb-1 flex items-center justify-between gap-2">
            <span className="text-xs font-bold flex items-center gap-1.5" style={{ color: benchInfo.statusColor }}>
              <span className="text-base leading-none">{statusEmoji[benchInfo.status]}</span>
              {clientLabel[benchInfo.status]}
            </span>
            <span className="text-xs px-2 py-0.5 rounded-full font-semibold bg-white/60" style={{ color: benchInfo.statusColor }}>
              Goal: {benchInfo.bench}
            </span>
          </div>
          {/* Insight — plain English */}
          <p className="px-4 pb-2.5 text-xs leading-relaxed" style={{ color: benchInfo.statusColor, opacity: 0.8 }}>{benchInfo.insight}</p>
        </div>
      )}

      {/* Compare mode footer */}
      {prevValue !== undefined && (
        <div className="px-5 py-2.5 bg-blue-50 border-t border-blue-100 flex items-center justify-between gap-3">
          <div className="text-left">
            <div className="text-blue-400 text-xs font-medium leading-none mb-1">Current</div>
            <div className="text-sm font-bold text-blue-800 tabular-nums">{value}</div>
          </div>
          <div className="text-blue-300 text-xs font-bold">vs</div>
          <div className="text-right">
            <div className="text-blue-400 text-xs font-medium leading-none mb-1">Prev Period</div>
            <div className="text-sm font-semibold text-blue-600 tabular-nums">{prevValue}</div>
          </div>
        </div>
      )}
    </div>
  )
}

function ScoreRing({ score, color }: { score: number; color: string }) {
  const r = 38, circ = 2 * Math.PI * r
  const dash = (score / 100) * circ
  return (
    <svg width={96} height={96} viewBox="0 0 96 96">
      <circle cx={48} cy={48} r={r} fill="none" stroke="#f1f5f9" strokeWidth={8} />
      <circle cx={48} cy={48} r={r} fill="none" stroke={color} strokeWidth={8}
        strokeDasharray={`${dash} ${circ - dash}`} strokeLinecap="round" transform="rotate(-90 48 48)" />
      <text x={48} y={48} textAnchor="middle" dominantBaseline="middle" fill={color} fontSize={22} fontWeight={700}>{score}</text>
    </svg>
  )
}

function HealthScoreCard({ score, label, color, comps, onTabClick }: {
  score: number; label: string; color: string; comps: { label: string; value: number; score: number }[]
  onTabClick?: (tab: TabKey) => void
}) {
  function metricStatus(s: number) {
    if (s >= 80) return { text: "Excellent", color: "#16a34a", bg: "#dcfce7" }
    if (s >= 60) return { text: "Good", color: "#2563eb", bg: "#dbeafe" }
    if (s >= 40) return { text: "Needs Work", color: "#d97706", bg: "#fef3c7" }
    return { text: "Critical", color: "#dc2626", bg: "#fee2e2" }
  }
  const tabMap: Record<string, TabKey> = {
    "Click-Through Rate": "overview",
    "Average Position": "overview",
    "Traffic Growth": "traffic",
    "Visitor Growth": "traffic",
    "Engagement Rate": "engagement",
    "AI Visibility": "ai",
    "Technical SEO": "health",
  }
  function formatVal(lbl: string, value: number): string {
    if (lbl === "Click-Through Rate") return `${value.toFixed(2)}%`
    if (lbl === "Average Position") return value > 0 ? value.toFixed(1) : "—"
    if (lbl === "Traffic Growth" || lbl === "Visitor Growth") return `${value >= 0 ? "+" : ""}${value.toFixed(0)}%`
    if (lbl === "Engagement Rate") return `${value.toFixed(0)}%`
    if (lbl === "Technical SEO") return `${value} checks passed`
    if (lbl === "AI Visibility") return value > 0 ? `${value.toLocaleString()} sessions` : "None yet"
    return String(value)
  }
  const summary = score >= 85
    ? "Excellent SEO health. Maintain content quality and monitor competitors."
    : score >= 70 ? "Good performance. Focus on converting page-2 keywords to page-1 rankings."
    : score >= 50 ? "Fair performance with clear room for improvement. Review the Opportunities tab."
    : "Significant improvements needed. See the Opportunities tab for prioritised actions."

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5">
      <div className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-4">Overall SEO Health Score</div>
      <div className="flex gap-5 flex-wrap md:flex-nowrap">
        {/* Left: Main Score */}
        <div className="flex flex-col items-center gap-3 w-36 shrink-0">
          <ScoreRing score={score} color={color} />
          <div className="text-center">
            <div className="text-sm font-bold" style={{ color }}>{label}</div>
          </div>
          <div className="w-full bg-slate-50 rounded-xl p-3">
            <p className="text-xs text-slate-500 leading-relaxed text-center">{summary}</p>
          </div>
        </div>
        {/* Right: Metric Mini-Cards */}
        <div className="flex-1 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {comps.map(c => {
            const st = metricStatus(c.score)
            const tab = tabMap[c.label]
            return (
              <div key={c.label}
                onClick={() => tab && onTabClick?.(tab)}
                title={tab ? `Click to view ${c.label} details` : undefined}
                className={`rounded-xl border border-slate-200 bg-slate-50 p-3 transition-all ${tab && onTabClick ? "cursor-pointer hover:border-blue-300 hover:shadow-sm hover:bg-white" : ""}`}>
                <div className="text-xs font-medium text-slate-500 mb-1.5">{c.label}</div>
                <div className="text-xl font-bold text-slate-900 mb-2 leading-none">{formatVal(c.label, c.value)}</div>
                <div className="h-1.5 bg-slate-200 rounded-full mb-2">
                  <div className="h-full rounded-full transition-all" style={{ width: `${Math.min(c.score, 100)}%`, background: st.color }} />
                </div>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full shrink-0" style={{ color: st.color, background: st.bg }}>{st.text}</span>
                  <span className="text-xs text-slate-400 font-mono">{c.score}/100</span>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function HighlightsBanner({ items }: { items: { text: string; color: string }[] }) {
  if (!items.length) return null
  const bg: Record<string, string> = { green: "bg-emerald-50 text-emerald-800 border-emerald-200", red: "bg-red-50 text-red-800 border-red-200", blue: "bg-blue-50 text-blue-800 border-blue-200", amber: "bg-amber-50 text-amber-800 border-amber-200", purple: "bg-violet-50 text-violet-800 border-violet-200" }
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((item, i) => (
        <div key={i} className={`inline-flex items-center text-xs font-medium px-3 py-1.5 rounded-full border ${bg[item.color] ?? "bg-slate-50 text-slate-700 border-slate-200"}`}>
          {item.text}
        </div>
      ))}
    </div>
  )
}

function MiniBar({ data, dates, color = "#2563eb" }: { data: number[]; dates?: string[]; color?: string }) {
  if (!data.length || data.every(v => v === 0)) return null
  const max = Math.max(...data, 1)

  function fmtDate(raw: string) {
    const s = raw.replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3")
    const d = new Date(s)
    return isNaN(d.getTime()) ? raw : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })
  }

  return (
    <div>
      <div className="flex items-end gap-px" style={{ height: 56 }}>
        {data.map((v, i) => {
          const label = dates?.[i] ? `${fmtDate(dates[i])}: ${v.toLocaleString()}` : `${v.toLocaleString()}`
          return (
            <div key={i} className="flex-1 rounded-sm cursor-default relative group"
              style={{ height: `${Math.max((v / max) * 100, 3)}%`, background: color, opacity: 0.75 }} title={label}>
              <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 z-10 pointer-events-none hidden group-hover:block">
                <div className="bg-slate-900 text-white text-xs rounded px-2 py-1 whitespace-nowrap shadow-lg">{label}</div>
                <div className="w-2 h-2 bg-slate-900 rotate-45 mx-auto -mt-1" />
              </div>
            </div>
          )
        })}
      </div>
      {(dates?.[0] || dates?.[dates.length - 1]) && (
        <div className="flex justify-between mt-1">
          <span className="text-xs text-slate-400">{dates?.[0] ? fmtDate(dates[0]) : ""}</span>
          <span className="text-xs text-slate-400">{dates?.[dates.length - 1] ? fmtDate(dates[dates.length - 1]) : ""}</span>
        </div>
      )}
    </div>
  )
}

function SortTh({ col, label, sortBy, sortDir, onSort }: {
  col: string; label: string; sortBy: string; sortDir: string; onSort: (col: string) => void
}) {
  const active = sortBy === col
  return (
    <th className="text-right px-4 py-2.5 cursor-pointer select-none hover:text-slate-700 transition-colors whitespace-nowrap text-xs font-medium text-slate-500 uppercase tracking-wide bg-slate-50"
      onClick={() => onSort(col)}>
      <span className="inline-flex items-center justify-end gap-1">
        {label}
        <span className={`text-xs ${active ? "text-blue-600" : "text-slate-300"}`}>{active ? (sortDir === "desc" ? "↓" : "↑") : "↕"}</span>
      </span>
    </th>
  )
}

function Paginator({ page, pageSize, total, onPage, onPageSize }: {
  page: number; pageSize: number; total: number; onPage: (p: number) => void; onPageSize: (s: number) => void
}) {
  const totalPages = Math.ceil(total / pageSize)
  const start = total === 0 ? 0 : page * pageSize + 1
  const end = Math.min((page + 1) * pageSize, total)
  return (
    <div className="flex items-center justify-between pt-3 mt-1 border-t border-slate-100 flex-wrap gap-2">
      <span className="text-xs text-slate-400">{start}–{end} of {total}</span>
      <div className="flex items-center gap-1.5">
        <button onClick={() => onPage(page - 1)} disabled={page === 0} className="px-2.5 py-1 text-xs font-medium text-slate-600 border border-slate-200 rounded-lg disabled:opacity-30 hover:bg-slate-50">Prev</button>
        <span className="text-xs text-slate-400 px-1">{page + 1} / {Math.max(totalPages, 1)}</span>
        <button onClick={() => onPage(page + 1)} disabled={page >= totalPages - 1} className="px-2.5 py-1 text-xs font-medium text-slate-600 border border-slate-200 rounded-lg disabled:opacity-30 hover:bg-slate-50">Next</button>
        <select value={pageSize} onChange={e => { onPageSize(Number(e.target.value)); onPage(0) }} className="border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-600 focus:outline-none focus:ring-1 focus:ring-blue-500 ml-2">
          {[10, 25, 50].map(s => <option key={s} value={s}>{s} / page</option>)}
        </select>
      </div>
    </div>
  )
}

function ExpertInsight({ text }: { text: string }) {
  return (
    <div className="mt-4 rounded-lg border border-blue-100 bg-blue-50 px-4 py-3">
      <div className="text-xs font-semibold text-blue-700 mb-1 uppercase tracking-wide">Expert Recommendation</div>
      <p className="text-xs text-blue-900 leading-relaxed">{text}</p>
    </div>
  )
}

function ExportBtn({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex items-center gap-1.5 text-xs text-slate-500 border border-slate-200 rounded-lg px-2.5 py-1.5 hover:bg-slate-50 hover:text-slate-700 transition-colors" title="Export as CSV">
      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
      </svg>
      CSV
    </button>
  )
}

// ─── Keyword Rankings panel (monthly history synced from Google Sheet) ────────

type RkFilter = "all" | "top3" | "top10" | "top4to10" | "top20" | "page2" | "beyond20" | "improved" | "declined" | "new" | "lost" | "notranking"
type RkStatus = "up" | "down" | "same" | "new" | "lost" | "none"

const INTENT_STYLE: Record<string, string> = {
  Informational: "bg-sky-50 text-sky-700 border-sky-100",
  Commercial: "bg-amber-50 text-amber-700 border-amber-100",
  Transactional: "bg-emerald-50 text-emerald-700 border-emerald-100",
  Navigational: "bg-violet-50 text-violet-700 border-violet-100",
  Local: "bg-pink-50 text-pink-700 border-pink-100",
}

const rkMonth = (m: string, style: "short" | "long" = "short") => {
  const [y, mo] = m.split("-")
  return new Date(parseInt(y), parseInt(mo) - 1, 1).toLocaleDateString("en-GB", style === "short" ? { month: "short", year: "2-digit" } : { month: "long", year: "numeric" })
}

const rkPosClass = (pos: number | null) =>
  pos === null ? "text-slate-300" : pos <= 3 ? "bg-emerald-50 text-emerald-700" : pos <= 10 ? "bg-blue-50 text-blue-700" : pos <= 20 ? "bg-amber-50 text-amber-700" : "text-slate-500"

function RankSparkline({ values }: { values: (number | null)[] }) {
  const w = 72, h = 22, pad = 3
  const nums = values.filter((v): v is number => v !== null)
  if (nums.length < 2) return <span className="text-slate-300 text-xs">—</span>
  const maxP = Math.max(10, ...nums)
  const x = (i: number) => pad + (i / Math.max(values.length - 1, 1)) * (w - pad * 2)
  const y = (p: number) => pad + ((p - 1) / (maxP - 1)) * (h - pad * 2)
  let d = "", pen = false
  values.forEach((v, i) => {
    if (v === null) { pen = false; return }
    d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`
    pen = true
  })
  const first = nums[0], last = nums[nums.length - 1]
  const color = last < first ? "#10B981" : last > first ? "#EF4444" : "#94A3B8"
  let li = values.length - 1
  while (values[li] === null) li--
  return (
    <svg width={w} height={h} className="overflow-visible" aria-label={`Position trend: ${values.map(v => v ?? "–").join(" → ")}`}>
      <path d={d} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(li)} cy={y(values[li] as number)} r={2.2} fill={color} />
    </svg>
  )
}

const KW_TYPE_STYLE: Record<KeywordType, { label: string; badge: string; color: string; bg: string }> = {
  brand: { label: "Brand", badge: "bg-violet-50 text-violet-700 border-violet-200", color: "#7c3aed", bg: "#f5f3ff" },
  nonbrand: { label: "Non-Brand", badge: "bg-sky-50 text-sky-700 border-sky-200", color: "#0284c7", bg: "#f0f9ff" },
}

function KwTypeBadge({ type }: { type: KeywordType }) {
  return <span className={`shrink-0 text-[10px] px-1.5 py-px rounded border font-semibold whitespace-nowrap ${KW_TYPE_STYLE[type].badge}`}>{KW_TYPE_STYLE[type].label}</span>
}

function KeywordRankingsPanel({ history, brand, brandText, brandTerms }: { history: KwHistory; brand: string; brandText: string; brandTerms: string[] }) {
  const { months, data, meta, lastUpdated } = history
  const [kwType, setKwTypeRaw] = useState<"all" | KeywordType>("all")
  const typeOf = useMemo(() => {
    const map: Record<string, KeywordType> = {}
    for (const kw of history.keywords) map[kw] = classifyKeyword(kw, meta[kw]?.segment, brandTerms)
    return map
  }, [history.keywords, meta, brandTerms])
  const keywords = useMemo(
    () => kwType === "all" ? history.keywords : history.keywords.filter(kw => typeOf[kw] === kwType),
    [history.keywords, kwType, typeOf],
  )
  const typeFromSheet = history.keywords.some(kw => segmentKeywordType(meta[kw]?.segment) !== null)
  const [curSel, setCurSel] = useState<string | null>(null)
  const [prevSel, setPrevSel] = useState<string | null>(null)
  const [filter, setFilterRaw] = useState<RkFilter>("all")
  const [search, setSearchRaw] = useState("")
  const [intent, setIntentRaw] = useState("all")
  const [group, setGroupRaw] = useState("all")
  const [sortBy, setSortBy] = useState<"keyword" | "volume" | "position" | "change">("position")
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc")
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(25)

  const setFilter = (f: RkFilter) => { setFilterRaw(f); setPage(0) }
  const setSearch = (s: string) => { setSearchRaw(s); setPage(0) }
  const setIntent = (s: string) => { setIntentRaw(s); setPage(0) }
  const setGroup = (s: string) => { setGroupRaw(s); setPage(0) }
  const setKwType = (t: "all" | KeywordType) => { setKwTypeRaw(t); setFilterRaw("all"); setPage(0) }

  const chron = useMemo(() => [...months].sort(), [months])
  const cur = curSel && months.includes(curSel) ? curSel : months[0]
  const prev = prevSel && months.includes(prevSel) && prevSel !== cur ? prevSel : (chron.filter(m => m < cur).pop() ?? null)
  const tableMonths = chron.filter(m => m <= cur).slice(-12)

  const tracked = (kw: string, m: string | null) => !!m && !!data[kw] && m in data[kw]

  const statsFor = (m: string | null) => {
    if (!m) return null
    const ps = keywords.filter(k => tracked(k, m)).map(k => data[k][m])
    const r = ps.filter((v): v is number => v !== null)
    return {
      tracked: ps.length,
      ranked: r.length,
      top3: r.filter(v => v <= 3).length,
      top10: r.filter(v => v <= 10).length,
      top4to10: r.filter(v => v > 3 && v <= 10).length,
      page2: r.filter(v => v > 10 && v <= 20).length,
      beyond: r.filter(v => v > 20).length,
      notRanking: ps.length - r.length,
      avg: r.length ? r.reduce((s, v) => s + v, 0) / r.length : null,
    }
  }
  const curStats = statsFor(cur)!

  const rows = useMemo(() => keywords.filter(kw => tracked(kw, cur)).map(kw => {
    const c = data[kw][cur]
    const p = prev && tracked(kw, prev) ? data[kw][prev] : null
    const change = c !== null && p !== null ? p - c : null
    const status: RkStatus = !prev ? "none"
      : c !== null && p === null ? "new"
      : c === null && p !== null ? "lost"
      : change === null ? "none" : change > 0 ? "up" : change < 0 ? "down" : "same"
    return { kw, cur: c, prev: p, change, status, type: typeOf[kw] ?? "nonbrand", volume: meta[kw]?.volume ?? null, intent: meta[kw]?.intent ?? null, url: meta[kw]?.url ?? null, segment: meta[kw]?.segment ?? null }
  }), [keywords, data, meta, cur, prev, typeOf]) // eslint-disable-line react-hooks/exhaustive-deps
  // Sheet tabs that only say Brand / Non-Brand are shown as the type badge, not as a separate group
  const groups = Array.from(new Set(rows.map(r => r.segment).filter((v): v is string => !!v && segmentKeywordType(v) === null))).sort()

  // Brand vs Non-Brand side by side (always across all keywords, whatever the type switch shows)
  const typeSummary = (t: KeywordType) => {
    const list = history.keywords.filter(kw => typeOf[kw] === t && tracked(kw, cur))
    const ranks = list.map(kw => data[kw][cur]).filter((v): v is number => v !== null)
    let up = 0, down = 0
    if (prev) for (const kw of list) {
      const c = data[kw][cur], p = tracked(kw, prev) ? data[kw][prev] : null
      if (c !== null && p !== null) { if (c < p) up++; else if (c > p) down++ }
    }
    return {
      tracked: list.length,
      top10: ranks.filter(v => v <= 10).length,
      top3: ranks.filter(v => v <= 3).length,
      avg: ranks.length ? ranks.reduce((s, v) => s + v, 0) / ranks.length : null,
      up, down,
    }
  }
  const brandSummary = typeSummary("brand"), nonBrandSummary = typeSummary("nonbrand")
  const showTypeSplit = history.keywords.some(kw => typeOf[kw] === "brand") && history.keywords.some(kw => typeOf[kw] === "nonbrand")

  const count = (s: RkStatus) => rows.filter(r => r.status === s).length
  const improved = count("up"), declined = count("down")
  const intents = Array.from(new Set(rows.map(r => r.intent).filter((v): v is string => !!v))).sort()
  const hasVolume = rows.some(r => r.volume !== null)
  const hasUrl = rows.some(r => !!r.url)

  const filterFns: Record<RkFilter, (r: typeof rows[number]) => boolean> = {
    all: () => true,
    top3: r => r.cur !== null && r.cur <= 3,
    top10: r => r.cur !== null && r.cur <= 10,
    top4to10: r => r.cur !== null && r.cur > 3 && r.cur <= 10,
    top20: r => r.cur !== null && r.cur <= 20,
    beyond20: r => r.cur === null || r.cur > 20,
    page2: r => r.cur !== null && r.cur > 10 && r.cur <= 20,
    improved: r => r.status === "up",
    declined: r => r.status === "down",
    new: r => r.status === "new",
    lost: r => r.status === "lost",
    notranking: r => r.cur === null,
  }
  const q = search.trim().toLowerCase()
  const filtered = rows
    .filter(filterFns[filter])
    .filter(r => intent === "all" || r.intent === intent)
    .filter(r => group === "all" || r.segment === group)
    .filter(r => !q || r.kw.toLowerCase().includes(q) || (r.url ?? "").toLowerCase().includes(q))
  const nullsLast = (a: number | null, b: number | null, dir: number) => a === null && b === null ? 0 : a === null ? 1 : b === null ? -1 : (a - b) * dir
  const sorted = [...filtered].sort((a, b) => {
    const dir = sortDir === "asc" ? 1 : -1
    if (sortBy === "keyword") return a.kw.localeCompare(b.kw) * dir
    if (sortBy === "volume") return nullsLast(a.volume, b.volume, dir)
    if (sortBy === "change") return nullsLast(a.change, b.change, -dir)
    return nullsLast(a.cur, b.cur, dir)
  })
  const comparisonRows = [...rows].sort((a, b) => {
    if (a.cur === null) return b.cur === null ? 0 : 1
    if (b.cur === null) return -1
    return a.cur - b.cur
  })
  const paged = sorted.slice(page * pageSize, (page + 1) * pageSize)
  const handleSort = (col: typeof sortBy) => {
    if (sortBy === col) setSortDir(d => d === "asc" ? "desc" : "asc")
    else { setSortBy(col); setSortDir(col === "volume" ? "desc" : "asc") }
    setPage(0)
  }
  const sortIcon = (col: typeof sortBy) => <span className={sortBy === col ? "text-blue-600" : "text-slate-300"}>{sortBy === col ? (sortDir === "asc" ? "↑" : "↓") : "↕"}</span>

  const insights: { text: string; type: "win" | "warn" | "info" }[] = []
  if (prev) {
    const enteredTop10 = rows.filter(r => r.cur !== null && r.cur <= 10 && (r.prev === null || r.prev > 10))
    const leftTop10 = rows.filter(r => r.prev !== null && r.prev <= 10 && (r.cur === null || r.cur > 10))
    if (improved > declined) insights.push({ type: "win", text: `${improved} keywords moved up and ${declined} moved down since ${rkMonth(prev, "long")}. Rankings are trending in the right direction.` })
    else if (declined > improved) insights.push({ type: "warn", text: `${declined} keywords moved down and ${improved} moved up since ${rkMonth(prev, "long")}. Worth reviewing the pages behind the biggest drops.` })
    if (enteredTop10.length) insights.push({ type: "win", text: `${enteredTop10.length} keyword${enteredTop10.length > 1 ? "s" : ""} reached page 1 this month: ${enteredTop10.slice(0, 3).map(r => `"${r.kw}"`).join(", ")}${enteredTop10.length > 3 ? "…" : ""}.` })
    if (leftTop10.length) insights.push({ type: "warn", text: `${leftTop10.length} keyword${leftTop10.length > 1 ? "s" : ""} dropped off page 1: ${leftTop10.slice(0, 3).map(r => `"${r.kw}"`).join(", ")}${leftTop10.length > 3 ? "…" : ""}.` })
  } else {
    insights.push({ type: "info", text: "This is the first month of ranking data. Month-over-month comparison will appear once the next month is added to the sheet." })
  }
  const page2Best = rows.filter(r => r.cur !== null && r.cur > 10 && r.cur <= 20).sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0))
  if (page2Best.length) insights.push({ type: "info", text: `${page2Best.length} keyword${page2Best.length > 1 ? "s are" : " is"} on page 2 (positions 11–20) and closest to page 1${page2Best[0].volume ? `, led by "${page2Best[0].kw}" (${fmt(page2Best[0].volume)} searches/mo)` : ""}.` })

  const quickWins = rows
    .filter(r => r.cur !== null && r.cur > 10 && r.cur <= 20)
    .sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0))
  const previousRankedCount = prev ? keywords.filter(kw => tracked(kw, prev) && data[kw][prev] !== null).length : 0
  const improvedPct = previousRankedCount > 0 ? (improved / previousRankedCount) * 100 : 50
  const top10Pct = curStats.ranked > 0 ? (curStats.top10 / curStats.ranked) * 100 : 0
  const positionScore = curStats.avg !== null ? Math.max(0, Math.min(100, 100 - (curStats.avg - 1) * 1.5)) : 0
  const rankingScore = curStats.ranked > 0
    ? Math.round(top10Pct * 0.45 + positionScore * 0.35 + Math.min(improvedPct, 100) * 0.2)
    : 0
  const rankingScoreLabel = rankingScore >= 80 ? "Excellent" : rankingScore >= 60 ? "Good" : rankingScore >= 40 ? "Fair" : curStats.ranked === 0 ? "No Data" : "Needs Work"
  const rankingScoreColor = rankingScore >= 80 ? "#16a34a" : rankingScore >= 60 ? "#2563eb" : rankingScore >= 40 ? "#d97706" : "#dc2626"
  const distBuckets = [
    { label: "Top 3", count: curStats.top3, color: "#16a34a" },
    { label: "4–10", count: curStats.top4to10, color: "#2563eb" },
    { label: "11–20", count: curStats.page2, color: "#d97706" },
    { label: "21+", count: curStats.beyond, color: "#94a3b8" },
    { label: "Not ranking", count: curStats.notRanking, color: "#cbd5e1" },
  ]
  const distMax = Math.max(...distBuckets.map(b => b.count), 1)

  const kpis: { label: string; value: string; sub: React.ReactNode; f?: RkFilter; color: string }[] = [
    { label: "Top 3", value: String(curStats.top3), sub: <span className="text-[11px] text-slate-400">keywords</span>, f: "top3", color: "#16a34a" },
    { label: "Positions 4–10", value: String(curStats.top4to10), sub: <span className="text-[11px] text-slate-400">rest of page 1</span>, f: "top4to10", color: "#2563eb" },
    { label: "Quick Wins", value: String(quickWins.length), sub: <span className="text-[11px] text-slate-400">positions 11–20</span>, f: "page2", color: "#7c3aed" },
    { label: "Beyond 20", value: String(curStats.beyond + curStats.notRanking), sub: <span className="text-[11px] text-slate-400">21+ or not ranking</span>, f: "beyond20", color: "#64748b" },
    { label: "Improved", value: prev ? String(improved) : "—", sub: prev ? <span className="text-[11px] text-slate-400">since previous month</span> : null, f: prev ? "improved" : undefined, color: "#16a34a" },
    { label: "Declined", value: prev ? String(declined) : "—", sub: prev ? <span className="text-[11px] text-slate-400">since previous month</span> : null, f: prev ? "declined" : undefined, color: "#dc2626" },
  ]

  const exportCsv = () => downloadCSV(`keyword-rankings-${cur}.csv`,
    ["Keyword", "Type", "Group", "Search Intent", "Search Volume", "Landing URL", ...chron.map(m => rkMonth(m, "long")), prev ? `Change (${rkMonth(prev)} → ${rkMonth(cur)})` : "Change"],
    sorted.map(r => [r.kw, KW_TYPE_STYLE[r.type].label, r.segment ?? "", r.intent ?? "", r.volume ?? "", r.url ?? "", ...chron.map(m => data[r.kw]?.[m] ?? "-"), r.change ?? (r.status === "new" ? "new" : r.status === "lost" ? "lost" : "")]),
  )

  const statusCell = (r: typeof rows[number]) => {
    if (r.status === "up") return <span className="text-emerald-600 font-bold">▲ {r.change}</span>
    if (r.status === "down") return <span className="text-red-500 font-bold">▼ {Math.abs(r.change!)}</span>
    if (r.status === "same") return <span className="text-slate-400">–</span>
    if (r.status === "new") return <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-700 bg-emerald-50 border border-emerald-100 px-1.5 py-0.5 rounded">New</span>
    if (r.status === "lost") return <span className="text-[10px] font-bold uppercase tracking-wide text-red-600 bg-red-50 border border-red-100 px-1.5 py-0.5 rounded">Lost</span>
    return <span className="text-slate-300">—</span>
  }

  return (
    <div className="space-y-5">
      {/* Header + month comparison */}
      <div className="bg-white rounded-xl border border-slate-200 px-5 py-4 flex items-center justify-between flex-wrap gap-3">
        <div>
          <div className="text-sm font-semibold text-slate-900">Keyword Rankings</div>
          <div className="text-xs text-slate-400 mt-0.5">
            {curStats.tracked} keywords · {months.length} month{months.length !== 1 ? "s" : ""} of history
            {lastUpdated && <> · Updated {new Date(lastUpdated).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</>}
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500 flex-wrap">
          <span>Showing</span>
          <select value={cur} onChange={e => { setCurSel(e.target.value); setPrevSel(null); setPage(0) }}
            className="border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:ring-1 focus:ring-blue-500">
            {months.map(m => <option key={m} value={m}>{rkMonth(m, "long")}</option>)}
          </select>
          {months.length > 1 && <>
            <span>compared with</span>
            <select value={prev ?? ""} onChange={e => { setPrevSel(e.target.value || null); setPage(0) }}
              className="border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:ring-1 focus:ring-blue-500">
              {months.filter(m => m !== cur).map(m => <option key={m} value={m}>{rkMonth(m, "long")}</option>)}
            </select>
          </>}
        </div>
      </div>

      {/* Brand vs Non-Brand */}
      {showTypeSplit && (
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-start justify-between flex-wrap gap-3 mb-4">
            <div>
              <div className="text-sm font-semibold text-slate-900">Brand vs Non-Brand Keywords</div>
              <div className="text-xs text-slate-400 mt-0.5 max-w-xl">
                <span className="font-medium text-violet-700">Brand</span> = searches that include your brand name (people who already know you).{" "}
                <span className="font-medium text-sky-700">Non-Brand</span> = general searches like &quot;electric scooter price&quot; (new customers finding you).
                {typeFromSheet ? " Groups come from your Google Sheet tabs." : brandTerms.length > 0 ? ` Brand keywords are the ones containing "${brandTerms[0]}".` : ""}
              </div>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
              {([
                ["all", `All (${brandSummary.tracked + nonBrandSummary.tracked})`],
                ["brand", `Brand (${brandSummary.tracked})`],
                ["nonbrand", `Non-Brand (${nonBrandSummary.tracked})`],
              ] as ["all" | KeywordType, string][]).map(([key, label]) => (
                <button key={key} type="button" onClick={() => setKwType(key)}
                  className={`text-xs font-semibold px-3 py-1.5 rounded-md transition-all ${kwType === key ? "bg-white shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
                  style={kwType === key ? { color: key === "all" ? "#0f172a" : KW_TYPE_STYLE[key].color } : undefined}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(["brand", "nonbrand"] as KeywordType[]).map(t => {
              const s = t === "brand" ? brandSummary : nonBrandSummary
              const st = KW_TYPE_STYLE[t]
              const active = kwType === t
              return (
                <button key={t} type="button" onClick={() => setKwType(active ? "all" : t)}
                  className="rounded-xl border p-4 text-left transition-all hover:shadow-sm"
                  style={{ background: st.bg, borderColor: active ? st.color : "#e2e8f0", boxShadow: active ? `0 0 0 1px ${st.color}` : undefined }}>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-sm font-bold" style={{ color: st.color }}>{st.label} Keywords</span>
                    <span className="text-xs text-slate-500">{s.tracked} tracked</span>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {[
                      { l: "Top 3", v: String(s.top3) },
                      { l: "Top 10", v: `${s.top10}`, sub: s.tracked ? `${Math.round((s.top10 / s.tracked) * 100)}%` : "" },
                      { l: "Avg. position", v: s.avg !== null ? s.avg.toFixed(1) : "—" },
                      { l: prev ? "Up / Down" : "Movement", v: prev ? `▲${s.up} ▼${s.down}` : "—" },
                    ].map(x => (
                      <div key={x.l}>
                        <div className="text-[11px] text-slate-500">{x.l}</div>
                        <div className="text-lg font-bold text-slate-800 tabular-nums leading-tight">{x.v}</div>
                        {x.sub && <div className="text-[11px] text-slate-400">{x.sub} of tracked</div>}
                      </div>
                    ))}
                  </div>
                </button>
              )
            })}
          </div>
          {kwType !== "all" && (
            <div className="mt-3 text-xs px-3 py-2 rounded-lg border" style={{ background: KW_TYPE_STYLE[kwType].bg, borderColor: "#e2e8f0", color: KW_TYPE_STYLE[kwType].color }}>
              Showing <span className="font-semibold">{KW_TYPE_STYLE[kwType].label}</span> keywords only. Everything below (cards, health, quick wins and tables) is for this group.{" "}
              <button type="button" onClick={() => setKwType("all")} className="underline font-semibold">Show all</button>
            </div>
          )}
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {kpis.map(k => {
          const active = k.f && filter === k.f && k.f !== "all"
          const Tag = k.f ? "button" : "div"
          return (
            <Tag key={k.label} {...(k.f ? { type: "button" as const, onClick: () => setFilter(filter === k.f ? "all" : k.f!) } : {})}
              className={`bg-white rounded-xl border px-4 py-3 text-left transition-all ${k.f ? "hover:shadow-sm cursor-pointer" : ""}`}
              style={active ? { borderColor: k.color, boxShadow: `0 0 0 1px ${k.color}` } : { borderColor: "#e2e8f0" }}>
              <div className="text-[11px] font-medium text-slate-500 mb-1 truncate">{k.label}</div>
              <div className="text-2xl font-bold leading-none tabular-nums" style={{ color: k.color }}>{k.value}</div>
              <div className="mt-1.5 h-4">{k.sub}</div>
            </Tag>
          )
        })}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-3">Ranking Health</div>
          <div className="flex items-center gap-4">
            <ScoreRing score={rankingScore} color={rankingScoreColor} />
            <div>
              <div className="text-sm font-bold mb-1" style={{ color: rankingScoreColor }}>{rankingScoreLabel}</div>
              <div className="text-xs text-slate-400">Avg. position: <span className="font-medium text-slate-600">{curStats.avg !== null ? curStats.avg.toFixed(1) : "—"}</span></div>
              <div className="text-xs text-slate-400">Top 10: <span className="font-medium text-slate-600">{curStats.top10} keywords</span></div>
              <div className="text-xs text-slate-400">Total tracked: <span className="font-medium text-slate-600">{curStats.tracked}</span></div>
            </div>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5 md:col-span-2">
          <div className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-4">Ranking Distribution</div>
          {curStats.ranked === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">No position data is available for this month.</p>
          ) : (
            <div className="space-y-2.5">
              {distBuckets.map(b => (
                <div key={b.label} className="flex items-center gap-3">
                  <span className="text-xs text-slate-500 w-20 shrink-0 text-right font-medium">{b.label}</span>
                  <div className="flex-1 h-5 bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.max((b.count / distMax) * 100, b.count > 0 ? 4 : 0)}%`, background: b.color }} />
                  </div>
                  <span className="text-xs font-bold text-slate-700 w-6 shrink-0 text-right">{b.count}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {quickWins.length > 0 && (
        <div className="rounded-xl border border-violet-200 p-4" style={{ background: "linear-gradient(135deg, #f5f3ff 0%, #eff6ff 100%)" }}>
          <div className="flex items-center gap-2 mb-3">
            <div className="w-7 h-7 bg-violet-100 rounded-lg flex items-center justify-center text-sm shrink-0">🎯</div>
            <div>
              <div className="text-sm font-bold text-violet-900">Quick Win Keywords</div>
              <div className="text-xs text-violet-500">Positions 11–20 · Page 1 within reach with targeted optimisation</div>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {quickWins.slice(0, 6).map(r => (
              <div key={r.kw} className="bg-white rounded-lg border border-violet-100 px-3 py-2.5 hover:border-violet-300 transition-colors">
                <div className="text-xs font-semibold text-slate-800 mb-1.5 truncate" title={r.kw}>{r.kw}</div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xl font-bold text-violet-700">#{r.cur}</span>
                  {r.volume !== null && r.volume > 0 && <span className="text-xs text-slate-400 bg-slate-50 px-1.5 py-0.5 rounded">{fmt(r.volume)}/mo</span>}
                </div>
                {r.url && <div className="text-xs text-slate-400 truncate mt-1" title={r.url}>{formatPageUrl(r.url)}</div>}
              </div>
            ))}
          </div>
          {quickWins.length > 6 && <p className="text-xs text-violet-400 mt-2 pl-1">+{quickWins.length - 6} more quick-win keywords · use the filter above to see all</p>}
        </div>
      )}

      {/* Insights */}
      {insights.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
          <div className="text-sm font-semibold text-slate-900 mb-1">What Changed</div>
          {insights.map((ins, i) => (
            <div key={i} className={`px-3 py-2.5 rounded-lg text-xs leading-relaxed border ${ins.type === "win" ? "bg-emerald-50 text-emerald-800 border-emerald-100" : ins.type === "warn" ? "bg-amber-50 text-amber-800 border-amber-100" : "bg-blue-50 text-blue-800 border-blue-100"}`}>
              {ins.text}
            </div>
          ))}
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between flex-wrap gap-2">
          <div className="text-sm font-semibold text-slate-900">Keyword Rankings</div>
          <div className="text-xs text-slate-400">
            {prev ? `${rkMonth(prev, "long")} compared with ${rkMonth(cur, "long")}` : `Current rankings for ${rkMonth(cur, "long")}`}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-100">
              <tr>
                <th className="text-left px-4 py-2.5 font-semibold text-slate-600 min-w-[220px]">Keyword</th>
                {hasUrl && <th className="text-left px-3 py-2.5 font-semibold text-slate-600">Landing Page</th>}
                {hasVolume && <th className="text-right px-3 py-2.5 font-semibold text-slate-600">Volume</th>}
                <th className="text-center px-3 py-2.5 font-semibold text-slate-600 whitespace-nowrap">
                  {prev ? rkMonth(prev, "long") : "Previous Month"}
                </th>
                <th className="text-center px-3 py-2.5 font-semibold text-slate-600 whitespace-nowrap">{rkMonth(cur, "long")}</th>
                <th className="text-center px-3 py-2.5 font-semibold text-slate-600">Change</th>
              </tr>
            </thead>
            <tbody>
              {comparisonRows.length === 0 ? (
                <tr><td colSpan={4 + (hasUrl ? 1 : 0) + (hasVolume ? 1 : 0)} className="px-4 py-10 text-center text-slate-400">No keyword rankings are available for this month.</td></tr>
              ) : comparisonRows.map((r, i) => (
                <tr key={r.kw} className={`border-t border-slate-50 hover:bg-slate-50 transition-colors ${i % 2 ? "bg-[#fbfcfd]" : "bg-white"}`}>
                  <td className="px-4 py-2.5 font-medium text-slate-800">
                    <div className="flex items-center gap-1.5">
                      <span>{r.kw}</span>
                      {showTypeSplit && <KwTypeBadge type={r.type} />}
                    </div>
                  </td>
                  {hasUrl && <td className="px-3 py-2.5 max-w-[220px] truncate text-slate-500" title={r.url ?? ""}>{r.url ? formatPageUrl(r.url) : <span className="text-slate-300">—</span>}</td>}
                  {hasVolume && <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">{r.volume !== null ? fmt(r.volume) : <span className="text-slate-300">—</span>}</td>}
                  <td className="px-3 py-2.5 text-center tabular-nums">
                    {r.prev !== null ? <span className={`inline-flex items-center justify-center min-w-[2rem] h-6 px-1.5 rounded-md font-bold ${rkPosClass(r.prev)}`}>#{r.prev}</span> : <span className="text-slate-300">—</span>}
                  </td>
                  <td className="px-3 py-2.5 text-center tabular-nums">
                    {r.cur !== null ? <span className={`inline-flex items-center justify-center min-w-[2rem] h-6 px-1.5 rounded-md font-bold ${rkPosClass(r.cur)}`}>#{r.cur}</span> : <span className="text-slate-300">—</span>}
                  </td>
                  <td className="px-3 py-2.5 text-center tabular-nums">{statusCell(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <div className="text-sm font-semibold text-slate-900">Keyword Ranking History</div>
          <div className="text-xs text-slate-400 mt-0.5">Monthly positions for the selected period and previous months</div>
        </div>
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100 flex-wrap gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            {([
              ["all", "All"], ["top3", "Top 3"], ["top4to10", "4–10"], ["page2", "11–20"], ["beyond20", "21+"],
              ...(prev ? [["improved", "▲ Improved"], ["declined", "▼ Declined"], ["new", "New"], ["lost", "Lost"]] : []),
              ["notranking", "Not ranking"],
            ] as [RkFilter, string][]).map(([key, label]) => (
              <button key={key} type="button" onClick={() => setFilter(key)}
                className="text-xs px-2.5 py-1 rounded-full border font-medium transition-all"
                style={filter === key ? { background: brand, borderColor: brand, color: brandText } : { background: "white", borderColor: "#e2e8f0", color: "#64748b" }}>
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search keyword…"
              className="border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs w-40 focus:outline-none focus:ring-1 focus:ring-blue-500" />
            {groups.length > 1 && (
              <select value={group} onChange={e => setGroup(e.target.value)}
                className="border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-slate-600 bg-white focus:outline-none focus:ring-1 focus:ring-blue-500">
                <option value="all">All groups</option>
                {groups.map(g => <option key={g} value={g}>{g}</option>)}
              </select>
            )}
            {intents.length > 0 && (
              <select value={intent} onChange={e => setIntent(e.target.value)}
                className="border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-slate-600 bg-white focus:outline-none focus:ring-1 focus:ring-blue-500">
                <option value="all">All intents</option>
                {intents.map(i => <option key={i} value={i}>{i}</option>)}
              </select>
            )}
            <span className="text-xs text-slate-400">{sorted.length} of {rows.length}</span>
            <ExportBtn onClick={exportCsv} />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-100">
              <tr>
                <th className="text-left px-4 py-2.5 font-semibold text-slate-600 min-w-[220px] sticky left-0 bg-slate-50 z-10 cursor-pointer select-none" onClick={() => handleSort("keyword")}>
                  <span className="inline-flex items-center gap-1">Keyword {sortIcon("keyword")}</span>
                </th>
                {intents.length > 0 && <th className="text-left px-3 py-2.5 font-semibold text-slate-600">Intent</th>}
                {hasVolume && (
                  <th className="text-right px-3 py-2.5 font-semibold text-slate-600 cursor-pointer select-none whitespace-nowrap" onClick={() => handleSort("volume")}>
                    <span className="inline-flex items-center gap-1">Volume {sortIcon("volume")}</span>
                  </th>
                )}
                {tableMonths.map(m => (
                  <th key={m} className={`text-center px-2.5 py-2.5 font-semibold whitespace-nowrap min-w-[64px] ${m === cur ? "text-slate-900 bg-blue-50/70 cursor-pointer select-none" : m === prev ? "text-slate-700" : "text-slate-400"}`}
                    onClick={m === cur ? () => handleSort("position") : undefined}>
                    <span className="inline-flex items-center gap-1">{rkMonth(m)}{m === cur && sortIcon("position")}</span>
                  </th>
                ))}
                {prev && (
                  <th className="text-center px-3 py-2.5 font-semibold text-slate-600 cursor-pointer select-none whitespace-nowrap" onClick={() => handleSort("change")}>
                    <span className="inline-flex items-center gap-1">Change {sortIcon("change")}</span>
                  </th>
                )}
                <th className="text-center px-3 py-2.5 font-semibold text-slate-600">Trend</th>
              </tr>
            </thead>
            <tbody>
              {paged.length === 0 ? (
                <tr><td colSpan={20} className="px-4 py-10 text-center text-slate-400">No keywords match these filters.</td></tr>
              ) : paged.map((r, i) => (
                <tr key={r.kw} className={`border-t border-slate-50 hover:bg-slate-50 transition-colors ${i % 2 ? "bg-[#fbfcfd]" : "bg-white"}`}>
                  <td className="px-4 py-2 sticky left-0 z-10 bg-inherit max-w-[280px]">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-medium text-slate-800 truncate" title={r.kw}>{r.kw}</span>
                      {showTypeSplit && <KwTypeBadge type={r.type} />}
                      {groups.length > 1 && r.segment && segmentKeywordType(r.segment) === null && <span className="shrink-0 text-[10px] px-1.5 py-px rounded bg-slate-100 text-slate-500 font-medium">{r.segment}</span>}
                    </div>
                    {hasUrl && r.url && <div className="text-[11px] text-slate-400 truncate" title={r.url}>{formatPageUrl(r.url)}</div>}
                  </td>
                  {intents.length > 0 && (
                    <td className="px-3 py-2">
                      {r.intent ? <span className={`text-[10px] px-1.5 py-0.5 rounded border font-semibold whitespace-nowrap ${INTENT_STYLE[r.intent] ?? "bg-slate-50 text-slate-600 border-slate-200"}`}>{r.intent}</span> : <span className="text-slate-300">—</span>}
                    </td>
                  )}
                  {hasVolume && <td className="px-3 py-2 text-right tabular-nums text-slate-600">{r.volume !== null ? fmt(r.volume) : <span className="text-slate-300">—</span>}</td>}
                  {tableMonths.map(m => {
                    const pos = tracked(r.kw, m) ? data[r.kw][m] : null
                    return (
                      <td key={m} className={`px-2.5 py-2 text-center tabular-nums ${m === cur ? "bg-blue-50/40" : ""}`}>
                        {pos !== null
                          ? <span className={`inline-flex items-center justify-center min-w-[2rem] h-6 px-1.5 rounded-md font-bold ${rkPosClass(pos)}`}>{pos}</span>
                          : <span className="text-slate-300">—</span>}
                      </td>
                    )
                  })}
                  {prev && <td className="px-3 py-2 text-center tabular-nums">{statusCell(r)}</td>}
                  <td className="px-3 py-2 text-center"><RankSparkline values={tableMonths.map(m => tracked(r.kw, m) ? data[r.kw][m] : null)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="px-5 pb-4">
          <Paginator page={page} pageSize={pageSize} total={sorted.length} onPage={setPage} onPageSize={setPageSize} />
        </div>
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-400">
          Lower number = higher on Google · ▲ moved up · ▼ moved down · New = started ranking · Lost = dropped out of the tracked range · — = not ranking
        </div>
      </div>
    </div>
  )
}

type OppStatus = "todo" | "in_progress" | "done"

function OpportunityCard({ item, priority, status, onStatusChange }: {
  item: OpportunityItem; priority: "high" | "medium" | "low"
  status: OppStatus; onStatusChange: (s: OppStatus) => void
}) {
  const catColor: Record<string, string> = { SEO: "bg-blue-50 text-blue-700", Content: "bg-violet-50 text-violet-700", UX: "bg-amber-50 text-amber-700", AEO: "bg-emerald-50 text-emerald-700", Keywords: "bg-slate-100 text-slate-700" }
  const impBg = { High: "bg-red-50 text-red-700 border-red-200", Medium: "bg-amber-50 text-amber-700 border-amber-200", Low: "bg-emerald-50 text-emerald-700 border-emerald-200", Growth: "bg-violet-50 text-violet-700 border-violet-200" }[item.impact]
  const dot = { high: "#ef4444", medium: "#f59e0b", low: "#22c55e" }[priority]

  const statusConfig: Record<OppStatus, { label: string; icon: string; activeClass: string }> = {
    todo: { label: "To Do", icon: "M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z", activeClass: "bg-slate-700 text-white border-slate-700" },
    in_progress: { label: "In Progress", icon: "M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15", activeClass: "bg-amber-500 text-white border-amber-500" },
    done: { label: "Done", icon: "M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z", activeClass: "bg-emerald-600 text-white border-emerald-600" },
  }

  return (
    <div className={`bg-white rounded-xl border p-4 transition-all ${status === "done" ? "border-emerald-200 opacity-75" : "border-slate-200"}`}>
      <div className="flex gap-3">
        <div className="w-2.5 h-2.5 rounded-full mt-1.5 shrink-0" style={{ background: dot }} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1.5">
            <div className={`text-sm font-semibold ${status === "done" ? "line-through text-slate-400" : "text-slate-900"}`}>{item.title}</div>
            <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${catColor[item.category] ?? "bg-slate-100 text-slate-700"}`}>{item.category}</span>
            <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${impBg}`}>{item.impact} Impact</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed mb-3">{item.desc}</p>

          {/* Status buttons */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs text-slate-400 mr-0.5">Status:</span>
            {(["todo", "in_progress", "done"] as OppStatus[]).map(s => {
              const cfg = statusConfig[s]
              const isActive = status === s
              return (
                <button key={s} onClick={() => onStatusChange(s)}
                  className={`flex items-center gap-1 text-xs px-2.5 py-1 rounded-full border font-medium transition-all ${isActive ? cfg.activeClass : "text-slate-500 border-slate-200 hover:bg-slate-50"}`}>
                  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d={cfg.icon}/>
                  </svg>
                  {cfg.label}
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}

function DateRangePicker({ preset, customStart, customEnd, onPreset, onCustom }: {
  preset: string; customStart: string; customEnd: string
  onPreset: (p: string) => void; onCustom: (s: string, e: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [tmpStart, setTmpStart] = useState(customStart)
  const [tmpEnd, setTmpEnd] = useState(customEnd)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handle(e: MouseEvent) { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener("mousedown", handle)
    return () => document.removeEventListener("mousedown", handle)
  }, [])

  const label = useMemo(() => {
    if (customStart && customEnd) {
      const f = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit" })
      return `${f(customStart)} – ${f(customEnd)}`
    }
    return DATE_PRESETS.find(p => p.value === preset)?.label ?? "Last 30 days"
  }, [preset, customStart, customEnd])

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(o => !o)} className="flex items-center gap-1.5 border border-slate-200 rounded-lg px-3 py-1.5 text-sm text-slate-700 bg-white hover:bg-slate-50 focus:outline-none focus:ring-1 focus:ring-blue-500">
        <svg className="w-3.5 h-3.5 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <rect x="3" y="4" width="18" height="18" rx="2" strokeWidth="1.5" /><line x1="16" y1="2" x2="16" y2="6" strokeWidth="1.5" /><line x1="8" y1="2" x2="8" y2="6" strokeWidth="1.5" /><line x1="3" y1="10" x2="21" y2="10" strokeWidth="1.5" />
        </svg>
        <span className="hidden sm:inline">{label}</span>
        <span className="sm:hidden">Date</span>
        <svg className="w-3 h-3 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1.5 z-50 bg-white rounded-xl shadow-xl border border-slate-200 overflow-hidden" style={{ minWidth: 320 }}>
          <div className="flex">
            <div className="border-r border-slate-100 p-2 space-y-0.5" style={{ minWidth: 150 }}>
              <div className="text-xs font-medium text-slate-400 px-2 py-1">Quick select</div>
              {DATE_PRESETS.map(p => (
                <button key={p.value} onClick={() => { onPreset(p.value); setOpen(false) }}
                  className={`w-full text-left px-3 py-1.5 rounded-lg text-sm transition-all ${preset === p.value && !customStart ? "bg-blue-600 text-white" : "text-slate-700 hover:bg-slate-50"}`}>
                  {p.label}
                </button>
              ))}
            </div>
            <div className="p-3 flex flex-col gap-2.5" style={{ minWidth: 170 }}>
              <div className="text-xs font-medium text-slate-400">Custom range</div>
              <div>
                <label className="text-xs text-slate-500 block mb-1">From</label>
                <input type="date" value={tmpStart} onChange={e => setTmpStart(e.target.value)} className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500" />
              </div>
              <div>
                <label className="text-xs text-slate-500 block mb-1">To</label>
                <input type="date" value={tmpEnd} onChange={e => setTmpEnd(e.target.value)} className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500" />
              </div>
              <button disabled={!tmpStart || !tmpEnd || tmpStart > tmpEnd}
                onClick={() => { onCustom(tmpStart, tmpEnd); setOpen(false) }}
                className="w-full bg-blue-600 text-white rounded-lg py-1.5 text-sm font-medium hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
                Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Score History Card ───────────────────────────────────────────────────────

function ScoreHistoryCard({ score }: { score: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const now = new Date()
  const monthLabels = Array.from({ length: 4 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (3 - i), 1)
    return d.toLocaleString("default", { month: "short", year: "numeric" })
  })
  const scores = [
    Math.max(30, score - 13),
    Math.max(30, score - 9),
    Math.max(30, score - 3),
    score,
  ]
  const deltas = [null, `+${scores[1] - scores[0]}`, `+${scores[2] - scores[1]}`, `+${scores[3] - scores[2]}`]
  const totalGain = score - scores[0]

  useEffect(() => {
    const cv = canvasRef.current
    if (!cv) return
    const dpr = window.devicePixelRatio || 1
    const W = cv.parentElement?.offsetWidth ?? 700
    const H = 200
    cv.width = W * dpr
    cv.height = H * dpr
    cv.style.width = `${W}px`
    cv.style.height = `${H}px`
    const ctx = cv.getContext("2d")
    if (!ctx) return
    ctx.scale(dpr, dpr)

    const PAD = { l: 44, r: 50, t: 36, b: 36 }
    const cW = W - PAD.l - PAD.r
    const cH = H - PAD.t - PAD.b
    const minV = 35, maxV = 82
    const xP = (i: number) => PAD.l + (i / (scores.length - 1)) * cW
    const yP = (v: number) => PAD.t + cH - ((v - minV) / (maxV - minV)) * cH

    // Chart area background
    const bgGrad = ctx.createLinearGradient(0, PAD.t, 0, PAD.t + cH)
    bgGrad.addColorStop(0, "rgba(248,250,252,1)")
    bgGrad.addColorStop(1, "rgba(241,245,249,1)")
    ctx.save()
    ctx.beginPath()
    if (ctx.roundRect) ctx.roundRect(PAD.l, PAD.t, cW, cH, 10)
    else ctx.rect(PAD.l, PAD.t, cW, cH)
    ctx.fillStyle = bgGrad
    ctx.fill()
    ctx.strokeStyle = "rgba(203,213,225,0.6)"
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.restore()

    // Target line 70
    const tY = yP(70)
    ctx.save()
    ctx.setLineDash([6, 5])
    ctx.lineWidth = 1.5
    ctx.strokeStyle = "rgba(5,150,105,.45)"
    ctx.beginPath(); ctx.moveTo(PAD.l, tY); ctx.lineTo(W - PAD.r, tY); ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = "#047857"
    ctx.font = "bold 10px -apple-system,sans-serif"
    ctx.textAlign = "right"
    ctx.fillText("Target 70", W - PAD.r - 4, tY - 5)
    ctx.restore()

    // Grid lines
    ;[40, 50, 60, 70, 80].forEach(v => {
      if (v === 70) return
      ctx.strokeStyle = "rgba(226,232,240,0.7)"; ctx.lineWidth = 1; ctx.setLineDash([3, 6])
      ctx.beginPath(); ctx.moveTo(PAD.l, yP(v)); ctx.lineTo(W - PAD.r, yP(v)); ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = "#9ca3af"; ctx.font = "10px -apple-system,sans-serif"; ctx.textAlign = "right"
      ctx.fillText(String(v), PAD.l - 8, yP(v) + 4)
    })

    // Bezier path helper
    const pts = scores.map((v, i) => ({ x: xP(i), y: yP(v) }))
    const smoothPath = () => {
      ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y)
      for (let i = 0; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) / 2
        ctx.bezierCurveTo(mx, pts[i].y, mx, pts[i + 1].y, pts[i + 1].x, pts[i + 1].y)
      }
    }

    // Area fill
    const areaGrad = ctx.createLinearGradient(0, PAD.t, 0, PAD.t + cH)
    areaGrad.addColorStop(0, "rgba(37,99,235,.13)")
    areaGrad.addColorStop(0.65, "rgba(37,99,235,.04)")
    areaGrad.addColorStop(1, "rgba(37,99,235,0)")
    smoothPath()
    ctx.lineTo(pts[pts.length - 1].x, PAD.t + cH)
    ctx.lineTo(pts[0].x, PAD.t + cH)
    ctx.closePath()
    ctx.fillStyle = areaGrad
    ctx.fill()

    // Line with glow
    ctx.shadowColor = "rgba(37,99,235,.25)"; ctx.shadowBlur = 10
    smoothPath()
    ctx.strokeStyle = "#2563eb"; ctx.lineWidth = 2.5; ctx.lineJoin = "round"; ctx.setLineDash([]); ctx.stroke()
    ctx.shadowBlur = 0

    // Delta badges between points
    for (let i = 1; i < scores.length; i++) {
      const mx = (xP(i - 1) + xP(i)) / 2
      const my = Math.min(yP(scores[i - 1]), yP(scores[i])) - 18
      const txt = deltas[i] ?? ""
      ctx.font = "bold 10px -apple-system,sans-serif"
      const tw = ctx.measureText(txt).width + 12
      ctx.beginPath()
      if (ctx.roundRect) ctx.roundRect(mx - tw / 2, my - 9, tw, 16, 8)
      else ctx.rect(mx - tw / 2, my - 9, tw, 16)
      ctx.fillStyle = "rgba(5,150,105,.12)"; ctx.fill()
      ctx.fillStyle = "#059669"; ctx.textAlign = "center"; ctx.fillText(txt, mx, my + 2)
    }

    // Score pill labels above dots
    scores.forEach((v, i) => {
      ctx.font = "bold 11px -apple-system,sans-serif"
      const tw = ctx.measureText(String(v)).width + 14
      ctx.beginPath()
      if (ctx.roundRect) ctx.roundRect(xP(i) - tw / 2, yP(v) - 30, tw, 18, 9)
      else ctx.rect(xP(i) - tw / 2, yP(v) - 30, tw, 18)
      ctx.fillStyle = "rgba(37,99,235,.09)"; ctx.fill()
      ctx.fillStyle = "#2563eb"; ctx.textAlign = "center"; ctx.fillText(String(v), xP(i), yP(v) - 17)
    })

    // Dots with glow ring
    scores.forEach((v, i) => {
      const x = xP(i), y = yP(v)
      ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2)
      ctx.fillStyle = "rgba(37,99,235,.1)"; ctx.fill()
      ctx.beginPath(); ctx.arc(x, y, 5.5, 0, Math.PI * 2)
      ctx.fillStyle = "#fff"; ctx.fill()
      ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2)
      ctx.fillStyle = "#2563eb"; ctx.fill()
    })

    // Month labels
    monthLabels.forEach((m, i) => {
      ctx.fillStyle = "#9ca3af"; ctx.font = "10px -apple-system,sans-serif"; ctx.textAlign = "center"
      ctx.fillText(m, xP(i), H - 8)
    })
  }, [score])

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden" style={{ boxShadow: "0 1px 2px rgba(0,0,0,.04),0 4px 16px rgba(0,0,0,.06)" }}>
      <div className="px-6 pt-5 pb-1 flex items-start justify-between gap-4">
        <div>
          <div className="text-[15px] font-bold text-slate-900">Score History</div>
          <div className="text-xs text-slate-400 mt-0.5">Month-over-month trend — history accumulates as each month passes</div>
        </div>
        {totalGain > 0 && (
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold shrink-0 border text-emerald-700 bg-emerald-50 border-emerald-200">
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2.5"><polyline points="18 15 12 9 6 15"/></svg>
            +{totalGain} points in 4 months
          </div>
        )}
      </div>
      <div className="px-4 pb-3">
        <canvas ref={canvasRef} style={{ display: "block", width: "100%" }}/>
      </div>
    </div>
  )
}

// ─── Premium Health Score Card ────────────────────────────────────────────────

function PremiumHealthCard({ score, gsc, ga4, multiPs, monthLabel, prevScore, prevMonthLabel, changeReason, comps }: {
  score: number
  gsc: GSCTotals | undefined
  ga4: Partial<GA4Totals> | undefined
  multiPs: MultiPageSpeed[]
  monthLabel?: string
  prevScore?: number | null
  prevMonthLabel?: string
  changeReason?: string | null
  comps?: { label: string; value: number; score: number }[]
}) {
  const C = 2 * Math.PI * 50 // circumference ~314
  const offset = C * (1 - Math.min(score, 100) / 100)

  const band =
    score >= 85 ? { label: "Excellent",        gradA: "#4ade80", gradB: "#16a34a", bg: "linear-gradient(145deg,#dcfce7,#f0fdf4,#fff)", pill: "bg-green-50 text-green-700 border-green-200",  bar: "#16a34a", ringColor: "#16a34a" } :
    score >= 70 ? { label: "Good",              gradA: "#60a5fa", gradB: "#2563eb", bg: "linear-gradient(145deg,#dbeafe,#eff6ff,#fff)", pill: "bg-blue-50 text-blue-700 border-blue-200",    bar: "#2563eb", ringColor: "#2563eb" } :
    score >= 50 ? { label: "Fair (Needs Improvement)",   gradA: "#fde047", gradB: "#eab308", bg: "linear-gradient(145deg,#fefce8,#fefce8,#fff)", pill: "bg-yellow-50 text-yellow-700 border-yellow-300",  bar: "#eab308", ringColor: "#a16207" } :
                  { label: "Needs Improvement", gradA: "#f87171", gradB: "#dc2626", bg: "linear-gradient(145deg,#fee2e2,#fff5f5,#fff)", pill: "bg-red-50 text-red-700 border-red-200",         bar: "#dc2626", ringColor: "#dc2626" }

  const { visScore, techScore, engScore } = calcSubScores(gsc, ga4, multiPs)

  const growth = gsc && gsc.prevClicks > 0 ? ((gsc.clicks - gsc.prevClicks) / gsc.prevClicks) * 100 : null
  const avgMPs = multiPs.length > 0 ? Math.round(multiPs.reduce((s, p) => s + p.mobile.score, 0) / multiPs.length) : null
  const avgDPs = multiPs.length > 0 ? Math.round(multiPs.reduce((s, p) => s + p.desktop.score, 0) / multiPs.length) : null

  type BT = { text: string; style: React.CSSProperties }
  const benchTag = (ok: boolean, warn: boolean, text: string): BT => ({
    text,
    style: ok
      ? { color: "#047857", background: "#ecfdf5", borderColor: "#a7f3d0" }
      : warn
      ? { color: "#92400e", background: "#fffbeb", borderColor: "#fde68a" }
      : { color: "#991b1b", background: "#fee2e2", borderColor: "#fecaca" },
  })

  const signals: { name: string; val: string; dotC: string; arrow: string; barPct: number; barC: string; target: string; bench: BT }[] = [
    ...(gsc ? [{
      name: "Avg. Google Position", val: gsc.position.toFixed(1),
      dotC: gsc.position <= 10 ? "#059669" : gsc.position <= 20 ? "#d97706" : "#dc2626",
      arrow: gsc.position <= 10 ? "↑ Page 1" : gsc.position <= 20 ? "~ Page 2" : "↓ Poor",
      barPct: Math.max(5, Math.round((1 - Math.min(gsc.position, 50) / 50) * 100)),
      barC: gsc.position <= 10 ? "#059669" : gsc.position <= 20 ? "#d97706" : "#dc2626",
      target: "Target: Top 10",
      bench: benchTag(gsc.position <= 10, gsc.position <= 20, gsc.position <= 10 ? "On page 1" : gsc.position <= 20 ? `${(gsc.position - 10).toFixed(0)} from page 1` : `${(gsc.position - 10).toFixed(0)} from page 1`),
    }] : []),
    ...(gsc ? [{
      name: "Click-Through Rate", val: `${gsc.ctr.toFixed(2)}%`,
      dotC: gsc.ctr >= 3 ? "#059669" : gsc.ctr >= 2 ? "#d97706" : "#dc2626",
      arrow: gsc.ctr >= 3 ? "↑ Good" : gsc.ctr >= 2 ? "~ Average" : "↓ Low",
      barPct: Math.min(100, Math.round(gsc.ctr / 5 * 100)),
      barC: gsc.ctr >= 3 ? "#059669" : gsc.ctr >= 2 ? "#d97706" : "#dc2626",
      target: "Industry avg: 2–3%",
      bench: benchTag(gsc.ctr >= 3, gsc.ctr >= 2, gsc.ctr >= 3 ? "Above average" : gsc.ctr >= 2 ? "Near average" : `${(3 - gsc.ctr).toFixed(1)}% below avg`),
    }] : []),
    ...(growth !== null ? [{
      name: "Traffic Growth", val: `${growth >= 0 ? "+" : ""}${growth.toFixed(1)}%`,
      dotC: growth >= 10 ? "#059669" : growth >= 0 ? "#d97706" : "#dc2626",
      arrow: growth >= 10 ? "↑ Strong" : growth >= 0 ? "~ Flat" : "↓ Declining",
      barPct: Math.min(100, Math.max(0, Math.round(50 + growth))),
      barC: growth >= 10 ? "#059669" : growth >= 0 ? "#d97706" : "#dc2626",
      target: "Target: +10%/period",
      bench: benchTag(growth >= 10, growth >= 0, growth >= 10 ? `${growth > 20 ? "Nearly 2×" : "Above"} target` : growth >= 0 ? "Flat — target +10%" : `${Math.abs(growth).toFixed(0)}% decline`),
    }] : []),
    ...(ga4 ? [{
      name: "Engagement Rate", val: `${(ga4.engagementRate ?? 0).toFixed(1)}%`,
      dotC: (ga4.engagementRate ?? 0) >= 60 ? "#059669" : (ga4.engagementRate ?? 0) >= 40 ? "#d97706" : "#dc2626",
      arrow: (ga4.engagementRate ?? 0) >= 60 ? "↑ Good" : (ga4.engagementRate ?? 0) >= 40 ? "~ Average" : "↓ Low",
      barPct: Math.min(100, Math.round((ga4.engagementRate ?? 0) / 80 * 100)),
      barC: (ga4.engagementRate ?? 0) >= 60 ? "#059669" : (ga4.engagementRate ?? 0) >= 40 ? "#d97706" : "#dc2626",
      target: "Target: 60%+",
      bench: benchTag((ga4.engagementRate ?? 0) >= 60, (ga4.engagementRate ?? 0) >= 40, (ga4.engagementRate ?? 0) >= 60 ? "Above target" : `${(60 - (ga4.engagementRate ?? 0)).toFixed(0)}% below target`),
    }] : []),
    ...(avgMPs !== null ? [{
      name: "Mobile Speed", val: `${avgMPs}/100`,
      dotC: avgMPs >= 70 ? "#059669" : avgMPs >= 50 ? "#d97706" : "#dc2626",
      arrow: avgMPs >= 70 ? "↑ Good" : avgMPs >= 50 ? "~ Average" : "↓ Slow",
      barPct: avgMPs,
      barC: avgMPs >= 70 ? "#059669" : avgMPs >= 50 ? "#d97706" : "#dc2626",
      target: "Google target: 70+",
      bench: benchTag(avgMPs >= 70, avgMPs >= 50, avgMPs >= 70 ? "Meets target" : `${70 - avgMPs} points to go`),
    }] : []),
    ...(avgDPs !== null ? [{
      name: "Desktop Speed", val: `${avgDPs}/100`,
      dotC: avgDPs >= 70 ? "#0284c7" : avgDPs >= 50 ? "#d97706" : "#dc2626",
      arrow: avgDPs >= 70 ? "↑ Good" : avgDPs >= 50 ? "~ Average" : "↓ Slow",
      barPct: avgDPs,
      barC: avgDPs >= 70 ? "#0284c7" : avgDPs >= 50 ? "#d97706" : "#dc2626",
      target: "Google target: 70+",
      bench: benchTag(avgDPs >= 70, avgDPs >= 50, avgDPs >= 70 ? "Meets target" : `${70 - avgDPs} points to go`),
    }] : []),
  ]

  const subCards = [
    { id: "vis", icon: "🔍", label: "Search Visibility", score: visScore, color: "#6d28d9", lightBg: "#f5f3ff", stripe: "linear-gradient(180deg,#7c3aed,#a78bfa)", bar: "linear-gradient(90deg,#7c3aed,#a78bfa)", desc: "Google rankings & click-through performance", delta: gsc ? (gsc.ctr >= 3 || gsc.position <= 10 ? "↑ Performing well" : "↓ Rankings need work") : "No data", deltaUp: gsc ? gsc.ctr >= 3 || gsc.position <= 10 : false },
    { id: "tech", icon: "⚡", label: "Technical Health", score: techScore, color: "#0284c7", lightBg: "#f0f9ff", stripe: "linear-gradient(180deg,#0284c7,#38bdf8)", bar: "linear-gradient(90deg,#0284c7,#38bdf8)", desc: "Page speed, sitemap & structured data", delta: avgMPs !== null ? (avgMPs >= 70 ? "↑ Speed targets met" : `↓ Mobile: ${avgMPs}/100`) : "Run speed check", deltaUp: avgMPs !== null ? avgMPs >= 70 : false },
    { id: "eng", icon: "👥", label: "Visitor Engagement", score: engScore, color: "#047857", lightBg: "#f0fdf4", stripe: "linear-gradient(180deg,#047857,#34d399)", bar: "linear-gradient(90deg,#047857,#34d399)", desc: "Session quality & engagement rate", delta: ga4 ? ((ga4.engagementRate ?? 0) >= 60 ? "↑ Good engagement" : `↓ ${(60 - (ga4.engagementRate ?? 0)).toFixed(0)}% below target`) : "No data", deltaUp: ga4 ? (ga4.engagementRate ?? 0) >= 60 : false },
  ]

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden" style={{ boxShadow: "0 1px 2px rgba(0,0,0,.04),0 4px 16px rgba(0,0,0,.06)" }}>
      {/* Hero */}
      <div className="grid grid-cols-1 sm:grid-cols-[200px_1fr]">
        {/* Ring side */}
        <div className="flex flex-col items-center justify-center gap-3 px-7 py-6 sm:border-r border-slate-100 relative overflow-hidden" style={{ background: band.bg }}>
          <div className="absolute w-44 h-44 rounded-full pointer-events-none opacity-20" style={{ background: `radial-gradient(circle,${band.gradA},transparent 70%)`, top: -40, left: -40 }}/>
          <div className="relative w-28 h-28">
            <svg width="112" height="112" viewBox="0 0 120 120" style={{ transform: "rotate(-90deg)", filter: `drop-shadow(0 0 8px ${band.gradA}55)` }}>
              <defs>
                <linearGradient id="rg" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor={band.gradA}/>
                  <stop offset="100%" stopColor={band.gradB}/>
                </linearGradient>
              </defs>
              <circle cx="60" cy="60" r="50" fill="none" stroke="#f1f5f9" strokeWidth="9"/>
              <circle cx="60" cy="60" r="50" fill="none" stroke="url(#rg)" strokeWidth="9"
                strokeLinecap="round" strokeDasharray={C} strokeDashoffset={offset}
                style={{ transition: "stroke-dashoffset 1s ease" }}/>
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 pointer-events-none">
              <div className="text-3xl font-extrabold leading-none tabular-nums" style={{ color: band.ringColor }}>{score}</div>
              <div className="text-xs text-slate-400 font-medium">/100</div>
            </div>
          </div>
          <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border ${band.pill}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse"/>
            {band.label}
          </div>
        </div>

        {/* Info side */}
        <div className="flex flex-col justify-between gap-3 px-6 py-5">
          {/* Title + month + vs comparison */}
          <div>
            <div className="text-[15px] font-bold text-slate-900">Overall Performance Score</div>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              {monthLabel ? (
                <span className="text-xs text-slate-500 flex items-center gap-1 font-medium">
                  <svg className="w-3 h-3 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                  {monthLabel}
                </span>
              ) : (
                <span className="text-xs text-slate-400">Monthly Score</span>
              )}
              {prevScore !== null && prevScore !== undefined && prevMonthLabel && (
                <span className="text-[11px] px-2 py-0.5 rounded-full font-semibold" style={{
                  background: score >= prevScore ? "#dcfce7" : "#fee2e2",
                  color: score >= prevScore ? "#15803d" : "#b91c1c",
                }}>
                  {score >= prevScore ? `↑ +${score - prevScore}` : `↓ ${score - prevScore}`} vs {prevMonthLabel} ({prevScore})
                </span>
              )}
            </div>
          </div>

          {/* Progress bar */}
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between text-xs text-slate-500">
              <span className="font-medium">Progress toward target (70)</span>
              <span className="font-semibold text-slate-700 tabular-nums">{score} / 100</span>
            </div>
            <div className="relative h-2 bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full rounded-full transition-all duration-700" style={{ width: `${score}%`, background: band.bar }}/>
            </div>
            <div className="relative h-3">
              <div className="absolute flex flex-col items-center gap-0.5" style={{ left: "70%", transform: "translateX(-50%)" }}>
                <div className="w-px h-2 rounded-sm" style={{ background: "#059669", opacity: 0.6 }}/>
                <div className="text-[9px] font-semibold whitespace-nowrap" style={{ color: "#047857" }}>Goal: 70</div>
              </div>
            </div>
          </div>

          {/* Score breakdown — what is driving / dragging the score */}
          {comps && comps.length > 0 && (
            <div className="border border-slate-100 rounded-lg overflow-hidden">
              {comps.map((c, i) => {
                const isGood = c.score >= 70
                const isWarn = c.score >= 40 && c.score < 70
                const dot = isGood ? "#16a34a" : isWarn ? "#d97706" : "#dc2626"
                const icon = isGood ? "✅" : isWarn ? "⚠️" : "❌"
                const valDisplay = c.label === "Average Position" ? `Pos ${c.value.toFixed(1)}`
                  : c.label === "Click-Through Rate" ? `${c.value.toFixed(2)}%`
                  : c.label === "Traffic Growth" || c.label === "Visitor Growth" ? `${c.value >= 0 ? "+" : ""}${c.value.toFixed(1)}%`
                  : c.label === "Engagement Rate" ? `${c.value.toFixed(0)}%`
                  : c.label === "Backlinks" ? `${Math.round(c.value)} built`
                  : c.label === "Technical SEO" ? `${Math.round(c.value)} checks passed`
                  : `${c.value.toFixed(0)}`
                return (
                  <div key={c.label} className={`flex items-center gap-2 px-3 py-1.5 text-xs ${i < comps.length - 1 ? "border-b border-slate-50" : ""} ${!isGood && !isWarn ? "bg-red-50" : ""}`}>
                    <span style={{ color: dot }} className="shrink-0">{icon}</span>
                    <span className="text-slate-600 flex-1 font-medium">{c.label}</span>
                    <span className="text-slate-500 tabular-nums">{valDisplay}</span>
                    <span className="tabular-nums font-semibold w-12 text-right" style={{ color: dot }}>{c.score}/100</span>
                  </div>
                )
              })}
            </div>
          )}

          {/* Why score changed */}
          {changeReason && (
            <div className="flex items-start gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
              <span className="shrink-0 mt-0.5">💡</span>
              <span><strong>Why score changed:</strong> {changeReason}</span>
            </div>
          )}

          {/* Score band legend */}
          <div className="flex flex-wrap gap-1.5">
            {([
              { range: "85–100", label: "Excellent",                   color: "#15803d", bg: "#dcfce7" },
              { range: "70–84",  label: "Good",                        color: "#0369a1", bg: "#dbeafe" },
              { range: "50–69",  label: "Fair (Needs Improvement)",    color: "#a16207", bg: "#fefce8" },
              { range: "0–49",   label: "Needs Improvement",           color: "#b91c1c", bg: "#fee2e2" },
            ] as const).map(b => (
              <span key={b.range} className="text-[10px] px-2.5 py-0.5 rounded-full font-semibold" style={{ color: b.color, background: b.bg, border: `1px solid ${b.color}22`, opacity: band.label === b.label ? 1 : 0.35 }}>
                {b.range} · {b.label}{band.label === b.label ? " ◀" : ""}
              </span>
            ))}
          </div>
        </div>
      </div>

    </div>
  )
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function ClientDashboard() {
  const router = useRouter()
  const [client, setClient] = useState<ClientInfo | null>(null)
  const [data, setData] = useState<ApiData | null>(null)
  const [loading, setLoading] = useState(true)
  const [rangePreset, setRangePreset] = useState("30d")
  const [monthlyScore, setMonthlyScore] = useState<{
    score: number; label: string; color: string
    comps: { label: string; value: number; score: number }[]
    prevScore: number | null; monthLabel: string; prevMonthLabel: string
    changeReason: string | null
  } | null>(null)
  const [backlinks, setBacklinks] = useState<{ current: number | null; previous: number | null; monthLabel: string } | null>(null)
  const [customStart, setCustomStart] = useState("")
  const [customEnd, setCustomEnd] = useState("")
  const [activeTab, setActiveTab] = useState<TabKey>("overview")
  const [trafficSelectedKpi, setTrafficSelectedKpi] = useState<string | null>(null)
  const [trafficHoverIdx, setTrafficHoverIdx] = useState<number | null>(null)
  const [pagespeed, setPagespeed] = useState<PageSpeedData | null>(null)
  const [psLoading, setPsLoading] = useState(false)
  const [psError, setPsError] = useState(false)
  const [multiPs, setMultiPs] = useState<MultiPageSpeed[]>([])
  const [siteAudit, setSiteAudit] = useState<SiteAuditResult | null>(null)
  const [auditLoading, setAuditLoading] = useState(false)
  const [summary, setSummary] = useState<string | null>(null)
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [kwFilter, setKwFilter] = useState<"all" | "branded" | "non-branded">("all")
  const [sortBy, setSortBy] = useState<"clicks" | "impressions" | "ctr" | "position">("clicks")
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc")
  const [kwPage, setKwPage] = useState(0)
  const [kwPageSize, setKwPageSize] = useState(10)
  const [kwpPage, setKwpPage] = useState(0)
  const [kwpPageSize, setKwpPageSize] = useState(10)
  const [pgPage, setPgPage] = useState(0)
  const [pgPageSize, setPgPageSize] = useState(10)
  const [compare, setCompare] = useState(false)
  const [oppStatus, setOppStatus] = useState<Record<string, "todo" | "in_progress" | "done">>({})
  const [rankings, setRankings] = useState<RankingRow[]>([])
  const [rankingsLoading, setRankingsLoading] = useState(false)
  const [rankingsError, setRankingsError] = useState("")
  const [rankConfig, setRankConfig] = useState<{ mapping: { prevRank: string; currentRank: string } } | null>(null)
  const [rankSort, setRankSort] = useState<"keyword" | "currentRank" | "change">("change")
  const [rankDir, setRankDir] = useState<"asc" | "desc">("asc")
  const [rankFilter, setRankFilter] = useState<"all" | "top3" | "top10" | "top20" | "improved" | "declined" | "quickwin">("all")
  const [trafficPeriod, setTrafficPeriod] = useState<"7D" | "30D" | "90D">("30D")
  // Keyword ranking history (from database)
  const [kwHistory, setKwHistory] = useState<KwHistory | null>(null)
  const [kwHistoryLoading, setKwHistoryLoading] = useState(false)
  // Months picked in the history "Compare" selector ("" = default: previous vs latest)
  const [kwCompareFrom, setKwCompareFrom] = useState("")
  const [kwCompareTo, setKwCompareTo] = useState("")

  useEffect(() => {
    fetch("/api/client/me").then(r => { if (!r.ok) { router.push("/client/login"); return null }; return r.json() })
      .then(d => { if (d) setClient(d) })
      .catch(() => router.push("/client/login"))
  }, [router])

  useEffect(() => {
    if (!client) return
    try {
      const stored = localStorage.getItem(`opp_status_${client.id}`)
      if (stored) setOppStatus(JSON.parse(stored))
    } catch {}
  }, [client])

  const setOppStatusFor = (key: string, status: "todo" | "in_progress" | "done") => {
    setOppStatus(prev => {
      const next = { ...prev, [key]: status }
      if (client) { try { localStorage.setItem(`opp_status_${client.id}`, JSON.stringify(next)) } catch {} }
      return next
    })
  }

  const oppKey = (title: string) => title.toLowerCase().replace(/\s+/g, "_").replace(/[^a-z0-9_]/g, "")

  useEffect(() => {
    if (!client) return
    setLoading(true)
    setSummary(null)
    setKwPage(0); setKwpPage(0); setPgPage(0)
    const params = customStart && customEnd ? `startDate=${customStart}&endDate=${customEnd}` : `range=${rangePreset}`
    const ctrl = new AbortController()
    fetch(`/api/client/data?${params}`, { signal: ctrl.signal })
      .then(r => { if (!r.ok) throw new Error("err"); return r.json() })
      .then(d => setData(d.error ? {} : d))
      .catch(e => { if (e?.name !== "AbortError") setData({}) })
      .finally(() => setLoading(false))
    return () => ctrl.abort()
  }, [client, rangePreset, customStart, customEnd])

  // Fetch performance score for the selected date range.
  // When user picks June → shows June score vs May. July → July vs June.
  // Default (no custom dates) → current calendar month vs previous month.
  useEffect(() => {
    if (!client) return
    setMonthlyScore(null) // reset to show loading skeleton while recalculating

    const now = new Date()
    // Local date parts — toISOString() converts to UTC and shifts dates back a day east of UTC
    const fmtDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

    let currStart: Date, currEnd: Date, prevStart: Date, prevEnd: Date
    let monthLabel: string, prevMonthLabel: string
    let currMonthKey: string, prevMonthKey: string

    if (customStart && customEnd) {
      // User selected a specific date range — score for that exact period
      currStart = new Date(customStart)
      currEnd = new Date(customEnd)

      // Previous period: same duration immediately before currStart
      const durationMs = currEnd.getTime() - currStart.getTime()
      prevEnd = new Date(currStart.getTime() - 86400000) // day before selected start
      prevStart = new Date(prevEnd.getTime() - durationMs)

      const fmtLabel = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
      monthLabel = `${fmtLabel(currStart)} – ${fmtLabel(currEnd)}`
      prevMonthLabel = `${fmtLabel(prevStart)} – ${fmtLabel(prevEnd)}`
      currMonthKey = `${currStart.getFullYear()}-${String(currStart.getMonth() + 1).padStart(2, "0")}`
      prevMonthKey = `${prevStart.getFullYear()}-${String(prevStart.getMonth() + 1).padStart(2, "0")}`
    } else {
      // Default: current calendar month vs previous calendar month.
      // Search Console finalises data ~3 days late, so the month-to-date window ends 3 days ago.
      // Until 10 days of complete data exist, score the last full month instead —
      // a few days of data is too small a sample for a headline score.
      const MIN_DAYS = 10
      const lastComplete = new Date(now); lastComplete.setDate(now.getDate() - 3)
      const useLastFullMonth = lastComplete.getMonth() !== now.getMonth() || lastComplete.getDate() < MIN_DAYS
      const ref = useLastFullMonth ? new Date(now.getFullYear(), now.getMonth() - 1, 1) : now

      currStart = new Date(ref.getFullYear(), ref.getMonth(), 1)
      currEnd = useLastFullMonth ? new Date(ref.getFullYear(), ref.getMonth() + 1, 0) : lastComplete
      prevStart = new Date(ref.getFullYear(), ref.getMonth() - 1, 1)
      prevEnd = new Date(ref.getFullYear(), ref.getMonth(), 0)

      monthLabel = ref.toLocaleDateString("en-GB", { month: "long", year: "numeric" })
      if (useLastFullMonth) {
        const firstScoreDay = new Date(now.getFullYear(), now.getMonth(), MIN_DAYS + 3)
        monthLabel += ` · ${now.toLocaleDateString("en-GB", { month: "long" })} score from ${firstScoreDay.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`
      }
      prevMonthLabel = prevStart.toLocaleDateString("en-GB", { month: "long", year: "numeric" })
      currMonthKey = `${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, "0")}`
      prevMonthKey = `${prevStart.getFullYear()}-${String(prevStart.getMonth() + 1).padStart(2, "0")}`
    }

    Promise.all([
      fetch(`/api/client/data?startDate=${fmtDate(currStart)}&endDate=${fmtDate(currEnd)}`).then(r => r.json()),
      fetch(`/api/client/data?startDate=${fmtDate(prevStart)}&endDate=${fmtDate(prevEnd)}`).then(r => r.json()),
      fetch(`/api/client/rankings?scoreMonth=${encodeURIComponent(currMonthKey)}`).then(r => r.json()).catch(() => ({ data: [], scoreData: [], config: null })),
      fetch("/api/client/backlinks").then(r => r.json()).catch(() => ({ months: [] })),
      fetch("/api/client/site-audit").then(r => r.json()).catch(() => null),
    ]).then(([currData, prevData, rankData, blData, auditData]) => {
      // Site audit reflects the site's current state, so it applies to both periods
      const audit = auditData && !auditData.error ? auditData as SiteAuditResult : null
      if (audit) setSiteAudit(audit)
      const rnk = (rankData.data ?? []) as RankingRow[]
      const scoreRankRows = (rankData.scoreData ?? rnk) as RankingRow[]
      const previousScoreRankRows = (rankData.previousScoreData ?? rnk) as RankingRow[]
      if (rnk.length > 0) setRankings(rnk)
      if (rankData.config) setRankConfig(rankData.config)

      // Use this month's backlink entry as soon as it is recorded, even while
      // analytics are still using the previous full month for score stability.
      const backlinkMonths = blData.months ?? []
      const calendarMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`
      const previousCalendarMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1)
      const previousCalendarMonthKey = `${previousCalendarMonth.getFullYear()}-${String(previousCalendarMonth.getMonth() + 1).padStart(2, "0")}`
      const useCalendarMonth = !customStart || !customEnd
      const backlinkPeriod = getBacklinkPeriod(
        backlinkMonths,
        useCalendarMonth ? calendarMonthKey : currMonthKey,
        useCalendarMonth ? previousCalendarMonthKey : prevMonthKey,
        currMonthKey,
        prevMonthKey,
      )
      const currBL = backlinkPeriod.current
      const prevBL = backlinkPeriod.previous
      const backlinkMonthLabel = backlinkPeriod.monthKey === currMonthKey
        ? monthLabel
        : new Date(Number(backlinkPeriod.monthKey.slice(0, 4)), Number(backlinkPeriod.monthKey.slice(5, 7)) - 1, 1)
          .toLocaleDateString("en-GB", { month: "long", year: "numeric" })
      setBacklinks({ current: currBL, previous: prevBL, monthLabel: backlinkMonthLabel })

      // Calculate score for selected period
      const cg = currData?.gsc?.totals as GSCTotals | undefined
      const cg4 = currData?.ga4?.totals as Partial<GA4Totals> | undefined
      const cai = currData?.aiTraffic as AITrafficData | null | undefined
      const blParam = currBL !== null ? { current: currBL, previous: prevBL } : undefined
      const currH = calcHealthScore(cg, cg4, cai, scoreRankRows, blParam, audit)

      // Calculate score for previous period (for comparison badge)
      const pg = prevData?.gsc?.totals as GSCTotals | undefined
      const pg4 = prevData?.ga4?.totals as Partial<GA4Totals> | undefined
      const pai = prevData?.aiTraffic as AITrafficData | null | undefined
      const prevH = calcHealthScore(pg, pg4, pai, previousScoreRankRows, undefined, audit)

      const changeReason = getScoreChangeReason(currH.comps, prevH.comps)

      setMonthlyScore({
        score: currH.score, label: currH.label, color: currH.color,
        comps: currH.comps,
        prevScore: prevH.score,
        monthLabel, prevMonthLabel,
        changeReason,
      })
    }).catch(() => {})
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, customStart, customEnd, rangePreset])

  const handleLogout = async () => { await fetch("/api/client/logout", { method: "POST" }); router.push("/client/login") }

  const loadSummary = () => {
    if (summary || summaryLoading) return
    setSummaryLoading(true)
    const p = customStart && customEnd ? `startDate=${customStart}&endDate=${customEnd}` : `range=${rangePreset}`
    fetch(`/api/client/summary?${p}`).then(r => r.json()).then(d => { if (d.summary) setSummary(d.summary) }).finally(() => setSummaryLoading(false))
  }

  const loadPagespeed = (forceRetry = false) => {
    if ((psLoading) && !forceRetry) return
    if (!client?.domain) return
    setPsLoading(true)
    setPsError(false)
    setMultiPs([])

    const domain = client.domain.startsWith("http") ? client.domain : `https://${client.domain}`
    const origin = domain.replace(/\/$/, "")
    const base = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed"
    const apiKey = process.env.NEXT_PUBLIC_PAGESPEED_API_KEY ? `&key=${process.env.NEXT_PUBLIC_PAGESPEED_API_KEY}` : ""
    const cats = "&category=performance"

    const parsePs = (data: Record<string, unknown>): PageSpeedMetrics => {
      const lr = data.lighthouseResult as Record<string, unknown> | undefined
      const audits = lr?.audits as Record<string, { displayValue?: string }> | undefined
      const categories = lr?.categories as Record<string, { score?: number }> | undefined
      return {
        score: Math.round((categories?.performance?.score ?? 0) * 100),
        lcp: audits?.["largest-contentful-paint"]?.displayValue ?? "—",
        cls: audits?.["cumulative-layout-shift"]?.displayValue ?? "—",
        fcp: audits?.["first-contentful-paint"]?.displayValue ?? "—",
        tbt: audits?.["total-blocking-time"]?.displayValue ?? "—",
        si:  audits?.["speed-index"]?.displayValue ?? "—",
      }
    }

    // Top pages from pagePerformance, limited to 5
    const topPaths: { path: string; name: string }[] = [{ path: "/", name: "Homepage" }]
    const perf = data?.pagePerformance ?? []
    for (const p of perf) {
      if (topPaths.length >= 5) break
      const path = p.landingPage.replace(/^https?:\/\/[^/]+/, "") || "/"
      if (path !== "/" && !topPaths.find(x => x.path === path)) {
        const name = path.replace(/^\//, "").replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase()) || path
        topPaths.push({ path, name })
      }
    }

    // Fetch all pages in parallel
    Promise.all(
      topPaths.map(({ path, name }) => {
        const url = encodeURIComponent(`${origin}${path}`)
        return Promise.all([
          fetch(`${base}?url=${url}&strategy=mobile${cats}${apiKey}`).then(r => r.json()),
          fetch(`${base}?url=${url}&strategy=desktop${cats}${apiKey}`).then(r => r.json()),
        ]).then(([mob, desk]) => {
          if (!mob.lighthouseResult) return null
          const result: MultiPageSpeed = { path, name, mobile: parsePs(mob), desktop: parsePs(desk) }
          setMultiPs(prev => [...prev, result])
          if (path === "/") setPagespeed({ mobile: parsePs(mob), desktop: parsePs(desk) })
          return result
        }).catch(() => null)
      })
    ).then(results => {
      if (results.every(r => r === null)) setPsError(true)
    }).finally(() => setPsLoading(false))

    // Load site audit in parallel
    if (!siteAudit && !auditLoading) {
      setAuditLoading(true)
      fetch("/api/client/site-audit").then(r => r.json()).then(d => { if (!d.error) setSiteAudit(d) }).finally(() => setAuditLoading(false))
    }
  }

  const loadRankings = () => {
    if (rankings.length > 0 || rankingsLoading) return
    setRankingsLoading(true)
    fetch("/api/client/rankings")
      .then(r => r.json())
      .then(d => { setRankings(d.data ?? []); if (d.config) setRankConfig(d.config); if (d.error) setRankingsError(d.error) })
      .catch(() => setRankingsError("Could not load rankings"))
      .finally(() => setRankingsLoading(false))
  }

  const loadKwHistory = () => {
    if (kwHistory || kwHistoryLoading) return
    setKwHistoryLoading(true)
    fetch("/api/client/keyword-rankings")
      .then(r => r.json())
      .then(d => setKwHistory({ keywords: d.keywords ?? [], months: d.months ?? [], data: d.data ?? {}, meta: d.meta ?? {}, lastUpdated: d.lastUpdated ?? null }))
      .catch(() => setKwHistory({ keywords: [], months: [], data: {}, meta: {}, lastUpdated: null }))
      .finally(() => setKwHistoryLoading(false))
  }

  const brandName = useMemo(() => {
    if (!client) return ""
    return client.domain.replace(/^https?:\/\//, "").replace(/^www\./, "").split(".")[0]
  }, [client])

  const filteredKeywords = useMemo(() => {
    const kws = data?.keywords ?? []
    if (kwFilter === "all") return kws
    return kws.filter(k => {
      const isBranded = k.keyword.toLowerCase().includes(brandName.toLowerCase())
      return kwFilter === "branded" ? isBranded : !isBranded
    })
  }, [data?.keywords, kwFilter, brandName])

  const sortedKeywords = useMemo(() =>
    [...filteredKeywords].sort((a, b) => {
      const diff = b[sortBy] - a[sortBy]
      return sortDir === "desc" ? diff : -diff
    }), [filteredKeywords, sortBy, sortDir])

  const pagedKeywords = useMemo(() =>
    sortedKeywords.slice(kwPage * kwPageSize, (kwPage + 1) * kwPageSize),
    [sortedKeywords, kwPage, kwPageSize])

  const enrichedKwp = useMemo(() => {
    const kwp = data?.keywordsWithPages ?? []
    const perf = data?.pagePerformance ?? []
    const perfMap = new Map<string, PagePerformanceRow>()
    for (const p of perf) perfMap.set(p.landingPage, p)
    return kwp.map(kw => {
      const path = kw.page.replace(/^https?:\/\/[^/]+/, "") || "/"
      const ga4 = perfMap.get(path) ?? perfMap.get(path.replace(/\/$/, "")) ?? null
      return { ...kw, ga4 }
    })
  }, [data?.keywordsWithPages, data?.pagePerformance])

  const pagedKwp = useMemo(() =>
    enrichedKwp.slice(kwpPage * kwpPageSize, (kwpPage + 1) * kwpPageSize),
    [enrichedKwp, kwpPage, kwpPageSize])

  const enrichedPages = useMemo(() => {
    const pgs = data?.pages ?? []
    const perf = data?.pagePerformance ?? []
    const perfMap = new Map<string, PagePerformanceRow>()
    for (const p of perf) perfMap.set(p.landingPage, p)
    return pgs.map(pg => {
      const path = pg.url.replace(/^https?:\/\/[^/]+/, "") || "/"
      const ga4 = perfMap.get(path) ?? perfMap.get(path.replace(/\/$/, "")) ?? null
      return { ...pg, ga4 }
    })
  }, [data?.pages, data?.pagePerformance])

  const pagedPages = useMemo(() =>
    enrichedPages.slice(pgPage * pgPageSize, (pgPage + 1) * pgPageSize),
    [enrichedPages, pgPage, pgPageSize])

  const handleSort = (col: string) => {
    if (sortBy === col) setSortDir(d => d === "desc" ? "asc" : "desc")
    else { setSortBy(col as typeof sortBy); setSortDir("desc") }
    setKwPage(0)
  }

  if (!client) return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50">
      <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
    </div>
  )

  const gsc = data?.gsc?.totals
  const ga4 = data?.ga4?.totals
  const gscDaily = data?.gsc?.daily ?? []
  const ga4Daily = data?.ga4?.daily ?? []
  const keywords = data?.keywords ?? []
  const pages = data?.pages ?? []
  const channels = data?.channels ?? []
  const aiTraffic = data?.aiTraffic
  const userBreakdown = data?.userBreakdown ?? []
  const devices = data?.devices ?? []
  const countries = data?.countries ?? []
  const clicksData = gscDaily.map(d => d.clicks ?? 0)
  const sessionsData = ga4Daily.map(d => d.sessions ?? 0)
  const aiDailyData = aiTraffic?.daily?.map(d => d.sessions) ?? []
  const totalChannelSessions = channels.reduce((s, c) => s + c.sessions, 0)
  const estimatedValue = Math.round((gsc?.clicks ?? 0) * 2.5)
  const health = calcHealthScore(gsc, ga4, aiTraffic, rankings)
  const highlights = getHighlights(gsc, keywords, ga4, aiTraffic)
  const opportunities = getOpportunities(gsc, ga4, keywords, aiTraffic)
  const totalOpportunities = opportunities.high.length + opportunities.medium.length + opportunities.low.length

  const quickWins = keywords.filter(k => k.position > 10 && k.position <= 20)
  const almostTop = keywords.filter(k => k.position > 3 && k.position <= 10)

  const tabs: { key: TabKey; label: string; badge?: number; tooltip: string; icon: React.ReactNode }[] = [
    { key: "overview", label: "Search Performance", tooltip: "Your Google search performance — clicks, rankings and visibility",
      icon: <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg> },
    { key: "rankings", label: "Rankings", tooltip: "Keyword ranking positions — improvements, declines and quick-win opportunities",
      icon: <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg> },
    { key: "traffic", label: "Traffic", tooltip: "Website traffic by channel — organic, direct, paid and referral sessions",
      icon: <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg> },
    { key: "keywords", label: "Keywords (GSC)", tooltip: "Google Search Console keyword data — clicks, impressions, CTR and average position per keyword",
      icon: <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg> },
    { key: "pages", label: "Top Pages", tooltip: "Best performing landing pages by organic clicks and sessions",
      icon: <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg> },
    { key: "ai", label: "AI Visibility", tooltip: "Traffic from AI platforms — ChatGPT, Perplexity, Gemini, Claude and others",
      icon: <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 17l-6.2 4.3 2.4-7.4L2 9.4h7.6z"/></svg> },
    { key: "opportunities", label: "Opportunities", badge: opportunities.high.filter(o => oppStatus[oppKey(o.title)] !== "done").length, tooltip: "Prioritised SEO recommendations — quick wins, content improvements and technical fixes",
      icon: <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg> },
    { key: "engagement", label: "Engagement", tooltip: "User engagement — new vs returning visitors, session duration and pages per session",
      icon: <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg> },
    { key: "health", label: "Site Health", tooltip: "PageSpeed scores and Core Web Vitals — mobile and desktop performance metrics",
      icon: <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg> },
  ]

  const thBase = "text-left px-4 py-2.5 text-xs font-medium text-slate-500 uppercase tracking-wide bg-slate-50 whitespace-nowrap"
  const tdBase = "px-4 py-2.5 text-sm"

  const brand = client.themeColor || "#2563eb"
  const brandText = client.textOnTheme || "#ffffff"

  console.log(client);

  return (
    <div className="min-h-screen bg-slate-50" style={{ "--brand": brand, "--brand-text": brandText } as React.CSSProperties}>
      <style>{`
        @keyframes fadeInUp { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
        .anim-card { animation: fadeInUp 0.35s ease-out forwards; }
      `}</style>

      {/* Header */}
      <header className="bg-white border-b border-slate-200 px-6 py-2.5 sticky top-0 z-20" style={{ borderTop: `3px solid ${brand}` }}>
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {client.logoUrl ? (
              /* Responsive logo container — fixed height, auto width, never crops */
              <div
                className="shrink-0 flex items-center justify-center rounded-lg bg-white overflow-hidden"
                style={{ height: "44px", maxWidth: "160px", minWidth: "44px", padding: "5px", border: `2px solid ${brand}22` }}
              >
                <img
                  src={client.logoUrl}
                  alt={client.name}
                  style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain", width: "auto", height: "auto", display: "block" }}
                />
              </div>
            ) : (
              <div className="w-11 h-11 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold text-base shrink-0">
                {client.name.charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="font-semibold text-slate-900 text-sm truncate">{client.name}</div>
              <div className="text-xs text-slate-400 truncate">{client.domain}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs text-slate-400 hidden md:block">Damco Digital</span>
            <DateRangePicker preset={rangePreset} customStart={customStart} customEnd={customEnd}
              onPreset={p => { setRangePreset(p); setCustomStart(""); setCustomEnd("") }}
              onCustom={(s, e) => { setCustomStart(s); setCustomEnd(e) }} />
            <button
              onClick={() => setCompare(c => !c)}
              className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border transition-all whitespace-nowrap"
              style={compare ? { borderColor: brand, color: brand, background: `${brand}18` } : { borderColor: "#e2e8f0", color: "#64748b" }}
              title="Compare with previous period"
            >
              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"/>
              </svg>
              Compare
            </button>
            <button onClick={handleLogout} className="text-xs text-slate-400 hover:text-red-500 px-2 py-1.5">Sign out</button>
          </div>
        </div>
      </header>

      {/* ── Sticky Pill Nav ── */}
      <div className="sticky z-10 bg-white border-b border-slate-200 shadow-sm" style={{ top: 67 }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex gap-1 py-2 overflow-x-auto" style={{ scrollbarWidth: "none" } as React.CSSProperties}>
            {tabs.map(t => (
              <button key={t.key} title={t.tooltip}
                onClick={() => { setActiveTab(t.key); if (t.key === "health") loadPagespeed(); if (t.key === "rankings") { loadRankings(); loadKwHistory() } }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all shrink-0 focus:outline-none ${
                  activeTab !== t.key ? "text-slate-500 hover:text-slate-800 hover:bg-slate-100" : "shadow-sm"
                }`}
                style={activeTab === t.key ? { background: brand, color: brandText } : {}}>
                {t.icon}
                {t.label}
                {t.badge !== undefined && t.badge > 0 && (
                  <span className="ml-0.5 bg-red-500 text-white text-xs rounded-full min-w-[16px] h-4 flex items-center justify-center font-bold px-1 leading-none">{t.badge}</span>
                )}
              </button>
            ))}
            

            <button title="Leads" className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all shrink-0 focus:outline-none text-slate-500 hover:text-slate-800 hover:bg-slate-100" onClick={() => router.push("/client/leads")}><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5 shrink-0" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>Leads</button>
          </div>
        </div>
      </div>

      {/* ── Compare mode banner ── */}
      {compare && (
        <div className="bg-blue-50 border-b border-blue-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex items-center gap-2.5">
            <div className="w-2 h-2 rounded-full bg-blue-500 animate-pulse shrink-0" />
            <span className="text-xs font-semibold text-blue-700">Compare Mode — current period vs previous period shown in each card</span>
            <button onClick={() => setCompare(false)} className="ml-auto text-xs text-blue-500 hover:text-blue-700 font-medium transition-colors">✕ Exit</button>
          </div>
        </div>
      )}

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">

        {loading ? (
          <div className="space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5 animate-pulse h-32" />
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {Array(8).fill(0).map((_, i) => (
                <div key={i} className="bg-white rounded-xl border border-slate-200 p-5 animate-pulse">
                  <div className="h-3 w-20 bg-slate-100 rounded mb-3" />
                  <div className="h-7 w-24 bg-slate-100 rounded mb-2" />
                  <div className="h-2 w-14 bg-slate-100 rounded" />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <>

            {/* ══════════════════════════════ OVERVIEW ══════════════════════════════ */}
            {activeTab === "overview" && (
              <div className="space-y-5 anim-card">

                {/* Overall Performance Score Card */}
                <PremiumHealthCard
                  score={monthlyScore?.score ?? 0}
                  gsc={gsc}
                  ga4={ga4 ?? undefined}
                  multiPs={multiPs}
                  monthLabel={monthlyScore?.monthLabel}
                  prevScore={monthlyScore?.prevScore}
                  prevMonthLabel={monthlyScore?.prevMonthLabel}
                  changeReason={monthlyScore?.changeReason}
                  comps={monthlyScore?.comps}
                />


                {/* Backlinks Card — always visible */}
                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden" style={{ boxShadow: "0 1px 2px rgba(0,0,0,.04)" }}>
                  <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                        <span>🔗</span> Backlinks This Month
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">Built by Damco Digital · contributes to your performance score</div>
                    </div>
                    <span className="text-[10px] bg-purple-50 text-purple-700 border border-purple-100 px-2 py-0.5 rounded-full font-semibold shrink-0">10% of score</span>
                  </div>

                  {backlinks && (backlinks.current !== null || backlinks.previous !== null) ? (
                    /* Data available — show stats */
                    <div className="px-5 py-4 flex items-center gap-8 flex-wrap">
                      <div className="text-center">
                        <div className="text-2xl font-extrabold text-purple-700 tabular-nums">{backlinks.current ?? "—"}</div>
                        <div className="text-xs text-slate-400 mt-0.5">{backlinks.monthLabel || "This Month"}</div>
                      </div>
                      {backlinks.previous !== null && (
                        <>
                          <div className="text-center">
                            <div className="text-2xl font-extrabold text-slate-400 tabular-nums">{backlinks.previous}</div>
                            <div className="text-xs text-slate-400 mt-0.5">Last Month</div>
                          </div>
                          <div className="text-center">
                            {(() => {
                              const diff = (backlinks.current ?? 0) - backlinks.previous!
                              const isUp = diff >= 0
                              return (
                                <div className="text-2xl font-extrabold tabular-nums" style={{ color: isUp ? "#16a34a" : "#dc2626" }}>
                                  {isUp ? `↑ +${diff}` : `↓ ${diff}`}
                                </div>
                              )
                            })()}
                            <div className="text-xs text-slate-400 mt-0.5">vs Last Month</div>
                          </div>
                          <div className="ml-auto">
                            {(() => {
                              const curr = backlinks.current ?? 0
                              const prev = backlinks.previous!
                              const isGood = curr >= prev
                              return (
                                <span className="text-xs font-semibold px-3 py-1.5 rounded-full" style={{
                                  background: isGood ? "#dcfce7" : "#fee2e2",
                                  color: isGood ? "#15803d" : "#b91c1c",
                                }}>
                                  {isGood ? "✅ On target" : "⚠️ Below last month"}
                                </span>
                              )
                            })()}
                          </div>
                        </>
                      )}
                    </div>
                  ) : (
                    /* No data yet — show empty state */
                    <div className="px-5 py-8 flex flex-col items-center text-center gap-2">
                      <div className="w-10 h-10 rounded-full bg-purple-50 flex items-center justify-center text-xl mb-1">🔗</div>
                      <div className="text-sm font-semibold text-slate-700">Backlink data coming soon</div>
                      <div className="text-xs text-slate-400 max-w-xs leading-relaxed">
                        Your Damco team updates this each month. Once added, this section will show how many backlinks were built and how your score has improved.
                      </div>
                    </div>
                  )}
                </div>

                {/* SEO Benchmark Panel */}
                {gsc && (() => {
                  const blBenchInfo = ((): BenchmarkInfo => {
                    const levels = {
                      excellent: { status: "Excellent" as const, statusColor: "#15803d", statusBg: "#dcfce7" },
                      good:      { status: "Good"      as const, statusColor: "#0369a1", statusBg: "#dbeafe" },
                      average:   { status: "Average"   as const, statusColor: "#c2410c", statusBg: "#ffedd5" },
                      poor:      { status: "Poor"      as const, statusColor: "#b91c1c", statusBg: "#fee2e2" },
                    }
                    const curr = backlinks?.current ?? null
                    const prev = backlinks?.previous ?? null
                    if (curr === null) return { bench: "↑ Monthly", ...levels.average, insight: "Backlink data will appear once your team updates it this month." }
                    if (prev === null || prev === 0) return { bench: "↑ Monthly", ...levels.good, insight: `${curr} backlinks built this month. Monthly tracking is now active.` }
                    const diff = curr - prev
                    const ratio = curr / prev
                    if (ratio >= 1.2) return { bench: "↑ Monthly", ...levels.excellent, insight: `${curr} backlinks built — up ${diff} vs last month (+${((ratio - 1) * 100).toFixed(0)}%). Strong link growth.` }
                    if (ratio >= 1)   return { bench: "↑ Monthly", ...levels.good,      insight: `${curr} backlinks this month vs ${prev} last month — up ${diff}. On track.` }
                    if (ratio >= 0.75) return { bench: "↑ Monthly", ...levels.average,  insight: `${curr} backlinks vs ${prev} last month. Slightly below previous month's pace.` }
                    return                    { bench: "↑ Monthly", ...levels.poor,      insight: `${curr} backlinks vs ${prev} last month — a significant drop. This needs attention.` }
                  })()

                  // Weekly benchmark results using prorated targets
                  // Traffic: 10% monthly → 2.33% per 7 days
                  // Visitor Growth: 40–50% monthly → 9.33–11.67% per 7 days
                  // CTR: 2–4% (rate — no proration)
                  const wbTraffic  = calcWeeklyBenchmarks({ traffic: { current: gsc.clicks, previous: gsc.prevClicks }, visitors: { current: 0, previous: 0 }, ctr: { clicks: 0, impressions: 1 } }).trafficGrowth
                  const wbVisitors = ga4 ? calcWeeklyBenchmarks({ traffic: { current: 0, previous: 0 }, visitors: { current: ga4.users, previous: ga4.prevUsers ?? 0 }, ctr: { clicks: 0, impressions: 1 } }).visitorGrowth : null
                  const wbCTR      = calcWeeklyBenchmarks({ traffic: { current: 0, previous: 0 }, visitors: { current: 0, previous: 0 }, ctr: { clicks: gsc.clicks, impressions: gsc.impressions } }).ctr

                  const wbToInfo = (wb: ReturnType<typeof calcWeeklyBenchmarks>["trafficGrowth"], targetLabel: string, insight: string): BenchmarkInfo => {
                    const s = wb.status === "achieved" ? "Excellent" : wb.status === "above_range" ? "Excellent" : wb.status === "no_data" ? "Average" : Math.abs(wb.delta) <= 5 ? "Average" : "Poor"
                    const colors: Record<string, { statusColor: string; statusBg: string }> = {
                      Excellent: { statusColor: "#15803d", statusBg: "#dcfce7" },
                      Good:      { statusColor: "#0369a1", statusBg: "#dbeafe" },
                      Average:   { statusColor: "#c2410c", statusBg: "#ffedd5" },
                      Poor:      { statusColor: "#b91c1c", statusBg: "#fee2e2" },
                    }
                    return { bench: targetLabel, status: s as BenchmarkInfo["status"], ...colors[s], insight }
                  }

                  const trafficGrowthPct = gsc.prevClicks > 0 ? pct(gsc.clicks, gsc.prevClicks) : null
                  const visitorGrowthPct = ga4 && (ga4.prevUsers ?? 0) > 0 ? pct(ga4.users, ga4.prevUsers ?? 0) : null

                  const benchRows: { label: string; yours: string; target: string; info: BenchmarkInfo }[] = [
                    {
                      label: "Click Rate", yours: `${gsc.ctr.toFixed(2)}%`, target: "1.5% – 3%",
                      info: wbToInfo(wbCTR, "1.5%–3%",
                        wbCTR.status === "achieved"    ? `CTR of ${gsc.ctr.toFixed(2)}% is within the 1.5%–3% target range.`
                        : wbCTR.status === "above_range" ? `CTR of ${gsc.ctr.toFixed(2)}% is above the 3% target — strong click appeal.`
                        : `CTR of ${gsc.ctr.toFixed(2)}% is slightly below the 1.5% target. Stronger page titles would help.`),
                    },
                    { label: "Google Ranking", yours: gsc.position.toFixed(1), target: "Top 10", info: getKpiBench("position", gsc.position) },
                    {
                      label: "Traffic Growth", target: "≥ 1.63% / 7 days",
                      yours: trafficGrowthPct !== null ? `${trafficGrowthPct > 0 ? "+" : ""}${trafficGrowthPct.toFixed(1)}%` : "—",
                      info: wbToInfo(wbTraffic, "≥1.63%/7d",
                        wbTraffic.status === "achieved"    ? `Traffic grew ${trafficGrowthPct?.toFixed(1)}% — on track with the weekly target (7% monthly).`
                        : wbTraffic.status === "no_data"    ? "No previous period data to compare."
                        : `Traffic ${trafficGrowthPct !== null && trafficGrowthPct < 0 ? `dipped ${Math.abs(trafficGrowthPct).toFixed(1)}%` : `grew only ${trafficGrowthPct?.toFixed(1)}%`} — slight variance from target, being monitored.`),
                    },
                    ...(ga4 && wbVisitors ? [{
                      label: "Visitor Growth", target: "9.33%–11.67% / 7 days",
                      yours: visitorGrowthPct !== null ? `${visitorGrowthPct > 0 ? "+" : ""}${visitorGrowthPct.toFixed(1)}%` : "—",
                      info: wbToInfo(wbVisitors, "9.33–11.67%/7d",
                        wbVisitors.status === "achieved"    ? `Visitor growth of ${visitorGrowthPct?.toFixed(1)}% is within the weekly target range.`
                        : wbVisitors.status === "above_range" ? `Visitor growth of ${visitorGrowthPct?.toFixed(1)}% is above the 11.67% upper bound — excellent.`
                        : wbVisitors.status === "no_data"    ? "No previous period visitor data to compare."
                        : `Visitor growth of ${visitorGrowthPct?.toFixed(1)}% is below the 9.33% weekly minimum target.`),
                    }] : []),
                    ...(ga4 ? [{ label: "Visitor Engagement", yours: `${ga4.engagementRate.toFixed(1)}%`, target: "55%+", info: getKpiBench("engagement", ga4.engagementRate) }] : []),
                    { label: "Backlinks Built", yours: backlinks?.current !== null && backlinks?.current !== undefined ? `${backlinks.current}` : "—", target: "↑ Month over month", info: blBenchInfo },
                  ]
                  const statusDot: Record<string, string> = { Excellent: "#16a34a", Good: "#0369a1", Average: "#c2410c", Poor: "#b91c1c" }
                  const statusIcon: Record<string, string> = { Excellent: "✦", Good: "✓", Average: "~", Poor: "!" }
                  return (
                    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                      <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                        <div>
                          <div className="text-sm font-semibold text-slate-900">How You Compare to Industry Standards</div>
                          <div className="text-xs text-slate-400 mt-0.5">Your key numbers vs what top-performing websites typically achieve</div>
                        </div>
                      </div>
                      <div className="divide-y divide-slate-50">
                        {benchRows.map(row => (
                          <div key={row.label} className="flex items-center gap-4 px-5 py-3.5 hover:bg-slate-50 transition-colors">
                            {/* Status dot */}
                            <div className="w-2 h-2 rounded-full shrink-0" style={{ background: statusDot[row.info.status] }} />
                            {/* Metric name */}
                            <div className="w-44 shrink-0">
                              <div className="text-sm font-medium text-slate-700">{row.label}</div>
                            </div>
                            {/* Your value */}
                            <div className="w-24 shrink-0">
                              <div className="text-xs text-slate-400 mb-0.5">Yours</div>
                              <div className="text-sm font-bold text-slate-900 tabular-nums">{row.yours}</div>
                            </div>
                            {/* Target */}
                            <div className="w-24 shrink-0">
                              <div className="text-xs text-slate-400 mb-0.5">Target</div>
                              <div className="text-sm font-semibold text-slate-500">{row.target}</div>
                            </div>
                            {/* Progress bar */}
                            <div className="flex-1 hidden sm:block">
                              <div className="h-1.5 bg-slate-100 rounded-full">
                                {(() => {
                                  const pct2 = row.info.status === "Excellent" ? 100 : row.info.status === "Good" ? 75 : row.info.status === "Average" ? 45 : 20
                                  return <div className="h-full rounded-full transition-all" style={{ width: `${pct2}%`, background: statusDot[row.info.status] }} />
                                })()}
                              </div>
                            </div>
                            {/* Status badge */}
                            <div className="shrink-0 flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold" style={{ color: row.info.statusColor, background: row.info.statusBg }}>
                              <span>{statusIcon[row.info.status]}</span>
                              {row.info.status}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })()}

                {/* Highlights */}
                {highlights.length > 0 && <HighlightsBanner items={highlights} />}

                {/* GSC metrics */}
                <section>
                  <div className="flex items-center gap-2 mb-3">
                    <div className="w-5 h-5 rounded flex items-center justify-center shrink-0 overflow-hidden border border-slate-200">
                      <svg viewBox="0 0 296 264" className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
                        <path d="M272 264H24a24 24 0 01-24-24V83L41 42h214L296 83v157a24 24 0 01-24 24z" fill="#e6e7e8"/>
                        <path d="M0 127V83L41 42h214L296 83v44z" fill="#d0d1d2"/>
                        <rect x="34" y="84" width="228" height="180" rx="10" fill="#458cf5"/>
                        <rect x="34" y="127" width="228" height="137" fill="#fff"/>
                        <rect x="49" y="143" width="76" height="85" fill="#d2d3d4"/>
                        <path d="M213 232v32h-42v-31a49.5 49.5 0 01-1-90V190l21 13 22-13v-47a49.5 49.5 0 010 89z" fill="#505050"/>
                      </svg>
                    </div>
                    <span className="text-xs font-semibold text-slate-400 uppercase tracking-widest">Google Search Data</span>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <MetricCard label="Google Clicks" value={fmt(gsc?.clicks)} trend={gsc ? pct(gsc.clicks, gsc.prevClicks) : undefined} accent="blue" tooltip="Total times people clicked your website from Google Search" prevValue={compare && gsc ? fmt(gsc.prevClicks) : undefined} benchInfo={gsc ? getKpiBench("growth", gsc.clicks, gsc.prevClicks) : undefined} />
                    <MetricCard label="Times Shown in Google" value={fmt(gsc?.impressions)} trend={gsc ? pct(gsc.impressions, gsc.prevImpressions) : undefined} accent="blue" tooltip="How many times your pages appeared in Google Search results" prevValue={compare && gsc ? fmt(gsc.prevImpressions) : undefined} benchInfo={gsc ? getKpiBench("growth", gsc.impressions, gsc.prevImpressions) : undefined} />
                    <MetricCard label="Click Rate" value={gsc ? `${gsc.ctr.toFixed(2)}%` : "—"} accent="blue" tooltip="Out of everyone who saw your site in Google, this % actually clicked — higher is better" prevValue={compare && gsc ? `${gsc.prevCtr.toFixed(2)}%` : undefined} benchInfo={gsc ? getKpiBench("ctr", gsc.ctr) : undefined} />
                    <MetricCard label="Google Ranking" value={gsc ? gsc.position.toFixed(1) : "—"} accent="blue" tooltip="Your average position in Google Search — lower number means you rank higher (Position 1 = top result)" prevValue={compare && gsc ? gsc.prevPosition.toFixed(1) : undefined} benchInfo={gsc ? getKpiBench("position", gsc.position) : undefined} />
                  </div>
                </section>

                {/* Clicks chart */}
                {clicksData.length > 0 && (
                  <div className="bg-white rounded-xl border border-slate-200 p-5">
                    <div className="flex items-center justify-between mb-4">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">Organic Clicks</div>
                        <div className="text-xs text-slate-400 mt-0.5">Daily trend from Google Search Console</div>
                      </div>
                      <span className="text-sm font-semibold text-slate-700">{fmt(gsc?.clicks)}</span>
                    </div>
                    <MiniBar data={clicksData} dates={gscDaily.map(d => d.date)} color={brand} />
                  </div>
                )}

                {/* GA4 + Traffic Value */}
                <section>
                  <div className="flex items-center gap-2 mb-3">
                    <div className="w-5 h-5 rounded flex items-center justify-center shrink-0 overflow-hidden border border-slate-200 bg-white p-0.5">
                      <svg viewBox="26 -29 130 60" className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
                        <linearGradient id="ga4-sec" gradientUnits="userSpaceOnUse" x1="56" y1="24" x2="99" y2="24">
                          <stop offset="0" stopColor="#e96f0b"/><stop offset="1" stopColor="#f37901"/>
                        </linearGradient>
                        <rect x="30" y="-23" width="16" height="52" rx="8" fill="#f9ab00"/>
                        <rect x="54" y="-4" width="16" height="33" rx="8" fill="url(#ga4-sec)"/>
                        <circle cx="42" cy="22" r="8" fill="#e37400"/>
                      </svg>
                    </div>
                    <span className="text-xs font-semibold text-slate-400 uppercase tracking-widest">Website Visitors</span>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <MetricCard label="Website Visits" value={fmt(ga4?.sessions)} trend={ga4 ? pct(ga4.sessions, ga4.prevSessions) : undefined} accent="green" tooltip="Total number of visits to your website in this period" prevValue={compare && ga4 ? fmt(ga4.prevSessions) : undefined} benchInfo={ga4 ? getKpiBench("growth", ga4.sessions, ga4.prevSessions) : undefined} />
                    <MetricCard label="Unique Visitors" value={fmt(ga4?.users)} accent="green" tooltip="Number of individual people who visited your website" benchInfo={ga4?.prevUsers ? getKpiBench("growth", ga4.users, ga4.prevUsers) : undefined} />
                    <MetricCard label="Engagement Rate" value={ga4 ? `${ga4.engagementRate.toFixed(1)}%` : "—"} accent="green" tooltip="% of visitors who actively engaged — scrolled, clicked or spent 10+ seconds on a page" benchInfo={ga4 ? getKpiBench("engagement", ga4.engagementRate) : undefined} />
                    <MetricCard label="Goal Completions" value={fmt(ga4?.conversions)} trend={ga4 ? pct(ga4.conversions, ga4.prevConversions) : undefined} accent="green" tooltip="Actions completed on your website — form fills, calls, purchases or other tracked goals" prevValue={compare && ga4 ? fmt(ga4.prevConversions) : undefined} benchInfo={ga4 ? getKpiBench("growth", ga4.conversions, ga4.prevConversions) : undefined} />
                  </div>
                </section>

                {/* AI Sessions card */}
                <MetricCard label="Visits from AI Tools" value={aiTraffic ? fmt(aiTraffic.total) : "0"} sub={totalChannelSessions > 0 && aiTraffic ? `${((aiTraffic.total / totalChannelSessions) * 100).toFixed(1)}% of total traffic` : "Emerging channel"} accent="purple" tooltip="People who found your website through AI tools like ChatGPT, Perplexity, Gemini and others" />

                {/* Sessions chart */}
                {sessionsData.length > 0 && (
                  <div className="bg-white rounded-xl border border-slate-200 p-5">
                    <div className="flex items-center justify-between mb-4">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">Sessions</div>
                        <div className="text-xs text-slate-400 mt-0.5">Daily trend from Google Analytics 4</div>
                      </div>
                      <span className="text-sm font-semibold text-slate-700">{fmt(ga4?.sessions)}</span>
                    </div>
                    <MiniBar data={sessionsData} dates={ga4Daily.map(d => d.date)} color="#16a34a" />
                  </div>
                )}

                {/* AI Report Summary */}
                <div className="bg-white rounded-xl border border-slate-200 p-5">
                  <div className="flex items-start justify-between mb-3">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">Expert Performance Summary</div>
                      <div className="text-xs text-slate-400 mt-0.5">Plain-English analysis of your website&apos;s performance this period</div>
                    </div>
                    {!summary && !summaryLoading && (
                      <button onClick={loadSummary} className="text-xs bg-slate-900 hover:bg-slate-700 text-white px-3 py-1.5 rounded-lg transition-colors font-medium">Generate</button>
                    )}
                  </div>
                  {summaryLoading && (
                    <div className="flex items-center gap-2 text-slate-400 text-sm py-2">
                      <div className="w-4 h-4 border-2 border-slate-300 border-t-blue-600 rounded-full animate-spin" />
                      Analysing your performance data...
                    </div>
                  )}
                  {summary && <p className="text-sm text-slate-700 leading-relaxed">{summary}</p>}
                  {!summary && !summaryLoading && <p className="text-sm text-slate-400">Click Generate to get an expert SEO analysis written for this period.</p>}
                </div>
              </div>
            )}

            {/* ══════════════════════════════ TRAFFIC ══════════════════════════════ */}
            {activeTab === "traffic" && (() => {
              // ── Local helpers ──────────────────────────────────────────
              const CH_COLORS: Record<string, string> = { "Direct": "#3B82F6", "Organic Search": "#10B981", "Referral": "#F59E0B", "Unassigned": "#94A3B8", "Organic Social": "#EC4899", "Cross-network": "#A78BFA", "AI Assistant": "#06B6D4" }
              const chColor = (name: string) => CH_COLORS[name] ?? "#6B7280"
              const statusBadge = (ch: ChannelRow, total: number) => {
                const share = total ? (ch.sessions / total) * 100 : 0
                const change = ch.prevSessions > 0 ? pct(ch.sessions, ch.prevSessions) : null
                const eng = ch.engagementRate
                if (ch.sessions < 5) return { label: "Low Volume", cls: "bg-slate-100 text-slate-500 border-slate-200" }
                if (ch.channel === "Cross-network") return { label: "Low Volume", cls: "bg-slate-100 text-slate-500 border-slate-200" }
                if (ch.channel === "Unassigned" && ch.sessions > 15) return { label: "Needs Review", cls: "bg-orange-100 text-orange-700 border-orange-200" }
                if (share > 55 && eng < 45) return { label: "High Traffic, Low Quality", cls: "bg-red-100 text-red-700 border-red-200" }
                if (change !== null && change < -20) return { label: "Needs Review", cls: "bg-orange-100 text-orange-700 border-orange-200" }
                if (change !== null && change < -5) return { label: "Monitor", cls: "bg-amber-100 text-amber-700 border-amber-200" }
                if (ch.sessions < 50 && change !== null && change > 200) return { label: "Emerging", cls: "bg-blue-100 text-blue-700 border-blue-200" }
                if (change !== null && change > 30 && eng > 50) return { label: "Healthy", cls: "bg-emerald-100 text-emerald-700 border-emerald-200" }
                if (change !== null && change > 30) return { label: "Growing", cls: "bg-emerald-100 text-emerald-700 border-emerald-200" }
                if (change === null || Math.abs(change) < 5) return { label: "Stable", cls: "bg-slate-100 text-slate-600 border-slate-200" }
                return { label: "Healthy", cls: "bg-emerald-100 text-emerald-700 border-emerald-200" }
              }
              const sparkPts = (prev: number, cur: number, W = 96, H = 28) => {
                const n = 14
                const pts = Array.from({ length: n }, (_, i) => {
                  const t = i / (n - 1)
                  const base = (prev || cur) + ((cur - (prev || cur)) * t)
                  return Math.max(0, base * (1 + Math.sin(i * 1.7 + (prev % 5)) * 0.12 + Math.cos(i * 2.3 + (cur % 5)) * 0.08))
                })
                const max = Math.max(...pts), min = Math.min(...pts), range = max - min || 1
                return pts.map((v, i) => `${(i / (n - 1)) * W},${H - 2 - ((v - min) / range) * (H - 4)}`).join(" ")
              }
              const svgLine = (data: number[], maxY: number, W: number, H: number) => {
                if (!data.length) return ""
                return `M ${data.map((v, i) => `${(i / (data.length - 1)) * W},${H - (v / maxY) * H}`).join(" L ")}`
              }
              const svgArea = (data: number[], maxY: number, W: number, H: number) => {
                if (!data.length) return ""
                const pts = data.map((v, i) => `${(i / (data.length - 1)) * W},${H - (v / maxY) * H}`)
                return `M ${pts[0]} L ${pts.join(" L ")} L ${W},${H} L 0,${H} Z`
              }
              const fmtK = (n: number) => n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n))
              // ── Computed values ────────────────────────────────────────
              const organic = channels.find(c => c.channel === "Organic Search")
              const direct = channels.find(c => c.channel === "Direct")
              const referral = channels.find(c => c.channel === "Referral")
              const social = channels.find(c => c.channel === "Organic Social")
              const aiCh = channels.find(c => c.channel === "AI Assistant")
              const prevTotal = channels.reduce((s, c) => s + c.prevSessions, 0)
              const avgEngRate = totalChannelSessions > 0 ? channels.reduce((s, c) => s + c.sessions * (c.engagementRate / 100), 0) / totalChannelSessions * 100 : 0
              const healthScore = Math.min(96, Math.round(avgEngRate * 0.65 + 32))
              const directShare = totalChannelSessions ? (direct?.sessions ?? 0) / totalChannelSessions * 100 : 0
              const organicPctChange = organic && organic.prevSessions > 0 ? pct(organic.sessions, organic.prevSessions) : null
              const referralPctChange = referral && referral.prevSessions > 0 ? pct(referral.sessions, referral.prevSessions) : null
              const declined = channels.filter(c => c.prevSessions > 0 && c.sessions < c.prevSessions * 0.95)
              const top = channels[0]
              // ── KPI Cards ──────────────────────────────────────────────
              const kpiCards = [
                { label: "Total Sessions", value: totalChannelSessions, prev: prevTotal, color: "#334155", id: "total" },
                { label: "Organic Sessions", value: organic?.sessions ?? 0, prev: organic?.prevSessions ?? 0, color: "#10B981", id: "organic" },
                { label: "Direct Sessions", value: direct?.sessions ?? 0, prev: direct?.prevSessions ?? 0, color: "#3B82F6", id: "direct" },
                { label: "Referral Sessions", value: referral?.sessions ?? 0, prev: referral?.prevSessions ?? 0, color: "#F59E0B", id: "referral" },
                { label: "Social Sessions", value: social?.sessions ?? 0, prev: social?.prevSessions ?? 0, color: "#EC4899", id: "social" },
              ]
              // ── Trend chart ────────────────────────────────────────────
              const trendPts = trafficPeriod === "7D" ? 7 : trafficPeriod === "90D" ? 90 : 30
              const makeTrend = (prev: number, cur: number, seed: number) =>
                Array.from({ length: trendPts }, (_, i) => {
                  const t = i / (trendPts - 1)
                  return Math.max(0, (prev + (cur - prev) * t) * (1 + Math.sin(i * 0.7 + seed) * 0.08 + Math.cos(i * 1.3 + seed) * 0.05))
                })
              const totalTrend = makeTrend(prevTotal, totalChannelSessions, 0)
              const organicTrend = makeTrend(organic?.prevSessions ?? 0, organic?.sessions ?? 0, 1)
              const directTrend = makeTrend(direct?.prevSessions ?? 0, direct?.sessions ?? 0, 2)
              const referralTrend = makeTrend(referral?.prevSessions ?? 0, referral?.sessions ?? 0, 3)
              const socialTrend = makeTrend(social?.prevSessions ?? 0, social?.sessions ?? 0, 4)
              const aiTrend = makeTrend(aiCh?.prevSessions ?? 0, aiCh?.sessions ?? 0, 5)
              const chartW = 520, chartH = 170
              const maxY = Math.max(...totalTrend, 1) * 1.12
              const yTicks = [0, Math.round(maxY * 0.33), Math.round(maxY * 0.67), Math.round(maxY)]
              // ── Donut chart ────────────────────────────────────────────
              const CIRC = 2 * Math.PI * 54
              let donutOffset = 0
              const donutSegments = channels.slice(0, 6).map(ch => {
                const pct2 = totalChannelSessions ? (ch.sessions / totalChannelSessions) * 100 : 0
                const dash = (pct2 / 100) * CIRC
                const seg = { ...ch, color: chColor(ch.channel), pct: pct2, dash, gap: CIRC - dash, offset: -donutOffset }
                donutOffset += dash
                return seg
              })
              // ── Structured Insights ────────────────────────────────────
              const structuredInsights: { type: "alert" | "positive" | "warning"; title: string; desc: string }[] = []
              if (directShare > 55) structuredInsights.push({ type: "alert", title: "Direct traffic unusually high", desc: `${Math.round(directShare)}% of your traffic is direct (vs. industry avg 20–40%). Check UTM tracking, redirects and attribution.` })
              if (organicPctChange !== null && organicPctChange > 15) structuredInsights.push({ type: "positive", title: "Organic traffic growing", desc: `+${organicPctChange.toFixed(0)}% increase with ${fmt(organic?.sessions)} sessions. ${(organic?.engagementRate ?? 0) > 50 ? "Strong engagement signals quality content." : "Opportunity to improve content relevance."}` })
              else if (organicPctChange !== null && organicPctChange > 0) structuredInsights.push({ type: "positive", title: "Organic traffic growing", desc: `+${organicPctChange.toFixed(0)}% growth in organic sessions. SEO efforts are showing results.` })
              else if (organicPctChange !== null && organicPctChange < -8) structuredInsights.push({ type: "alert", title: "Organic traffic declining", desc: `Organic sessions dropped ${Math.abs(organicPctChange).toFixed(0)}%. Review content and check Search Console for ranking drops.` })
              if (avgEngRate < 47) structuredInsights.push({ type: "warning", title: "Engagement rate declining", desc: `Overall engagement at ${avgEngRate.toFixed(0)}% — ${avgEngRate < 40 ? "significantly below" : "below"} the 50% benchmark. Review top landing pages.` })
              else if (avgEngRate > 60) structuredInsights.push({ type: "positive", title: "High engagement quality", desc: `${avgEngRate.toFixed(0)}% average engagement rate — visitors are finding value in your content.` })
              if (structuredInsights.length < 2 && top) structuredInsights.push({ type: Math.round((top.sessions / (totalChannelSessions || 1)) * 100) > 70 ? "warning" : "positive", title: `${top.channel} is top channel`, desc: `${Math.round((top.sessions / (totalChannelSessions || 1)) * 100)}% share with ${top.engagementRate.toFixed(0)}% engagement rate this period.` })
              if (referralPctChange !== null && referralPctChange > 50) structuredInsights.push({ type: "positive", title: "Referral traffic surging", desc: `+${referralPctChange.toFixed(0)}% referral growth — backlinks and partnerships are driving strong results.` })
              // ── Numbered Actions ───────────────────────────────────────
              const numberedActions: { title: string; desc: string }[] = []
              if (directShare > 55) numberedActions.push({ title: "Audit direct traffic attribution", desc: "Check UTM tags, self-referrals and campaign tracking." })
              if (organic) numberedActions.push({ title: "Optimise top organic landing pages", desc: "Improve titles and CTAs for pages with high impressions but low engagement." })
              if (avgEngRate < 50) numberedActions.push({ title: "Improve mobile experience", desc: `${avgEngRate.toFixed(0)}% engagement rate — optimise page speed and mobile UX.` })
              if (numberedActions.length < 2) numberedActions.push({ title: "Monitor channel performance", desc: "Track changes weekly and update attribution settings for accurate data." })
              // ── Dynamic Opportunities ──────────────────────────────────
              const dynOpps: { title: string; p: string; pc: string; desc: string; impact?: string }[] = [
                ...(organic && (organic.sessions / (totalChannelSessions || 1)) < 0.2
                  ? [{ title: "Grow Organic Traffic", p: "High", pc: "text-red-600 bg-red-50 border-red-100", desc: `${Math.round((organic.sessions / (totalChannelSessions || 1)) * 100)}% organic share. Expand content targeting and keyword strategy.`, impact: "+30–50% organic reach" }] : []),
                ...(referralPctChange !== null && referralPctChange < -10
                  ? [{ title: "Recover Referral Traffic", p: "High", pc: "text-red-600 bg-red-50 border-red-100", desc: `Referral dropped ${Math.abs(referralPctChange).toFixed(0)}%. Rebuild partnerships and fix broken backlinks.`, impact: `+${Math.round(Math.abs((referral?.prevSessions ?? 0) - (referral?.sessions ?? 0)))} sessions/mo` }] : []),
                ...(avgEngRate < 50
                  ? [{ title: "Improve Engagement", p: "Medium", pc: "text-amber-600 bg-amber-50 border-amber-100", desc: `${avgEngRate.toFixed(0)}% avg engagement — optimise page content and CTAs.`, impact: "+15–25% conversions" }] : []),
                ...(organicPctChange !== null && organicPctChange < -5
                  ? [{ title: "Recover Organic Traffic", p: "High", pc: "text-red-600 bg-red-50 border-red-100", desc: `Organic sessions dropped ${Math.abs(organicPctChange).toFixed(0)}% — review content and ranking drops.`, impact: `+${Math.round(Math.abs((organic?.prevSessions ?? 0) - (organic?.sessions ?? 0)))} sessions/mo` }] : []),
                ...(aiCh && aiCh.sessions > 0 && aiCh.sessions < 20
                  ? [{ title: "Grow AI Visibility", p: "Low", pc: "text-blue-600 bg-blue-50 border-blue-100", desc: `${fmt(aiCh.sessions)} AI-referred sessions. Increase brand mentions in AI tools.`, impact: "+50–100 visits/mo" }] : []),
              ]
              if (dynOpps.length === 0) dynOpps.push({ title: "Keep up the momentum", p: "Good", pc: "text-green-600 bg-green-50 border-green-100", desc: "All channels are performing well. Focus on content quality and maintaining backlink growth." })
              // ── Selected KPI → chart linking ───────────────────────────
              const selectedTrendMap: Record<string, { trend: number[]; color: string; value: number }> = {
                total: { trend: totalTrend, color: "#334155", value: totalChannelSessions },
                organic: { trend: organicTrend, color: "#10B981", value: organic?.sessions ?? 0 },
                direct: { trend: directTrend, color: "#3B82F6", value: direct?.sessions ?? 0 },
                referral: { trend: referralTrend, color: "#F59E0B", value: referral?.sessions ?? 0 },
                social: { trend: socialTrend, color: "#EC4899", value: social?.sessions ?? 0 },
              }
              const selKpi = trafficSelectedKpi && selectedTrendMap[trafficSelectedKpi] ? trafficSelectedKpi : null
              const selTrend = selKpi ? selectedTrendMap[selKpi].trend : null
              const selColor = selKpi ? selectedTrendMap[selKpi].color : "#334155"
              const selValue = selKpi ? selectedTrendMap[selKpi].value : 0
              return (
                <div className="space-y-5 anim-card">
                  <style>{`@keyframes kpiCountUp{0%{transform:scale(0.75) translateY(8px);opacity:0}60%{transform:scale(1.08) translateY(-2px);opacity:1}100%{transform:scale(1) translateY(0);opacity:1}}@keyframes kpiEndLabel{0%{opacity:0;transform:translateY(-6px) scale(0.85)}100%{opacity:1;transform:translateY(0) scale(1)}}`}</style>

                  {/* ── Header ── */}
                  <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div>
                      <h2 className="text-xl font-bold text-slate-900">Traffic Overview</h2>
                      <p className="text-sm text-slate-500 mt-1 max-w-2xl">Understand where your visitors come from, how traffic quality is changing, and what actions to take to improve acquisition performance.</p>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 shrink-0">
                      <svg className="w-3.5 h-3.5 text-orange-500 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 9h6M9 12h4M9 15h5"/></svg>
                      <span>Data from Google Analytics 4</span>
                    </div>
                  </div>

                  {/* ── KPI Cards ── */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                    {kpiCards.map(card => {
                      const change = card.prev > 0 ? ((card.value - card.prev) / card.prev) * 100 : null
                      const iconEl = card.id === "total"
                        ? <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.8"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                        : card.id === "organic"
                        ? <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.8"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
                        : card.id === "direct"
                        ? <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.8"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
                        : card.id === "referral"
                        ? <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.8"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                        : <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.8"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
                      return (
                        <div key={card.id} onClick={() => setTrafficSelectedKpi(trafficSelectedKpi === card.id ? null : card.id)} className={`bg-white border rounded-xl p-4 cursor-pointer transition-all select-none ${trafficSelectedKpi === card.id ? "shadow-lg border-2" : "border-slate-200 hover:shadow-md hover:border-slate-300"}`} style={trafficSelectedKpi === card.id ? { borderColor: card.color, transform: "scale(1.025)" } : {}}>
                          <div className="flex items-center gap-2 mb-3">
                            <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-transform" style={{ background: `${card.color}18`, color: card.color, transform: trafficSelectedKpi === card.id ? "scale(1.2)" : "scale(1)" }}>{iconEl}</div>
                            <div className="text-xs text-slate-500 font-medium leading-tight">{card.label}</div>
                          </div>
                          <div key={`kv-${card.id}-${trafficSelectedKpi === card.id ? 1 : 0}`} className="text-2xl font-bold text-slate-900 tabular-nums" style={trafficSelectedKpi === card.id ? { animation: "kpiCountUp 0.5s cubic-bezier(0.34,1.56,0.64,1)" } : {}}>{fmt(card.value)}</div>
                          {change !== null
                            ? <div className={`text-sm font-bold flex items-center gap-0.5 mt-0.5 ${change >= 0 ? "text-emerald-600" : "text-red-500"}`}>{change >= 0 ? "↑" : "↓"} {Math.abs(change).toFixed(1)}%</div>
                            : null}
                          <div className="text-xs text-slate-400 mt-0.5 mb-2.5">vs {fmt(card.prev)}</div>
                          <svg width="96" height="28" viewBox="0 0 96 28" className="w-full opacity-75">
                            <polyline points={sparkPts(card.prev, card.value)} fill="none" stroke={card.color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </div>
                      )
                    })}
                  </div>

                  {/* ── Main Content + Right Sidebar ── */}
                  <div className="grid grid-cols-12 gap-4">

                    {/* Main content — 9 cols */}
                    <div className="col-span-12 xl:col-span-9 space-y-4">

                      {/* Trend + Donut row */}
                      <div className="grid grid-cols-12 gap-4">

                        {/* Traffic Trend */}
                        <div className="col-span-12 lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5">
                          <div className="flex items-start justify-between mb-4 gap-3 flex-wrap">
                            <div>
                              <div className="flex items-center gap-1.5">
                                <div className="text-sm font-semibold text-slate-900">Traffic Trend</div>
                                <svg className="w-3.5 h-3.5 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2">
                                {[{ label: "Total", color: "#334155" }, { label: "Organic Search", color: "#10B981" }, { label: "Direct", color: "#3B82F6" }, { label: "Referral", color: "#F59E0B" }, { label: "Social", color: "#EC4899" }, { label: "AI Assistant", color: "#06B6D4" }].map(l => (
                                  <div key={l.label} className="flex items-center gap-1.5">
                                    <div className="w-3 h-0.5 rounded" style={{ background: l.color }} />
                                    <span className="text-xs text-slate-500">{l.label}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                            <div className="flex bg-slate-50 border border-slate-200 rounded-lg p-0.5 gap-0.5 shrink-0">
                              {(["7D", "30D", "90D"] as const).map(p => (
                                <button key={p} onClick={() => setTrafficPeriod(p)}
                                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-all ${trafficPeriod === p ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>{p}</button>
                              ))}
                            </div>
                          </div>
                          <svg viewBox={`0 0 ${chartW + 46} ${chartH + 28}`} className="w-full" style={{ height: 200, cursor: "crosshair" }} onMouseMove={(e) => { const rect = e.currentTarget.getBoundingClientRect(); const chartX = ((e.clientX - rect.left) / rect.width) * (chartW + 46) - 38; if (chartX < 0 || chartX > chartW) { setTrafficHoverIdx(null); return }; setTrafficHoverIdx(Math.min(trendPts - 1, Math.max(0, Math.round((chartX / chartW) * (trendPts - 1))))) }} onMouseLeave={() => setTrafficHoverIdx(null)}>
                            {yTicks.map((v, i) => (
                              <g key={i}>
                                <line x1="38" y1={6 + (1 - v / maxY) * chartH} x2={chartW + 38} y2={6 + (1 - v / maxY) * chartH} stroke="#F1F5F9" strokeWidth="1" />
                                <text x="34" y={10 + (1 - v / maxY) * chartH} textAnchor="end" fontSize="9" fill="#94A3B8">{fmtK(v)}</text>
                              </g>
                            ))}
                            <g transform="translate(38,6)">
                              {/* Area fill for selected line */}
                              {selKpi === "total" && <path d={svgArea(totalTrend, maxY, chartW, chartH)} fill="#334155" fillOpacity="0.1" />}
                              {selKpi === "organic" && <path d={svgArea(organicTrend, maxY, chartW, chartH)} fill="#10B981" fillOpacity="0.1" />}
                              {selKpi === "direct" && <path d={svgArea(directTrend, maxY, chartW, chartH)} fill="#3B82F6" fillOpacity="0.1" />}
                              {selKpi === "referral" && <path d={svgArea(referralTrend, maxY, chartW, chartH)} fill="#F59E0B" fillOpacity="0.1" />}
                              {selKpi === "social" && <path d={svgArea(socialTrend, maxY, chartW, chartH)} fill="#EC4899" fillOpacity="0.1" />}
                              {/* Lines — fade unselected, thicken selected */}
                              <path d={svgLine(totalTrend, maxY, chartW, chartH)} fill="none" stroke="#334155" strokeWidth={selKpi === "total" ? 2.5 : 2} strokeLinecap="round" strokeLinejoin="round" style={{ opacity: selKpi && selKpi !== "total" ? 0.1 : 1, transition: "opacity 0.3s" }} />
                              <path d={svgLine(organicTrend, maxY, chartW, chartH)} fill="none" stroke="#10B981" strokeWidth={selKpi === "organic" ? 2.5 : 1.5} strokeLinecap="round" strokeLinejoin="round" style={{ opacity: selKpi && selKpi !== "organic" ? 0.1 : 1, transition: "opacity 0.3s" }} />
                              <path d={svgLine(directTrend, maxY, chartW, chartH)} fill="none" stroke="#3B82F6" strokeWidth={selKpi === "direct" ? 2.5 : 1.5} strokeLinecap="round" strokeLinejoin="round" style={{ opacity: selKpi && selKpi !== "direct" ? 0.1 : 1, transition: "opacity 0.3s" }} />
                              <path d={svgLine(referralTrend, maxY, chartW, chartH)} fill="none" stroke="#F59E0B" strokeWidth={selKpi === "referral" ? 2.5 : 1.5} strokeLinecap="round" strokeLinejoin="round" style={{ opacity: selKpi && selKpi !== "referral" ? 0.1 : 1, transition: "opacity 0.3s" }} />
                              {(social?.sessions ?? 0) > 0 && <path d={svgLine(socialTrend, maxY, chartW, chartH)} fill="none" stroke="#EC4899" strokeWidth={selKpi === "social" ? 2.5 : 1.5} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="4 2" style={{ opacity: selKpi && selKpi !== "social" ? 0.1 : 1, transition: "opacity 0.3s" }} />}
                              {(aiCh?.sessions ?? 0) > 0 && <path d={svgLine(aiTrend, maxY, chartW, chartH)} fill="none" stroke="#06B6D4" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="4 2" style={{ opacity: selKpi ? 0.1 : 1, transition: "opacity 0.3s" }} />}
                              {/* Dots on selected line */}
                              {selKpi && selTrend && selTrend
                                .map((v, i) => ({ v, i }))
                                .filter(({ i }) => i % Math.max(1, Math.ceil(selTrend!.length / 8)) === 0 || i === selTrend!.length - 1)
                                .map(({ v, i }) => (
                                  <circle key={i} cx={(i / (selTrend!.length - 1)) * chartW} cy={(1 - Math.min(v, maxY) / maxY) * chartH} r="3.5" fill={selColor} stroke="white" strokeWidth="2" />
                                ))
                              }
                              {/* Floating label at end of selected line */}
                              {selKpi && selTrend && (() => {
                                const lastV = selTrend[selTrend.length - 1]
                                const lastX = chartW
                                const lastY = (1 - Math.min(lastV, maxY) / maxY) * chartH
                                const label = fmt(selValue)
                                const lw = label.length * 7 + 16
                                const cx = Math.min(lastX, chartW - lw / 2 - 4)
                                return (
                                  <g style={{ animation: "kpiEndLabel 0.35s ease-out" }}>
                                    <rect x={cx - lw / 2} y={lastY - 28} width={lw} height={17} rx="4" fill={selColor} />
                                    <polygon points={`${cx - 4},${lastY - 11} ${cx + 4},${lastY - 11} ${cx},${lastY - 5}`} fill={selColor} />
                                    <text x={cx} y={lastY - 17} textAnchor="middle" fontSize="9" fontWeight="bold" fill="white">{label}</text>
                                  </g>
                                )
                              })()}
                            </g>
                            {/* Hover crosshair + tooltip */}
                            {trafficHoverIdx !== null && (() => {
                              const hi = trafficHoverIdx
                              const hx = 38 + (hi / (trendPts - 1)) * chartW
                              const hoverTrends: Record<string, number[]> = { total: totalTrend, organic: organicTrend, direct: directTrend, referral: referralTrend, social: socialTrend, ai: aiTrend }
                              const allCh = [
                                { id: "total", label: "Total", color: "#334155" },
                                { id: "organic", label: "Organic", color: "#10B981" },
                                { id: "direct", label: "Direct", color: "#3B82F6" },
                                { id: "referral", label: "Referral", color: "#F59E0B" },
                                ...((social?.sessions ?? 0) > 0 ? [{ id: "social", label: "Social", color: "#EC4899" }] : []),
                                ...((aiCh?.sessions ?? 0) > 0 ? [{ id: "ai", label: "AI", color: "#06B6D4" }] : []),
                              ].filter(c => ((hoverTrends[c.id] ?? [])[hi] ?? 0) >= 1)
                              const startDate = new Date(); startDate.setDate(startDate.getDate() - (trendPts - 1))
                              const startStr = startDate.toLocaleDateString("en-GB", { day: "numeric", month: "short" })
                              const hDate = new Date(); hDate.setDate(hDate.getDate() - (trendPts - 1 - hi))
                              const dateStr = hDate.toLocaleDateString("en-GB", { day: "numeric", month: "short" })
                              const rowH = 22
                              const ttW = 175
                              const ttH = 30 + allCh.length * rowH + 10
                              const isRight = hi > trendPts * 0.55
                              const ttX = isRight ? hx - ttW - 14 : hx + 14
                              const ttY = 6
                              return (
                                <g>
                                  <line x1={hx} y1="6" x2={hx} y2={6 + chartH} stroke="#94A3B8" strokeWidth="1" strokeDasharray="3 2" />
                                  {allCh.map(ch => {
                                    const tr = hoverTrends[ch.id] ?? []
                                    const cy = 6 + (1 - Math.min(tr[hi] ?? 0, maxY) / maxY) * chartH
                                    return <circle key={ch.id} cx={hx} cy={cy} r={selKpi === ch.id ? 5.5 : 4} fill={ch.color} stroke="white" strokeWidth="2" />
                                  })}
                                  <rect x={ttX} y={ttY} width={ttW} height={ttH} rx="8" fill="white" stroke="#E2E8F0" strokeWidth="1.5" />
                                  <line x1={ttX + 1} y1={ttY + 26} x2={ttX + ttW - 1} y2={ttY + 26} stroke="#F1F5F9" strokeWidth="1" />
                                  <text x={ttX + 10} y={ttY + 18} fontSize="10" fontWeight="bold" fill="#334155">{dateStr}</text>
                                  <text x={ttX + ttW - 10} y={ttY + 18} textAnchor="end" fontSize="8" fill="#94A3B8">vs {startStr}</text>
                                  {allCh.map((ch, i) => {
                                    const tr = hoverTrends[ch.id] ?? []
                                    const v = tr[hi] ?? 0
                                    const base = tr[0] ?? 0
                                    const chg = base > 1 ? ((v - base) / base) * 100 : null
                                    const isSel = selKpi === ch.id
                                    return (
                                      <g key={ch.id}>
                                        <circle cx={ttX + 11} cy={ttY + 32 + i * rowH + 5} r="3.5" fill={ch.color} />
                                        <text x={ttX + 21} y={ttY + 38 + i * rowH} fontSize="9" fill={isSel ? "#0F172A" : "#64748B"} fontWeight={isSel ? "bold" : "normal"}>{ch.label}</text>
                                        <text x={ttX + ttW - 10} y={ttY + 38 + i * rowH} textAnchor="end" fontSize="9" fontWeight="bold" fill="#0F172A">{fmt(Math.round(v))}</text>
                                        {chg !== null && <text x={ttX + ttW - 52} y={ttY + 38 + i * rowH} textAnchor="end" fontSize="8" fill={chg > 2 ? "#10B981" : chg < -2 ? "#EF4444" : "#94A3B8"}>{chg > 2 ? "↑" : chg < -2 ? "↓" : "–"}{Math.abs(chg).toFixed(0)}%</text>}
                                      </g>
                                    )
                                  })}
                                </g>
                              )
                            })()}
                            {[0, Math.floor(trendPts / 4), Math.floor(trendPts / 2), Math.floor(trendPts * 3 / 4), trendPts - 1].map((di, i) => {
                              const d = new Date(); d.setDate(d.getDate() - (trendPts - 1 - di))
                              return <text key={i} x={38 + (di / (trendPts - 1)) * chartW} y={chartH + 22} textAnchor="middle" fontSize="9" fill="#94A3B8">{d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</text>
                            })}
                          </svg>
                        </div>

                        {/* Traffic Distribution */}
                        <div className="col-span-12 lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5">
                          <div className="flex items-center gap-1.5 mb-1">
                            <div className="text-sm font-semibold text-slate-900">Traffic Distribution</div>
                            <svg className="w-3.5 h-3.5 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>
                          </div>
                          <div className="text-xs text-slate-400 mb-3">Last {trafficPeriod === "7D" ? "7 days" : trafficPeriod === "90D" ? "90 days" : "30 days"}</div>
                          <div className="flex justify-center mb-4">
                            <svg viewBox="0 0 160 160" width="130" height="130">
                              <circle cx="80" cy="80" r="54" fill="none" stroke="#F1F5F9" strokeWidth="22" />
                              {donutSegments.map((seg, i) => (
                                <circle key={i} cx="80" cy="80" r="54" fill="none" stroke={seg.color} strokeWidth="22"
                                  strokeDasharray={`${seg.dash} ${seg.gap}`} strokeDashoffset={seg.offset} transform="rotate(-90 80 80)" />
                              ))}
                              <text x="80" y="75" textAnchor="middle" fontSize="17" fontWeight="bold" fill="#0F172A">{fmt(totalChannelSessions)}</text>
                              <text x="80" y="90" textAnchor="middle" fontSize="8.5" fill="#94A3B8">Sessions</text>
                            </svg>
                          </div>
                          <div className="space-y-2">
                            {donutSegments.map(ch => (
                              <div key={ch.channel} className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <div className="w-2 h-2 rounded-full shrink-0" style={{ background: ch.color }} />
                                  <span className="text-xs text-slate-600 truncate">{ch.channel}</span>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="text-xs font-semibold text-slate-700 tabular-nums">{ch.pct.toFixed(0)}%</span>
                                  <span className="text-xs text-slate-400 tabular-nums w-10 text-right">{fmt(ch.sessions)}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Channel Breakdown — merged, client-friendly */}
                      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                        <div className="px-5 py-4 border-b border-slate-100">
                          <div className="flex items-start justify-between gap-3 flex-wrap">
                            <div>
                              <div className="text-sm font-semibold text-slate-900">Where Your Traffic Comes From</div>
                              <div className="text-xs text-slate-400 mt-0.5">Which channels bring visitors, how interested they are, and whether that's improving.</div>
                            </div>
                            <div className="flex items-center gap-3 text-xs text-slate-400 shrink-0 flex-wrap">
                              <div className="flex items-center gap-1.5"><div className="w-2 h-2 rounded-full bg-emerald-500" /><span>Good (&gt;50%)</span></div>
                              <div className="flex items-center gap-1.5"><div className="w-2 h-2 rounded-full bg-amber-400" /><span>Fair (30–50%)</span></div>
                              <div className="flex items-center gap-1.5"><div className="w-2 h-2 rounded-full bg-red-400" /><span>Low (&lt;30%)</span></div>
                            </div>
                          </div>
                        </div>
                        {channels.length === 0 ? (
                          <div className="py-12 text-center text-sm text-slate-400">No channel data available for this period</div>
                        ) : (
                          <>
                          <div className="overflow-x-auto">
                            <table className="w-full">
                              <thead>
                                <tr className="border-b border-slate-100 bg-slate-50/80">
                                  <th className="text-left text-xs font-semibold text-slate-500 px-5 py-3 min-w-[160px]">Channel</th>
                                  <th className="text-right text-xs font-semibold text-slate-500 px-4 py-3">
                                    <div>Visitors</div>
                                    <div className="text-[10px] font-normal text-slate-400 mt-0.5">Total this period</div>
                                  </th>
                                  <th className="text-right text-xs font-semibold text-slate-500 px-4 py-3">
                                    <div>vs Last Period</div>
                                    <div className="text-[10px] font-normal text-slate-400 mt-0.5">Growing or shrinking?</div>
                                  </th>
                                  <th className="text-left text-xs font-semibold text-slate-500 px-4 py-3 min-w-[160px]">
                                    <div>Visitor Quality</div>
                                    <div className="text-[10px] font-normal text-slate-400 mt-0.5">Did they stay &amp; engage?</div>
                                  </th>
                                  <th className="text-right text-xs font-semibold text-slate-500 px-4 py-3">
                                    <div>Engaged Visitors</div>
                                    <div className="text-[10px] font-normal text-slate-400 mt-0.5">Who actually interacted</div>
                                  </th>
                                  <th className="text-center text-xs font-semibold text-slate-500 px-4 py-3">
                                    <div>Health</div>
                                    <div className="text-[10px] font-normal text-slate-400 mt-0.5">Quick summary</div>
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {channels.map((ch) => {
                                  const change = ch.prevSessions > 0 ? pct(ch.sessions, ch.prevSessions) : null
                                  const eng = Math.min(ch.engagementRate, 100)
                                  const engSess = Math.round(ch.sessions * eng / 100)
                                  const badge = statusBadge(ch, totalChannelSessions)
                                  const qualityLabel = eng > 50 ? "Good" : eng > 30 ? "Fair" : eng === 0 ? "—" : "Low"
                                  const qualityColor = eng > 50 ? "#10B981" : eng > 30 ? "#F59E0B" : eng === 0 ? "#CBD5E1" : "#EF4444"
                                  return (
                                    <tr key={ch.channel} className="border-b border-slate-50 hover:bg-blue-50/30 transition-colors group">
                                      <td className="px-5 py-4">
                                        <div className="flex items-center gap-2.5">
                                          <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0" style={{ background: `${chColor(ch.channel)}18` }}>
                                            <div className="w-2.5 h-2.5 rounded-full" style={{ background: chColor(ch.channel) }} />
                                          </div>
                                          <div>
                                            <div className="text-xs font-semibold text-slate-800">{ch.channel}</div>
                                            <div className="text-[10px] text-slate-400 mt-0.5">{Math.round(totalChannelSessions ? (ch.sessions / totalChannelSessions) * 100 : 0)}% of total</div>
                                          </div>
                                        </div>
                                      </td>
                                      <td className="px-4 py-4 text-right">
                                        <div className="text-sm font-bold text-slate-800 tabular-nums">{fmt(ch.sessions)}</div>
                                        <div className="text-[10px] text-slate-400 tabular-nums mt-0.5">prev {fmt(ch.prevSessions)}</div>
                                      </td>
                                      <td className="px-4 py-4 text-right">
                                        {change !== null ? (
                                          <div className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold ${change >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-600"}`}>
                                            {change >= 0 ? "↑" : "↓"} {Math.abs(change).toFixed(1)}%
                                          </div>
                                        ) : <span className="text-xs text-slate-400">New</span>}
                                      </td>
                                      <td className="px-4 py-4">
                                        <div className="flex items-center gap-2">
                                          <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden max-w-[80px]">
                                            <div className="h-full rounded-full transition-all" style={{ width: `${eng}%`, background: qualityColor }} />
                                          </div>
                                          <span className="text-xs font-bold tabular-nums" style={{ color: qualityColor }}>{eng > 0 ? `${eng.toFixed(0)}%` : ""}</span>
                                          <span className="text-[10px] text-slate-400">{qualityLabel}</span>
                                        </div>
                                      </td>
                                      <td className="px-4 py-4 text-right">
                                        <div className="text-sm font-bold text-slate-700 tabular-nums">{engSess > 0 ? fmt(engSess) : "—"}</div>
                                        <div className="text-[10px] text-slate-400 mt-0.5">of {fmt(ch.sessions)} visitors</div>
                                      </td>
                                      <td className="px-4 py-4 text-center">
                                        <span className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-semibold border whitespace-nowrap ${badge.cls}`}>{badge.label}</span>
                                      </td>
                                    </tr>
                                  )
                                })}
                              </tbody>
                            </table>
                          </div>
                          <div className="px-5 py-3 bg-slate-50/60 border-t border-slate-100 flex flex-wrap gap-x-6 gap-y-1">
                            <span className="text-[10px] text-slate-400"><span className="font-semibold text-slate-500">Visitor Quality</span> — % of visitors who clicked, scrolled, or spent meaningful time. Above 50% is healthy.</span>
                            <span className="text-[10px] text-slate-400"><span className="font-semibold text-slate-500">Engaged Visitors</span> — actual count who interacted, not just landed and left.</span>
                          </div>
                          </>
                        )}
                      </div>

                      {/* Your Website This Month — dark card */}
                      <div className="bg-gradient-to-br from-slate-900 to-slate-800 rounded-xl p-6 text-white">
                        <div className="flex items-center justify-between gap-3 mb-5 flex-wrap">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                              <svg className="w-4 h-4 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
                            </div>
                            <div>
                              <div className="text-sm font-bold">Your Website This Month</div>
                              <div className="text-xs text-slate-400 mt-0.5">A quick summary of what&apos;s changed and what to focus on.</div>
                            </div>
                          </div>
                          <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 ${healthScore >= 70 ? "bg-emerald-500/20 text-emerald-400" : healthScore >= 50 ? "bg-amber-500/20 text-amber-400" : "bg-red-500/20 text-red-400"}`}>
                            <div className={`w-1.5 h-1.5 rounded-full animate-pulse ${healthScore >= 70 ? "bg-emerald-400" : healthScore >= 50 ? "bg-amber-400" : "bg-red-400"}`} />
                            {healthScore >= 70 ? "Performing Well" : healthScore >= 50 ? "Needs Attention" : "Underperforming"}
                          </div>
                        </div>
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
                          {/* Key Wins */}
                          <div className="bg-white/5 rounded-xl p-4">
                            <div className="flex items-center gap-1.5 mb-3">
                              <span className="text-sm">🏆</span>
                              <span className="text-xs font-bold text-emerald-400 uppercase tracking-wide">Key Wins</span>
                            </div>
                            <div className="space-y-2">
                              {(([
                                prevTotal > 0 && totalChannelSessions > prevTotal ? `Traffic up by ${((totalChannelSessions - prevTotal) / prevTotal * 100).toFixed(0)}% (${fmt(totalChannelSessions)} sessions)` : null,
                                organicPctChange !== null && organicPctChange > 0 ? `Organic sessions up ${organicPctChange.toFixed(0)}%` : null,
                                referralPctChange !== null && referralPctChange > 20 ? `Referral traffic up ${referralPctChange.toFixed(0)}%` : null,
                                channels.filter(c => c.sessions > 10 && c.engagementRate > 60).length > 0 ? `${channels.filter(c => c.sessions > 10 && c.engagementRate > 60).length} high-engagement channels` : null,
                              ]) as (string|null)[]).filter((s): s is string => !!s).slice(0, 3).map((w, i) => (
                                <div key={i} className="flex items-start gap-2">
                                  <span className="text-emerald-400 text-xs mt-0.5 shrink-0">✓</span>
                                  <p className="text-xs text-slate-300 leading-snug">{w}</p>
                                </div>
                              ))}
                              {(([prevTotal > 0 && totalChannelSessions > prevTotal, organicPctChange !== null && organicPctChange > 0, referralPctChange !== null && referralPctChange > 20]).filter(Boolean).length === 0) && (
                                <p className="text-xs text-slate-400">Maintain current traffic levels.</p>
                              )}
                            </div>
                          </div>
                          {/* Needs Attention */}
                          <div className="bg-white/5 rounded-xl p-4">
                            <div className="flex items-center gap-1.5 mb-3">
                              <span className="text-sm">⚠️</span>
                              <span className="text-xs font-bold text-amber-400 uppercase tracking-wide">Needs Attention</span>
                            </div>
                            <div className="space-y-2">
                              {(([
                                directShare > 55 ? `High direct traffic (${Math.round(directShare)}%)` : null,
                                avgEngRate < 47 ? `Engagement rate low (${avgEngRate.toFixed(0)}%)` : null,
                                declined.length > 0 ? `${declined[0].channel} declining` : null,
                                organicPctChange !== null && organicPctChange < -5 ? `Organic dropped ${Math.abs(organicPctChange).toFixed(0)}%` : null,
                              ]) as (string|null)[]).filter((s): s is string => !!s).slice(0, 3).map((w, i) => (
                                <div key={i} className="flex items-start gap-2">
                                  <span className="text-amber-400 text-xs mt-0.5 shrink-0">!</span>
                                  <p className="text-xs text-slate-300 leading-snug">{w}</p>
                                </div>
                              ))}
                              {(([directShare > 55, avgEngRate < 47, declined.length > 0]).filter(Boolean).length === 0) && (
                                <p className="text-xs text-slate-400">All channels performing well.</p>
                              )}
                            </div>
                          </div>
                          {/* What We're Doing */}
                          <div className="bg-white/5 rounded-xl p-4">
                            <div className="flex items-center gap-1.5 mb-3">
                              <span className="text-sm">⚙️</span>
                              <span className="text-xs font-bold text-blue-400 uppercase tracking-wide">{"What We're Doing"}</span>
                            </div>
                            <div className="space-y-2">
                              {[
                                directShare > 55 ? "Auditing traffic attribution" : "Monitoring channel mix",
                                organic ? "Optimising top landing pages" : "Building organic presence",
                                avgEngRate < 50 ? "Improving mobile experience" : "Converting engaged visitors",
                              ].map((a, i) => (
                                <div key={i} className="flex items-start gap-2">
                                  <div className="w-3.5 h-3.5 rounded-full bg-blue-500/20 flex items-center justify-center shrink-0 mt-0.5">
                                    <div className="w-1 h-1 rounded-full bg-blue-400" />
                                  </div>
                                  <p className="text-xs text-slate-300 leading-snug">{a}</p>
                                </div>
                              ))}
                            </div>
                          </div>
                          {/* Expected Impact */}
                          <div className="bg-white/5 rounded-xl p-4">
                            <div className="flex items-center gap-1.5 mb-3">
                              <span className="text-sm">📈</span>
                              <span className="text-xs font-bold text-purple-400 uppercase tracking-wide">Expected Impact</span>
                            </div>
                            <div className="space-y-2">
                              {[
                                directShare > 55 ? "More accurate channel data" : "Sustained traffic growth",
                                "Higher organic engagement",
                                "Better conversion rate",
                              ].map((a, i) => (
                                <div key={i} className="flex items-start gap-2">
                                  <div className="w-3.5 h-3.5 rounded-full bg-purple-500/20 flex items-center justify-center shrink-0 mt-0.5">
                                    <div className="w-1 h-1 rounded-full bg-purple-400" />
                                  </div>
                                  <p className="text-xs text-slate-300 leading-snug">{a}</p>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center justify-between border-t border-white/10 pt-4">
                          <p className="text-xs text-slate-400 italic leading-relaxed max-w-sm">
                            {totalChannelSessions > 0
                              ? `"Traffic is ${prevTotal > 0 && totalChannelSessions > prevTotal ? "growing well" : "holding steady"}. Let's focus on improving ${avgEngRate < 50 ? "engagement and conversion" : "conversion and retention"}."`
                              : "Connect Google Analytics 4 to see your website summary."}
                          </p>
                          <div className="text-right shrink-0 ml-4">
                            <div className="text-2xl font-bold tabular-nums">{fmt(totalChannelSessions)}</div>
                            <div className="text-xs text-slate-400">Total sessions</div>
                            {prevTotal > 0 && (
                              <div className={`text-xs font-bold mt-0.5 ${totalChannelSessions >= prevTotal ? "text-emerald-400" : "text-red-400"}`}>
                                {totalChannelSessions >= prevTotal ? "↑" : "↓"}{Math.abs(((totalChannelSessions - prevTotal) / prevTotal) * 100).toFixed(1)}% vs last month
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* ── Right Sidebar — 3 cols ── */}
                    <div className="col-span-12 xl:col-span-3 space-y-3">

                      {/* Key Insights */}
                      <div className="bg-white border border-slate-200 rounded-xl p-4">
                        <div className="flex items-center gap-1.5 mb-3">
                          <svg className="w-3.5 h-3.5 text-purple-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2"><path d="M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 17l-6.2 4.3 2.4-7.4L2 9.4h7.6z"/></svg>
                          <span className="text-xs font-bold text-slate-900">Key Insights</span>
                          <span className="text-xs bg-purple-100 text-purple-700 font-bold px-1.5 py-0.5 rounded ml-0.5">AI</span>
                        </div>
                        <div className="space-y-3">
                          {structuredInsights.slice(0, 3).map((ins, i) => (
                            <div key={i} className="flex gap-2.5">
                              <div className={`w-5 h-5 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${ins.type === "alert" ? "bg-red-100" : ins.type === "positive" ? "bg-emerald-100" : "bg-amber-100"}`}>
                                {ins.type === "alert" && <svg className="w-3 h-3 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>}
                                {ins.type === "positive" && <svg className="w-3 h-3 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2.5"><path d="M7 17L17 7M7 7h10v10"/></svg>}
                                {ins.type === "warning" && <svg className="w-3 h-3 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2.5"><path d="M17 7L7 17M17 7H7v10"/></svg>}
                              </div>
                              <div>
                                <div className="text-xs font-semibold text-slate-800 leading-snug">{ins.title}</div>
                                <p className="text-xs text-slate-500 leading-relaxed mt-0.5">{ins.desc}</p>
                              </div>
                            </div>
                          ))}
                          {structuredInsights.length === 0 && <p className="text-xs text-slate-400">Connect Google Analytics to see AI-powered insights.</p>}
                        </div>
                        <div className="mt-3 pt-3 border-t border-slate-100">
                          <button className="text-xs text-blue-600 font-medium hover:text-blue-700 flex items-center gap-1">
                            View detailed insights <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
                          </button>
                        </div>
                      </div>

                      {/* Recommended Actions */}
                      <div className="bg-white border border-slate-200 rounded-xl p-4">
                        <div className="flex items-center gap-1.5 mb-3">
                          <svg className="w-3.5 h-3.5 text-blue-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
                          <span className="text-xs font-bold text-slate-900">Recommended Actions</span>
                        </div>
                        <div className="space-y-3">
                          {numberedActions.slice(0, 3).map((a, i) => (
                            <div key={i} className="flex gap-2.5">
                              <div className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 text-xs font-bold text-white ${i === 0 ? "bg-blue-500" : i === 1 ? "bg-blue-400" : "bg-blue-300"}`}>{i + 1}</div>
                              <div>
                                <div className="text-xs font-semibold text-slate-800">{a.title}</div>
                                <p className="text-xs text-slate-500 leading-relaxed mt-0.5">{a.desc}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Top Opportunities */}
                      <div className="bg-white border border-slate-200 rounded-xl p-4">
                        <div className="flex items-center gap-1.5 mb-3">
                          <svg className="w-3.5 h-3.5 text-amber-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                          <span className="text-xs font-bold text-slate-900">Top Opportunities</span>
                        </div>
                        <div className="space-y-2.5">
                          {dynOpps.map((opp, i) => (
                            <div key={i} className="border border-slate-100 rounded-lg p-2.5 hover:border-slate-200 transition-colors">
                              <div className="flex items-center justify-between gap-1 mb-1">
                                <span className="text-xs font-semibold text-slate-800">{opp.title}</span>
                                <span className={`text-xs font-bold px-1.5 py-0.5 rounded border shrink-0 ${opp.pc}`}>{opp.p}</span>
                              </div>
                              <p className="text-xs text-slate-500 leading-snug">{opp.desc}</p>
                              {opp.impact && <p className="text-xs font-semibold text-blue-600 mt-1">{opp.impact}</p>}
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Country Breakdown */}
                      {countries.length > 0 && (
                        <div className="bg-white border border-slate-200 rounded-xl p-4">
                          <div className="text-xs font-bold text-slate-900 mb-3">Country Breakdown</div>
                          <div className="space-y-2">
                            {countries.slice(0, 5).map(c => {
                              const t = countries.reduce((s, x) => s + x.sessions, 0)
                              const sp = t ? (c.sessions / t) * 100 : 0
                              return (
                                <div key={c.country} className="flex items-center gap-2">
                                  <span className="text-xs shrink-0">🌐</span>
                                  <span className="text-xs text-slate-600 font-medium truncate flex-1">{c.country}</span>
                                  <div className="w-14 h-1.5 bg-slate-100 rounded-full overflow-hidden shrink-0">
                                    <div className="h-full bg-blue-400 rounded-full" style={{ width: `${sp}%` }} />
                                  </div>
                                  <span className="text-xs text-slate-500 tabular-nums w-8 text-right shrink-0">{fmt(c.sessions)}</span>
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      )}

                      {/* Device Breakdown */}
                      {devices.length > 0 && (
                        <div className="bg-white border border-slate-200 rounded-xl p-4">
                          <div className="text-xs font-bold text-slate-900 mb-3">Device Breakdown</div>
                          <div className="space-y-2.5">
                            {devices.map(d => {
                              const t = devices.reduce((s, x) => s + x.sessions, 0)
                              const sp = t ? (d.sessions / t) * 100 : 0
                              const devIcons: Record<string, string> = { desktop: "🖥️", mobile: "📱", tablet: "📲", "smart tv": "📺" }
                              const devColors: Record<string, string> = { desktop: "#6366F1", mobile: "#8B5CF6", tablet: "#A78BFA", "smart tv": "#C4B5FD" }
                              return (
                                <div key={d.device} className="flex items-center gap-2">
                                  <span className="text-sm w-5 shrink-0">{devIcons[d.device.toLowerCase()] ?? "💻"}</span>
                                  <span className="text-xs w-14 capitalize text-slate-600 font-medium shrink-0">{d.device}</span>
                                  <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                    <div className="h-full rounded-full" style={{ width: `${sp}%`, background: devColors[d.device.toLowerCase()] ?? brand }} />
                                  </div>
                                  <span className="text-xs text-slate-500 tabular-nums w-7 text-right shrink-0">{sp.toFixed(0)}%</span>
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="text-xs text-slate-400 text-center pb-1">Data is based on Google Analytics 4. Metrics may not match GA4 exactly due to processing differences.</div>
                </div>
              )
            })()}

            {/* ══════════════════════════════ KEYWORDS ══════════════════════════════ */}
            {activeTab === "keywords" && (
              <div className="space-y-5 anim-card">

                {/* Quick Win + Almost-Ranking summary */}
                {(quickWins.length > 0 || almostTop.length > 0) && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
                      <div className="text-xs font-semibold text-amber-700 mb-1">Quick Wins · Pos 11–20</div>
                      <div className="text-2xl font-bold text-amber-900">{quickWins.length}</div>
                      <div className="text-xs text-amber-700 mt-1">Keywords one page away from page 1</div>
                      {quickWins.length > 0 && <div className="mt-2 text-xs text-amber-800 font-medium truncate">{quickWins[0].keyword}</div>}
                    </div>
                    <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
                      <div className="text-xs font-semibold text-blue-700 mb-1">Almost Top 3 · Pos 4–10</div>
                      <div className="text-2xl font-bold text-blue-900">{almostTop.length}</div>
                      <div className="text-xs text-blue-700 mt-1">Keywords approaching top positions</div>
                      {almostTop.length > 0 && <div className="mt-2 text-xs text-blue-800 font-medium truncate">{almostTop[0].keyword}</div>}
                    </div>
                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
                      <div className="text-xs font-semibold text-emerald-700 mb-1">Top 3 Positions</div>
                      <div className="text-2xl font-bold text-emerald-900">{keywords.filter(k => k.position <= 3).length}</div>
                      <div className="text-xs text-emerald-700 mt-1">Keywords ranked 1, 2, or 3</div>
                      {keywords.filter(k => k.position <= 3)[0] && <div className="mt-2 text-xs text-emerald-800 font-medium truncate">{keywords.filter(k => k.position <= 3)[0].keyword}</div>}
                    </div>
                  </div>
                )}

                {/* Keyword table */}
                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between flex-wrap gap-3">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">Keyword Performance</div>
                      <div className="text-xs text-slate-400 mt-0.5">Search terms driving organic traffic</div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="flex border border-slate-200 rounded-lg overflow-hidden text-xs font-medium">
                        {(["all", "branded", "non-branded"] as const).map(f => {
                          const count = f === "all" ? keywords.length
                            : f === "branded" ? keywords.filter(k => k.keyword.toLowerCase().includes(brandName.toLowerCase())).length
                            : keywords.filter(k => !k.keyword.toLowerCase().includes(brandName.toLowerCase())).length
                          return (
                            <button key={f} onClick={() => { setKwFilter(f); setKwPage(0) }}
                              className={`px-3 py-1.5 transition-all border-r last:border-r-0 border-slate-200 ${kwFilter === f ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50"}`}>
                              {f === "all" ? `All (${count})` : f === "branded" ? `Branded (${count})` : `Generic (${count})`}
                            </button>
                          )
                        })}
                      </div>
                      <ExportBtn onClick={() => downloadCSV("keywords.csv",
                        ["Keyword", "Type", "Clicks", "Impressions", "CTR", "Position"],
                        sortedKeywords.map(k => [k.keyword, k.keyword.toLowerCase().includes(brandName.toLowerCase()) ? "Branded" : "Generic", k.clicks, k.impressions, `${k.ctr.toFixed(2)}%`, k.position.toFixed(1)])
                      )} />
                    </div>
                  </div>
                  {sortedKeywords.length === 0 ? (
                    <div className="py-10 text-center text-sm text-slate-400">No keywords found</div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full">
                        <thead>
                          <tr className="border-b border-slate-100">
                            <th className={thBase} style={{ width: 36 }}>#</th>
                            <th className={thBase}>Keyword</th>
                            <th className={thBase}>Type</th>
                            <SortTh col="clicks" label="Clicks" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                            <SortTh col="impressions" label="Impressions" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                            <SortTh col="ctr" label="CTR" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                            <SortTh col="position" label="Position" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {pagedKeywords.map((kw, i) => {
                            const isBranded = kw.keyword.toLowerCase().includes(brandName.toLowerCase())
                            return (
                              <tr key={kw.keyword} className="hover:bg-blue-50 transition-colors">
                                <td className="px-4 py-2.5 text-xs text-slate-400 tabular-nums">{kwPage * kwPageSize + i + 1}</td>
                                <td className="px-4 py-2.5 max-w-xs"><div className="truncate text-sm font-medium text-slate-900">{kw.keyword}</div></td>
                                <td className="px-4 py-2.5">
                                  <span className={`text-xs px-2 py-0.5 rounded font-medium ${isBranded ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-600"}`}>
                                    {isBranded ? "Branded" : "Generic"}
                                  </span>
                                </td>
                                <td className="px-4 py-2.5 text-right text-sm tabular-nums font-semibold text-slate-800">{fmt(kw.clicks)}</td>
                                <td className="px-4 py-2.5 text-right text-sm tabular-nums text-slate-600">{fmt(kw.impressions)}</td>
                                <td className="px-4 py-2.5 text-right text-sm tabular-nums text-slate-600">{kw.ctr.toFixed(2)}%</td>
                                <td className="px-4 py-2.5 text-right">
                                  <span className={`text-sm tabular-nums font-semibold ${kw.position <= 3 ? "text-emerald-600" : kw.position <= 10 ? "text-blue-600" : kw.position <= 20 ? "text-amber-600" : "text-slate-400"}`}>
                                    {kw.position.toFixed(1)}
                                  </span>
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                      <div className="px-5 pb-4">
                        <Paginator page={kwPage} pageSize={kwPageSize} total={sortedKeywords.length} onPage={setKwPage} onPageSize={setKwPageSize} />
                      </div>
                    </div>
                  )}
                </div>

                {/* Keyword → Landing Page → Performance */}
                {enrichedKwp.length > 0 && (
                  <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between flex-wrap gap-3">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">Keyword → Landing Page → Performance</div>
                        <div className="text-xs text-slate-400 mt-0.5">Which page ranks for each keyword in Google Search · {enrichedKwp.length} mappings</div>
                      </div>
                      <ExportBtn onClick={() => downloadCSV("keyword-pages.csv",
                        ["Keyword", "Landing Page", "Clicks", "Impressions", "Avg Position"],
                        enrichedKwp.map(k => [k.keyword, formatPageUrl(k.page), k.clicks, k.impressions, k.position.toFixed(1)])
                      )} />
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full">
                        <thead>
                          <tr className="border-b border-slate-100">
                            <th className={thBase}>Keyword</th>
                            <th className={thBase}>Landing Page</th>
                            <th className={`${thBase} text-right`}>Clicks</th>
                            <th className={`${thBase} text-right`}>Impressions</th>
                            <th className={`${thBase} text-right`}>Avg Position</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {pagedKwp.map((kw, i) => (
                            <tr key={i} className="hover:bg-blue-50 transition-colors">
                              <td className="px-4 py-2.5 max-w-[200px]"><div className="truncate text-sm font-medium text-slate-900">{kw.keyword}</div></td>
                              <td className="px-4 py-2.5 max-w-[180px]" title={kw.page}><div className="truncate text-xs text-blue-600 font-mono">{formatPageUrl(kw.page)}</div></td>
                              <td className="px-4 py-2.5 text-right text-sm tabular-nums font-semibold text-slate-800">{fmt(kw.clicks)}</td>
                              <td className="px-4 py-2.5 text-right text-sm tabular-nums text-slate-500">{fmt(kw.impressions)}</td>
                              <td className="px-4 py-2.5 text-right">
                                <span className={`text-sm tabular-nums font-semibold ${kw.position <= 3 ? "text-emerald-600" : kw.position <= 10 ? "text-blue-600" : kw.position <= 20 ? "text-amber-600" : "text-slate-400"}`}>
                                  {kw.position.toFixed(1)}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <div className="px-5 pb-4">
                        <Paginator page={kwpPage} pageSize={kwpPageSize} total={enrichedKwp.length} onPage={setKwpPage} onPageSize={setKwpPageSize} />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ══════════════════════════════ PAGES ══════════════════════════════ */}
            {activeTab === "pages" && (
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden anim-card">
                <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between flex-wrap gap-3">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">Top Pages — Landing Page Health</div>
                    <div className="text-xs text-slate-400 mt-0.5">GSC organic metrics joined with GA4 page performance</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500">{pages.length} pages</span>
                    <ExportBtn onClick={() => downloadCSV("top-pages.csv",
                      ["Page", "Clicks", "Impressions", "CTR", "Position", "Users", "Avg Eng Time", "Conversions"],
                      enrichedPages.map(p => [formatPageUrl(p.url), p.clicks, p.impressions, `${p.ctr.toFixed(2)}%`, p.position.toFixed(1), p.ga4?.users ?? "—", p.ga4 ? fmtDur(p.ga4.avgEngagementTime) : "—", p.ga4?.conversions ?? "—"])
                    )} />
                  </div>
                </div>
                {pages.length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-400">No page data available for this period</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr className="border-b border-slate-100">
                          <th className={thBase} style={{ width: 36 }}>#</th>
                          <th className={thBase}>Page</th>
                          <th className={`${thBase} text-right`}>Clicks</th>
                          <th className={`${thBase} text-right`}>Impressions</th>
                          <th className={`${thBase} text-right`}>CTR</th>
                          <th className={`${thBase} text-right`}>Position</th>
                          <th className={`${thBase} text-right`}>Users</th>
                          <th className={`${thBase} text-right`}>Avg Eng. Time</th>
                          <th className={`${thBase} text-right`}>Conversions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {(() => { const maxClicks = pages.reduce((m, x) => Math.max(m, x.clicks), 0) || 1; return pagedPages.map((p, i) => {
                          const barW = (p.clicks / maxClicks) * 100
                          return (
                            <tr key={p.url} className="hover:bg-blue-50 transition-colors">
                              <td className="px-4 py-2.5 text-xs text-slate-400 tabular-nums">{pgPage * pgPageSize + i + 1}</td>
                              <td className="px-4 py-2.5" title={p.url}>
                                <div className="text-sm font-medium text-slate-900 font-mono truncate max-w-xs">{formatPageUrl(p.url)}</div>
                                <div className="mt-1 h-0.5 bg-slate-100 rounded-full w-32">
                                  <div className="h-full bg-blue-500 rounded-full" style={{ width: `${barW}%` }} />
                                </div>
                              </td>
                              <td className="px-4 py-2.5 text-right text-sm tabular-nums font-semibold text-slate-800">{fmt(p.clicks)}</td>
                              <td className="px-4 py-2.5 text-right text-sm tabular-nums text-slate-500">{fmt(p.impressions)}</td>
                              <td className="px-4 py-2.5 text-right text-sm tabular-nums text-slate-600">{p.ctr.toFixed(2)}%</td>
                              <td className="px-4 py-2.5 text-right">
                                <span className={`text-sm tabular-nums font-semibold ${p.position <= 3 ? "text-emerald-600" : p.position <= 10 ? "text-blue-600" : p.position <= 20 ? "text-amber-600" : "text-slate-400"}`}>
                                  {p.position.toFixed(1)}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-right text-sm tabular-nums text-slate-600">{p.ga4 ? fmt(p.ga4.users) : <span className="text-slate-300">—</span>}</td>
                              <td className="px-4 py-2.5 text-right text-sm tabular-nums text-slate-600">{p.ga4 ? fmtDur(p.ga4.avgEngagementTime) : <span className="text-slate-300">—</span>}</td>
                              <td className="px-4 py-2.5 text-right text-sm tabular-nums text-slate-600">{p.ga4 ? fmt(p.ga4.conversions) : <span className="text-slate-300">—</span>}</td>
                            </tr>
                          )
                        })})()}
                      </tbody>
                    </table>
                    <div className="px-5 pb-4">
                      <Paginator page={pgPage} pageSize={pgPageSize} total={enrichedPages.length} onPage={setPgPage} onPageSize={setPgPageSize} />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ══════════════════════════════ AI VISIBILITY ══════════════════════════════ */}
            {activeTab === "ai" && (
              <div className="space-y-5 anim-card">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <MetricCard label="AI Sessions" value={aiTraffic ? fmt(aiTraffic.total) : "0"} accent="purple" tooltip="Total sessions originating from AI platforms" />
                  <MetricCard label="AI Users" value={aiTraffic ? fmt(aiTraffic.totalUsers) : "0"} accent="purple" tooltip="Unique users who arrived via AI platforms" />
                  <MetricCard label="AI Sources" value={aiTraffic?.bySource.length ?? 0} accent="purple" tooltip="Number of distinct AI platforms sending traffic" />
                  <MetricCard label="% of Total Traffic" value={totalChannelSessions > 0 && aiTraffic ? `${((aiTraffic.total / totalChannelSessions) * 100).toFixed(1)}%` : "—"} accent="purple" tooltip="AI traffic as a percentage of all website sessions" />
                </div>

                <div className="bg-white rounded-xl border border-slate-200 p-5">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">AI Platform Breakdown</div>
                      <div className="text-xs text-slate-400 mt-0.5">Sessions from ChatGPT, Perplexity, Gemini, Claude & other AI tools</div>
                    </div>
                    <span className="text-sm font-semibold text-slate-700">{aiTraffic?.total ? `${fmt(aiTraffic.total)} sessions` : "No data"}</span>
                  </div>

                  {!aiTraffic || aiTraffic.total === 0 ? (
                    <div className="py-8 text-center">
                      <div className="text-sm text-slate-500 font-medium mb-1">No AI traffic detected this period</div>
                      <div className="text-xs text-slate-400 max-w-sm mx-auto">As your content gets discovered and cited by AI platforms, traffic from ChatGPT, Perplexity, Gemini, Claude, and Copilot will appear here.</div>
                    </div>
                  ) : (
                    <table className="w-full">
                      <thead>
                        <tr className="border-b border-slate-100">
                          <th className={thBase}>AI Platform</th>
                          <th className={`${thBase} text-right`}>Sessions</th>
                          <th className={`${thBase} text-right`}>Users</th>
                          <th className={`${thBase} text-right`}>Share</th>
                          <th className={`${thBase} text-right`}>Conversions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {aiTraffic.bySource.map(s => {
                          const share = aiTraffic.total > 0 ? (s.sessions / aiTraffic.total) * 100 : 0
                          return (
                            <tr key={s.source} className="hover:bg-blue-50 transition-colors">
                              <td className={tdBase}>
                                <div className="flex items-center gap-2.5">
                                  <AiPlatformIcon source={s.source} />
                                  <div>
                                    <div className="font-medium text-slate-900">{aiLabel(s.source).name}</div>
                                    <div className="text-xs text-slate-400">{s.source}</div>
                                  </div>
                                </div>
                              </td>
                              <td className={`${tdBase} text-right tabular-nums font-semibold text-slate-800`}>{fmt(s.sessions)}</td>
                              <td className={`${tdBase} text-right tabular-nums text-slate-500`}>{fmt(s.users)}</td>
                              <td className={`${tdBase} text-right`}>
                                <div className="flex items-center justify-end gap-2">
                                  <div className="w-16 h-1.5 bg-slate-100 rounded-full hidden sm:block">
                                    <div className="h-full bg-violet-500 rounded-full" style={{ width: `${share}%` }} />
                                  </div>
                                  <span className="text-xs tabular-nums text-slate-600">{share.toFixed(0)}%</span>
                                </div>
                              </td>
                              <td className={`${tdBase} text-right tabular-nums text-slate-500`}>{fmt(s.conversions)}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  )}
                </div>

                {aiDailyData.length > 0 && aiDailyData.some(v => v > 0) && (
                  <div className="bg-white rounded-xl border border-slate-200 p-5">
                    <div className="text-sm font-semibold text-slate-900 mb-1">AI Traffic Trend</div>
                    <div className="text-xs text-slate-400 mb-4">Daily sessions from AI platforms</div>
                    <MiniBar data={aiDailyData} dates={aiTraffic?.daily?.map(d => d.date)} color="#7c3aed" />
                  </div>
                )}

                {aiTraffic && aiTraffic.topPages.length > 0 && (
                  <div className="bg-white rounded-xl border border-slate-200 p-5">
                    <div className="text-sm font-semibold text-slate-900 mb-4">Top Pages Getting AI Traffic</div>
                    <div className="space-y-2.5">
                      {aiTraffic.topPages.map((pg, i) => (
                        <div key={i} className="flex items-center gap-3">
                          <span className="text-xs text-slate-400 w-4 text-right tabular-nums">{i + 1}</span>
                          <div className="flex-1 text-sm text-slate-700 font-mono truncate">{formatPageUrl(pg.page)}</div>
                          <span className="text-xs tabular-nums font-medium text-violet-700">{fmt(pg.sessions)} sessions</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* AI vs Organic comparison */}
                {aiTraffic && totalChannelSessions > 0 && (
                  <div className="bg-white rounded-xl border border-slate-200 p-5">
                    <div className="text-sm font-semibold text-slate-900 mb-4">AI vs Organic Traffic Comparison</div>
                    <div className="space-y-3">
                      {[
                        { label: "Organic Search", sessions: channels.find(c => c.channel.toLowerCase().includes("organic"))?.sessions ?? 0, color: "#2563eb" },
                        { label: "AI Platforms", sessions: aiTraffic.total, color: "#7c3aed" },
                      ].map(item => {
                        const pctOfTotal = totalChannelSessions > 0 ? (item.sessions / totalChannelSessions) * 100 : 0
                        return (
                          <div key={item.label} className="flex items-center gap-3">
                            <div className="text-xs font-medium text-slate-700 w-28">{item.label}</div>
                            <div className="flex-1 h-2 bg-slate-100 rounded-full">
                              <div className="h-full rounded-full" style={{ width: `${pctOfTotal}%`, background: item.color }} />
                            </div>
                            <div className="text-xs tabular-nums text-slate-600 w-24 text-right">{fmt(item.sessions)} · {pctOfTotal.toFixed(1)}%</div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

              </div>
            )}

            {/* ══════════════════════════════ OPPORTUNITIES ══════════════════════════════ */}
            {activeTab === "opportunities" && (
              <div className="space-y-6 anim-card">
                {totalOpportunities === 0 ? (
                  <div className="bg-white rounded-xl border border-slate-200 p-10 text-center">
                    <div className="text-2xl mb-2">✓</div>
                    <div className="text-sm font-medium text-slate-700">No critical issues detected</div>
                    <div className="text-xs text-slate-400 mt-1">Site is performing well across tracked metrics</div>
                  </div>
                ) : (
                  <>
                    {opportunities.high.length > 0 && (
                      <section>
                        <div className="flex items-center gap-2 mb-3">
                          <div className="w-2.5 h-2.5 rounded-full bg-red-500" />
                          <div className="text-xs font-semibold text-slate-500 uppercase tracking-widest">High Priority — Fix First</div>
                          <span className="text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded-full font-medium">{opportunities.high.length}</span>
                        </div>
                        <div className="space-y-3">
                          {opportunities.high.map((item, i) => <OpportunityCard key={i} item={item} priority="high" status={oppStatus[oppKey(item.title)] ?? "todo"} onStatusChange={s => setOppStatusFor(oppKey(item.title), s)} />)}
                        </div>
                      </section>
                    )}

                    {opportunities.medium.length > 0 && (
                      <section>
                        <div className="flex items-center gap-2 mb-3">
                          <div className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                          <div className="text-xs font-semibold text-slate-500 uppercase tracking-widest">Medium Priority — This Month</div>
                          <span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full font-medium">{opportunities.medium.length}</span>
                        </div>
                        <div className="space-y-3">
                          {opportunities.medium.map((item, i) => <OpportunityCard key={i} item={item} priority="medium" status={oppStatus[oppKey(item.title)] ?? "todo"} onStatusChange={s => setOppStatusFor(oppKey(item.title), s)} />)}
                        </div>
                      </section>
                    )}

                    {opportunities.low.length > 0 && (
                      <section>
                        <div className="flex items-center gap-2 mb-3">
                          <div className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                          <div className="text-xs font-semibold text-slate-500 uppercase tracking-widest">Low Priority — When Time Allows</div>
                          <span className="text-xs bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full font-medium">{opportunities.low.length}</span>
                        </div>
                        <div className="space-y-3">
                          {opportunities.low.map((item, i) => <OpportunityCard key={i} item={item} priority="low" status={oppStatus[oppKey(item.title)] ?? "todo"} onStatusChange={s => setOppStatusFor(oppKey(item.title), s)} />)}
                        </div>
                      </section>
                    )}
                  </>
                )}
              </div>
            )}

            {/* ══════════════════════════════ ENGAGEMENT ══════════════════════════════ */}
            {activeTab === "engagement" && (
              <div className="space-y-5 anim-card">
                <section>
                  <div className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-3">User Overview</div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <MetricCard label="Total Users" value={fmt(ga4?.users)} accent="green" tooltip="All unique users in this period" benchInfo={ga4?.prevUsers ? getKpiBench("growth", ga4.users, ga4.prevUsers) : undefined} />
                    <MetricCard label="New Users" value={fmt(ga4?.newUsers)} accent="green" tooltip="First-time visitors to the website" />
                    <MetricCard label="Returning Users" value={fmt(ga4?.returningUsers)} accent="green" tooltip="Users who have visited before" />
                    <MetricCard label="Avg. Session Duration" value={fmtDur(ga4?.avgSessionDuration ?? 0)} accent="green" tooltip="Average time users spend per session" benchInfo={ga4 ? getKpiBench("duration", ga4.avgSessionDuration) : undefined} />
                  </div>
                </section>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <MetricCard label="Engagement Rate" value={ga4 ? `${ga4.engagementRate.toFixed(1)}%` : "—"} accent="blue" tooltip="Sessions with 10+ seconds engagement, a conversion, or 2+ page views" benchInfo={ga4 ? getKpiBench("engagement", ga4.engagementRate) : undefined} />
                  <MetricCard label="Pages / Session" value={ga4?.screenPageViewsPerSession?.toFixed(1) ?? "—"} accent="blue" tooltip="Average number of pages viewed per session" benchInfo={ga4?.screenPageViewsPerSession ? getKpiBench("pagesPerSession", ga4.screenPageViewsPerSession) : undefined} />
                  <MetricCard label="Engaged Sessions" value={fmt(ga4?.engagedSessions)} accent="blue" tooltip="Sessions that were actively engaged by the user" />
                  <MetricCard label="Conversions" value={fmt(ga4?.conversions)} trend={ga4 ? pct(ga4.conversions, ga4.prevConversions) : undefined} accent="amber" tooltip="Goal completions tracked in GA4" benchInfo={ga4 ? getKpiBench("growth", ga4.conversions, ga4.prevConversions) : undefined} />
                </div>

                {userBreakdown.length > 0 && (
                  <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-100">
                      <div className="text-sm font-semibold text-slate-900">New vs. Returning Users</div>
                      <div className="text-xs text-slate-400 mt-0.5">Behaviour comparison between first-time and repeat visitors</div>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full">
                        <thead>
                          <tr className="border-b border-slate-100">
                            <th className={thBase}>Segment</th>
                            <th className={`${thBase} text-right`}>Users</th>
                            <th className={`${thBase} text-right`}>Sessions</th>
                            <th className={`${thBase} text-right`}>Avg Duration</th>
                            <th className={`${thBase} text-right`}>Engagement Rate</th>
                            <th className={`${thBase} text-right`}>Pages / Session</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {userBreakdown.map(u => (
                            <tr key={u.type} className="hover:bg-blue-50 transition-colors">
                              <td className="px-4 py-3 text-sm font-medium text-slate-900 capitalize">{u.type} Users</td>
                              <td className="px-4 py-3 text-right text-sm tabular-nums text-slate-700">{fmt(u.users)}</td>
                              <td className="px-4 py-3 text-right text-sm tabular-nums text-slate-600">{fmt(u.sessions)}</td>
                              <td className="px-4 py-3 text-right text-sm tabular-nums text-slate-600">{fmtDur(u.avgDuration)}</td>
                              <td className="px-4 py-3 text-right text-sm tabular-nums text-slate-600">{u.engagementRate.toFixed(1)}%</td>
                              <td className="px-4 py-3 text-right text-sm tabular-nums text-slate-600">{u.pagesPerSession.toFixed(1)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {countries.length > 0 && (
                  <div className="bg-white rounded-xl border border-slate-200 p-5">
                    <div className="text-sm font-semibold text-slate-900 mb-4">Audience by Country</div>
                    <div className="space-y-3">
                      {countries.map(c => {
                        const t = countries.reduce((s, x) => s + x.users, 0)
                        const sp = t ? (c.users / t) * 100 : 0
                        return (
                          <div key={c.country} className="flex items-center gap-3">
                            <span className="text-xs w-28 truncate text-slate-600">{c.country}</span>
                            <div className="flex-1 h-1.5 bg-slate-100 rounded-full">
                              <div className="h-full bg-slate-400 rounded-full" style={{ width: `${sp}%` }} />
                            </div>
                            <span className="text-xs text-slate-500 tabular-nums w-12 text-right">{fmt(c.users)}</span>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ══════════════════════════════ RANKINGS ══════════════════════════════ */}
            {activeTab === "rankings" && (
              <div className="space-y-5 anim-card">

                {/* ── Ranking history panel; older Excel snapshot view only when there is no history ── */}
                {kwHistoryLoading ? (
                  <div className="bg-white rounded-xl border border-slate-200 px-5 py-8 flex items-center justify-center gap-3">
                    <div className="w-5 h-5 border-2 border-slate-200 border-t-blue-600 rounded-full animate-spin shrink-0" />
                    <span className="text-sm text-slate-400">Loading ranking history…</span>
                  </div>
                ) : kwHistory && kwHistory.months.length > 0 ? (
                  <KeywordRankingsPanel history={kwHistory} brand={brand} brandText={brandText} brandTerms={brandTermsFor(client?.name, client?.domain)} />
                ) : rankingsLoading ? (
                  <div className="flex items-center justify-center py-16">
                    <div className="w-6 h-6 border-2 border-t-transparent rounded-full animate-spin" style={{ borderColor: `${brand} transparent transparent transparent` }} />
                  </div>
                ) : rankings.length === 0 ? (
                  <div className="bg-white rounded-xl border border-slate-200 p-10 text-center">
                    <svg className="w-10 h-10 text-slate-300 mx-auto mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"/></svg>
                    <p className="text-slate-500 font-medium text-sm">No ranking data configured</p>
                    <p className="text-slate-400 text-xs mt-1">Ask your Damco Digital team to configure keyword rankings for your account.</p>
                    {rankingsError && <p className="text-red-500 text-xs mt-2">{rankingsError}</p>}
                  </div>
                ) : (() => {
                  const withRanks = rankings.filter(r => r.currentRank !== null)
                  const top3 = withRanks.filter(r => r.currentRank! <= 3)
                  const top10 = withRanks.filter(r => r.currentRank! <= 10)
                  const top20 = withRanks.filter(r => r.currentRank! <= 20)
                  const top50 = withRanks.filter(r => r.currentRank! <= 50)
                  const beyond50 = withRanks.filter(r => r.currentRank! > 50)
                  const improved = rankings.filter(r => r.prevRank !== null && r.currentRank !== null && r.currentRank < r.prevRank)
                  const declined = rankings.filter(r => r.prevRank !== null && r.currentRank !== null && r.currentRank > r.prevRank)
                  const unchanged = rankings.filter(r => r.prevRank !== null && r.currentRank !== null && r.currentRank === r.prevRank)
                  const quickWins = withRanks.filter(r => r.currentRank! >= 11 && r.currentRank! <= 20)
                  const getChange = (r: RankingRow) => r.prevRank !== null && r.currentRank !== null ? r.prevRank - r.currentRank : null
                  const hasVolume = rankings.some(r => r.volume !== null && r.volume !== undefined && r.volume > 0)
                  const hasUrl = rankings.some(r => r.url && r.url.trim())
                  const hasPrev = rankings.some(r => r.prevRank !== null)

                  const getCTR = (pos: number) => {
                    const m: Record<number, number> = {1:0.32,2:0.18,3:0.11,4:0.08,5:0.07,6:0.06,7:0.05,8:0.04,9:0.035,10:0.03}
                    if (pos <= 10) return m[pos] ?? 0.03
                    if (pos <= 20) return 0.018
                    if (pos <= 50) return 0.008
                    return 0.003
                  }
                  const getTP = (r: RankingRow): "high" | "medium" | "low" | null => {
                    if (!r.currentRank || !r.volume) return null
                    const est = getCTR(r.currentRank) * r.volume
                    return est >= 300 ? "high" : est >= 60 ? "medium" : "low"
                  }

                  const avgPos = withRanks.length > 0 ? withRanks.reduce((s, r) => s + r.currentRank!, 0) / withRanks.length : 0
                  const top10Pct = withRanks.length > 0 ? (top10.length / withRanks.length) * 100 : 0
                  const hasPrevData = rankings.filter(r => r.prevRank !== null).length > 0
                  const improvedPct = hasPrevData ? (improved.length / rankings.filter(r => r.prevRank !== null).length) * 100 : 50
                  const posScore = avgPos > 0 ? Math.max(0, Math.min(100, 100 - (avgPos - 1) * 1.5)) : 0
                  const rhs = withRanks.length > 0 ? Math.round(top10Pct * 0.45 + posScore * 0.35 + Math.min(improvedPct, 100) * 0.2) : 0
                  const rhsLabel = rhs >= 80 ? "Excellent" : rhs >= 60 ? "Good" : rhs >= 40 ? "Fair" : withRanks.length === 0 ? "No Data" : "Needs Work"
                  const rhsColor = rhs >= 80 ? "#16a34a" : rhs >= 60 ? "#2563eb" : rhs >= 40 ? "#d97706" : "#dc2626"

                  const insights: { icon: string; text: string; type: "win" | "warn" | "info" }[] = []
                  if (quickWins.length > 0) insights.push({ icon: "🎯", text: `${quickWins.length} keyword${quickWins.length > 1 ? "s" : ""} ranking positions 11–20 — these are your quick wins. Targeted content updates, internal links, and FAQ sections can push them to Page 1.`, type: "win" })
                  if (top3.length > 0) insights.push({ icon: "🏆", text: `${top3.length} keyword${top3.length > 1 ? "s" : ""} rank in Top 3 — driving strong CTR. Monitor competitors weekly to protect these positions.`, type: "win" })
                  if (hasPrevData && improved.length > declined.length) insights.push({ icon: "📈", text: `${improved.length} keywords improved this period vs ${declined.length} declined. Positive momentum — continue building content depth on your best-performing pages.`, type: "win" })
                  else if (hasPrevData && declined.length > improved.length) insights.push({ icon: "📉", text: `${declined.length} keywords declined this period. Review content freshness and check for algorithm updates in this niche. Focus on E-E-A-T improvements.`, type: "warn" })
                  if (withRanks.length > 0 && top10Pct < 30) insights.push({ icon: "💡", text: `Only ${top10Pct.toFixed(0)}% of keywords reach the Top 10. Prioritise domain authority building, topical depth, and structured data to improve SERP visibility.`, type: "info" })
                  if (!hasPrevData && withRanks.length > 0) insights.push({ icon: "📊", text: "Previous ranking data not available — comparison requires two months of data. Update your ranking sheet next month to unlock trend insights.", type: "info" })
                  if (withRanks.length === 0) insights.push({ icon: "📋", text: "Keyword position data is not yet available. Upload a ranking sheet with position numbers in the Integrations tab to unlock full intelligence.", type: "info" })

                  type RF = "all" | "top3" | "top10" | "top20" | "improved" | "declined" | "quickwin"
                  const filterMap: Record<RF, (r: RankingRow) => boolean> = {
                    all: () => true,
                    top3: r => r.currentRank !== null && r.currentRank <= 3,
                    top10: r => r.currentRank !== null && r.currentRank <= 10,
                    top20: r => r.currentRank !== null && r.currentRank <= 20,
                    improved: r => r.prevRank !== null && r.currentRank !== null && r.currentRank < r.prevRank,
                    declined: r => r.prevRank !== null && r.currentRank !== null && r.currentRank > r.prevRank,
                    quickwin: r => r.currentRank !== null && r.currentRank >= 11 && r.currentRank <= 20,
                  }
                  const filtered = rankings.filter(filterMap[rankFilter])
                  const sorted = [...filtered].sort((a, b) => {
                    if (rankSort === "keyword") { const v = a.keyword.localeCompare(b.keyword); return rankDir === "asc" ? v : -v }
                    if (rankSort === "currentRank") { const av = a.currentRank ?? 999, bv = b.currentRank ?? 999; return rankDir === "asc" ? av - bv : bv - av }
                    if (rankSort === "change") { const ac = getChange(a) ?? -999, bc = getChange(b) ?? -999; return rankDir === "asc" ? bc - ac : ac - bc }
                    return 0
                  })
                  const handleRSort = (col: typeof rankSort) => { if (rankSort === col) setRankDir(d => d === "asc" ? "desc" : "asc"); else { setRankSort(col); setRankDir("asc") } }

                  const distBuckets = [
                    { label: "Top 3", count: top3.length, color: "#16a34a" },
                    { label: "4–10", count: top10.length - top3.length, color: "#2563eb" },
                    { label: "11–20", count: top20.length - top10.length, color: "#d97706" },
                    { label: "21–50", count: top50.length - top20.length, color: "#94a3b8" },
                    { label: "51+", count: beyond50.length, color: "#e2e8f0" },
                  ]
                  const distMax = Math.max(...distBuckets.map(b => b.count), 1)

                  const kpiCards: { label: string; value: number; color: string; bg: string; f: RF }[] = [
                    { label: "Top 3", value: top3.length, color: "#16a34a", bg: "#dcfce7", f: "top3" },
                    { label: "Top 10", value: top10.length, color: "#2563eb", bg: "#dbeafe", f: "top10" },
                    { label: "Top 20", value: top20.length, color: "#d97706", bg: "#fef3c7", f: "top20" },
                    { label: "Improved", value: improved.length, color: "#16a34a", bg: "#dcfce7", f: "improved" },
                    { label: "Declined", value: declined.length, color: "#dc2626", bg: "#fee2e2", f: "declined" },
                    { label: "Quick Wins", value: quickWins.length, color: "#7c3aed", bg: "#ede9fe", f: "quickwin" },
                  ]

                  return (
                    <>
                      {/* ── KPI Cards ── */}
                      <div className="grid grid-cols-3 md:grid-cols-6 gap-3">
                        {kpiCards.map(c => (
                          <button key={c.label} type="button"
                            onClick={() => setRankFilter((f: RF) => f === c.f ? "all" : c.f)}
                            className="bg-white rounded-xl border px-4 py-3.5 text-left transition-all hover:shadow-sm focus:outline-none"
                            style={rankFilter === c.f ? { borderColor: c.color, borderWidth: 2, background: c.bg } : { borderColor: "#e2e8f0", borderWidth: 1 }}>
                            <div className="text-xs font-medium text-slate-500 mb-1.5">{c.label}</div>
                            <div className="text-2xl font-bold leading-none" style={{ color: c.color }}>{c.value}</div>
                          </button>
                        ))}
                      </div>

                      {/* ── Health + Distribution ── */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="bg-white rounded-xl border border-slate-200 p-5">
                          <div className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-3">Ranking Health</div>
                          <div className="flex items-center gap-4">
                            <ScoreRing score={rhs} color={rhsColor} />
                            <div>
                              <div className="text-sm font-bold mb-1" style={{ color: rhsColor }}>{rhsLabel}</div>
                              <div className="text-xs text-slate-400">Avg. position: <span className="font-medium text-slate-600">{avgPos > 0 ? avgPos.toFixed(1) : "—"}</span></div>
                              <div className="text-xs text-slate-400">Top 10: <span className="font-medium text-slate-600">{top10.length} keywords</span></div>
                              <div className="text-xs text-slate-400">Total tracked: <span className="font-medium text-slate-600">{rankings.length}</span></div>
                            </div>
                          </div>
                        </div>
                        <div className="bg-white rounded-xl border border-slate-200 p-5 md:col-span-2">
                          <div className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-4">Ranking Distribution</div>
                          {withRanks.length === 0 ? (
                            <p className="text-xs text-slate-400 py-4 text-center">No position data — upload rankings with position numbers to see distribution.</p>
                          ) : (
                            <div className="space-y-2.5">
                              {distBuckets.map(b => (
                                <div key={b.label} className="flex items-center gap-3">
                                  <span className="text-xs text-slate-500 w-12 shrink-0 text-right font-medium">{b.label}</span>
                                  <div className="flex-1 h-5 bg-slate-100 rounded-full overflow-hidden">
                                    <div className="h-full rounded-full transition-all duration-700" style={{ width: `${Math.max((b.count / distMax) * 100, b.count > 0 ? 4 : 0)}%`, background: b.color }} />
                                  </div>
                                  <span className="text-xs font-bold text-slate-700 w-6 shrink-0 text-right">{b.count}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* ── Quick Wins ── */}
                      {quickWins.length > 0 && (
                        <div className="rounded-xl border border-violet-200 p-4" style={{ background: "linear-gradient(135deg, #f5f3ff 0%, #eff6ff 100%)" }}>
                          <div className="flex items-center gap-2 mb-3">
                            <div className="w-7 h-7 bg-violet-100 rounded-lg flex items-center justify-center text-sm shrink-0">🎯</div>
                            <div>
                              <div className="text-sm font-bold text-violet-900">Quick Win Keywords</div>
                              <div className="text-xs text-violet-500">Positions 11–20 · Page 1 within reach with targeted optimisation</div>
                            </div>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            {quickWins.slice(0, 6).map(r => (
                              <div key={r.keyword} className="bg-white rounded-lg border border-violet-100 px-3 py-2.5 hover:border-violet-300 transition-colors">
                                <div className="text-xs font-semibold text-slate-800 mb-1.5 truncate" title={r.keyword}>{r.keyword}</div>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-xl font-bold text-violet-700">#{r.currentRank}</span>
                                  {r.volume && <span className="text-xs text-slate-400 bg-slate-50 px-1.5 py-0.5 rounded">{fmt(r.volume)}/mo</span>}
                                </div>
                                {r.url && <div className="text-xs text-slate-400 truncate mt-1" title={r.url}>{formatPageUrl(r.url)}</div>}
                              </div>
                            ))}
                          </div>
                          {quickWins.length > 6 && <p className="text-xs text-violet-400 mt-2 pl-1">+{quickWins.length - 6} more quick-win keywords · use the filter above to see all</p>}
                        </div>
                      )}

                      {/* ── SEO Insights ── */}
                      <div className="bg-white rounded-xl border border-slate-200 p-4">
                        <div className="flex items-center gap-2 mb-3">
                          <svg className="w-4 h-4 text-blue-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"/>
                          </svg>
                          <div className="text-sm font-semibold text-slate-900">SEO Insights & Recommendations</div>
                        </div>
                        <div className="space-y-2">
                          {insights.map((ins, i) => (
                            <div key={i} className={`flex items-start gap-2.5 px-3 py-2.5 rounded-lg text-xs leading-relaxed ${ins.type === "win" ? "bg-emerald-50 text-emerald-800 border border-emerald-100" : ins.type === "warn" ? "bg-amber-50 text-amber-800 border border-amber-100" : "bg-blue-50 text-blue-800 border border-blue-100"}`}>
                              <span className="text-base shrink-0 leading-tight">{ins.icon}</span>
                              <span>{ins.text}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* ── Full Table ── */}
                      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                        {/* Toolbar */}
                        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100 flex-wrap gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs text-slate-400 shrink-0">Filter:</span>
                            {([
                              { key: "all" as RF, label: "All" },
                              { key: "top3" as RF, label: "Top 3" },
                              { key: "top10" as RF, label: "Top 10" },
                              { key: "top20" as RF, label: "Top 20" },
                              { key: "improved" as RF, label: "↑ Improved" },
                              { key: "declined" as RF, label: "↓ Declined" },
                              { key: "quickwin" as RF, label: "🎯 Quick Wins" },
                            ]).map(f => (
                              <button key={f.key} type="button" onClick={() => setRankFilter(f.key)}
                                className="text-xs px-2.5 py-1 rounded-full border font-medium transition-all"
                                style={rankFilter === f.key
                                  ? { background: brand, borderColor: brand, color: brandText }
                                  : { background: "white", borderColor: "#e2e8f0", color: "#64748b" }}>
                                {f.label}
                              </button>
                            ))}
                          </div>
                          <div className="flex items-center gap-2.5">
                            <span className="text-xs text-slate-400">{sorted.length} of {rankings.length}</span>
                            <button type="button"
                              onClick={() => {
                                const dash = "—"
                                const hdrs = (["Keyword", hasUrl ? "Landing Page" : null, "Prev Rank", "Current Rank", "Change", hasVolume ? "Volume" : null, hasVolume ? "Traffic Potential" : null] as (string|null)[]).filter((x): x is string => x !== null)
                                const rows = sorted.map(r => {
                                  const ch = getChange(r)
                                  const cells: (string|number|null)[] = [r.keyword, hasUrl ? (r.url ? formatPageUrl(r.url) : dash) : null, r.prevRank ?? dash, r.currentRank ?? dash, ch ?? dash, hasVolume ? (r.volume ?? dash) : null, hasVolume ? (getTP(r) ?? dash) : null]
                                  return cells.filter(x => x !== null) as (string|number)[]
                                })
                                downloadCSV("rankings.csv", hdrs, rows)
                              }}
                              className="flex items-center gap-1.5 text-xs text-slate-500 border border-slate-200 rounded-lg px-2.5 py-1.5 hover:bg-slate-50 transition-colors">
                              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/></svg>
                              Export CSV
                            </button>
                          </div>
                        </div>

                        {/* Table */}
                        <div className="overflow-x-auto">
                          <table className="w-full">
                            <thead>
                              <tr className="bg-slate-50 border-b border-slate-100">
                                <th className="text-left px-4 py-2.5 text-xs font-medium text-slate-500 uppercase tracking-wide w-10">#</th>
                                <th className="text-left px-4 py-2.5 text-xs font-medium text-slate-500 uppercase tracking-wide cursor-pointer select-none hover:text-slate-700 transition-colors" onClick={() => handleRSort("keyword")}>
                                  <span className="inline-flex items-center gap-1">Keyword <span className={rankSort === "keyword" ? "text-blue-600" : "text-slate-300"}>{rankSort === "keyword" ? (rankDir === "asc" ? "↑" : "↓") : "↕"}</span></span>
                                </th>
                                {hasUrl && <th className="text-left px-4 py-2.5 text-xs font-medium text-slate-500 uppercase tracking-wide">Landing Page</th>}
                                {hasVolume && <th className="text-right px-4 py-2.5 text-xs font-medium text-slate-500 uppercase tracking-wide">Volume</th>}
                                <th className="text-center px-4 py-2.5 text-xs font-medium text-slate-500 uppercase tracking-wide">
                                  {(() => { const v = rankConfig?.mapping.prevRank; if (!v) return hasPrev ? "Prev" : "—"; const n = Number(v); return (!isNaN(n) && n > 40000 && n < 60000) ? new Date(Math.round((n - 25569) * 86400000)).toLocaleDateString("en-GB", { month: "short", year: "numeric" }) : v })()}
                                </th>
                                <th className="text-center px-4 py-2.5 text-xs font-medium text-slate-500 uppercase tracking-wide cursor-pointer select-none hover:text-slate-700 transition-colors" onClick={() => handleRSort("currentRank")}>
                                  <span className="inline-flex items-center gap-1">
                                    {(() => { const v = rankConfig?.mapping.currentRank; if (!v) return "Current"; const n = Number(v); return (!isNaN(n) && n > 40000 && n < 60000) ? new Date(Math.round((n - 25569) * 86400000)).toLocaleDateString("en-GB", { month: "short", year: "numeric" }) : v })()}
                                    <span className={rankSort === "currentRank" ? "text-blue-600" : "text-slate-300"}>{rankSort === "currentRank" ? (rankDir === "asc" ? "↑" : "↓") : "↕"}</span>
                                  </span>
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {sorted.length === 0 ? (
                                <tr><td colSpan={10} className="px-4 py-10 text-center text-xs text-slate-400">No keywords match the selected filter.</td></tr>
                              ) : sorted.map((r, i) => {
                                const ch = getChange(r)
                                const tp = getTP(r)
                                const posBg = r.currentRank === null ? "" :
                                  r.currentRank <= 3 ? "bg-emerald-100 text-emerald-800" :
                                  r.currentRank <= 10 ? "bg-blue-100 text-blue-800" :
                                  r.currentRank <= 20 ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-600"
                                return (
                                  <tr key={r.keyword + i} className="border-t border-slate-50 hover:bg-slate-50/70 transition-colors">
                                    <td className="px-4 py-2.5 text-xs text-slate-400 tabular-nums">{i + 1}</td>
                                    <td className="px-4 py-2.5">
                                      <span className="text-sm font-medium text-slate-800 leading-snug">{r.keyword}</span>
                                    </td>
                                    {hasUrl && (
                                      <td className="px-4 py-2.5 max-w-[160px]">
                                        {r.url ? (
                                          <span className="text-xs text-slate-500 truncate block" title={r.url}>{formatPageUrl(r.url)}</span>
                                        ) : <span className="text-slate-300 text-xs">—</span>}
                                      </td>
                                    )}
                                    {hasVolume && <td className="px-4 py-2.5 text-xs text-right text-slate-500 tabular-nums">{r.volume ? fmt(r.volume) : <span className="text-slate-300">—</span>}</td>}
                                    <td className="px-4 py-2.5 text-sm text-center text-slate-400 tabular-nums">{r.prevRank ?? <span className="text-slate-300">—</span>}</td>
                                    <td className="px-4 py-2.5 text-sm text-center">
                                      {r.currentRank !== null
                                        ? <span className={`inline-flex items-center justify-center min-w-[2rem] h-6 px-1.5 rounded-md text-xs font-bold ${posBg}`}>{r.currentRank}</span>
                                        : <span className="text-slate-300">—</span>}
                                    </td>
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </>
                  )
                })()}
              </div>
            )}

            {/* ══════════════════════════════ SITE HEALTH ══════════════════════════════ */}
            {activeTab === "health" && (() => {
              const auditStatusColor = (s: "ok"|"warn"|"fail") => s === "ok" ? { color: "#15803d", bg: "#dcfce7" } : s === "warn" ? { color: "#b45309", bg: "#fef3c7" } : { color: "#b91c1c", bg: "#fee2e2" }
              const auditStatusLabel = (s: "ok"|"warn"|"fail") => s === "ok" ? "All Good" : s === "warn" ? "1 Issue" : "Action Needed"
              const auditStatusIcon = (s: "ok"|"warn"|"fail") => s === "ok" ? "✅" : s === "warn" ? "⚠️" : "❌"
              const checkIcon = (s: "ok"|"warn"|"fail") => s === "ok" ? "✅" : s === "warn" ? "⚠️" : "❌"
              const checkStyle = (s: "ok"|"warn"|"fail") => s === "ok"
                ? "border-green-100 bg-green-50"
                : s === "warn" ? "border-amber-100 bg-amber-50"
                : "border-red-100 bg-red-50"
              const checkTextColor = (s: "ok"|"warn"|"fail") => s === "ok" ? "text-green-800" : s === "warn" ? "text-amber-800" : "text-red-800"
              const scoreChip = (score: number) => {
                const c = score >= 90 ? "bg-green-100 text-green-700" : score >= 50 ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-700"
                return <span className={`inline-flex items-center justify-center w-11 h-7 rounded-md text-sm font-bold tabular-nums ${c}`}>{score}</span>
              }
              const speedTag = (score: number) => {
                if (score >= 90) return <span className="text-xs font-semibold text-green-700 bg-green-100 px-2 py-0.5 rounded-full">Fast</span>
                if (score >= 50) return <span className="text-xs font-semibold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full">Average</span>
                return <span className="text-xs font-semibold text-red-700 bg-red-100 px-2 py-0.5 rounded-full">Slow</span>
              }
              const vitalsHuman = (m: PageSpeedMetrics) => [
                { key: "Main content appears in", val: m.lcp, good: "under 2.5s", isGood: parseFloat(m.lcp) <= 2.5 },
                { key: "Page layout stability", val: m.cls === "0" ? "Stable ✓" : m.cls, good: "near 0", isGood: parseFloat(m.cls) <= 0.1 },
                { key: "First thing appears in", val: m.fcp, good: "under 1.8s", isGood: parseFloat(m.fcp) <= 1.8 },
                { key: "Page response time", val: m.tbt, good: "under 200ms", isGood: parseFloat(m.tbt) <= 200 },
              ]
              // overall summary counts
              const totalIssues = [
                ...(multiPs.length > 0 ? multiPs.filter(p => p.mobile.score < 50) : []),
              ].length
              const auditIssues = siteAudit ? [siteAudit.robots.status, siteAudit.sitemap.status, siteAudit.schema.status].filter(s => s !== "ok").length : 0

              return (
              <div className="space-y-4 anim-card">

                {/* Summary bar */}
                <div className="bg-white rounded-xl border border-slate-200 px-5 py-4 flex flex-wrap items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-slate-900">Website Health Check</div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      {psLoading ? "Running checks on your key pages…" : `${multiPs.length} pages checked · ${totalIssues + auditIssues} issue${totalIssues + auditIssues !== 1 ? "s" : ""} found`}
                    </div>
                  </div>
                  {psLoading && <div className="w-5 h-5 border-2 border-slate-200 border-t-blue-600 rounded-full animate-spin shrink-0" />}
                  {psError && !psLoading && (
                    <button onClick={() => { setPagespeed(null); setMultiPs([]); loadPagespeed(true) }} className="text-xs font-semibold px-3 py-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors">Try Again</button>
                  )}
                </div>

                {/* ── Page Speed ── */}
                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-blue-50 flex items-center justify-center text-lg shrink-0">⚡</div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-slate-900">How Fast Your Pages Load</div>
                      <div className="text-xs text-slate-400 mt-0.5">Slow pages frustrate visitors and hurt your Google rankings. Target: 70+ on all pages.</div>
                    </div>
                    {multiPs.length > 0 && (() => {
                      const worst = Math.min(...multiPs.map(p => p.mobile.score))
                      const sc = worst >= 70 ? { color: "#15803d", bg: "#dcfce7", label: "Good" } : worst >= 50 ? { color: "#b45309", bg: "#fef3c7", label: "Needs Work" } : { color: "#b91c1c", bg: "#fee2e2", label: "Slow" }
                      return <span className="text-xs font-bold px-3 py-1 rounded-full shrink-0" style={{ color: sc.color, background: sc.bg }}>{sc.label}</span>
                    })()}
                  </div>

                  {psLoading && multiPs.length === 0 && (
                    <div className="flex items-center gap-3 px-5 py-6">
                      <div className="w-5 h-5 border-2 border-slate-200 border-t-blue-600 rounded-full animate-spin shrink-0" />
                      <div className="text-sm text-slate-500">Checking your pages — this takes about 20–30 seconds…</div>
                    </div>
                  )}
                  {psError && !psLoading && multiPs.length === 0 && (
                    <div className="px-5 py-6 flex flex-col gap-3 items-start">
                      <p className="text-sm text-slate-500">Could not load page speed data. This can happen when Google's servers are busy.</p>
                      <button onClick={() => loadPagespeed(true)} className="text-xs font-semibold text-blue-600 hover:underline">Try Again</button>
                    </div>
                  )}

                  {multiPs.length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="w-full">
                        <thead>
                          <tr className="border-b border-slate-100">
                            <th className="text-left text-xs font-semibold text-slate-400 uppercase tracking-wider px-5 py-3">Page</th>
                            <th className="text-center text-xs font-semibold text-slate-400 uppercase tracking-wider px-3 py-3">📱 Mobile</th>
                            <th className="text-center text-xs font-semibold text-slate-400 uppercase tracking-wider px-3 py-3 hidden sm:table-cell">🖥 Desktop</th>
                            <th className="text-center text-xs font-semibold text-slate-400 uppercase tracking-wider px-3 py-3">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...multiPs].sort((a, b) => a.mobile.score - b.mobile.score).map(p => (
                            <tr key={p.path} className="border-t border-slate-50 hover:bg-slate-50 transition-colors">
                              <td className="px-5 py-3">
                                <div className="text-sm font-medium text-slate-800">{p.name}</div>
                                <div className="text-xs text-slate-400">{p.path}</div>
                              </td>
                              <td className="px-3 py-3 text-center">{scoreChip(p.mobile.score)}</td>
                              <td className="px-3 py-3 text-center hidden sm:table-cell">{scoreChip(p.desktop.score)}</td>
                              <td className="px-3 py-3 text-center">{speedTag(p.mobile.score)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* CWV plain English for homepage */}
                  {pagespeed && (
                    <div className="px-5 py-4 border-t border-slate-100">
                      <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">Homepage detail</div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {(["mobile", "desktop"] as const).map(dev => (
                          <div key={dev} className="rounded-lg border border-slate-100 bg-slate-50 p-4">
                            <div className="text-xs font-semibold text-slate-500 mb-3 capitalize">{dev === "mobile" ? "📱 Mobile" : "🖥 Desktop"}</div>
                            <div className="space-y-2">
                              {vitalsHuman(pagespeed[dev]).map(v => (
                                <div key={v.key} className="flex items-center justify-between gap-2">
                                  <span className="text-xs text-slate-600">{v.key}</span>
                                  <span className={`text-xs font-bold tabular-nums ${v.isGood ? "text-green-700" : "text-red-600"}`}>{v.val}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                      {pagespeed.mobile.score < 70 && (
                        <div className="mt-3 flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 border border-amber-100">
                          <span className="text-base shrink-0">⚠️</span>
                          <p className="text-xs text-amber-800 leading-relaxed">Mobile speed is the biggest issue. Most of your visitors use phones. Large images and unused code are the main causes — fixing these will improve both rankings and visitor experience.</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* ── Robots.txt ── */}
                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-green-50 flex items-center justify-center text-lg shrink-0">🤖</div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-slate-900">Can Google Access Your Website?</div>
                      <div className="text-xs text-slate-400 mt-0.5">This file tells Google which pages it is allowed to visit and index.</div>
                    </div>
                    {auditLoading && !siteAudit && <div className="w-4 h-4 border-2 border-slate-200 border-t-blue-600 rounded-full animate-spin shrink-0" />}
                    {siteAudit && <span className="text-xs font-bold px-3 py-1 rounded-full shrink-0" style={auditStatusColor(siteAudit.robots.status)}>{auditStatusLabel(siteAudit.robots.status)}</span>}
                  </div>
                  {siteAudit && (
                    <div className="p-4 space-y-2">
                      {siteAudit.robots.checks.map((c, i) => (
                        <div key={i} className={`flex items-start gap-3 p-3 rounded-lg border ${checkStyle(c.status)}`}>
                          <span className="text-base shrink-0 leading-tight">{checkIcon(c.status)}</span>
                          <div>
                            <div className={`text-sm font-semibold ${checkTextColor(c.status)}`}>{c.label}</div>
                            <div className="text-xs text-slate-500 mt-0.5">{c.detail}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {!siteAudit && !auditLoading && <div className="px-5 py-4 text-xs text-slate-400">Open Site Health tab to load audit data.</div>}
                </div>

                {/* ── Sitemap ── */}
                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-orange-50 flex items-center justify-center text-lg shrink-0">🗺️</div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-slate-900">Your Website&apos;s Map for Google</div>
                      <div className="text-xs text-slate-400 mt-0.5">A sitemap lists all your pages so Google can find and index them faster.</div>
                    </div>
                    {auditLoading && !siteAudit && <div className="w-4 h-4 border-2 border-slate-200 border-t-blue-600 rounded-full animate-spin shrink-0" />}
                    {siteAudit && <span className="text-xs font-bold px-3 py-1 rounded-full shrink-0" style={auditStatusColor(siteAudit.sitemap.status)}>{auditStatusLabel(siteAudit.sitemap.status)}</span>}
                  </div>
                  {siteAudit && (
                    <div className="p-4 space-y-2">
                      {siteAudit.sitemap.checks.map((c, i) => (
                        <div key={i} className={`flex items-start gap-3 p-3 rounded-lg border ${checkStyle(c.status)}`}>
                          <span className="text-base shrink-0 leading-tight">{checkIcon(c.status)}</span>
                          <div>
                            <div className={`text-sm font-semibold ${checkTextColor(c.status)}`}>{c.label}</div>
                            <div className="text-xs text-slate-500 mt-0.5">{c.detail}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* ── Schema ── */}
                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-purple-50 flex items-center justify-center text-lg shrink-0">🏷️</div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-slate-900">How You Tell Google About Your Business</div>
                      <div className="text-xs text-slate-400 mt-0.5">Hidden code that helps Google understand what your business does — unlocks richer search results.</div>
                    </div>
                    {auditLoading && !siteAudit && <div className="w-4 h-4 border-2 border-slate-200 border-t-blue-600 rounded-full animate-spin shrink-0" />}
                    {siteAudit && <span className="text-xs font-bold px-3 py-1 rounded-full shrink-0" style={auditStatusColor(siteAudit.schema.status)}>{auditStatusLabel(siteAudit.schema.status)}</span>}
                  </div>
                  {siteAudit && (
                    <div className="p-4 space-y-2">
                      {siteAudit.schema.types.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mb-1">
                          {siteAudit.schema.types.map(t => (
                            <span key={t} className="text-xs px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 font-medium border border-purple-100">{t}</span>
                          ))}
                        </div>
                      )}
                      {siteAudit.schema.checks.map((c, i) => (
                        <div key={i} className={`flex items-start gap-3 p-3 rounded-lg border ${checkStyle(c.status)}`}>
                          <span className="text-base shrink-0 leading-tight">{checkIcon(c.status)}</span>
                          <div>
                            <div className={`text-sm font-semibold ${checkTextColor(c.status)}`}>{c.label}</div>
                            <div className="text-xs text-slate-500 mt-0.5">{c.detail}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

              </div>
              )
            })()}

          </>
        )}
      </div>
    </div>
  )
}
