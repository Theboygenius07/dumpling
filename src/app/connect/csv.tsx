"use client";
import { useMemo, useRef, useState } from "react";
import { FileSpreadsheet, Upload } from "lucide-react";
import type { Source } from "@/lib/types";
import { CSV_BATCH, FIELDS, FIELD_LABEL, MAX_CSV_ROWS, guessColumns, parseCsv, type Field } from "@/lib/inbound/shared";
import { post } from "../ui";

// A spreadsheet of feedback you already have: read here in the browser, mapped,
// previewed, then sent in batches of 50 so a long file shows its progress.

type Sheet = { name: string; headers: string[]; rows: string[][]; more: number };

export function CsvImport({ src, reload, say }: { src: Source; reload: () => Promise<void>; say: (m: string) => void }) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [cols, setCols] = useState<Partial<Record<Field, number>>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [result, setResult] = useState<{ filed: number; duplicates: number; skipped: number } | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function read(file: File) {
    if (file.size > 10_000_000) return say("That file is over 10MB. Split it, or keep the columns you need.");
    const all = parseCsv(await file.text());
    if (all.length < 2) return say("That file needs a header row and at least one row of feedback.");
    const [headers, ...rows] = all;
    const h = headers!.map((x, i) => x.trim() || `Column ${i + 1}`);
    setSheet({ name: file.name, headers: h, rows: rows.slice(0, MAX_CSV_ROWS), more: Math.max(0, rows.length - MAX_CSV_ROWS) });
    setCols(guessColumns(h, rows.slice(0, 20)));
    setResult(null);
    setDone(0);
  }

  const mapped = useMemo(() => (sheet ? sheet.rows.map((r) => Object.fromEntries(FIELDS.filter((f) => cols[f] != null).map((f) => [f, r[cols[f]!] ?? ""])) as Partial<Record<Field, string>>) : []), [sheet, cols]);
  const usable = mapped.filter((r) => (r.text ?? "").trim().length >= 2).length;
  const shownFields = FIELDS.filter((f) => cols[f] != null);

  async function run() {
    if (!sheet) return;
    setBusy(true);
    setDone(0);
    const total = { filed: 0, duplicates: 0, skipped: 0 };
    try {
      for (let i = 0; i < mapped.length; i += CSV_BATCH) {
        const r = await post<typeof total>("/api/import-csv", { id: src.id, rows: mapped.slice(i, i + CSV_BATCH) });
        total.filed += r.filed; total.duplicates += r.duplicates; total.skipped += r.skipped;
        setDone(Math.min(mapped.length, i + CSV_BATCH));
      }
      setResult(total);
      say(`Imported ${total.filed} ${total.filed === 1 ? "note" : "notes"}.`);
    } catch (e) {
      setResult(total);
      say((e as Error).message);
    } finally {
      setBusy(false);
      await reload();
    }
  }

  return (
    <div className="stack-16">
      <p className="small muted">Feedback you already have: survey exports, app-store reviews, a support backlog. Up to {MAX_CSV_ROWS.toLocaleString("en-GB")} rows at a time. A row already imported is skipped, so the same file can be sent twice.</p>
      <div
        className={`in-drop${over ? " over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) void read(f); }}
      >
        <FileSpreadsheet size={18} />
        <span className="small">{sheet ? <><b>{sheet.name}</b> · {sheet.rows.length.toLocaleString("en-GB")} rows{sheet.more ? `, and ${sheet.more.toLocaleString("en-GB")} more left out` : ""}</> : "Drop a CSV here, or"}</span>
        <button className="btn sm" onClick={() => input.current?.click()} disabled={busy}><Upload size={13} />{sheet ? "Choose another" : "Choose a file"}</button>
        <input ref={input} type="file" accept=".csv,text/csv,.tsv,text/tab-separated-values" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ""; }} />
      </div>

      {sheet && (
        <>
          <div className="field">
            <div className="label"><span>Which column is which</span><span className="muted">Guessed from the headers</span></div>
            <div className="in-map">
              {FIELDS.map((f) => (
                <label key={f} className="in-map-row">
                  <span className="small">{FIELD_LABEL[f]}{f === "text" && <span className="muted"> · required</span>}</span>
                  <select className="select" value={cols[f] ?? ""} onChange={(e) => setCols({ ...cols, [f]: e.target.value === "" ? undefined : Number(e.target.value) })} aria-label={`${FIELD_LABEL[f]} column`}>
                    <option value="">Not used</option>
                    {sheet.headers.map((h, i) => <option key={i} value={i}>{h}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </div>

          <div className="field">
            <div className="label"><span>The first 5 rows, as notes</span><span className="muted">{usable.toLocaleString("en-GB")} of {mapped.length.toLocaleString("en-GB")} have words to file</span></div>
            <div className="in-table-wrap">
              <table className="in-table">
                <thead><tr>{shownFields.map((f) => <th key={f}>{FIELD_LABEL[f]}</th>)}</tr></thead>
                <tbody>
                  {mapped.slice(0, 5).map((r, i) => (
                    <tr key={i}>{shownFields.map((f) => <td key={f} className={f === "text" ? "wide" : ""}>{r[f] || <span className="muted">none</span>}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="row" style={{ flexWrap: "wrap" }}>
            <button className="btn primary" disabled={busy || cols.text == null || !usable} onClick={run}>{busy ? `Importing ${done.toLocaleString("en-GB")} of ${mapped.length.toLocaleString("en-GB")}` : `Import ${usable.toLocaleString("en-GB")} ${usable === 1 ? "row" : "rows"}`}</button>
            {busy && <progress className="in-progress" max={mapped.length} value={done} aria-label="Import progress" />}
          </div>
          {result && (
            <p className="small" role="status">
              Filed {result.filed.toLocaleString("en-GB")} {result.filed === 1 ? "note" : "notes"}.
              {result.duplicates ? ` ${result.duplicates.toLocaleString("en-GB")} were already here.` : ""}
              {result.skipped ? ` ${result.skipped.toLocaleString("en-GB")} had no words and were left out.` : ""} Each one is read and grouped like a tester’s note; find them in Review.
            </p>
          )}
        </>
      )}
    </div>
  );
}
