import { afterEach, describe, expect, it } from "vitest";
import { CentralClient, CentralError, describeNetworkError, normalizeCentralUrl, type GameSummary, type ResolvedDeck } from "@magic-trims/core";
import { startCentralServer, type CentralServer } from "../src/server.js";

const servers: CentralServer[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) await s.close();
});

async function start() {
  const server = await startCentralServer({ port: 0, hostname: "127.0.0.1", dbPath: ":memory:", adminKey: "cle-admin" });
  servers.push(server);
  const group = server.store.createGroup("Les amis");
  const url = `http://127.0.0.1:${server.port}`;
  return { server, group, url };
}

const deck = (name: string): ResolvedDeck =>
  ({
    commanders: [{ id: "c1", oracleId: "o1", name, typeLine: "Legendary Creature" }],
    cards: [{ card: { id: "x", oracleId: "ox", name: "Swamp", typeLine: "Basic Land — Swamp" }, quantity: 99 }],
  }) as unknown as ResolvedDeck;

describe("serveur central", () => {
  it("rejoint un groupe avec son code, quelle que soit la façon de le taper", async () => {
    const { group, url } = await start();
    const joined = await new CentralClient({ url }).join(group.code.toLowerCase().replace("-", " "), "Rémi");
    expect(joined.group.name).toBe("Les amis");
    expect(joined.member.name).toBe("Rémi");
    const me = await new CentralClient({ url, token: joined.token }).me();
    expect(me.member.id).toBe(joined.member.id);
  });

  it("refuse un code inconnu et un jeton invalide", async () => {
    const { url } = await start();
    await expect(new CentralClient({ url }).join("AAAAA-BBBBB", "Rémi")).rejects.toMatchObject({ status: 404 });
    await expect(new CentralClient({ url, token: "faux" }).listDecks()).rejects.toMatchObject({ status: 401 });
  });

  it("reprend le même compte sur un autre PC sans déconnecter le premier", async () => {
    const { group, url } = await start();
    const first = await new CentralClient({ url }).join(group.code, "Rémi", { device: "PC fixe" });
    const second = await new CentralClient({ url }).join(group.code, "Rémi", { device: "Portable" });
    expect(second.member.id).toBe(first.member.id);
    const fixe = new CentralClient({ url, token: first.token });
    expect((await fixe.me()).member.id).toBe(first.member.id);
    const devices = await fixe.listDevices();
    expect(devices.map((d) => d.label).sort()).toEqual(["PC fixe", "Portable"]);
    expect(devices.find((d) => d.current)?.label).toBe("PC fixe");
    // Déconnecter le portable depuis le PC fixe.
    await fixe.removeDevice(devices.find((d) => !d.current)!.id);
    await expect(new CentralClient({ url, token: second.token }).me()).rejects.toMatchObject({ status: 401 });
    expect((await fixe.listDevices()).length).toBe(1);
  });

  it("partage des decks dans le groupe, seul le propriétaire peut les modifier ou les retirer", async () => {
    const { group, url } = await start();
    const remi = new CentralClient({ url, token: (await new CentralClient({ url }).join(group.code, "Rémi")).token });
    const alex = new CentralClient({ url, token: (await new CentralClient({ url }).join(group.code, "Alex")).token });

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

  it("ne mélange pas les decks de deux groupes", async () => {
    const { server, group, url } = await start();
    const other = server.store.createGroup("Autres");
    const a = new CentralClient({ url, token: (await new CentralClient({ url }).join(group.code, "A")).token });
    const b = new CentralClient({ url, token: (await new CentralClient({ url }).join(other.code, "B")).token });
    await a.shareDeck({ id: "d1", name: "Deck A", text: "", deck: deck("A") });
    expect(await b.listDecks()).toEqual([]);
  });

  it("refuse un deck illisible", async () => {
    const { group, url } = await start();
    const remi = new CentralClient({ url, token: (await new CentralClient({ url }).join(group.code, "Rémi")).token });
    await expect(
      remi.shareDeck({ id: "d1", name: "x", text: "", deck: { foo: 1 } as unknown as ResolvedDeck }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("limite les essais de code ratés", async () => {
    const { group, url } = await start();
    const c = new CentralClient({ url });
    for (let i = 0; i < 10; i++) await c.join("ZZZZZ-ZZZZZ", "x").catch(() => {});
    await expect(c.join(group.code, "Rémi")).rejects.toMatchObject({ status: 429 });
  });
});

describe("administration à distance", () => {
  it("crée et liste les groupes avec la clé d'administration", async () => {
    const { url } = await start();
    const call = (key: string, method: string, body?: unknown) =>
      fetch(`${url}/api/admin/groups`, {
        method,
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    expect((await call("fausse", "GET")).status).toBe(403);
    const created = (await (await call("cle-admin", "POST", { name: "Jeudi" })).json()) as { code: string; name: string };
    expect(created.code).toMatch(/^[0-9A-Z]{5}-[0-9A-Z]{5}$/);
    const list = (await (await call("cle-admin", "GET")).json()) as { groups: { name: string }[] };
    expect(list.groups.map((g) => g.name)).toEqual(["Les amis", "Jeudi"]);
    const joined = await new CentralClient({ url }).join(created.code, "Rémi");
    expect(joined.group.name).toBe("Jeudi");
  });

  it("ferme l'administration quand aucune clé n'est configurée", async () => {
    const server = await startCentralServer({ port: 0, hostname: "127.0.0.1", dbPath: ":memory:" });
    servers.push(server);
    const res = await fetch(`http://127.0.0.1:${server.port}/api/admin/groups`, { headers: { Authorization: "Bearer " } });
    expect(res.status).toBe(403);
  });
});

describe("client du serveur central", () => {
  it("complète l'adresse saisie", () => {
    expect(normalizeCentralUrl("magic-trims-central.toto.workers.dev")).toBe(
      "https://magic-trims-central.toto.workers.dev",
    );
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
    expect(describeNetworkError(dns, "https://x.dev", 5000)).toMatch(/ENOTFOUND.*DNS/);
    const cert = new Error("net::ERR_CERT_AUTHORITY_INVALID");
    expect(describeNetworkError(cert, "https://x.dev", 5000)).toMatch(/ERR_CERT_AUTHORITY_INVALID.*certificat/);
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

  async function members() {
    const { group, url } = await start();
    const join = async (name: string) =>
      new CentralClient({ url, token: (await new CentralClient({ url }).join(group.code, name)).token });
    return { url, group, remi: await join("Rémi"), lea: await join("Léa") };
  }

  it("enregistre une partie avec son journal et la montre à tout le groupe", async () => {
    const { remi, lea } = await members();
    const log = Buffer.from("journal de test".repeat(200_000)).toString("base64"); // plusieurs morceaux
    await remi.reportGame({ summary: summary("g1", 10_000_000), log });
    await remi.reportGame({ summary: summary("g2", 20_000_000), log: "" });
    const games = await lea.listGames();
    expect(games.map((g) => g.id)).toEqual(["g2", "g1"]);
    expect(games[1]).toMatchObject({ winners: ["Rémi"], turns: 12, reportedBy: { name: "Rémi" } });
    expect(games[1]!.logSize).toBeGreaterThan(1_000_000);
    expect(await lea.gameLog("g1")).toBe(log);
    expect(await lea.gameLog("g2")).toBe("");
    await expect(lea.gameLog("inconnue")).rejects.toMatchObject({ status: 404 });
  });

  it("ignore un envoi répété de la même partie", async () => {
    const { remi } = await members();
    await remi.reportGame({ summary: summary("g1", 10_000_000), log: "QQ==" });
    const again = await remi.reportGame({ summary: { ...summary("g1", 10_000_000), turns: 99 }, log: "Zg==" });
    expect(again.turns).toBe(12);
    expect(await remi.gameLog("g1")).toBe("QQ==");
    expect(await remi.listGames()).toHaveLength(1);
  });

  it("garde les historiques des groupes séparés et refuse les résumés ou journaux invalides", async () => {
    const { remi, url } = await members();
    const other = await start();
    const stranger = new CentralClient({
      url: other.url,
      token: (await new CentralClient({ url: other.url }).join(other.group.code, "Zoé")).token,
    });
    await remi.reportGame({ summary: summary("g1", 10_000_000), log: "QQ==" });
    expect(await stranger.listGames()).toEqual([]);
    await expect(stranger.gameLog("g1")).rejects.toMatchObject({ status: 404 });
    const bad = (s: unknown, log = "QQ==") =>
      remi.reportGame({ summary: s as GameSummary, log }).catch((e: unknown) => (e as CentralError).status);
    expect(await bad({ ...summary("g1", 10_000_000), players: [summary("g1", 10_000_000).players[0]] })).toBe(400);
    expect(await bad({ ...summary("g1", 10_000_000), mode: "inconnu" })).toBe(400);
    expect(await bad(summary("g1", 10_000_000), "pas du base64 !")).toBe(400);
    expect(await new CentralClient({ url, token: "faux" }).listGames().catch((e: CentralError) => e.status)).toBe(401);
  });
});


describe("connexion Discord", () => {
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
      // Serveur « G1 » : le compte 1 y est (rôle R1, surnom), le 2 y est sans rôle, les autres n'y sont pas.
      if (!u.includes("/guilds/G1/")) return new Response("{}", { status: 403 });
      if (id === "1") return new Response(JSON.stringify({ nick: "Rémi du serveur", roles: ["R1"] }));
      if (id === "2") return new Response(JSON.stringify({ nick: null, roles: [] }));
      return new Response("{}", { status: 404 });
    }
    return new Response(JSON.stringify({ id, username: `user${id}`, global_name: id === "1" ? "Rémi D." : null }));
  }) as typeof fetch;

  async function startDiscord() {
    const server = await startCentralServer({
      port: 0,
      hostname: "127.0.0.1",
      dbPath: ":memory:",
      discord: { clientId: "cid", clientSecret: "secret", fetch: fakeDiscord },
    });
    servers.push(server);
    const group = server.store.createGroup("Les amis");
    return { server, group, url: `http://127.0.0.1:${server.port}` };
  }

  /** Joue le navigateur : suit l'URL d'autorisation puis appelle le retour de Discord. */
  async function login(url: string, discordId: string, code = `code-${discordId}`) {
    const client = new CentralClient({ url });
    const started = await client.authStart();
    const authorize = new URL(started.url);
    expect(authorize.origin + authorize.pathname).toBe("https://discord.com/oauth2/authorize");
    expect(authorize.searchParams.get("client_id")).toBe("cid");
    expect(authorize.searchParams.get("redirect_uri")).toBe(`${url}/api/auth/callback`);
    expect(await client.authPoll(started)).toEqual({ status: "pending" });
    const back = await fetch(`${url}/api/auth/callback?state=${authorize.searchParams.get("state")}&code=${code}`);
    return { client, auth: { state: started.state, secret: started.secret }, back };
  }

  it("annonce Discord et refuse l'ancien mode pseudo + code", async () => {
    const { group, url } = await startDiscord();
    expect((await new CentralClient({ url }).info()).discord).toBe(true);
    await expect(new CentralClient({ url }).join(group.code, "Rémi")).rejects.toMatchObject({ status: 403 });
  });

  it("sans Discord configuré, la connexion Discord est fermée", async () => {
    const { url } = await start();
    expect((await new CentralClient({ url }).info()).discord).toBe(false);
    await expect(new CentralClient({ url }).authStart()).rejects.toMatchObject({ status: 501 });
  });

  it("connecte avec Discord, depuis deux PC, sur le même joueur", async () => {
    const { group, url } = await startDiscord();
    const a = await login(url, "1");
    expect(a.back.status).toBe(200);
    expect(await a.client.authPoll(a.auth)).toMatchObject({ status: "ready", name: "Rémi D.", groups: [] });
    const joined = await a.client.join(group.code, "Rémi", { device: "PC fixe", auth: a.auth });
    const b = await login(url, "1");
    const second = await b.client.join(group.code, "Rémi", { device: "Portable", auth: b.auth });
    expect(second.member.id).toBe(joined.member.id);
    expect(await new CentralClient({ url, token: joined.token }).me()).toMatchObject({ discord: true });
    expect((await new CentralClient({ url, token: second.token }).listDevices()).length).toBe(2);
  });

  it("ne sert une connexion Discord qu'une fois et refuse un secret faux", async () => {
    const { group, url } = await startDiscord();
    const a = await login(url, "1");
    await expect(a.client.authPoll({ ...a.auth, secret: "faux" })).rejects.toMatchObject({ status: 404 });
    await expect(a.client.join(group.code, "Rémi", { auth: { ...a.auth, secret: "faux" } })).rejects.toMatchObject({ status: 401 });
    await a.client.join(group.code, "Rémi", { auth: a.auth });
    await expect(a.client.join(group.code, "Rémi", { auth: a.auth })).rejects.toMatchObject({ status: 401 });
  });

  it("refuse une connexion Discord pas terminée ou un code refusé par Discord", async () => {
    const { group, url } = await startDiscord();
    const client = new CentralClient({ url });
    const started = await client.authStart();
    await expect(client.join(group.code, "Rémi", { auth: started })).rejects.toMatchObject({ status: 401 });
    const bad = await login(url, "2", "mauvais");
    expect(bad.back.status).toBe(502);
    await expect(bad.client.authPoll(bad.auth)).resolves.toEqual({ status: "pending" });
    const unknown = await fetch(`${url}/api/auth/callback?state=inconnu&code=code-3`);
    expect(unknown.status).toBe(400);
  });

  it("lie un ancien compte à Discord : l'ancien jeton meurt et le pseudo n'est plus pris par un autre compte", async () => {
    const { server, group, url } = await startDiscord();
    const legacy = await new CentralClient({ url }).join(group.code, "Rémi").catch(() => null);
    expect(legacy).toBeNull();
    // Ancien compte créé avant Discord : directement dans la base.
    const old = await server.store.join({ code: group.code }, "Rémi", "ancien");
    if (old.kind !== "ok") throw new Error("compte non créé");
    const a = await login(url, "1");
    const linked = await a.client.join(group.code, "Rémi", { device: "PC fixe", auth: a.auth });
    expect(linked.member.id).toBe(old.member.id);
    const other = await login(url, "2");
    await expect(other.client.join(group.code, "Rémi", { auth: other.auth })).rejects.toMatchObject({ status: 409 });
    expect((await new CentralClient({ url, token: linked.token }).me()).member.id).toBe(old.member.id);
  });

  it("un compte Discord neuf crée un nouveau joueur", async () => {
    const { group, url } = await startDiscord();
    const a = await login(url, "7");
    const joined = await a.client.join(group.code, "Alice", { auth: a.auth });
    expect(joined.member.name).toBe("Alice");
  });

  it("ouvre le groupe aux membres du serveur Discord, sans code", async () => {
    const { server, url } = await startDiscord();
    const group = server.store.createGroup("Serveur", { guildId: "G1" });
    const ok = await login(url, "1");
    const poll = await ok.client.authPoll(ok.auth);
    expect(poll).toMatchObject({ status: "ready", groups: [{ id: group.id, nick: "Rémi du serveur", existing: null, claimable: [] }] });
    const joined = await ok.client.join({ groupId: group.id }, "Rémi du serveur", { auth: ok.auth });
    expect(joined.group.id).toBe(group.id);
    // Quelqu'un hors du serveur est refusé, même avec le code du groupe.
    const out = await login(url, "3");
    expect(await out.client.authPoll(out.auth)).toMatchObject({ status: "ready", groups: [] });
    await expect(out.client.join({ groupId: group.id }, "Intrus", { auth: out.auth })).rejects.toMatchObject({ status: 403 });
    const out2 = await login(url, "3");
    await expect(out2.client.join(group.code, "Intrus", { auth: out2.auth })).rejects.toMatchObject({ status: 403 });
  });

  it("exige le rôle quand le groupe en demande un", async () => {
    const { server, url } = await startDiscord();
    const group = server.store.createGroup("Serveur", { guildId: "G1", roleId: "R1" });
    const withRole = await login(url, "1");
    expect(await withRole.client.authPoll(withRole.auth)).toMatchObject({ groups: [{ id: group.id }] });
    const noRole = await login(url, "2");
    expect(await noRole.client.authPoll(noRole.auth)).toMatchObject({ groups: [] });
  });

  it("propose à un ancien joueur de reprendre son compte en rejoignant par le serveur Discord", async () => {
    const { server, url } = await startDiscord();
    const group = server.store.createGroup("Magic at the beach");
    const old = await server.store.join({ code: group.code }, "Rémi", "ancien");
    if (old.kind !== "ok") throw new Error("compte non créé");
    // Le groupe existant est ensuite relié au serveur Discord.
    server.store.setGroupDiscord("Magic at the beach", "G1", null);
    const a = await login(url, "1");
    expect(await a.client.authPoll(a.auth)).toMatchObject({ groups: [{ existing: null, claimable: ["Rémi"] }] });
    const joined = await a.client.join({ groupId: group.id }, "Rémi", { auth: a.auth });
    expect(joined.member.id).toBe(old.member.id);
    const b = await login(url, "1");
    expect(await b.client.authPoll(b.auth)).toMatchObject({ groups: [{ existing: "Rémi", claimable: [] }] });
  });
});
