import { describe, it, expect } from "vitest"
import { gscHost, pickGSCSiteUrl } from "./gsc"

describe("gscHost", () => {
  it("normalises URL-prefix and Domain properties", () => {
    expect(gscHost("https://www.imagophotography.co.uk/")).toBe("imagophotography.co.uk")
    expect(gscHost("https://imagophotography.co.uk/")).toBe("imagophotography.co.uk")
    expect(gscHost("sc-domain:imagophotography.co.uk")).toBe("imagophotography.co.uk")
  })
})

describe("pickGSCSiteUrl", () => {
  it("keeps an exact match", () => {
    expect(pickGSCSiteUrl("https://www.esprinto.in/", ["https://www.esprinto.in/", "sc-domain:esprinto.in"]))
      .toBe("https://www.esprinto.in/")
  })
  it("fixes a www mismatch", () => {
    expect(pickGSCSiteUrl("https://imagophotography.co.uk/", ["https://www.imagophotography.co.uk/", "https://www.esprinto.in/"]))
      .toBe("https://www.imagophotography.co.uk/")
  })
  it("prefers the Domain property", () => {
    expect(pickGSCSiteUrl("https://imagophotography.co.uk/", ["https://www.imagophotography.co.uk/", "sc-domain:imagophotography.co.uk"]))
      .toBe("sc-domain:imagophotography.co.uk")
  })
  it("prefers the https root over http or sub-paths", () => {
    expect(pickGSCSiteUrl("imagophotography.co.uk", ["https://www.imagophotography.co.uk/blog/", "http://www.imagophotography.co.uk/", "https://www.imagophotography.co.uk/"]))
      .toBe("https://www.imagophotography.co.uk/")
  })
  it("leaves the URL alone when the account has no matching property", () => {
    expect(pickGSCSiteUrl("https://imagophotography.co.uk/", ["https://www.esprinto.in/"]))
      .toBe("https://imagophotography.co.uk/")
  })
})
