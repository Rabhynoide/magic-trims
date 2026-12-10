// Vérifie l'entrée aux tables du serveur maison Magic Trims (lot 2 des parties en ligne), de bout en bout,
// à travers BunkerWeb : connexion Discord, ouverture d'une table, entrée refusée sans jeton, entrée avec le
// jeton du groupe sous son nom du groupe. Aucun secret à fournir : le script se connecte avec Discord comme
// l'appli (un lien à ouvrir dans le navigateur), puis retire l'appareil « Vérification des tables » qu'il a créé.
//
//   node scripts/serveur/verifier-tables.mjs https://mtg.exemple.org [--groupe "Nom du groupe"]
//
// Node 22 ou plus (fetch et WebSocket intégrés). Si tu n'as pas encore de table ouverte, le script en ouvre
// une : le salon Discord des annonces reçoit alors « … ouvre une table en ligne ». La table vide se ferme
// seule au bout de 30 minutes.

import { api as appel, bilan, connexionDiscord, ko, ok, retirerAppareil, sante as verifierSante } from "./commun.mjs";

const args = process.argv.slice(2);
const base = new URL(args.find((a) => !a.startsWith("--")) ?? "");
const groupeVoulu = args.includes("--groupe") ? args[args.indexOf("--groupe") + 1] : undefined;
const api = (method, path, options) => appel(base, method, path, options);
const APPAREIL = "Vérification des tables";

/** Ouvre le WebSocket de la table, envoie la présentation et rend les messages reçus (au plus 5 s). */
function entrer(tableId, hello) {
  return new Promise((resolve) => {
    const url = `${base.origin.replace(/^http/, "ws")}/tables/${tableId}`;
    const ws = new WebSocket(url);
    const recus = [];
    const fin = (raison) => {
      clearTimeout(timer);
      try {
        ws.close();
      } catch {}
      resolve({ recus, raison });
    };
    const timer = setTimeout(() => fin("délai"), 5_000);
    ws.onopen = () => ws.send(JSON.stringify(hello));
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        recus.push(msg);
        if (msg.type === "lobby" || (msg.type === "error" && msg.fatal)) fin("réponse");
      } catch {}
    };
    ws.onerror = () => {};
    ws.onclose = (ev) => fin(`fermé (${ev.code})`);
  });
}

console.log(`Vérification des tables de ${base.origin}\n`);

const { protocol } = await verifierSante(base);

// 1. Connexion Discord, comme l'appli.
const { token, deviceId, member } = await connexionDiscord(base, APPAREIL, groupeVoulu);

try {
  // 2. Liste et ouverture d'une table.
  const liste = await api("GET", "/api/tables", { token });
  if (liste.status === 200) ok(`Liste des tables : ${liste.json.tables.length}/${liste.json.max} ouverte(s) pour le groupe`);
  else ko(`Liste des tables : réponse ${liste.status}`);
  const ouverte = await api("POST", "/api/tables", { token });
  if (ouverte.status !== 200 && ouverte.status !== 201) {
    ko(`Ouverture d'une table : réponse ${ouverte.status} ${ouverte.json?.error ?? ""}`);
  } else {
    const id = ouverte.json.id;
    ok(ouverte.json.existing ? `Ta table déjà ouverte est rendue (${id.slice(0, 4)}…)` : `Table ouverte (${id.slice(0, 4)}…), message Discord envoyé si le webhook est réglé`);

    // 3. Sans jeton : refusé.
    const sans = await entrer(id, { type: "hello", protocol, name: "Intrus" });
    const refus = sans.recus.find((m) => m.type === "error" && m.fatal);
    if (refus && /Discord/.test(refus.message)) ok("Entrée sans jeton du groupe refusée");
    else ko(`Entrée sans jeton : ${refus ? refus.message : `pas de refus (${sans.raison})`}`);

    // 4. Avec le jeton : assis sous son nom du groupe, hôte de sa table.
    const avec = await entrer(id, { type: "hello", protocol, name: "Nom ignoré", auth: token });
    const bienvenue = avec.recus.find((m) => m.type === "welcome");
    const salon = avec.recus.find((m) => m.type === "lobby");
    const erreur = avec.recus.find((m) => m.type === "error");
    const moi = salon?.lobby.players.find((p) => p.id === bienvenue?.playerId);
    if (bienvenue && moi?.name === member.name) ok(`Entrée avec le jeton : assis sous le nom « ${moi.name} »${bienvenue.isHost ? ", hôte de la table" : ""}`);
    else ko(`Entrée avec le jeton : ${erreur ? erreur.message : `pas d'accueil (${avec.raison})`}`);
  }
} finally {
  // L'appareil créé pour la vérification est retiré du compte.
  await retirerAppareil(base, token, deviceId, APPAREIL);
}

bilan();
