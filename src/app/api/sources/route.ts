import { access } from "@/lib/access";
import { IngestError, ingest } from "@/lib/ingest";
import { addressOf, dropSourceData, lastOf, needsPlan, newSecret, saveLast, setAddress, setSecret, shortKey } from "@/lib/inbound/common";
import { CONFIG_KEYS, DEFAULT_NAME, SECRET_KEYS } from "@/lib/inbound/shared";
import { fieldsOf } from "@/lib/inbound/typeform";
import { mapOne, mappingOf, parseBody } from "@/lib/inbound/webhook";
import { change, isDemo, read, uid } from "@/lib/store";
import { ensureSources, newKey } from "@/lib/sources";
import { LimitError, effectivePlan, limitResponse, teamOf } from "@/lib/teams";
import type { Source, SourceKind } from "@/lib/types";

export const dynamic = "force-dynamic";

const KINDS: SourceKind[] = ["widget", "api", "webhook", "email", "slack", "intercom", "zendesk", "typeform", "csv"];

type Body = {
  action?: "create" | "rotate" | "remove" | "pause" | "rename" | "config" | "secret" | "generate" | "test";
  id?: string;
  name?: string;
  kind?: SourceKind;
  paused?: boolean;
  config?: Record<string, string>;
  secret?: string;
  value?: string | null;
  payload?: string;
  file?: boolean;
};

class Oops extends Error {}

/** What the setup panel needs that the workspace document doesn't carry: the last payload, the email address. */
export async function GET(req: Request) {
  const a = await access(req, "manage");
  if (a instanceof Response) return a;
  const id = new URL(req.url).searchParams.get("id");
  const src = id ? (await read(a.ws))?.sources?.find((x) => x.id === id) : null;
  const last = src ? await lastOf(src.id) : null;
  return Response.json({
    emailDomain: process.env.INBOUND_EMAIL_DOMAIN || null,
    address: src?.config?.address ? addressOf(src.config.address) : null,
    last,
    fields: src?.kind === "typeform" && last ? fieldsOf(last.body) : [],
  });
}

/** This workspace's connections. Rotating a key cuts off the old one at once. Secrets go in and never come out. */
export async function POST(req: Request) {
  const a = await access(req, "manage");
  if (a instanceof Response) return a;
  const b = (await req.json().catch(() => null)) as Body | null;
  try {
    const gate = async (kind: SourceKind) => {
      if (!needsPlan(kind) || isDemo(a.ws)) return;
      const t = await teamOf(a.ws);
      if (!effectivePlan(t).api) throw new LimitError(`${DEFAULT_NAME[kind]} comes with Dumpling’s Team plan, with the intake API and every connected app. The feedback button works on every plan.`, { kind: "api", max: 0, plan: t.plan });
    };

    if (b?.action === "create") {
      const kind = b.kind && KINDS.includes(b.kind) ? b.kind : "widget";
      await gate(kind);
      const short = kind === "email" ? shortKey() : null;
      const src = await change(a.ws, (s) => {
        const list = ensureSources(s);
        const base = (b.name?.trim() || DEFAULT_NAME[kind]).slice(0, 60);
        const taken = new Set(list.map((x) => x.name));
        let name = base;
        for (let n = 2; taken.has(name); n++) name = `${base} ${n}`;
        const config: Record<string, string> = kind === "slack" ? { reactions: "bug,dumpling" } : kind === "intercom" ? { when: "tagged", tag: "bug" } : short ? { address: short } : {};
        const out: Source = { id: uid("src"), name, kind, key: newKey(), createdAt: new Date().toISOString(), count: 0, lastAt: null, ...(Object.keys(config).length ? { config } : {}) };
        list.push(out);
        return out;
      });
      if (short) await setAddress(short, src.key);
      return Response.json({ ok: true, out: src });
    }

    if (b?.action === "test") {
      const s = await read(a.ws);
      const src = s?.sources?.find((x) => x.id === b.id);
      if (!src) throw new Oops("That connection isn’t here any more.");
      if (src.kind !== "webhook") throw new Oops("Tests are for webhooks.");
      let body: unknown;
      try { body = parseBody(b.payload ?? "", "application/json"); }
      catch { throw new Oops("That isn’t JSON. Paste what your tool sends."); }
      await saveLast(src.id, "application/json", b.payload ?? "");
      const one = Array.isArray(body) ? body[0] : body;
      const { note, used } = mapOne(one, mappingOf(src.config));
      if (!b.file || !note) return Response.json({ ok: true, note, used });
      await gate(src.kind);
      const out = await ingest(a.ws, src.key, note);
      return Response.json({ ok: true, note, used, filed: out ? { id: out.feedback.id, duplicate: out.duplicate } : null });
    }

    if (b?.action === "secret" || b?.action === "generate") {
      // Secrets live outside the workspace document, so they're written first, outside its transaction.
      const src = (await read(a.ws))?.sources?.find((x) => x.id === b.id);
      if (!src || src.kind === "chalk") throw new Oops("That connection isn’t here any more.");
      const name = b.secret ?? "signing";
      if (!(SECRET_KEYS[src.kind] ?? []).includes(name)) throw new Oops("That isn’t a setting this connection has.");
      const value = b.action === "generate" ? newSecret() : b.value?.trim() || null;
      if (value && value.length > 500) throw new Oops("That’s longer than any key we know.");
      const names = await setSecret(a.ws, src.id, name, value);
      const out = await change(a.ws, (s) => {
        const at = s.sources?.find((x) => x.id === src.id);
        if (!at) throw new Oops("That connection isn’t here any more.");
        at.config = { ...at.config, secrets: names.join(",") };
        if (!names.length) delete at.config.secrets;
        return at;
      });
      // A generated secret is shown once, now, and never again.
      return Response.json({ ok: true, out, generated: b.action === "generate" ? value : undefined });
    }

    let drop: Source | null = null;
    let address: { short: string; key: string | null } | null = null;
    let oldAddress: string | null = null;
    const out = await change(a.ws, (s) => {
      const list = ensureSources(s);
      const src = list.find((x) => x.id === b?.id);
      if (!src) throw new Oops("That connection isn’t here any more.");
      if (src.kind === "chalk") throw new Oops("This connector reads chalk’s own log, so it has no key.");
      switch (b?.action) {
        case "rotate":
          src.key = newKey();
          if (src.kind === "email") {
            oldAddress = src.config?.address ?? null;
            const short = shortKey();
            src.config = { ...src.config, address: short };
            address = { short, key: src.key };
          }
          return src;
        case "remove":
          s.sources = list.filter((x) => x.id !== src.id);
          drop = src;
          return { id: src.id };
        case "pause":
          src.paused = !!b.paused;
          return src;
        case "rename": {
          const name = b.name?.trim().slice(0, 60);
          if (!name) throw new Oops("Give it a name.");
          src.name = name;
          return src;
        }
        case "config": {
          const allowed = CONFIG_KEYS[src.kind] ?? [];
          const next = { ...src.config };
          for (const [k, v] of Object.entries(b.config ?? {})) {
            if (!allowed.includes(k)) continue;
            const val = String(v ?? "").trim().slice(0, 200);
            if (val) next[k] = val;
            else delete next[k];
          }
          src.config = next;
          return src;
        }
        default:
          throw new Oops("Nothing to do.");
      }
    });
    if (drop) await dropSourceData(drop);
    if (address) {
      const ad = address as { short: string; key: string | null };
      await setAddress(ad.short, ad.key);
      if (oldAddress) await setAddress(oldAddress, null);
    }
    return Response.json({ ok: true, out });
  } catch (e) {
    if (e instanceof LimitError) return limitResponse(e);
    if (e instanceof Oops || e instanceof IngestError) return Response.json({ message: e.message }, { status: 400 });
    if (e instanceof Error && /^That connection|^Name the/.test(e.message)) return Response.json({ message: e.message }, { status: 400 });
    console.error("[dumpling] sources failed:", e);
    return Response.json({ message: "That didn’t work. Try again." }, { status: 500 });
  }
}
