// Outils communs aux scripts de vérification du serveur maison (verifier-tables.mjs, verifier-bots.mts) :
// appels de l'API, affichage OK / ÉCHEC, connexion Discord comme l'appli (un lien à ouvrir dans le navigateur)
// et retrait de l'appareil créé pour la vérification.

let echecs = 0;
export const ok = (msg) => console.log(`  OK      ${msg}`);
export const ko = (msg) => {
  echecs++;
  console.log(`  ÉCHEC   ${msg}`);
};
export const nombreEchecs = () => echecs;

/** Fin du script : bilan et code de sortie. */
export function bilan() {
  console.log(echecs ? `\n${echecs} échec(s).` : "\nTout est bon.");
  process.exit(echecs ? 1 : 0);
}

export async function api(base, method, path, { token, body } = {}) {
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

/** Vérifie `/sante` ; rend sa réponse (version, moteur, protocole, tables), ou arrête le script. */
export async function sante(base) {
  const r = await api(base, "GET", "/sante");
  if (r.status !== 200 || !r.json?.ok) {
    ko(`Santé : réponse ${r.status}. Lance d'abord verifier-serveur.mjs.`);
    process.exit(1);
  }
  ok(`Santé : version ${r.json.version}, moteur ${r.json.engine}, protocole ${r.json.protocol}, tables ${r.json.tables}/${r.json.maxTables}`);
  return r.json;
}

/**
 * Connexion Discord comme l'appli, puis entrée dans le groupe sous le nom d'appareil `appareil`. Rend
 * `{ token, deviceId, member, groupe }`, ou arrête le script.
 */
export async function connexionDiscord(base, appareil, groupeVoulu) {
  const debut = await api(base, "POST", "/api/auth/start", { body: {} });
  if (debut.status !== 200) {
    ko(`Connexion Discord : réponse ${debut.status}`);
    process.exit(1);
  }
  console.log(`\n  Ouvre ce lien dans ton navigateur et accepte la connexion Discord :\n  ${debut.json.url}\n`);
  let pret = null;
  for (let i = 0; i < 90 && !pret; i++) {
    await new Promise((r) => setTimeout(r, 2_000));
    const r = await api(base, "POST", "/api/auth/poll", { body: { state: debut.json.state, secret: debut.json.secret } });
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
  const rejoint = await api(base, "POST", "/api/join", {
    body: { groupId: groupe.id, name: nom, device: appareil, authState: debut.json.state, authSecret: debut.json.secret },
  });
  if (rejoint.status !== 200) {
    ko(`Entrée dans le groupe : réponse ${rejoint.status} ${rejoint.json?.error ?? ""}`);
    process.exit(1);
  }
  const { token, deviceId, member } = rejoint.json;
  ok(`Connecté au groupe « ${groupe.name} » sous le nom « ${member.name} »`);
  return { token, deviceId, member, groupe };
}

/** Retire du compte l'appareil créé pour la vérification. */
export async function retirerAppareil(base, token, deviceId, appareil) {
  const retire = await api(base, "DELETE", `/api/devices/${encodeURIComponent(deviceId)}`, { token });
  if (retire.status === 204) ok(`Appareil « ${appareil} » retiré du compte`);
  else ko(`Retrait de l'appareil de vérification : réponse ${retire.status} (à retirer dans l'appli)`);
}
