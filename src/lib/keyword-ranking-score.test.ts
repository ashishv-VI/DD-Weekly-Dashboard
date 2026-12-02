import { describe, expect, it } from "vitest"
import { calculateKeywordRankingScore } from "./keyword-ranking-score"

describe("calculateKeywordRankingScore", () => {
  it("uses the first available rank as the improvement baseline when history exists", () => {
    const result = calculateKeywordRankingScore([
      { currentRank: 10, prevRank: 15, baselineRank: 70 },
      { currentRank: 20, prevRank: 15, baselineRank: 80 },
      { currentRank: 40, prevRank: 35, baselineRank: 90 },
    ])

    expect(result?.value).toBeCloseTo(100 / 3)
    expect(result?.score).toBe(76)
  })

  it("falls back to the previous rank when there is no historical baseline", () => {
    const result = calculateKeywordRankingScore([
      { currentRank: 10, prevRank: 20 },
      { currentRank: 20, prevRank: 15 },
    ])

    expect(result).toEqual({ value: 50, score: 80 })
  })

  it("returns no ranking score when no keywords have current ranks", () => {
    expect(calculateKeywordRankingScore([{ currentRank: null, prevRank: 10 }])).toBeNull()
  })
})
