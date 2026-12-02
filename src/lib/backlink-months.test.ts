import { describe, expect, it } from "vitest"
import { getBacklinkPeriod } from "./backlink-months"

describe("getBacklinkPeriod", () => {
  it("uses the current calendar month when it has been recorded", () => {
    expect(getBacklinkPeriod(
      [{ month: "2026-12", count: 20 }, { month: "2026-11", count: 15 }],
      "2026-12",
      "2026-11",
      "2026-11",
      "2026-10",
    )).toEqual({ monthKey: "2026-12", current: 20, previous: 15 })
  })

  it("falls back to the score period when the current month is not recorded", () => {
    expect(getBacklinkPeriod(
      [{ month: "2026-11", count: 15 }, { month: "2026-10", count: 10 }],
      "2026-12",
      "2026-11",
      "2026-11",
      "2026-10",
    )).toEqual({ monthKey: "2026-11", current: 15, previous: 10 })
  })
})
