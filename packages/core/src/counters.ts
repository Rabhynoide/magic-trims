/**
 * Noms des marqueurs : une seule table pour la clé stockée sur la carte et pour le libellé affiché.
 *
 * La clé est le nom anglais du texte Oracle, en minuscules, partout : `card.counters["loyalty"]`, « lore », « age »,
 * « time », « stun », « shield », « charge », « oil », « flying »… Le libellé français ne sert qu'à l'affichage
 * (journal, pastilles, menus). Toute lecture d'un texte Oracle ou d'un nom saisi passe par `counterKey`,
 * pour qu'un même marqueur n'ait jamais deux clés.
 */

/** Clé stockée → libellé français affiché (les clés absentes, comme « charge » ou « flying », s'affichent telles quelles). */
const LABELS: Record<string, string> = {
  loyalty: "loyauté",
  lore: "savoir",
  age: "âge",
  stun: "étourdissement",
  shield: "bouclier",
  time: "temps",
  oil: "huile",
  fade: "estompage",
  level: "niveau",
  ice: "glace",
  quest: "quête",
  rad: "radiation",
  energy: "énergie",
  experience: "expérience",
  finality: "finalité",
  slumber: "sommeil",
};

/** Libellé français → clé (pour un nom saisi à la main : « étourdissement » → « stun », « loyauté » → « loyalty »). */
const FROM_LABEL: Record<string, string> = Object.fromEntries(Object.entries(LABELS).map(([key, label]) => [label, key]));

/** « Stun », « time », « loyalty » (texte Oracle) ou « étourdissement » (saisi) → la clé du marqueur sur la carte. */
export function counterKey(word: string): string {
  const w = word.trim().toLowerCase();
  return FROM_LABEL[w] ?? w;
}

/** La clé d'un marqueur → son nom en français : « stun » → « étourdissement », « loyalty » → « loyauté ». */
export function counterLabel(key: string): string {
  return LABELS[key] ?? key;
}

/** « 1 marqueur d'énergie », « 2 marqueurs de radiation » : marqueurs d'un joueur, pour le journal. */
export function playerCounterText(n: number, kind: string): string {
  const label = { rad: "de radiation", energy: "d'énergie", experience: "d'expérience" }[kind] ?? kind;
  return `${n} marqueur${n > 1 ? "s" : ""} ${label}`;
}

/** Marqueurs d'un joueur (104.3d, 122.1) : le poison est tenu à part (`poison`), les autres dans `counters` (rad, expérience, énergie…). */
export function playerCounterAmount(p: { poison: number; counters?: Record<string, number | undefined> }, kind: string): number {
  return kind === "poison" ? p.poison : (p.counters?.[kind] ?? 0);
}
