import type { IncomingMessage, ServerResponse } from "node:http";
import { constantTimeEqual } from "@magic-trims/central";
import type { MiseAJour } from "./mise-a-jour.js";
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
 *
 * La clé est envoyée dans l'en-tête `Authorization` (jamais dans l'adresse, lue par les journaux de BunkerWeb) ;
 * la page la garde dans `sessionStorage`. Trop d'essais faux depuis une adresse : 429 pendant 15 minutes.
 */

export interface AdminContexte {
  adminKey?: string | undefined;
  miseAJour: MiseAJour;
  tables: () => TableInfo[];
  groupName: (id: string) => string;
  sante: () => Record<string, unknown>;
  clientIp: (req: IncomingMessage) => string;
  now?: () => number;
}

const ESSAIS_MAX = 10;
const FENETRE_MS = 15 * 60_000;

export function createAdmin(ctx: AdminContexte) {
  const now = ctx.now ?? Date.now;
  const echecs = new Map<string, { n: number; depuis: number }>();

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
    const action = /^\/admin\/api\/([a-z]+)$/.exec(path)?.[1];
    if (!action) return json(res, 404, { error: "Introuvable." }), true;

    if (!ctx.adminKey) return json(res, 403, { error: "Administration fermée : ADMIN_KEY n'est pas réglée sur le serveur." }), true;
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

    const get = req.method === "GET";
    const post = req.method === "POST";
    try {
      if (action === "etat" && get) return json(res, 200, etat()), true;
      if (action === "verifier" && post) {
        await ctx.miseAJour.verifier();
        return json(res, 200, etat()), true;
      }
      if (action === "attendre" && post) {
        ctx.miseAJour.attendreFinParties("admin");
        return json(res, 200, etat()), true;
      }
      if (action === "maintenant" && post) {
        ctx.miseAJour.maintenant();
        return json(res, 200, etat()), true;
      }
      if (action === "annuler" && post) {
        ctx.miseAJour.annuler();
        return json(res, 200, etat()), true;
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
  <p>Clé d'administration (<code>ADMIN_KEY</code> du conteneur) :</p>
  <input id="cle" type="password" autocomplete="current-password">
  <button id="entrer">Entrer</button>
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
  <section>
    <h2>Tables</h2>
    <p id="aucune-table" class="discret">Aucune table ouverte.</p>
    <table id="tables" hidden><thead><tr><th>Groupe</th><th>Créateur</th><th>Joueurs</th><th>État</th><th>Ouverte</th></tr></thead><tbody></tbody></table>
  </section>
  <p class="discret"><button id="sortir" class="secondaire">Oublier la clé</button></p>
</div>
<script src="/admin/admin.js"></script>
</body>
</html>
`;

const SCRIPT = `"use strict";
const $ = (id) => document.getElementById(id);
let cle = sessionStorage.getItem("magic-trims-admin") || "";
let minuterie = null;

const heure = (ms) => ms ? new Date(ms).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "jamais";
function texte(el, t, classe) { el.textContent = t; el.className = classe || ""; }

async function appel(methode, action) {
  const r = await fetch("/admin/api/" + action, { method: methode, headers: { Authorization: "Bearer " + cle } });
  let corps = null;
  try { corps = await r.json(); } catch {}
  if (!r.ok) throw Object.assign(new Error((corps && corps.error) || ("Réponse " + r.status)), { status: r.status });
  return corps;
}

function afficher(e) {
  const m = e.miseAJour;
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

async function rafraichir() {
  try {
    afficher(await appel("GET", "etat"));
    $("connexion").hidden = true; $("tableau").hidden = false;
    texte($("message"), "", "discret");
  } catch (err) {
    if (err.status === 403 || err.status === 429) { sortir(err.message); return; }
    texte($("message"), "Serveur injoignable (" + err.message + ") : redémarrage en cours ? Nouvel essai dans quelques secondes.", "attention");
  }
}

async function agir(action, confirmation) {
  if (confirmation && !confirm(confirmation)) return;
  try { afficher(await appel("POST", action)); texte($("message"), "", "discret"); }
  catch (err) { texte($("message"), err.message, "erreur"); }
}

function sortir(raison) {
  cle = ""; sessionStorage.removeItem("magic-trims-admin");
  $("connexion").hidden = false; $("tableau").hidden = true;
  texte($("erreur-connexion"), raison || "", "erreur");
}

$("entrer").addEventListener("click", () => { cle = $("cle").value.trim(); sessionStorage.setItem("magic-trims-admin", cle); void rafraichir(); });
$("cle").addEventListener("keydown", (e) => { if (e.key === "Enter") $("entrer").click(); });
$("verifier").addEventListener("click", () => void agir("verifier"));
$("attendre").addEventListener("click", () => void agir("attendre"));
$("annuler").addEventListener("click", () => void agir("annuler"));
$("maintenant").addEventListener("click", () => void agir("maintenant", "Mettre à jour tout de suite ? Les parties en cours sont coupées. Elles sont sauvegardées et reprennent après le redémarrage, sauf si la nouvelle version change le moteur de règles : elles sont alors perdues."));
$("sortir").addEventListener("click", () => sortir(""));
if (cle) void rafraichir();
minuterie = setInterval(() => { if (cle) void rafraichir(); }, 5000);
`;
