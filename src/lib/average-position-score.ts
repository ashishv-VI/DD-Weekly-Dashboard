export function calculateAveragePositionScore(position: number): number {
  if (!Number.isFinite(position) || position <= 0) return 0
  return Math.max(0, Math.min(100, 100 - (position - 1) * 1.5))
}
