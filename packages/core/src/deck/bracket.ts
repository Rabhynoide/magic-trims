import { COMBOS } from "./combos.js";
import { GAME_CHANGERS, MASS_LAND_DENIAL } from "./game-changers.js";
import type { ResolvedDeck } from "./resolve.js";

/**
 * Estimation de la tranche officielle de Commander (Brackets, 1 à 5) d'un deck.
 *
 * Calculable : nombre de « Game Changers », destruction massive de terrains,
 * tours supplémentaires en chaîne. NON calculable ici : les combos à quatre
 * cartes ou plus (les combos de 2 et 3 cartes viennent de `combos.ts`,
 * généré depuis Commander Spellbook), l'intention de la table (tranche 1
 * « Exhibition ») et la tranche 5 (cEDH, d'après le métagame). La tranche
 * rendue est donc un MINIMUM : un deck à combos peut être plus fort.
 */
export interface DeckBracket {
  /** 2 à 4 (1 et 5 relèvent de l'intention, pas du texte des cartes). */
  bracket: 2 | 3 | 4;
  gameChangers: string[];
  massLandDenial: string[];
  /** Nombre de cartes qui donnent un tour supplémentaire. */
  extraTurns: number;
  /** Combos de 2 ou 3 cartes présents dans le deck (« A + B »), d'après Commander Spellbook. */
  combos: string[];
  /** Raisons lisibles, en français. */
  reasons: string[];
}

const GC = new Set(GAME_CHANGERS);
const MLD = new Set(MASS_LAND_DENIAL);
/**
 * Destruction massive de terrains lue dans le texte Oracle : tous les terrains, un type de terrain de base
 * (« Destroy all Islands »), au moins trois terrains sacrifiés par chaque joueur ou détruits sur cibles.
 * Pas les terrains qui ne se dégagent plus (Winter Orb) ni les balayeurs de tous les permanents.
 */
const MLD_TEXT = new RegExp(
  [
    String.raw`\b(destroy|exile) all lands\b|\breturn all lands\b|destroy all artifacts, creatures, and lands`,
    String.raw`\bdestroy all (nonbasic |snow )?(plains|islands|swamps|mountains|forests)\b(?! you control)`,
    String.raw`\beach player sacrifices (all|half|x|three|four|five|six|seven|eight|nine|ten|\d{2,}) (of )?(the |their )?lands\b`,
    String.raw`\b(destroy|exile) (x|three|four|five|six|up to (x|three|four|five|six)) target (nonbasic )?lands\b(?! you control)`,
  ].join("|"),
  "i",
);
const EXTRA_TURN = /\btakes? (an|\w+) extra turns?\b/i;

/** Carte qui donne un tour supplémentaire à elle seule plusieurs fois : rachat, remélange, déclencheur (Walk the Aeons, Nexus of Fate, Medomai…). */
const EXTRA_TURN_RECURRING = /\bbuyback\b|shuffle [^.]* into its owner's library|\b(whenever|at the beginning of)\b[^.]*\btakes? (an|\w+) extra turns?|\bfor each\b[^.]*\bextra turn/i;
/** Remplacement « saute ce tour » (Stranglehold, Ugin's Nexus) : ce n'est pas une carte qui en donne un. */
const EXTRA_TURN_SKIP = /extra turn, that player skips that turn/i;

/** Seuil de tours supplémentaires au-delà duquel on suppose une chaîne. */
const EXTRA_TURN_CHAIN = 3;
/** Avec une carte qui se rejoue, deux cartes suffisent à enchaîner. */
const EXTRA_TURN_CHAIN_RECURRING = 2;

/** Tranche minimale d'après l'étiquette Commander Spellbook du combo. */
const COMBO_TRANCHE = { R: 4, S: 3, P: 3 } as const;
/** Combos indexés par leur première carte (ordre alphabétique) : construit à la première utilisation. */
let combosParCarte: Map<string, { tag: "R" | "S" | "P"; cartes: string[] }[]> | null = null;
function indexCombos() {
  if (combosParCarte) return combosParCarte;
  combosParCarte = new Map();
  for (const ligne of COMBOS) {
    const [tag, ...cartes] = ligne.split("|");
    const liste = combosParCarte.get(cartes[0]!) ?? [];
    liste.push({ tag: tag as "R" | "S" | "P", cartes });
    combosParCarte.set(cartes[0]!, liste);
  }
  return combosParCarte;
}

/** Nom complet puis chaque face (« A // B » : les listes ne citent souvent que la première). */
function nameFaces(name: string): string[] {
  return name.includes(" // ") ? [name, ...name.split(" // ")] : [name];
}

export function deckBracket(deck: ResolvedDeck): DeckBracket {
  return entriesBracket([...deck.commanders, ...deck.cards.map((e) => e.card)]);
}

/** Même calcul pour une liste de cartes (nom et texte Oracle suffisent). */
export function entriesBracket(cards: { name: string; oracleText?: string }[]): DeckBracket {
  const gameChangers: string[] = [];
  const massLandDenial: string[] = [];
  let extraTurns = 0;
  let extraTurnsRecurring = 0;
  const seen = new Set<string>();
  for (const card of cards) {
    if (seen.has(card.name)) continue;
    seen.add(card.name);
    if (nameFaces(card.name).some((n) => GC.has(n))) gameChangers.push(card.name);
    if (nameFaces(card.name).some((n) => MLD.has(n)) || MLD_TEXT.test(card.oracleText ?? "")) massLandDenial.push(card.name);
    const texte = card.oracleText ?? "";
    if (EXTRA_TURN.test(texte) && !EXTRA_TURN_SKIP.test(texte)) {
      extraTurns++;
      if (EXTRA_TURN_RECURRING.test(texte)) extraTurnsRecurring++;
    }
  }
  const combos: string[] = [];
  let comboTranche = 0;
  const noms = new Map<string, string>(); // nom d'une face → nom de la carte du deck
  for (const c of cards) for (const n of nameFaces(c.name)) noms.set(n, c.name);
  const index = indexCombos();
  for (const nom of noms.keys()) {
    for (const { tag, cartes } of index.get(nom) ?? []) {
      if (cartes.every((n) => noms.has(n))) {
        combos.push(cartes.map((n) => noms.get(n)).join(" + "));
        comboTranche = Math.max(comboTranche, COMBO_TRANCHE[tag]);
      }
    }
  }
  const reasons: string[] = [];
  let bracket: 2 | 3 | 4 = 2;
  if (gameChangers.length > 0) {
    bracket = gameChangers.length <= 3 ? 3 : 4;
    reasons.push(`${gameChangers.length} Game Changer${gameChangers.length > 1 ? "s" : ""} : ${gameChangers.join(", ")}`);
  }
  if (massLandDenial.length > 0) {
    bracket = 4;
    reasons.push(`Destruction massive de terrains : ${massLandDenial.join(", ")}`);
  }
  if (extraTurns >= EXTRA_TURN_CHAIN || (extraTurnsRecurring > 0 && extraTurns >= EXTRA_TURN_CHAIN_RECURRING)) {
    bracket = 4;
    reasons.push(`${extraTurns} cartes de tour supplémentaire (chaîne probable)`);
  }
  if (combos.length > 0) {
    if (comboTranche > bracket) bracket = comboTranche as 3 | 4;
    reasons.push(`${combos.length} combo${combos.length > 1 ? "s" : ""} à 2 ou 3 cartes : ${combos.slice(0, 3).join(" ; ")}${combos.length > 3 ? "…" : ""}`);
  }
  return { bracket, gameChangers, massLandDenial, extraTurns, combos, reasons };
}

/** Texte d'infobulle : tranche, raisons et limites du calcul. */
export function bracketTitle(b: DeckBracket, measuredWinRate?: number | null): string {
  const lines = [`Tranche Commander estimée : ${b.bracket === 2 ? "2 (ou 1)" : b.bracket}`];
  lines.push(...(b.reasons.length > 0 ? b.reasons : ["Aucun Game Changer, ni destruction de terrains."]));
  lines.push("Combos de quatre cartes ou plus non détectés : la tranche réelle peut être plus haute.");
  if (measuredWinRate != null) {
    lines.push(`Taux de victoire mesuré en bots (4 joueurs, 25 % = à égalité) : ${measuredWinRate} % (indicatif).`);
  }
  return lines.join("\n");
}

/** Limite de tranche d'une table : entier de 1 à 5 (absente : aucune limite). */
export function isValidMaxBracket(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 5;
}

/**
 * Message de refus si la tranche estimée d'un deck dépasse la limite de la table, sinon `null`.
 * Le calcul est un minimum (combos de quatre cartes ou plus non détectés) : un deck peut être plus fort que son estimation.
 */
export function bracketLimitProblem(bracket: number, maxBracket: number | undefined): string | null {
  if (maxBracket === undefined || bracket <= maxBracket) return null;
  return `Ce deck est estimé à la tranche ${bracket}, mais la table est limitée à la tranche ${maxBracket} au maximum.`;
}
