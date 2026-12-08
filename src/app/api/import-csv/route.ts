import { createHash } from "node:crypto";
import { access } from "@/lib/access";
import { ingest, type Incoming } from "@/lib/ingest";
import { CSV_BATCH, FIELDS, type Field } from "@/lib/inbound/shared";
import { isoOf } from "@/lib/inbound/common";
import { isDemo, read } from "@/lib/store";
import { LimitError, effectivePlan, limitResponse, teamOf } from "@/lib/teams";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// A CSV import, sent by the Connect page in batches of up to 50 rows that it has
// already read and mapped. Each row is filed like any other note; a row seen
// before (by its id column, or by its words) is skipped.

type Row = Partial<Record<Field, string>>;

export async function POST(req: Request) {
  const a = await access(req, "manage");
  if (a instanceof Response) return a;
  const b = (await req.json().catch(() => null)) as { id?: string; rows?: Row[] } | null;
  const src = (await read(a.ws))?.sources?.find((x) => x.id === b?.id);
  if (!src || src.kind !== "csv") return Response.json({ message: "That import isn’t here any more." }, { status: 404 });
  if (!isDemo(a.ws)) {
    const t = await teamOf(a.ws);
    if (!effectivePlan(t).api) return limitResponse(new LimitError("Importing a CSV comes with Dumpling’s Team plan, with every connected app.", { kind: "api", max: 0, plan: t.plan }));
  }
  const rows = Array.isArray(b?.rows) ? b.rows.slice(0, CSV_BATCH) : [];
  let filed = 0, duplicates = 0, skipped = 0;
  for (const r of rows) {
    const clean = Object.fromEntries(FIELDS.map((f) => [f, typeof r?.[f] === "string" ? r[f]!.trim() : ""])) as Record<Field, string>;
    if (clean.text.length < 2) { skipped += 1; continue; }
    const rating = Number(clean.rating);
    const note: Incoming = {
      text: clean.text,
      name: clean.name || undefined,
      email: clean.email || undefined,
      kind: clean.kind || undefined,
      page: clean.page || null,
      rating: clean.rating && Number.isFinite(rating) ? rating : null,
      url: clean.url || undefined,
      at: isoOf(clean.at),
      externalId: clean.externalId || `row_${createHash("sha1").update(JSON.stringify([clean.text, clean.name, clean.email, clean.at])).digest("hex").slice(0, 20)}`,
      provider: "csv",
    };
    const out = await ingest(a.ws, src.key, note);
    if (!out) return Response.json({ message: "That import is paused." }, { status: 409 });
    if (out.duplicate) duplicates += 1;
    else filed += 1;
  }
  return Response.json({ ok: true, filed, duplicates, skipped });
}
