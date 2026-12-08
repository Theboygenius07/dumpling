"use client";
import { useEffect, useState } from "react";
import { KeyRound, RefreshCw } from "lucide-react";
import type { Source } from "@/lib/types";
import { FIELDS, FIELD_LABEL, ZENDESK_BODY, slackManifest, type Field } from "@/lib/inbound/shared";
import { Dots, ago, post } from "../ui";
import { CsvImport } from "./csv";
import { Code, ConfigField, CopyLine, SecretField, Steps, secretsSet } from "./parts";

export type Detail = {
  emailDomain: string | null;
  address: string | null;
  last: { at: string; type: string; body: string; truncated: boolean } | null;
  fields: { ref: string; title: string; type: string }[];
};

type P = { src: Source; origin: string; product: string; detail: Detail | null; reload: () => Promise<void>; say: (m: string) => void };

const hookUrl = (origin: string, src: Source) => `${origin}/api/in/${src.kind}/${src.key}`;

export function Setup(p: P) {
  switch (p.src.kind) {
    case "api": return <ApiSetup {...p} />;
    case "webhook": return <WebhookSetup {...p} />;
    case "email": return <EmailSetup {...p} />;
    case "slack": return <SlackSetup {...p} />;
    case "intercom": return <IntercomSetup {...p} />;
    case "zendesk": return <ZendeskSetup {...p} />;
    case "typeform": return <TypeformSetup {...p} />;
    case "csv": return <CsvImport src={p.src} reload={p.reload} say={p.say} />;
    default: return null;
  }
}

/** Two columns: the steps, and what arrived. */
function Split({ children, aside }: { children: React.ReactNode; aside: React.ReactNode }) {
  return <div className="in-split"><div className="stack-16">{children}</div><div className="stack-16">{aside}</div></div>;
}

function Last({ detail, empty }: { detail: Detail | null; empty: string }) {
  if (!detail) return <div className="in-last"><Dots /></div>;
  const l = detail.last;
  let body = l?.body ?? "";
  try { body = JSON.stringify(JSON.parse(body), null, 2); } catch { /* not JSON: shown as it came */ }
  return (
    <div className="in-last">
      <div className="label row between"><span>Last payload received</span>{l && <span className="muted">{ago(l.at)}</span>}</div>
      {l ? <pre className="in-pre mono">{body}{l.truncated ? "\n…" : ""}</pre> : <p className="small muted">{empty}</p>}
    </div>
  );
}

/** A secret Dumpling makes, shown once. */
function Generated({ src, label, onDone, say }: { src: Source; label: string; onDone: () => Promise<void>; say: (m: string) => void }) {
  const [shown, setShown] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = secretsSet(src).has("signing");
  async function make() {
    if (set && !confirm("Make a new secret? The old one stops working at once.")) return;
    setBusy(true);
    try {
      const r = await post<{ generated: string }>("/api/sources", { action: "generate", id: src.id, secret: "signing" });
      setShown(r.generated);
      await onDone();
    } catch (e) { say((e as Error).message); }
    finally { setBusy(false); }
  }
  async function off() {
    if (!confirm("Stop checking signatures? Anyone with the URL can then send notes.")) return;
    setBusy(true);
    try { await post("/api/sources", { action: "secret", id: src.id, secret: "signing", value: null }); setShown(null); await onDone(); say("Signing is off."); }
    catch (e) { say((e as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <div className="field">
      <div className="label"><span>{label}</span>{set && <span className="in-set"><KeyRound size={12} />On</span>}</div>
      {shown ? (
        <>
          <Code lang="Secret" text={shown} />
          <span className="small muted">Shown once. Copy it into the other tool now; this page won’t show it again.</span>
        </>
      ) : (
        <div className="row" style={{ flexWrap: "wrap" }}>
          <button className="btn" disabled={busy} onClick={make}><RefreshCw size={14} />{set ? "Make a new secret" : "Make a secret"}</button>
          {set && <button className="btn ghost" disabled={busy} onClick={off}>Turn off</button>}
        </div>
      )}
    </div>
  );
}

// ---------- the intake API ----------

function ApiSetup({ src, origin }: P) {
  const curl = `curl -X POST ${origin}/api/intake \\\n  -H "Authorization: Bearer ${src.key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"text": "The share link asks my friend to sign in", "kind": "problem", "name": "Ada", "email": "ada@example.com", "page": "/board/123"}'`;
  return (
    <Split aside={<div className="in-aside small"><b>Fields</b><dl className="in-dl"><dt className="mono">text</dt><dd>What happened, in their words. Required.</dd><dt className="mono">kind</dt><dd>problem, idea, praise or question.</dd><dt className="mono">name, email</dt><dd>Who said it, so their notes stay together.</dd><dt className="mono">page, rating</dt><dd>Where they were, and a score if you ask for one.</dd></dl></div>}>
      <p className="small muted">For app-store reviews, support tickets or anything else your own server already collects. Send one note per request.</p>
      <Code lang="Shell" text={curl} />
    </Split>
  );
}

// ---------- webhook ----------

const EXAMPLE = `{
  "message": "Checkout hangs after I press Pay",
  "user": { "name": "Ada Lovelace", "email": "ada@example.com" },
  "page": "/checkout",
  "id": "zap_1042"
}`;

function WebhookSetup({ src, origin, detail, reload, say }: P) {
  const url = hookUrl(origin, src);
  const [map, setMap] = useState<Partial<Record<Field, string>>>(() => Object.fromEntries(FIELDS.map((f) => [f, src.config?.[`map.${f}`] ?? ""])));
  const [payload, setPayload] = useState(EXAMPLE);
  const [result, setResult] = useState<{ note: Record<string, unknown> | null; used: Partial<Record<Field, string>>; filed?: { id: string; duplicate: boolean } | null } | null>(null);
  const [busy, setBusy] = useState(false);
  // The last real payload is the best thing to test the mapping against.
  useEffect(() => { if (detail?.last?.body) setPayload((p) => (p === EXAMPLE ? prettify(detail.last!.body) : p)); }, [detail?.last?.body]);

  const dirty = FIELDS.some((f) => (map[f] ?? "") !== (src.config?.[`map.${f}`] ?? ""));

  async function saveMap() {
    setBusy(true);
    try {
      await post("/api/sources", { action: "config", id: src.id, config: Object.fromEntries(FIELDS.map((f) => [`map.${f}`, map[f] ?? ""])) });
      await reload();
      say("Mapping saved.");
    } catch (e) { say((e as Error).message); }
    finally { setBusy(false); }
  }
  async function test(file: boolean) {
    setBusy(true);
    try {
      if (dirty) await post("/api/sources", { action: "config", id: src.id, config: Object.fromEntries(FIELDS.map((f) => [`map.${f}`, map[f] ?? ""])) });
      const r = await post<NonNullable<typeof result>>("/api/sources", { action: "test", id: src.id, payload, file });
      setResult(r);
      await reload();
      if (file && r.filed) say(r.filed.duplicate ? "Already filed: same id as before." : "Filed. It’s in Review.");
    } catch (e) { say((e as Error).message); setResult(null); }
    finally { setBusy(false); }
  }
  const curl = `curl -X POST ${url} \\\n  -H "Content-Type: application/json" \\\n  -d '{"message": "Checkout hangs after I press Pay", "user": {"email": "ada@example.com"}}'`;

  return (
    <Split aside={
      <>
        <div className="field">
          <div className="label">Send a test</div>
          <textarea className="textarea mono in-json" rows={9} value={payload} onChange={(e) => setPayload(e.target.value)} spellCheck={false} aria-label="Test payload" />
          <div className="row" style={{ marginTop: 8, flexWrap: "wrap" }}>
            <button className="btn" disabled={busy} onClick={() => test(false)}>Preview the note</button>
            <button className="btn ghost" disabled={busy} onClick={() => test(true)}>File it</button>
          </div>
        </div>
        {result && (
          <div className="in-result">
            {result.note ? (
              <dl className="in-dl">
                {FIELDS.filter((f) => result.note![f] != null && result.note![f] !== "").map((f) => (
                  <div key={f} className="in-dl-row"><dt>{FIELD_LABEL[f]}<span className="mono muted"> {result.used[f]}</span></dt><dd>{String(result.note![f])}</dd></div>
                ))}
              </dl>
            ) : <p className="small">No note text found. Map the field that holds it.</p>}
          </div>
        )}
        <Last detail={detail} empty="Nothing yet. Point your tool at the URL and send one, or test with the box above." />
      </>
    }>
      <CopyLine label="Webhook URL" value={url} hint="POST JSON here from Zapier, Make, n8n or your own server. An array sends up to 50 notes at once." />
      <div className="field">
        <div className="label"><span>Map the fields</span><span className="muted">Dot paths, like user.email</span></div>
        <div className="in-map">
          {FIELDS.map((f) => (
            <label key={f} className="in-map-row">
              <span className="small">{FIELD_LABEL[f]}{f === "text" && <span className="muted"> · required</span>}</span>
              <input className="input mono" value={map[f] ?? ""} onChange={(e) => setMap({ ...map, [f]: e.target.value })} placeholder={PLACEHOLDER[f]} aria-label={`${FIELD_LABEL[f]} path`} />
            </label>
          ))}
        </div>
        <div className="row" style={{ marginTop: 8 }}>
          <button className="btn" disabled={busy || !dirty} onClick={saveMap}>Save mapping</button>
          <span className="small muted">Left blank, Dumpling looks in the usual places.</span>
        </div>
      </div>
      <Generated src={src} label="Signing (optional)" onDone={reload} say={say} />
      <p className="small muted">With signing on, send <span className="mono">X-Dumpling-Signature: sha256=</span> and the hex HMAC-SHA256 of the raw body. Unsigned requests are refused.</p>
      <Code lang="Shell" text={curl} />
    </Split>
  );
}

const PLACEHOLDER: Record<Field, string> = {
  text: "text, message, feedback…",
  name: "name, user.name…",
  email: "email, user.email…",
  kind: "kind, type…",
  page: "page, path…",
  rating: "rating, score…",
  url: "a link back to it",
  externalId: "id",
  at: "created_at",
};

const prettify = (s: string) => { try { return JSON.stringify(JSON.parse(s), null, 2); } catch { return s; } };

// ---------- email ----------

function EmailSetup({ src, origin, detail, reload, say }: P) {
  const url = hookUrl(origin, src);
  const saved = async (m: string) => { await reload(); say(m); };
  return (
    <Split aside={<Last detail={detail} empty="Nothing yet. Forward an email to try it." />}>
      {detail?.address ? (
        <CopyLine label="Forward feedback to" value={detail.address} hint="Forward, CC or BCC. The subject and the words become the note. Quoted replies and signatures are cut, and a forwarded message keeps its original sender." />
      ) : (
        <p className="small muted">Each email becomes a note: the subject and the words, with quoted replies and signatures cut. A forwarded message keeps its original sender.</p>
      )}
      <div className="stack">
        <h3>{detail?.address ? "Or use your own email service" : "Connect your email service"}</h3>
        <p className="small muted">Point its inbound webhook here. Postmark, Resend and SendGrid are read as they send.</p>
        <CopyLine label="Inbound webhook URL" value={url} />
        <Steps>
          <li><b>Postmark.</b> Servers › your server › Inbound stream › Settings › Webhook: paste the URL. For basic auth, save a username and password below and put them in the URL as <span className="mono">https://user:pass@…</span></li>
          <li><b>Resend.</b> Webhooks › Add endpoint › event <span className="mono">email.received</span>. Paste its signing secret and an API key with receiving access below: the webhook carries no body, so Dumpling reads it from Resend.</li>
          <li><b>SendGrid.</b> Settings › Inbound Parse › Add host and URL. Leave “Send raw” off.</li>
        </Steps>
      </div>
      <SecretField src={src} name="signing" label="Resend signing secret" placeholder="whsec_…" onSaved={saved} />
      <SecretField src={src} name="apiKey" label="Resend API key" placeholder="re_…" onSaved={saved} />
      <SecretField src={src} name="basic" label="Basic auth" placeholder="username:password" hint="Optional, for Postmark or SendGrid. Requests without it are refused." onSaved={saved} />
    </Split>
  );
}

// ---------- Slack ----------

function SlackSetup({ src, origin, product, detail, reload, say }: P) {
  const url = hookUrl(origin, src);
  const saved = async (m: string) => { await reload(); say(m); };
  const manifest = slackManifest(url, product);
  return (
    <Split aside={
      <>
        <Code lang="Slack app manifest" text={manifest} />
        <Last detail={detail} empty="Nothing yet. Post in the channel to try it." />
      </>
    }>
      <p className="small muted">A message in one channel becomes a note, and so does any message someone reacts to with <span className="mono">:bug:</span>. Messages from bots, edits and thread replies are left alone.</p>
      <Steps>
        <li>At <a href="https://api.slack.com/apps?new_app=1" target="_blank" rel="noreferrer">api.slack.com/apps</a>, choose <b>Create New App › From a manifest</b>, pick your workspace and paste the manifest beside this.</li>
        <li>Under <b>Basic Information › App Credentials</b>, copy the <b>Signing Secret</b> into the first box below.</li>
        <li>Choose <b>Install to Workspace</b>, then copy the <b>Bot User OAuth Token</b> from <b>OAuth &amp; Permissions</b> into the second box. It lets Dumpling read reacted messages, names and links.</li>
        <li>In Slack, invite the app to your feedback channel with <span className="mono">/invite @Dumpling</span>, and paste the channel’s ID (at the bottom of its details) below.</li>
        <li>If <b>Event Subscriptions</b> says the URL isn’t verified, press <b>Retry</b> there.</li>
      </Steps>
      <SecretField src={src} name="signing" label="Signing secret" onSaved={saved} hint="Every request from Slack is checked against it." />
      <SecretField src={src} name="token" label="Bot token" placeholder="xoxb-…" onSaved={saved} />
      <div className="in-two">
        <ConfigField src={src} name="channel" label="Channel ID" placeholder="C0123ABCD" mono onSaved={saved} />
        <ConfigField src={src} name="reactions" label="Reactions" placeholder="bug,dumpling" mono onSaved={saved} hint="Without the colons. A custom :dumpling: needs adding to Slack first." />
      </div>
    </Split>
  );
}

// ---------- Intercom ----------

function IntercomSetup({ src, origin, detail, reload, say }: P) {
  const url = hookUrl(origin, src);
  const saved = async (m: string) => { await reload(); say(m); };
  const when = src.config?.when === "all" ? "all" : "tagged";
  async function setWhen(v: "all" | "tagged") {
    try { await post("/api/sources", { action: "config", id: src.id, config: { when: v } }); await saved(v === "all" ? "Every new conversation will be filed." : "Only tagged conversations will be filed."); }
    catch (e) { say((e as Error).message); }
  }
  return (
    <Split aside={<Last detail={detail} empty="Nothing yet. Intercom sends a ping when you save the webhook." />}>
      <div className="field">
        <div className="label">Which conversations</div>
        <div className="seg" role="radiogroup" aria-label="Which conversations">
          <button className={when === "tagged" ? "on" : ""} role="radio" aria-checked={when === "tagged"} onClick={() => setWhen("tagged")}>Only when tagged</button>
          <button className={when === "all" ? "on" : ""} role="radio" aria-checked={when === "all"} onClick={() => setWhen("all")}>Every new one</button>
        </div>
      </div>
      {when === "tagged" && <ConfigField src={src} name="tag" label="Tag" placeholder="bug" onSaved={saved} hint="A teammate adds this tag in the inbox, and the conversation comes here." />}
      <CopyLine label="Endpoint URL" value={url} />
      <Steps>
        <li>In the <a href="https://app.intercom.com/a/apps/_/developer-hub" target="_blank" rel="noreferrer">Developer Hub</a>, open your app (or make one) and go to <b>Webhooks</b>.</li>
        <li>Paste the endpoint URL and choose the topic{when === "all" ? <> <span className="mono">conversation.user.created</span></> : <> <span className="mono">conversation_part.tag.created</span></>}.</li>
        <li>From <b>Basic Information</b>, copy the <b>Client secret</b> below. Intercom signs every request with it.</li>
      </Steps>
      <SecretField src={src} name="signing" label="Client secret" onSaved={saved} hint="Required. Unsigned requests are refused." />
    </Split>
  );
}

// ---------- Zendesk ----------

function ZendeskSetup({ src, origin, detail, reload, say }: P) {
  const url = hookUrl(origin, src);
  const saved = async (m: string) => { await reload(); say(m); };
  return (
    <Split aside={
      <>
        <Code lang="JSON body for the trigger" text={ZENDESK_BODY} />
        <Last detail={detail} empty="Nothing yet. Use Test webhook in Zendesk to try it." />
      </>
    }>
      <CopyLine label="Endpoint URL" value={url} />
      <Steps>
        <li>In <b>Admin Center › Apps and integrations › Webhooks</b>, create a webhook for a <b>Trigger or automation</b>. Paste the URL, method <b>POST</b>, format <b>JSON</b>.</li>
        <li>Optional: copy its <b>signing secret</b> below once it’s made.</li>
        <li>In <b>Objects and rules › Triggers</b>, make a trigger, for example <i>Tags contains bug</i>, with the action <b>Notify by › Active webhook</b>. Paste the JSON body beside this.</li>
      </Steps>
      <SecretField src={src} name="signing" label="Signing secret (optional)" onSaved={saved} />
      <SecretField src={src} name="basic" label="Basic auth (optional)" placeholder="username:password" onSaved={saved} />
    </Split>
  );
}

// ---------- Typeform ----------

function TypeformSetup({ src, origin, detail, reload, say }: P) {
  const url = hookUrl(origin, src);
  const saved = async (m: string) => { await reload(); say(m); };
  const fields = detail?.fields ?? [];
  async function pickRef(name: string, v: string) {
    try { await post("/api/sources", { action: "config", id: src.id, config: { [name]: v } }); await saved("Saved."); }
    catch (e) { say((e as Error).message); }
  }
  const refPick = (name: string, label: string, auto: string) => (
    <label className="field" key={name}>
      <div className="label">{label}</div>
      <select className="select" value={src.config?.[name] ?? ""} onChange={(e) => pickRef(name, e.target.value)}>
        <option value="">{auto}</option>
        {fields.map((f) => <option key={f.ref} value={f.ref}>{f.title.slice(0, 80)}</option>)}
      </select>
    </label>
  );
  return (
    <Split aside={<Last detail={detail} empty="Nothing yet. Send a test request from Typeform." />}>
      <CopyLine label="Webhook URL" value={url} />
      <Steps>
        <li>In Typeform, open the form and go to <b>Connect › Webhooks › Add a webhook</b>. Paste the URL.</li>
        <li>Make a secret below, then paste it into the webhook’s <b>Secret</b> setting. Typeform signs every response with it.</li>
        <li>Turn the webhook on and press <b>Send test request</b>. Then choose which question is the note.</li>
      </Steps>
      <Generated src={src} label="Secret" onDone={reload} say={say} />
      {fields.length ? (
        <div className="in-two">
          {refPick("textRef", "The note", "First long text answer")}
          {refPick("emailRef", "Email", "Any email question")}
          {refPick("nameRef", "Name", "Not used")}
          {refPick("ratingRef", "Rating", "Any rating question")}
        </div>
      ) : <p className="small muted">Once a response arrives, you can choose which question is the note. Until then, the first long text answer is, and the other answers go underneath it.</p>}
    </Split>
  );
}
