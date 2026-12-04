import { describe, it, expect } from "vitest"
import * as XLSX from "xlsx"
import { parseMonthColumn, parsePosition, parseVolume, normaliseIntent, parseRankingRows, parseWorkbook } from "./gsheet-rankings"

describe("parseMonthColumn", () => {
  it.each([
    ["Jun'26", "2026-06"], ["Jul 26", "2026-07"], ["Aug-26", "2026-08"], ["Sept'26", "2026-09"],
    ["June 2026", "2026-06"], ["Sep-2026", "2026-09"], ["2026 Jun", "2026-06"], ["2026-09", "2026-09"],
    ["09/2026", "2026-09"], ["2026-09-01", "2026-09"], ["Rank Sep'26", "2026-09"], ["Oct'26 Position", "2026-10"],
    ["Nov’26", "2026-11"],
  ])("%s → %s", (h, out) => expect(parseMonthColumn(h)).toBe(out))

  it.each(["Keyword", "Search Volume", "Intent", "Rank", "13/2026", "Landing URL", ""])("%s is not a month", h =>
    expect(parseMonthColumn(h)).toBeNull())
})

describe("cell parsers", () => {
  it("positions", () => {
    expect(parsePosition("5")).toBe(5)
    expect(parsePosition("#7")).toBe(7)
    expect(parsePosition("4.0")).toBe(4)
    for (const v of ["", "-", "—", "NR", ">100", "100+", "0"]) expect(parsePosition(v)).toBeNull()
  })
  it("volume", () => {
    expect(parseVolume("1,200")).toBe(1200)
    expect(parseVolume("1.2K")).toBe(1200)
    expect(parseVolume("3m")).toBe(3_000_000)
    expect(parseVolume("")).toBeNull()
    expect(parseVolume("n/a")).toBeNull()
  })
  it("intent", () => {
    expect(normaliseIntent("info")).toBe("Informational")
    expect(normaliseIntent("T")).toBe("Transactional")
    expect(normaliseIntent("commercial")).toBe("Commercial")
    expect(normaliseIntent("")).toBeNull()
  })
})

describe("parseRankingRows", () => {
  const rows = [
    ["Keyword", "Search Volume", "Search Intent", "Landing URL", "Sep'26", "Oct'26", "Nov'26", "Dec'26"],
    ["airport parking chicago", "2,400", "Transactional", "/chicago", "18", "12", "7", ""],
    ["cheap airport parking", "1.1K", "commercial", "", "-", "45", ">100", ""],
    ["Airport Parking Chicago", "999", "", "", "1", "1", "1", ""], // duplicate, ignored
    ["", "", "", "", "", "", "", ""],
  ]

  it("auto-detects columns and months, skips empty future months and duplicates", () => {
    const { sheet, error } = parseRankingRows(rows)
    expect(error).toBeUndefined()
    expect(sheet!.columns).toEqual({ keyword: "Keyword", searchVolume: "Search Volume", searchIntent: "Search Intent", landingUrl: "Landing URL" })
    expect(sheet!.months.map(m => m.month)).toEqual(["2026-09", "2026-10", "2026-11"])
    expect(sheet!.keywords).toHaveLength(2)
    expect(sheet!.keywords[0]).toEqual({
      keyword: "airport parking chicago", segment: null, searchVolume: 2400, searchIntent: "Transactional", landingUrl: "/chicago",
      positions: { "2026-09": 18, "2026-10": 12, "2026-11": 7, "2026-12": null },
    })
    expect(sheet!.keywords[1].positions["2026-09"]).toBeNull()
    expect(sheet!.keywords[1].searchIntent).toBe("Commercial")
  })

  it("works with only keyword + month columns", () => {
    const { sheet } = parseRankingRows([["Keywords", "Jan 2027"], ["foo", "3"]])
    expect(sheet!.columns.searchVolume).toBeNull()
    expect(sheet!.keywords[0].positions).toEqual({ "2027-01": 3 })
  })

  it("explains a missing keyword column", () => {
    expect(parseRankingRows([["Term", "Sep'26"], ["foo", "3"]]).error).toMatch(/No "Keyword" column/)
  })

  it("explains missing month columns", () => {
    expect(parseRankingRows([["Keyword", "Current", "Previous"], ["foo", "3", "4"]]).error).toMatch(/No month columns/)
  })
})

describe("report-style sheets", () => {
  const today = new Date(2026, 11, 1) // 1 Dec 2026

  it("title + notes rows above header, month-only headers, target column", () => {
    const { sheet, error } = parseRankingRows([
      ["e-SPRINTO | Non-Brand | Ranking Sep 2026 – Apr 2027", "", "", "", "", "", "", "", "", "", "", ""],
      ["Sep/Oct = your rank tracker. — = no data.", "", "", "", "", "", "", "", "", "", "", ""],
      ["#", "Keyword", "Search Volume", "Sep", "Oct", "Nov (1–25)", "Dec", "Jan", "Feb", "Mar", "Apr", "April Target"],
      ["1", "electric scooter cost per km", "80", "1", "2", "1", "", "", "", "", "", "Top 3"],
      ["2", "ev scooter vs petrol scooter", "50", "—", "4", "6", "", "", "", "", "", "Top 3"],
    ], "Non-Brand", today)
    expect(error).toBeUndefined()
    expect(sheet!.months.map(m => m.month)).toEqual(["2026-09", "2026-10", "2026-11"])
    expect(sheet!.keywords[0]).toMatchObject({ keyword: "electric scooter cost per km", segment: "Non-Brand", searchVolume: 80 })
    expect(sheet!.keywords[0].positions).toMatchObject({ "2026-09": 1, "2026-10": 2, "2026-11": 1, "2027-01": null })
    expect(sheet!.keywords[1].positions["2026-09"]).toBeNull()
  })

  it("month-only headers spanning a year end anchor on the latest filled month", () => {
    const { sheet } = parseRankingRows([["Keyword", "Nov", "Dec", "Jan", "Feb"], ["a", "5", "4", "3", ""]], null, new Date(2027, 1, 10))
    expect(sheet!.months.map(m => m.month)).toEqual(["2026-11", "2026-12", "2027-01"])
  })

  it("two-row header band, 'Kewords' typo, day-month-year dates, 'Not in 100'", () => {
    const { sheet, error } = parseRankingRows([
      ["", "Search Volume (India)", "", "", "Ranking", "Ranking", "Ranking"],
      ["Kewords", "SemRush", "Google", "AI Mode", "28-Jan-25", "28-Feb-25", "31-Mar-25"],
      ["High Speed Electric Scooter", "390", "100-1K", "NA", "Not in 100", "16", "29"],
    ], null, today)
    expect(error).toBeUndefined()
    expect(sheet!.columns.searchVolume).toBe("Search Volume (India) SemRush")
    expect(sheet!.months.map(m => m.month)).toEqual(["2025-02", "2025-03"])
    expect(sheet!.keywords[0]).toMatchObject({ searchVolume: 390, positions: { "2025-01": null, "2025-02": 16, "2025-03": 29 } })
  })
})

describe("parseWorkbook with Brand / Non-Brand tabs", () => {
  const tab = (rows: string[][]) => XLSX.utils.aoa_to_sheet(rows)
  const header = ["#", "Keyword", "Search Volume", "Sep", "Oct", "Nov (1–25)"]
  const wb = XLSX.utils.book_new()
  // Same layout as the e-Sprinto sheet: brand rows were also pasted at the bottom of Non-Brand
  XLSX.utils.book_append_sheet(wb, tab([["title"], ["note"], header,
    ["1", "electric scooter cost per km", "80", "1", "2", "1"],
    ["2", "e sprinto g1", "—", "—", "2", "4"]]), "Non-Brand")
  XLSX.utils.book_append_sheet(wb, tab([["title"], ["note"], header,
    ["1", "e sprinto g1", "—", "—", "2", "4"],
    ["2", "g1 scooter", "—", "—", "2", "2"]]), "Brand")

  it("keeps a keyword listed in both tabs once, as Brand", () => {
    const { sheet, error } = parseWorkbook(wb, "Non-Brand, Brand", new Date("2026-12-03"))
    expect(error).toBeUndefined()
    const seg = Object.fromEntries(sheet!.keywords.map(k => [k.keyword, k.segment]))
    expect(sheet!.keywords).toHaveLength(3)
    expect(seg["e sprinto g1"]).toBe("Brand")
    expect(seg["g1 scooter"]).toBe("Brand")
    expect(seg["electric scooter cost per km"]).toBe("Non-Brand")
  })
})
