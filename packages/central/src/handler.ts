import {
  GAME_MODES,
  bugLogJson,
  bugPostContent,
  bugThreadName,
  cleanBugReport,
  cleanTranslations,
  type BugReportInput,
  type GameLogFile,
  type GameSummary,
  type ResolvedDeck,
} from "@magic-trims/core";
import { ErreurProgression, type DonneesProgression } from "./progression.js";
import type { CentralStore, DiscordIdentity } from "./store.js";

/**
 * API du serveur central, écrite avec les objets web standard (Request,
 * Response) : branchée sur Node par `server.ts` (serveur maison, essai local, tests).
 */

/** Comparaison de secrets sans fuite par le temps de réponse. */
export function constantTimeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export interface HandlerOptions {
  /** Clé d'administration (création de groupes à distance). Sans clé, ces routes sont fermées. */
  adminKey?: string | undefined;
  /** Application Discord (portail développeur) : seule façon de rejoindre un groupe. Obligatoire. */
  discord: { clientId: string; clientSecret: string; fetch?: typeof fetch };
  /**
   * Webhook Discord (Paramètres du salon → Intégrations → Webhooks) : à
   * l'ouverture d'une table en ligne, un message part dans ce salon. Facultatif.
   */
  webhookUrl?: string | undefined;
  /** Webhook du salon des résultats : un message à chaque partie enregistrée dans l'historique. Facultatif. */
  resultsWebhookUrl?: string | undefined;
  /** Webhook du salon des decks partagés : un message à chaque nouveau deck de l'onglet Communauté. Facultatif. */
  decksWebhookUrl?: string | undefined;
  /**
   * Webhook du forum Discord des bugs (Paramètres du forum → Intégrations → Webhooks) : le bouton « Signaler un
   * bug » de l'appli y ouvre un post. Absent : le bouton répond que le serveur n'a pas de forum des bugs.
   */
  bugsWebhookUrl?: string | undefined;
  /** Étiquettes du forum posées sur chaque post (identifiants, ex. l'étiquette « bug »). Facultatif. */
  bugsTagIds?: string[] | undefined;
  /** Journal complet de la partie d'une table du serveur, pour un membre assis à cette table (serveur maison). */
  /** Données du mode Campagne (boosters, préconstruits) : absentes, les routes `/api/campagne` répondent 503. */
  progression?: DonneesProgression | undefined;
  bugSnapshot?: ((tableId: string, groupId: string, memberId: string) => GameLogFile | null) | undefined;
}

/** Un deck de 100 cartes pèse environ 200 Ko en JSON. */
const MAX_BODY = 2 * 1024 * 1024;
/** Un rapport de bug : capture (3 Mo au plus) et journal compressé, en base64. */
const MAX_BUG_BODY = 8 * 1024 * 1024;
const MAX_BUG_CAPTURE = 3 * 1024 * 1024;
/** Journal décompressé au plus (protection contre une archive piégée). */
const MAX_BUG_LOG_UNPACKED = 60 * 1024 * 1024;
/** Rapports de bug au plus par membre et par heure. */
const BUG_REPORTS_PER_HOUR = 6;
const MAX_NAME = 60;
const MAX_TEXT = 50_000;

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

/** Phrase à envoyer à `/api/admin/reset` pour effacer toutes les données. */
export const RESET_CONFIRMATION = "EFFACER TOUTES LES DONNEES";
/** Phrase à envoyer à `/api/admin/reset-campagne` pour effacer seulement les données de la Campagne. */
export const RESET_CAMPAGNE_CONFIRMATION = "EFFACER LA CAMPAGNE";

export type CentralHandler = (request: Request, clientIp?: string) => Promise<Response>;

export function createHandler(store: CentralStore, options: HandlerOptions): CentralHandler {
  const discord = options.discord;
  if (!discord?.clientId || !discord.clientSecret) {
    throw new Error("Le serveur central exige une application Discord (DISCORD_CLIENT_ID et DISCORD_CLIENT_SECRET).");
  }

  if (options.progression) store.enableProgression(options.progression);

  /** Heures des derniers rapports de bug de chaque membre (limite par heure, en mémoire). */
  const bugReports = new Map<string, number[]>();
  const allowBugReport = (memberId: string): boolean => {
    const now = Date.now();
    const recent = (bugReports.get(memberId) ?? []).filter((t) => now - t < 3_600_000);
    if (recent.length >= BUG_REPORTS_PER_HOUR) return false;
    bugReports.set(memberId, [...recent, now]);
    return true;
  };

  async function route(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method;

    if (path === "/" || path === "/api") {
      return json(200, { service: "magic-trims-central", version: 3 });
    }

    if (path === "/api/admin/reset" && method === "POST") {
      requireAdmin(request);
      const body = await readJson(request);
      if (body.confirm !== RESET_CONFIRMATION) throw new HttpError(400, `Confirmation absente : envoie « ${RESET_CONFIRMATION} ».`);
      store.reset();
      return json(200, { reset: true });
    }

    if (path === "/api/admin/reset-campagne" && method === "POST") {
      requireAdmin(request);
      const body = await readJson(request);
      if (body.confirm !== RESET_CAMPAGNE_CONFIRMATION) throw new HttpError(400, `Confirmation absente : envoie « ${RESET_CAMPAGNE_CONFIRMATION} ».`);
      store.resetCampagne();
      return json(200, { reset: true });
    }

    if (path === "/api/auth/start" && method === "POST") {
      const started = await store.startAuth();
      if (!started) throw new HttpError(429, "Trop de connexions Discord en cours. Réessaie dans quelques minutes.");
      const authorize = new URL("https://discord.com/oauth2/authorize");
      authorize.searchParams.set("client_id", discord.clientId);
      authorize.searchParams.set("response_type", "code");
      authorize.searchParams.set("scope", "identify guilds.members.read");
      // Écran Discord à chaque connexion : il montre le compte du navigateur et permet d'en changer.
      authorize.searchParams.set("prompt", "consent");
      authorize.searchParams.set("redirect_uri", `${url.origin}/api/auth/callback`);
      authorize.searchParams.set("state", started.state);
      return json(200, { state: started.state, secret: started.secret, url: authorize.toString() });
    }

    if (path === "/api/auth/callback" && method === "GET") {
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
        memberships = await discordMemberships(discord, found.accessToken, store.discordGroups(), identity.username || identity.id);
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
          : { status: "ready", name: result.name, username: result.username, groups: store.discordChoices(result.id, result.memberships) },
      );
    }

    if (path === "/api/join" && method === "POST") {
      const body = await readJson(request);
      const groupId = stringField(body, "groupId", 100);
      const name = cleanName(stringField(body, "name", MAX_NAME));
      const device = typeof body.device === "string" && body.device.trim() ? cleanName(body.device).slice(0, MAX_NAME) : "Appareil";
      const polled = await store.pollAuth(stringField(body, "authState", 100), stringField(body, "authSecret", 100));
      if (!polled || polled === "pending") throw new HttpError(401, "Connexion Discord inconnue, expirée ou non terminée.");
      const joined = await store.join(groupId, name, device, { id: polled.id, name: polled.name }, polled.memberships.map((m) => m.id));
      if (joined.kind === "taken") {
        throw new HttpError(409, "Ce nom est déjà pris dans le groupe par un autre joueur. Choisis un autre nom.");
      }
      if (joined.kind === "not-member") {
        throw new HttpError(403, "Tu n'es pas membre du serveur Discord de ce groupe (ou il te manque le rôle demandé).");
      }
      if (joined.kind === "no-group") throw new HttpError(404, "Groupe inconnu.");
      store.consumeAuth(stringField(body, "authState", 100));
      return json(200, { token: joined.token, member: joined.member, group: joined.group, deviceId: joined.deviceId });
    }

    if (path === "/api/admin/groups") {
      requireAdmin(request);
      if (method === "GET") return json(200, { groups: store.listGroups() });
      if (method === "POST") {
        const body = await readJson(request);
        return json(
          200,
          store.createGroup(cleanName(stringField(body, "name", MAX_NAME)), {
            guildId: stringField(body, "guildId", 40),
            ...(typeof body.roleId === "string" && body.roleId ? { roleId: body.roleId.slice(0, 40) } : {}),
          }),
        );
      }
      if (method === "PUT") {
        // Change le serveur Discord (et le rôle) d'un groupe existant.
        const body = await readJson(request);
        const roleId = typeof body.roleId === "string" && body.roleId ? body.roleId.slice(0, 40) : null;
        const group = store.setGroupDiscord(stringField(body, "group", MAX_NAME), stringField(body, "guildId", 40), roleId);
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
    // Decks importés privés du compte, synchronisés entre ses appareils (distincts des decks partagés du groupe).
    if (path === "/api/my-decks" && method === "GET") {
      return json(200, { decks: store.listAccountDecks(accountOf(auth)) });
    }
    const myDeckMatch = /^\/api\/my-decks\/([^/]+)$/.exec(path);
    if (myDeckMatch) {
      const id = decodeURIComponent(myDeckMatch[1]!);
      if (id.length > 100) throw new HttpError(400, "Identifiant de deck trop long.");
      const account = accountOf(auth);
      if (method === "GET") {
        const deck = store.getAccountDeck(account, id);
        if (!deck) throw new HttpError(404, "Deck inconnu.");
        return json(200, deck);
      }
      if (method === "PUT") {
        const body = await readJson(request);
        const updatedAt = timeField(body, "updatedAt");
        const name = cleanName(stringField(body, "name", MAX_NAME));
        const text = stringField(body, "text", MAX_TEXT, true);
        return syncResult(store.syncAccountDeck(account, { id, updatedAt, deck: { name, text, deck: deckField(body) } }));
      }
      if (method === "DELETE") {
        const updatedAt = Number(url.searchParams.get("updatedAt"));
        if (!Number.isFinite(updatedAt) || updatedAt <= 0) throw new HttpError(400, "Date de suppression manquante.");
        return syncResult(store.syncAccountDeck(account, { id, updatedAt }));
      }
    }

    if (path.startsWith("/api/campagne")) return campagne(request, path, method, url, accountOf(auth), auth.group.id);

    if (path === "/api/decks" && method === "GET") return json(200, { decks: store.listDecks(auth.group.id) });

    const deckMatch = /^\/api\/decks\/([^/]+)$/.exec(path);
    if (deckMatch) {
      const id = decodeURIComponent(deckMatch[1]!);
      if (id.length > 100) throw new HttpError(400, "Identifiant de deck trop long.");
      if (method === "PUT") {
        const body = await readJson(request);
        const name = cleanName(stringField(body, "name", MAX_NAME));
        const text = stringField(body, "text", MAX_TEXT, true);
        const isNew = !store.hasDeck(auth.group.id, id);
        const saved = store.saveDeck(auth.group.id, auth.member, { id, name, text, deck: deckField(body) });
        if (saved === "forbidden") throw new HttpError(403, "Ce deck a été partagé par un autre joueur.");
        if (isNew) await announceDeck(options, auth.member.name, auth.group.name, saved.name, saved.deck);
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

    // Les parties sont enregistrées par les tables du serveur maison (`store.saveGame`), jamais par l'appli.
    const logMatch = method === "GET" && /^\/api\/games\/([^/]+)\/log$/.exec(path);
    if (logMatch) {
      const id = decodeURIComponent(logMatch[1]!);
      if (id.length > 100) throw new HttpError(400, "Identifiant de partie trop long.");
      const log = store.gameLog(auth.group.id, id);
      if (log === null) throw new HttpError(404, "Partie inconnue.");
      return json(200, { log });
    }

    // Bouton « Signaler un bug » de l'appli : un post dans le forum Discord des bugs (docs/discord-forum.md).
    if (path === "/api/bug-reports" && method === "POST") {
      if (!options.bugsWebhookUrl) throw new HttpError(503, "Ce serveur n'a pas encore de forum des bugs (réglage DISCORD_BUGS_WEBHOOK_URL).");
      const body = await readJson(request, MAX_BUG_BODY);
      const rapport = cleanBugReport(body.rapport);
      if (typeof rapport === "string") throw new HttpError(400, rapport);
      const capture = typeof body.capture === "string" && body.capture ? pngField(body.capture) : null;
      if (!allowBugReport(auth.member.id)) throw new HttpError(429, "Trop de rapports envoyés : réessaie dans une heure.");
      let journal: GameLogFile | null = null;
      if (rapport.mode === "en-ligne" && rapport.tableId) {
        journal = options.bugSnapshot?.(rapport.tableId, auth.group.id, auth.member.id) ?? null;
      } else if (rapport.mode === "solo" && typeof body.journal === "string" && body.journal) {
        journal = await unpackBugLog(body.journal);
      }
      return json(201, await postBugReport(options, rapport, auth.member.name, capture, journal));
    }

    // Traductions de cartes gardées par le serveur : les applis ne demandent que les changements depuis leur dernière visite.
    if (path === "/api/translations" && method === "GET") {
      const lang = url.searchParams.get("lang") ?? "";
      if (!/^[a-z]{2,3}$/.test(lang)) throw new HttpError(400, "Langue inconnue.");
      const since = Number(url.searchParams.get("depuis") ?? 0);
      if (!Number.isFinite(since) || since < 0) throw new HttpError(400, "Date « depuis » illisible.");
      store.noteCardLang(lang);
      return json(200, store.translations.list(lang, Math.round(since)));
    }
    if (path === "/api/translations/etat" && method === "GET") {
      const lang = url.searchParams.get("lang") ?? "";
      if (!/^[a-z]{2,3}$/.test(lang)) throw new HttpError(400, "Langue inconnue.");
      return json(200, store.translations.stats(lang));
    }
    if (path === "/api/translations" && method === "PUT") {
      const body = await readJson(request);
      const clean = cleanTranslations(body.lang, body.cards);
      if (!clean) throw new HttpError(400, "Lot de traductions illisible (50 cartes au plus).");
      return json(200, { saved: store.translations.save(clean.lang, clean.cards, "appli") });
    }

    throw new HttpError(404, "Adresse inconnue.");
  }

  function accountOf(auth: { member: { id: string } }): string {
    const id = store.discordIdOf(auth.member.id);
    if (!id) throw new HttpError(401, "Connexion au groupe expirée : reconnecte-toi avec Discord.");
    return id;
  }

  /** Mode Campagne : compte (pièces, collection), boutique et decks de campagne. Le serveur fait tous les calculs. */
  async function campagne(request: Request, path: string, method: string, url: URL, account: string, groupId: string): Promise<Response> {
    const prog = store.progression;
    if (!prog) throw new HttpError(503, "Ce serveur n'a pas les données du mode Campagne.");
    const opId = (body: Record<string, unknown>) => {
      const id = stringField(body, "opId", 100);
      return id;
    };
    try {
      if (path === "/api/campagne" && method === "GET") return json(200, prog.etat(account));
      if (path === "/api/campagne/classement" && method === "GET") {
        const membres = store.listMembers(groupId).flatMap((m) => {
          const discordId = store.discordIdOf(m.id);
          return discordId ? [{ discordId, nom: m.name }] : [];
        });
        return json(200, { joueurs: prog.classement(membres, account) });
      }
      if (path === "/api/campagne/historique" && method === "GET") return json(200, { games: store.listCampaignGames(groupId, account) });
      if (path === "/api/campagne/collection" && method === "GET") return json(200, { cartes: prog.collection(account) });
      if (path === "/api/campagne/mouvements" && method === "GET") return json(200, { mouvements: prog.mouvements(account) });
      if (path === "/api/campagne/boutique" && method === "GET") return json(200, prog.catalogue());
      if (method === "POST") {
        if (path === "/api/campagne/depart") {
          const body = await readJson(request);
          return json(200, prog.choisirDepart(account, opId(body), stringField(body, "preconId", 200)));
        }
        if (path === "/api/campagne/boutique/booster") {
          const body = await readJson(request);
          const edition = body.edition === undefined || body.edition === null ? undefined : stringField(body, "edition", 20);
          return json(200, prog.acheterBooster(account, opId(body), edition));
        }
        if (path === "/api/campagne/boutique/carte") {
          const body = await readJson(request);
          return json(200, prog.acheterCarte(account, opId(body), stringField(body, "nom", 200), stringField(body, "edition", 20), stringField(body, "numero", 20, true)));
        }
        if (path === "/api/campagne/boutique/precon") {
          const body = await readJson(request);
          return json(200, prog.acheterPrecon(account, opId(body), stringField(body, "preconId", 200)));
        }
      }
      // Decks de campagne : un deck peut contenir des cartes pas encore possédées (liste importée). Il ne se joue pas
      // tant que la collection ne les a pas toutes : c'est l'hôte de la table qui le refuse (`assertCampaignDeck`).
      if (path === "/api/campagne/decks" && method === "GET") {
        return json(200, { decks: store.listAccountDecks(account, "campagne_decks") });
      }
      const deckMatch = /^\/api\/campagne\/decks\/([^/]+)$/.exec(path);
      if (deckMatch) {
        const id = decodeURIComponent(deckMatch[1]!);
        if (id.length > 100) throw new HttpError(400, "Identifiant de deck trop long.");
        if (method === "GET") {
          const deck = store.getAccountDeck(account, id, "campagne_decks");
          if (!deck) throw new HttpError(404, "Deck inconnu.");
          return json(200, deck);
        }
        if (method === "PUT") {
          const body = await readJson(request);
          const updatedAt = timeField(body, "updatedAt");
          const name = cleanName(stringField(body, "name", MAX_NAME));
          const text = stringField(body, "text", MAX_TEXT, true);
          const deck = deckField(body);
          return syncResult(store.syncAccountDeck(account, { id, updatedAt, deck: { name, text, deck } }, "campagne_decks"));
        }
        if (method === "DELETE") {
          const updatedAt = Number(url.searchParams.get("updatedAt"));
          if (!Number.isFinite(updatedAt) || updatedAt <= 0) throw new HttpError(400, "Date de suppression manquante.");
          return syncResult(store.syncAccountDeck(account, { id, updatedAt }, "campagne_decks"));
        }
      }
    } catch (err) {
      if (err instanceof ErreurProgression) throw new HttpError(err.status, err.message);
      throw err;
    }
    throw new HttpError(404, "Adresse inconnue.");
  }

  function syncResult(result: ReturnType<CentralStore["syncAccountDeck"]>): Response {
    if (result === "full") throw new HttpError(409, "Trop de decks synchronisés pour ce compte.");
    return json(200, result);
  }

  function requireAdmin(request: Request): void {
    const header = request.headers.get("Authorization") ?? "";
    if (!options.adminKey || !constantTimeEqual(header, `Bearer ${options.adminKey}`)) {
      throw new HttpError(403, "Clé d'administration absente ou fausse.");
    }
  }

  async function authenticate(request: Request) {
    const token = /^Bearer (.+)$/.exec(request.headers.get("Authorization") ?? "")?.[1];
    const auth = token ? await store.authenticate(token) : null;
    if (!auth) throw new HttpError(401, "Connexion au groupe expirée : reconnecte-toi avec Discord.");
    return auth;
  }

  return async (request) => {
    try {
      return await route(request);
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
  const username = typeof user.username === "string" ? user.username.trim().slice(0, MAX_NAME) : "";
  return { identity: { id: user.id, name: (name ?? "Joueur Discord").trim().slice(0, MAX_NAME), username }, accessToken };
}

/** Groupes reliés à un serveur Discord dont le compte est membre (avec le rôle demandé, s'il y en a un). */
async function discordMemberships(
  discord: NonNullable<HandlerOptions["discord"]>,
  accessToken: string,
  groups: { id: string; guildId: string; roleId: string | null }[],
  /** Compte concerné, pour le journal du serveur. */
  account: string,
): Promise<{ id: string; nick: string | null }[]> {
  const call = discord.fetch ?? fetch;
  const found: { id: string; nick: string | null }[] = [];
  for (const g of groups) {
    const res = await call(`https://discord.com/api/users/@me/guilds/${encodeURIComponent(g.guildId)}/member`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    // 404 : pas membre du serveur ; 403 : serveur inconnu de l'application.
    // La raison est journalisée : le joueur ne voit qu'un refus commun à tous les cas.
    if (res.status === 404 || res.status === 403) {
      const { code } = ((await res.json().catch(() => null)) ?? {}) as { code?: unknown };
      console.warn(`Discord : compte ${account} refusé pour le serveur ${g.guildId} (réponse ${res.status}, code ${String(code ?? "?")}).`);
      continue;
    }
    if (!res.ok) throw new Error(`Discord a refusé la lecture de l'appartenance (${res.status}).`);
    const member = (await res.json()) as { nick?: unknown; roles?: unknown };
    if (g.roleId && !(Array.isArray(member.roles) && member.roles.includes(g.roleId))) {
      console.warn(`Discord : compte ${account} sans le rôle ${g.roleId} du serveur ${g.guildId}.`);
      continue;
    }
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

/**
 * Envoie un message à un webhook Discord (facultatif). Un échec est seulement
 * journalisé : il ne doit jamais empêcher l'action du joueur. Aucune mention
 * (`allowed_mentions` vide) : un nom de joueur ou de deck ne peut pinger personne.
 */
async function postWebhook(
  options: HandlerOptions,
  url: string | undefined,
  payload: { content: string; embeds?: unknown[] },
): Promise<void> {
  if (!url) return;
  const call = options.discord.fetch ?? fetch;
  try {
    const res = await call(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "Magic Trims", ...payload, allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) console.error(`Webhook Discord refusé (${res.status}).`);
  } catch (err) {
    console.error("Webhook Discord injoignable :", err);
  }
}

/** Prévient le salon Discord de l'ouverture d'une table sur le serveur en ligne (serveur maison). */
export async function announceTable(options: HandlerOptions, hostName: string, groupName: string): Promise<void> {
  await postWebhook(options, options.webhookUrl, {
    content: `🎴 **${hostName}** ouvre une table en ligne. Ouvre Magic Trims, onglet Jouer, pour la rejoindre (groupe ${groupName}).`.slice(0, 1900),
  });
}

/** Durée lisible : « 1 h 05 » ou « 42 min ». */
export function formatDuration(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}` : `${minutes} min`;
}

/** Annonce le résultat d'une partie enregistrée dans l'historique. */
export async function announceGame(options: HandlerOptions, groupName: string, game: GameSummary): Promise<void> {
  const label = GAME_MODES[game.mode].label;
  const winner = game.winners.length ? `🏆 **${game.winners.join(" et ")}** gagne` : "🤝 Égalité, personne ne gagne";
  const lines = game.players.map(
    (p) => `${p.winner ? "🏆" : "▫️"} ${p.name}${p.commanders.length ? ` (${p.commanders.join(" / ")})` : ""}${p.eliminated ? ` : ${p.eliminated}` : ""}`,
  );
  await postWebhook(options, options.resultsWebhookUrl, {
    content: `${winner} la partie (${label}, ${game.turns} tours, ${formatDuration(game.durationMs)}, groupe ${groupName}).\n${lines.join("\n")}`.slice(0, 1900),
  });
}

/** Annonce un deck nouvellement partagé, avec l'image de son commandant (Scryfall seulement). */
async function announceDeck(
  options: HandlerOptions,
  ownerName: string,
  groupName: string,
  deckName: string,
  deck: ResolvedDeck,
): Promise<void> {
  const commander = deck.commanders[0];
  const names = deck.commanders.map((c) => c.name).join(" / ");
  const image = commander?.image?.normal ?? commander?.faces?.[0]?.image?.normal;
  const safeImage = typeof image === "string" && image.startsWith("https://cards.scryfall.io/") ? image : undefined;
  await postWebhook(options, options.decksWebhookUrl, {
    content: `📚 **${ownerName}** partage un deck : **${deckName}**${names ? ` (commandant : ${names})` : ""}. À retrouver dans Magic Trims, onglet Decks → Communauté (groupe ${groupName}).`.slice(0, 1900),
    ...(safeImage ? { embeds: [{ title: names || deckName, image: { url: safeImage } }] } : {}),
  });
}

/** Capture du plateau (PNG en base64), vérifiée : signature PNG et taille bornée. */
function pngField(value: string): Uint8Array {
  if (value.length > Math.ceil((MAX_BUG_CAPTURE * 4) / 3) + 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new HttpError(400, "Capture illisible ou trop grosse.");
  const bytes = Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!png.every((b, i) => bytes[i] === b)) throw new HttpError(400, "La capture n'est pas une image PNG.");
  return bytes;
}

/** Journal de la partie solo envoyé par l'appli (JSON en gzip puis base64), relu et borné. */
async function unpackBugLog(packed: string): Promise<GameLogFile> {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(packed)) throw new HttpError(400, "Journal illisible.");
  const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BUG_LOG_UNPACKED) throw new HttpError(413, "Journal trop gros.");
      parts.push(value);
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, "Journal illisible.");
  }
  let log: unknown;
  try {
    log = JSON.parse(new TextDecoder().decode(await new Blob(parts).arrayBuffer()));
  } catch {
    throw new HttpError(400, "Journal illisible.");
  }
  const l = log as Partial<GameLogFile> | null;
  if (!l || typeof l !== "object" || l.format !== 1 || !Array.isArray(l.actions) || !Array.isArray(l.log) || !Array.isArray(l.players)) {
    throw new HttpError(400, "Journal illisible.");
  }
  return l as GameLogFile;
}

/** Date compacte pour un nom de fichier : 20261210-1642. */
const stamp = (d: Date) => d.toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");

/**
 * Ouvre le post du forum des bugs par le webhook : texte au format du relais forum → issues, capture, rapport
 * (petit JSON recopié dans l'issue) et journal complet de la partie. Aucune mention possible.
 */
async function postBugReport(
  options: HandlerOptions,
  rapport: BugReportInput,
  author: string,
  capture: Uint8Array | null,
  journal: GameLogFile | null,
): Promise<{ thread?: string; url?: string }> {
  const now = new Date();
  const files: { name: string; blob: Blob }[] = [];
  if (capture) files.push({ name: "capture.png", blob: new Blob([capture], { type: "image/png" }) });
  const journalName = journal ? `journal-partie-bug-${stamp(now)}.json` : null;
  files.push({
    name: "rapport-bug.json",
    blob: new Blob([JSON.stringify({ format: 1, auteur: author, recuLe: now.toISOString(), ...rapport, ...(journalName ? { journal: journalName } : {}) }, null, 2)], {
      type: "application/json",
    }),
  });
  if (journal && journalName) files.push({ name: journalName, blob: new Blob([bugLogJson(journal)], { type: "application/json" }) });
  const pieces = files.map((f) => f.name);
  if (!journal && rapport.mode !== "hors-partie") pieces.push("(journal de partie indisponible)");

  const form = new FormData();
  form.append(
    "payload_json",
    JSON.stringify({
      username: "Magic Trims",
      content: bugPostContent(rapport, author, pieces),
      thread_name: bugThreadName(rapport),
      ...(options.bugsTagIds?.length ? { applied_tags: options.bugsTagIds.slice(0, 5) } : {}),
      allowed_mentions: { parse: [] },
      attachments: files.map((f, id) => ({ id, filename: f.name })),
    }),
  );
  files.forEach((f, i) => form.append(`files[${i}]`, f.blob, f.name));

  const url = new URL(options.bugsWebhookUrl!);
  url.searchParams.set("wait", "true");
  const call = options.discord.fetch ?? fetch;
  let res: Response;
  try {
    res = await call(url.toString(), { method: "POST", body: form, signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new HttpError(502, "Discord ne répond pas : rapport non envoyé, réessaie plus tard.");
  }
  if (!res.ok) {
    console.error(`Webhook du forum des bugs refusé (${res.status}) : ${(await res.text().catch(() => "")).slice(0, 300)}`);
    throw new HttpError(502, `Discord a refusé le rapport (${res.status}). Préviens l'administrateur du serveur.`);
  }
  const message = (await res.json().catch(() => null)) as { channel_id?: unknown; guild_id?: unknown } | null;
  const thread = typeof message?.channel_id === "string" && /^\d+$/.test(message.channel_id) ? message.channel_id : undefined;
  const guild = typeof message?.guild_id === "string" && /^\d+$/.test(message.guild_id) ? message.guild_id : undefined;
  return { ...(thread ? { thread } : {}), ...(thread && guild ? { url: `https://discord.com/channels/${guild}/${thread}` } : {}) };
}

function timeField(body: Record<string, unknown>, key: string): number {
  const v = body[key];
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) throw new HttpError(400, `Champ « ${key} » manquant.`);
  return v;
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
