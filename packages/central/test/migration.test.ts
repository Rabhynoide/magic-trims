import { afterEach, describe, expect, it } from "vitest";
import { CentralClient, type GameSummary, type ResolvedDeck } from "@magic-trims/core";
import { startCentralServer, type CentralServer } from "../src/server.js";
import { migrate } from "../src/migrer.js";

const servers: CentralServer[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) await s.close();
});

const fakeDiscord = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = String(url);
  if (u.endsWith("/oauth2/token")) {
    const code = new URLSearchParams(String(init?.body)).get("code") ?? "";
    return new Response(JSON.stringify({ access_token: `at-${code.slice(5)}` }));
  }
  const id = /Bearer at-(.+)/.exec(String((init?.headers as Record<string, string>).Authorization))![1]!;
  if (u.includes("/guilds/")) return new Response(JSON.stringify({ nick: null, roles: [] }));
  return new Response(JSON.stringify({ id, username: `user${id}`, global_name: null }));
}) as typeof fetch;

async function start(groupName: string, adminKey: string) {
  const server = await startCentralServer({
    port: 0,
    hostname: "127.0.0.1",
    dbPath: ":memory:",
    adminKey,
    discord: { clientId: "cid", clientSecret: "secret", fetch: fakeDiscord },
  });
  servers.push(server);
  const group = server.store.createGroup(groupName, { guildId: "G1" });
  return { server, group, url: `http://127.0.0.1:${server.port}` };
}

async function join(url: string, groupId: string, discordId: string, name: string) {
  const client = new CentralClient({ url });
  const started = await client.authStart();
  const state = new URL(started.url).searchParams.get("state");
  await fetch(`${url}/api/auth/callback?state=${state}&code=code-${discordId}`);
  const joined = await client.join(groupId, name, { auth: { state: started.state, secret: started.secret } });
  return new CentralClient({ url, token: joined.token });
}

const deck = (name: string): ResolvedDeck =>
  ({
    commanders: [{ id: "c1", oracleId: "o1", name, typeLine: "Legendary Creature" }],
    cards: [{ card: { id: "x", oracleId: "ox", name: "Swamp", typeLine: "Basic Land — Swamp" }, quantity: 99 }],
  }) as unknown as ResolvedDeck;
const summary = (id: string, endedAt: number): GameSummary => ({
  id,
  mode: "freeForAll",
  startedAt: endedAt - 3_600_000,
  endedAt,
  durationMs: 3_600_000,
  turns: 12,
  players: [
    { name: "Rémi", commanders: ["Atraxa"], winner: true },
    { name: "Léa", commanders: ["Korvold"], winner: false, eliminated: "points de vie" },
  ],
  winners: ["Rémi"],
});

describe("migration entre serveurs centraux", () => {
  it("copie groupe, membres, decks et historique vers un groupe existant, sans doublon", async () => {
    const old = await start("Les amis", "cle-ancien");
    const remi = await join(old.url, old.group.id, "1", "Rémi");
    const lea = await join(old.url, old.group.id, "4", "Léa");
    await lea.shareDeck({ id: "d1", name: "Korvold", text: "1 Korvold", deck: deck("Korvold") });
    await remi.putMyDeck({ id: "p1", name: "Privé", text: "x", deck: deck("Privé"), updatedAt: 1000 });
    const log = Buffer.from("journal".repeat(400_000)).toString("base64"); // plusieurs morceaux
    await remi.reportGame({ summary: summary("g1", 5_000_000), log });

    // Le nouveau serveur a déjà un groupe, avec un membre au mauvais nom (commande d'exemple recopiée).
    const home = await start("Magic Trims Group", "cle-maison");
    const remiHome = await join(home.url, home.group.id, "1", "TON_NOM_DANS_LE_GROUPE");

    const args = {
      from: { url: old.url, key: "cle-ancien" },
      to: { url: home.url, key: "cle-maison" },
      groupMap: { "Les amis": "Magic Trims Group" },
    };
    const essai = await migrate({ ...args, dryRun: true });
    expect(essai.counts.decks.written).toBe(0);
    expect(await remiHome.listGames()).toHaveLength(0);

    const report = await migrate(args);
    expect(report.groups).toEqual([{ source: "Les amis", target: "Magic Trims Group", created: false }]);
    expect(report.renamedMembers).toEqual([{ from: "TON_NOM_DANS_LE_GROUPE", to: "Rémi" }]);
    expect(home.server.store.listGroups()).toHaveLength(1);

    expect((await remiHome.me()).member.name).toBe("Rémi");
    const shared = await remiHome.listDecks();
    expect(shared.map((d) => [d.id, d.owner.name])).toEqual([["d1", "Léa"]]);
    expect((await remiHome.listMyDecks()).map((d) => d.id)).toEqual(["p1"]);
    const games = await remiHome.listGames();
    expect(games.map((g) => g.id)).toEqual(["g1"]);
    expect(games[0]!.reportedBy.name).toBe("Rémi");
    expect(await remiHome.gameLog("g1")).toBe(log);

    // Relancer ne change rien.
    await migrate(args);
    expect(await remiHome.listGames()).toHaveLength(1);
    expect(await remiHome.listDecks()).toHaveLength(1);
  });

  it("crée le groupe s'il n'existe pas et refuse une mauvaise clé", async () => {
    const old = await start("Les amis", "cle-ancien");
    await join(old.url, old.group.id, "1", "Rémi");
    const home = await start("Autre", "cle-maison");
    const report = await migrate({ from: { url: old.url, key: "cle-ancien" }, to: { url: home.url, key: "cle-maison" } });
    expect(report.groups[0]).toMatchObject({ target: "Les amis", created: true });
    expect(home.server.store.listGroups().map((g) => g.name).sort()).toEqual(["Autre", "Les amis"]);
    await expect(migrate({ from: { url: old.url, key: "fausse" }, to: { url: home.url, key: "cle-maison" } })).rejects.toThrow(/403|Clé/);
  });
});
