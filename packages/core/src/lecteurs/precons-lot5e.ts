/**
 * Préconstruits, partie 5e : les cartes qui manquaient à cinq decks.
 *
 * Comme `precons-lot5d.ts` : relecture d'un texte que les autres lecteurs n'ont pas lu, donc une lecture existante ne change jamais.
 * Motifs sur le texte entier (le nom de la carte est `~`). Exécution : `spell-exec/precons-lot5e.ts`.
 */
import type { Effect, SpellEffects, TargetSpec } from "../effects-types.js";
import type { OpLot5e } from "../effects-types-effets-41.js";
import { capacitesLisibles } from "../effects-helpers.js";
import { parseStaticCondition } from "../statics-conditions.js";
import { NUMBER_WORDS, selfToTilde } from "../text.js";
import { parseSpellEffects } from "../effects.js";

type Lire = (texte: string) => SpellEffects;

const complet = (r: SpellEffects): boolean => r.unknown.length === 0 && r.effects.length > 0;
const lot = (op: OpLot5e): Effect => ({ type: "preconsLot5e", op });
const lu = (effects: Effect[], targets: TargetSpec[] = []): SpellEffects => ({ effects, targets, unknown: [] });
const majuscule = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const SOI = "(?:~|this (?:creature|artifact|enchantment|vehicle|permanent|case))";

type Motif = [RegExp, (m: RegExpExecArray, lire: Lire) => SpellEffects | null];

const MOTIFS: Motif[] = [
  // Dispersal : les renvois en même temps, puis les défausses (101.4).
  [/^Each opponent returns a nonland permanent they control with the greatest mana value among permanents they control to its owner's hand, then (discards a card)\.$/i, (m, lire) => {
    const r = lire(`Each opponent ${m[1]!}.`);
    return complet(r) && r.targets.length === 0 ? { ...r, effects: [lot({ op: "rendreLePlusCher" }), ...r.effects] } : null;
  }],
  // Foreboding Steamboat.
  [new RegExp(`^each player chooses (\\w+) nontoken, non-Vehicle creatures they control\\. Exile them until ${SOI} leaves the battlefield\\.$`, "i"), (m) => {
    const nombre = NUMBER_WORDS[m[1]!.toLowerCase()];
    return nombre ? lu([lot({ op: "exilerDesCreaturesChacun", nombre })]) : null;
  }],
  [/^put a card exiled with (?:it|~) into its owner's graveyard\. If you do, ([^.]+\.)$/i, (m, lire) => {
    const r = lire(majuscule(m[1]!));
    return complet(r) && r.targets.length === 0 ? lu([lot({ op: "exileeAuCimetiere" }), ...r.effects.map((e) => ({ ...e, ifPaid: true }) as Effect)]) : null;
  }],
  // Case (719.3a), réécrit par `triggers-permanents.ts`.
  [new RegExp(`^${SOI} becomes solved\\.$`, "i"), () => lu([lot({ op: "resoudreLAffaire" })])],
  // Stilt-Man, Towering Terror.
  [/^gain control of target noncreature, nonland permanent (that player controls until the end of your next turn\.) It gains "([^"]+)" until the end of your next turn\.$/i, (m, lire) => {
    const r = lire(`Gain control of target artifact ${m[1]!}`);
    const capacite = m[2]!.replace(/\.?$/, ".");
    const cible = r.targets[0];
    if (!complet(r) || r.targets.length !== 1 || !cible?.permanent || !capacitesLisibles([capacite])) return null;
    return lu([...r.effects, lot({ op: "donnerJusquAFinDeTonProchainTour", target: 0, capacite })], [{ ...cible, label: "permanent ni créature ni terrain", permanent: { ...cible.permanent, types: [], notTypes: ["creature", "land"] } }]);
  }],
  // Sudden Substitution : le nouveau contrôleur du sort choisit les cibles.
  [/^Exchange control of target noncreature spell and target creature\. Then the spell's controller may choose new targets for it\.$/i, () =>
    lu([lot({ op: "echangerSortEtCreature", sort: 0, creature: 1 })], [
      { label: "sort non-créature", spell: { types: [], notTypes: ["creature"] } },
      { label: "créature", permanent: { types: ["creature"], notTypes: [] } },
    ])],
  // Boltbender.
  [/^you may choose new targets for any number of other spells and\/or abilities\.$/i, () => lu([lot({ op: "nouvellesCibles" })])],
  // Showstopping Surprise : la force est celle de la créature retournée (608.2h).
  [/^(Choose target creature you control\.) Turn it face up if it's face down\. Then (it deals damage equal to its power to each other creature\.)$/i, (m, lire) => {
    const r = lire(`${m[1]!} ${majuscule(m[2]!)}`);
    return complet(r) && r.targets.length === 1 ? { ...r, effects: [lot({ op: "retournerVisible", target: 0 }), ...r.effects] } : null;
  }],
];

/** Mots-clés et coûts lus à part : mis de côté pour les motifs, puis relus. */
const LIGNES_A_PART = /^(?:Split second\b|(?:This spell|~) costs\b).*$/gim;

/** Typhoid Mary : « choose one at random. If you discarded a card this turn, you choose one instead. » (700.2b : décidé en mettant la capacité sur la pile). */
const RE_HASARD_OU_CHOIX = /^(choose one at random)\. If ([^.•]+), you choose one instead\.\s*(•[\s\S]+)$/i;

export function relirePreconsLot5e(oracleText: string, cardName: string, lire: Lire): SpellEffects | null {
  const hasard = RE_HASARD_OU_CHOIX.exec(oracleText.trim());
  if (hasard) {
    const cond = parseStaticCondition(hasard[2]!);
    const r = cond ? lire(`${hasard[1]!}.\n${hasard[3]!}`) : null;
    return cond && r?.modes && r.unknown.length === 0 ? { ...r, modes: { ...r.modes, random: true, choixSi: cond } } : null;
  }
  if (/^•|\n•/.test(oracleText)) return null;
  const entier = selfToTilde(oracleText, cardName).replace(/ \([^)]*\)/g, "").replace(/^\([^)]*\)$/gm, "");
  const aPart = entier.match(LIGNES_A_PART) ?? [];
  const t = entier.replace(LIGNES_A_PART, "").trim().replace(/\s+/g, " ");
  for (const [re, faire] of MOTIFS) {
    const m = re.exec(t);
    if (!m) continue;
    const res = faire(m, lire);
    if (!res) continue;
    if (aPart.length === 0) return res;
    const avec = lire(aPart.join("\n"));
    if (avec.unknown.length > 0) return null;
    return { ...avec, effects: res.effects, targets: res.targets, unknown: [] };
  }
  return null;
}

/** Corps d'une capacité déclenchée que `parseTriggerBody` ne lit pas : seulement les motifs de ce module, lus sur le corps entier. */
export function corpsPreconsLot5e(texte: string): SpellEffects | null {
  const res = relirePreconsLot5e(majuscule(texte), "~", (t) => parseSpellEffects(t, "~"));
  return res && (complet(res) || (res.unknown.length === 0 && !!res.modes)) ? res : null;
}
