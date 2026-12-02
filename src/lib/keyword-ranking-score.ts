export interface KeywordRankScoreRow {
  currentRank: number | null
  prevRank: number | null
  baselineRank?: number | null
}

export function calculateKeywordRankingScore(rows: KeywordRankScoreRow[]) {
  const withRanks = rows.filter(row => row.currentRank !== null)
  if (withRanks.length === 0) return null

  const top10Pct = (withRanks.filter(row => row.currentRank! <= 10).length / withRanks.length) * 100
  const topScore = top10Pct >= 70 ? 100 : top10Pct >= 50 ? 80 : top10Pct >= 30 ? 60 : top10Pct >= 10 ? 40 : 20
  const withBaseline = withRanks.filter(row => (row.baselineRank ?? row.prevRank) !== null)
  const improveScore = withBaseline.length > 0
    ? (() => {
        const improvedPct = (withBaseline.filter(row => row.currentRank! < (row.baselineRank ?? row.prevRank)!).length / withBaseline.length) * 100
        return improvedPct >= 60 ? 100 : improvedPct >= 40 ? 80 : improvedPct >= 20 ? 60 : 40
      })()
    : 60

  return { value: top10Pct, score: Math.round(topScore * 0.6 + improveScore * 0.4) }
}
