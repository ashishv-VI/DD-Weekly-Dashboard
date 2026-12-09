import { describe, expect, it } from "vitest"
import { calculateAveragePositionScore } from "./average-position-score"

describe("calculateAveragePositionScore", () => {
  it("scores position proportionally across the ranking scale", () => {
    expect(calculateAveragePositionScore(25.6)).toBeCloseTo(63.1)
  })

  it("caps scores at 100 and returns zero for invalid positions", () => {
    expect(calculateAveragePositionScore(1)).toBe(100)
    expect(calculateAveragePositionScore(0)).toBe(0)
    expect(calculateAveragePositionScore(Number.NaN)).toBe(0)
  })
})
