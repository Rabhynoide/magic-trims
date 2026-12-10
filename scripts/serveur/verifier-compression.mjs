// Vérifie la compression WebSocket (permessage-deflate) du serveur maison Magic Trims en conditions réelles,
// à travers BunkerWeb (lot 4 des parties en ligne) : l'extension est-elle négociée de bout en bout, et que
// gagne-t-on sur les octets réellement reçus ? Même connexion Discord que verifier-tables.mjs (un lien à
// ouvrir dans le navigateur) ; le script retire ensuite l'appareil « Vérification de la compression ».
//
//   npm ci   (une fois, dans le dépôt : le script utilise le paquet `ws`)
//   node scripts/serveur/verifier-compression.mjs https://mtg.exemple.org [--groupe "Nom du groupe"]
//
// Il ouvre ta table (ou reprend celle qui existe), s'y assoit et compare les octets lus sur la connexion
// (compressés) à la taille des messages du salon une fois décompressés. Une deuxième connexion qui refuse la
// compression montre le même contenu sans elle. La table vide se ferme
// seule au bout de 30 minutes. Si l'extension n'est pas négociée, regarde BunkerWeb (en-tête
// `Sec-WebSocket-Extensions` : le proxy ne doit pas le retirer ; voir docs/serveur-maison.md).

import { createRequire } from "node:module";
import { api as appel, bilan, connexionDiscord, ko, ok, retirerAppareil, sante as verifierSante } from "./commun.mjs";

const require = createRequire(new URL("../../packages/serveur/package.json", import.meta.url));
const { WebSocket } = require("ws");

const args = process.argv.slice(2);
const base = new URL(args.find((a) => !a.startsWith("--")) ?? "");
const groupeVoulu = args.includes("--groupe") ? args[args.indexOf("--groupe") + 1] : undefined;
const api = (method, path, options) => appel(base, method, path, options);
const APPAREIL = "Vérification de la compression";

/** Se connecte à la table avec ou sans compression ; rend l'extension négociée et les octets (réseau / décompressés). */
function mesurer(tableId, { protocol, token, compression }) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`${base.origin.replace(/^http/, "ws")}/tables/${tableId}`, { perMessageDeflate: compression });
    let decompresses = 0;
    let messages = 0;
    let extension = "";
    const fin = (raison) => {
      clearTimeout(timer);
      const reseau = ws._socket?.bytesRead ?? 0;
      try {
        ws.close();
      } catch {}
      resolve({ extension, reseau, decompresses, messages, raison });
    };
    const timer = setTimeout(() => fin("délai"), 8_000);
    ws.on("upgrade", (res) => {
      extension = String(res.headers["sec-websocket-extensions"] ?? "");
    });
    ws.on("open", () => ws.send(JSON.stringify({ type: "hello", protocol, name: "Vérification", auth: token })));
    let calme;
    ws.on("message", (data) => {
      decompresses += data.length;
      messages++;
      clearTimeout(calme);
      calme = setTimeout(() => fin("fin"), 1_500);
    });
    ws.on("close", () => fin("fermé"));
    ws.on("error", () => fin("erreur"));
  });
}

console.log(`Vérification de la compression WebSocket de ${base.origin}\n`);
const { protocol } = await verifierSante(base);
const { token, deviceId } = await connexionDiscord(base, APPAREIL, groupeVoulu);

try {
  const ouverte = await api("POST", "/api/tables", { token });
  if (ouverte.status !== 200 && ouverte.status !== 201) {
    ko(`Ouverture d'une table : réponse ${ouverte.status} ${ouverte.json?.error ?? ""}`);
  } else {
    const id = ouverte.json.id;
    const avec = await mesurer(id, { protocol, token, compression: true });
    if (/permessage-deflate/.test(avec.extension)) ok(`Compression négociée de bout en bout (« ${avec.extension} »)`);
    else ko(`Compression non négociée (en-tête : « ${avec.extension || "absent"} »). BunkerWeb retire-t-il Sec-WebSocket-Extensions ?`);
    const sans = await mesurer(id, { protocol, token, compression: false });
    if (sans.extension === "") ok("Connexion sans compression acceptée (appli ou client qui la refuse)");
    else ko(`Compression imposée malgré le refus du client (« ${sans.extension} »)`);
    if (avec.messages > 0 && avec.decompresses > 0) {
      console.log(
        `  INFO    ${avec.messages} message(s) du salon : ${avec.decompresses} octets une fois décompressés, ` +
          `${avec.reseau} octets lus sur le réseau avec compression (prise de contact HTTP comprise), ${sans.reseau} sans.`,
      );
      console.log("  INFO    Le salon est petit : le gain se voit surtout en partie (≈ 9 % de la taille, mesure du lot 0).");
    } else ko("Aucun message reçu de la table");
  }
} finally {
  await retirerAppareil(base, token, deviceId, APPAREIL);
}

bilan();
