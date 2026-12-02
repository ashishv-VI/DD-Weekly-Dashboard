export interface BacklinkMonth {
  month: string
  count: number
}

export function getBacklinkPeriod(
  months: BacklinkMonth[],
  preferredMonthKey: string,
  preferredPreviousMonthKey: string,
  fallbackMonthKey: string,
  fallbackPreviousMonthKey: string,
) {
  const monthKey = months.some(month => month.month === preferredMonthKey)
    ? preferredMonthKey
    : fallbackMonthKey
  const previousMonthKey = monthKey === preferredMonthKey
    ? preferredPreviousMonthKey
    : fallbackPreviousMonthKey

  return {
    monthKey,
    current: months.find(month => month.month === monthKey)?.count ?? null,
    previous: months.find(month => month.month === previousMonthKey)?.count ?? null,
  }
}
