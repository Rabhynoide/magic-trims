import { GAME_MODES, type GameSummary, type ResolvedDeck } from "@magic-trims/core";
import type { CentralStore, DiscordIdentity } from "./store.js";

/**
 * API du serveur central, écrite avec les objets web standard (Request,
 * Response) : la même logique tourne dans le Durable Object de Cloudflare et
 * dans le petit serveur Node d'essai local.
 */

export interface HandlerOptions {
  /** Clé d'administration (création de groupes à distance). Sans clé, ces routes sont fermées. */
  adminKey?: string | undefined;
  /**
   * Application Discord (portail développeur). Sans elle, la connexion Discord
   * est fermée et l'ancien mode (pseudo + code du groupe) reste possible ; avec
   * elle, rejoindre un groupe passe obligatoirement par Discord.
   */
  discord?: { clientId: string; clientSecret: string; fetch?: typeof fetch } | undefined;
}

/** Un deck de 100 cartes pèse environ 200 Ko en JSON. */
const MAX_BODY = 2 * 1024 * 1024;
/** Une partie : résumé et journal compressé (base64). */
const MAX_GAME_BODY = 8 * 1024 * 1024;
const MAX_GAME_LOG = 6 * 1024 * 1024;
const MAX_NAME = 60;
const MAX_TEXT = 50_000;
/** Essais de code de groupe ratés tolérés par adresse IP et par fenêtre. */
const MAX_FAILED_JOINS = 10;
const FAILED_JOIN_WINDOW_MS = 10 * 60_000;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });

export type CentralHandler = (request: Request, clientIp: string) => Promise<Response>;

export function createHandler(store: CentralStore, options: HandlerOptions = {}): CentralHandler {
  const failedJoins = new Map<string, { count: number; since: number }>();

  async function route(request: Request, ip: string): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method;

    if (path === "/" || path === "/api") {
      return json(200, { service: "magic-trims-central", version: 2, discord: Boolean(options.discord) });
    }

    if (path === "/api/auth/start" && method === "POST") {
      const discord = options.discord;
      if (!discord) throw new HttpError(501, "La connexion Discord n'est pas configurée sur ce serveur.");
      const started = await store.startAuth();
      if (!started) throw new HttpError(429, "Trop de connexions Discord en cours. Réessaie dans quelques minutes.");
      const authorize = new URL("https://discord.com/oauth2/authorize");
      authorize.searchParams.set("client_id", discord.clientId);
      authorize.searchParams.set("response_type", "code");
      authorize.searchParams.set("scope", "identify guilds.members.read");
      authorize.searchParams.set("prompt", "none");
      authorize.searchParams.set("redirect_uri", `${url.origin}/api/auth/callback`);
      authorize.searchParams.set("state", started.state);
      return json(200, { state: started.state, secret: started.secret, url: authorize.toString() });
    }

    if (path === "/api/auth/callback" && method === "GET") {
      const discord = options.discord;
      if (!discord) throw new HttpError(501, "La connexion Discord n'est pas configurée sur ce serveur.");
      const state = url.searchParams.get("state") ?? "";
      const code = url.searchParams.get("code");
      if (!code) {
        return page(400, "Connexion annulée", "Discord n'a pas autorisé la connexion. Tu peux fermer cet onglet et réessayer dans l'appli.");
      }
      let identity: DiscordIdentity;
      let memberships: { id: string; nick: string | null }[];
      try {
        const found = await fetchDiscordIdentity(discord, code, `${url.origin}/api/auth/callback`);
        identity = found.identity;
        memberships = await discordMemberships(discord, found.accessToken, store.discordGroups());
      } catch (err) {
        console.error(err);
        return page(502, "Connexion impossible", "Discord n'a pas répondu comme prévu. Ferme cet onglet et réessaie dans l'appli.");
      }
      if (!store.completeAuth(state, identity, memberships)) {
        return page(400, "Connexion expirée", "Cette connexion n'est plus valable. Ferme cet onglet et relance la connexion dans l'appli.");
      }
      return page(200, "Connexion réussie", `Bonjour ${identity.name} ! Tu peux fermer cet onglet et retourner dans Magic Trims.`);
    }

    if (path === "/api/auth/poll" && method === "POST") {
      const body = await readJson(request);
      const result = await store.pollAuth(stringField(body, "state", 100), stringField(body, "secret", 100));
      if (!result) throw new HttpError(404, "Connexion Discord inconnue ou expirée.");
      return json(
        200,
        result === "pending"
          ? { status: "pending" }
          : { status: "ready", name: result.name, groups: store.discordChoices(result.id, result.memberships) },
      );
    }

    if (path === "/api/join" && method === "POST") {
      const now = Date.now();
      const failures = failedJoins.get(ip);
      const recent = failures && now - failures.since < FAILED_JOIN_WINDOW_MS ? failures : null;
      if (recent && recent.count >= MAX_FAILED_JOINS) {
        throw new HttpError(429, "Trop d'essais de code. Réessaie dans quelques minutes.");
      }
      const body = await readJson(request);
      const target = typeof body.groupId === "string" ? { groupId: body.groupId } : { code: stringField(body, "code", 40) };
      const name = cleanName(stringField(body, "name", MAX_NAME));
      const device = typeof body.device === "string" && body.device.trim() ? cleanName(body.device).slice(0, MAX_NAME) : "Appareil";
      let discord: DiscordIdentity | undefined;
      let memberOf: string[] = [];
      if (typeof body.authState === "string") {
        const polled = await store.pollAuth(body.authState, stringField(body, "authSecret", 100));
        if (!polled || polled === "pending") throw new HttpError(401, "Connexion Discord inconnue, expirée ou non terminée.");
        discord = { id: polled.id, name: polled.name };
        memberOf = polled.memberships.map((m) => m.id);
      } else if (options.discord) {
        throw new HttpError(403, "Connecte-toi avec Discord pour rejoindre le groupe.");
      }
      const joined = await store.join(target, name, device, discord, memberOf);
      if (joined.kind === "linked") {
        throw new HttpError(403, "Ce pseudo est lié à un compte Discord : connecte-toi avec Discord.");
      }
      if (joined.kind === "taken") {
        throw new HttpError(409, "Ce pseudo est déjà lié à un autre compte Discord. Choisis un autre pseudo.");
      }
      if (joined.kind === "not-member") {
        throw new HttpError(403, "Tu n'es pas membre du serveur Discord de ce groupe (ou il te manque le rôle demandé).");
      }
      if (joined.kind === "no-group") {
        failedJoins.set(ip, { count: (recent?.count ?? 0) + 1, since: recent?.since ?? now });
        throw new HttpError(404, "Code de groupe inconnu.");
      }
      if (typeof body.authState === "string") store.consumeAuth(body.authState);
      failedJoins.delete(ip);
      return json(200, { token: joined.token, member: joined.member, group: joined.group, deviceId: joined.deviceId });
    }

    if (path === "/api/admin/groups") {
      const header = request.headers.get("Authorization") ?? "";
      if (!options.adminKey || header !== `Bearer ${options.adminKey}`) {
        throw new HttpError(403, "Clé d'administration absente ou fausse.");
      }
      if (method === "GET") return json(200, { groups: store.listGroups() });
      if (method === "POST") {
        const body = await readJson(request);
        return json(
          200,
          store.createGroup(cleanName(stringField(body, "name", MAX_NAME)), {
            ...(typeof body.guildId === "string" && body.guildId ? { guildId: body.guildId.slice(0, 40) } : {}),
            ...(typeof body.roleId === "string" && body.roleId ? { roleId: body.roleId.slice(0, 40) } : {}),
          }),
        );
      }
      if (method === "PUT") {
        // Relie (ou délie, avec guildId vide) un groupe existant à un serveur Discord.
        const body = await readJson(request);
        const guildId = typeof body.guildId === "string" && body.guildId ? body.guildId.slice(0, 40) : null;
        const roleId = typeof body.roleId === "string" && body.roleId ? body.roleId.slice(0, 40) : null;
        const group = store.setGroupDiscord(stringField(body, "group", MAX_NAME), guildId, roleId);
        if (!group) throw new HttpError(404, "Groupe inconnu.");
        return json(200, group);
      }
    }

    if (!path.startsWith("/api/")) throw new HttpError(404, "Adresse inconnue.");
    const auth = await authenticate(request);

    if (path === "/api/me" && method === "GET") return json(200, auth);

    if (path === "/api/devices" && method === "GET") {
      return json(200, { devices: store.listDevices(auth.member.id).map((d) => ({ ...d, current: d.id === auth.deviceId })) });
    }
    const deviceMatch = /^\/api\/devices\/([^/]+)$/.exec(path);
    if (deviceMatch && method === "DELETE") {
      if (!store.removeDevice(auth.member.id, decodeURIComponent(deviceMatch[1]!))) {
        throw new HttpError(404, "Appareil inconnu.");
      }
      return new Response(null, { status: 204 });
    }
    if (path === "/api/decks" && method === "GET") return json(200, { decks: store.listDecks(auth.group.id) });

    const deckMatch = /^\/api\/decks\/([^/]+)$/.exec(path);
    if (deckMatch) {
      const id = decodeURIComponent(deckMatch[1]!);
      if (id.length > 100) throw new HttpError(400, "Identifiant de deck trop long.");
      if (method === "PUT") {
        const body = await readJson(request);
        const name = cleanName(stringField(body, "name", MAX_NAME));
        const text = stringField(body, "text", MAX_TEXT, true);
        const saved = store.saveDeck(auth.group.id, auth.member, { id, name, text, deck: deckField(body) });
        if (saved === "forbidden") throw new HttpError(403, "Ce deck a été partagé par un autre joueur.");
        return json(200, saved);
      }
      if (method === "DELETE") {
        const result = store.deleteDeck(auth.group.id, auth.member.id, id);
        if (result === "missing") throw new HttpError(404, "Ce deck n'est pas partagé.");
        if (result === "forbidden") throw new HttpError(403, "Seul le joueur qui a partagé ce deck peut le retirer.");
        return new Response(null, { status: 204 });
      }
    }

    if (path === "/api/games" && method === "GET") return json(200, { games: store.listGames(auth.group.id) });

    const gameMatch = /^\/api\/games\/([^/]+)(\/log)?$/.exec(path);
    if (gameMatch) {
      const id = decodeURIComponent(gameMatch[1]!);
      if (id.length > 100) throw new HttpError(400, "Identifiant de partie trop long.");
      if (gameMatch[2] && method === "GET") {
        const log = store.gameLog(auth.group.id, id);
        if (log === null) throw new HttpError(404, "Partie inconnue.");
        return json(200, { log });
      }
      if (!gameMatch[2] && method === "PUT") {
        const body = await readJson(request, MAX_GAME_BODY);
        const log = stringField(body, "log", MAX_GAME_LOG, true);
        if (!/^[A-Za-z0-9+/]*={0,2}$/.test(log)) throw new HttpError(400, "Journal illisible.");
        return json(200, store.saveGame(auth.group.id, auth.member, cleanSummary(body.summary, id), log));
      }
    }

    throw new HttpError(404, "Adresse inconnue.");
  }

  async function authenticate(request: Request) {
    const token = /^Bearer (.+)$/.exec(request.headers.get("Authorization") ?? "")?.[1];
    const auth = token ? await store.authenticate(token) : null;
    if (!auth) throw new HttpError(401, "Connexion au groupe expirée : rejoins-le à nouveau avec son code.");
    return auth;
  }

  return async (request, clientIp) => {
    try {
      return await route(request, clientIp);
    } catch (err) {
      if (err instanceof HttpError) return json(err.status, { error: err.message });
      console.error(err);
      return json(500, { error: "Erreur interne du serveur central." });
    }
  };
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Petite page affichée dans le navigateur à la fin de la connexion Discord. */
function page(status: number, title: string, message: string): Response {
  const body = `<!doctype html><html lang="fr"><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<body style="font-family:sans-serif;background:#1b1b24;color:#eee;display:grid;place-items:center;height:100vh;margin:0">
<main style="max-width:28em;text-align:center"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p></main></body></html>`;
  return new Response(body, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

/** Échange le code d'autorisation contre l'identité Discord (identifiant et nom affiché). */
async function fetchDiscordIdentity(
  discord: NonNullable<HandlerOptions["discord"]>,
  code: string,
  redirectUri: string,
): Promise<{ identity: DiscordIdentity; accessToken: string }> {
  const call = discord.fetch ?? fetch;
  const tokenRes = await call("https://discord.com/api/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: discord.clientId,
      client_secret: discord.clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
    }),
  });
  if (!tokenRes.ok) throw new Error(`Discord a refusé le code (${tokenRes.status}).`);
  const accessToken = ((await tokenRes.json()) as { access_token?: unknown }).access_token;
  if (typeof accessToken !== "string") throw new Error("Réponse Discord sans jeton.");
  const userRes = await call("https://discord.com/api/users/@me", { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!userRes.ok) throw new Error(`Discord a refusé la lecture du profil (${userRes.status}).`);
  const user = (await userRes.json()) as { id?: unknown; username?: unknown; global_name?: unknown };
  if (typeof user.id !== "string") throw new Error("Profil Discord illisible.");
  const name = [user.global_name, user.username].find((n): n is string => typeof n === "string" && n.trim() !== "");
  return { identity: { id: user.id, name: (name ?? "Joueur Discord").trim().slice(0, MAX_NAME) }, accessToken };
}

/** Groupes reliés à un serveur Discord dont le compte est membre (avec le rôle demandé, s'il y en a un). */
async function discordMemberships(
  discord: NonNullable<HandlerOptions["discord"]>,
  accessToken: string,
  groups: { id: string; guildId: string; roleId: string | null }[],
): Promise<{ id: string; nick: string | null }[]> {
  const call = discord.fetch ?? fetch;
  const found: { id: string; nick: string | null }[] = [];
  for (const g of groups) {
    const res = await call(`https://discord.com/api/users/@me/guilds/${encodeURIComponent(g.guildId)}/member`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    // 404 : pas membre du serveur ; 403 : serveur inconnu de l'application.
    if (res.status === 404 || res.status === 403) continue;
    if (!res.ok) throw new Error(`Discord a refusé la lecture de l'appartenance (${res.status}).`);
    const member = (await res.json()) as { nick?: unknown; roles?: unknown };
    if (g.roleId && !(Array.isArray(member.roles) && member.roles.includes(g.roleId))) continue;
    found.push({ id: g.id, nick: typeof member.nick === "string" && member.nick.trim() ? member.nick.trim().slice(0, MAX_NAME) : null });
  }
  return found;
}

async function readJson(request: Request, maxBody = MAX_BODY): Promise<Record<string, unknown>> {
  if (Number(request.headers.get("Content-Length") ?? 0) > maxBody) throw new HttpError(413, "Envoi trop gros.");
  const text = await request.text();
  if (text.length > maxBody) throw new HttpError(413, "Envoi trop gros.");
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    // traité juste en dessous
  }
  throw new HttpError(400, "Requête illisible.");
}

function stringField(body: Record<string, unknown>, key: string, max: number, allowEmpty = false): string {
  const value = body[key];
  if (typeof value !== "string" || (!allowEmpty && !value.trim())) throw new HttpError(400, `Champ « ${key} » manquant.`);
  if (value.length > max) throw new HttpError(400, `Champ « ${key} » trop long.`);
  return value;
}

function cleanName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

function deckField(body: Record<string, unknown>): ResolvedDeck {
  const deck = body.deck as Partial<ResolvedDeck> | undefined;
  if (!deck || typeof deck !== "object" || !Array.isArray(deck.commanders) || !Array.isArray(deck.cards)) {
    throw new HttpError(400, "Deck illisible.");
  }
  return deck as ResolvedDeck;
}

/**
 * Relit le résumé d'une partie champ par champ : le serveur ne garde que des
 * champs de forme connue et de taille bornée, jamais le JSON reçu tel quel.
 */
function cleanSummary(value: unknown, id: string): GameSummary {
  const bad = () => new HttpError(400, "Résumé de partie illisible.");
  if (!value || typeof value !== "object") throw bad();
  const v = value as Record<string, unknown>;
  const text = (x: unknown, max = MAX_NAME): string => {
    if (typeof x !== "string" || !x.trim() || x.length > max) throw bad();
    return x.trim();
  };
  const time = (x: unknown): number => {
    if (typeof x !== "number" || !Number.isFinite(x) || x < 0 || x > 4e12) throw bad();
    return Math.round(x);
  };
  if (v.id !== id) throw bad();
  if (typeof v.mode !== "string" || !(v.mode in GAME_MODES)) throw bad();
  if (!Array.isArray(v.players) || v.players.length < 2 || v.players.length > 5) throw bad();
  if (!Array.isArray(v.winners) || v.winners.length > 5) throw bad();
  const players = v.players.map((p: unknown) => {
    if (!p || typeof p !== "object") throw bad();
    const q = p as Record<string, unknown>;
    if (!Array.isArray(q.commanders) || q.commanders.length > 2) throw bad();
    const player: GameSummary["players"][number] = {
      name: text(q.name),
      commanders: q.commanders.map((c) => text(c, 200)),
      winner: q.winner === true,
    };
    if (q.eliminated !== undefined) player.eliminated = text(q.eliminated, 100);
    return player;
  });
  return {
    id,
    mode: v.mode as GameSummary["mode"],
    startedAt: time(v.startedAt),
    endedAt: time(v.endedAt),
    durationMs: time(v.durationMs),
    turns: time(v.turns),
    players,
    winners: v.winners.map((w) => text(w)),
  };
}
