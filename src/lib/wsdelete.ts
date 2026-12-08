import { deleteUser, invitesOf, membersOf, workspacesOf } from "./auth";
import { syncSeatsQuietly } from "./billing";
import { db } from "./docs";
import { dropSourceData } from "./inbound/common";
import { pruneMedia } from "./media";
import { read } from "./store";
import { getTeam, unlinkWorkspace } from "./teams";

// Deleting a product removes everything that belongs to it. Entry points go
// first (connection keys, the webhook address, the shared report), so nothing
// new can arrive while the rest is cleared:
//   keys, hooktokens, reports          ways in from outside
//   workspaces, wsmeta                 the product and its place in the switcher
//   media, wsmedia                     screenshots, logs and replays
//   inbound_secrets/_last/_addr        each source's secrets, last payload, email address
//   integrations, reportlinks, runs    tracker settings, the share link, test runs
//   invites, members, userws           who was in it, and each person's list
//   wsteam, teams                      its place in the company, then seats are recounted

export async function deleteWorkspace(ws: string): Promise<{ attachments: number }> {
  const s = await read(ws);
  const teamId = (await db().get<{ team: string }>("wsteam", ws))?.team ?? null;
  const integ = await db().get<{ hooks?: { token: string } }>("integrations", ws);
  const link = await db().get<{ token: string }>("reportlinks", ws);

  for (const src of s?.sources ?? []) if (src.key) await db().del("keys", src.key);
  if (integ?.hooks?.token) await db().del("hooktokens", integ.hooks.token);
  if (link) await db().del("reports", link.token);

  await db().tx(async (t) => {
    await t.del("workspaces", ws);
    await t.del("wsmeta", ws);
  });

  const attachments = await pruneMedia(ws, null, s);

  for (const src of s?.sources ?? []) await dropSourceData(src);
  await db().del("integrations", ws);
  await db().del("reportlinks", ws);
  await db().del("runs", ws);

  for (const inv of await invitesOf(ws)) await db().del("invites", inv.token);
  for (const m of await membersOf(ws)) {
    await db().tx(async (t) => {
      const u = await t.get<{ workspaces: string[] }>("userws", m.userId);
      if (u) await t.put("userws", m.userId, { workspaces: u.workspaces.filter((x) => x !== ws) });
    });
  }
  await db().del("members", ws);

  await unlinkWorkspace(ws);
  const team = teamId ? await getTeam(teamId) : null;
  if (team) await syncSeatsQuietly(team);
  return { attachments };
}

// ---------- demo copies ----------
// "Try the demo" gives each visitor a private copy (ws_demo_…) and a guest
// account that lasts a day. Copies are noted here when made, and swept two
// days later, with their guests.
//   democopies/<ws>   { at }

const DEMO_DAYS = 2;

export async function noteDemoCopy(ws: string) {
  await db().put("democopies", ws, { at: new Date().toISOString() });
}

/** Deletes expired demo copies and the guest accounts that only had them. A few per call, so a visit is never slow. */
export async function sweepDemoCopies(max = 10): Promise<number> {
  const cutoff = Date.now() - DEMO_DAYS * 86_400_000;
  const noted = new Map((await db().list<{ at: string }>("democopies")).map((x) => [x.id, Date.parse(x.data.at)]));
  // Copies made before they were noted: start their clock now.
  for (const { id } of await db().list("wsmeta")) {
    if (id.startsWith("ws_demo_") && !noted.has(id)) await noteDemoCopy(id);
  }
  let swept = 0;
  for (const [ws, at] of noted) {
    if (swept >= max) break;
    if (!(at < cutoff) || !ws.startsWith("ws_demo_")) continue;
    const guests = (await membersOf(ws)).map((m) => m.userId);
    await deleteWorkspace(ws);
    await db().del("democopies", ws);
    for (const g of guests) {
      const u = await db().get<{ email: string }>("users", g);
      if (u?.email.endsWith("@demo.dumpling") && !(await workspacesOf(g)).length) await deleteUser(g).catch(() => {});
    }
    swept++;
  }
  return swept;
}
