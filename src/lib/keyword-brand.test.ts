import { describe, it, expect } from "vitest"
import { brandTermsFor, classifyKeyword, segmentKeywordType } from "./keyword-brand"

describe("segmentKeywordType", () => {
  it("reads sheet tab names", () => {
    expect(segmentKeywordType("Brand")).toBe("brand")
    expect(segmentKeywordType("Brand Keywords")).toBe("brand")
    expect(segmentKeywordType("Non-Brand")).toBe("nonbrand")
    expect(segmentKeywordType("non brand")).toBe("nonbrand")
    expect(segmentKeywordType("NonBrand")).toBe("nonbrand")
    expect(segmentKeywordType("Sheet1")).toBeNull()
    expect(segmentKeywordType(null)).toBeNull()
  })
})

describe("brandTermsFor", () => {
  it("uses the client name and domain", () => {
    expect(brandTermsFor("E-sprinto", "https://www.esprinto.in/")).toEqual(["esprinto"])
    expect(brandTermsFor("Koda Cars", "kodacars.com")).toEqual(["kodacars"])
    expect(brandTermsFor("Imago Photography", "https://imagophoto.co.uk")).toEqual(["imagophotography", "imagophoto"])
  })
  it("skips terms that are too short to be safe", () => {
    expect(brandTermsFor("AB", "ab.com")).toEqual([])
  })
})

describe("classifyKeyword", () => {
  const terms = ["esprinto"]
  it("uses the Brand tab, and the brand name even inside a Non-Brand tab", () => {
    expect(classifyKeyword("g1 scooter", "Brand", terms)).toBe("brand")
    expect(classifyKeyword("e sprinto g1", "Non-Brand", terms)).toBe("brand")
    expect(classifyKeyword("electric scooter cost per km", "Non-Brand", terms)).toBe("nonbrand")
  })
  it("falls back to the brand name in the keyword", () => {
    expect(classifyKeyword("e-sprinto g1 electric scooter price", null, terms)).toBe("brand")
    expect(classifyKeyword("esprinto roamy", "Sheet1", terms)).toBe("brand")
    expect(classifyKeyword("e sprinto scooter", null, terms)).toBe("brand")
    expect(classifyKeyword("high speed electric scooter", null, terms)).toBe("nonbrand")
  })
})
