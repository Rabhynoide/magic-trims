/**
 * Fusion (701.42, 712.4) : les cartes résultat d'une fusion ne sont pas dans les decks (elles sont au dos des deux cartes à fusionner) :
 * leur texte Oracle (Scryfall) est gardé ici, comme les donjons, et lu comme tout le reste.
 */
import type { CardData } from "./types.js";

interface MeldResult {
  name: string;
  typeLine: string;
  oracleText: string;
  power?: string;
  toughness?: string;
  loyalty?: string;
  colors: string[];
  keywords: string[];
}

const MELD_RESULTS: Record<string, MeldResult> = {
  "Hanweir, the Writhing Township": {"name": "Hanweir, the Writhing Township", "typeLine": "Legendary Creature — Eldrazi Ooze", "oracleText": "Trample, haste\nWhenever Hanweir attacks, create two 3/2 colorless Eldrazi Horror creature tokens that are tapped and attacking.", "power": "7", "toughness": "4", "colors": [], "keywords": ["Haste", "Trample"]},
  "Mishra, Lost to Phyrexia": {"name": "Mishra, Lost to Phyrexia", "typeLine": "Legendary Artifact Creature — Phyrexian Artificer", "oracleText": "Whenever Mishra enters or attacks, choose three —\n• Target opponent discards two cards.\n• Mishra deals 3 damage to any target.\n• Destroy target artifact or planeswalker.\n• Creatures you control gain menace and trample until end of turn.\n• Creatures you don't control get -1/-1 until end of turn.\n• Create two tapped Powerstone tokens.", "power": "9", "toughness": "9", "colors": ["B", "R"], "keywords": []},
  "Titania, Gaea Incarnate": {"name": "Titania, Gaea Incarnate", "typeLine": "Legendary Creature — Elemental Avatar", "oracleText": "Reach, vigilance, trample, haste\nTitania's power and toughness are each equal to the number of lands you control.\nWhen Titania enters, return all land cards from your graveyard to the battlefield tapped.\n{3}{G}: Put four +1/+1 counters on target land you control. It becomes a 0/0 Elemental creature with haste. It's still a land.", "power": "*", "toughness": "*", "colors": ["G"], "keywords": ["Reach", "Vigilance", "Haste", "Trample"]},
  "Ragnarok, Divine Deliverance": {"name": "Ragnarok, Divine Deliverance", "typeLine": "Legendary Creature — Beast Avatar", "oracleText": "Reach, vigilance, menace, trample, haste\nWhen Ragnarok dies, destroy target permanent and return target nonlegendary permanent card from your graveyard to the battlefield.", "power": "7", "toughness": "6", "colors": ["B", "G"], "keywords": ["Reach", "Vigilance", "Haste", "Trample", "Menace"]},
  "Chittering Host": {"name": "Chittering Host", "typeLine": "Creature — Eldrazi Horror", "oracleText": "Haste\nMenace (This creature can't be blocked except by two or more creatures.)\nWhen this creature enters, other creatures you control get +1/+0 and gain menace until end of turn.", "power": "5", "toughness": "6", "colors": [], "keywords": ["Haste", "Menace"]},
  "Urza, Planeswalker": {"name": "Urza, Planeswalker", "typeLine": "Legendary Planeswalker — Urza", "oracleText": "You may activate the loyalty abilities of Urza twice each turn rather than only once.\n+2: Artifact, instant, and sorcery spells you cast this turn cost {2} less to cast. You gain 2 life.\n+1: Draw two cards, then discard a card.\n0: Create two 1/1 colorless Soldier artifact creature tokens.\n−3: Exile target nonland permanent.\n−10: Artifacts and planeswalkers you control gain indestructible until end of turn. Destroy all nonland permanents.", "loyalty": "7", "colors": ["U", "W"], "keywords": []},
  "Brisela, Voice of Nightmares": {"name": "Brisela, Voice of Nightmares", "typeLine": "Legendary Creature — Eldrazi Angel", "oracleText": "Flying, first strike, vigilance, lifelink\nYour opponents can't cast spells with mana value 3 or less.", "power": "9", "toughness": "10", "colors": [], "keywords": ["Flying", "Lifelink", "Vigilance", "First strike"]},
};

/** Les sept paires de cartes à fusionner (712.5), par carte résultat. */
const MELD_PAIRS: Record<string, readonly [string, string]> = {
  "Chittering Host": ["Midnight Scavengers", "Graf Rats"],
  "Hanweir, the Writhing Township": ["Hanweir Garrison", "Hanweir Battlements"],
  "Brisela, Voice of Nightmares": ["Bruna, the Fading Light", "Gisela, the Broken Blade"],
  "Mishra, Lost to Phyrexia": ["Phyrexian Dragon Engine", "Mishra, Claimed by Gix"],
  "Urza, Planeswalker": ["The Mightstone and Weakstone", "Urza, Lord Protector"],
  "Titania, Gaea Incarnate": ["Argoth, Sanctum of Nature", "Titania, Voice of Gaea"],
  "Ragnarok, Divine Deliverance": ["Fang, Fearless l'Cie", "Vanille, Cheerful l'Cie"],
};
const MELD_CARDS = new Set(Object.values(MELD_PAIRS).flat());

/** 701.42b : ces deux cartes (leur vrai nom, pas celui d'une copie) forment-elles la paire de cette carte résultat ? */
export function isMeldPair(into: string, a: string, b: string): boolean {
  const pair = MELD_PAIRS[into];
  return !!pair && a !== b && pair.includes(a) && pair.includes(b);
}

/** Une carte à fusionner est une carte double face (712.1), même si Scryfall ne lui donne qu'une face. */
export function isMeldCard(name: string | undefined): boolean {
  return name !== undefined && MELD_CARDS.has(name);
}

/** Les données de la carte résultat d'une fusion (dans `g.cardData`), ou `undefined` si elle n'est pas connue. */
export function meldResultData(name: string, manaValue: number): CardData | undefined {
  const r = MELD_RESULTS[name];
  if (!r) return undefined;
  const id = `meld:${name}`;
  return {
    id,
    oracleId: id,
    name: r.name,
    manaCost: "",
    manaValue,
    typeLine: r.typeLine,
    oracleText: r.oracleText,
    colors: r.colors,
    colorIdentity: r.colors,
    keywords: r.keywords,
    ...(r.power !== undefined ? { power: r.power, toughness: r.toughness } : {}),
    ...(r.loyalty !== undefined ? { loyalty: r.loyalty } : {}),
    commanderLegality: "legal",
    set: "meld",
    collectorNumber: "0",
  };
}
