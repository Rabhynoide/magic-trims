import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { constantTimeEqual } from "@magic-trims/central";
import { cleanTranslations, HOTES_IMAGES } from "@magic-trims/core";
import type { CentralStore } from "@magic-trims/central";
import type { MiseAJour } from "./mise-a-jour.js";
import type { TraductionsDeFond } from "./traductions.js";
import type { TableInfo } from "./tables.js";

/**
 * Page d'administration du serveur (lot 6) : `GET /admin`, réservée à qui connaît la clé `ADMIN_KEY`.
 *
 *   GET  /admin               page (HTML + `admin.js`, sans dépendance)
 *   GET  /admin/api/etat      version en ligne et disponible, mise à jour, tables en cours
 *   POST /admin/api/verifier  recherche une nouvelle version tout de suite
 *   POST /admin/api/attendre  mise à jour après les parties en cours (plus de nouvelle table)
 *   POST /admin/api/maintenant mise à jour tout de suite, même avec des parties en cours
 *   POST /admin/api/annuler   lève l'attente
 *   GET  /admin/api/traductions   avancement de la récupération des traductions (par langue, préconstruits, erreurs)
 *   GET  /admin/api/manuelles     traductions saisies à la main : ?lang=fr
 *   POST /admin/api/saisir        saisit ou modifie une traduction manuelle (JSON : lang, id, name, typeLine, oracleText, imageUrl facultatif)
 *   POST /admin/api/retirer       supprime une traduction manuelle (JSON : lang, id)
 *   GET  /admin/api/manquantes    cartes sans traduction : ?lang=fr&q=texte&etat=pending|none&decalage=0
 *
 * Deux façons d'entrer :
 * - **Discord** (si `discord` est réglé) : `GET /admin/connexion` envoie chez Discord, `GET /admin/retour` vérifie que
 *   le compte a l'un des rôles autorisés sur le serveur Discord choisi, puis pose un cookie de session (12 h, en
 *   mémoire : un redémarrage demande de se reconnecter). Les actions par cookie exigent l'en-tête
 *   `X-Magic-Trims-Admin` (une autre page ne peut pas l'envoyer sans autorisation CORS, jamais donnée).
 * - **Clé `ADMIN_KEY`** dans l'en-tête `Authorization` (scripts, secours). Jamais dans l'adresse (journaux de
 *   BunkerWeb). Trop d'essais faux depuis une adresse : 429 pendant 15 minutes.
 */

/** Connexion à la page par Discord : un des `roles` sur le serveur Discord `serveur` (identifiants). */
export interface AdminDiscord {
  clientId: string;
  clientSecret: string;
  serveur: string;
  roles: string[];
  fetch?: typeof fetch;
}

export interface AdminContexte {
  adminKey?: string | undefined;
  discord?: AdminDiscord | undefined;
  /** Derrière BunkerWeb : `X-Forwarded-Proto` donne le `https` de l'adresse de retour Discord et du cookie. */
  trustProxy?: boolean;
  miseAJour: MiseAJour;
  /** Tâche de fond des traductions et base du serveur (absentes : section vide). */
  traductions?: TraductionsDeFond | null;
  store?: CentralStore;
  tables: () => TableInfo[];
  groupName: (id: string) => string;
  sante: () => Record<string, unknown>;
  clientIp: (req: IncomingMessage) => string;
  log?: (niveau: "info" | "attention" | "erreur", message: string, details?: Record<string, string>) => void;
  now?: () => number;
}

const ESSAIS_MAX = 10;
const FENETRE_MS = 15 * 60_000;
const SESSION_MS = 12 * 3_600_000;
const CONNEXION_MS = 10 * 60_000;
const COOKIE_SESSION = "mt_admin";
const COOKIE_ETAT = "mt_admin_etat";

const cookies = (req: IncomingMessage): Record<string, string> =>
  Object.fromEntries(
    (req.headers.cookie ?? "")
      .split(";")
      .map((c) => c.trim().split("="))
      .filter((kv) => kv.length === 2)
      .map(([k, v]) => [k!, v!]),
  );

/** Vérifie que les octets d'une image `data:` sont bien ceux d'un png, d'un jpeg ou d'un webp (pas seulement son en-tête annoncé). */
export function imageValide(donnees: string): boolean {
  const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(donnees);
  if (!m) return false;
  const o = Buffer.from(m[2]!, "base64");
  if (o.length === 0 || o.length > 300_000) return false;
  if (m[1] === "png") return o.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (m[1] === "jpeg") return o[0] === 0xff && o[1] === 0xd8 && o[2] === 0xff;
  return o.subarray(0, 4).toString("latin1") === "RIFF" && o.subarray(8, 12).toString("latin1") === "WEBP";
}

const langueDe = (v: string | null): string => (/^[a-z]{2,3}(-[a-zA-Z]{2,4})?$/.test(v ?? "") ? v! : "fr");

/** Corps JSON d'une requête (64 Ko par défaut). */
async function lireJson(req: IncomingMessage, max = 65_536): Promise<Record<string, unknown>> {
  let total = 0;
  const morceaux: Buffer[] = [];
  for await (const m of req) {
    total += (m as Buffer).length;
    if (total > max) throw new Error("Corps trop gros.");
    morceaux.push(m as Buffer);
  }
  try {
    const v = JSON.parse(Buffer.concat(morceaux).toString("utf8")) as unknown;
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {}
  throw new Error("Corps JSON attendu.");
}

export function createAdmin(ctx: AdminContexte) {
  const now = ctx.now ?? Date.now;
  const echecs = new Map<string, { n: number; depuis: number }>();
  /** Sessions ouvertes par Discord : jeton du cookie → nom Discord et fin. */
  const sessions = new Map<string, { nom: string; fin: number }>();
  /** Connexions Discord en cours : `state` → fin. */
  const connexions = new Map<string, number>();
  const menage = () => {
    const t = now();
    for (const [k, v] of sessions) if (v.fin < t) sessions.delete(k);
    for (const [k, fin] of connexions) if (fin < t) connexions.delete(k);
  };
  const origine = (req: IncomingMessage) => {
    const proto = ctx.trustProxy ? String(req.headers["x-forwarded-proto"] ?? "").split(",")[0]!.trim() : "";
    return `${proto === "https" ? "https" : "http"}://${req.headers.host ?? "localhost"}`;
  };
  const securise = (req: IncomingMessage) => origine(req).startsWith("https:");
  const cookie = (req: IncomingMessage, nom: string, valeur: string, maxAgeS: number, sameSite: "Strict" | "Lax") =>
    `${nom}=${valeur}; Path=/admin; HttpOnly; SameSite=${sameSite}; Max-Age=${maxAgeS}${securise(req) ? "; Secure" : ""}`;
  const page = (res: ServerResponse, status: number, titre: string, message: string, extra: Record<string, string | string[]> = {}) => {
    res.writeHead(status, { ...securite, "Content-Type": "text/html; charset=utf-8", ...extra });
    const echap = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    res.end(`<!DOCTYPE html><html lang="fr"><meta charset="utf-8"><title>${echap(titre)}</title><body style="font-family:system-ui,sans-serif;background:#16151a;color:#e8e6ef;max-width:36rem;margin:3rem auto;padding:0 1rem"><h1 style="font-size:1.3rem">${echap(titre)}</h1><p>${echap(message)}</p><p><a style="color:#a99bff" href="/admin">Retour à l'administration</a></p></body></html>`);
  };

  /** Session Discord du cookie, ou `null`. */
  const sessionDe = (req: IncomingMessage) => {
    const jeton = cookies(req)[COOKIE_SESSION];
    const s = jeton ? sessions.get(jeton) : undefined;
    return s && s.fin > now() ? s : null;
  };

  /** Connexion Discord, retour : compte, appartenance au serveur Discord, rôle autorisé. Rend le nom ou un refus. */
  async function verifierDiscord(d: AdminDiscord, code: string, redirectUri: string): Promise<{ nom: string } | { refus: string }> {
    const f = d.fetch ?? fetch;
    const jeton = await f("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: d.clientId, client_secret: d.clientSecret, grant_type: "authorization_code", code, redirect_uri: redirectUri }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!jeton.ok) return { refus: `Discord a refusé le code (${jeton.status}). L'adresse de retour ${redirectUri} est-elle ajoutée dans l'application Discord ?` };
    const accessToken = ((await jeton.json()) as { access_token?: unknown }).access_token;
    if (typeof accessToken !== "string") return { refus: "Réponse Discord sans jeton." };
    const auth = { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(15_000) };
    const user = (await (await f("https://discord.com/api/users/@me", auth)).json()) as { id?: unknown; username?: unknown; global_name?: unknown };
    const nom = [user.global_name, user.username].find((n): n is string => typeof n === "string" && n.trim() !== "") ?? "?";
    const membre = await f(`https://discord.com/api/users/@me/guilds/${encodeURIComponent(d.serveur)}/member`, auth);
    if (membre.status === 404 || membre.status === 403) return { refus: `${nom} n'est pas membre du serveur Discord d'administration.` };
    if (!membre.ok) return { refus: `Discord a refusé la lecture des rôles (${membre.status}).` };
    const { roles } = (await membre.json()) as { roles?: unknown };
    if (!Array.isArray(roles) || !d.roles.some((r) => roles.includes(r))) return { refus: `${nom} n'a pas le rôle d'administration sur le serveur Discord.` };
    return { nom: nom.slice(0, 40) };
  }
  const securite = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  };
  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { ...securite, "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(body));
  };

  const etat = () => ({
    ...ctx.sante(),
    miseAJour: ctx.miseAJour.etat(),
    tables: ctx.tables().map((t) => ({
      id: t.id,
      groupe: ctx.groupName(t.groupId),
      createur: t.creatorName,
      joueurs: t.players.map((p) => ({ nom: p.name, connecte: p.connected })),
      mode: t.mode,
      commencee: t.started,
      finie: t.finished,
      connexions: t.connected,
      ouverteLe: t.createdAt,
    })),
  });

  /** Rend vrai si la requête a été traitée (chemin `/admin…`). */
  return async function handleAdmin(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    if (path !== "/admin" && !path.startsWith("/admin/")) return false;
    if (path === "/admin" || path === "/admin/") {
      if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "Méthode non permise." }), true;
      res.writeHead(200, { ...securite, "Content-Type": "text/html; charset=utf-8" });
      res.end(PAGE);
      return true;
    }
    if (path === "/admin/admin.js") {
      res.writeHead(200, { ...securite, "Content-Type": "text/javascript; charset=utf-8" });
      res.end(SCRIPT);
      return true;
    }
    const d = ctx.discord;
    if (path === "/admin/connexion" && req.method === "GET") {
      if (!d) return page(res, 404, "Connexion Discord non configurée", "Règle MAGIC_TRIMS_ADMIN_DISCORD_SERVEUR et MAGIC_TRIMS_ADMIN_DISCORD_ROLES sur le serveur."), true;
      menage();
      if (connexions.size > 50) return page(res, 429, "Trop de connexions en cours", "Réessaie dans quelques minutes."), true;
      const state = randomBytes(16).toString("hex");
      connexions.set(state, now() + CONNEXION_MS);
      const url = new URL("https://discord.com/oauth2/authorize");
      url.searchParams.set("client_id", d.clientId);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("scope", "identify guilds.members.read");
      url.searchParams.set("prompt", "none");
      url.searchParams.set("redirect_uri", `${origine(req)}/admin/retour`);
      url.searchParams.set("state", state);
      // Le `state` est aussi dans un cookie (Lax : renvoyé au retour de Discord) : un lien de retour forgé ailleurs ne passe pas.
      res.writeHead(302, { ...securite, Location: url.toString(), "Set-Cookie": cookie(req, COOKIE_ETAT, state, CONNEXION_MS / 1000, "Lax") });
      res.end();
      return true;
    }
    if (path === "/admin/retour" && req.method === "GET") {
      if (!d) return page(res, 404, "Connexion Discord non configurée", "Règle MAGIC_TRIMS_ADMIN_DISCORD_SERVEUR et MAGIC_TRIMS_ADMIN_DISCORD_ROLES sur le serveur."), true;
      const params = new URL(req.url ?? "/", "http://x").searchParams;
      const state = params.get("state") ?? "";
      const code = params.get("code");
      const attendu = cookies(req)[COOKIE_ETAT];
      const fin = connexions.get(state);
      connexions.delete(state);
      const effacer = cookie(req, COOKIE_ETAT, "", 0, "Lax");
      if (!code) return page(res, 400, "Connexion annulée", "Discord n'a pas autorisé la connexion.", { "Set-Cookie": effacer }), true;
      if (!fin || fin < now() || !attendu || !constantTimeEqual(attendu, state)) {
        return page(res, 400, "Connexion expirée", "Relance la connexion depuis la page d'administration.", { "Set-Cookie": effacer }), true;
      }
      let verdict: { nom: string } | { refus: string };
      try {
        verdict = await verifierDiscord(d, code, `${origine(req)}/admin/retour`);
      } catch {
        verdict = { refus: "Discord n'a pas répondu comme prévu. Réessaie." };
      }
      if ("refus" in verdict) {
        ctx.log?.("attention", "Connexion à l'administration refusée", { raison: verdict.refus });
        return page(res, 403, "Accès refusé", verdict.refus, { "Set-Cookie": effacer }), true;
      }
      menage();
      const jeton = randomBytes(32).toString("hex");
      sessions.set(jeton, { nom: verdict.nom, fin: now() + SESSION_MS });
      ctx.log?.("info", "Connexion à l'administration", { compte: verdict.nom });
      res.writeHead(302, { ...securite, Location: "/admin", "Set-Cookie": [effacer, cookie(req, COOKIE_SESSION, jeton, SESSION_MS / 1000, "Strict")] });
      res.end();
      return true;
    }

    const action = /^\/admin\/api\/([a-z]+)$/.exec(path)?.[1];
    if (!action) return json(res, 404, { error: "Introuvable." }), true;
    if (action === "acces" && req.method === "GET") {
      // Public : ce que la page doit proposer (bouton Discord, champ de clé) et la session en cours.
      return json(res, 200, { discord: !!d, cle: !!ctx.adminKey, session: sessionDe(req)?.nom ?? null }), true;
    }

    const get = req.method === "GET";
    const post = req.method === "POST";
    const session = sessionDe(req);
    let qui: string;
    if (session && !req.headers.authorization) {
      if (post && req.headers["x-magic-trims-admin"] !== "1") return json(res, 403, { error: "En-tête X-Magic-Trims-Admin manquant." }), true;
      if (action === "deconnexion" && post) {
        sessions.delete(cookies(req)[COOKIE_SESSION]!);
        res.writeHead(200, { ...securite, "Content-Type": "application/json; charset=utf-8", "Set-Cookie": cookie(req, COOKIE_SESSION, "", 0, "Strict") });
        res.end("{}");
        return true;
      }
      qui = session.nom;
    } else {
      if (!ctx.adminKey) {
        return json(res, d ? 401 : 403, { error: d ? "Connecte-toi avec Discord." : "Administration fermée : ni ADMIN_KEY ni connexion Discord ne sont réglées sur le serveur." }), true;
      }
      if (!req.headers.authorization && d) return json(res, 401, { error: "Connecte-toi avec Discord ou avec la clé." }), true;
      const ip = ctx.clientIp(req);
      const e = echecs.get(ip);
      if (e && now() - e.depuis > FENETRE_MS) echecs.delete(ip);
      if ((echecs.get(ip)?.n ?? 0) >= ESSAIS_MAX) return json(res, 429, { error: "Trop d'essais avec une clé fausse : réessaie dans 15 minutes." }), true;
      if (!constantTimeEqual(req.headers.authorization ?? "", `Bearer ${ctx.adminKey}`)) {
        const cur = echecs.get(ip) ?? { n: 0, depuis: now() };
        cur.n++;
        echecs.set(ip, cur);
        return json(res, 403, { error: "Clé d'administration absente ou fausse." }), true;
      }
      echecs.delete(ip);
      qui = "clé d'administration";
    }

    try {
      if (action === "etat" && get) return json(res, 200, { ...etat(), qui }), true;
      if (action === "traductions" && get) {
        return json(res, 200, ctx.traductions ? { disponible: true, ...ctx.traductions.etat() } : { disponible: false, langues: [] }), true;
      }
      if (action === "manquantes" && get) {
        if (!ctx.store) return json(res, 200, { total: 0, cartes: [] }), true;
        const params = new URL(req.url ?? "/", "http://x").searchParams;
        const lang = /^[a-z]{2,3}(-[a-zA-Z]{2,4})?$/.test(params.get("lang") ?? "") ? params.get("lang")! : "fr";
        const etatDemande = params.get("etat");
        const r = ctx.store.translations.listMissing(lang, {
          query: params.get("q") ?? "",
          status: etatDemande === "pending" || etatDemande === "none" ? etatDemande : "all",
          offset: Math.max(0, Math.floor(Number(params.get("decalage")) || 0)),
          limit: 100,
        });
        return json(res, 200, { lang, total: r.total, cartes: r.cards }), true;
      }
      if (action === "manuelles" && get) {
        if (!ctx.store) return json(res, 200, { lang: "fr", cartes: [] }), true;
        const lang = langueDe(new URL(req.url ?? "/", "http://x").searchParams.get("lang"));
        return json(res, 200, { lang, cartes: ctx.store.translations.listManual(lang) }), true;
      }
      if ((action === "saisir" || action === "retirer") && post) {
        if (!ctx.store) return json(res, 409, { error: "Pas de base de traductions sur ce serveur." }), true;
        const corps = await lireJson(req, 600_000);
        const lang = langueDe(typeof corps.lang === "string" ? corps.lang : null);
        const id = typeof corps.id === "string" ? corps.id : "";
        if (!ctx.store.translations.inCatalog(id)) return json(res, 404, { error: "Carte inconnue du catalogue." }), true;
        if (action === "retirer") {
          if (!ctx.store.translations.deleteManual(lang, id)) return json(res, 404, { error: "Pas de traduction manuelle pour cette carte." }), true;
          return json(res, 200, { ok: true }), true;
        }
        const vide = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
        const lien = vide(corps.imageUrl);
        if (lien?.startsWith("data:") && !imageValide(lien)) return json(res, 400, { error: "Image refusée : png, jpeg ou webp, 300 Ko au plus." }), true;
        const carte = { lang, name: vide(corps.name), typeLine: vide(corps.typeLine), oracleText: vide(corps.oracleText), ...(lien ? { image: { small: lien, normal: lien, large: lien } } : {}) };
        const propre = cleanTranslations(lang, { [id]: carte })?.cards[id];
        if (!propre) return json(res, 400, { error: "Le nom traduit est obligatoire (texte trop long ou invalide)." }), true;
        if (lien && !propre.image) return json(res, 400, { error: "Lien d'image refusé : il doit être en https et venir de " + HOTES_IMAGES.join(", ") + "." }), true;
        if (!ctx.store.translations.saveManual(lang, id, propre)) {
          return json(res, 409, { error: "Cette carte a déjà une traduction officielle ou d'un joueur : elle n'est pas remplacée." }), true;
        }
        return json(res, 200, { ok: true }), true;
      }
      if (action === "verifier" && post) {
        await ctx.miseAJour.verifier();
        return json(res, 200, { ...etat(), qui }), true;
      }
      if (action === "attendre" && post) {
        ctx.miseAJour.attendreFinParties("admin");
        return json(res, 200, { ...etat(), qui }), true;
      }
      if (action === "maintenant" && post) {
        ctx.miseAJour.maintenant();
        return json(res, 200, { ...etat(), qui }), true;
      }
      if (action === "annuler" && post) {
        ctx.miseAJour.annuler();
        return json(res, 200, { ...etat(), qui }), true;
      }
    } catch (err) {
      return json(res, 409, { error: (err as Error).message }), true;
    }
    return json(res, 405, { error: "Action ou méthode inconnue." }), true;
  };
}

const PAGE = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Magic Trims : administration du serveur</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 52rem; margin: 2rem auto; padding: 0 1rem; background: #16151a; color: #e8e6ef; }
  h1 { font-size: 1.4rem; } h2 { font-size: 1.1rem; margin-top: 0; }
  section { background: #221f29; border-radius: 8px; padding: 1rem 1.2rem; margin: 1rem 0; }
  a.bouton { display: inline-block; background: #5865f2; color: #fff; text-decoration: none; border-radius: 6px; padding: .55rem 1rem; }
  button { background: #6b4bd8; color: #fff; border: 0; border-radius: 6px; padding: .5rem .9rem; margin: .2rem .4rem .2rem 0; cursor: pointer; font-size: .95rem; }
  button.secondaire { background: #3a3545; } button.danger { background: #b03a3a; }
  button:disabled { opacity: .5; cursor: default; }
  input { padding: .45rem; border-radius: 6px; border: 1px solid #555; background: #111; color: #eee; width: 22rem; max-width: 100%; }
  table { border-collapse: collapse; width: 100%; } td, th { text-align: left; padding: .3rem .5rem; border-bottom: 1px solid #333; }
  .ok { color: #7bd88f; } .attention { color: #f0c05a; } .erreur { color: #ff7b7b; } .discret { color: #9a96a8; font-size: .9rem; }
  [hidden] { display: none !important; }
</style>
</head>
<body>
<h1>Magic Trims : administration du serveur</h1>
<section id="connexion">
  <p id="avec-discord" hidden><a class="bouton" href="/admin/connexion">Se connecter avec Discord</a></p>
  <div id="avec-cle" hidden>
    <p>Clé d'administration (<code>ADMIN_KEY</code> du conteneur) :</p>
    <input id="cle" type="password" autocomplete="current-password">
    <button id="entrer">Entrer</button>
  </div>
  <p id="aucun-acces" class="erreur" hidden>Administration fermée : règle ADMIN_KEY ou la connexion Discord sur le serveur (docs/serveur-maison.md).</p>
  <p id="erreur-connexion" class="erreur"></p>
</section>
<div id="tableau" hidden>
  <section>
    <h2>Version</h2>
    <p id="versions"></p>
    <p id="etat-maj"></p>
    <p id="message" class="discret"></p>
    <button id="verifier">Rechercher une mise à jour</button>
    <button id="attendre">Mettre à jour après les parties</button>
    <button id="annuler" class="secondaire">Annuler l'attente</button>
    <button id="maintenant" class="danger">Mettre à jour maintenant</button>
    <p class="discret" id="reglages"></p>
  </section>
  <section id="traductions">
    <h2>Traductions des cartes</h2>
    <p id="trad-etat" class="discret"></p>
    <p id="trad-precons" class="discret"></p>
    <table id="trad-langues" hidden><thead><tr><th>Langue</th><th>Traduites</th><th>Sans version</th><th>À chercher</th><th>Avancement</th></tr></thead><tbody></tbody></table>
    <p id="trad-erreur" class="erreur"></p>
    <h3 style="font-size:1rem">Cartes non traduites</h3>
    <p>
      <select id="manq-lang"></select>
      <select id="manq-etat"><option value="all">Toutes</option><option value="pending">Pas encore cherchées</option><option value="none">Sans version dans cette langue</option></select>
      <input id="manq-q" placeholder="Filtrer : nom, édition, numéro" style="width:16rem">
    </p>
    <p id="manq-resume" class="discret"></p>
    <table id="manq" hidden><thead><tr><th>Carte</th><th>Édition</th><th>N°</th><th>État</th><th>Origine</th><th></th></tr></thead><tbody></tbody></table>
    <button id="manq-prec" class="secondaire" hidden>Précédentes</button><button id="manq-suiv" class="secondaire" hidden>Suivantes</button>
    <h3 style="font-size:1rem">Traductions saisies à la main</h3>
    <p class="discret">Pour une carte sans version officielle (Scryfall) : « Saisir » sur une ligne de la liste ci-dessus. L'image est facultative (lien ou fichier ; un fichier est gardé par le serveur et envoyé aux joueurs avec la traduction) (carte générée : Discord, Imgur, Magic-Ville, smfcorp.net ou Scryfall). Elle est servie aux joueurs comme les autres traductions, et remplacée si Scryfall en publie une officielle.</p>
    <form id="saisie" hidden>
      <p id="saisie-carte"></p>
      <p><input id="saisie-nom" placeholder="Nom traduit (obligatoire)" style="width:24rem"></p>
      <p><input id="saisie-type" placeholder="Type traduit" style="width:24rem"></p>
      <p><textarea id="saisie-texte" rows="6" placeholder="Texte traduit" style="width:32rem"></textarea></p>
      <p><input id="saisie-image" placeholder="Lien de l'image de la carte (facultatif, https)" style="width:32rem"></p>
      <p><label class="discret">…ou une image enregistrée sur ton PC (png, jpeg ou webp, 300 Ko au plus) : <input id="saisie-fichier" type="file" accept="image/png,image/jpeg,image/webp"></label></p>
      <p><button type="submit" id="saisie-ok">Enregistrer</button> <button type="button" id="saisie-annuler" class="secondaire">Annuler</button> <span id="saisie-erreur" class="erreur"></span></p>
    </form>
    <p id="manuel-resume" class="discret"></p>
    <table id="manuel" hidden><thead><tr><th>Carte</th><th>Édition</th><th>N°</th><th>Traduction</th><th></th></tr></thead><tbody></tbody></table>
  </section>
  <section>
    <h2>Tables</h2>
    <p id="aucune-table" class="discret">Aucune table ouverte.</p>
    <table id="tables" hidden><thead><tr><th>Groupe</th><th>Créateur</th><th>Joueurs</th><th>État</th><th>Ouverte</th></tr></thead><tbody></tbody></table>
  </section>
  <p class="discret"><span id="qui"></span> <button id="sortir" class="secondaire">Se déconnecter</button></p>
</div>
<script src="/admin/admin.js"></script>
</body>
</html>
`;

const SCRIPT = `"use strict";
const $ = (id) => document.getElementById(id);
let cle = sessionStorage.getItem("magic-trims-admin") || "";
let session = false;

const heure = (ms) => ms ? new Date(ms).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "jamais";
function texte(el, t, classe) { el.textContent = t; el.className = classe || ""; }

async function appel(methode, action, corps) {
  // Par la clé (en-tête) ou par la session Discord (cookie + en-tête exigé pour les actions).
  const entetes = cle ? { Authorization: "Bearer " + cle } : { "X-Magic-Trims-Admin": "1" };
  if (corps) entetes["Content-Type"] = "application/json";
  const r = await fetch("/admin/api/" + action, { method: methode, headers: entetes, body: corps ? JSON.stringify(corps) : undefined });
  let rep = null;
  try { rep = await r.json(); } catch {}
  if (!r.ok) throw Object.assign(new Error((rep && rep.error) || ("Réponse " + r.status)), { status: r.status });
  return rep;
}

function afficher(e) {
  const m = e.miseAJour;
  texte($("qui"), "Connecté : " + e.qui + ".", "discret");
  texte($("versions"), "En ligne : " + m.versionActuelle + " (moteur " + e.engine + ", protocole " + e.protocol + ", démarré il y a " + Math.round(e.uptimeS / 60) + " min). Dernière version publiée : " + (m.versionDisponible || "inconnue") + ".");
  let t, c = "ok";
  if (m.lancee) { t = "Mise à jour lancée " + heure(m.lancee.le) + " : Watchtower tire l'image puis redémarre le serveur. La page se reconnectera seule."; c = "attention"; }
  else if (m.attente) { t = "Mise à jour en attente depuis " + heure(m.attente.depuis) + " (" + (m.attente.origine === "auto" ? "automatique" : "demandée ici") + ") : plus de nouvelle table, " + m.partiesEnCours + " partie(s) en cours à attendre."; c = "attention"; }
  else if (m.nouvelle) { t = "Nouvelle version disponible."; c = "attention"; }
  else if (m.erreurVerification) { t = "Recherche impossible : " + m.erreurVerification; c = "erreur"; }
  else if (m.versionDisponible) t = "Le serveur est à jour.";
  else t = "Pas encore de recherche.";
  if (m.derniereErreur) { t += " Dernier échec : " + m.derniereErreur; c = "erreur"; }
  texte($("etat-maj"), t, c);
  $("attendre").disabled = !m.declencheur || !!m.attente || !!m.lancee;
  $("maintenant").disabled = !m.declencheur || !!m.lancee;
  $("annuler").hidden = !m.attente || !!m.lancee;
  $("verifier").disabled = !m.source;
  texte($("reglages"), "Recherche " + (m.source ? (m.intervalleMin ? "toutes les " + m.intervalleMin + " min" : "seulement à la main") + ", dernière " + heure(m.verifieeLe) : "désactivée (registre non configuré)") + ". Mise à jour automatique après les parties : " + (m.auto ? "oui" : "non") + ". Watchtower : " + (m.declencheur ? "configuré" : "non configuré (boutons de mise à jour inactifs)") + ".", "discret");
  const corps = $("tables").querySelector("tbody");
  corps.replaceChildren();
  for (const tb of e.tables) {
    const tr = document.createElement("tr");
    const etat = tb.finie ? "finie" : tb.commencee ? "partie en cours" : tb.connexions ? "salon (" + tb.connexions + " connecté(s))" : "salon vide";
    for (const v of [tb.groupe, tb.createur, tb.joueurs.map((j) => j.nom + (j.connecte ? "" : " (absent)")).join(", ") || "personne", etat, heure(tb.ouverteLe)]) {
      const td = document.createElement("td"); td.textContent = v; tr.appendChild(td);
    }
    corps.appendChild(tr);
  }
  $("tables").hidden = e.tables.length === 0;
  $("aucune-table").hidden = e.tables.length > 0;
}

const PAGE_MANQ = 100;
let decalage = 0;
let langueManq = "";
const NOMS_ETAT = { pending: "pas encore cherchée", none: "sans version dans cette langue" };
const NOMS_ORIGINE = { precon: "préconstruit", deck: "deck" };

function afficherTraductions(t) {
  const corps = $("trad-langues").querySelector("tbody");
  corps.replaceChildren();
  if (!t.disponible) {
    texte($("trad-etat"), "La tâche de fond des traductions n'est pas lancée sur ce serveur.", "attention");
    texte($("trad-precons"), "");
    $("trad-langues").hidden = true;
    return;
  }
  let etat = "En cours : la tâche cherche les traductions chez Scryfall.", c = "ok";
  if (t.derniereErreur) { etat = "Scryfall n'a pas répondu (" + t.echecsDeSuite + " échec(s) de suite), nouvel essai " + heure(t.prochainEssaiLe) + "."; c = "attention"; }
  else if (t.enRepos) etat = "Au repos : rien à chercher pour l'instant" + (t.prochainEssaiLe ? " (prochain passage " + heure(t.prochainEssaiLe) + ")" : "") + ".";
  else if (!t.actif) { etat = "Arrêtée."; c = "erreur"; }
  texte($("trad-etat"), etat + " Dernier lot : " + heure(t.dernierLotLe) + ".", c);
  texte($("trad-erreur"), t.derniereErreur ? "Dernière erreur : " + t.derniereErreur.message : "", "erreur");
  texte($("trad-precons"), t.precons ? "Préconstruits ajoutés au catalogue : " + t.precons.faits + " / " + t.precons.total + "." : "", "discret");
  for (const l of t.langues) {
    const tr = document.createElement("tr");
    tr.dataset.langue = l.langue;
    const fait = l.catalog ? Math.round(((l.translated + l.none) / l.catalog) * 100) : 100;
    for (const v of [l.langue, l.translated + " / " + l.catalog, String(l.none), String(l.pending), fait + " %"]) {
      const td = document.createElement("td"); td.textContent = v; tr.appendChild(td);
    }
    corps.appendChild(tr);
  }
  $("trad-langues").hidden = t.langues.length === 0;
  const choix = $("manq-lang");
  const langues = t.langues.map((l) => l.langue);
  if (langues.join() !== Array.from(choix.options).map((o) => o.value).join()) {
    choix.replaceChildren(...langues.map((l) => { const o = document.createElement("option"); o.value = l; o.textContent = l; return o; }));
    if (langues.includes(langueManq)) choix.value = langueManq;
  }
}

async function rafraichirManquantes() {
  const lang = $("manq-lang").value;
  if (!lang) { $("manq").hidden = true; texte($("manq-resume"), "Aucune langue suivie.", "discret"); return; }
  if (lang !== langueManq) { langueManq = lang; decalage = 0; }
  const url = "manquantes?lang=" + encodeURIComponent(lang) + "&etat=" + $("manq-etat").value + "&q=" + encodeURIComponent($("manq-q").value) + "&decalage=" + decalage;
  try {
    const r = await appel("GET", url);
    const corps = $("manq").querySelector("tbody");
    corps.replaceChildren();
    for (const k of r.cartes) {
      const tr = document.createElement("tr");
      for (const v of [k.name || "(nom inconnu)", k.set, k.collectorNumber, NOMS_ETAT[k.status] + (k.checkedAt ? " (vérifiée " + heure(k.checkedAt) + ")" : ""), NOMS_ORIGINE[k.source] || k.source]) {
        const td = document.createElement("td"); td.textContent = v; tr.appendChild(td);
      }
      const act = document.createElement("td");
      const b = document.createElement("button");
      b.className = "secondaire"; b.textContent = "Saisir"; b.dataset.id = k.id;
      b.addEventListener("click", () => ouvrirSaisie(k.id, k.name, k.set, k.collectorNumber, null));
      act.appendChild(b); tr.appendChild(act);
      corps.appendChild(tr);
    }
    $("manq").hidden = r.cartes.length === 0;
    texte($("manq-resume"), r.total === 0 ? "Aucune carte non traduite pour ce filtre." : r.total + " carte(s) non traduite(s)" + (r.total > r.cartes.length ? ", " + (decalage + 1) + " à " + (decalage + r.cartes.length) + " affichées" : "") + ".", "discret");
    $("manq-prec").hidden = decalage === 0;
    $("manq-suiv").hidden = decalage + PAGE_MANQ >= r.total;
  } catch (err) {
    texte($("manq-resume"), err.message, "erreur");
  }
}

let carteSaisie = null;
let imageGardee = "";
function ouvrirSaisie(id, nom, edition, numero, carte) {
  carteSaisie = id;
  texte($("saisie-carte"), "Carte : " + (nom || id) + " (" + edition + " " + numero + "), langue " + langueManq + ".", "");
  $("saisie-nom").value = carte ? carte.name : "";
  $("saisie-type").value = (carte && carte.typeLine) || "";
  $("saisie-texte").value = (carte && carte.oracleText) || "";
  const img = carte && carte.image && carte.image.normal;
  $("saisie-image").value = img && !img.startsWith("data:") ? img : "";
  $("saisie-fichier").value = ""; imageGardee = img && img.startsWith("data:") ? img : "";
  texte($("saisie-erreur"), "", "erreur");
  $("saisie").hidden = false;
  $("saisie-nom").focus();
}

async function rafraichirManuelles() {
  const lang = $("manq-lang").value;
  if (!lang) return;
  try {
    const r = await appel("GET", "manuelles?lang=" + encodeURIComponent(lang));
    const corps = $("manuel").querySelector("tbody");
    corps.replaceChildren();
    for (const k of r.cartes) {
      const tr = document.createElement("tr");
      tr.dataset.id = k.id;
      for (const v of [k.name || k.id, k.set, k.collectorNumber, k.card.name + (k.card.typeLine ? " — " + k.card.typeLine : "")]) {
        const td = document.createElement("td"); td.textContent = v; tr.appendChild(td);
      }
      const act = document.createElement("td");
      const m = document.createElement("button");
      m.className = "secondaire"; m.textContent = "Modifier";
      m.addEventListener("click", () => ouvrirSaisie(k.id, k.name, k.set, k.collectorNumber, k.card));
      const s = document.createElement("button");
      s.className = "danger"; s.textContent = "Supprimer";
      s.addEventListener("click", async () => {
        if (!confirm("Supprimer la traduction manuelle de " + (k.name || k.id) + " ?")) return;
        try { await appel("POST", "retirer", { lang, id: k.id }); } catch (err) { texte($("manuel-resume"), err.message, "erreur"); }
        await rafraichirManuelles(); await rafraichirManquantes();
      });
      act.append(m, " ", s); tr.appendChild(act);
      corps.appendChild(tr);
    }
    $("manuel").hidden = r.cartes.length === 0;
    texte($("manuel-resume"), r.cartes.length === 0 ? "Aucune traduction saisie à la main pour cette langue." : r.cartes.length + " traduction(s) saisie(s) à la main.", "discret");
  } catch (err) {
    texte($("manuel-resume"), err.message, "erreur");
  }
}

async function rafraichir() {
  try {
    afficher(await appel("GET", "etat"));
    try { afficherTraductions(await appel("GET", "traductions")); await rafraichirManquantes(); if ($("saisie").hidden) await rafraichirManuelles(); } catch {}
    $("connexion").hidden = true; $("tableau").hidden = false;
    texte($("message"), "", "discret");
  } catch (err) {
    if (err.status === 401 || err.status === 403 || err.status === 429) { montrerConnexion(err.status === 401 ? "" : err.message); return; }
    texte($("message"), "Serveur injoignable (" + err.message + ") : redémarrage en cours ? Nouvel essai dans quelques secondes.", "attention");
  }
}

async function agir(action, confirmation) {
  if (confirmation && !confirm(confirmation)) return;
  try { afficher(await appel("POST", action)); texte($("message"), "", "discret"); }
  catch (err) { texte($("message"), err.message, "erreur"); }
}

function montrerConnexion(raison) {
  cle = ""; session = false; sessionStorage.removeItem("magic-trims-admin");
  $("connexion").hidden = false; $("tableau").hidden = true;
  texte($("erreur-connexion"), raison || "", "erreur");
}

async function sortir() {
  if (session) await fetch("/admin/api/deconnexion", { method: "POST", headers: { "X-Magic-Trims-Admin": "1" } }).catch(() => {});
  montrerConnexion("");
}

async function demarrer() {
  try {
    const acces = await (await fetch("/admin/api/acces")).json();
    $("avec-discord").hidden = !acces.discord;
    $("avec-cle").hidden = !acces.cle;
    $("aucun-acces").hidden = acces.discord || acces.cle;
    session = !!acces.session;
  } catch {}
  if (session || cle) await rafraichir();
}

$("entrer").addEventListener("click", () => { cle = $("cle").value.trim(); sessionStorage.setItem("magic-trims-admin", cle); void rafraichir(); });
$("cle").addEventListener("keydown", (e) => { if (e.key === "Enter") $("entrer").click(); });
$("verifier").addEventListener("click", () => void agir("verifier"));
$("attendre").addEventListener("click", () => void agir("attendre"));
$("annuler").addEventListener("click", () => void agir("annuler"));
$("maintenant").addEventListener("click", () => void agir("maintenant", "Mettre à jour tout de suite ? Les parties en cours sont coupées. Elles sont sauvegardées et reprennent après le redémarrage, sauf si la nouvelle version change le moteur de règles : elles sont alors perdues."));
$("sortir").addEventListener("click", () => void sortir());
for (const id of ["manq-lang", "manq-etat"]) $(id).addEventListener("change", () => { decalage = 0; void rafraichirManquantes(); });
let minuterie = 0;
$("manq-q").addEventListener("input", () => { clearTimeout(minuterie); minuterie = setTimeout(() => { decalage = 0; void rafraichirManquantes(); }, 300); });
$("saisie").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const f = $("saisie-fichier").files[0];
    if (f && f.size > 300000) throw new Error("Image trop grosse (300 Ko au plus).");
    const imageChoisie = f ? await new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ko(new Error("Image illisible.")); r.readAsDataURL(f); }) : "";
    await appel("POST", "saisir", { lang: langueManq, id: carteSaisie, name: $("saisie-nom").value, typeLine: $("saisie-type").value, oracleText: $("saisie-texte").value, imageUrl: imageChoisie || $("saisie-image").value || imageGardee });
    $("saisie").hidden = true;
    await rafraichirManquantes(); await rafraichirManuelles();
  } catch (err) { texte($("saisie-erreur"), err.message, "erreur"); }
});
$("saisie-annuler").addEventListener("click", () => { $("saisie").hidden = true; });
$("manq-prec").addEventListener("click", () => { decalage = Math.max(0, decalage - PAGE_MANQ); void rafraichirManquantes(); });
$("manq-suiv").addEventListener("click", () => { decalage += PAGE_MANQ; void rafraichirManquantes(); });
void demarrer();
setInterval(() => { if (cle || session) void rafraichir(); }, 5000);
`;
