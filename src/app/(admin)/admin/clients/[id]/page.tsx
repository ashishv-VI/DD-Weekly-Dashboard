"use client"
import { useEffect, useState, useRef } from "react"
import { useParams, useRouter } from "next/navigation"
import Link from "next/link"
import { parseMonthColumn } from "@/lib/month-header"
import { builtInGsheetConfig } from "@/lib/built-in-sheets"

type Tab = "profile" | "integrations" | "access" | "danger"

function extractDominantColor(ctx: CanvasRenderingContext2D, w: number, h: number): string {
  const data = ctx.getImageData(0, 0, w, h).data
  const freq: Record<string, number> = {}
  for (let i = 0; i < data.length; i += 16) {
    const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3]
    if (a < 128) continue
    const sum = r + g + b
    if (sum > 700 || sum < 60) continue
    const max = Math.max(r, g, b)
    const sat = max === 0 ? 0 : (max - Math.min(r, g, b)) / max
    if (sat < 0.2) continue
    const qr = Math.round(r / 32) * 32, qg = Math.round(g / 32) * 32, qb = Math.round(b / 32) * 32
    const k = `${qr},${qg},${qb}`
    freq[k] = (freq[k] || 0) + 1
  }
  let best = "", bestN = 0
  for (const [k, n] of Object.entries(freq)) { if (n > bestN) { bestN = n; best = k } }
  if (!best) return "#2563eb"
  const [r, g, b] = best.split(",").map(Number)
  return "#" + [r, g, b].map(x => x.toString(16).padStart(2, "0")).join("")
}

function getContrastText(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16) / 255
  const g = parseInt(hex.slice(3, 5), 16) / 255
  const b = parseInt(hex.slice(5, 7), 16) / 255
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) > 0.35 ? "#1e293b" : "#ffffff"
}

interface RankingMapping { keyword: string; prevRank: string; currentRank: string; volume: string; url: string; location: string }
interface RankingRow { keyword: string; prevRank: number | null; currentRank: number | null; volume: number | null; url: string; location: string }
// Excel uploads carry mapping + data; Google Sheet configs saved by Fetch Data carry columns + lastFetchedAt
interface RankingConfig {
  type: "excel" | "gsheet"
  gsheetUrl: string
  gsheetTab: string
  rowCount: number
  updatedAt: string
  mapping?: Partial<RankingMapping>
  data?: RankingRow[]
  lastFetchedAt?: string
  columns?: { keyword: string; searchVolume: string | null; searchIntent: string | null; landingUrl: string | null }
}
interface BacklinkMonth { month: string; count: number } // month: "2026-07"

function parseNotes(raw: string | null): { industry: string; country: string; assignedTo: string; notes: string; logoUrl: string; themeColor: string; textOnTheme: string; rankingConfig: RankingConfig | null; backlinkMonths: BacklinkMonth[] } {
  if (!raw) return { industry: "", country: "", assignedTo: "", notes: "", logoUrl: "", themeColor: "", textOnTheme: "", rankingConfig: null, backlinkMonths: [] }
  try {
    const p = JSON.parse(raw)
    if (p && p._v === 1) return { industry: p.industry || "", country: p.country || "", assignedTo: p.assignedTo || "", notes: p.notes || "", logoUrl: p.logoUrl || "", themeColor: p.themeColor || "", textOnTheme: p.textOnTheme || "", rankingConfig: p.rankingConfig ?? null, backlinkMonths: Array.isArray(p.backlinkMonths) ? p.backlinkMonths : [] }
  } catch {}
  return { industry: "", country: "", assignedTo: "", notes: raw, logoUrl: "", themeColor: "", textOnTheme: "", rankingConfig: null, backlinkMonths: [] }
}

function serializeNotes(industry: string, country: string, assignedTo: string, notes: string, logoUrl: string, themeColor: string, textOnTheme: string, rankingConfig: RankingConfig | null, backlinkMonths: BacklinkMonth[]): string {
  return JSON.stringify({ _v: 1, industry, country, assignedTo, notes, logoUrl, themeColor, textOnTheme, rankingConfig, backlinkMonths })
}

// ─── Backlinks Card ───────────────────────────────────────────────────────────

function BacklinksCard({ months, onSave }: { months: BacklinkMonth[]; onSave: (months: BacklinkMonth[]) => Promise<void> }) {
  const now = new Date()
  const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`
  const [inputMonth, setInputMonth] = useState(defaultMonth)
  const [inputCount, setInputCount] = useState("")
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState("")

  const monthLabel = (m: string) => {
    const [y, mo] = m.split("-")
    return new Date(parseInt(y), parseInt(mo) - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" })
  }

  const saveMonths = async (newMonths: BacklinkMonth[]) => {
    setSaving(true)
    setSaveError("")
    try {
      await onSave(newMonths)
      setInputCount("")
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Could not save backlinks")
    } finally {
      setSaving(false)
    }
  }

  const handleAdd = async () => {
    const count = parseInt(inputCount, 10)
    if (!inputMonth || isNaN(count) || count < 0) return
    const existing = months.filter(m => m.month !== inputMonth)
    const newMonths = [{ month: inputMonth, count }, ...existing].sort((a, b) => b.month.localeCompare(a.month))
    await saveMonths(newMonths)
  }

  const handleDelete = async (month: string) => {
    await saveMonths(months.filter(m => m.month !== month))
  }

  return (
    <div className="border border-gray-200 rounded-xl p-4 space-y-4">
      <div className="flex items-start justify-between">
        <div>
          <div className="text-sm font-semibold text-gray-900 flex items-center gap-2">
            <span>🔗</span> Backlinks Tracking
          </div>
          <div className="text-xs text-gray-400 mt-0.5">Monthly backlinks created — affects the client&apos;s overall performance score (10% weight)</div>
        </div>
        <span className="text-[10px] bg-purple-50 text-purple-700 border border-purple-100 px-2 py-0.5 rounded-full font-semibold shrink-0">10% weight</span>
      </div>

      <div className="flex gap-2 items-end flex-wrap">
        <div className="min-w-[140px] flex-1">
          <label className="block text-xs font-semibold text-gray-600 mb-1">Month</label>
          <input type="month" className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
            value={inputMonth} onChange={e => setInputMonth(e.target.value)} />
        </div>
        <div className="min-w-[140px] flex-1">
          <label className="block text-xs font-semibold text-gray-600 mb-1">Backlinks Created</label>
          <input type="number" min="0" placeholder="e.g. 45"
            className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500"
            value={inputCount} onChange={e => setInputCount(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void handleAdd() } }} />
        </div>
        <button type="button" onClick={handleAdd} disabled={saving}
          className="bg-purple-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-purple-700 disabled:opacity-50 transition-colors whitespace-nowrap">
          {saving ? "Saving..." : saved ? "✓ Saved" : "Add / Update"}
        </button>
      </div>
      {saveError && <p role="alert" className="text-xs text-red-600">{saveError}</p>}
      <p className="text-xs text-gray-400">Backlink changes are saved immediately.</p>

      {months.length > 0 && (
        <div className="border border-gray-100 rounded-lg overflow-hidden">
          <div className="bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">History</div>
          {months.map((m, i) => {
            const prev = months[i + 1]
            const diff = prev ? m.count - prev.count : null
            return (
              <div key={m.month} className={`flex items-center justify-between px-3 py-2.5 text-sm ${i < months.length - 1 ? "border-b border-gray-100" : ""}`}>
                <span className="text-gray-700 font-medium">{monthLabel(m.month)}</span>
                <div className="flex items-center gap-3">
                  <span className="font-bold text-purple-700">{m.count} backlinks</span>
                  {diff !== null && (
                    <span className={`text-xs font-semibold ${diff >= 0 ? "text-green-600" : "text-red-500"}`}>
                      {diff >= 0 ? `↑ +${diff}` : `↓ ${diff}`} vs prev
                    </span>
                  )}
                  <button type="button" disabled={saving} onClick={() => { void handleDelete(m.month) }} className="text-gray-300 hover:text-red-500 disabled:opacity-50 transition-colors text-xs ml-1">✕</button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {months.length === 0 && (
        <div className="text-xs text-gray-400 text-center py-2 border border-dashed border-gray-200 rounded-lg">
          No backlink data added yet — add the first month above
        </div>
      )}
    </div>
  )
}

const INDUSTRIES = ["Technology", "E-commerce", "Healthcare", "Finance", "Real Estate", "Education", "Travel", "Manufacturing", "Legal", "Retail", "Other"]

// ─── Keyword Rankings (Google Sheet) ──────────────────────────────────────────

interface KwRow { keyword: string; position: string }
interface SavedMonth {
  month: string
  count: number
  rows: { keyword: string; position: number | null; searchVolume?: number | null; searchIntent?: string | null }[]
}

const kwMonthLabel = (m: string) => {
  const [y, mo] = m.split("-")
  return new Date(parseInt(y), parseInt(mo) - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" })
}

function KeywordRankingsCard({ clientId, slug, config, refreshKey, onConfigChange }: {
  clientId: string
  slug: string
  config: RankingConfig | null
  refreshKey: number
  onConfigChange: (cfg: RankingConfig) => void
}) {
  const builtIn = !config ? builtInGsheetConfig(slug) : null
  const shown = config?.type === "gsheet" && config.gsheetUrl
    ? { url: config.gsheetUrl, tab: config.gsheetTab ?? "" }
    : builtIn ? { url: builtIn.gsheetUrl, tab: builtIn.gsheetTab } : null
  const linked = !!shown
  const [sheetUrl, setSheetUrl] = useState(shown?.url ?? "")
  const [sheetTab, setSheetTab] = useState(shown?.tab ?? "")
  const [editing, setEditing] = useState(!linked)
  const [fetching, setFetching] = useState(false)
  const [status, setStatus] = useState<{ type: "ok" | "err"; msg: string } | null>(null)
  const [history, setHistory] = useState<SavedMonth[]>([])
  const [loadingHistory, setLoadingHistory] = useState(true)
  const [expandedMonth, setExpandedMonth] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)

  const now = new Date()
  const [manualMonth, setManualMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`)
  const [manualRows, setManualRows] = useState<KwRow[]>([{ keyword: "", position: "" }])
  const [savingManual, setSavingManual] = useState(false)

  const loadHistory = () => {
    fetch(`/api/admin/clients/${clientId}/keyword-rankings`)
      .then(r => r.json())
      .then(d => setHistory(Array.isArray(d.months) ? d.months : []))
      .catch(() => setHistory([]))
      .finally(() => setLoadingHistory(false))
  }
  useEffect(() => { loadHistory() }, [clientId, refreshKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleFetch = async (withNewLink: boolean) => {
    if (withNewLink && !sheetUrl.trim()) { setStatus({ type: "err", msg: "Paste the Google Sheet link first." }); return }
    setFetching(true); setStatus(null)
    try {
      const res = await fetch(`/api/admin/clients/${clientId}/sync-keyword-rankings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(withNewLink ? { gsheetUrl: sheetUrl.trim(), gsheetTab: sheetTab.trim() } : {}),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error ?? "Fetch failed")
      onConfigChange(d.rankingConfig)
      setEditing(false)
      const months = (d.months ?? []) as { month: string }[]
      const tabs = (d.tabs ?? []) as string[]
      const extras = [d.columns?.searchVolume && "search volume", d.columns?.searchIntent && "search intent", d.columns?.landingUrl && "landing URL"].filter(Boolean)
      setStatus({
        type: "ok",
        msg: `Fetched ${d.keywords} keywords across ${months.length} month${months.length !== 1 ? "s" : ""} (${months.map(m => kwMonthLabel(m.month)).join(", ")})`
          + (tabs.length ? ` from tab${tabs.length > 1 ? "s" : ""} ${tabs.join(", ")}.` : ".")
          + (extras.length ? ` Also read ${extras.join(", ")}.` : " No volume or intent column found."),
      })
      loadHistory()
    } catch (e) {
      setStatus({ type: "err", msg: e instanceof Error ? e.message : "Fetch failed" })
    } finally { setFetching(false) }
  }

  const handleDelete = async (m: string) => {
    if (!confirm(`Delete all keyword rankings for ${kwMonthLabel(m)}? Fetching again will restore it if the month is still in the sheet.`)) return
    setDeleting(m)
    try {
      await fetch(`/api/admin/clients/${clientId}/keyword-rankings?month=${m}`, { method: "DELETE" })
      setHistory(h => h.filter(r => r.month !== m))
      if (expandedMonth === m) setExpandedMonth(null)
    } finally { setDeleting(null) }
  }

  const handleManualPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const text = e.clipboardData.getData("text")
    if (!/[\n\t]/.test(text)) return
    e.preventDefault()
    const parsed = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(line => {
      const parts = line.split(/\t|,/)
      return { keyword: (parts[0] ?? "").trim(), position: (parts[1] ?? "").trim() }
    })
    if (parsed.length) setManualRows(parsed)
  }

  const handleManualSave = async () => {
    const valid = manualRows.filter(r => r.keyword.trim())
    if (!valid.length) { setStatus({ type: "err", msg: "Add at least one keyword." }); return }
    setSavingManual(true); setStatus(null)
    try {
      const res = await fetch(`/api/admin/clients/${clientId}/keyword-rankings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month: manualMonth, rankings: valid.map(r => ({ keyword: r.keyword.trim(), position: r.position.trim() ? parseInt(r.position, 10) || null : null })) }),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error ?? "Save failed")
      setStatus({ type: "ok", msg: `Saved ${d.saved} keywords for ${kwMonthLabel(manualMonth)}` })
      setManualRows([{ keyword: "", position: "" }])
      loadHistory()
    } catch (e) {
      setStatus({ type: "err", msg: e instanceof Error ? e.message : "Save failed" })
    } finally { setSavingManual(false) }
  }

  const lastFetched = config?.lastFetchedAt
    ? new Date(config.lastFetchedAt).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : null

  return (
    <div className="border border-gray-200 rounded-xl p-4 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-gray-900 flex items-center gap-2"><span>📈</span> Keyword Rankings</div>
          <div className="text-xs text-gray-400 mt-0.5">
            Link a Google Sheet, update it each month, then press Fetch Data. All months are kept as history for month-over-month comparison.
          </div>
        </div>
        <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold shrink-0 border ${linked ? "bg-emerald-50 text-emerald-700 border-emerald-100" : "bg-gray-100 text-gray-500 border-gray-200"}`}>
          {builtIn ? "Built-in sheet" : linked ? "Sheet linked" : "Not linked"}
        </span>
      </div>

      {/* Sheet link + Fetch */}
      <div className="border border-emerald-200 bg-emerald-50/60 rounded-xl p-4 space-y-3">
        {!editing && linked ? (
          <>
            <div className="text-xs text-gray-600 space-y-1">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-semibold text-gray-700 shrink-0">Sheet:</span>
                <a href={shown!.url} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline truncate">{shown!.url}</a>
              </div>
              <div className="flex items-center gap-3 flex-wrap text-gray-500">
                <span>Tabs: <span className="font-medium text-gray-700">{shown!.tab || "auto-detect"}</span></span>
                {builtIn ? <span>· Built-in sheet for this client</span> : config?.rowCount ? <span>· {config.rowCount} keywords</span> : null}
                {lastFetched && <span>· Last fetched {lastFetched}</span>}
              </div>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => handleFetch(false)} disabled={fetching}
                className="flex-1 bg-emerald-600 text-white px-4 py-2.5 rounded-lg text-sm font-bold hover:bg-emerald-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2">
                {fetching
                  ? <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin inline-block" /> Fetching…</>
                  : "⟳ Fetch Data"}
              </button>
              <button type="button" onClick={() => { setEditing(true); setStatus(null) }} disabled={fetching}
                className="bg-white border border-gray-200 text-gray-700 px-3 py-2 rounded-lg text-xs font-semibold hover:bg-gray-50 disabled:opacity-50 transition-colors">
                Change link
              </button>
            </div>
          </>
        ) : (
          <>
            <div>
              <label className="text-xs font-semibold text-gray-700 block mb-1">Google Sheet link</label>
              <input type="url" value={sheetUrl} onChange={e => setSheetUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/…"
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
            <div className="flex gap-2 items-end">
              <div className="flex-1">
                <label className="text-xs font-semibold text-gray-700 block mb-1">Tab name(s) <span className="font-normal text-gray-400">— optional, comma-separated</span></label>
                <input value={sheetTab} onChange={e => setSheetTab(e.target.value)} placeholder="Blank = auto-detect · e.g. Non-Brand, Brand"
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500" />
              </div>
              {linked && (
                <button type="button" onClick={() => { setEditing(false); setSheetUrl(shown!.url); setSheetTab(shown!.tab); setStatus(null) }}
                  className="text-xs text-gray-500 px-3 py-2 border border-gray-200 rounded-lg bg-white hover:bg-gray-50">Cancel</button>
              )}
              <button type="button" onClick={() => handleFetch(true)} disabled={fetching || !sheetUrl.trim()}
                className="bg-emerald-600 text-white px-4 py-2 rounded-lg text-sm font-bold hover:bg-emerald-700 disabled:opacity-50 transition-colors whitespace-nowrap">
                {fetching ? "Fetching…" : "Connect & Fetch Data"}
              </button>
            </div>
            <p className="text-[11px] text-gray-500">Share the sheet as <span className="font-semibold">Anyone with the link → Viewer</span>.</p>
          </>
        )}

        <details className="text-xs text-gray-600">
          <summary className="cursor-pointer font-semibold text-emerald-800 select-none">Sheet format</summary>
          <div className="mt-2 space-y-2">
            <div className="overflow-x-auto rounded-lg border border-emerald-100 bg-white">
              <table className="w-full text-[11px]">
                <thead className="bg-emerald-50 text-emerald-900">
                  <tr>{["Keyword", "Search Volume", "Search Intent", "Landing URL", "Sep'26", "Oct'26", "Nov'26"].map(h => <th key={h} className="px-2 py-1.5 text-left font-semibold whitespace-nowrap">{h}</th>)}</tr>
                </thead>
                <tbody className="text-gray-600">
                  <tr className="border-t border-emerald-50"><td className="px-2 py-1">airport parking chicago</td><td className="px-2 py-1">2,400</td><td className="px-2 py-1">Transactional</td><td className="px-2 py-1">/chicago</td><td className="px-2 py-1">18</td><td className="px-2 py-1">12</td><td className="px-2 py-1">7</td></tr>
                </tbody>
              </table>
            </div>
            <ul className="list-disc pl-4 space-y-0.5 text-gray-500">
              <li>Only <b>Keyword</b> and at least one month column are required. Volume, Intent and Landing URL are optional.</li>
              <li>Each month is its own column: <code>Sep&apos;26</code>, <code>Oct 2026</code>, <code>2026-10</code> or just <code>Sep</code>, <code>Oct</code> all work.</li>
              <li>Title or notes rows above the header row are fine. They are skipped.</li>
              <li>Several tabs (e.g. <code>Non-Brand, Brand</code>) are merged, and each tab becomes a keyword group on the dashboard.</li>
              <li>New month? Add a column and press Fetch Data. No re-mapping needed.</li>
              <li>Leave a cell blank, or write <code>-</code> or <code>&gt;100</code>, when the keyword is not ranking.</li>
              <li>Old months stay saved here even if you later delete their column from the sheet.</li>
            </ul>
          </div>
        </details>
      </div>

      {status && (
        <p className={`text-xs px-3 py-2 rounded-lg border ${status.type === "ok" ? "bg-green-50 text-green-700 border-green-200" : "bg-red-50 text-red-600 border-red-200"}`}>
          {status.msg}
        </p>
      )}

      {/* Saved history */}
      {loadingHistory ? (
        <div className="text-xs text-gray-400 text-center py-2">Loading history…</div>
      ) : history.length > 0 ? (
        <div className="border border-gray-100 rounded-lg overflow-hidden">
          <div className="bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide flex justify-between">
            <span>Saved Months</span><span className="normal-case font-medium">{history.length} month{history.length !== 1 ? "s" : ""}</span>
          </div>
          {history.map((h, i) => {
            const isExp = expandedMonth === h.month
            const ranked = h.rows.filter(r => r.position !== null).length
            return (
              <div key={h.month} className={i < history.length - 1 ? "border-b border-gray-100" : ""}>
                <div className="flex items-center justify-between px-3 py-2.5 text-sm">
                  <button type="button" onClick={() => setExpandedMonth(isExp ? null : h.month)}
                    className="flex items-center gap-2 text-left hover:text-blue-600 transition-colors">
                    <span className={`text-gray-400 text-xs transition-transform ${isExp ? "rotate-90" : ""}`}>▶</span>
                    <span className="font-medium text-gray-700">{kwMonthLabel(h.month)}</span>
                    <span className="text-xs text-gray-400">{h.count} keywords · {ranked} ranking</span>
                  </button>
                  <button type="button" onClick={() => handleDelete(h.month)} disabled={deleting === h.month}
                    className="text-gray-300 hover:text-red-500 transition-colors text-xs">
                    {deleting === h.month ? "…" : "✕"}
                  </button>
                </div>
                {isExp && (
                  <div className="border-t border-gray-50 overflow-x-auto max-h-72 overflow-y-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-gray-50 sticky top-0">
                        <tr>
                          <th className="text-left px-3 py-1.5 text-gray-500 font-medium">Keyword</th>
                          <th className="text-right px-3 py-1.5 text-gray-500 font-medium">Volume</th>
                          <th className="text-left px-3 py-1.5 text-gray-500 font-medium">Intent</th>
                          <th className="text-center px-3 py-1.5 text-gray-500 font-medium w-20">Position</th>
                        </tr>
                      </thead>
                      <tbody>
                        {h.rows.map((kw, ki) => (
                          <tr key={ki} className="border-t border-gray-50">
                            <td className="px-3 py-1.5 text-gray-700">{kw.keyword}</td>
                            <td className="px-3 py-1.5 text-right text-gray-500 tabular-nums">{kw.searchVolume?.toLocaleString() ?? "—"}</td>
                            <td className="px-3 py-1.5 text-gray-500">{kw.searchIntent ?? "—"}</td>
                            <td className="px-3 py-1.5 text-center font-mono font-semibold text-blue-700">{kw.position ?? <span className="text-gray-400">—</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <div className="text-xs text-gray-400 text-center py-3 border border-dashed border-gray-200 rounded-lg">
          No ranking history yet. Link a sheet and press Fetch Data.
        </div>
      )}

      {/* Manual fallback */}
      <details className="border border-gray-100 rounded-lg">
        <summary className="cursor-pointer px-3 py-2 text-xs font-semibold text-gray-500 select-none">Enter one month manually (without a sheet)</summary>
        <div className="px-3 pb-3 space-y-3">
          <div className="max-w-[200px]">
            <label className="block text-xs font-semibold text-gray-600 mb-1">Month</label>
            <input type="month" className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              value={manualMonth} onChange={e => setManualMonth(e.target.value)} />
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold text-gray-600">Keywords &amp; Positions</label>
              <span className="text-xs text-gray-400">Tip: paste two columns (keyword, position) into the first field</span>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {manualRows.map((row, i) => (
                <div key={i} className="flex gap-2 items-center">
                  <textarea rows={1}
                    className="flex-1 border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                    placeholder="e.g. airport parking chicago" value={row.keyword}
                    onChange={e => setManualRows(r => r.map((x, idx) => idx === i ? { ...x, keyword: e.target.value } : x))}
                    onPaste={i === 0 ? handleManualPaste : undefined} />
                  <input type="number" min="1" max="1000" placeholder="Rank" value={row.position}
                    className="w-20 border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-center focus:outline-none focus:ring-2 focus:ring-blue-500"
                    onChange={e => setManualRows(r => r.map((x, idx) => idx === i ? { ...x, position: e.target.value } : x))} />
                  {manualRows.length > 1 && (
                    <button type="button" onClick={() => setManualRows(r => r.filter((_, idx) => idx !== i))} className="text-gray-300 hover:text-red-500 text-xs transition-colors">✕</button>
                  )}
                </div>
              ))}
            </div>
            <button type="button" onClick={() => setManualRows(r => [...r, { keyword: "", position: "" }])} className="mt-2 text-xs text-blue-600 hover:text-blue-800 font-medium">+ Add row</button>
          </div>
          <button type="button" onClick={handleManualSave} disabled={savingManual}
            className="w-full bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors">
            {savingManual ? "Saving…" : `Save Rankings for ${kwMonthLabel(manualMonth)}`}
          </button>
        </div>
      </details>
    </div>
  )
}

function RankingConfigCard({ clientId, config, onSave, onHistorySaved }: { clientId: string; config: RankingConfig | null; onSave: (cfg: RankingConfig) => void; onHistorySaved: () => void }) {
  const [open, setOpen] = useState(false)
  const [savingHistory, setSavingHistory] = useState(false)
  const [historyMsg, setHistoryMsg] = useState<{ type: "ok" | "err"; msg: string } | null>(null)
  const excelConfig = config?.type === "excel" ? config : null
  const [srcType, setSrcType] = useState<"excel" | "gsheet">("excel")
  const [headers, setHeaders] = useState<string[]>([])
  const [rawRows, setRawRows] = useState<string[][]>([])
  const [sheetNames, setSheetNames] = useState<string[]>([])
  const [activeSheet, setActiveSheet] = useState("")
  const [gsheetUrl, setGsheetUrl] = useState("")
  const [gsheetTab, setGsheetTab] = useState("Sheet1")
  const [fetching, setFetching] = useState(false)
  const [mapping, setMapping] = useState<RankingMapping>({ keyword: "", prevRank: "", currentRank: "", volume: "", url: "", location: "" })
  const [err, setErr] = useState("")
  const fileRef = useRef<HTMLInputElement>(null)
  const wbRef = useRef<any>(null)

  // Excel stores date-formatted header cells as serial numbers (e.g. 46113 = 01 Apr 2026)
  const isExcelDate = (h: string) => { const n = Number(h); return !isNaN(n) && n > 40000 && n < 60000 }
  const fmtColLabel = (h: string) => {
    if (!isExcelDate(h)) return h
    return new Date(Math.round((Number(h) - 25569) * 86400000)).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" })
  }
  // "YYYY-MM" a column header refers to (Excel date serial, Jun'26, June 2026, 2026-06-01…), or null
  const colMonth = (h: string): string | null => {
    if (isExcelDate(h)) return new Date(Math.round((Number(h) - 25569) * 86400000)).toISOString().slice(0, 7)
    const t = h.trim()
    return parseMonthColumn(t) ?? (/^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 7) : null)
  }
  const shiftMonth = (m: string, by: number) => {
    const [y, mo] = m.split("-").map(Number)
    const d = new Date(Date.UTC(y, mo - 1 + by, 1))
    return d.toISOString().slice(0, 7)
  }

  // Save every month column in the uploaded file to keyword_rankings history.
  // Each month only replaces itself, so months from earlier uploads are kept.
  async function saveMonthsToHistory(ki: number, pi: number, ri: number) {
    let cols = headers
      .map((h, i) => ({ i, month: colMonth(h) }))
      .filter((c): c is { i: number; month: string } => c.i !== ki && c.month !== null)
    if (cols.length === 0) {
      // Headers aren't dates (e.g. "Previous" / "Current") — assume current month and the one before
      const now = new Date().toISOString().slice(0, 7)
      cols = [{ i: pi, month: shiftMonth(now, -1) }, { i: ri, month: now }]
    }
    const pos = (v: unknown) => { const n = parseInt(String(v ?? "").trim(), 10); return isNaN(n) || n <= 0 ? null : n }
    const saved: string[] = []
    for (const { i, month } of cols) {
      const rankings = rawRows.slice(1)
        .map(row => ({ keyword: String(row[ki] ?? "").trim(), position: pos(row[i]) }))
        .filter(r => r.keyword)
      // Skip empty columns so a blank month never wipes saved data
      if (!rankings.some(r => r.position !== null)) continue
      const res = await fetch(`/api/admin/clients/${clientId}/keyword-rankings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month, rankings }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Failed to save ${month}`)
      saved.push(month)
    }
    return saved
  }

  function autoMap(cols: string[], dataRows: unknown[][]) {
    const find = (patterns: string[]) => cols.find(c => patterns.some(p => c.toLowerCase().includes(p))) ?? ""
    // Month columns (Excel dates, Jun'26, June 2026…) — the two latest that have rankings become prev / current
    const hasRanks = (i: number) => dataRows.some(row => parseInt(String(row[i] ?? ""), 10) > 0)
    const monthCols = cols
      .map((c, i) => ({ c, month: colMonth(c), ranked: hasRanks(i) }))
      .filter((m): m is { c: string; month: string; ranked: boolean } => m.month !== null && m.ranked)
      .sort((a, b) => a.month.localeCompare(b.month))
      .map(m => m.c)
    const [prevCol, currCol] = monthCols.length >= 2 ? monthCols.slice(-2) : ["", ""]
    setMapping({
      keyword: find(["keyword", "search term", "query", "key word"]),
      prevRank: prevCol || find(["prev", "last", "previous", "old", "before", "feb", "jan", "mar"]),
      currentRank: currCol || find(["curr", "current", "now", "this", "latest", "new", "apr", "may", "jun"]),
      volume: find(["volume", "vol", "search vol", "searches", "monthly"]),
      url: find(["url", "page", "landing", "link", "slug"]),
      location: find(["location", "country", "region", "city", "market", "geo"]),
    })
  }

  async function loadSheet(wb: any, sheetName: string) {
    const XLSX = await import("xlsx")
    const ws = wb.Sheets[sheetName]
    const data = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: "" })
    const rows = (data as string[][]).filter(r => r.some(c => String(c).trim()))
    setRawRows(rows)
    const hdrs = (rows[0] ?? []).map(String)
    setHeaders(hdrs)
    autoMap(hdrs, rows.slice(1))
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return
    setErr("")
    try {
      const XLSX = await import("xlsx")
      const buf = await file.arrayBuffer()
      const wb = XLSX.read(buf, { type: "array" })
      wbRef.current = wb
      setSheetNames(wb.SheetNames)
      const sn = wb.SheetNames[0]
      setActiveSheet(sn)
      await loadSheet(wb, sn)
    } catch { setErr("Could not read file. Upload a valid .xlsx, .xls, or .csv file.") }
  }

  async function handleSheetSwitch(sn: string) {
    setActiveSheet(sn)
    if (wbRef.current) await loadSheet(wbRef.current, sn)
  }

  async function handleGsheetFetch() {
    if (!gsheetUrl.trim()) return
    setFetching(true); setErr("")
    try {
      const res = await fetch(`/api/admin/fetch-gsheet?url=${encodeURIComponent(gsheetUrl)}&tab=${encodeURIComponent(gsheetTab)}`)
      const d = await res.json()
      if (!res.ok || d.error) throw new Error(d.error ?? "Failed to fetch")
      setHeaders(d.headers)
      setRawRows([d.headers, ...d.preview])
      autoMap(d.headers, d.preview)
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not fetch sheet") }
    finally { setFetching(false) }
  }

  async function handleSaveConfig() {
    if (!mapping.keyword || !mapping.prevRank || !mapping.currentRank) {
      setErr("Keyword, Previous Rank, and Current Rank are required."); return
    }
    const ci = (col: string) => headers.indexOf(col)
    const ki = ci(mapping.keyword), pi = ci(mapping.prevRank), ri = ci(mapping.currentRank)
    const vi = ci(mapping.volume), ui = ci(mapping.url), li = ci(mapping.location)
    const num = (v: string) => { const n = Number(v); return isNaN(n) ? null : n }
    let data: RankingRow[] = rawRows.slice(1)
      .map(row => ({
        keyword: String(row[ki] ?? "").trim(),
        prevRank: pi >= 0 ? num(String(row[pi] ?? "")) : null,
        currentRank: ri >= 0 ? num(String(row[ri] ?? "")) : null,
        volume: vi >= 0 ? num(String(row[vi] ?? "")) : null,
        url: ui >= 0 ? String(row[ui] ?? "").trim() : "",
        location: li >= 0 ? String(row[li] ?? "").trim() : "",
      }))
      .filter(r => r.keyword)
    if (srcType === "excel" && data.length > 2000) { data = data.slice(0, 2000); setErr("Truncated to 2000 rows max.") }
    setHistoryMsg(null)
    if (srcType === "excel") {
      setSavingHistory(true)
      try {
        const saved = await saveMonthsToHistory(ki, pi, ri)
        if (saved.length) {
          const label = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString("en-GB", { month: "short", year: "numeric" })
          setHistoryMsg({ type: "ok", msg: `Added to ranking history: ${saved.map(label).join(", ")}. Earlier months were kept.` })
          onHistorySaved()
        }
      } catch (e) {
        setHistoryMsg({ type: "err", msg: `Ranking history not updated: ${e instanceof Error ? e.message : "save failed"}` })
      } finally { setSavingHistory(false) }
    }
    onSave({ type: srcType, gsheetUrl: srcType === "gsheet" ? gsheetUrl : "", gsheetTab: srcType === "gsheet" ? gsheetTab : "", mapping, data: srcType === "excel" ? data : [], rowCount: data.length, updatedAt: new Date().toISOString().slice(0, 10) })
    setOpen(false); setHeaders([]); setRawRows([])
  }

  const mappingFields: { key: keyof RankingMapping; label: string; required: boolean }[] = [
    { key: "keyword", label: "Keyword Column", required: true },
    { key: "prevRank", label: "Previous Month Ranking", required: true },
    { key: "currentRank", label: "Current Month Ranking", required: true },
    { key: "volume", label: "Search Volume", required: false },
    { key: "url", label: "Landing URL", required: false },
    { key: "location", label: "Location / Market", required: false },
  ]

  const preview = rawRows.slice(1, 6).map(row => ({
    keyword: headers.indexOf(mapping.keyword) >= 0 ? String(row[headers.indexOf(mapping.keyword)] ?? "—") : "—",
    prev: headers.indexOf(mapping.prevRank) >= 0 ? String(row[headers.indexOf(mapping.prevRank)] ?? "—") : "—",
    curr: headers.indexOf(mapping.currentRank) >= 0 ? String(row[headers.indexOf(mapping.currentRank)] ?? "—") : "—",
    vol: mapping.volume && headers.indexOf(mapping.volume) >= 0 ? String(row[headers.indexOf(mapping.volume)] ?? "—") : null,
  }))
  const canSave = headers.length > 0 && mapping.keyword && mapping.prevRank && mapping.currentRank

  return (
    <div className="flex items-start gap-4 p-4 rounded-xl border border-gray-100 bg-gray-50">
      <div className="w-10 h-10 rounded-xl bg-white border border-gray-100 flex items-center justify-center shrink-0 shadow-sm">
        <svg className="w-5 h-5 text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"/>
        </svg>
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <p className="text-sm font-semibold text-gray-900">Upload Rankings from Excel / CSV</p>
          <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${excelConfig ? "bg-emerald-100 text-emerald-700" : "bg-gray-200 text-gray-500"}`}>
            {excelConfig ? "In use" : "Optional"}
          </span>
        </div>
        <p className="text-xs text-gray-500 mb-3">Alternative to the Google Sheet above: upload a file once and every month column is added to the ranking history. Uploading replaces the linked sheet.</p>

        {excelConfig && !open && (
          <div className="text-xs text-gray-600 bg-white rounded-lg border border-gray-200 p-3 mb-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold">Excel / CSV</span>
              <span className="text-gray-300">•</span>
              <span>{excelConfig.rowCount} keywords</span>
              <span className="text-gray-300">•</span>
              <span>Updated {excelConfig.updatedAt}</span>
            </div>
            {excelConfig.mapping && <p className="text-gray-400 mt-0.5">Columns: {excelConfig.mapping.keyword} → Prev: {fmtColLabel(excelConfig.mapping.prevRank ?? "")} → Current: {fmtColLabel(excelConfig.mapping.currentRank ?? "")}</p>}
          </div>
        )}

        {historyMsg && !open && (
          <p className={`text-xs px-3 py-2 rounded-lg border mb-3 ${historyMsg.type === "ok" ? "bg-green-50 text-green-700 border-green-200" : "bg-red-50 text-red-600 border-red-200"}`}>
            {historyMsg.msg}
          </p>
        )}

        {!open ? (
          <button type="button" onClick={() => setOpen(true)}
            className="text-xs bg-white border border-gray-200 text-gray-700 px-3 py-1.5 rounded-lg hover:bg-gray-50 transition-colors font-medium">
            {excelConfig ? "Upload new file" : "Upload Excel / CSV"}
          </button>
        ) : (
          <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-4">
            {/* Source type */}
            <div>
              <p className="text-xs font-semibold text-gray-700 mb-2">Data Source</p>
              <div className="flex gap-2">
                {(["excel"] as const).map(t => (
                  <button key={t} type="button" onClick={() => { setSrcType(t); setHeaders([]); setRawRows([]) }}
                    className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border font-medium transition-all ${srcType === t ? "bg-blue-600 text-white border-blue-600" : "text-gray-600 border-gray-200 hover:bg-gray-50"}`}>
                    {t === "excel" ? "📄 Excel / CSV" : "🔗 Google Sheets"}
                  </button>
                ))}
              </div>
            </div>

            {/* Excel upload */}
            {srcType === "excel" && (
              <div className="space-y-2">
                <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleFile} />
                <button type="button" onClick={() => fileRef.current?.click()}
                  className="flex items-center gap-2 w-full border-2 border-dashed border-gray-200 rounded-lg p-4 text-sm text-gray-500 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600 transition-all justify-center">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/></svg>
                  Click to upload .xlsx / .xls / .csv
                </button>
                {sheetNames.length > 1 && (
                  <div>
                    <label className="text-xs font-medium text-gray-600 block mb-1">Worksheet / Tab</label>
                    <select value={activeSheet} onChange={e => handleSheetSwitch(e.target.value)}
                      className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-xs bg-white focus:outline-none focus:ring-1 focus:ring-blue-500">
                      {sheetNames.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                )}
                {rawRows.length > 0 && <p className="text-xs text-emerald-600">✓ {rawRows.length - 1} rows detected · {headers.length} columns</p>}
              </div>
            )}

            {/* Google Sheets */}
            {srcType === "gsheet" && (
              <div className="space-y-2">
                <div>
                  <label className="text-xs font-medium text-gray-600 block mb-1">Google Sheets URL (must be public — "Anyone with link can view")</label>
                  <input type="url" value={gsheetUrl} onChange={e => setGsheetUrl(e.target.value)}
                    placeholder="https://docs.google.com/spreadsheets/d/..."
                    className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500" />
                </div>
                <div className="flex gap-2 items-end">
                  <div className="flex-1">
                    <label className="text-xs font-medium text-gray-600 block mb-1">Tab / Sheet Name</label>
                    <input value={gsheetTab} onChange={e => setGsheetTab(e.target.value)} placeholder="Sheet1"
                      className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500" />
                  </div>
                  <button type="button" onClick={handleGsheetFetch} disabled={!gsheetUrl.trim() || fetching}
                    className="text-xs bg-blue-600 text-white px-3 py-1.5 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap font-medium">
                    {fetching ? "Fetching…" : "Fetch Columns →"}
                  </button>
                </div>
                {rawRows.length > 0 && <p className="text-xs text-emerald-600">✓ {headers.length} columns detected from sheet</p>}
              </div>
            )}

            {/* Column Mapping */}
            {headers.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-gray-700 mb-2">Map Columns</p>
                <div className="space-y-2">
                  {mappingFields.map(({ key, label, required }) => (
                    <div key={key} className="flex items-center gap-3">
                      <label className="text-xs text-gray-600 shrink-0 w-44">{label}{required && <span className="text-red-500 ml-0.5">*</span>}</label>
                      <select value={mapping[key]} onChange={e => setMapping(m => ({ ...m, [key]: e.target.value }))}
                        className="flex-1 border border-gray-200 rounded-lg px-2 py-1 text-xs bg-white focus:outline-none focus:ring-1 focus:ring-blue-500">
                        <option value="">— {required ? "select column" : "skip (optional)"} —</option>
                        {headers.map(h => <option key={h} value={h}>{fmtColLabel(h)}</option>)}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Preview table */}
            {preview.length > 0 && canSave && (
              <div>
                <p className="text-xs font-semibold text-gray-700 mb-2">Preview (first 5 rows)</p>
                <div className="overflow-x-auto rounded-lg border border-gray-100">
                  <table className="w-full text-xs">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="text-left px-3 py-2 text-gray-500 font-medium">Keyword</th>
                        <th className="text-center px-3 py-2 text-gray-500 font-medium">Prev</th>
                        <th className="text-center px-3 py-2 text-gray-500 font-medium">Current</th>
                        {mapping.volume && <th className="text-center px-3 py-2 text-gray-500 font-medium">Volume</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {preview.map((row, i) => (
                        <tr key={i} className="border-t border-gray-50">
                          <td className="px-3 py-2 text-gray-800 font-medium max-w-[180px] truncate">{row.keyword}</td>
                          <td className="px-3 py-2 text-center text-gray-600">{row.prev}</td>
                          <td className="px-3 py-2 text-center text-gray-600">{row.curr}</td>
                          {mapping.volume && <td className="px-3 py-2 text-center text-gray-400">{row.vol}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {err && <p className="text-xs text-amber-600 bg-amber-50 px-3 py-2 rounded-lg border border-amber-200">{err}</p>}

            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => { setOpen(false); setHeaders([]); setRawRows([]) }}
                className="text-xs text-gray-500 px-3 py-1.5 border border-gray-200 rounded-lg hover:bg-gray-50">Cancel</button>
              <button type="button" onClick={handleSaveConfig} disabled={!canSave || savingHistory}
                className="text-xs bg-blue-600 text-white px-4 py-1.5 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors font-medium">
                {savingHistory ? "Saving…" : "Save Configuration"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

type GoogleState = "ok" | "not_set" | "no_access" | "not_found" | "error"
interface GoogleServiceStatus { state: GoogleState; message: string; hint?: string; resolvedSiteUrl?: string }
interface GoogleStatus { account: string; ga4: GoogleServiceStatus; gsc: GoogleServiceStatus }

const GOOGLE_BADGE: Record<GoogleState | "checking" | "unsaved", { label: string; cls: string }> = {
  ok:        { label: "Connected",     cls: "bg-emerald-100 text-emerald-700" },
  not_set:   { label: "Not Connected", cls: "bg-gray-200 text-gray-500" },
  no_access: { label: "No Access",     cls: "bg-red-100 text-red-700" },
  not_found: { label: "Invalid ID",    cls: "bg-red-100 text-red-700" },
  error:     { label: "Error",         cls: "bg-amber-100 text-amber-700" },
  checking:  { label: "Checking…",     cls: "bg-gray-100 text-gray-500" },
  unsaved:   { label: "Save to check", cls: "bg-amber-50 text-amber-700" },
}

/** Badge + explanation from a real Google check, not just "an ID was typed in". */
function googleConnectionView({ status, checking, dirty, onRecheck }: { status: GoogleServiceStatus | null; checking: boolean; dirty: boolean; onRecheck: () => void }) {
  const key = dirty ? "unsaved" : checking || !status ? "checking" : status.state
  const b = GOOGLE_BADGE[key]
  return { badge: <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${b.cls}`}>{b.label}</span>, detail: (
    !dirty && !checking && status && status.state !== "not_set" ? (
      <div className={`mt-2 text-xs rounded-lg px-3 py-2 ${status.state === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"}`}>
        <p>{status.message}</p>
        {status.hint && <p className="mt-1 opacity-80">{status.hint}</p>}
        <button type="button" onClick={onRecheck} className="mt-1 underline font-medium">Check again</button>
      </div>
    ) : null
  ) }
}

export default function ClientDetailPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [client, setClient] = useState<Record<string, string> | null>(null)
  const [tab, setTab] = useState<Tab>("profile")
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [success, setSuccess] = useState("")
  const [kwHistoryKey, setKwHistoryKey] = useState(0)
  const [googleStatus, setGoogleStatus] = useState<GoogleStatus | null>(null)
  const [checkingGoogle, setCheckingGoogle] = useState(true)
  const [savedGoogle, setSavedGoogle] = useState({ ga4: "", gsc: "" })
  const [googleCheckKey, setGoogleCheckKey] = useState(0)

  const logoInputRef = useRef<HTMLInputElement>(null)
  const [form, setForm] = useState({
    name: "", domain: "", username: "", pin: "",
    ga4PropertyId: "", gscSiteUrl: "", status: "",
    industry: "", country: "", assignedTo: "", notes: "", logoUrl: "", themeColor: "", textOnTheme: "",
    rankingConfig: null as RankingConfig | null,
    backlinkMonths: [] as BacklinkMonth[],
    leadsEnabled: false,
  })

  useEffect(() => {
    fetch(`/api/admin/clients/${id}`).then(r => r.json()).then(d => {
      setClient(d)
      const meta = parseNotes(d.notes)
      setForm({
        name: d.name || "", domain: d.domain || "", username: d.username || "", pin: "",
        ga4PropertyId: d.ga4PropertyId || "", gscSiteUrl: d.gscSiteUrl || "", status: d.status || "active",
        industry: meta.industry, country: meta.country, assignedTo: meta.assignedTo, notes: meta.notes, logoUrl: meta.logoUrl, themeColor: meta.themeColor, textOnTheme: meta.textOnTheme,
        rankingConfig: meta.rankingConfig,
        backlinkMonths: meta.backlinkMonths,
        leadsEnabled: !!d.leadsEnabled,
      })
      setSavedGoogle({ ga4: d.ga4PropertyId || "", gsc: d.gscSiteUrl || "" })
      setLoading(false)
    })
  }, [id])

  // Real Google connection check (GA4 + GSC), re-run after each save
  useEffect(() => {
    let cancelled = false
    fetch(`/api/admin/clients/${id}/google-status`).then(r => r.json()).then((d: GoogleStatus) => {
      if (!cancelled) { setGoogleStatus(d?.ga4 ? d : null); setCheckingGoogle(false) }
    }).catch(() => { if (!cancelled) setCheckingGoogle(false) })
    return () => { cancelled = true }
  }, [id, googleCheckKey])
  const recheckGoogle = () => { setCheckingGoogle(true); setGoogleCheckKey(k => k + 1) }
  const ga4View = googleConnectionView({ status: googleStatus?.ga4 ?? null, checking: checkingGoogle, dirty: form.ga4PropertyId !== savedGoogle.ga4, onRecheck: recheckGoogle })
  const gscView = googleConnectionView({ status: googleStatus?.gsc ?? null, checking: checkingGoogle, dirty: form.gscSiteUrl !== savedGoogle.gsc, onRecheck: recheckGoogle })

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true); setError(""); setSuccess("")
    try {
      const body = {
        name: form.name, domain: form.domain, username: form.username, pin: form.pin,
        ga4PropertyId: form.ga4PropertyId, gscSiteUrl: form.gscSiteUrl, status: form.status,
        leadsEnabled: form.leadsEnabled,
        notes: serializeNotes(form.industry, form.country, form.assignedTo, form.notes, form.logoUrl, form.themeColor, form.textOnTheme, form.rankingConfig, form.backlinkMonths),
      }
      const res = await fetch(`/api/admin/clients/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      if (!res.ok) throw new Error((await res.json()).error)
      setSuccess("Saved successfully!")
      setTimeout(() => setSuccess(""), 3000)
      setSavedGoogle({ ga4: form.ga4PropertyId, gsc: form.gscSiteUrl })
      recheckGoogle()
    } catch (e) { setError(e instanceof Error ? e.message : "Error") }
    finally { setSaving(false) }
  }

  const handleBacklinkSave = async (months: BacklinkMonth[]) => {
    const res = await fetch(`/api/admin/clients/${id}/backlinks`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ months }),
    })
    if (!res.ok) {
      let message = "Could not save backlinks"
      try {
        const body = await res.json()
        if (typeof body.error === "string") message = body.error
      } catch {}
      throw new Error(message)
    }
    setForm(f => ({ ...f, backlinkMonths: months }))
  }

  const handleUnlock = async () => {
    await fetch(`/api/admin/clients/${id}/unlock`, { method: "POST" })
    setForm(f => ({ ...f, status: "active" }))
    setSuccess("Account unlocked!")
  }

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      const img = new Image()
      img.onload = () => {
        const canvas = document.createElement("canvas")
        const MAX = 256
        const scale = Math.min(MAX / img.width, MAX / img.height, 1)
        canvas.width = Math.round(img.width * scale)
        canvas.height = Math.round(img.height * scale)
        const ctx = canvas.getContext("2d")
        if (!ctx) return
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        const themeColor = extractDominantColor(ctx, canvas.width, canvas.height)
        const textOnTheme = getContrastText(themeColor)
        setForm(f => ({ ...f, logoUrl: canvas.toDataURL("image/webp", 0.85), themeColor, textOnTheme }))
      }
      img.src = ev.target?.result as string
    }
    reader.readAsDataURL(file)
  }

  const handleDelete = async () => {
    if (!confirm(`Delete "${client?.name}"? This cannot be undone.`)) return
    await fetch(`/api/admin/clients/${id}`, { method: "DELETE" })
    router.push("/admin")
  }

  if (loading) return (
    <div className="p-8">
      <div className="animate-pulse space-y-4">
        <div className="h-4 bg-gray-200 rounded w-32"/>
        <div className="h-8 bg-gray-200 rounded w-64"/>
        <div className="h-64 bg-gray-200 rounded-xl"/>
      </div>
    </div>
  )

  const tabs: { key: Tab; label: string; icon: string }[] = [
    { key: "profile", label: "Profile", icon: "M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" },
    { key: "integrations", label: "Integrations", icon: "M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" },
    { key: "access", label: "Access & Login", icon: "M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" },
    { key: "danger", label: "Danger Zone", icon: "M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" },
  ]

  return (
    <div className="p-8 max-w-3xl">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm mb-6">
        <Link href="/admin" className="text-gray-400 hover:text-gray-600">Dashboard</Link>
        <span className="text-gray-300">/</span>
        <Link href="/admin/clients" className="text-gray-400 hover:text-gray-600">Clients</Link>
        <span className="text-gray-300">/</span>
        <span className="text-gray-700 font-medium">{client?.name}</span>
      </div>

      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="relative group w-12 h-12 cursor-pointer shrink-0" onClick={() => logoInputRef.current?.click()} title="Click to upload logo">
            {form.logoUrl ? (
              <img src={form.logoUrl} alt="" className="w-12 h-12 rounded-xl object-cover border border-gray-200"/>
            ) : (
              <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-blue-500 to-blue-700 text-white text-lg font-bold flex items-center justify-center">
                {client?.name?.charAt(0).toUpperCase()}
              </div>
            )}
            <div className="absolute inset-0 rounded-xl bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
              <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"/>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"/>
              </svg>
            </div>
            <input ref={logoInputRef} type="file" accept="image/*" className="hidden" onChange={handleLogoUpload}/>
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900">{client?.name}</h1>
            <p className="text-sm text-gray-500">{client?.domain}</p>
            <p className="text-xs text-gray-400 mt-0.5">Click logo to upload</p>
          </div>
        </div>
        <div className="flex gap-2">
          <a href={`/client/login?username=${encodeURIComponent(form.username)}`} target="_blank" rel="noopener noreferrer"
            className="flex items-center gap-1.5 px-3 py-2 text-sm border border-gray-200 rounded-lg text-gray-600 hover:bg-gray-50 transition-colors">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"/></svg>
            Login Preview
          </a>
          {form.status === "locked" && (
            <button onClick={handleUnlock} className="flex items-center gap-1.5 px-3 py-2 text-sm bg-amber-100 text-amber-700 rounded-lg hover:bg-amber-200 transition-colors">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 11V7a4 4 0 118 0m-4 8v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2z"/></svg>
              Unlock
            </button>
          )}
        </div>
      </div>

      {/* Status alert if locked */}
      {form.status === "locked" && (
        <div className="mb-5 p-3 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 text-sm">
          <svg className="w-4 h-4 text-red-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/></svg>
          <span className="text-red-700">This account is locked due to too many failed login attempts.</span>
        </div>
      )}

      {error && <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg">{error}</div>}
      {success && <div className="mb-4 p-3 bg-green-50 border border-green-200 text-green-700 text-sm rounded-lg">{success}</div>}

      {/* Tabs */}
      <div className="flex gap-0.5 mb-5 bg-gray-100 p-1 rounded-xl w-fit">
        {tabs.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
              tab === t.key ? "bg-white shadow-sm text-gray-900" : "text-gray-500 hover:text-gray-700"
            }`}>
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d={t.icon}/>
            </svg>
            {t.label}
          </button>
        ))}
      </div>

      <form onSubmit={handleSave}>
        {/* Profile Tab */}
        {tab === "profile" && (
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6 space-y-4">
            <h2 className="font-semibold text-gray-900 text-sm mb-4">Client Profile</h2>

            {/* Logo Upload */}
            <div className="flex items-center gap-4 p-4 bg-slate-50 rounded-xl border border-slate-100">
              <div className="relative group w-16 h-16 cursor-pointer shrink-0" onClick={() => logoInputRef.current?.click()} title="Upload logo">
                {form.logoUrl ? (
                  <img src={form.logoUrl} alt="" className="w-16 h-16 rounded-xl object-cover border border-gray-200 shadow-sm"/>
                ) : (
                  <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-blue-500 to-blue-700 text-white text-2xl font-bold flex items-center justify-center">
                    {form.name?.charAt(0).toUpperCase() || "?"}
                  </div>
                )}
                <div className="absolute inset-0 rounded-xl bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                  <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"/>
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"/>
                  </svg>
                </div>
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold text-gray-700 mb-0.5">Client Logo</div>
                <div className="text-xs text-gray-400 mb-2">PNG, JPG or SVG. Brand color auto-extracted on upload.</div>
                <div className="flex gap-2 mb-2">
                  <button type="button" onClick={() => logoInputRef.current?.click()}
                    className="text-xs bg-white border border-gray-200 text-gray-700 px-3 py-1.5 rounded-lg hover:bg-gray-50 transition-colors font-medium">
                    {form.logoUrl ? "Change Logo" : "Upload Logo"}
                  </button>
                  {form.logoUrl && (
                    <button type="button" onClick={() => setForm(f => ({ ...f, logoUrl: "", themeColor: "", textOnTheme: "" }))}
                      className="text-xs text-red-500 hover:text-red-700 px-2 py-1.5 transition-colors">
                      Remove
                    </button>
                  )}
                </div>
                {form.themeColor && (
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-md border border-gray-200 shrink-0" style={{ background: form.themeColor }}/>
                    <span className="text-xs font-mono text-gray-500">{form.themeColor}</span>
                    <span className="text-xs px-2 py-0.5 rounded-full font-medium" style={{ background: form.themeColor, color: form.textOnTheme }}>
                      Dashboard theme
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5">Client Name *</label>
                <input className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5">Domain *</label>
                <input className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  value={form.domain} onChange={e => setForm({ ...form, domain: e.target.value })} required />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5">Industry</label>
                <select className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                  value={form.industry} onChange={e => setForm({ ...form, industry: e.target.value })}>
                  <option value="">Select industry...</option>
                  {INDUSTRIES.map(i => <option key={i} value={i}>{i}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5">Country</label>
                <input className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="e.g. India, UAE, USA" value={form.country} onChange={e => setForm({ ...form, country: e.target.value })} />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">Assigned SEO Executive</label>
              <input className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="e.g. Ashish Verma" value={form.assignedTo} onChange={e => setForm({ ...form, assignedTo: e.target.value })} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">Status</label>
              <select className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                value={form.status} onChange={e => setForm({ ...form, status: e.target.value })}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="locked">Locked</option>
              </select>
            </div>

            {/* Leads Enable Toggle */}
            <div className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-100">
              <div>
                <div className="text-sm font-semibold text-gray-800">Enable Leads</div>
                <div className="text-xs text-gray-500 mt-0.5">Show the Leads tab in the client dashboard so they can view enquiries</div>
              </div>
              <button
                type="button"
                onClick={() => setForm(f => ({ ...f, leadsEnabled: !f.leadsEnabled }))}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 ${form.leadsEnabled ? "bg-blue-600" : "bg-gray-200"}`}
                role="switch"
                aria-checked={form.leadsEnabled}
              >
                <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${form.leadsEnabled ? "translate-x-6" : "translate-x-1"}`} />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">Internal Notes</label>
              <textarea className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                rows={3} placeholder="Internal notes about this client..." value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} />
            </div>
            <div className="flex items-center justify-end pt-2">
              <button type="submit" disabled={saving}
                className="bg-blue-600 text-white px-6 py-2.5 rounded-lg text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors">
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        )}

        {/* Integrations Tab */}
        {tab === "integrations" && (
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6 space-y-5">
            <h2 className="font-semibold text-gray-900 text-sm mb-4">Google Integrations</h2>

            <div className="flex items-start gap-4 p-4 rounded-xl border border-gray-100 bg-gray-50">
              {/* Google Analytics icon */}
              <div className="w-10 h-10 rounded-xl bg-white border border-gray-100 flex items-center justify-center shrink-0 shadow-sm p-1.5">
                <svg viewBox="26 -29 130 60" className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
                  <linearGradient id="ga4-g" gradientUnits="userSpaceOnUse" x1="56" y1="24" x2="99" y2="24">
                    <stop offset="0" stopColor="#e96f0b"/><stop offset="1" stopColor="#f37901"/>
                  </linearGradient>
                  <rect x="30" y="-23" width="16" height="52" rx="8" fill="#f9ab00"/>
                  <rect x="54" y="-4" width="16" height="33" rx="8" fill="url(#ga4-g)"/>
                  <circle cx="42" cy="22" r="8" fill="#e37400"/>
                </svg>
              </div>
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-1">
                  <p className="text-sm font-semibold text-gray-900">Google Analytics 4</p>
                  {ga4View.badge}
                </div>
                <p className="text-xs text-gray-500 mb-3">Powers: Traffic sources, conversions, engagement time, AI traffic analysis</p>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Property ID</label>
                <input className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                  placeholder="e.g. 390504767" value={form.ga4PropertyId} onChange={e => setForm({ ...form, ga4PropertyId: e.target.value })} />
                {ga4View.detail}
              </div>
            </div>

            <div className="flex items-start gap-4 p-4 rounded-xl border border-gray-100 bg-gray-50">
              {/* Google Search Console icon */}
              <div className="w-10 h-10 rounded-xl bg-white border border-gray-100 flex items-center justify-center shrink-0 shadow-sm p-1">
                <svg viewBox="0 0 296 264" className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
                  <path d="M272 264H24a24 24 0 01-24-24V83L41 42h214L296 83v157a24 24 0 01-24 24z" fill="#e6e7e8"/>
                  <path d="M0 127V83L41 42h214L296 83v44z" fill="#d0d1d2"/>
                  <rect x="34" y="84" width="228" height="180" rx="10" fill="#458cf5"/>
                  <rect x="34" y="127" width="228" height="137" fill="#fff"/>
                  <rect x="49" y="143" width="76" height="85" fill="#d2d3d4"/>
                  <rect x="49" y="247" width="98" height="17" fill="#d2d3d4"/>
                  <path d="M213 232v32h-42v-31a49.5 49.5 0 01-1-90V190l21 13 22-13v-47a49.5 49.5 0 010 89z" fill="#505050"/>
                  <circle cx="57" cy="103" r="8.5" fill="#e6e7e8"/>
                  <circle cx="82" cy="103" r="8.5" fill="#e6e7e8"/>
                </svg>
              </div>
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-1">
                  <p className="text-sm font-semibold text-gray-900">Google Search Console</p>
                  {gscView.badge}
                </div>
                <p className="text-xs text-gray-500 mb-3">Powers: Keywords, impressions, CTR, position, health score calculation</p>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Site URL</label>
                <input className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                  placeholder="e.g. https://example.com/ or sc-domain:example.com" value={form.gscSiteUrl} onChange={e => setForm({ ...form, gscSiteUrl: e.target.value })} />
                {gscView.detail}
              </div>
            </div>

            <KeywordRankingsCard clientId={id} slug={client?.slug ?? ""} config={form.rankingConfig} refreshKey={kwHistoryKey}
              onConfigChange={(cfg) => setForm(f => ({ ...f, rankingConfig: cfg }))} />

            <RankingConfigCard clientId={id} config={form.rankingConfig} onSave={(cfg) => setForm(f => ({ ...f, rankingConfig: cfg }))} onHistorySaved={() => setKwHistoryKey(k => k + 1)} />

            <BacklinksCard months={form.backlinkMonths} onSave={handleBacklinkSave} />

            <div className="flex items-center justify-end pt-2">
              <button type="submit" disabled={saving}
                className="bg-blue-600 text-white px-6 py-2.5 rounded-lg text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors">
                {saving ? "Saving..." : "Save Integrations"}
              </button>
            </div>
          </div>
        )}

        {/* Access Tab */}
        {tab === "access" && (
          <div className="space-y-4">
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6 space-y-4">
              <h2 className="font-semibold text-gray-900 text-sm mb-4">Login Credentials</h2>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">Username *</label>
                  <input className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                    value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} required />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">New PIN <span className="text-gray-400 font-normal">(leave blank to keep)</span></label>
                  <input type="password" className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    placeholder="Enter new PIN to change" value={form.pin} onChange={e => setForm({ ...form, pin: e.target.value })} />
                </div>
              </div>
              <div className="flex items-center justify-end pt-2">
                <button type="submit" disabled={saving}
                  className="bg-blue-600 text-white px-6 py-2.5 rounded-lg text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors">
                  {saving ? "Saving..." : "Update Credentials"}
                </button>
              </div>
            </div>

            <div className="bg-gray-50 rounded-xl border border-gray-100 p-5">
              <h3 className="text-sm font-semibold text-gray-900 mb-3">Client Login Info</h3>
              <div className="space-y-2 text-sm">
                <div className="flex gap-2 items-center">
                  <span className="text-gray-500 w-24 shrink-0 text-xs">Dashboard URL</span>
                  <span className="font-mono text-blue-600 text-xs break-all">
                    {typeof window !== "undefined" ? window.location.origin : ""}/client/login
                  </span>
                </div>
                <div className="flex gap-2 items-center">
                  <span className="text-gray-500 w-24 shrink-0 text-xs">Username</span>
                  <span className="font-mono text-gray-800 text-xs">{form.username}</span>
                </div>
                <div className="flex gap-2 items-center">
                  <span className="text-gray-500 w-24 shrink-0 text-xs">PIN</span>
                  <span className="text-gray-400 text-xs">Hidden (set above to change)</span>
                </div>
              </div>
              <div className="mt-3 flex gap-2">
                <a href={`/client/login?username=${encodeURIComponent(form.username)}`} target="_blank" rel="noopener noreferrer"
                  className="text-xs text-blue-600 hover:underline">Open login page →</a>
                <button type="button" onClick={() => {
                  const url = `${window.location.origin}/client/login?username=${encodeURIComponent(form.username)}`
                  navigator.clipboard.writeText(url)
                }} className="text-xs text-gray-500 hover:text-gray-700 hover:underline">Copy URL</button>
              </div>
            </div>
          </div>
        )}
      </form>

      {/* Danger Zone (no form wrapping needed) */}
      {tab === "danger" && (
        <div className="bg-white rounded-xl border border-red-200 shadow-sm p-6">
          <h2 className="font-semibold text-red-600 text-sm mb-4">Danger Zone</h2>
          <div className="space-y-4">
            {form.status === "locked" && (
              <div className="flex items-center justify-between p-4 border border-gray-100 rounded-lg">
                <div>
                  <p className="text-sm font-semibold text-gray-900">Unlock Account</p>
                  <p className="text-xs text-gray-500">Remove the login lock caused by failed PIN attempts</p>
                </div>
                <button onClick={handleUnlock}
                  className="bg-emerald-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-emerald-700 transition-colors">
                  Unlock
                </button>
              </div>
            )}
            <div className="flex items-center justify-between p-4 border border-red-100 bg-red-50 rounded-lg">
              <div>
                <p className="text-sm font-semibold text-red-700">Delete Client</p>
                <p className="text-xs text-red-500">Permanently remove this client and all their data. Cannot be undone.</p>
              </div>
              <button onClick={handleDelete}
                className="bg-red-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-red-700 transition-colors">
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
