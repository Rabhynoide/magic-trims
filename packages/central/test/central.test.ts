import { afterEach, describe, expect, it } from "vitest";
import { gzipSync } from "node:zlib";
import { CentralClient, CentralError, describeNetworkError, normalizeCentralUrl, syncAccountDecks, type BugReportInput, type GameLogFile, type SyncLocalDeck, type GameSummary, type ResolvedDeck } from "@magic-trims/core";
import { startCentralServer, type CentralServer } from "../src/server.js";
import { announceGame, RESET_CAMPAGNE_CONFIRMATION, RESET_CONFIRMATION } from "../src/handler.js";

const servers: CentralServer[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) await s.close();
});

/** Faux Discord : le code « code-<id> » donne l'utilisateur <id>. */
const fakeDiscord = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = String(url);
  if (u.endsWith("/oauth2/token")) {
    const code = new URLSearchParams(String(init?.body)).get("code") ?? "";
    return code.startsWith("code-")
      ? new Response(JSON.stringify({ access_token: `at-${code.slice(5)}` }))
      : new Response("{}", { status: 400 });
  }
  const id = /Bearer at-(.+)/.exec(String((init?.headers as Record<string, string>).Authorization))![1]!;
  if (u.includes("/guilds/")) {
    // Serveur « G1 » : les comptes 1 (rôle R1, surnom) et 2 (sans rôle) en sont membres ; « G2 » : seulement le compte 5 ;
    // les comptes 3 et autres n'en sont pas membres.
    const guild = /\/guilds\/([^/]+)\//.exec(u)![1];
    if (guild === "G2") return id === "5" ? new Response(JSON.stringify({ nick: null, roles: [] })) : new Response("{}", { status: 404 });
    if (guild !== "G1") return new Response("{}", { status: 403 });
    if (["1", "4", "6", "7"].includes(id)) return new Response(JSON.stringify({ nick: id === "1" ? "Rémi du serveur" : null, roles: ["R1"] }));
    if (id === "2" || id === "5") return new Response(JSON.stringify({ nick: null, roles: [] }));
    return new Response("{}", { status: 404 });
  }
  return new Response(JSON.stringify({ id, username: `user${id}`, global_name: id === "1" ? "Rémi D." : null }));
}) as typeof fetch;

async function start(dbPath = ":memory:") {
  const server = await startCentralServer({
    port: 0,
    hostname: "127.0.0.1",
    dbPath,
    adminKey: "cle-admin",
    discord: { clientId: "cid", clientSecret: "secret", fetch: fakeDiscord },
  });
  servers.push(server);
  const group = server.store.createGroup("Les amis", { guildId: "G1" });
  const url = `http://127.0.0.1:${server.port}`;
  return { server, group, url };
}

/** Joue le navigateur : suit l'URL d'autorisation puis appelle le retour de Discord. */
async function login(url: string, discordId: string, code = `code-${discordId}`) {
  const client = new CentralClient({ url });
  const started = await client.authStart();
  const authorize = new URL(started.url);
  expect(authorize.origin + authorize.pathname).toBe("https://discord.com/oauth2/authorize");
  expect(authorize.searchParams.get("client_id")).toBe("cid");
  expect(authorize.searchParams.get("prompt")).toBe("consent");
  expect(authorize.searchParams.get("redirect_uri")).toBe(`${url}/api/auth/callback`);
  expect(await client.authPoll(started)).toEqual({ status: "pending" });
  const back = await fetch(`${url}/api/auth/callback?state=${authorize.searchParams.get("state")}&code=${code}`);
  return { client, auth: { state: started.state, secret: started.secret }, back };
}

/** Un joueur connecté : connexion Discord puis rejoint le groupe. */
async function join(url: string, groupId: string, discordId: string, name: string, device?: string) {
  const a = await login(url, discordId);
  const joined = await a.client.join(groupId, name, { auth: a.auth, ...(device ? { device } : {}) });
  return { joined, client: new CentralClient({ url, token: joined.token }) };
}

const deck = (name: string): ResolvedDeck =>
  ({
    commanders: [{ id: "c1", oracleId: "o1", name, typeLine: "Legendary Creature" }],
    cards: [{ card: { id: "x", oracleId: "ox", name: "Swamp", typeLine: "Basic Land — Swamp" }, quantity: 99 }],
  }) as unknown as ResolvedDeck;

describe("serveur central", () => {
  it("refuse de démarrer sans application Discord", async () => {
    await expect(startCentralServer({ port: 0, dbPath: ":memory:", discord: { clientId: "", clientSecret: "" } })).rejects.toThrow(/Discord/);
  });

  it("rejoint le groupe avec Discord, sans code ni pseudo à retenir", async () => {
    const { group, url } = await start();
    const { joined, client } = await join(url, group.id, "1", "Rémi");
    expect(joined.group.name).toBe("Les amis");
    expect(joined.member.name).toBe("Rémi");
    expect((await client.me()).member.id).toBe(joined.member.id);
  });

  it("n'a plus d'ancien mode : pas de code, pas de pseudo seul, jeton invalide refusé", async () => {
    const { group, url } = await start();
    const raw = (path: string, body: unknown) =>
      fetch(url + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    expect((await raw("/api/join", { code: "AAAAA-BBBBB", name: "Rémi" })).status).toBe(400);
    expect((await raw("/api/join", { groupId: group.id, name: "Rémi" })).status).toBe(400);
    await expect(new CentralClient({ url, token: "faux" }).listDecks()).rejects.toMatchObject({ status: 401 });
    expect(await (await fetch(`${url}/api`)).json()).toMatchObject({ service: "magic-trims-central", version: 3 });
  });

  it("reprend le même joueur sur un autre PC sans déconnecter le premier", async () => {
    const { group, url } = await start();
    const first = await join(url, group.id, "1", "Rémi", "PC fixe");
    const second = await join(url, group.id, "1", "Autre nom ignoré", "Portable");
    expect(second.joined.member.id).toBe(first.joined.member.id);
    expect(second.joined.member.name).toBe("Rémi");
    const devices = await first.client.listDevices();
    expect(devices.map((d) => d.label).sort()).toEqual(["PC fixe", "Portable"]);
    expect(devices.find((d) => d.current)?.label).toBe("PC fixe");
    // Déconnecter le portable depuis le PC fixe.
    await first.client.removeDevice(devices.find((d) => !d.current)!.id);
    await expect(second.client.me()).rejects.toMatchObject({ status: 401 });
    expect((await first.client.listDevices()).length).toBe(1);
  });

  it("partage des decks dans le groupe, seul le propriétaire peut les modifier ou les retirer", async () => {
    const { group, url } = await start();
    const { client: remi } = await join(url, group.id, "1", "Rémi");
    const { client: alex } = await join(url, group.id, "4", "Alex");

    await remi.shareDeck({ id: "d1", name: "Sheoldred", text: "1 Sheoldred", deck: deck("Sheoldred") });
    const seen = await alex.listDecks();
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ id: "d1", name: "Sheoldred", owner: { name: "Rémi" } });
    expect(seen[0]!.deck.commanders[0]!.name).toBe("Sheoldred");

    await expect(alex.shareDeck({ id: "d1", name: "Volé", text: "", deck: deck("X") })).rejects.toMatchObject({ status: 403 });
    await expect(alex.unshareDeck("d1")).rejects.toMatchObject({ status: 403 });

    await remi.shareDeck({ id: "d1", name: "Sheoldred v2", text: "", deck: deck("Sheoldred") });
    expect((await alex.listDecks())[0]!.name).toBe("Sheoldred v2");

    await remi.unshareDeck("d1");
    expect(await alex.listDecks()).toEqual([]);
  });

  it("un nom de deck trop long ou un deck refusé ne bloque pas la synchro des autres", async () => {
    const { group, url } = await start();
    const pc = (await join(url, group.id, "1", "Rémi", "PC fixe")).client;
    const long = "Un titre d'Archidekt bien trop long pour le serveur, avec sa version et la date du jour";
    const local = (id: string, name: string, text = ""): SyncLocalDeck => ({ id, name, text, deck: deck(name), updatedAt: 1000 });
    const r = await syncAccountDecks(pc, { decks: [local("a", long), local("b", "Trop gros", "x".repeat(60_000)), local("c", "Zedruu"), local("d", " ")], deletions: [] });
    expect(r.uploaded).toBe(3);
    expect(r.refused).toEqual([{ name: "Trop gros", error: expect.stringContaining("trop long") }]);
    expect((await pc.listMyDecks()).map((d) => d.id).sort()).toEqual(["a", "c", "d"]);
    expect((await pc.getMyDeck("a")).name).toBe(long.slice(0, 60).trim());
    expect((await pc.shareDeck({ id: "a", name: long, text: "", deck: deck("a") })).name).toBe(long.slice(0, 60).trim());
  });

  it("synchronise les decks importés privés entre les appareils d'un compte", async () => {
    const { group, url } = await start();
    const pc = (await join(url, group.id, "1", "Rémi", "PC fixe")).client;
    const portable = (await join(url, group.id, "1", "Rémi", "Portable")).client;
    const alex = (await join(url, group.id, "4", "Alex")).client;
    const local = (id: string, name: string, updatedAt: number): SyncLocalDeck => ({ id, name, text: `1 ${name}`, deck: deck(name), updatedAt });

    // Le PC fixe envoie deux decks ; le portable (vide) les reçoit.
    const first = await syncAccountDecks(pc, { decks: [local("a", "Sheoldred", 1000), local("b", "Zedruu", 1000)], deletions: [] });
    expect(first.uploaded).toBe(2);
    const second = await syncAccountDecks(portable, { decks: [], deletions: [] });
    expect(second.download.map((d) => d.name).sort()).toEqual(["Sheoldred", "Zedruu"]);
    expect(second.download[0]!.deck.commanders).toHaveLength(1);

    // Le plus récent gagne : le portable modifie « a », le PC fixe le reçoit.
    await syncAccountDecks(portable, { decks: [local("a", "Sheoldred v2", 2000), local("b", "Zedruu", 1000)], deletions: [] });
    const third = await syncAccountDecks(pc, { decks: [local("a", "Sheoldred", 1000), local("b", "Zedruu", 1000)], deletions: [] });
    expect(third.download.map((d) => d.name)).toEqual(["Sheoldred v2"]);
    expect(third.uploaded).toBe(0);

    // Une version locale plus ancienne ne remplace pas celle du serveur.
    expect((await pc.putMyDeck({ id: "a", name: "Vieux", text: "", deck: deck("v"), updatedAt: 500 })).applied).toBe(false);

    // La suppression se propage, et un deck modifié ailleurs après une suppression revient.
    const del = await syncAccountDecks(pc, { decks: [local("a", "Sheoldred v2", 2000)], deletions: [{ id: "b", deletedAt: 3000 }] });
    expect(del.settledDeletions).toEqual(["b"]);
    const gone = await syncAccountDecks(portable, { decks: [local("a", "Sheoldred v2", 2000), local("b", "Zedruu", 1000)], deletions: [] });
    expect(gone.remove).toEqual(["b"]);
    const back = await syncAccountDecks(pc, { decks: [local("a", "Sheoldred v2", 2000)], deletions: [{ id: "b", deletedAt: 500 }] });
    expect(back.download).toEqual([]); // la suppression (3000) est plus récente que 500 : rien ne revient
    await syncAccountDecks(portable, { decks: [local("b", "Zedruu", 4000)], deletions: [] });
    const revived = await syncAccountDecks(pc, { decks: [], deletions: [{ id: "b", deletedAt: 3500 }] });
    expect(revived.download.map((d) => d.id).sort()).toEqual(["a", "b"]);

    // Privé : un autre compte ne voit rien, et les decks partagés du groupe restent séparés.
    expect(await alex.listMyDecks()).toEqual([]);
    expect(await alex.listDecks()).toEqual([]);
    await expect(alex.getMyDeck("a")).rejects.toMatchObject({ status: 404 });
  });

  it("ne mélange pas les decks de deux groupes", async () => {
    const { server, group, url } = await start();
    const other = server.store.createGroup("Autres", { guildId: "G2" });
    const { client: a } = await join(url, group.id, "1", "A");
    const { client: b } = await join(url, other.id, "5", "B");
    await a.shareDeck({ id: "d1", name: "Deck A", text: "", deck: deck("A") });
    expect(await b.listDecks()).toEqual([]);
  });

  it("refuse un deck illisible", async () => {
    const { group, url } = await start();
    const { client: remi } = await join(url, group.id, "1", "Rémi");
    await expect(
      remi.shareDeck({ id: "d1", name: "x", text: "", deck: { foo: 1 } as unknown as ResolvedDeck }),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("connexion Discord", () => {
  it("ne sert une connexion Discord qu'une fois et refuse un secret faux", async () => {
    const { group, url } = await start();
    const a = await login(url, "1");
    expect(a.back.status).toBe(200);
    await expect(a.client.authPoll({ ...a.auth, secret: "faux" })).rejects.toMatchObject({ status: 404 });
    await expect(a.client.join(group.id, "Rémi", { auth: { ...a.auth, secret: "faux" } })).rejects.toMatchObject({ status: 401 });
    await a.client.join(group.id, "Rémi", { auth: a.auth });
    await expect(a.client.join(group.id, "Rémi", { auth: a.auth })).rejects.toMatchObject({ status: 401 });
  });

  it("refuse une connexion Discord pas terminée ou un code refusé par Discord", async () => {
    const { group, url } = await start();
    const client = new CentralClient({ url });
    const started = await client.authStart();
    await expect(client.join(group.id, "Rémi", { auth: started })).rejects.toMatchObject({ status: 401 });
    const bad = await login(url, "2", "mauvais");
    expect(bad.back.status).toBe(502);
    await expect(bad.client.authPoll(bad.auth)).resolves.toEqual({ status: "pending" });
    const unknown = await fetch(`${url}/api/auth/callback?state=inconnu&code=code-3`);
    expect(unknown.status).toBe(400);
  });

  it("ouvre le groupe aux membres du serveur Discord, propose leur surnom, refuse les autres", async () => {
    const { group, url } = await start();
    const ok = await login(url, "1");
    expect(await ok.client.authPoll(ok.auth)).toMatchObject({
      status: "ready",
      name: "Rémi D.",
      groups: [{ id: group.id, nick: "Rémi du serveur", existing: null }],
    });
    const joined = await ok.client.join(group.id, "Rémi du serveur", { auth: ok.auth });
    expect(joined.group.id).toBe(group.id);
    const again = await login(url, "1");
    expect(await again.client.authPoll(again.auth)).toMatchObject({ groups: [{ existing: "Rémi du serveur" }] });
    // Quelqu'un hors du serveur est refusé.
    const out = await login(url, "3");
    expect(await out.client.authPoll(out.auth)).toMatchObject({ status: "ready", username: expect.stringMatching(/^user/), groups: [] });
    await expect(out.client.join(group.id, "Intrus", { auth: out.auth })).rejects.toMatchObject({ status: 403 });
    await expect(out.client.join("inconnu", "Intrus", { auth: out.auth })).rejects.toMatchObject({ status: 404 });
  });

  it("exige le rôle quand le groupe en demande un", async () => {
    const { server, url } = await start();
    const group = server.store.createGroup("Avec rôle", { guildId: "G1", roleId: "R1" });
    const withRole = await login(url, "1");
    expect(await withRole.client.authPoll(withRole.auth)).toMatchObject({ groups: expect.arrayContaining([{ id: group.id, name: "Avec rôle", nick: "Rémi du serveur", existing: null }]) });
    const noRole = await login(url, "2");
    const choices = await noRole.client.authPoll(noRole.auth);
    expect(choices).toMatchObject({ status: "ready" });
    expect(JSON.stringify(choices)).not.toContain(group.id);
    await expect(noRole.client.join(group.id, "Sans rôle", { auth: noRole.auth })).rejects.toMatchObject({ status: 403 });
  });

  it("refuse un nom déjà pris par un autre compte Discord", async () => {
    const { group, url } = await start();
    await join(url, group.id, "1", "Rémi");
    const other = await login(url, "4");
    await expect(other.client.join(group.id, "Rémi", { auth: other.auth })).rejects.toMatchObject({ status: 409 });
  });
});

describe("administration à distance", () => {
  const call = (url: string, key: string, method: string, path = "groups", body?: unknown) =>
    fetch(`${url}/api/admin/${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

  it("crée, relie et liste les groupes avec la clé d'administration", async () => {
    const { url } = await start();
    expect((await call(url, "fausse", "GET")).status).toBe(403);
    expect((await call(url, "cle-admin", "POST", "groups", { name: "Sans serveur" })).status).toBe(400);
    const created = (await (await call(url, "cle-admin", "POST", "groups", { name: "Jeudi", guildId: "G1", roleId: "R1" })).json()) as {
      id: string;
      guildId: string;
    };
    expect(created.guildId).toBe("G1");
    const moved = await call(url, "cle-admin", "PUT", "groups", { group: "Jeudi", guildId: "G9" });
    expect(await moved.json()).toMatchObject({ name: "Jeudi", guildId: "G9" });
    const list = (await (await call(url, "cle-admin", "GET")).json()) as { groups: { name: string }[] };
    expect(list.groups.map((g) => g.name)).toEqual(["Les amis", "Jeudi"]);
  });

  it("ferme l'administration quand aucune clé n'est configurée", async () => {
    const server = await startCentralServer({
      port: 0,
      hostname: "127.0.0.1",
      dbPath: ":memory:",
      discord: { clientId: "cid", clientSecret: "secret", fetch: fakeDiscord },
    });
    servers.push(server);
    const res = await fetch(`http://127.0.0.1:${server.port}/api/admin/groups`, { headers: { Authorization: "Bearer " } });
    expect(res.status).toBe(403);
  });

  it("remet la Campagne à zéro seule : decks de la Partie libre et comptes conservés", async () => {
    const { group, url } = await start();
    const { client } = await join(url, group.id, "1", "Rémi");
    await client.shareDeck({ id: "d1", name: "Deck", text: "", deck: deck("A") });
    expect((await call(url, "fausse", "POST", "reset-campagne", { confirm: RESET_CAMPAGNE_CONFIRMATION })).status).toBe(403);
    expect((await call(url, "cle-admin", "POST", "reset-campagne", { confirm: RESET_CONFIRMATION })).status).toBe(400);
    expect((await call(url, "cle-admin", "POST", "reset-campagne", { confirm: RESET_CAMPAGNE_CONFIRMATION })).status).toBe(200);
    expect((await client.listDecks()).length).toBe(1);
  });

  it("remet tout à zéro seulement avec la clé et la phrase de confirmation", async () => {
    const { group, url } = await start();
    const { client } = await join(url, group.id, "1", "Rémi");
    await client.shareDeck({ id: "d1", name: "Deck", text: "", deck: deck("A") });
    expect((await call(url, "fausse", "POST", "reset", { confirm: RESET_CONFIRMATION })).status).toBe(403);
    expect((await call(url, "cle-admin", "POST", "reset", { confirm: "oui" })).status).toBe(400);
    expect((await client.listDecks()).length).toBe(1);
    expect((await call(url, "cle-admin", "POST", "reset", { confirm: RESET_CONFIRMATION })).status).toBe(200);
    // Plus de groupe, plus de joueur : l'ancien jeton ne marche plus.
    await expect(client.listDecks()).rejects.toMatchObject({ status: 401 });
    expect(((await (await call(url, "cle-admin", "GET")).json()) as { groups: unknown[] }).groups).toEqual([]);
  });
});

describe("client du serveur central", () => {
  it("complète l'adresse saisie", () => {
    expect(normalizeCentralUrl("mtg.exemple.org")).toBe("https://mtg.exemple.org");
    expect(normalizeCentralUrl("https://central.exemple.fr/")).toBe("https://central.exemple.fr");
    expect(normalizeCentralUrl("localhost")).toBe("http://localhost:47475");
    expect(normalizeCentralUrl("192.168.1.10:8000")).toBe("http://192.168.1.10:8000");
  });

  it("échoue vite et proprement quand le serveur est injoignable", async () => {
    const { server, url } = await start();
    await server.close();
    servers.splice(0);
    const started = Date.now();
    const err = await new CentralClient({ url, timeoutMs: 1000 }).listDecks().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CentralError);
    expect((err as CentralError).status).toBe(0);
    expect(Date.now() - started).toBeLessThan(2000);
    expect((err as CentralError).message).toMatch(/ECONNREFUSED|injoignable/);
  });

  it("donne la cause réelle de l'échec réseau", () => {
    const timeout = Object.assign(new Error("t"), { name: "TimeoutError" });
    expect(describeNetworkError(timeout, "https://x.dev", 15_000)).toContain("pas de réponse en 15 s");
    const dns = Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });
    expect(describeNetworkError(dns, "https://x.dev", 5000)).toMatch(/DNS.*ENOTFOUND/);
    const cert = new Error("net::ERR_CERT_AUTHORITY_INVALID");
    expect(describeNetworkError(cert, "https://x.dev", 5000)).toMatch(/certificat.*ERR_CERT_AUTHORITY_INVALID/);
  });
});

describe("historique des parties", () => {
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

  // Les parties sont enregistrées par les tables du serveur maison, directement dans la base.
  async function members() {
    const { server, group, url } = await start();
    const remi = await join(url, group.id, "1", "Rémi");
    const save = (s: GameSummary, log: string) => server.store.saveGame(group.id, remi.joined.member, s, log);
    return { url, server, group, save, remi: remi.client, lea: (await join(url, group.id, "4", "Léa")).client };
  }

  it("enregistre une partie avec son journal et la montre à tout le groupe", async () => {
    const { save, lea } = await members();
    const log = Buffer.from("journal de test".repeat(200_000)).toString("base64"); // plusieurs morceaux
    save(summary("g1", 10_000_000), log);
    save(summary("g2", 20_000_000), "");
    const games = await lea.listGames();
    expect(games.map((g) => g.id)).toEqual(["g2", "g1"]);
    expect(games[1]).toMatchObject({ winners: ["Rémi"], turns: 12, reportedBy: { name: "Rémi" } });
    expect(games[1]!.logSize).toBeGreaterThan(1_000_000);
    expect(await lea.gameLog("g1")).toBe(log);
    expect(await lea.gameLog("g2")).toBe("");
    await expect(lea.gameLog("inconnue")).rejects.toMatchObject({ status: 404 });
  });

  it("ignore un enregistrement répété de la même partie", async () => {
    const { save, remi } = await members();
    save(summary("g1", 10_000_000), "QQ==");
    const again = save({ ...summary("g1", 10_000_000), turns: 99 }, "Zg==");
    expect(again.turns).toBe(12);
    expect(await remi.gameLog("g1")).toBe("QQ==");
    expect(await remi.listGames()).toHaveLength(1);
  });

  it("reconnaît à leurs paiements les parties de Campagne enregistrées avant la marque « campagne »", async () => {
    const { save, server, remi } = await members();
    save(summary("ancienne", 10_000_000), "");
    save(summary("libre", 20_000_000), "");
    save({ ...summary("contre-bot", 30_000_000), campagne: true, bots: true }, "");
    const sql = (server.store as unknown as { sql: { run(q: string, ...p: unknown[]): void } }).sql;
    sql.run("INSERT INTO prog_paiements (partie_id, discord_id, pieces, created_at) VALUES ('ancienne', '1', 300, 0)");
    // La liste d'avant : les mêmes parties entre joueurs, la Campagne marquée, sans les parties contre des bots.
    expect((await remi.listGames()).map((g) => [g.id, g.campagne])).toEqual([["libre", undefined], ["ancienne", true]]);
    const group = server.store.listGroups()[0]!.id;
    expect(server.store.listCampaignGames(group, "1").map((g) => [g.id, g.gain])).toEqual([["contre-bot", undefined], ["ancienne", 300]]);
    expect(server.store.listCampaignGames(group, "4")[1]!.gain).toBeUndefined();
  });

  it("garde les historiques des groupes séparés et n'accepte aucune partie envoyée par une appli", async () => {
    const { save, url, group } = await members();
    const other = await start();
    other.server.store.setGroupDiscord("Les amis", "G2", null);
    const stranger = (await join(other.url, other.group.id, "5", "Zoé")).client;
    save(summary("g1", 10_000_000), "QQ==");
    expect(await stranger.listGames()).toEqual([]);
    await expect(stranger.gameLog("g1")).rejects.toMatchObject({ status: 404 });
    const { token } = (await join(url, group.id, "6", "Max")).joined;
    const put = await fetch(`${url}/api/games/g9`, { method: "PUT", headers: { Authorization: `Bearer ${token}` }, body: "{}" });
    expect(put.status).toBe(404);
    expect(await new CentralClient({ url, token: "faux" }).listGames().catch((e: CentralError) => e.status)).toBe(401);
  });
});

describe("annonces Discord des résultats et des decks", () => {
  const hook = (n: string) => `https://discord.com/api/webhooks/${n}/abc`;
  async function start(extra: { resultsWebhookUrl?: string; decksWebhookUrl?: string }, status = 204) {
    const hooks: { url: string; body: Record<string, any> }[] = [];
    const call = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).startsWith("https://discord.com/api/webhooks/")) {
        hooks.push({ url: String(url), body: JSON.parse(String(init?.body)) });
        return new Response(null, { status });
      }
      return fakeDiscord(url, init);
    }) as typeof fetch;
    const options = { port: 0, hostname: "127.0.0.1", dbPath: ":memory:", adminKey: "k", discord: { clientId: "cid", clientSecret: "secret", fetch: call }, ...extra };
    const server = await startCentralServer(options);
    servers.push(server);
    const group = server.store.createGroup("Les amis", { guildId: "G1" });
    const url = `http://127.0.0.1:${server.port}`;
    return { hooks, options, client: (await join(url, group.id, "1", "@everyone Rémi")).client };
  }
  const game = (id: string): GameSummary => ({
    id, mode: "freeForAll", startedAt: 1, endedAt: 4_000_000, durationMs: 3_900_000, turns: 12,
    players: [{ name: "Rémi", commanders: ["Atraxa"], winner: true }, { name: "Léa", commanders: ["Korvold"], winner: false, eliminated: "points de vie" }],
    winners: ["Rémi"],
  });

  it("annonce une partie sans mention", async () => {
    const { hooks, options } = await start({ resultsWebhookUrl: hook("r") });
    await announceGame(options, "Les amis", game("g1"));
    expect(hooks).toHaveLength(1);
    expect(hooks[0]!.url).toBe(hook("r"));
    expect(hooks[0]!.body.content).toContain("Rémi");
    expect(hooks[0]!.body.content).toContain("1 h 05");
    expect(hooks[0]!.body.content).toContain("Atraxa");
    expect(hooks[0]!.body.allowed_mentions).toEqual({ parse: [] });
  });

  it("annonce un deck nouvellement partagé avec l'image Scryfall, pas à chaque mise à jour", async () => {
    const { hooks, client } = await start({ decksWebhookUrl: hook("d") });
    const withImage = (src: string) => {
      const d = deck("Sheoldred");
      (d.commanders[0] as { image?: unknown }).image = { small: src, normal: src, large: src };
      return d;
    };
    await client.shareDeck({ id: "d1", name: "Sheoldred", text: "", deck: withImage("https://cards.scryfall.io/normal/x.jpg") });
    await client.shareDeck({ id: "d1", name: "Sheoldred v2", text: "", deck: deck("Sheoldred") });
    await client.shareDeck({ id: "d2", name: "Autre", text: "", deck: withImage("https://evil.example/x.jpg") });
    expect(hooks).toHaveLength(2);
    expect(hooks[0]!.body.content).toContain("Sheoldred");
    expect(hooks[0]!.body.embeds[0].image.url).toBe("https://cards.scryfall.io/normal/x.jpg");
    expect(hooks[1]!.body.embeds).toBeUndefined();
  });

  it("n'envoie rien sans webhook et n'échoue pas si Discord refuse", async () => {
    const none = await start({});
    await announceGame(none.options, "Les amis", game("g1"));
    await none.client.shareDeck({ id: "d1", name: "A", text: "", deck: deck("A") });
    expect(none.hooks).toHaveLength(0);
    const refused = await start({ resultsWebhookUrl: hook("r"), decksWebhookUrl: hook("d") }, 500);
    await announceGame(refused.options, "Les amis", game("g1"));
    await refused.client.shareDeck({ id: "d1", name: "A", text: "", deck: deck("A") });
    expect(refused.hooks).toHaveLength(2);
  });
});

describe("traductions du serveur", () => {
  const fr = (name: string) => ({ lang: "fr", name, typeLine: "Artefact", oracleText: "Texte." });

  it("ne renvoie que les changements depuis la dernière visite, page par page", async () => {
    const { server, group, url } = await start();
    const { client } = await join(url, group.id, "1", "Rémi");
    expect(await client.getTranslations("fr", 0)).toMatchObject({ cards: {}, since: 0, more: false });
    const t = server.store.translations;
    t.save("fr", { a: fr("Anneau"), b: null, c: fr("Cube") }, "scryfall", 1000);
    const first = await client.getTranslations("fr", 0);
    expect(Object.keys(first.cards)).toEqual(["a", "b", "c"]);
    expect(first.cards.b).toBeNull();
    // Rien de nouveau : réponse vide, même date.
    expect(await client.getTranslations("fr", first.since)).toMatchObject({ cards: {}, since: first.since, more: false });
    // Un changement : seulement celui-là. Dans la même milliseconde, les dates restent distinctes.
    t.save("fr", { d: fr("Dé") }, "scryfall", 1000);
    const next = await client.getTranslations("fr", first.since);
    expect(Object.keys(next.cards)).toEqual(["d"]);
    expect(next.since).toBeGreaterThan(first.since);
    // Pagination : 3 cartes par page → plusieurs pages sans doublon ni oubli.
    const seen: string[] = [];
    let since = 0;
    for (;;) {
      const page = t.list("fr", since, 3);
      seen.push(...Object.keys(page.cards));
      since = page.since;
      if (!page.more) break;
      expect(page.remaining).toBeGreaterThan(0);
    }
    expect(seen).toEqual(["a", "b", "c", "d"]);
    // Une autre langue est indépendante.
    expect((await client.getTranslations("de", 0)).cards).toEqual({});
  });

  it("reçoit les traductions des applis sans écraser celles du serveur", async () => {
    const { server, group, url } = await start();
    const { client } = await join(url, group.id, "1", "Rémi");
    expect(await client.putTranslations("fr", { a: fr("Anneau"), z: null })).toEqual({ saved: 2 });
    // Un joueur ne remplace ni une traduction connue ni ne la remplace par « aucune ».
    expect(await client.putTranslations("fr", { a: fr("FAUX"), z: fr("Zénith") })).toEqual({ saved: 1 });
    const page = await client.getTranslations("fr", 0);
    expect(page.cards.a).toMatchObject({ name: "Anneau" });
    expect(page.cards.z).toMatchObject({ name: "Zénith" });
    await client.putTranslations("fr", { a: null });
    expect((await client.getTranslations("fr", 0)).cards.a).toMatchObject({ name: "Anneau" });
    // La recherche du serveur auprès de Scryfall fait foi : elle corrige, sans que « aucune » efface une traduction.
    server.store.translations.save("fr", { a: fr("Anneau corrigé") }, "scryfall");
    server.store.translations.save("fr", { a: null }, "scryfall");
    expect((await client.getTranslations("fr", 0)).cards.a).toMatchObject({ name: "Anneau corrigé" });
  });

  it("refuse l'anonyme, une langue invalide et un lot illisible", async () => {
    const { group, url } = await start();
    const { client } = await join(url, group.id, "1", "Rémi");
    expect((await fetch(`${url}/api/translations?lang=fr&depuis=0`)).status).toBe(401);
    expect((await fetch(`${url}/api/translations?lang=FR!&depuis=0`, { headers: { Authorization: "Bearer x" } })).status).toBe(401);
    await expect(client.getTranslations("français", 0)).rejects.toBeInstanceOf(CentralError);
    await expect(client.putTranslations("fr", { a: { lang: "de", name: "x" } as never })).resolves.toEqual({ saved: 0 });
    await expect(client.putTranslations("fr", Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`c${i}`, null])))).rejects.toBeInstanceOf(CentralError);
  });

  it("garde le catalogue des cartes de decks partagés et importés, et compte l'avancement", async () => {
    const { server, group, url } = await start();
    const { client } = await join(url, group.id, "1", "Rémi");
    const cardOf = (id: string) => ({ id, oracleId: `o-${id}`, name: id, set: "c21", collectorNumber: "1", typeLine: "Land" });
    const withCards = (...ids: string[]) =>
      ({ commanders: [cardOf(ids[0]!)], cards: ids.slice(1).map((id) => ({ card: cardOf(id), quantity: 1 })) }) as unknown as ResolvedDeck;
    await client.shareDeck({ id: "d1", name: "Partagé", text: "", deck: withCards("a", "b") });
    await client.putMyDeck({ id: "d2", name: "Privé", text: "", deck: withCards("b", "c"), updatedAt: Date.now() });
    const t = server.store.translations;
    expect(t.scanDecks(0)).toMatchObject({ scanned: 2, added: 3 });
    expect(t.stats("fr")).toEqual({ catalog: 3, translated: 0, none: 0, pending: 3 });
    expect(t.toFetch("fr", 0, 10).map((c) => c.id)).toEqual(["a", "b", "c"]);
    t.save("fr", { a: fr("A"), b: null }, "scryfall", 5000);
    expect(t.stats("fr")).toEqual({ catalog: 3, translated: 1, none: 1, pending: 1 });
    expect((await client.translationStats("fr")).pending).toBe(1);
    // « Aucune traduction » : cherchée à nouveau seulement après le délai.
    expect(t.toFetch("fr", 4000, 10).map((c) => c.id)).toEqual(["c"]);
    expect(t.toFetch("fr", 6000, 10).map((c) => c.id)).toEqual(["c", "b"]);
    // La langue demandée par une appli est retenue pour la tâche de fond (seulement une vraie langue de carte).
    await client.getTranslations("de", 0);
    await client.getTranslations("zz", 0);
    expect(server.store.requestedCardLangs()).toEqual(["de"]);
  });
});

describe("rapports de bug (forum Discord)", () => {
  const forum = "https://discord.com/api/webhooks/42/bugs";
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString("base64");
  const journal = (n: number): GameLogFile =>
    ({ format: 1, gameId: "g", players: [], summary: {}, config: {}, seed: 1, actions: Array.from({ length: n }, (_, i) => ({ i })), log: [] }) as unknown as GameLogFile;
  const rapport = (extra: Partial<BugReportInput> = {}): BugReportInput => ({
    titre: "Sol Ring ne donne qu'un mana",
    observe: "Un seul mana @everyone",
    attendu: "Deux manas incolores",
    mode: "hors-partie",
    versions: { appli: "0.1.600", moteur: 24, protocole: 3 },
    contexte: { ecran: "partie", tour: 3, etape: "Phase principale 1", joueurActif: "Rémi", carte: "Sol Ring" },
    ...extra,
  });

  async function start(extra: { bugsWebhookUrl?: string; bugsTagIds?: string[]; bugSnapshot?: (t: string, g: string, m: string) => GameLogFile | null } = {}) {
    const posts: { url: string; payload: Record<string, any>; files: { name: string; text: string; size: number }[] }[] = [];
    const call = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).startsWith(forum)) {
        const form = init!.body as FormData;
        const files: { name: string; text: string; size: number }[] = [];
        for (const [key, value] of form.entries()) {
          if (key.startsWith("files[") && value instanceof Blob) files.push({ name: (value as File).name, text: await value.text(), size: value.size });
        }
        posts.push({ url: String(url), payload: JSON.parse(String(form.get("payload_json"))), files });
        return new Response(JSON.stringify({ id: "m1", channel_id: "777", guild_id: "999" }));
      }
      return fakeDiscord(url, init);
    }) as typeof fetch;
    const server = await startCentralServer({ port: 0, hostname: "127.0.0.1", dbPath: ":memory:", discord: { clientId: "cid", clientSecret: "secret", fetch: call }, ...extra });
    servers.push(server);
    const group = server.store.createGroup("Les amis", { guildId: "G1" });
    const url = `http://127.0.0.1:${server.port}`;
    const { joined, client } = await join(url, group.id, "1", "Rémi");
    return { posts, client, group, member: joined.member };
  }

  it("ouvre un post du forum avec le texte, la capture et le rapport, sans mention", async () => {
    const { posts, client } = await start({ bugsWebhookUrl: forum, bugsTagIds: ["123456789012345678"] });
    const r = await client.reportBug({ rapport: rapport(), capture: png });
    expect(r).toEqual({ thread: "777", url: "https://discord.com/channels/999/777" });
    expect(posts).toHaveLength(1);
    const { url, payload, files } = posts[0]!;
    expect(new URL(url).searchParams.get("wait")).toBe("true");
    expect(payload.thread_name).toBe("🐞 Sol Ring ne donne qu'un mana");
    expect(payload.applied_tags).toEqual(["123456789012345678"]);
    expect(payload.allowed_mentions).toEqual({ parse: [] });
    expect(payload.content).toContain("**Ce qui s'est passé**");
    expect(payload.content).toContain("Deux manas incolores");
    expect(payload.content).toContain("tour 3");
    expect(payload.content).toContain("Sol Ring");
    expect(payload.content).toContain("moteur 24");
    expect(payload.content).not.toContain("@everyone");
    expect(files.map((f) => f.name)).toEqual(["capture.png", "rapport-bug.json"]);
    expect(JSON.parse(files[1]!.text)).toMatchObject({ auteur: "Rémi", titre: "Sol Ring ne donne qu'un mana" });
  });

  it("solo : relit le journal compressé envoyé par l'appli et le joint en JSON", async () => {
    const { posts, client } = await start({ bugsWebhookUrl: forum });
    const packed = gzipSync(JSON.stringify(journal(5))).toString("base64");
    await client.reportBug({ rapport: rapport({ mode: "solo" }), journal: packed });
    const file = posts[0]!.files.find((f) => f.name.startsWith("journal-partie-bug-"))!;
    expect(JSON.parse(file.text).actions).toHaveLength(5);
    const bad = await client.reportBug({ rapport: rapport({ mode: "solo" }), journal: gzipSync('{"format":2}').toString("base64") }).catch((e: CentralError) => e.status);
    expect(bad).toBe(400);
  });

  it("en ligne : le journal vient de la table du serveur, pour un membre assis seulement", async () => {
    const calls: string[][] = [];
    const { posts, client, group, member } = await start({
      bugsWebhookUrl: forum,
      bugSnapshot: (t, g, m) => {
        calls.push([t, g, m]);
        return journal(2);
      },
    });
    await client.reportBug({ rapport: rapport({ mode: "en-ligne", tableId: "0123456789abcdef" }), journal: "ignoré" });
    expect(calls).toEqual([["0123456789abcdef", group.id, member.id]]);
    expect(posts[0]!.files.some((f) => f.name.startsWith("journal-partie-bug-"))).toBe(true);
  });

  it("refuse sans forum réglé, un rapport incomplet, une fausse capture et l'excès de rapports", async () => {
    const none = await start({});
    expect(await none.client.reportBug({ rapport: rapport() }).catch((e: CentralError) => e.status)).toBe(503);
    const { client, posts } = await start({ bugsWebhookUrl: forum });
    expect(await client.reportBug({ rapport: rapport({ observe: "  " }) }).catch((e: CentralError) => e.status)).toBe(400);
    expect(await client.reportBug({ rapport: rapport(), capture: Buffer.from("pas une image").toString("base64") }).catch((e: CentralError) => e.status)).toBe(400);
    for (let i = 0; i < 6; i++) await client.reportBug({ rapport: rapport() });
    expect(await client.reportBug({ rapport: rapport() }).catch((e: CentralError) => e.status)).toBe(429);
    expect(posts).toHaveLength(6);
    expect(await new CentralClient({ url: "http://127.0.0.1:1" }).reportBug({ rapport: rapport() }).catch((e: CentralError) => e.status)).toBe(0);
  });
});
