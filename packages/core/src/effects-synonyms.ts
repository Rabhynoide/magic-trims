/**
 * Synonymes : tournures Oracle équivalentes, ramenées à la forme que les motifs savent lire.
 * C'est la première brique du vocabulaire d'une grammaire : chaque motif futur n'a plus qu'une forme à prévoir.
 *
 * Deux niveaux, chacun une table simple (id, exemple de carte, réécriture) :
 * - `LINE_SYNONYMS` : une ligne devient une ou plusieurs lignes (« When ~ enters or dies, X » → deux déclencheurs) ;
 *   appliquée avant la lecture des capacités d'une carte permanente (`parsePermanentAbilities`) ;
 * - `SENTENCE_SYNONYMS` : une phrase est réécrite (« one or two target creatures » → « up to two target creatures ») ;
 *   essayée en dernier recours par `parseSpellEffects`, sur une phrase qu'aucun motif ne lit : une lecture existante ne change jamais.
 *
 * Règle d'ajout : un exemple Oracle exact, un test dans `synonyms.test.ts`, puis mesure sur toutes les cartes (scripts/photo-moteur) :
 * zéro baisse de niveau. Une réécriture qui fait régresser une carte est retirée.
 */

/** Évènements d'un déclencheur « When X <évènement> or <évènement>, … » (603.2 : chaque évènement déclenche la capacité séparément). */
const EVENT = "enters|dies|attacks|blocks|leaves the battlefield|becomes tapped|becomes blocked|is put into a graveyard from the battlefield|is turned face up|becomes the target of a spell or ability";

export interface Synonym {
  id: string;
  /** Carte d'exemple (Oracle exact de la ligne ou de la phrase). */
  example: string;
  from: RegExp;
  to: string;
}

export const LINE_SYNONYMS: Synonym[] = [
  {
    id: "declencheur-deux-evenements",
    example: "When this creature enters or dies, surveil 1.",
    from: new RegExp(`^((?:When|Whenever) [^,]+?) (${EVENT}) or (${EVENT}), (.+)$`, "i"),
    to: "$1 $2, $4\n$1 $3, $4",
  },
];

export const SENTENCE_SYNONYMS: Synonym[] = [
  { id: "un-ou-deux", example: "Tap one or two target creatures.", from: /\bone or two\b/gi, to: "up to two" },
  { id: "cette-carte", example: "When enchanted creature dies, return that card to its owner's hand.", from: /\bthat card\b/gi, to: "it" },
  { id: "ces-cartes", example: "Exile the top two cards of your library. You may play those cards this turn.", from: /\bthose cards\b/gi, to: "them" },
  { id: "cette-creature", example: "Put a +1/+1 counter on target creature you control. Then that creature fights target creature you don't control.", from: /\bthat creature\b/gi, to: "it" },
  { id: "melanger", example: "{2}, {T}: Shuffle your library.", from: /\bshuffle your library\b/gi, to: "shuffle" },
];

/** Les lignes qui remplacent `line` (une seule si aucun synonyme ne s'applique). */
export function rewriteLine(line: string): string[] {
  for (const s of LINE_SYNONYMS) {
    if (s.from.test(line)) return line.replace(s.from, s.to).split("\n");
  }
  return [line];
}

/** La phrase réécrite, ou `null` si aucun synonyme ne s'applique. */
export function rewriteSentence(sentence: string): string | null {
  let out = sentence;
  for (const s of SENTENCE_SYNONYMS) out = out.replace(s.from, s.to);
  return out === sentence ? null : out;
}
