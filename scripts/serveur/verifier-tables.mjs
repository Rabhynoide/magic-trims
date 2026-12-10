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

const args = process.argv.slice(2);
const base = new URL(args.find((a) => !a.startsWith("--")) ?? "");
const groupeVoulu = args.includes("--groupe") ? args[args.indexOf("--groupe") + 1] : undefined;
let echecs = 0;
const ok = (msg) => console.log(`  OK      ${msg}`);
const ko = (msg) => {
  echecs++;
  console.log(`  ÉCHEC   ${msg}`);
};

async function api(method, path, { token, body } = {}) {
  const res = await fetch(new URL(path, base), {
    method,
    headers: {
      "User-Agent": "MagicTrims-verification",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json };
}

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

const sante = await api("GET", "/sante");
if (sante.status !== 200 || !sante.json?.ok) {
  ko(`Santé : réponse ${sante.status}. Lance d'abord verifier-serveur.mjs.`);
  process.exit(1);
}
ok(`Santé : version ${sante.json.version}, moteur ${sante.json.engine}, protocole ${sante.json.protocol}, tables ${sante.json.tables}/${sante.json.maxTables}`);
const protocol = sante.json.protocol;

// 1. Connexion Discord, comme l'appli.
const debut = await api("POST", "/api/auth/start", { body: {} });
if (debut.status !== 200) {
  ko(`Connexion Discord : réponse ${debut.status}`);
  process.exit(1);
}
console.log(`\n  Ouvre ce lien dans ton navigateur et accepte la connexion Discord :\n  ${debut.json.url}\n`);
let pret = null;
for (let i = 0; i < 90 && !pret; i++) {
  await new Promise((r) => setTimeout(r, 2_000));
  const r = await api("POST", "/api/auth/poll", { body: { state: debut.json.state, secret: debut.json.secret } });
  if (r.status !== 200) {
    ko(`Connexion Discord : réponse ${r.status} pendant l'attente`);
    process.exit(1);
  }
  if (r.json.status === "ready") pret = r.json;
}
if (!pret) {
  ko("Connexion Discord : pas de réponse en 3 minutes.");
  process.exit(1);
}
const groupe = pret.groups.find((g) => !groupeVoulu || g.name === groupeVoulu);
if (!groupe) {
  ko(`Aucun groupe${groupeVoulu ? ` « ${groupeVoulu} »` : ""} pour ce compte Discord (groupes : ${pret.groups.map((g) => g.name).join(", ") || "aucun"}).`);
  process.exit(1);
}
const nom = groupe.existing ?? groupe.nick ?? pret.name;
const rejoint = await api("POST", "/api/join", {
  body: { groupId: groupe.id, name: nom, device: "Vérification des tables", authState: debut.json.state, authSecret: debut.json.secret },
});
if (rejoint.status !== 200) {
  ko(`Entrée dans le groupe : réponse ${rejoint.status} ${rejoint.json?.error ?? ""}`);
  process.exit(1);
}
const { token, deviceId, member } = rejoint.json;
ok(`Connecté au groupe « ${groupe.name} » sous le nom « ${member.name} »`);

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
  const retire = await api("DELETE", `/api/devices/${encodeURIComponent(deviceId)}`, { token });
  if (retire.status === 204) ok("Appareil « Vérification des tables » retiré du compte");
  else ko(`Retrait de l'appareil de vérification : réponse ${retire.status} (à retirer dans l'appli)`);
}

console.log(echecs ? `\n${echecs} échec(s).` : "\nTout est bon.");
process.exit(echecs ? 1 : 0);
