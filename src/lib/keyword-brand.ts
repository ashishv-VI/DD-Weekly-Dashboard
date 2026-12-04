/**
 * Brand vs non-brand keyword classification for the rankings panel.
 *
 * 1. If the keyword's group (sheet tab) is named like "Brand" or "Non-Brand", that wins.
 * 2. Otherwise a keyword is "brand" when it contains the client's brand name, compared
 *    without spaces, hyphens or case — so "e-sprinto g1 price", "esprinto roamy" and
 *    "e sprinto scooter" all match the brand "E-sprinto".
 */

export type KeywordType = "brand" | "nonbrand"

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "")

/** "Brand" → brand, "Non-Brand" / "non brand" / "NonBrand" → nonbrand, anything else → null. */
export function segmentKeywordType(segment: string | null | undefined): KeywordType | null {
  if (!segment) return null
  if (/non[\s_-]*brand/i.test(segment)) return "nonbrand"
  if (/brand/i.test(segment)) return "brand"
  return null
}

/** Brand terms from the client's name and website domain, e.g. ("E-sprinto", "https://www.esprinto.in/") → ["esprinto"]. */
export function brandTermsFor(name: string | null | undefined, domain: string | null | undefined): string[] {
  const terms = new Set<string>()
  const fromName = squash(name ?? "")
  if (fromName.length >= 4) terms.add(fromName)
  const host = (domain ?? "").replace(/^[a-z]+:\/\//i, "").replace(/^www\./i, "").split(/[/.:?#]/)[0] ?? ""
  const fromDomain = squash(host)
  if (fromDomain.length >= 4) terms.add(fromDomain)
  return [...terms]
}

/**
 * Brand when the sheet tab says Brand, or when the keyword contains the brand name
 * (a search with your brand name in it is a brand search, even if it sits in a Non-Brand tab).
 * Otherwise Non-Brand.
 */
export function classifyKeyword(keyword: string, segment: string | null | undefined, brandTerms: string[]): KeywordType {
  if (segmentKeywordType(segment) === "brand") return "brand"
  const kw = squash(keyword)
  return brandTerms.some(t => kw.includes(t)) ? "brand" : "nonbrand"
}
