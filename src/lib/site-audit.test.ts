import { describe, expect, it } from "vitest"
import { calculateTechnicalSeoScore, getSitemapCandidates, isSiteWideCrawlBlocked } from "./site-audit"

describe("isSiteWideCrawlBlocked", () => {
  it("detects a wildcard rule that blocks the whole site", () => {
    expect(isSiteWideCrawlBlocked("User-agent: *\nDisallow: /")).toBe(true)
  })

  it("does not mistake a later agent's rule for the wildcard rule", () => {
    expect(isSiteWideCrawlBlocked("User-agent: *\nAllow: /\n\nUser-agent: PrivateBot\nDisallow: /")).toBe(false)
  })

  it("ignores rules that block only selected paths", () => {
    expect(isSiteWideCrawlBlocked("User-agent: *\nDisallow: /admin/")).toBe(false)
  })
})

describe("getSitemapCandidates", () => {
  it("uses same-origin sitemap URLs from robots.txt before common locations", () => {
    expect(getSitemapCandidates(
      "https://example.com",
      "User-agent: *\nSitemap: https://example.com/custom-sitemap.xml\nSitemap: https://cdn.example.net/sitemap.xml",
    )).toEqual([
      "https://example.com/custom-sitemap.xml",
      "https://example.com/sitemap.xml",
      "https://example.com/sitemap_index.xml",
      "https://example.com/sitemap-index.xml",
    ])
  })

  it("deduplicates equivalent sitemap URLs", () => {
    expect(getSitemapCandidates("https://example.com", "Sitemap: /sitemap.xml")).toEqual([
      "https://example.com/sitemap.xml",
      "https://example.com/sitemap_index.xml",
      "https://example.com/sitemap-index.xml",
    ])
  })
})

describe("calculateTechnicalSeoScore", () => {
  it("does not penalize informational checks that are not technical requirements", () => {
    expect(calculateTechnicalSeoScore([
      { label: "Robots.txt is optional", detail: "", status: "info" },
      { label: "No structured data", detail: "", status: "info" },
      { label: "Sitemap is readable", detail: "", status: "ok" },
    ])).toEqual({ score: 100, passed: 1, assessed: 1 })
  })

  it("returns no score when the audit could not verify any technical requirements", () => {
    expect(calculateTechnicalSeoScore([
      { label: "Could not verify homepage", detail: "", status: "info" },
    ])).toEqual({ score: null, passed: 0, assessed: 0 })
  })

  it("scores actionable warnings and failures", () => {
    expect(calculateTechnicalSeoScore([
      { label: "Crawlable", detail: "", status: "ok" },
      { label: "Sitemap format", detail: "", status: "warn" },
      { label: "Entire site blocked", detail: "", status: "fail" },
    ])).toEqual({ score: 50, passed: 1, assessed: 3 })
  })
})
