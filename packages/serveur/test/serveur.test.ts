import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { CentralClient, chooseBotAction, ENGINE_VERSION, GameClient, type LobbyState, type ServerMessage } from "@magic-trims/core";
import { fakeDeck } from "../../host/test/helpers.js";
import { ConfigError, configFromEnv } from "../src/config.js";
import { journalConsole } from "../src/journal.js";
import { donneesProgression } from "../src/progression.js";
import { startServeur, type Serveur, type ServeurOptions } from "../src/serveur.js";

const serveurs: Serveur[] = [];
const clients: GameClient[] = [];
afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  for (const s of serveurs.splice(0)) await s.close();
});

/** Faux Discord : le code « code-<id> » donne l'utilisateur <id>, membre du serveur Discord « G1 ». */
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

async function start(extra: Partial<ServeurOptions> = {}) {
  const dataDir = extra.dataDir ?? (await mkdtemp(join(tmpdir(), "magic-trims-serveur-")));
  const serveur = await startServeur({
    port: 0,
    hostname: "127.0.0.1",
    dataDir,
    maxTables: 2,
    languesCartes: ["fr"],
    traductionsDeFond: false,
    trustProxy: false,
    version: "test",
    adminKey: "cle-admin-assez-longue-pour-le-test",
    discord: { clientId: "cid", clientSecret: "secret", fetch: fakeDiscord },
    ...extra,
  });
  serveurs.push(serveur);
  return { serveur, dataDir, url: `http://127.0.0.1:${serveur.port}`, ws: `ws://127.0.0.1:${serveur.port}` };
}

/** Un membre du groupe connecté avec Discord : rend son jeton d'appareil. */
async function membre(url: string, groupId: string, discordId: string): Promise<string> {
  const client = new CentralClient({ url });
  const started = await client.authStart();
  const state = new URL(started.url).searchParams.get("state");
  await fetch(`${url}/api/auth/callback?state=${state}&code=code-${discordId}`);
  const joined = await client.join(groupId, `Joueur ${discordId}`, { auth: { state: started.state, secret: started.secret } });
  return joined.token;
}

const ouvrir = (url: string, token?: string) =>
  fetch(`${url}/api/tables`, { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {} });

function joueur(ws: string, id: string, name: string, extra: Partial<ConstructorParameters<typeof GameClient>[0]> = {}) {
  const c = new GameClient({ url: `${ws}/tables/${id}`, name, autoReconnect: false, ...extra });
  clients.push(c);
  return c;
}

function next<T>(c: GameClient, event: "lobby", predicate: (v: T) => boolean): Promise<T> {
  return new Promise((resolve) => {
    const off = c.on(event as never, ((v: T) => {
      if (predicate(v)) {
        off();
        resolve(v);
      }
    }) as never);
  });
}

/** Deux membres assis, decks choisis, partie lancée et mains gardées. */
async function partieLancee(ws: string, id: string, jetonHote: string, jetonInvite: string) {
  const alice = joueur(ws, id, "Alice", { auth: jetonHote });
  const bruno = joueur(ws, id, "Bruno", { auth: jetonInvite });
  await alice.connect();
  await bruno.connect();
  const decks = next<LobbyState>(alice, "lobby", (l) => l.players.length === 2 && l.players.every((p) => p.deck));
  alice.setDeck(fakeDeck("Alice"));
  bruno.setDeck(fakeDeck("Bruno"));
  await decks;
  const pret = next<LobbyState>(alice, "lobby", (l) => l.players.every((p) => p.ready));
  bruno.setReady(true);
  await pret;
  const lancee = new Promise<void>((resolve) => alice.on("state", () => resolve()));
  alice.start();
  await lancee;
  expect((await alice.act({ type: "keepHand" })).ok).toBe(true);
  expect((await bruno.act({ type: "keepHand" })).ok).toBe(true);
  return { alice, bruno };
}

describe("configuration par variables d'environnement", () => {
  it("donne les valeurs par défaut de l'image", () => {
    const config = configFromEnv({ DISCORD_CLIENT_ID: "cid", DISCORD_CLIENT_SECRET: "s" });
    expect(config).toMatchObject({ port: 47475, dataDir: "/data", maxTables: 2, trustProxy: false, version: "dev" });
    expect(config.adminKey).toBeUndefined();
  });

  it("liste tout ce qui manque ou est faux", () => {
    let err: unknown;
    try {
      configFromEnv({ MAGIC_TRIMS_MAX_TABLES: "50", ADMIN_KEY: "court", DISCORD_WEBHOOK_URL: "http://exemple.fr" });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ConfigError);
    const message = (err as Error).message;
    for (const attendu of ["DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "MAGIC_TRIMS_MAX_TABLES", "ADMIN_KEY", "DISCORD_WEBHOOK_URL"]) {
      expect(message).toContain(attendu);
    }
  });

  it("lit les réglages des mises à jour (Watchtower et registre)", () => {
    const base = { DISCORD_CLIENT_ID: "cid", DISCORD_CLIENT_SECRET: "s" };
    expect(configFromEnv(base).miseAJour).toEqual({ image: "ghcr.io/rabhynoide/magic-trims-serveur", recherche: true, intervalleMin: 60, auto: true });
    const jeton = "j".repeat(32);
    expect(
      configFromEnv({ ...base, MAGIC_TRIMS_WATCHTOWER_URL: "http://watchtower:8080", MAGIC_TRIMS_WATCHTOWER_JETON: jeton, MAGIC_TRIMS_REGISTRE_JETON: "ghp_x", MAGIC_TRIMS_MAJ_AUTO: "non", MAGIC_TRIMS_MAJ_INTERVALLE: "0" }).miseAJour,
    ).toEqual({ image: "ghcr.io/rabhynoide/magic-trims-serveur", recherche: true, intervalleMin: 0, auto: false, jeton: "ghp_x", watchtower: { url: "http://watchtower:8080", jeton } });
    expect(() => configFromEnv({ ...base, MAGIC_TRIMS_WATCHTOWER_URL: "http://watchtower:8080" })).toThrow("vont ensemble");
    expect(() => configFromEnv({ ...base, MAGIC_TRIMS_IMAGE: "ghcr.io/a/b:latest" })).toThrow("sans étiquette");
  });

  it("lit le mandataire, les tables et les webhooks", () => {
    const config = configFromEnv({
      DISCORD_CLIENT_ID: "cid",
      DISCORD_CLIENT_SECRET: "s",
      MAGIC_TRIMS_TRUST_PROXY: "oui",
      MAGIC_TRIMS_MAX_TABLES: "1",
      DISCORD_RESULTS_WEBHOOK_URL: "https://discord.com/api/webhooks/1/abc",
    });
    expect(config).toMatchObject({ trustProxy: true, maxTables: 1, resultsWebhookUrl: "https://discord.com/api/webhooks/1/abc" });
    const bugs = configFromEnv({
      DISCORD_CLIENT_ID: "cid",
      DISCORD_CLIENT_SECRET: "s",
      DISCORD_BUGS_WEBHOOK_URL: "https://discord.com/api/webhooks/3/ghi",
      DISCORD_BUGS_TAG_IDS: "123456789012345678, 223456789012345678",
    });
    expect(bugs).toMatchObject({ bugsWebhookUrl: "https://discord.com/api/webhooks/3/ghi", bugsTagIds: ["123456789012345678", "223456789012345678"] });
    expect(() => configFromEnv({ DISCORD_CLIENT_ID: "cid", DISCORD_CLIENT_SECRET: "s", DISCORD_BUGS_TAG_IDS: "bug" })).toThrow(/DISCORD_BUGS_TAG_IDS/);
  });
});

describe("serveur unique", () => {
  it("répond à la vérification de santé et sert l'API du serveur central sur le même port", async () => {
    const { serveur, url } = await start();
    const sante = (await (await fetch(`${url}/sante`)).json()) as Record<string, unknown>;
    expect(sante).toMatchObject({ ok: true, version: "test", engine: ENGINE_VERSION, tables: 0, maxTables: 2 });
    const groups = await fetch(`${url}/api/admin/groups`, { headers: { Authorization: "Bearer cle-admin-assez-longue-pour-le-test" } });
    expect(groups.status).toBe(200);
    serveur.store.createGroup("Les amis", { guildId: "G1" });
    const apres = await (await fetch(`${url}/api/admin/groups`, { headers: { Authorization: "Bearer cle-admin-assez-longue-pour-le-test" } })).json();
    expect(JSON.stringify(apres)).toContain("Les amis");
  });

  it("ouvre une table de Campagne seulement après le préconstruit de départ, une table à la fois", async () => {
    const { serveur, url } = await start({ progression: donneesProgression() });
    const group = serveur.store.createGroup("Les amis", { guildId: "G1" });
    const jeton = await membre(url, group.id, "1");
    const auth = { Authorization: `Bearer ${jeton}`, "Content-Type": "application/json" };
    const ouvrirCampagne = () => fetch(`${url}/api/tables`, { method: "POST", headers: auth, body: JSON.stringify({ campagne: true }) });
    const refus = await ouvrirCampagne();
    expect(refus.status).toBe(409);
    expect(((await refus.json()) as { error: string }).error).toContain("préconstruit de départ");
    const depart = serveur.store.progression!.etat("1").departs[0]!.id;
    const dep = await fetch(`${url}/api/campagne/depart`, { method: "POST", headers: auth, body: JSON.stringify({ opId: "d1", preconId: depart }) });
    expect(dep.status).toBe(200);
    const ouverte = await ouvrirCampagne();
    expect(ouverte.status).toBe(201);
    expect(await ouverte.json()).toMatchObject({ campagne: true, existing: false });
    expect(serveur.tables.list()[0]).toMatchObject({ campagne: true });
    // Même membre, autre type de partie : refusé tant que la table de Campagne est ouverte.
    const libre = await ouvrir(url, jeton);
    expect(libre.status).toBe(409);
    expect((await ouvrirCampagne()).status).toBe(200);
    const liste = (await (await fetch(`${url}/api/tables`, { headers: auth })).json()) as { tables: { campagne: boolean }[] };
    expect(liste.tables[0]!.campagne).toBe(true);
  });

  it("n'ouvre une table qu'à un membre du groupe, une par membre, dans la limite des tables, avec un message Discord", async () => {
    const webhooks: string[] = [];
    const discord = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes("/api/webhooks/")) {
        webhooks.push(String(init?.body));
        return new Response(null, { status: 204 });
      }
      return fakeDiscord(url, init);
    }) as typeof fetch;
    const { serveur, url } = await start({ discord: { clientId: "cid", clientSecret: "secret", fetch: discord }, webhookUrl: "https://discord.com/api/webhooks/1/abc" });
    const group = serveur.store.createGroup("Les amis", { guildId: "G1" });
    expect((await ouvrir(url)).status).toBe(401);
    expect((await ouvrir(url, "faux")).status).toBe(401);
    const jeton = await membre(url, group.id, "1");
    const a = await ouvrir(url, jeton);
    expect(a.status).toBe(201);
    const table = (await a.json()) as { id: string; path: string; existing: boolean };
    expect(table.id).toMatch(/^[0-9a-f]{16}$/);
    expect(table).toMatchObject({ path: `/tables/${table.id}`, existing: false });
    await vi.waitFor(() => expect(webhooks).toHaveLength(1));
    expect(webhooks[0]).toContain("**Joueur 1** ouvre une table en ligne");
    // Le même membre retrouve sa table au lieu d'en ouvrir une deuxième (et pas de second message).
    const encore = await ouvrir(url, jeton);
    expect(encore.status).toBe(200);
    expect(await encore.json()).toMatchObject({ id: table.id, existing: true });
    expect((await ouvrir(url, await membre(url, group.id, "2"))).status).toBe(201);
    const pleine = await ouvrir(url, await membre(url, group.id, "3"));
    expect(pleine.status).toBe(503);
    expect(((await pleine.json()) as { error: string }).error).toContain("2 tables");

    const autre = await membre(url, group.id, "4");
    const liste = (await (await fetch(`${url}/api/tables`, { headers: { Authorization: `Bearer ${autre}` } })).json()) as {
      max: number;
      tables: { id: string; mine: boolean; seated: boolean; started: boolean; creatorName: string; mode: string; players: unknown[] }[];
    };
    expect(liste.max).toBe(2);
    expect(liste.tables).toHaveLength(2);
    expect(liste.tables[0]).toMatchObject({ creatorName: "Joueur 1", mode: "freeForAll", players: [], mine: false, seated: false, started: false });
    // Rien de secret dans la liste.
    expect(JSON.stringify(liste)).not.toMatch(/hostKey|token|account/);
    expect(webhooks).toHaveLength(2);
  });

  it("montre les membres du groupe : hors ligne, en ligne, absent, en partie", async () => {
    const { serveur, url, ws } = await start();
    const group = serveur.store.createGroup("Les amis", { guildId: "G1" });
    const autreGroupe = serveur.store.createGroup("Autres", { guildId: "G2" });
    const jeton1 = await membre(url, group.id, "1");
    const jeton2 = await membre(url, group.id, "2");
    const jeton3 = await membre(url, group.id, "3");
    await membre(url, autreGroupe.id, "9");
    const lister = async (jeton: string, corps?: { active: boolean }) => {
      const r = await fetch(`${url}/api/membres`, {
        method: corps ? "POST" : "GET",
        headers: { Authorization: `Bearer ${jeton}`, "Content-Type": "application/json" },
        ...(corps ? { body: JSON.stringify(corps) } : {}),
      });
      expect(r.status).toBe(200);
      return ((await r.json()) as { members: { name: string; me: boolean; presence: string; table?: { id: string; started: boolean } }[] }).members;
    };
    expect((await fetch(`${url}/api/membres`)).status).toBe(401);
    // Personne n'a encore battu : tous hors ligne, et seulement ceux du groupe.
    let membres = await lister(jeton1);
    expect(membres.map((m) => [m.name, m.presence, m.me])).toEqual([["Joueur 1", "hors-ligne", true], ["Joueur 2", "hors-ligne", false], ["Joueur 3", "hors-ligne", false]]);
    await lister(jeton1, { active: true });
    await lister(jeton3, { active: false });
    membres = await lister(jeton2);
    expect(membres.map((m) => m.presence)).toEqual(["en-ligne", "hors-ligne", "absent"]);
    // Assis à une table dont la partie a commencé : « en partie », avec la table (pour regarder la partie).
    const { id } = (await (await ouvrir(url, jeton1)).json()) as { id: string };
    await partieLancee(ws, id, jeton1, jeton2);
    membres = await lister(jeton3);
    expect(membres.map((m) => m.presence)).toEqual(["en-partie", "en-partie", "absent"]);
    expect(membres[0]!.table).toEqual({ id, started: true });
    expect(membres[2]!.table).toBeUndefined();
  });

  it("ne fait entrer à la table que les membres de son groupe, sous leur nom du groupe", async () => {
    const { serveur, url, ws } = await start();
    const group = serveur.store.createGroup("Les amis", { guildId: "G1" });
    const autreGroupe = serveur.store.createGroup("Les autres", { guildId: "G1" });
    const jeton1 = await membre(url, group.id, "1");
    const { id } = (await (await ouvrir(url, jeton1)).json()) as { id: string };

    // Sans jeton, ou avec le jeton d'un autre groupe : refusé.
    await expect(joueur(ws, id, "Intrus").connect()).rejects.toThrow("reconnecte-toi avec Discord");
    await expect(joueur(ws, id, "Intrus", { auth: "faux" }).connect()).rejects.toThrow("reconnecte-toi avec Discord");
    const etranger = await membre(url, autreGroupe.id, "9");
    await expect(joueur(ws, id, "Intrus", { auth: etranger }).connect()).rejects.toThrow("autre groupe");

    const bruno = joueur(ws, id, "Bruno", { auth: await membre(url, group.id, "2") });
    const alice = joueur(ws, id, "Alice", { auth: jeton1 });
    // Le créateur est l'hôte, même arrivé après, sans clé d'hôte.
    expect((await bruno.connect()).isHost).toBe(false);
    expect((await alice.connect()).isHost).toBe(true);
    const both = next<LobbyState>(alice, "lobby", (l) => l.players.length === 2 && l.players.every((p) => p.deck));
    alice.setDeck(fakeDeck("Alice"));
    bruno.setDeck(fakeDeck("Bruno"));
    const lobby = await both;
    expect(lobby.players.map((p) => p.name)).toEqual(["Joueur 1", "Joueur 2"]);

    // Le client de `ws` propose permessage-deflate : le serveur l'accepte.
    const brut = new WebSocket(`${ws}/tables/${id}`);
    await new Promise((resolve) => brut.once("open", resolve));
    expect(brut.extensions).toContain("permessage-deflate");
    brut.close();

    expect(serveur.tables.list()[0]).toMatchObject({ id, started: false, creatorName: "Joueur 1" });
    expect(serveur.tables.list()[0]!.players).toHaveLength(2);
  });

  it("fait piloter les bots par l'appli du créateur, avec la seule vue du bot", async () => {
    const { serveur, url, ws } = await start();
    const group = serveur.store.createGroup("Les amis", { guildId: "G1" });
    const jeton1 = await membre(url, group.id, "1");
    const { id } = (await (await ouvrir(url, jeton1)).json()) as { id: string };
    const alice = joueur(ws, id, "Alice", { auth: jeton1 });
    const bruno = joueur(ws, id, "Bruno", { auth: await membre(url, group.id, "2") });
    const { playerId: aliceId } = await alice.connect();
    await bruno.connect();
    const brunoTurns: unknown[] = [];
    bruno.on("botTurn", (t) => brunoTurns.push(t));
    const salon = next<LobbyState>(alice, "lobby", (l) => l.players.length === 3 && l.players.every((p) => p.deck && p.ready));
    alice.setDeck(fakeDeck("Alice"));
    bruno.setDeck(fakeDeck("Bruno"));
    bruno.setReady(true);
    // Le bot garde sa main de départ seulement s'il a des terrains : on lui en donne 40.
    const botDeck = fakeDeck("Bot");
    botDeck.cards = botDeck.cards.map((c, i) => (i < 40 ? { ...c, card: { ...c.card, typeLine: "Basic Land — Island", manaCost: "", manaValue: 0 } } : c));
    alice.addBot(botDeck, "facile");
    const lobby = await salon;
    const bot = lobby.players.find((p) => p.isBot)!;
    expect(bot.pilotId).toBe(aliceId);
    const tour = new Promise<Extract<ServerMessage, { type: "botTurn" }>>((resolve) => alice.on("botTurn", resolve));
    alice.start();
    const t = await tour;
    expect(t.botId).toBe(bot.id);
    // Ni la main d'Alice ni celle de Bruno dans ce que reçoit l'appli qui pilote.
    expect(JSON.stringify(t.state)).not.toMatch(/Alice Card|Bruno Card/);
    alice.sendBotAction(t.botId, t.version, chooseBotAction(t.state, t.botId));
    // Le tirage de la main est aléatoire : avec 0-1 ou 6-7 terrains (≈ 15 %), le bot prend un mulligan au lieu de garder.
    // Les deux prouvent que l'action envoyée par l'appli qui pilote a été appliquée.
    await vi.waitFor(() => {
      const me = alice.view?.players[bot.id];
      expect(me?.handKept === true || (me?.mulligans ?? 0) > 0).toBe(true);
    });
    expect(brunoTurns).toHaveLength(0);
    // Partie finie avec un bot : la table est finie, rien dans l'historique.
    expect((await alice.act({ type: "concede" })).ok).toBe(true);
    expect((await bruno.act({ type: "concede" })).ok).toBe(true);
    await vi.waitFor(() => expect(serveur.tables.list()[0]).toMatchObject({ finished: true }));
    expect(serveur.store.listGames(group.id)).toHaveLength(0);
  });

  it("enregistre le résultat dans l'historique du groupe et l'annonce sur Discord", async () => {
    const webhooks: string[] = [];
    const discord = (async (u: string | URL | Request, init?: RequestInit) => {
      if (String(u).includes("/api/webhooks/")) {
        webhooks.push(String(init?.body));
        return new Response(null, { status: 204 });
      }
      return fakeDiscord(u, init);
    }) as typeof fetch;
    const { serveur, url, ws } = await start({ discord: { clientId: "cid", clientSecret: "secret", fetch: discord }, resultsWebhookUrl: "https://discord.com/api/webhooks/2/def" });
    const group = serveur.store.createGroup("Les amis", { guildId: "G1" });
    const jeton1 = await membre(url, group.id, "1");
    const { id } = (await (await ouvrir(url, jeton1)).json()) as { id: string };
    const { alice, bruno } = await partieLancee(ws, id, jeton1, await membre(url, group.id, "2"));
    await bruno.act({ type: "concede" });
    await vi.waitFor(() => expect(serveur.store.listGames(group.id)).toHaveLength(1));
    const [partie] = serveur.store.listGames(group.id);
    expect(partie!.winners).toEqual(["Joueur 1"]);
    expect(serveur.store.gameLog(group.id, partie!.id)).toBeTruthy();
    await vi.waitFor(() => expect(webhooks.some((w) => w.includes("Joueur 1") && w.includes("gagne"))).toBe(true));
    expect(serveur.tables.list()[0]).toMatchObject({ finished: true });
    alice.close();
  });

  it("rapport de bug d'une table : le serveur joint lui-même le journal complet, pour un membre assis seulement", async () => {
    const posts: FormData[] = [];
    const discord = (async (u: string | URL | Request, init?: RequestInit) => {
      if (String(u).includes("/api/webhooks/")) {
        posts.push(init!.body as FormData);
        return new Response(JSON.stringify({ channel_id: "1" }));
      }
      return fakeDiscord(u, init);
    }) as typeof fetch;
    const { serveur, url, ws } = await start({ discord: { clientId: "cid", clientSecret: "secret", fetch: discord }, bugsWebhookUrl: "https://discord.com/api/webhooks/3/ghi" });
    const group = serveur.store.createGroup("Les amis", { guildId: "G1" });
    const jeton1 = await membre(url, group.id, "1");
    const { id } = (await (await ouvrir(url, jeton1)).json()) as { id: string };
    const { alice } = await partieLancee(ws, id, jeton1, await membre(url, group.id, "2"));
    const rapport = { titre: "Bug", observe: "Rien ne va", attendu: "", mode: "en-ligne", tableId: id, versions: { moteur: ENGINE_VERSION, protocole: 3 }, contexte: { ecran: "partie" } } as const;
    const fichiers = (f: FormData) => [...f.entries()].filter(([k]) => k.startsWith("files[")).map(([, v]) => (v as File).name);
    await new CentralClient({ url, token: jeton1 }).reportBug({ rapport });
    expect(fichiers(posts[0]!).some((n) => n.startsWith("journal-partie-bug-"))).toBe(true);
    // Membre du groupe qui n'est pas assis à la table : pas de journal.
    await new CentralClient({ url, token: await membre(url, group.id, "3") }).reportBug({ rapport });
    expect(fichiers(posts[1]!)).toEqual(["rapport-bug.json"]);
    alice.close();
  });

  it("ferme la table quand les joueurs votent pour mettre fin à la partie d'un absent", async () => {
    const { serveur, url, ws } = await start({ tableOptions: { disconnectVote: { graceMs: 50 } } });
    const group = serveur.store.createGroup("Les amis", { guildId: "G1" });
    const jeton1 = await membre(url, group.id, "1");
    const { id } = (await (await ouvrir(url, jeton1)).json()) as { id: string };
    const { alice, bruno } = await partieLancee(ws, id, jeton1, await membre(url, group.id, "2"));
    const vote = new Promise<void>((resolve) => alice.on("vote", ({ vote }) => vote && resolve()));
    bruno.close();
    await vote;
    expect(alice.vote!.absent.map((p) => p.name)).toEqual(["Joueur 2"]);
    const fin = new Promise<string>((resolve) => alice.on("error", (e) => e.fatal && resolve(e.message)));
    alice.voteDisconnect("terminer");
    expect(await fin).toBe("Partie arrêtée par vote : Joueur 2 ne revenait pas.");
    await vi.waitFor(() => expect(serveur.tables.size).toBe(0));
    expect(serveur.store.listGames(group.id)).toEqual([]);
  });

  it("derrière BunkerWeb, donne à Discord une adresse de retour en https", async () => {
    const { serveur } = await start({ trustProxy: true });
    // `fetch` ne laisse pas changer l'en-tête Host : requête HTTP brute, comme celle de BunkerWeb.
    const corps = await new Promise<string>((resolve, reject) => {
      const req = request(
        { host: "127.0.0.1", port: serveur.port, path: "/api/auth/start", method: "POST", headers: { Host: "magic.exemple.fr", "X-Forwarded-Proto": "https", "X-Forwarded-For": "203.0.113.5", "Content-Type": "application/json" } },
        (res) => {
          let data = "";
          res.on("data", (c: Buffer) => (data += c.toString()));
          res.on("end", () => resolve(data));
        },
      );
      req.on("error", reject);
      req.end("{}");
    });
    const { url: authorize } = JSON.parse(corps) as { url: string };
    expect(new URL(authorize).searchParams.get("redirect_uri")).toBe("https://magic.exemple.fr/api/auth/callback");
  });

  it("refuse une table inconnue", async () => {
    const { ws } = await start();
    const c = joueur(ws, "0123456789abcdef", "Alice", { auth: "jeton" });
    await expect(c.connect()).rejects.toThrow("Cette table n'existe plus");
    // Une adresse qui n'est pas celle d'une table reste refusée avant l'ouverture.
    const brut = new WebSocket(`${ws}/tables/abc`);
    const status = await new Promise<number>((resolve) => brut.once("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0)));
    expect(status).toBe(404);
  });

  it("un joueur coupé dont la table a disparu l'apprend et cesse de réessayer", async () => {
    const premier = await start();
    const group = premier.serveur.store.createGroup("Les amis", { guildId: "G1" });
    const jeton = await membre(premier.url, group.id, "1");
    const { id } = (await (await ouvrir(premier.url, jeton)).json()) as { id: string };
    const alice = joueur(premier.ws, id, "Alice", { auth: jeton, autoReconnect: true });
    await alice.connect();
    const fatale = new Promise<string>((resolve) => alice.on("error", (e) => e.fatal && resolve(e.message)));
    const essais: boolean[] = [];
    alice.on("disconnected", (d) => essais.push(d.willReconnect));
    const port = premier.serveur.port;
    await premier.serveur.close();
    serveurs.splice(serveurs.indexOf(premier.serveur), 1);
    // Le serveur revient sans la table (nouvelle version du moteur, par exemple).
    await start({ port });
    expect(await fatale).toContain("Cette table n'existe plus");
    await vi.waitFor(() => expect(essais.at(-1)).toBe(false));
    expect(essais[0]).toBe(true);
  });

  it("sauvegarde les tables sur le volume et les reprend au redémarrage, joueurs reconnectés par leur jeton", async () => {
    const premier = await start();
    const group = premier.serveur.store.createGroup("Les amis", { guildId: "G1" });
    const jeton1 = await membre(premier.url, group.id, "1");
    const jeton2 = await membre(premier.url, group.id, "2");
    const { id } = (await (await ouvrir(premier.url, jeton1)).json()) as { id: string };
    const alice = joueur(premier.ws, id, "Alice", { auth: jeton1 });
    const bruno = joueur(premier.ws, id, "Bruno", { auth: jeton2 });
    await alice.connect();
    const bienvenue = await bruno.connect();
    const decks = next<LobbyState>(alice, "lobby", (l) => l.players.length === 2 && l.players.every((p) => p.deck));
    alice.setDeck(fakeDeck("Alice"));
    bruno.setDeck(fakeDeck("Bruno"));
    await decks;
    await premier.serveur.close();
    serveurs.splice(serveurs.indexOf(premier.serveur), 1);

    const fichier = JSON.parse(await readFile(join(premier.dataDir, "tables", `${id}.json`), "utf8")) as { engineVersion: number; snapshot: { players: unknown[] } };
    expect(fichier.engineVersion).toBe(ENGINE_VERSION);
    expect(fichier.snapshot.players).toHaveLength(2);

    // Même volume : la base et la table sont reprises.
    const second = await start({ dataDir: premier.dataDir });
    expect(second.serveur.store.listGroups().map((g) => g.name)).toEqual(["Les amis"]);
    expect(second.serveur.tables.list()).toMatchObject([{ id, connected: 0 }]);
    expect(second.serveur.tables.list()[0]!.players).toHaveLength(2);
    // Chaque membre retrouve sa place par son identité (jeton d'appareil), sans le jeton de la table.
    const retour = joueur(second.ws, id, "Bruno", { auth: jeton2 });
    expect((await retour.connect()).playerId).toBe(bienvenue.playerId);
    const hote = joueur(second.ws, id, "Alice", { auth: jeton1 });
    expect((await hote.connect()).isHost).toBe(true);
  });

  it("met de côté une table sauvegardée par une autre version du moteur", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "magic-trims-serveur-"));
    const premier = await start({ dataDir });
    const group = premier.serveur.store.createGroup("Les amis", { guildId: "G1" });
    const { id } = (await (await ouvrir(premier.url, await membre(premier.url, group.id, "1"))).json()) as { id: string };
    await premier.serveur.close();
    serveurs.splice(serveurs.indexOf(premier.serveur), 1);
    const chemin = join(dataDir, "tables", `${id}.json`);
    const fichier = JSON.parse(await readFile(chemin, "utf8")) as { engineVersion: number };
    await writeFile(chemin, JSON.stringify({ ...fichier, engineVersion: ENGINE_VERSION - 1 }));

    const lignes: string[] = [];
    const second = await start({ dataDir, log: journalConsole((l) => lignes.push(l)) });
    expect(second.serveur.tables.size).toBe(0);
    expect(await readdir(join(dataDir, "tables", "anciennes"))).toHaveLength(1);
    expect(lignes.some((l) => l.includes("autre version du moteur"))).toBe(true);
  });

  it("ferme une partie finie 1 minute après le départ de tous, et une partie abandonnée au bout de 30 minutes", async () => {
    let maintenant = Date.now();
    const { serveur, url, ws } = await start({ tableOptions: { now: () => maintenant } });
    const group = serveur.store.createGroup("Les amis", { guildId: "G1" });
    const [j1, j2, j3, j4] = await Promise.all(["1", "2", "3", "4"].map((d) => membre(url, group.id, d)));
    const finie = (await (await ouvrir(url, j1!)).json()) as { id: string };
    const abandonnee = (await (await ouvrir(url, j3!)).json()) as { id: string };
    const a = await partieLancee(ws, finie.id, j1!, j2!);
    const b = await partieLancee(ws, abandonnee.id, j3!, j4!);
    await a.bruno.act({ type: "concede" });
    for (const c of [a.alice, a.bruno, b.alice, b.bruno]) c.close();
    await vi.waitFor(() => expect(serveur.tables.list().every((t) => t.connected === 0)).toBe(true));
    const ids = () => serveur.tables.list().map((t) => t.id).sort();
    maintenant += 59_000;
    serveur.tables.sweep();
    expect(ids()).toEqual([finie.id, abandonnee.id].sort());
    maintenant += 2_000;
    serveur.tables.sweep();
    await vi.waitFor(() => expect(ids()).toEqual([abandonnee.id]));
    maintenant += 28 * 60_000;
    serveur.tables.sweep();
    expect(ids()).toEqual([abandonnee.id]);
    maintenant += 60_000;
    serveur.tables.sweep();
    await vi.waitFor(() => expect(ids()).toEqual([]));
  });

  it("une partie finie et quittée par tous laisse sa place à une nouvelle table sans attendre", async () => {
    const { serveur, url, ws } = await start({ maxTables: 1 });
    const group = serveur.store.createGroup("Les amis", { guildId: "G1" });
    const [j1, j2, j3] = await Promise.all(["1", "2", "3"].map((d) => membre(url, group.id, d)));
    const finie = (await (await ouvrir(url, j1!)).json()) as { id: string };
    const p = await partieLancee(ws, finie.id, j1!, j2!);
    expect((await ouvrir(url, j3!)).status).toBe(503);
    await p.bruno.act({ type: "concede" });
    // Quelqu'un regarde encore l'écran de fin : la table n'est pas fermée sous ses yeux.
    p.bruno.close();
    expect((await ouvrir(url, j3!)).status).toBe(503);
    p.alice.close();
    await vi.waitFor(() => expect(serveur.tables.list().every((t) => t.connected === 0)).toBe(true));
    expect((await ouvrir(url, j3!)).status).toBe(201);
    expect(serveur.tables.list().map((t) => t.id)).not.toContain(finie.id);
  });

  it("ferme un salon resté vide 5 minutes et libère sa place", async () => {
    let maintenant = 1_000_000;
    const { serveur, url, dataDir } = await start({ maxTables: 1, tableOptions: { now: () => maintenant } });
    const group = serveur.store.createGroup("Les amis", { guildId: "G1" });
    const jeton = await membre(url, group.id, "1");
    const autre = await membre(url, group.id, "2");
    const { id } = (await (await ouvrir(url, jeton)).json()) as { id: string };
    expect((await ouvrir(url, autre)).status).toBe(503);
    maintenant += 4 * 60_000;
    expect((await ouvrir(url, autre)).status).toBe(503);
    maintenant += 60_000;
    // La création nettoie d'abord les tables abandonnées.
    expect((await ouvrir(url, autre)).status).toBe(201);
    await new Promise((r) => setTimeout(r, 700));
    expect(await readdir(join(dataDir, "tables"))).not.toContain(`${id}.json`);
  });
});

describe("mises à jour et administration (lot 6)", () => {
  const CLE = "cle-admin-assez-longue-pour-le-test";
  const admin = (url: string, methode: string, action: string, cle = CLE) =>
    fetch(`${url}/admin/api/${action}`, { method: methode, headers: { Authorization: `Bearer ${cle}` } });

  it("l'administration montre l'avancement des traductions et la liste des cartes non traduites", async () => {
    const { url, serveur } = await start();
    const page = await (await fetch(`${url}/admin`)).text();
    for (const id of ["traductions", "trad-langues", "manq-q", "manq-etat"]) expect(page).toContain(`id="${id}"`);
    // Le script de la page est du JavaScript valide.
    const script = await (await fetch(`${url}/admin/admin.js`)).text();
    expect(() => new Function(script)).not.toThrow();
    expect(await (await admin(url, "GET", "traductions")).json()).toMatchObject({ disponible: false, langues: [] });
    const t = serveur.store.translations;
    t.addToCatalog(
      [
        { id: "a", oracleId: "oa", set: "c21", collectorNumber: "1", name: "Sol Ring" },
        { id: "b", oracleId: "ob", set: "c21", collectorNumber: "2", name: "Arcane Signet" },
        { id: "c", oracleId: "oc", set: "mh3", collectorNumber: "10", name: "Ugin" },
      ],
      "deck",
    );
    t.save("fr", { a: { lang: "fr", name: "Anneau solaire" }, b: null }, "scryfall");
    const liste = async (q: string) => (await admin(url, "GET", `manquantes?lang=fr${q}`)).json() as Promise<{ total: number; cartes: { name: string; status: string }[] }>;
    const tout = await liste("");
    expect(tout.total).toBe(2);
    expect(tout.cartes.map((c) => [c.name, c.status])).toEqual([["Arcane Signet", "none"], ["Ugin", "pending"]]);
    expect((await liste("&etat=pending")).cartes.map((c) => c.name)).toEqual(["Ugin"]);
    expect((await liste("&q=MH3")).cartes.map((c) => c.name)).toEqual(["Ugin"]);
    expect((await liste("&q=%25")).total).toBe(0);
    expect((await fetch(`${url}/admin/api/manquantes`)).status).toBe(403);
  });

  it("l'administration saisit, modifie et supprime une traduction manuelle, servie aux applis", async () => {
    const { url, serveur } = await start();
    const t = serveur.store.translations;
    t.addToCatalog([{ id: "g", oracleId: "og", set: "40k", collectorNumber: "111", name: "Inquisitor Greyfax" }, { id: "h", oracleId: "oh", set: "40k", collectorNumber: "2", name: "Officielle" }], "deck");
    t.save("fr", { g: null, h: { lang: "fr", name: "Officielle FR" } }, "scryfall");
    const post = (action: string, corps: unknown) =>
      fetch(`${url}/admin/api/${action}`, { method: "POST", headers: { Authorization: "Bearer cle-admin-assez-longue-pour-le-test", "Content-Type": "application/json" }, body: JSON.stringify(corps) });
    const servies = async () => t.list("fr", 0);
    expect((await post("saisir", { lang: "fr", id: "g", name: "" })).status).toBe(400);
    expect((await post("saisir", { lang: "fr", id: "inconnue", name: "X" })).status).toBe(404);
    expect((await post("saisir", { lang: "fr", id: "h", name: "Autre" })).status).toBe(409);
    expect((await post("saisir", { lang: "fr", id: "g", name: "Inquisitrice Greyfax", typeLine: "Créature", oracleText: "Texte" })).status).toBe(200);
    expect((await servies()).cards.g).toMatchObject({ name: "Inquisitrice Greyfax", oracleText: "Texte" });
    // Illustration facultative : seuls les hébergeurs connus en https sont acceptés.
    expect((await post("saisir", { lang: "fr", id: "g", name: "Inquisitrice Greyfax", imageUrl: "https://exemple.org/a.png" })).status).toBe(400);
    expect((await post("saisir", { lang: "fr", id: "g", name: "Inquisitrice Greyfax", imageUrl: "http://i.imgur.com/a.png" })).status).toBe(400);
    expect((await post("saisir", { lang: "fr", id: "g", name: "Inquisitrice Greyfax", imageUrl: "https://i.imgur.com/a.png" })).status).toBe(200);
    const png = "data:image/png;base64," + Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString("base64");
    expect((await post("saisir", { lang: "fr", id: "g", name: "Inquisitrice Greyfax", imageUrl: "data:image/png;base64," + Buffer.from("pas une image").toString("base64") })).status).toBe(400);
    expect((await post("saisir", { lang: "fr", id: "g", name: "Inquisitrice Greyfax", imageUrl: png })).status).toBe(200);
    expect((await servies()).cards.g?.image?.normal).toBe(png);
    expect((await post("saisir", { lang: "fr", id: "g", name: "Inquisitrice Greyfax", imageUrl: "https://i.imgur.com/a.png" })).status).toBe(200);
    expect((await servies()).cards.g?.image).toEqual({ small: "https://i.imgur.com/a.png", normal: "https://i.imgur.com/a.png", large: "https://i.imgur.com/a.png" });
    expect(((await (await admin(url, "GET", "manquantes?lang=fr")).json()) as { total: number }).total).toBe(0);
    expect((await post("saisir", { lang: "fr", id: "g", name: "Inquisitrice Greyfax v2" })).status).toBe(200);
    const liste = (await (await admin(url, "GET", "manuelles?lang=fr")).json()) as { cartes: { id: string; name: string; card: { name: string } }[] };
    expect(liste.cartes.map((c) => [c.id, c.name, c.card.name])).toEqual([["g", "Inquisitor Greyfax", "Inquisitrice Greyfax v2"]]);
    // Scryfall ne dit toujours « aucune version » : la saisie reste. Une version officielle la remplace.
    t.save("fr", { g: null }, "scryfall");
    expect((await servies()).cards.g?.name).toBe("Inquisitrice Greyfax v2");
    t.save("fr", { g: { lang: "fr", name: "Officielle Greyfax" } }, "scryfall");
    expect((await servies()).cards.g?.name).toBe("Officielle Greyfax");
    expect(t.listManual("fr")).toEqual([]);
    // Suppression : la carte redevient « sans version ».
    expect((await post("saisir", { lang: "fr", id: "g", name: "Refus" })).status).toBe(409);
    t.addToCatalog([{ id: "i", oracleId: "oi", set: "40k", collectorNumber: "3", name: "Autre" }], "deck");
    await post("saisir", { lang: "fr", id: "i", name: "Autre FR" });
    expect((await post("retirer", { lang: "fr", id: "i" })).status).toBe(200);
    expect((await servies()).cards.i).toBeNull();
    expect((await post("retirer", { lang: "fr", id: "i" })).status).toBe(404);
    expect((await fetch(`${url}/admin/api/saisir`, { method: "POST" })).status).toBe(403);
  });

  it("sert la page d'administration, réservée à la clé, avec une limite d'essais", async () => {
    const { url } = await start();
    const page = await fetch(`${url}/admin`);
    expect(page.status).toBe(200);
    expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(await page.text()).toContain("administration du serveur");
    expect((await fetch(`${url}/admin/admin.js`)).status).toBe(200);
    const etat = await admin(url, "GET", "etat");
    expect(etat.status).toBe(200);
    expect(await etat.json()).toMatchObject({ version: "test", engine: ENGINE_VERSION, tables: [], miseAJour: { versionActuelle: "test", declencheur: false } });
    for (let i = 0; i < 10; i++) expect((await admin(url, "GET", "etat", "fausse")).status).toBe(403);
    expect((await admin(url, "GET", "etat", "fausse")).status).toBe(429);
    // Bonne clé, mais l'adresse est bloquée pour 15 minutes.
    expect((await admin(url, "GET", "etat")).status).toBe(429);
  });

  it("fermée sans ADMIN_KEY ; sans Watchtower, les boutons de mise à jour répondent une erreur claire", async () => {
    const ferme = await start({ adminKey: undefined });
    expect((await admin(ferme.url, "GET", "etat")).status).toBe(403);
    const { url } = await start();
    const r = await admin(url, "POST", "attendre");
    expect(r.status).toBe(409);
    expect(((await r.json()) as { error: string }).error).toContain("Watchtower");
  });

  it("en attente de mise à jour : plus de nouvelle table, la partie en cours continue, puis Watchtower est appelé", async () => {
    const lancer = vi.fn(() => new Promise<void>(() => {}));
    const { serveur, url, ws } = await start({
      version: "0.1.10",
      majTest: { source: { derniere: async () => "0.1.11" }, declencheur: { lancer }, options: { examenMs: 20 } },
    });
    const group = serveur.store.createGroup("Les amis", { guildId: "G1" });
    const j1 = await membre(url, group.id, "1");
    const j2 = await membre(url, group.id, "2");
    const { id } = (await (await ouvrir(url, j1)).json()) as { id: string };
    const { alice, bruno } = await partieLancee(ws, id, j1, j2);

    const verif = await admin(url, "POST", "verifier");
    expect(await verif.json()).toMatchObject({ miseAJour: { versionDisponible: "0.1.11", nouvelle: true, partiesEnCours: 1, attente: { origine: "auto" } } });
    expect(lancer).not.toHaveBeenCalled();
    const sante = (await (await fetch(`${url}/sante`)).json()) as { miseAJour: string };
    expect(sante.miseAJour).toBe("en-attente");

    // Un autre membre ne peut plus ouvrir de table ; la liste le dit.
    const j3 = await membre(url, group.id, "3");
    const refus = await ouvrir(url, j3);
    expect(refus.status).toBe(503);
    expect(((await refus.json()) as { error: string }).error).toContain("se met à jour après les parties en cours");
    const liste = (await (await fetch(`${url}/api/tables`, { headers: { Authorization: `Bearer ${j3}` } })).json()) as { engine: number; maintenance: string };
    expect(liste).toMatchObject({ engine: ENGINE_VERSION, version: "0.1.10" });
    expect(liste.maintenance).toContain("après les parties");
    // Le créateur retrouve sa table (pas de nouvelle) ; la partie continue.
    expect((await ouvrir(url, j1)).status).toBe(200);
    expect((await alice.act({ type: "concede" })).ok).toBe(true);
    await vi.waitFor(() => expect(lancer).toHaveBeenCalledTimes(1));
    // Une fois lancée, plus personne n'entre.
    bruno.close();
    await expect(joueur(ws, id, "Bruno", { auth: j2 }).connect()).rejects.toThrow("redémarre pour une mise à jour");
    // Un joueur coupé qui reprend sa place n'est pas renvoyé à l'accueil : il réessaie jusqu'au retour du serveur.
    const retour = joueur(ws, id, "Bruno", { auth: j2, token: bruno.token! });
    const messages: string[] = [];
    retour.on("error", (e) => messages.push(e.message));
    await expect(retour.connect()).rejects.toThrow("Impossible de joindre l'hôte");
    expect(messages).toEqual([]);
  });

  it("refuse une appli d'une autre version du moteur, à la création comme à l'entrée", async () => {
    const { serveur, url, ws } = await start();
    const group = serveur.store.createGroup("Les amis", { guildId: "G1" });
    const j1 = await membre(url, group.id, "1");
    const autre = await fetch(`${url}/api/tables`, { method: "POST", headers: { Authorization: `Bearer ${j1}`, "Content-Type": "application/json" }, body: JSON.stringify({ engine: ENGINE_VERSION - 1 }) });
    expect(autre.status).toBe(409);
    expect(((await autre.json()) as { error: string }).error).toContain("mets l'appli à jour");
    const created = await new CentralClient({ url, token: j1 }).createTable();
    await expect(joueur(ws, created.id, "Alice", { auth: j1, app: { version: "0.1.1", engine: ENGINE_VERSION + 1 } }).connect()).rejects.toThrow("Le serveur n'a pas encore la nouvelle version");
    await joueur(ws, created.id, "Alice", { auth: j1, app: { version: "0.1.1", engine: ENGINE_VERSION } }).connect();
  });

  it("connexion à la page par Discord, réservée à un rôle du serveur Discord choisi", async () => {
    const ROLE = "222222222222222222";
    const discord = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      if (u.includes("/guilds/111111111111111111/member")) {
        const id = /Bearer at-(.+)/.exec(String((init?.headers as Record<string, string>).Authorization))![1]!;
        if (id === "9") return new Response(null, { status: 404 });
        return Response.json({ nick: null, roles: id === "1" ? ["333", ROLE] : ["333"] });
      }
      return fakeDiscord(url, init);
    }) as typeof fetch;
    const { url } = await start({ discord: { clientId: "cid", clientSecret: "secret", fetch: discord }, adminDiscord: { serveur: "111111111111111111", roles: [ROLE] } });
    expect(await (await fetch(`${url}/admin/api/acces`)).json()).toEqual({ discord: true, cle: true, session: null });
    expect((await fetch(`${url}/admin/api/etat`)).status).toBe(401);

    const connexion = async (id: string) => {
      const debut = await fetch(`${url}/admin/connexion`, { redirect: "manual" });
      expect(debut.status).toBe(302);
      const vers = new URL(debut.headers.get("location")!);
      expect(vers.origin).toBe("https://discord.com");
      expect(vers.searchParams.get("redirect_uri")).toBe(`${url}/admin/retour`);
      const state = vers.searchParams.get("state")!;
      expect(debut.headers.get("set-cookie")).toContain(`mt_admin_etat=${state}`);
      return fetch(`${url}/admin/retour?state=${state}&code=code-${id}`, { redirect: "manual", headers: { Cookie: `mt_admin_etat=${state}` } });
    };

    // Sans le cookie du départ (lien de retour forgé) : refusé.
    const debut = await fetch(`${url}/admin/connexion`, { redirect: "manual" });
    const state = new URL(debut.headers.get("location")!).searchParams.get("state")!;
    expect((await fetch(`${url}/admin/retour?state=${state}&code=code-1`, { redirect: "manual" })).status).toBe(400);
    // Sans le rôle, ou pas membre du serveur Discord : refusé.
    const sansRole = await connexion("2");
    expect(sansRole.status).toBe(403);
    expect(await sansRole.text()).toContain("n&#39;a pas le rôle");
    expect((await connexion("9")).status).toBe(403);

    const ok = await connexion("1");
    expect(ok.status).toBe(302);
    expect(ok.headers.get("location")).toBe("/admin");
    const session = /mt_admin=([0-9a-f]{64})/.exec(ok.headers.getSetCookie().join("\n"))![1]!;
    expect(ok.headers.getSetCookie().join("\n")).toContain("SameSite=Strict");
    const Cookie = `mt_admin=${session}`;
    expect(await (await fetch(`${url}/admin/api/acces`, { headers: { Cookie } })).json()).toMatchObject({ session: "user1" });
    expect(await (await fetch(`${url}/admin/api/etat`, { headers: { Cookie } })).json()).toMatchObject({ qui: "user1" });
    // Une action par cookie exige l'en-tête que seule la page envoie.
    expect((await fetch(`${url}/admin/api/verifier`, { method: "POST", headers: { Cookie } })).status).toBe(403);
    expect((await fetch(`${url}/admin/api/verifier`, { method: "POST", headers: { Cookie, "X-Magic-Trims-Admin": "1" } })).status).toBe(200);
    // La clé marche toujours (scripts).
    expect((await admin(url, "GET", "etat")).status).toBe(200);
    expect((await fetch(`${url}/admin/api/deconnexion`, { method: "POST", headers: { Cookie, "X-Magic-Trims-Admin": "1" } })).status).toBe(200);
    expect((await fetch(`${url}/admin/api/etat`, { headers: { Cookie } })).status).toBe(401);
  });

  it("lit les réglages de la connexion Discord à l'administration", () => {
    const base = { DISCORD_CLIENT_ID: "cid", DISCORD_CLIENT_SECRET: "s" };
    expect(configFromEnv({ ...base, MAGIC_TRIMS_ADMIN_DISCORD_SERVEUR: "111111111111111111", MAGIC_TRIMS_ADMIN_DISCORD_ROLES: "222222222222222222, 333333333333333333" }).adminDiscord).toEqual({
      serveur: "111111111111111111",
      roles: ["222222222222222222", "333333333333333333"],
    });
    expect(() => configFromEnv({ ...base, MAGIC_TRIMS_ADMIN_DISCORD_SERVEUR: "111111111111111111" })).toThrow("vont ensemble");
    expect(() => configFromEnv({ ...base, MAGIC_TRIMS_ADMIN_DISCORD_SERVEUR: "111111111111111111", MAGIC_TRIMS_ADMIN_DISCORD_ROLES: "Administrateur" })).toThrow("Identifiant Discord invalide");
  });
});
