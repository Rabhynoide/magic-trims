/** Cartes Commander manquantes, lot O1 (remplacements) : statiques que rien d'autre ne lit (appelé par `lireStatiquesEnDernier`, après `statiques-manquantes-s1.ts`). */
import { parsePermanentSubject } from "../statics-filtres.js";
import type { StaticAbility, StaticCondition } from "../statics-types.js";

const LETTRE: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };

type Lire = (ligne: string) => StaticAbility | null;

/** 205.3j : les types de planeswalker. */
const TYPES_DE_PLANESWALKER =
  "Ajani Aminatou Angrath Arlinn Ashiok Bahamut Basri Bolas Calix Chandra Comet Dack Dakkon Daretti Davriel Dellian Dihada Domri Dovin Ellywick Elminster Elspeth Estrid Freyalise Garruk Gideon Grist Guff Huatli Jace Jared Jaya Jeska Kaito Karn Kasmina Kaya Kiora Koth Liliana Lolth Lukka Minsc Mordenkainen Nahiri Narset Niko Nissa Nixilis Oko Quintorius Ral Rowan Saheeli Samut Sarkhan Serra Sivitri Sorin Szat Tamiyo Tasha Teferi Teyo Tezzeret Tibalt Tyvar Ugin Urza Venser Vivien Vraska Vronos Will Windgrace Wrenn Xenagos Yanggu Yanling Zariel".split(" ");

export function lireStatiqueManquantesO1(ligne: string, lire: Lire): StaticAbility[] | null {
  const l = ligne.trim().replace(/ \([^)]*\)/g, "").replace(/\.$/, "");
  let m: RegExpExecArray | null;

  // --- Mana ---
  // Mycosynth Lattice.
  if (/^all cards that aren't on the battlefield, spells, and permanents are colorless$/i.test(l)) {
    const st = lire("All permanents are colorless");
    return st && [st, { kind: "toutIncolore" }];
  }
  if (/^players may spend mana as though it were mana of any color$/i.test(l)) return [{ kind: "depenseLibre", tous: true }];
  // Agatha's Soul Cauldron.
  if (/^you may spend mana as though it were mana of any color to activate abilities of creatures you control$/i.test(l)) return [{ kind: "activationsToutesCouleurs", tesCreatures: true }];
  if ((m = /^(creatures you control with \+1\/\+1 counters on them) have all activated abilities of all creature cards exiled with ~$/i.exec(l))) {
    const pour = parsePermanentSubject(m[1]!);
    return pour && [{ kind: "imprintAbilities", activees: { zone: "exileAvecElle", type: "creature" }, pour }];
  }
  // Drana and Linvala.
  if (/^~ has all activated abilities of all creatures your opponents control\. you may spend mana as though it were mana of any color to activate those abilities$/i.test(l))
    return [{ kind: "imprintAbilities", activees: { zone: "creaturesAdverses" } }, { kind: "activationsToutesCouleurs" }];
  // Quicksilver Elemental.
  if ((m = /^you may spend (white|blue|black|red|green) mana as though it were mana of any color to pay the activation costs of ~'s abilities$/i.exec(l))) return [{ kind: "activationsToutesCouleurs", de: LETTRE[m[1]!.toLowerCase()]! }];
  // Ozai.
  if ((m = /^~ has (.+) as long as you have (\w+) or more unspent mana$/i.exec(l))) {
    const st = lire(`~ has ${m[1]!} as long as you have ${m[2]!} or more cards in hand`);
    const min = st?.kind === "conditionalSelf" && st.condition.kind === "player" ? st.condition.min : undefined;
    return st?.kind === "conditionalSelf" && min !== undefined ? [{ ...st, condition: { kind: "count", count: { kind: "manaEnReserve" }, min } }] : null;
  }
  // Damping Sphere.
  if ((m = /^each spell a player casts costs \{(\d+)\} more to cast for each other spell that player has cast this turn$/i.exec(l)))
    return [{ kind: "costReduction", amount: -parseInt(m[1]!, 10), colors: [], types: [], notTypes: [], everyone: true, parSortLance: true }];

  // --- Flash ---
  // Fated Clash.
  if (/^you may cast ~ as though it had flash if a creature is attacking and a creature is blocking$/i.test(l)) {
    const un = (quoi: { attacking: true } | { blocking: true }): StaticCondition => ({ kind: "count", count: { kind: "permanents", filter: { types: ["creature"], whose: "all", ...quoi } }, min: 1 });
    return [{ kind: "selfFlash", when: { kind: "all", conds: [un({ attacking: true }), un({ blocking: true })] } }];
  }
  if (/^you may cast the first creature spell you cast each turn as though it had flash$/i.test(l)) return [{ kind: "flashFor", types: ["creature"], premierDuTour: true }];
  if ((m = /^(the first creature spell you cast each turn costs \{\d+\} less to cast) and can be cast as though it had flash$/i.exec(l))) {
    const st = lire(m[1]!);
    return st && [st, { kind: "flashFor", types: ["creature"], premierDuTour: true }];
  }

  // --- Défense talismanique et garde ---
  if (/^creatures your opponents control can be the targets of spells and abilities as though they didn't have hexproof\. ward abilities of those creatures don't trigger$/i.test(l)) return [{ kind: "malgreTalisman", parTous: true, sansGarde: true }];
  if (/^creatures your opponents control with hexproof can be the targets of spells and abilities you control as though they didn't have hexproof$/i.test(l)) return [{ kind: "malgreTalisman" }];

  // --- Combat et blessures ---
  if (/^as long as you have 0 or less life, all damage is dealt to you as though its source had infect$/i.test(l)) return [{ kind: "infectSansPv" }];
  if (/^all creatures can attack your opponents and planeswalkers your opponents control as though those creatures had haste$/i.test(l)) return [{ kind: "attackAsHaste", contreTesAdversaires: true }];
  if (/^tapped creatures you control can block as though they were untapped$/i.test(l)) return [{ kind: "bloqueEngagee" }];
  if ((m = /^creatures attacking enchanted player have ([a-z ]+)$/i.exec(l))) return [{ kind: "anthem", filters: [{ types: ["creature"], whose: "all", attaque: "enchante" }], keywords: [m[1]!.toLowerCase()], power: 0, toughness: 0 }];
  // Deification.
  if (/^as ~ enters, choose a planeswalker type$/i.test(l)) return [{ kind: "chooseType", what: "option", options: TYPES_DE_PLANESWALKER }];
  if (/^as long as you control a creature, if damage dealt to a planeswalker you control of the chosen type would result in all loyalty counters on it being removed, instead all but one of those counters are removed$/i.test(l)) return [{ kind: "dernierLoyaute" }];

  // --- Permissions ---
  // Azula.
  if (/^during your turn, you may cast cards exiled with ~ and you may cast them as though they had flash\. mana of any type can be spent to cast those spells$/i.test(l))
    return [{ kind: "permissionDeJouer", zone: "exilAvec", quand: "tonTour", sorts: [{}], avec: { flash: true }, toutMana: "type" }];
  // Intellect Devourer.
  if (/^you may play lands and cast spells from among cards exiled with ~\. if you cast a spell this way, you may spend mana as though it were mana of any color to cast it$/i.test(l))
    return [{ kind: "permissionDeJouer", zone: "exilAvec", terrains: [{}], sorts: [{}], toutMana: "couleur" }];
  // Uba Mask.
  if (/^each player may play lands and cast spells from among cards they exiled with ~ this turn$/i.test(l))
    return [{ kind: "permissionDeJouer", zone: "exilAvec", chacun: true, parExileur: true, exileeCeTour: true, terrains: [{}], sorts: [{}] }];

  // --- Pioche ---
  if (/^if a player would draw a card, that player exiles that card face up instead$/i.test(l)) return [{ kind: "drawReplace", rep: { who: "player", effets: [{ type: "exileTop", who: "you", count: 1 }] } }];
  // Archmage Ascension.
  if ((m = /^(as long as .+, )if you would draw a card, you may instead search your library for a card, put that card into your hand, then shuffle$/i.exec(l))) {
    const st = lire(`${m[1]!}if you would draw a card, instead draw two cards`);
    return st?.kind === "drawReplace"
      ? [{ ...st, rep: { who: "you", may: true, effets: [{ type: "topSearch", who: "you", zones: ["library"], lots: [{ max: 1 }] }, { type: "topTake", max: 1, to: "hand" }, { type: "topShuffle" }] } }]
      : null;
  }
  // Scion of Halaster.
  if (/^the first time you would draw a card each turn, instead look at the top two cards of your library\. put one of them into your graveyard and the other back on top of your library\. then draw a card$/i.test(l))
    return [{ kind: "drawReplace", rep: { who: "you", firstEachTurn: true, effets: [{ type: "manquantesO1", op: { op: "trierPuisPiocher" } }] } }];
  // Island Sanctuary.
  if (/^if you would draw a card during your draw step, instead you may skip that draw\. if you do, until your next turn, you can't be attacked except by creatures with flying and\/or islandwalk$/i.test(l))
    return [{ kind: "drawReplace", rep: { who: "you", may: true, etapeDePioche: true, effets: [{ type: "emblem", text: "Creatures without flying or islandwalk can't attack you.", duration: "untilYourNextTurn" }] } }];
  // Zur's Weirding.
  if ((m = /^if a player would draw a card, they reveal it instead\. then any other player may pay (\d+) life\. if a player does, put that card into its owner's graveyard\. otherwise, that player draws a card$/i.exec(l)))
    return [{ kind: "drawReplace", rep: { who: "player", effets: [{ type: "manquantesO1", op: { op: "piocheDisputee", pv: parseInt(m[1]!, 10) } }] } }];
  if (/^players play with their hands revealed$/i.test(l)) return [{ kind: "mainsRevelees" }];

  // Guile.
  if (/^if a spell or ability you control would counter a spell, instead exile that spell and you may play that card without paying its mana cost$/i.test(l)) return [{ kind: "contreExile" }];
  return null;
}

/**
 * Pulmonic Sliver, Scion of Halaster : un remplacement donné à un groupe (« All Slivers have "If this permanent would be put into a graveyard, …" ») :
 * le même remplacement, appliqué par permanent du groupe. Lu avant le texte donné ordinaire, qui ne porte pas de remplacement.
 */
export function remplacementDonne(l: string, lire: Lire): StaticAbility | null {
  const m = /^(.+) have "((?:If (?:this permanent|~)|The first time you) would [^"]+)"\.?$/.exec(l);
  if (!m) return null;
  const pour = parsePermanentSubject(m[1]!);
  const corps = lireStatiqueManquantesO1(m[2]!.replace(/\.$/, ""), lire)?.[0] ?? lire(m[2]!);
  if (pour && corps?.kind === "graveyardReplace" && corps.rep.self && corps.rep.facultatif) return { ...corps, rep: { to: corps.rep.to, facultatif: true, groupe: pour } };
  if (pour && corps?.kind === "drawReplace" && !corps.when) return { ...corps, rep: { ...corps.rep, porteurs: pour } };
  return null;
}
