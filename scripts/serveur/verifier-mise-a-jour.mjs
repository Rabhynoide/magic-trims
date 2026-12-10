// Vérifie les mises à jour du serveur maison Magic Trims (lot 6 des parties en ligne) à travers BunkerWeb :
// page d'administration servie, clé acceptée, recherche de version sur le registre GHCR, Watchtower configuré.
// Aucun module à installer (Node 22 ou plus suffit).
//
//   node scripts/serveur/verifier-mise-a-jour.mjs https://mtg.exemple.org --cle <ADMIN_KEY>
//   (ou la clé dans la variable MAGIC_TRIMS_ADMIN_KEY)
//
// Avec --mettre-a-jour, le script demande en plus « Mettre à jour après les parties » et attend que le serveur
// redémarre (10 minutes au plus) : c'est l'essai de bout en bout de la chaîne serveur → Watchtower → nouvelle
// image. Le serveur doit alors être en retard d'une version (sinon Watchtower ne trouve rien à tirer).

import { api as appel, bilan, ko, ok, sante as verifierSante } from "./commun.mjs";

const args = process.argv.slice(2);
const option = (nom) => (args.includes(nom) ? args[args.indexOf(nom) + 1] : undefined);
const base = new URL(args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--cle") ?? "");
const cle = option("--cle") ?? process.env.MAGIC_TRIMS_ADMIN_KEY;
const api = (method, path, options) => appel(base, method, path, options);
const admin = (method, action) => api(method, `/admin/api/${action}`, { token: cle });

if (!cle) {
  console.log("Indique la clé d'administration : --cle <ADMIN_KEY> (ou MAGIC_TRIMS_ADMIN_KEY).");
  process.exit(2);
}

console.log(`Vérification des mises à jour de ${base.origin}\n`);
const sante = await verifierSante(base);
if (sante.miseAJour === undefined) {
  ko("Santé : pas de champ « miseAJour » : l'image en place est d'avant le lot 6. Tire la dernière image dans Portainer, puis relance.");
  bilan();
}
ok(`Santé : mise à jour « ${sante.miseAJour} »`);

// La page elle-même (et pas une page de BunkerWeb).
const page = await fetch(new URL("/admin", base), { headers: { "User-Agent": "MagicTrims-verification" }, signal: AbortSignal.timeout(15_000) });
const html = await page.text();
if (page.status === 200 && html.includes("Magic Trims : administration du serveur")) ok("Page /admin servie");
else ko(`Page /admin : réponse ${page.status}${page.status === 403 ? " (bloquée par BunkerWeb ? voir docs/serveur-maison.md)" : ""}`);
const script = await fetch(new URL("/admin/admin.js", base), { signal: AbortSignal.timeout(15_000) });
if (script.status === 200) ok("Script de la page servi");
else ko(`Script /admin/admin.js : réponse ${script.status}`);

// Clé fausse refusée, bonne clé acceptée.
const faux = await api("GET", "/admin/api/etat", { token: "cle-fausse-pour-verification" });
if (faux.status === 403) ok("Clé fausse refusée (403)");
else ko(`Clé fausse : réponse ${faux.status} au lieu de 403`);
const etat = await admin("GET", "etat");
if (etat.status !== 200) {
  ko(`Clé d'administration : réponse ${etat.status}${etat.json?.error ? ` (${etat.json.error})` : ""}`);
  bilan();
}
ok("Clé d'administration acceptée");
const m = etat.json.miseAJour;
console.log(`          version en ligne ${m.versionActuelle}, moteur ${etat.json.engine}, ${etat.json.tables.length} table(s)`);
if (m.declencheur) ok(`Watchtower configuré ; mise à jour ${m.auto ? "automatique après les parties" : "seulement à la main"}`);
else ko("Watchtower non configuré : MAGIC_TRIMS_WATCHTOWER_URL et MAGIC_TRIMS_WATCHTOWER_JETON manquent (docs/serveur-maison.md).");

// Recherche sur le registre.
if (!m.source) ko("Recherche de version coupée (MAGIC_TRIMS_MAJ_RECHERCHE=non).");
else {
  const verif = await admin("POST", "verifier");
  const v = verif.json?.miseAJour;
  if (verif.status !== 200 || !v) ko(`Recherche : réponse ${verif.status}`);
  else if (v.erreurVerification) ko(`Recherche impossible : ${v.erreurVerification}`);
  else ok(`Registre lu : dernière version publiée ${v.versionDisponible}${v.nouvelle ? " (plus récente que celle en ligne)" : " (le serveur est à jour)"}`);
  if (v?.derniereErreur) ko(`Dernière mise à jour en échec : ${v.derniereErreur}`);
}

if (args.includes("--mettre-a-jour")) {
  const avant = sante;
  const r = await admin("POST", "attendre");
  if (r.status !== 200) {
    ko(`Mettre à jour après les parties : réponse ${r.status}${r.json?.error ? ` (${r.json.error})` : ""}`);
    bilan();
  }
  const parties = r.json.miseAJour.partiesEnCours;
  console.log(`\n  Mise à jour demandée${parties ? ` : elle attend la fin de ${parties} partie(s)` : ""}. Attente du redémarrage (10 min au plus)…`);
  const fin = Date.now() + 10 * 60_000;
  let apres = null;
  let erreur = null;
  while (Date.now() < fin && !apres) {
    await new Promise((res) => setTimeout(res, 5_000));
    try {
      const s = await api("GET", "/sante");
      if (s.status === 200 && s.json?.ok && s.json.uptimeS < avant.uptimeS) apres = s.json;
      const e = await admin("GET", "etat").catch(() => null);
      if (e?.json?.miseAJour?.derniereErreur) erreur = e.json.miseAJour.derniereErreur;
      if (erreur) break;
    } catch {
      // Serveur en cours de redémarrage.
    }
  }
  if (apres) ok(`Serveur redémarré : version ${avant.version} → ${apres.version}, moteur ${avant.engine} → ${apres.engine}`);
  else if (erreur) ko(`Mise à jour non faite : ${erreur}`);
  else ko("Pas de redémarrage en 10 minutes (parties encore en cours ? voir la page /admin et les journaux de Watchtower).");
}

bilan();
