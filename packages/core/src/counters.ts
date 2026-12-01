/**
 * Noms des marqueurs : une seule table pour la clé stockée sur la carte et pour le libellé affiché.
 *
 * La clé est celle que le moteur lit partout (`card.counters[clé]`) : « loyauté », « savoir » et « âge » (loyauté des
 * planeswalkers, chapitres des sagas, marqueurs d'âge) sont stockés en français (parties sauvegardées, tests, interface) ;
 * tous les autres, y compris ceux des mots-clés (« flying »), gardent leur nom anglais : « time », « stun », « shield »,
 * « charge », « oil »… Toute lecture d'un texte Oracle passe par `counterKey`, pour qu'un même marqueur n'ait jamais deux clés.
 */

/** Anglais (Oracle) → clé stockée, pour les trois marqueurs stockés en français. */
const STORED_FRENCH: Record<string, string> = { age: "âge", lore: "savoir", loyalty: "loyauté" };

/** Clé stockée → libellé français affiché dans le journal et l'interface (les clés absentes s'affichent telles quelles). */
const LABELS: Record<string, string> = {
  stun: "étourdissement",
  shield: "bouclier",
  time: "temps",
  oil: "huile",
  fade: "estompage",
  level: "niveau",
  ice: "glace",
  quest: "quête",
  rad: "radiation",
};

/** Libellé français → clé (pour un nom saisi à la main : « étourdissement » → « stun »). */
const FROM_LABEL: Record<string, string> = Object.fromEntries(Object.entries(LABELS).map(([key, label]) => [label, key]));

/** « Stun », « time », « loyalty »… (texte Oracle) ou « étourdissement » (saisi) → la clé du marqueur sur la carte. */
export function counterKey(word: string): string {
  const w = word.trim().toLowerCase();
  return STORED_FRENCH[w] ?? FROM_LABEL[w] ?? w;
}

/** La clé d'un marqueur → son nom en français : « stun » → « étourdissement », « âge » → « âge ». */
export function counterLabel(key: string): string {
  return LABELS[key] ?? key;
}
