// Relais forum Discord → issues GitHub. Lancé toutes les heures par
// `.github/workflows/discord-forum.yml` (aucun serveur à héberger : le bot n'a
// pas besoin d'être « en ligne », on lit seulement l'API REST de Discord).
//
// Pour chaque fil actif du forum (plus d'attente de « accepté »), pas
// encore relayé, crée une issue GitHub (labels `discord`, `a-verifier`, plus
// `bug` / `enhancement` selon l'étiquette du forum). Docs : docs/discord-forum.md.
//
// Variables : DISCORD_TOKEN (secret), DISCORD_GUILD_ID, DISCORD_FORUM_ID,
// DISCORD_APPROBATEUR_ID, GITHUB_TOKEN, GITHUB_REPOSITORY (« owner/depot »).
// Option : DISCORD_REPONDRE=1 répond « Pris en compte : issue #N » dans le fil
// (il faut alors donner au bot le droit d'envoyer des messages dans les fils).
// Réponses au joueur : un commentaire d'issue qui commence par « Réponse Discord : » (écrit par le propriétaire du
// dépôt, un membre ou un compte Claude) est recopié une seule fois dans le fil d'origine ; DISCORD_REPONSES=0 le
// désactive. Le bot doit pouvoir envoyer des messages dans les fils.
// SIMULATION=1 : n'écrit rien (ni issue ni réponse), affiche ce qui serait fait.

import {
  corpsIssue,
  diagnosticSansApprobation,
  filsDejaRelayes,
  labelsPour,
  titreIssue,
  trouverApprobation,
  auteurAutorise,
  filDeIssue,
  texteReponseDiscord,
  TAILLE_MAX_JOURNAL,
  BRANCHE_RAPPORTS,
  TAILLE_MAX_ARCHIVE,
  cheminArchive,
  cheminCapture,
  estImage,
  TAILLE_MAX_CAPTURE,
  type Capture,
  type EtiquetteForum,
  type FilForum,
  type Journal,
  type MessageDiscord,
} from "./logique.mts";

const env = (nom: string): string => {
  const v = process.env[nom]?.trim();
  if (!v) throw new Error(`Variable manquante : ${nom} (voir docs/discord-forum.md)`);
  return v;
};

const DISCORD = "https://discord.com/api/v10";
const jeton = env("DISCORD_TOKEN");
const serveurId = env("DISCORD_GUILD_ID");
const forumId = env("DISCORD_FORUM_ID");
const approbateurId = env("DISCORD_APPROBATEUR_ID");
const depot = env("GITHUB_REPOSITORY");
const jetonGitHub = env("GITHUB_TOKEN");
const simulation = process.env.SIMULATION === "1";
const repondre = process.env.DISCORD_REPONDRE === "1";

async function discord<T>(chemin: string, init: RequestInit = {}): Promise<T> {
  for (let essai = 0; essai < 5; essai++) {
    const r = await fetch(DISCORD + chemin, {
      ...init,
      headers: {
        Authorization: `Bot ${jeton}`,
        "Content-Type": "application/json",
        "User-Agent": "DiscordBot (https://github.com/Rabhynoide/magic-trims, 1)",
        ...(init.headers ?? {}),
      },
    });
    if (r.status === 429) {
      const corps = (await r.json().catch(() => ({}))) as { retry_after?: number };
      const attente = Number(corps.retry_after ?? 1);
      await new Promise((ok) => setTimeout(ok, Math.ceil(attente * 1000) + 100));
      continue;
    }
    if (!r.ok) throw new Error(`Discord ${init.method ?? "GET"} ${chemin} : ${r.status} ${await r.text()}`);
    return (await r.json()) as T;
  }
  throw new Error(`Discord ${chemin} : trop de limitations de débit`);
}

async function github<T>(chemin: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(`https://api.github.com${chemin}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${jetonGitHub}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.headers ?? {}),
    },
  });
  if (!r.ok) throw new Error(`GitHub ${init.method ?? "GET"} ${chemin} : ${r.status} ${await r.text()}`);
  return (await r.json()) as T;
}

/** Fils actifs du forum + fils archivés récents (un fil inactif s'archive seul). */
async function filsDuForum(): Promise<(FilForum & { archive: boolean })[]> {
  const actifs = await discord<{ threads: FilForum[] }>(`/guilds/${serveurId}/threads/active`);
  const archives = await discord<{ threads: FilForum[] }>(
    `/channels/${forumId}/threads/archived/public?limit=100`,
  );
  const tous = [
    ...actifs.threads.filter((f) => f.parent_id === forumId).map((f) => ({ ...f, archive: false })),
    ...archives.threads.map((f) => ({ ...f, archive: true })),
  ];
  return [...new Map(tous.map((f) => [f.id, f])).values()];
}

async function messagesDuFil(filId: string): Promise<MessageDiscord[]> {
  const tous: MessageDiscord[] = [];
  let avant = "";
  for (let page = 0; page < 5; page++) {
    const lot = await discord<MessageDiscord[]>(
      `/channels/${filId}/messages?limit=100${avant ? `&before=${avant}` : ""}`,
    );
    tous.push(...lot);
    if (lot.length < 100) break;
    avant = lot[lot.length - 1]?.id ?? "";
    if (!avant) break;
  }
  return tous;
}

/** Crée la branche des rapports depuis la branche par défaut si elle n'existe pas encore. */
let brancheVerifiee = false;
async function brancheRapports(): Promise<void> {
  if (brancheVerifiee) return;
  try {
    await github(`/repos/${depot}/git/ref/heads/${BRANCHE_RAPPORTS}`);
  } catch {
    const { default_branch } = await github<{ default_branch: string }>(`/repos/${depot}`);
    const base = await github<{ object: { sha: string } }>(`/repos/${depot}/git/ref/heads/${default_branch}`);
    await github(`/repos/${depot}/git/refs`, {
      method: "POST",
      body: JSON.stringify({ ref: `refs/heads/${BRANCHE_RAPPORTS}`, sha: base.object.sha }),
    });
  }
  brancheVerifiee = true;
}

/**
 * Journal trop gros pour l'issue (rapport du bouton « Signaler un bug » : état complet de la partie) : rangé sur
 * la branche `rapports-discord`, pour qu'un Claude le relise sans accès à Discord. Seulement du JSON valide.
 */
async function archiver(filId: string, nom: string, url: string, taille: number): Promise<Journal> {
  const chemin = cheminArchive(filId, nom);
  if (!chemin || taille > TAILLE_MAX_ARCHIVE) return { nom, contenu: null };
  try {
    const r = await fetch(url);
    const texte = r.ok ? await r.text() : null;
    if (texte === null || !JSON.parse(texte)) return { nom, contenu: null };
    if (simulation) {
      console.log(`[simulation] ${nom} (${Math.round(taille / 1024)} Ko) serait rangé sur ${BRANCHE_RAPPORTS}:${chemin}`);
      return { nom, contenu: null, archive: chemin };
    }
    await brancheRapports();
    await github(`/repos/${depot}/contents/${chemin}`, {
      method: "PUT",
      body: JSON.stringify({
        message: `Rapport Discord : ${nom} (fil ${filId})`,
        content: Buffer.from(texte, "utf8").toString("base64"),
        branch: BRANCHE_RAPPORTS,
      }),
    });
    return { nom, contenu: null, archive: chemin };
  } catch (e) {
    console.warn(`Journal ${nom} non rangé : ${e}`);
    return { nom, contenu: null };
  }
}

/**
 * Captures d'écran jointes au fil : copiées sur la branche des rapports, car les liens Discord expirent et une
 * session Claude n'atteint pas le CDN de Discord. Seulement de vraies images, au nom sûr.
 */
async function capturesDu(filId: string, messages: MessageDiscord[]): Promise<Capture[]> {
  const captures: Capture[] = [];
  for (const p of messages.flatMap((m) => m.attachments ?? [])) {
    const chemin = cheminCapture(filId, p.filename);
    if (!chemin || p.size > TAILLE_MAX_CAPTURE) continue;
    try {
      const r = await fetch(p.url);
      if (!r.ok) continue;
      const octets = new Uint8Array(await r.arrayBuffer());
      if (!estImage(octets)) continue;
      if (simulation) {
        console.log(`[simulation] capture ${p.filename} serait rangée sur ${BRANCHE_RAPPORTS}:${chemin}`);
      } else {
        await brancheRapports();
        await github(`/repos/${depot}/contents/${chemin}`, {
          method: "PUT",
          body: JSON.stringify({
            message: `Capture Discord : ${p.filename} (fil ${filId})`,
            content: Buffer.from(octets).toString("base64"),
            branch: BRANCHE_RAPPORTS,
          }),
        });
      }
      captures.push({ nom: p.filename, chemin });
    } catch (e) {
      console.warn(`Capture ${p.filename} non rangée : ${e}`);
    }
  }
  return captures;
}

/** Journaux `*.json` joints au fil : recopiés s'ils sont assez petits, rangés sur une branche sinon. */
async function journauxDu(filId: string, messages: MessageDiscord[]): Promise<Journal[]> {
  const journaux: Journal[] = [];
  for (const p of messages.flatMap((m) => m.attachments ?? [])) {
    if (!/\.json$/i.test(p.filename)) continue;
    if (p.size > TAILLE_MAX_JOURNAL) {
      journaux.push(await archiver(filId, p.filename, p.url, p.size));
      continue;
    }
    try {
      const r = await fetch(p.url);
      const texte = r.ok ? await r.text() : null;
      // Recopié seulement si c'est bien du JSON (rien d'autre n'entre dans l'issue).
      journaux.push({ nom: p.filename, contenu: texte !== null && JSON.parse(texte) ? texte : null });
    } catch {
      journaux.push({ nom: p.filename, contenu: null });
    }
  }
  return journaux;
}

async function issuesDejaCreees(): Promise<Set<string>> {
  const corps: string[] = [];
  for (let page = 1; page <= 20; page++) {
    const lot = await github<{ body: string | null }[]>(
      `/repos/${depot}/issues?labels=discord&state=all&per_page=100&page=${page}`,
    );
    corps.push(...lot.map((i) => i.body ?? ""));
    if (lot.length < 100) break;
  }
  return filsDejaRelayes(corps);
}

/** Réaction « fusée » du bot sur le commentaire : marque qu'il a été relayé (pas de doublon au passage suivant). */
const MARQUE = "rocket";

async function reponsesAuxJoueurs(): Promise<void> {
  if (process.env.DISCORD_REPONSES === "0") return;
  const proprietaire = depot.split("/")[0] ?? "";
  const depuis = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const commentaires: {
    id: number;
    body: string;
    issue_url: string;
    html_url: string;
    author_association?: string;
    user: { login: string; type?: string } | null;
    reactions?: { rocket?: number };
  }[] = [];
  for (let page = 1; page <= 10; page++) {
    const lot = await github<typeof commentaires>(
      `/repos/${depot}/issues/comments?since=${depuis}&per_page=100&page=${page}`,
    );
    commentaires.push(...lot);
    if (lot.length < 100) break;
  }
  let envoyes = 0;
  for (const c of commentaires) {
    const texte = texteReponseDiscord(c.body);
    if (!texte || !auteurAutorise(c.user, c.author_association, proprietaire)) continue;
    if ((c.reactions?.rocket ?? 0) > 0) {
      const marques = await github<{ user: { login: string } | null; content: string }[]>(
        `/repos/${depot}/issues/comments/${c.id}/reactions?content=${MARQUE}&per_page=100`,
      );
      if (marques.some((r) => r.user?.login === "github-actions[bot]")) continue;
    }
    const issue = await github<{ body: string | null; labels: { name: string }[] }>(c.issue_url.replace("https://api.github.com", ""));
    const filId = filDeIssue(issue.body);
    if (!filId || !issue.labels.some((l) => l.name === "discord")) continue;
    if (simulation) {
      console.log(`[simulation] réponse (${texte.length} caractères) serait postée dans le fil ${filId} : ${c.html_url}`);
      continue;
    }
    try {
      await discord(`/channels/${filId}/messages`, {
        method: "POST",
        body: JSON.stringify({ content: texte, allowed_mentions: { parse: [] } }),
      });
    } catch (e) {
      console.warn(`Réponse du commentaire ${c.id} non postée dans le fil ${filId} : ${e}`);
      continue;
    }
    envoyes++;
    console.log(`Réponse du commentaire ${c.id} postée dans le fil ${filId}.`);
    await github(`/repos/${depot}/issues/comments/${c.id}/reactions`, {
      method: "POST",
      body: JSON.stringify({ content: MARQUE }),
    }).catch((e) => console.error(`Commentaire ${c.id} non marqué comme relayé (risque de doublon) : ${e}`));
  }
  console.log(`${envoyes} réponse(s) postée(s) sur Discord.`);
}

/**
 * Issue `discord` fermée sur GitHub → fil Discord archivé et verrouillé (une seule fois :
 * un fil déjà verrouillé est laissé tel quel). Le marqueur de l'issue empêche de toute façon
 * de relayer un fil une seconde fois. Demande la permission « Gérer les fils » au bot.
 */
async function fermerFilsDesIssuesFermees(): Promise<void> {
  if (process.env.DISCORD_FERMER_FILS === "0") return;
  const depuis = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
  let fermes = 0;
  for (let page = 1; page <= 5; page++) {
    const lot = await github<{ body: string | null; pull_request?: unknown }[]>(
      `/repos/${depot}/issues?labels=discord&state=closed&since=${depuis}&per_page=100&page=${page}`,
    );
    for (const issue of lot) {
      const filId = filDeIssue(issue.body);
      if (!filId) continue;
      try {
        const fil = await discord<{ thread_metadata?: { locked?: boolean } }>(`/channels/${filId}`);
        if (fil.thread_metadata?.locked) continue;
        if (simulation) {
          console.log(`[simulation] fil ${filId} serait archivé et verrouillé (issue fermée).`);
          continue;
        }
        await discord(`/channels/${filId}`, { method: "PATCH", body: JSON.stringify({ archived: true, locked: true }) });
        fermes++;
        console.log(`Fil ${filId} archivé et verrouillé (issue fermée).`);
      } catch (e) {
        console.warn(`Fil ${filId} non fermé : ${e}`);
      }
    }
    if (lot.length < 100) break;
  }
  console.log(`${fermes} fil(s) fermé(s) sur Discord.`);
}

async function principal(): Promise<void> {
  const forum = await discord<{ available_tags?: EtiquetteForum[]; type: number }>(`/channels/${forumId}`);
  if (forum.type !== 15) console.warn(`Attention : le salon ${forumId} n'est pas un forum (type ${forum.type}).`);
  const etiquettes = forum.available_tags ?? [];
  const dejaFaits = await issuesDejaCreees();
  const fils = await filsDuForum();
  console.log(`${fils.length} fils lus, ${dejaFaits.size} déjà relayés.`);

  let crees = 0;
  for (const fil of fils) {
    if (dejaFaits.has(fil.id)) continue;
    const messages = await messagesDuFil(fil.id);
    // Plus d'attente de « accepté » : tout fil actif est relayé. Un fil déjà archivé
    // (ancien) n'est repris que s'il porte un « accepté » (évite d'inonder le dépôt d'anciens posts).
    const approbation = trouverApprobation(messages, approbateurId);
    if (fil.archive && !approbation) {
      console.log(`Fil ${fil.id} archivé sans « accepté » : non relayé (${diagnosticSansApprobation(messages, approbateurId)}).`);
      continue;
    }

    const captures = await capturesDu(fil.id, messages);
    const corps = corpsIssue({
      serveurId,
      fil,
      messages,
      approbation,
      etiquettes,
      journaux: await journauxDu(fil.id, messages),
      captures,
      depot,
    });
    // Limite GitHub : 65 536 caractères ; sinon on retire les journaux recopiés.
    const corpsFinal =
      corps.length < 65_000
        ? corps
        : corpsIssue({ serveurId, fil, messages, approbation, etiquettes, journaux: [], captures, depot }).slice(0, 65_000);
    const titre = titreIssue(fil);
    const labels = labelsPour(fil, etiquettes);

    if (simulation) {
      console.log(`[simulation] issue « ${titre} » (${labels.join(", ")}), ${corpsFinal.length} caractères`);
      continue;
    }
    const issue = await github<{ number: number; html_url: string }>(`/repos/${depot}/issues`, {
      method: "POST",
      body: JSON.stringify({ title: titre, body: corpsFinal, labels }),
    });
    crees++;
    console.log(`Issue #${issue.number} créée pour le fil ${fil.id} : ${issue.html_url}`);

    if (repondre) {
      await discord(`/channels/${fil.id}/messages`, {
        method: "POST",
        body: JSON.stringify({
          content: `Pris en compte : ${issue.html_url}`,
          allowed_mentions: { parse: [] },
        }),
      }).catch((e) => console.warn(`Réponse Discord impossible : ${e}`));
    }
  }
  console.log(`${crees} issue(s) créée(s).`);
}

await principal();
await reponsesAuxJoueurs();
await fermerFilsDesIssuesFermees();
