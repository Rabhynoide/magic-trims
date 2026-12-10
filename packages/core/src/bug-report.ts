import type { GameLogFile } from "./history.js";
import { STEP_LABELS } from "./turn.js";
import type { GameView } from "./view.js";

/**
 * Bouton « Signaler un bug » de l'appli : le rapport part au serveur maison, qui ouvre un post dans le forum
 * Discord des bugs (webhook du forum : aucun jeton dans l'appli). Le relais forum → issues
 * (`scripts/discord-forum/`) en fait une issue quand le user répond « accepté ».
 *
 * Pièces jointes du post : `capture.png` (plateau au moment du clic), `rapport-bug.json` (ce rapport, petit :
 * recopié dans l'issue) et `journal-partie-bug-*.json` (journal complet de la partie, état du moteur compris,
 * rejouable dans un test : compétence `analyse-partie`).
 */

/** Où en était le joueur quand il a cliqué. Rien de caché : seulement ce que sa vue de la partie montre. */
export interface BugReportContext {
  ecran: "accueil" | "salon" | "partie";
  tour?: number;
  etape?: string;
  joueurActif?: string;
  priorite?: string;
  /** Choix en attente (ordre des déclencheurs, remplacement, mana…), en clair. */
  attente?: string[];
  /** Carte affichée dans l'aperçu (la dernière survolée ou sélectionnée). */
  carte?: string;
  /** Objets sur la pile, du bas vers le haut. */
  pile?: string[];
}

export interface BugReportVersions {
  appli?: string;
  commit?: string;
  moteur: number;
  protocole: number;
}

export type BugReportMode = "solo" | "en-ligne" | "hors-partie";

export interface BugReportInput {
  titre: string;
  /** « Ce qui s'est passé ». */
  observe: string;
  /** « Ce que j'attendais ». */
  attendu: string;
  mode: BugReportMode;
  /** Table du serveur en ligne : le serveur y prend lui-même le journal complet de la partie. */
  tableId?: string;
  versions: BugReportVersions;
  contexte: BugReportContext;
  /** Joueurs de la partie et leurs commandants (la liste complète des decks est dans le journal). */
  decks?: { joueur: string; commandants: string[] }[];
}

/** Ce que l'appli envoie au serveur (`POST /api/bug-reports`). */
export interface BugReportUpload {
  rapport: BugReportInput;
  /** Capture du plateau, PNG en base64. */
  capture?: string;
  /** Partie solo : journal complet (JSON en gzip puis base64). En ligne, le serveur le prend lui-même. */
  journal?: string;
}

/** Réponse du serveur : le fil du forum ouvert (et son adresse si Discord l'a donnée). */
export interface BugReportResult {
  thread?: string;
  url?: string;
}

export const BUG_TITLE_MAX = 90;
export const BUG_TEXT_MAX = 700;
/** Le post Discord : 2 000 caractères au plus. */
const POST_MAX = 2000;
/** Taille au plus du journal joint (Discord refuse plus de 10 Mo par message, capture comprise). */
export const BUG_LOG_MAX_BYTES = 6_000_000;

const ETAPES_EN_ATTENTE: [keyof GameView, string][] = [
  ["triggerOrder", "ordre des capacités déclenchées"],
  ["commanderChoices", "choix de zone du commandant"],
  ["pendingCast", "lancement proposé"],
  ["nameTypeChoice", "choix d'un nom et d'un type"],
  ["legendChoices", "règle des légendes"],
  ["pendingMana", "paiement de mana"],
  ["replacementChoice", "choix pendant la résolution"],
];

/** Contexte du rapport, tiré de la vue du joueur (jamais de l'état complet : rien de caché n'y entre). */
export function bugContextOf(view: GameView | null, ecran: BugReportContext["ecran"], carte?: string | null): BugReportContext {
  const contexte: BugReportContext = { ecran };
  if (carte) contexte.carte = carte.slice(0, 120);
  if (!view || ecran !== "partie") return contexte;
  const nom = (id: string | undefined) => (id ? (view.players[id]?.name ?? id) : undefined);
  contexte.tour = view.turn.number;
  contexte.etape = STEP_LABELS[view.turn.step] ?? view.turn.step;
  const actif = nom(view.turn.activePlayerId);
  if (actif) contexte.joueurActif = actif;
  const priorite = nom(view.priority?.playerId);
  if (priorite) contexte.priorite = priorite;
  const attente = ETAPES_EN_ATTENTE.filter(([cle]) => {
    const v = view[cle];
    return Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null;
  }).map(([cle, libelle]) => (cle === "replacementChoice" && view.replacementChoice?.what ? `${libelle} (${view.replacementChoice.what})` : libelle));
  if (attente.length) contexte.attente = attente.map((a) => a.slice(0, 200));
  const pile = view.stack.map((c) => (c.hidden ? "carte cachée" : (view.cardData[c.cardId]?.name ?? "?")));
  if (pile.length) contexte.pile = pile.slice(-10);
  return contexte;
}

/** Joueurs de la partie et leurs commandants, tels que la vue les montre. */
export function bugDecksOf(view: GameView | null): BugReportInput["decks"] {
  if (!view) return undefined;
  return view.turnOrder.map((id) => {
    const p = view.players[id];
    const commandants = (p?.zones.command ?? []).map((c) => (c.hidden ? undefined : view.cardData[c.cardId]?.name)).filter((n): n is string => !!n);
    return { joueur: p?.name ?? id, commandants };
  });
}

const texte = (v: unknown, max: number): string | null => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim().slice(0, max) : null);
const court = (v: unknown, max = 120): string | undefined => {
  const t = typeof v === "string" ? v.replace(/[\r\n]+/g, " ").trim().slice(0, max) : "";
  return t || undefined;
};
const entier = (v: unknown): number | undefined => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 1e9 ? v : undefined);
const liste = (v: unknown, n: number, max = 120): string[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const l = v.slice(0, n).map((x) => court(x, max)).filter((x): x is string => !!x);
  return l.length ? l : undefined;
};

/**
 * Relit un rapport reçu champ par champ (serveur) : seulement des champs de forme connue et de taille bornée,
 * jamais le JSON reçu tel quel. Rend le message d'erreur si le rapport est inutilisable.
 */
export function cleanBugReport(raw: unknown): BugReportInput | string {
  if (!raw || typeof raw !== "object") return "Rapport illisible.";
  const r = raw as Record<string, unknown>;
  const titre = court(r.titre, BUG_TITLE_MAX);
  const observe = texte(r.observe, BUG_TEXT_MAX);
  const attendu = texte(r.attendu, BUG_TEXT_MAX);
  if (!titre) return "Donne un titre au rapport.";
  if (!observe) return "Décris ce qui s'est passé.";
  const mode: BugReportMode = r.mode === "solo" || r.mode === "en-ligne" ? r.mode : "hors-partie";
  const v = (r.versions ?? {}) as Record<string, unknown>;
  const versions: BugReportVersions = { moteur: entier(v.moteur) ?? 0, protocole: entier(v.protocole) ?? 0 };
  const appli = court(v.appli, 30);
  const commit = court(v.commit, 40);
  if (appli) versions.appli = appli;
  if (commit && /^[0-9a-f]+$/i.test(commit)) versions.commit = commit;
  const c = (r.contexte ?? {}) as Record<string, unknown>;
  const contexte: BugReportContext = { ecran: c.ecran === "salon" || c.ecran === "partie" ? c.ecran : "accueil" };
  const tour = entier(c.tour);
  if (tour !== undefined) contexte.tour = tour;
  for (const cle of ["etape", "joueurActif", "priorite", "carte"] as const) {
    const val = court(c[cle]);
    if (val) contexte[cle] = val;
  }
  const attente = liste(c.attente, 10, 200);
  if (attente) contexte.attente = attente;
  const pile = liste(c.pile, 10);
  if (pile) contexte.pile = pile;
  const rapport: BugReportInput = { titre, observe, attendu: attendu ?? "", mode, versions, contexte };
  if (typeof r.tableId === "string" && /^[0-9a-f]{16}$/.test(r.tableId)) rapport.tableId = r.tableId;
  if (Array.isArray(r.decks)) {
    const decks = r.decks.slice(0, 8).flatMap((d) => {
      const joueur = court((d as { joueur?: unknown })?.joueur, 60);
      return joueur ? [{ joueur, commandants: liste((d as { commandants?: unknown }).commandants, 4) ?? [] }] : [];
    });
    if (decks.length) rapport.decks = decks;
  }
  return rapport;
}

/** Titre du post du forum (100 caractères au plus pour Discord). */
export function bugThreadName(r: BugReportInput): string {
  return `🐞 ${r.titre}`.slice(0, 100);
}

const MODES: Record<BugReportMode, string> = {
  solo: "solo contre des bots (appli)",
  "en-ligne": "table en ligne du serveur",
  "hors-partie": "hors partie (menus)",
};

/** Texte neutralisé : pas de mention, pas de bloc de code cassé (le webhook n'autorise aucune mention de toute façon). */
const neutre = (t: string) => t.replace(/@/g, "@​").replace(/```/g, "ˋˋˋ");

/**
 * Texte du post du forum, au format attendu par le relais forum → issues (titre, observé / attendu, tour et
 * phase, type de partie, version, pièces jointes). 2 000 caractères au plus.
 */
export function bugPostContent(r: BugReportInput, auteur: string, pieces: string[]): string {
  const c = r.contexte;
  const v = r.versions;
  const lignes = [
    `**Signalé depuis l'appli** par ${neutre(auteur)}`,
    "",
    "**Ce qui s'est passé**",
    neutre(r.observe),
    "",
    "**Ce que j'attendais**",
    neutre(r.attendu || "(non précisé)"),
    "",
    `**Partie** : ${MODES[r.mode]}`,
  ];
  if (c.ecran === "partie") {
    const etat = [
      c.tour !== undefined ? `tour ${c.tour}` : null,
      c.etape ?? null,
      c.joueurActif ? `joueur actif ${c.joueurActif}` : null,
      c.priorite ? `priorité à ${c.priorite}` : null,
    ].filter(Boolean);
    if (etat.length) lignes.push(`**Moment** : ${neutre(etat.join(", "))}`);
    if (c.attente?.length) lignes.push(`**En attente** : ${neutre(c.attente.join(" ; "))}`);
    if (c.pile?.length) lignes.push(`**Pile** (du bas vers le haut) : ${neutre(c.pile.join(", "))}`);
  } else {
    lignes.push(`**Écran** : ${c.ecran}`);
  }
  if (c.carte) lignes.push(`**Carte concernée** : ${neutre(c.carte)}`);
  if (r.decks?.length) {
    lignes.push(`**Joueurs** : ${neutre(r.decks.map((d) => (d.commandants.length ? `${d.joueur} (${d.commandants.join(" / ")})` : d.joueur)).join(", "))}`);
  }
  lignes.push(
    `**Versions** : appli ${v.appli ?? "?"}${v.commit ? ` (${v.commit.slice(0, 7)})` : ""}, moteur ${v.moteur}, protocole ${v.protocole}`,
  );
  if (pieces.length) lignes.push(`**Pièces jointes** : ${pieces.join(", ")}`);
  const tout = lignes.join("\n");
  return tout.length <= POST_MAX ? tout : `${tout.slice(0, POST_MAX - 1)}…`;
}

/**
 * Journal joint au rapport, en JSON, allégé s'il dépasse `max` octets : d'abord les instantanés par tour, puis
 * l'état final et l'Oracle, enfin les actions les plus anciennes (les plus proches du bug restent).
 */
export function bugLogJson(log: GameLogFile, max = BUG_LOG_MAX_BYTES): string {
  const taille = (s: string) => new TextEncoder().encode(s).length;
  let courant: GameLogFile = log;
  let json = JSON.stringify(courant);
  if (taille(json) > max && courant.timeline) {
    const { timeline: _t, ...reste } = courant;
    courant = { ...reste, truncated: [...(courant.truncated ?? []), "instantanés par tour"] };
    json = JSON.stringify(courant);
  }
  if (taille(json) > max && courant.finalState !== undefined) {
    const { finalState: _s, cardNames: _n, oracle: _o, ...reste } = courant;
    courant = { ...reste, truncated: [...(courant.truncated ?? []), "état final et texte Oracle"] };
    json = JSON.stringify(courant);
  }
  let garde = courant.actions.length;
  while (taille(json) > max && garde > 100) {
    garde = Math.floor(garde / 2);
    json = JSON.stringify({
      ...courant,
      actions: courant.actions.slice(-garde),
      log: courant.log.slice(-garde),
      truncated: [...(courant.truncated ?? []), `actions et journal (seuls les ${garde} derniers sont gardés)`],
    });
  }
  return json;
}
