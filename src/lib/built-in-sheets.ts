/**
 * Ranking sheets wired in code, keyed by client slug — these clients need no
 * admin setup. Rankings set up in the admin panel (a sheet or an Excel/CSV
 * upload) take priority and switch the built-in sheet off.
 * No imports, so the admin page can use it in the browser.
 */
export interface GsheetConfig {
  gsheetUrl: string
  gsheetTab: string // "" = auto-detect, or comma-separated tab names
  currentRankCol?: string // older configs: column to use when the sheet has no month columns
}

const BUILT_IN_SHEETS: Record<string, GsheetConfig> = {
  kodacars: {
    // "Publish to web" link — keeps working even if the sheet's sharing settings change
    gsheetUrl: "https://docs.google.com/spreadsheets/d/e/2PACX-1vSXhmZROimNwM-VqUDiUM8Rpeoti-O29TXCjgcnvYU13_akY0VuQ23p_RXuNiXE-LkowQ94S74GHvhF/pubhtml",
    gsheetTab: "Sheet1",
  },
}

export function builtInGsheetConfig(slug: string | null | undefined): GsheetConfig | null {
  return (slug && BUILT_IN_SHEETS[slug.toLowerCase()]) || null
}
