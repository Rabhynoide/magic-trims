/**
 * Préconstruits, partie 5d : les cartes qui manquaient à huit decks.
 *
 * Comme `precons-lot5c.ts` : relecture d'un texte que les autres lecteurs n'ont pas lu, donc une lecture existante ne change jamais.
 * Motifs sur le texte entier (le nom de la carte est `~`). Exécution : `spell-exec/precons-lot5d.ts`.
 */
import type { Amount, Effect, SpellEffects, TargetSpec } from "../effects-types.js";
import type { OpLot5d } from "../effects-types-effets-40.js";
import { capacitesLisibles } from "../effects-helpers.js";
import { selfToTilde } from "../text.js";
import { parseSpellEffects } from "../effects.js";

type Lire = (texte: string) => SpellEffects;

const complet = (r: SpellEffects): boolean => r.unknown.length === 0 && r.effects.length > 0;
const lot = (op: OpLot5d): Effect => ({ type: "preconsLot5d", op });
const lu = (effects: Effect[], targets: TargetSpec[] = []): SpellEffects => ({ effects, targets, unknown: [] });
const majuscule = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** « the number of differently named lands you control », compté à la résolution (608.2h). */
const TERRAINS_DE_NOMS_DIFFERENTS: Amount = { q: { count: { kind: "namedLands" } } };
const SOI = "(?:~|this (?:creature|artifact|enchantment|token|permanent))";

type Motif = [RegExp, (m: RegExpExecArray, lire: Lire) => SpellEffects | null];

const MOTIFS: Motif[] = [
  // Curie : une copie sans durée de la créature exilée pour le coût, telle qu'elle était (608.2h).
  [new RegExp(`^${SOI} becomes a copy of the exiled creature, except it has "([^"]+)"\\.?$`, "i"), (m) => {
    const capacites = [majuscule(m[1]!)];
    return capacitesLisibles(capacites) ? lu([lot({ op: "devenirLExilee", capacites })]) : null;
  }],
  // Synth Eradicator.
  [/^(exile the top card of your library\.) You may get ((?:\{E\})+)\. If you don't, you may play that card this turn\.$/i, (m, lire) => {
    const r = lire(majuscule(m[1]!));
    return complet(r) ? { ...r, effects: [...r.effects, lot({ op: "energieOuJouer", energie: m[2]!.length / 3 })] } : null;
  }],
  // C.A.M.P. : la couleur de la créature est lue à la résolution, le mana est celui de l'événement.
  [/^(put a \+1\/\+1 counter on target creature you control\.) If that creature shares a color with the mana that land produced, create a Junk token\.$/i, (m, lire) => {
    const r = lire(majuscule(m[1]!));
    return complet(r) && r.targets.length === 1 ? { ...r, effects: [...r.effects, lot({ op: "junkSiCouleurDuMana", target: 0 })] } : null;
  }],
  // Hofri Ghostforge : la capacité donnée au jeton (la carte liée est notée à la création, `jetons-copies.ts`).
  [/^return the exiled card to its owner's graveyard\.$/i, () => lu([lot({ op: "rendreLaCarteLiee" })])],
  // Quintorius, Loremaster.
  [/^Choose target card exiled with ~\. You may cast that card this turn without paying its mana cost\. If that spell would be put into a graveyard, put it on the bottom of its owner's library instead\.$/i, () =>
    lu([lot({ op: "lancerGratuitPuisDessous", target: 0 })], [{ label: "carte exilée avec cette source", exiledWithSource: {} }])],
  // Spirit of Resilience.
  [new RegExp(`^(put a \\+1/\\+1 counter on ${SOI}), then you may have ${SOI} become a copy of an artifact or creature card from among those cards until end of turn\\.$`, "i"), (m, lire) => {
    const r = lire(`${majuscule(m[1]!)}.`);
    return complet(r) ? { ...r, effects: [...r.effects, lot({ op: "copierUneDuLot" })] } : null;
  }],
  // Commander Spock.
  [/^reveal the top card of your library\. You may cast that card without paying its mana cost if that spell's mana value is equal to or less than the number of differently named lands you control\. If it's a land card, you may put it onto the battlefield tapped\. If that card is still on top of your library, draw a card\.$/i, () =>
    lu([lot({ op: "revelerLancerPoserOuPiocher", limite: TERRAINS_DE_NOMS_DIFFERENTS })])],
  // Chief Montgomery Scott : X est compté à la résolution, avant l'arrivée.
  [/^You may put a creature or Spacecraft card from your hand onto the battlefield\. It enters with X additional \+1\/\+1 counters on it if it's a creature and X additional charge counters on it if it's a Spacecraft, where X is the number of differently named lands you control\.$/i, () =>
    lu([lot({
      op: "poserAvecMarqueurs",
      filtre: { types: [], notTypes: [], anyOf: [{ types: ["creature"], notTypes: [] }, { types: [], notTypes: [], subtype: "Spacecraft" }] },
      nombre: TERRAINS_DE_NOMS_DIFFERENTS,
      marqueurs: [{ sorte: "+1/+1", siType: "Creature" }, { sorte: "charge", siType: "Spacecraft" }],
    })])],
  // The Guardian of Forever : « that card » est la créature sacrifiée pour le coût.
  [/^Return that card to the battlefield under its owner's control at the beginning of the next end step\.$/i, () => lu([lot({ op: "sacrifieeRevientALaFin" })])],
  // Lorcan, Warlock Collector : 0 point de vie peut être payé (119.4).
  [/^you may pay life equal to its mana value\. If you do, put it onto the battlefield under your control\. (?:It's|It is) an? ([A-Z][a-z]+) in addition to its other types\.$/i, (m) =>
    lu([lot({ op: "payerSaValeurEnVie" }), { type: "returnEventCard", tapped: false, owner: false, setCreatureTypes: [m[1]!], inAddition: true, ifPaid: true }])],
  [/^Each opponent exiles cards from the top of their library until they exile a nonland card\. You may cast any number of spells from among those nonland cards without paying their mana costs\.$/i, () =>
    lu([lot({ op: "exilerJusquAUnSort" }), { type: "castFree", from: "thisWay", filter: {}, any: true }])],
  // Dead Man's Chest.
  [/^exile cards equal to its power from the top of its owner's library\. You may cast spells from among those cards for as long as they remain exiled, and mana of any type can be spent to cast them\.$/i, () =>
    lu([lot({ op: "exilerSelonForceChezProprietaire" }), { type: "permissionExil", from: "thisWay", until: "exiled", castOnly: true, anyType: true }])],
  // Goblin Welder : la carte est dans le cimetière du joueur qui contrôle l'artefact.
  [/^Choose target artifact a player controls and target artifact card in that player's graveyard\. If both targets are still legal as this ability resolves, that player simultaneously sacrifices the artifact and returns the artifact card to the battlefield\.$/i, () =>
    lu([lot({ op: "souder" })], [
      { label: "artefact", permanent: { types: ["artifact"], notTypes: [] }, memeControleurs: true },
      { label: "carte d'artefact du cimetière du même joueur", graveyard: { types: ["artifact"], whose: "any" }, memeControleurs: true },
    ])],
  // Volcanic Offering : l'adversaire de chaque effet est choisi en lançant le sort ; il peut viser la même chose que toi.
  [/^(Destroy target nonbasic land you don't control) and target nonbasic land of an opponent's choice you don't control\. (~ deals (\d+) damage to target creature you don't control) and \d+ damage to target creature of an opponent's choice you don't control\.$/i, (m, lire) => {
    const [a, b] = [lire(`${m[1]!}.`), lire(`${m[2]!}.`)];
    const [terrain, creature] = [a.targets[0], b.targets[0]];
    if (!complet(a) || !complet(b) || a.targets.length !== 1 || b.targets.length !== 1 || !terrain || !creature) return null;
    const detruire = a.effects[0]!;
    const blesser = b.effects[0]!;
    if (detruire.type !== "destroy" || blesser.type !== "damage") return null;
    const adverse = (t: TargetSpec): TargetSpec => ({ ...t, label: `${t.label} (au choix d'un adversaire)`, parAdversaire: true, adversaireAuChoix: true });
    return lu([detruire, { ...detruire, target: 2 }, { ...blesser, target: 1 }, { ...blesser, target: 3 }], [terrain, creature, adverse(terrain), adverse(creature)]);
  }],
  [/^Choose target player and another target player\. The first player controls the second player during the second player's next turn, and the second player controls the first player during the first player's next turn\.$/i, () =>
    lu([lot({ op: "controlesCroises" })], [{ label: "joueur", player: true, distinct: true }, { label: "autre joueur", player: true, distinct: true }])],
  [/^Exile all creature cards from target player's graveyard in a face-down pile, shuffle that pile, then manifest those cards\.$/i, () => lu([lot({ op: "manifesterLeCimetiere", target: 0 })], [{ label: "joueur", player: true }])],
  [/^Starting with you, each player separates all permanents they control into three piles\. Then each player chooses one of their piles at random and sacrifices those permanents\.$/i, () => lu([lot({ op: "troisPiles" })])],
  // Titan's Presence, Calamity of the Titans : la carte révélée est notée en payant le coût (`CardInstance.revelee`).
  [/^Exile target creature if its power is less than or equal to the revealed card's power\.$/i, (_, lire) => {
    const r = lire("Exile target creature.");
    return complet(r) && r.targets.length === 1 ? lu([lot({ op: "exilerSelonRevelee", target: 0 })], r.targets) : null;
  }],
  [/^Exile each creature and planeswalker with mana value less than the revealed card's mana value\.$/i, () => lu([lot({ op: "exilerSousLaRevelee" })])],
];

/** Mots-clés et coûts lus à part : mis de côté pour les motifs, puis relus. */
const LIGNES_A_PART = /^(?:(?:Casualty|Foretell|Flashback|Overload|Cycling|Rebound|Strive|(?:This spell|~) costs)\b|As an additional cost to cast (?:this spell|~),).*$/gim;

export function relirePreconsLot5d(oracleText: string, cardName: string, lire: Lire): SpellEffects | null {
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
export function corpsPreconsLot5d(texte: string): SpellEffects | null {
  const res = relirePreconsLot5d(majuscule(texte), "~", (t) => parseSpellEffects(t, "~"));
  return res && complet(res) ? res : null;
}
