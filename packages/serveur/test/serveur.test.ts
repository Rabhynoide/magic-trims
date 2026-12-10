import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { CentralClient, ENGINE_VERSION, GameClient, type LobbyState } from "@magic-trims/core";
import { fakeDeck } from "../../host/test/helpers.js";
import { ConfigError, configFromEnv } from "../src/config.js";
import { journalConsole } from "../src/journal.js";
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

  it("lit le mandataire, les tables et les webhooks", () => {
    const config = configFromEnv({
      DISCORD_CLIENT_ID: "cid",
      DISCORD_CLIENT_SECRET: "s",
      MAGIC_TRIMS_TRUST_PROXY: "oui",
      MAGIC_TRIMS_MAX_TABLES: "1",
      DISCORD_RESULTS_WEBHOOK_URL: "https://discord.com/api/webhooks/1/abc",
    });
    expect(config).toMatchObject({ trustProxy: true, maxTables: 1, resultsWebhookUrl: "https://discord.com/api/webhooks/1/abc" });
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

  it("n'ouvre une table qu'à un membre du groupe, dans la limite des tables", async () => {
    const { serveur, url } = await start();
    const group = serveur.store.createGroup("Les amis", { guildId: "G1" });
    expect((await ouvrir(url)).status).toBe(401);
    expect((await ouvrir(url, "faux")).status).toBe(401);
    const jeton = await membre(url, group.id, "1");
    const a = await ouvrir(url, jeton);
    expect(a.status).toBe(201);
    const table = (await a.json()) as { id: string; hostKey: string; path: string };
    expect(table.id).toMatch(/^[0-9a-f]{16}$/);
    expect(table.path).toBe(`/tables/${table.id}`);
    expect((await ouvrir(url, jeton)).status).toBe(201);
    const pleine = await ouvrir(url, jeton);
    expect(pleine.status).toBe(503);
    expect(((await pleine.json()) as { error: string }).error).toContain("2 tables");

    const autre = await membre(url, group.id, "2");
    const liste = (await (await fetch(`${url}/api/tables`, { headers: { Authorization: `Bearer ${autre}` } })).json()) as {
      max: number;
      tables: { id: string; mine: boolean; started: boolean }[];
    };
    expect(liste.max).toBe(2);
    expect(liste.tables).toHaveLength(2);
    expect(liste.tables.every((t) => !t.mine && !t.started)).toBe(true);
    // Pas de clé d'hôte dans la liste.
    expect(JSON.stringify(liste)).not.toContain(table.hostKey);
  });

  it("fait entrer les joueurs à la table par WebSocket, avec compression, et refuse les bots", async () => {
    const { serveur, url, ws } = await start();
    const group = serveur.store.createGroup("Les amis", { guildId: "G1" });
    const { id, hostKey } = (await (await ouvrir(url, await membre(url, group.id, "1"))).json()) as { id: string; hostKey: string };

    const alice = joueur(ws, id, "Alice", { hostKey });
    const bruno = joueur(ws, id, "Bruno");
    expect((await alice.connect()).isHost).toBe(true);
    expect((await bruno.connect()).isHost).toBe(false);
    const both = next<LobbyState>(alice, "lobby", (l) => l.players.length === 2 && l.players.every((p) => p.deck));
    alice.setDeck(fakeDeck("Alice"));
    bruno.setDeck(fakeDeck("Bruno"));
    await both;

    const refus = new Promise<string>((resolve) => alice.on("error", (e) => resolve(e.message)));
    alice.addBot(fakeDeck("Bot"));
    expect(await refus).toContain("bots");

    // Le client de `ws` propose permessage-deflate : le serveur l'accepte.
    const brut = new WebSocket(`${ws}/tables/${id}`);
    await new Promise((resolve) => brut.once("open", resolve));
    expect(brut.extensions).toContain("permessage-deflate");
    brut.close();

    expect(serveur.tables.list()[0]).toMatchObject({ id, players: 2, started: false });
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
    const brut = new WebSocket(`${ws}/tables/0123456789abcdef`);
    const status = await new Promise<number>((resolve) => brut.once("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0)));
    expect(status).toBe(404);
  });

  it("sauvegarde les tables sur le volume et les reprend au redémarrage, joueurs reconnectés par leur jeton", async () => {
    const premier = await start();
    const group = premier.serveur.store.createGroup("Les amis", { guildId: "G1" });
    const { id, hostKey } = (await (await ouvrir(premier.url, await membre(premier.url, group.id, "1"))).json()) as { id: string; hostKey: string };
    const alice = joueur(premier.ws, id, "Alice", { hostKey });
    const bruno = joueur(premier.ws, id, "Bruno");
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
    expect(second.serveur.tables.list()).toMatchObject([{ id, players: 2, connected: 0 }]);
    const retour = joueur(second.ws, id, "Bruno", { token: bienvenue.token });
    expect((await retour.connect()).playerId).toBe(bienvenue.playerId);
    const hote = joueur(second.ws, id, "Alice", { hostKey });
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

  it("ferme un salon resté vide et libère sa place", async () => {
    let maintenant = 1_000_000;
    const { serveur, url, dataDir } = await start({ maxTables: 1, tableOptions: { now: () => maintenant, idleLobbyMs: 60_000 } });
    const group = serveur.store.createGroup("Les amis", { guildId: "G1" });
    const jeton = await membre(url, group.id, "1");
    const { id } = (await (await ouvrir(url, jeton)).json()) as { id: string };
    expect((await ouvrir(url, jeton)).status).toBe(503);
    maintenant += 61_000;
    // La création nettoie d'abord les tables abandonnées.
    expect((await ouvrir(url, jeton)).status).toBe(201);
    await new Promise((r) => setTimeout(r, 700));
    expect(await readdir(join(dataDir, "tables"))).not.toContain(`${id}.json`);
  });
});
