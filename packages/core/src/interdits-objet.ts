/**
 * Ce qu'un objet « ne peut pas » subir (101.2), donné en mot-clé : la phrase Oracle elle-même, en minuscules et au singulier, sert de mot-clé
 * (« can't be the target of blue spells or abilities from blue sources », « can't have counters put on it », « can't become untapped »), comme les
 * restrictions de combat (`restrictions-combat.ts`). Une ligne du permanent, une Aura, un groupe ou un effet jusqu'à la fin du tour la donnent (couche 6) ;
 * les endroits qui font l'action la relisent par `lireInterditObjet` / `objetInterdit`.
 *
 * « your opponents control » : les adversaires du contrôleur de la source ; `interditPour` y met ce joueur quand le mot-clé est donné.
 */

/** Une source visée par l'interdiction : l'une de ces couleurs, aucune de celles-là, l'un de ces types (« Aura », « artifact »). */
export interface FiltreSource {
  colors?: string[];
  notColors?: string[];
  types?: string[];
}

export type InterditObjet =
  /** Ne peut pas être la cible de ces sorts et de ces capacités (115.4 ; `false` : cette moitié est permise). `adversairesDe` : seulement ceux de ses adversaires. */
  | { kind: "cible"; sorts: FiltreSource | false; capacites: FiltreSource | false; activees?: true; adversairesDe?: string }
  /** Ne peut pas recevoir de marqueurs (de cette sorte). */
  | { kind: "marqueurs"; sorte?: string }
  /** Ne peut pas être enchantée par d'autres Auras (303.4). */
  | { kind: "enchanter" }
  | { kind: "equiper" }
  | { kind: "degager" }
  | { kind: "horsPhase" }
  | { kind: "transformer" }
  | { kind: "retourner" }
  /** Ses capacités activées avec {T} dans leur coût ne peuvent pas être activées. */
  | { kind: "activerEngager" };

const COULEURS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const TYPES_SOURCE = /^(?:aura|artifact|creature|enchantment|instant|sorcery|land|planeswalker|equipment)$/;

const SIMPLES: Record<string, InterditObjet> = {
  "can't have counters put on it": { kind: "marqueurs" },
  "can't be enchanted by other auras": { kind: "enchanter" },
  "can't be equipped": { kind: "equiper" },
  "can't become untapped": { kind: "degager" },
  "can't phase out": { kind: "horsPhase" },
  "can't transform": { kind: "transformer" },
  "can't be turned face up": { kind: "retourner" },
  "can't activate abilities with {t} in their costs": { kind: "activerEngager" },
};

/** « blue or black », « nongreen », « aura », vide : le filtre d'une source ; `null` si un mot n'est pas lu. */
function filtre(texte: string | undefined): FiltreSource | null {
  const t = (texte ?? "").trim();
  if (!t) return {};
  const mots = t.split(/ or |, (?:or )?/);
  if (mots.every((w) => COULEURS[w])) return { colors: mots.map((w) => COULEURS[w]!) };
  if (mots.length === 1 && /^non/.test(t) && COULEURS[t.slice(3)]) return { notColors: [COULEURS[t.slice(3)]!] };
  return mots.every((w) => TYPES_SOURCE.test(w)) ? { types: mots } : null;
}

function lire(k: string): InterditObjet | null {
  if (SIMPLES[k]) return SIMPLES[k]!;
  let m = /^can't have ([+-]1\/[+-]1) counters put on it$/.exec(k);
  if (m) return { kind: "marqueurs", sorte: m[1]! };
  if (!(m = /^can't be the target of (.+?)(?: (?:opponents of (\S+)|your opponents) control)?$/.exec(k))) return null;
  const qui = / your opponents control$/.test(k) ? { adversairesDe: "" } : m[2] ? { adversairesDe: m[2] } : {};
  const p = /^(?:(.+? )?(spells))?(?: or )?(?:(activated )?(abilities)(?: from (.+?) sources)?)?$/.exec(m[1]!);
  if (!p || (!p[2] && !p[4])) return null;
  const sorts = p[2] ? filtre(p[1]) : false;
  const capacites = p[4] ? filtre(p[5]) : false;
  // « black spells or abilities » sans « from … sources » : la couleur ne qualifie que les sorts, mais aucun texte n'est écrit ainsi ; on renonce.
  if (sorts === null || capacites === null || (p[1] && p[4] && !p[5])) return null;
  return { kind: "cible", sorts, capacites, ...(p[3] ? { activees: true as const } : {}), ...qui };
}

const lus = new Map<string, InterditObjet | null>();

/** Ce que dit un mot-clé d'interdiction, ou `null` si ce n'en est pas un. */
export function lireInterditObjet(keyword: string): InterditObjet | null {
  if (!keyword.startsWith("can't ")) return null;
  let r = lus.get(keyword);
  if (r === undefined) lus.set(keyword, (r = lire(keyword)));
  return r;
}

export const estInterditObjet = (k: string): boolean => lireInterditObjet(k) !== null;

/** Le mot-clé d'une phrase (« can't be the targets of blue spells … », « can't have counters put on them »), ou `null`. */
export function interditObjetKeyword(phrase: string): string | null {
  const k = phrase
    .trim()
    .replace(/\.$/, "")
    .toLowerCase()
    .replace(/^can't be the targets of /, "can't be the target of ")
    .replace(/ put on (?:them|~|him|her)$/, " put on it")
    .replace(/^(?:its|their) activated abilities with \{t\} in their costs can't be activated$/, "can't activate abilities with {t} in their costs");
  return estInterditObjet(k) ? k : null;
}

/** Le mot-clé tel qu'il est donné par ce joueur : « your opponents » = les adversaires du contrôleur de la source. */
export const interditPour = (k: string, joueur: string): string => (k.startsWith("can't be the target of ") ? k.replace(/ your opponents control$/, ` opponents of ${joueur} control`) : k);

/** L'un de ces mots-clés porte-t-il cette interdiction ? (`sorte` : la sorte de marqueur posée.) */
export function objetInterdit(keywords: string[], kind: Exclude<InterditObjet["kind"], "cible">, sorte?: string): boolean {
  return keywords.some((k) => {
    const i = lireInterditObjet(k);
    return !!i && i.kind === kind && (i.kind !== "marqueurs" || !i.sorte || i.sorte === sorte);
  });
}

/** Accordé avec « sorts », puis avec « sources ». */
const FR_COULEUR: Record<string, [string, string]> = { W: ["blancs", "blanches"], U: ["bleus", "bleues"], B: ["noirs", "noires"], R: ["rouges", "rouges"], G: ["verts", "vertes"] };
const FR_SIMPLES: Record<Exclude<InterditObjet["kind"], "cible" | "marqueurs">, string> = {
  enchanter: "Ne peut pas être enchantée par d'autres Auras",
  equiper: "Ne peut pas être équipée",
  degager: "Ne peut pas se dégager",
  horsPhase: "Ne peut pas passer hors phase",
  transformer: "Ne peut pas se transformer",
  retourner: "Ne peut pas être retournée face visible",
  activerEngager: "Ses capacités activées avec {T} dans leur coût ne peuvent pas être activées",
};

/** Libellé français d'une interdiction, ou `null`. */
export function interditObjetFr(k: string): string | null {
  const i = lireInterditObjet(k);
  if (!i) return null;
  if (i.kind === "marqueurs") return `Ne peut pas recevoir de marqueurs${i.sorte ? ` ${i.sorte}` : ""}`;
  if (i.kind !== "cible") return FR_SIMPLES[i.kind];
  const f = (x: FiltreSource, genre: 0 | 1) =>
    x.colors ? ` ${x.colors.map((c) => FR_COULEUR[c]![genre]).join(" ou ")}` : x.notColors ? ` non ${x.notColors.map((c) => FR_COULEUR[c]![genre]).join(", ")}` : x.types ? ` (${x.types.join(", ")})` : "";
  const quoi = [...(i.sorts ? [`sorts${f(i.sorts, 0)}`] : []), ...(i.capacites ? [`capacités${i.activees ? " activées" : ""}${f(i.capacites, 1) ? ` de sources${f(i.capacites, 1)}` : ""}`] : [])];
  return `Ne peut pas être la cible des ${quoi.join(" ou des ")}${i.adversairesDe !== undefined ? " de ses adversaires" : ""}`;
}
