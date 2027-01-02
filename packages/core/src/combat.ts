/**
 * Combat : caractéristiques des créatures et mots-clés reconnus par le moteur.
 * Fonctions pures, sans modification de la partie.
 */
import { characteristicsBeforePT, computePT, printedState, textBoxOf, withReadOnlyLayers } from "./layers.js";
import { CAN_ATTACK_DESPITE_DEFENDER, CAN_BLOCK_ANY, CANT_ATTACK_ONLY_PLAYER, CANT_ATTACK_PLAYER, extraBlocksOf } from "./text.js";
import { CANT_BE_BLOCKED, motCleDeSortControle, type BlockerMatch, blockTaxFor, combatTaxOn, hasCreatureType, matchesFilter, canAttackAsThoughHaste, staticConditionHolds, cardTypeLine, countValue, creaturesCantAttack, cantAfterDoing, grantedTo, isRingBearer, lostPrintedAbilities, stateHasCreatureType, stateOf, staticsOf, staticsOfData, staticsOfKind, staticsOfOrEmblem, CANT_ATTACK_YOU_ANY, typesDeCreature, type PermFilter } from "./statics.js";
import { battlefield } from "./statics-acces.js";
import { BLOCKS_LANDWALK, BLOCKS_SHADOW, CANT_ATTACK_ALONE, CANT_BE_BLOCKED_BY_PLAYER_PREFIX, CANT_BE_BLOCKED_SAUF_PROPRIETAIRE, lireRestriction } from "./restrictions-combat.js";
import { CANT_BE_BLOCKED_BY_COLOR_PREFIX, CANT_ATTACK, CANT_BLOCK, CANT_BLOCK_PREFIX, CANT_BE_BLOCKED_EXCEPT_DEFENDER, CANT_BE_BLOCKED_EXCEPT_FLYING_REACH, CANT_BE_BLOCKED_EXCEPT_HASTE, CANT_BE_BLOCKED_EXCEPT_TYPE_PREFIX, CANT_BE_BLOCKED_POWER_LE_2, DETAINED } from "./text.js";
import { areTeammates } from "./modes.js";
import { commanderColors } from "./identite-commandant.js";
import { memeNomQue, nomsDeCarte } from "./statics-noms.js";
import type { CardInstance, CardInstanceId, GameState, MotCleDeBlessures, PlayerId } from "./types.js";
import { statiquesEnVigueur } from "./statiques-en-vigueur.js";

export interface CombatState {
  /** Les attaquants ont été déclarés (même aucun). */
  attackersDeclared: boolean;
  /** Attaquant → joueur attaqué. */
  attackers: Record<CardInstanceId, PlayerId>;
  /** Attaquants retirés du combat → le joueur qu'ils attaquaient (508.5a : « defending player » reste ce joueur). */
  formerAttackers?: Record<CardInstanceId, PlayerId>;
  /** Bloqueurs retirés du combat → les attaquants qu'ils bloquaient (Brimaz mort en réponse : « that creature » reste cet attaquant, 608.2h). */
  formerBlockers?: Record<CardInstanceId, CardInstanceId[]>;
  /** Créatures déclarées attaquantes pendant ce combat (508.1), même retirées ensuite (Kytheon : « attacked this combat »). */
  declared?: CardInstanceId[];
  /** Force totale des créatures déclarées attaquantes par chaque joueur, au moment de la déclaration (meute : « creatures with total power 6 or greater »). */
  declaredPower?: Record<PlayerId, number>;
  /** Enrôlement (702.154c) : attaquant → la créature qu'il a enrôlée pendant ce combat. */
  enlisted?: Record<CardInstanceId, CardInstanceId>;
  /** Bandes d'attaquants formées à la déclaration (702.22c), qui durent jusqu'à la fin du combat (702.22e). */
  bands?: CardInstanceId[][];
  /** Créatures dont un autre joueur que d'habitude répartit les blessures (regroupement, 702.22j-k) → ce joueur. */
  damageAssigners?: Record<CardInstanceId, PlayerId>;
  /** Attaquant → planeswalker ou bataille attaqué (le joueur dans `attackers` est alors son contrôleur ou son protecteur). */
  attackTargets?: Record<CardInstanceId, CardInstanceId>;
  /**
   * Répartition des blessures d'un attaquant bloqué par plusieurs créatures, ou qui a le piétinement (règle 510.1c) :
   * blessures pour chaque bloqueur, et pour le joueur / planeswalker / bataille attaqué (piétinement seulement).
   * Proposée par le moteur à la déclaration des bloqueurs ; l'attaquant peut la modifier avant les blessures.
   * Un bloqueur qui bloque plusieurs attaquants (510.1d) y a aussi sa répartition : `blockers` désigne alors ces attaquants.
   */
  damageSplit?: Record<CardInstanceId, { blockers: Record<CardInstanceId, number>; defender: number; /** Thorn Elemental, Zilortha : la répartition « comme si elle n'était pas bloquée » est permise (tout au joueur ou permanent attaqué). */ asUnblocked?: true }>;
  /** Attaquants, puis bloqueurs de plusieurs attaquants (510.1), dont le contrôleur doit encore répartir les blessures : les blessures attendent. */
  damagePending?: CardInstanceId[];
  /** Attaquants dont la répartition est faite pour le passage en cours. */
  damageConfirmed?: CardInstanceId[];
  /**
   * Étapes de blessures qui restent (510.4 : initiative, puis normale), celle en cours comprise tant que ses blessures ne sont pas infligées.
   * Une fois l'étape de l'initiative faite, il reste `["regular"]` : une seconde étape des blessures suit (`secondDamageStepNext`).
   */
  damagePasses?: ("first" | "regular")[];
  /** Attaquants et bloqueurs qui avaient l'initiative ou la double initiative au début de la première étape des blessures (510.4). */
  firstStrikers?: CardInstanceId[];
  /**
   * Bloqueur → les attaquants qu'il bloque, dans l'ordre de la déclaration (un seul, sauf « can block an additional creature » : `blockLimit`).
   * À lire par `blockedBy` et `blockersOf` : une partie enregistrée avant le moteur 261 y garde un identifiant seul.
   */
  blockers: Record<CardInstanceId, CardInstanceId[]>;
  /** Attaquants bloqués au moment de la déclaration (restent bloqués même si le bloqueur disparaît). */
  blocked: CardInstanceId[];
  /** Master Warcraft : le groupe d'attaquants choisi par un autre joueur que le joueur actif ; `refus` : celles dont le joueur actif n'a pas voulu payer le coût d'attaque (508.1d). */
  attaqueChoisie?: { par: PlayerId; ids: CardInstanceId[]; refus?: CardInstanceId[] };
  /** Brutal Hordechief : créatures dont le contrôleur n'a pas voulu payer le coût de blocage choisi par un autre joueur (509.1c). */
  blocagesRefuses?: CardInstanceId[];
  /** Mirri, Weatherlight Duelist : ces joueurs ne peuvent bloquer qu'avec une seule créature à ce combat. */
  unSeulBloqueur?: PlayerId[];
  /** Firkraag : les attaquants qui avaient une obligation d'attaquer à la déclaration (508.1d). */
  devaientAttaquer?: CardInstanceId[];
  /** Joueurs attaqués qui ont déclaré leurs bloqueurs (même aucun). */
  blocksDeclared: PlayerId[];
}

/** Les autres attaquants de la bande de cet attaquant (702.22c ; [] s'il n'est dans aucune bande). */
export function autresDeLaBande(combat: Pick<CombatState, "bands"> | null | undefined, id: CardInstanceId): CardInstanceId[] {
  return (combat?.bands?.find((b) => b.includes(id)) ?? []).filter((x) => x !== id);
}

/** Les attaquants que bloque cette créature ([] si elle ne bloque pas). */
export function blockedBy(combat: Pick<CombatState, "blockers"> | null | undefined, blockerId: CardInstanceId): CardInstanceId[] {
  return listeBloques(combat?.blockers[blockerId]);
}

/** Les attaquants que bloquait une créature retirée du combat (608.2h). */
export function formerlyBlockedBy(combat: Pick<CombatState, "formerBlockers"> | null | undefined, blockerId: CardInstanceId): CardInstanceId[] {
  return listeBloques(combat?.formerBlockers?.[blockerId]);
}

function listeBloques(a: CardInstanceId[] | string | undefined): CardInstanceId[] {
  return a === undefined ? [] : typeof a === "string" ? [a] : a;
}

/** Les bloqueurs de cet attaquant, dans l'ordre de la déclaration. */
export function blockersOf(combat: Pick<CombatState, "blockers"> | null | undefined, attackerId: CardInstanceId): CardInstanceId[] {
  return Object.keys(combat?.blockers ?? {}).filter((b) => blockedBy(combat, b).includes(attackerId));
}

/** Avec l'initiative, laquelle des deux étapes des blessures de combat est en cours (510.4) ; `null` s'il n'y en a qu'une. */
export function combatDamageStep(g: Pick<GameState, "turn" | "combat">): 1 | 2 | null {
  if (g.turn.step !== "combatDamage" || !g.combat?.firstStrikers) return null;
  const { damagePasses, damagePending } = g.combat;
  return damagePasses?.[0] === "first" || (damagePasses?.length === 1 && !damagePending?.length) ? 1 : 2;
}

/** Mots-clés gérés par le moteur (noms anglais de Scryfall). */
export const COMBAT_KEYWORDS = [
  "Flying",
  "Reach",
  "Vigilance",
  "Haste",
  "First strike",
  "Double strike",
  "Deathtouch",
  "Lifelink",
  "Trample",
  "Menace",
  "Infect",
  "Wither",
  "Defender",
  "Indestructible",
  "Hexproof",
  "Shroud",
  "Fear",
  "Skulk",
  "Intimidate",
  "Horsemanship",
  "Phasing",
  "Banding",
  "Shadow",
  "Plainswalk",
  "Islandwalk",
  "Swampwalk",
  "Mountainwalk",
  "Forestwalk",
  "Decayed",
] as const;

/** Marcheurs (702.14) : mot-clé → type de terrain de base. */
const LANDWALKS: Record<string, string> = { Plainswalk: "Plains", Islandwalk: "Island", Swampwalk: "Swamp", Mountainwalk: "Mountain", Forestwalk: "Forest" };

/** Les traversées qualifiées d'une créature, imprimées ou données : la qualité du terrain et son type de base s'il est dit. */
function traverseesQualifiees(g: GameState, card: CardInstance): { qualite?: "snow" | "legendary" | "nonbasic"; type?: string }[] {
  const imprimees = card.faceDown ? "" : faceOf(g, card).oracleText.replace(/\([^)]*\)/g, "").split("\n").filter((l) => !/["“:.]/.test(l)).join("\n");
  const texte = `${imprimees}\n${grantedTo(g, card).keywords.join("\n")}`;
  if (!/walk\b/i.test(texte)) return [];
  return [...texte.matchAll(/\b(?:(snow|legendary|nonbasic) (land|plains|island|swamp|mountain|forest)|(desert))walk\b/gi)].map((m) => (m[3] ? { type: "Desert" } : { qualite: m[1]!.toLowerCase() as "snow", ...(/^land$/i.test(m[2]!) ? {} : { type: LANDWALKS[`${m[2]!.charAt(0).toUpperCase()}${m[2]!.slice(1).toLowerCase()}walk`]! }) }));
}

const COLOR_NAMES: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };

/** « Protection from white and from black » : les couleurs dont le permanent est protégé. */
export function protectionColors(g: GameState, card: CardInstance): string[] {
  const colors: string[] = [];
  // 708.2 : une face cachée n'a aucune capacité imprimée, mais garde celles que les effets lui donnent (couche 6).
  for (const line of (card.faceDown ? "" : faceOf(g, card).oracleText).split("\n").flatMap((l) => l.split(/,\s*(?=protection from )/i))) {
    const clean = line.replace(/\([^)]*\)/g, "").trim();
    if (!/^Protection from /i.test(clean)) continue;
    for (const m of clean.matchAll(/\bfrom (white|blue|black|red|green)\b/gi)) colors.push(COLOR_NAMES[m[1]!.toLowerCase()]!);
  }
  // Protection gagnée (Akroma's Will : « protection from each color until end of turn »).
  for (const k of grantedTo(g, card).keywords) {
    if (k === "protection from each color") colors.push(...Object.values(COLOR_NAMES));
    else if (/^protection from (white|blue|black|red|green)$/.test(k)) colors.push(COLOR_NAMES[k.slice("protection from ".length)]!);
  }
  return colors;
}

/** Couleurs d'un permanent (ou d'une carte). */
export function colorsOf(g: GameState, card: CardInstance): string[] {
  if (card.faceDown) return [];
  // Mycosynth Lattice : ce qui n'est pas sur le champ de bataille est incolore (sur le champ de bataille, c'est la couche 5).
  if (card.zone !== "battlefield" && statiquesEnVigueur(g, undefined, "toutIncolore").length > 0) return [];
  // Couches 1 à 6 seulement : la couche 7 ne change que la force et l'endurance (613.4).
  return (card.zone === "battlefield" ? characteristicsBeforePT(g, card) : stateOf(g, card)).colors;
}

/**
 * Le permanent est-il protégé de cette source (702.16) ? Couleurs, « everything », « creatures »,
 * « monocolored » / « multicolored », « all colors », « artifacts », « Auras », type de créature
 * (« Vampires »). Sert au blocage (702.16f), au ciblage, aux blessures et à l'attachement (702.16d).
 */
export function protectedFromObject(...args: Parameters<typeof protectedFromObjectIn>): ReturnType<typeof protectedFromObjectIn> {
  return withReadOnlyLayers(args[0], () => protectedFromObjectIn(...args));
}
function protectedFromObjectIn(g: GameState, card: CardInstance, source: CardInstance, controllerId: PlayerId = source.controllerId): boolean {
  if (protectedFrom(g, card, colorsOf(g, source))) return true;
  // True-Name Nemesis (702.16k) : tout ce que contrôle le joueur choisi, ou ce qui lui appartient sans être contrôlé par personne.
  if (g.players[card.controllerId]?.untilNextTurn?.protectionDe?.some((x) => x.joueur === controllerId && x.planeswalkers.includes(card.instanceId))) return true;
  // Guardian Archon : protection contre un joueur jusqu'à la fin du tour.
  if (card.protectionJoueursTour?.turn === g.turn.number && card.protectionJoueursTour.joueurs.includes(controllerId)) return true;
  if (card.chosenPlayers?.includes(controllerId) && staticsOfKind(g, card, "protectionJoueurChoisi").length > 0) return true;
  // Stonecoil Serpent : « Reach, trample, protection from multicolored » : la protection peut suivre d'autres mots-clés sur la ligne.
  const texts = [...(card.faceDown ? "" : faceOf(g, card).oracleText).split("\n").flatMap((l) => l.replace(/\([^)]*\)/g, "").trim().split(/,\s*(?=protection from )/i)), ...grantedTo(g, card).keywords];
  for (const line of texts) {
    if (!/^Protection from /i.test(line)) continue;
    // Rebbec, Empty-Shrine Kannushi, Mirror Golem : la qualité elle-même est une phrase entière.
    if (QUALITE_VARIABLE.test(line) && sourceAQualite(g, source, line.replace(/^Protection from /i, ""), card)) return true;
    // Protection contre un joueur (702.16) : tout ce qu'il contrôle (sources, sorts, capacités, Auras, créatures qui bloquent).
    if (/\b(?:each|all|every) opponents?\b|\bopponents\b/i.test(line) && isOpponent(g, card.controllerId, controllerId)) return true;
    for (const part of line.replace(/^Protection from /i, "").split(/, (?:and |or )?(?:from )?|,? (?:and|or(?! (?:less|greater)\b)) (?:from )?/i)) {
      if (sourceAQualite(g, source, part, card)) return true;
    }
  }
  return false;
}

/** Des qualités qui dépendent de la partie, vues du contrôleur du permanent protégé : elles ne se coupent pas sur « and ». */
const QUALITE_VARIABLE = /^protection from each (?:mana value among artifacts you control|color among permanents you control|of the exiled card's card types)$/i;

/** Reaver Titan, Tsabo Tavoc, Harbinger of Spring, Geyadrone Dihada… : les qualités qui ne sont ni une couleur ni un simple type ; `undefined` si `q` n'en est pas une. */
function qualiteParticuliere(g: GameState, source: CardInstance, q: string, protege: CardInstance | undefined): boolean | undefined {
  const valeur = () => (source.faceDown ? 0 : (g.cardData[source.cardId]?.manaValue ?? 0) + (source.zone === "stack" ? (source.xValue ?? 0) * ((g.cardData[source.cardId]?.faces?.[source.faceIndex]?.manaCost ?? g.cardData[source.cardId]?.manaCost ?? "").match(/\{X\}/g)?.length ?? 0) : 0));
  const st = () => stateOf(g, source);
  let m: RegExpExecArray | null;
  if ((m = /^mana value (\d+) or (less|greater)$/.exec(q))) return m[2] === "less" ? valeur() <= parseInt(m[1]!, 10) : valeur() >= parseInt(m[1]!, 10);
  if (q === "lands") return st().types.includes("Land");
  // Riders of Gavony : « protection from creatures of the chosen type » (type choisi par la source de la protection).
  if ((m = /^creatures of type (.+)$/.exec(q))) return st().types.includes("Creature") && stateHasCreatureType(st(), m[1]!);
  if (q === "snow") return st().supertypes.includes("Snow");
  if (q === "legendary creatures") return st().types.includes("Creature") && st().supertypes.includes("Legendary");
  // « Protection from God creatures », « from non-Spirit creatures » (les deux mots ensemble).
  if ((m = /^(non-)?([a-z-]+) creatures$/.exec(q)) && !/^(?:artifact|white|blue|black|red|green|colorless|multicolored|monocolored)$/.test(m[2]!)) return st().types.includes("Creature") && stateHasCreatureType(st(), m[2]!) !== !!m[1];
  // Lord of the Nazgûl : une créature porteuse de l'Anneau (701.54a).
  if (q === "ring-bearers") return source.zone === "battlefield" && Object.values(g.players).some((p) => p.ring?.bearer === source.instanceId);
  if ((m = /^permanents with ([a-z]+) counters on them$/.exec(q))) return source.zone === "battlefield" && (source.counters[m[1]!] ?? 0) > 0;
  if (!protege) return undefined;
  if (q === "each mana value among artifacts you control") return battlefield(g).some((c) => c.controllerId === protege.controllerId && stateOf(g, c).types.includes("Artifact") && (c.faceDown ? 0 : (g.cardData[c.cardId]?.manaValue ?? 0)) === valeur());
  if (q === "each color that's not in your commander's color identity") {
    const identite = commanderColors(g, protege.controllerId) as string[];
    return colorsOf(g, source).some((couleur) => !identite.includes(couleur));
  }
  if (q === "each color among permanents you control") return colorsOf(g, source).some((couleur) => battlefield(g).some((c) => c.controllerId === protege.controllerId && colorsOf(g, c).includes(couleur)));
  if (q === "each of the exiled card's card types") {
    const types = Object.values(g.cards).filter((c) => c.zone === "exile" && c.exiledWith === protege.instanceId).flatMap((c) => printedState(g, c).types);
    return st().types.some((t) => types.includes(t));
  }
  return undefined;
}

/** L'objet a-t-il cette qualité (« black », « monocolored », « artifacts », « each color », un sous-type…) ? Celles de « protection from » et « hexproof from ». */
function sourceAQualite(g: GameState, source: CardInstance, qualite: string, protege?: CardInstance): boolean {
  const q = qualite.trim().toLowerCase();
  if (!q) return false;
  const particuliere = qualiteParticuliere(g, source, q, protege);
  if (particuliere !== undefined) return particuliere;
  const colors = colorsOf(g, source);
  const typeLine = faceOf(g, source).typeLine;
  const isCreatureSource = /\bCreature\b/.test(typeLine);
  const subtypes = typeLine.includes("—") ? typeLine.slice(typeLine.indexOf("—") + 1).split(/\s+/).filter(Boolean) : [];
  if (q === "everything" || (q === "creatures" && isCreatureSource) || (q === "all colors" && colors.length > 0)) return true;
  if (q === "monocolored" && colors.length === 1) return true;
  if (q === "multicolored" && colors.length >= 2) return true;
  if (q === "colorless" && colors.length === 0) return true;
  if ((q === "artifacts" || q === "artifact creatures") && /\bArtifact\b/.test(typeLine) && (q === "artifacts" || isCreatureSource)) return true;
  const typeDeCarte = ({ instants: "Instant", sorceries: "Sorcery", enchantments: "Enchantment", planeswalkers: "Planeswalker" } as Record<string, string>)[q];
  if (typeDeCarte && new RegExp(`\\b${typeDeCarte}\\b`).test(typeLine)) return true;
  if (q === "each color" && colors.length > 0) return true;
  if (q === "auras" && /\bAura\b/.test(typeLine)) return true;
  if (q === "equipment" && /\bEquipment\b/.test(typeLine)) return true;
  return subtypes.some((t) => t.toLowerCase() === q || `${t.toLowerCase()}s` === q || (t.endsWith("f") && `${t.slice(0, -1).toLowerCase()}ves` === q));
}

/**
 * Les défenses talismaniques d'un permanent : `entiere` (« hexproof ») et les qualités de ses « hexproof from [qualité] » (702.11d), une par
 * capacité (702.11f : « from artifacts, creatures, and enchantments » en fait trois). Scryfall liste « Hexproof » pour les deux formes : le
 * mot-clé listé ne vaut la défense entière que si la carte n'a aucune forme partielle.
 */
export function defensesTalismaniques(g: GameState, card: CardInstance): { entiere: boolean; contre: string[] } {
  if (!hasKeyword(g, card, "Hexproof")) return { entiere: false, contre: [] };
  const donnees = grantedTo(g, card).keywords;
  const perdue = card.zone === "battlefield" && characteristicsBeforePT(g, card).lost?.includes("hexproof");
  // Une phrase (avec un point) cite le mot-clé sans le donner.
  const lignes = perdue ? [] : printedRulesText(g, card).split("\n").map((l) => l.replace(/\([^)]*\)/g, "").trim()).filter((l) => !l.includes("."));
  const contre = new Set<string>();
  let entiere = donnees.includes("hexproof");
  for (const ligne of [...lignes, ...donnees]) {
    for (const partie of ligne.toLowerCase().split(/[,;]\s*(?=hexproof\b)/)) {
      const m = /^hexproof from (.+)$/.exec(partie.trim());
      if (!m) {
        if (/^hexproof(?:$|[,;])/.test(partie.trim())) entiere = true;
        continue;
      }
      if (m[1] === "activated and triggered abilities") contre.add(m[1]);
      else for (const q of m[1]!.split(/,? and (?:from )?|, (?:from )?/)) if (q.trim()) contre.add(q.trim());
    }
  }
  return { entiere: entiere || contre.size === 0, contre: [...contre] };
}

/**
 * La défense talismanique du permanent arrête-t-elle ce sort ou cette capacité d'un adversaire (702.11b, d) ? `objet` : le sort ou la capacité
 * sur la pile, ou le permanent dont on active la capacité. Une capacité a les qualités de sa source.
 */
export function protegeParTalisman(g: GameState, card: CardInstance, objet: CardInstance | undefined): boolean {
  const { entiere, contre } = defensesTalismaniques(g, card);
  if (entiere) return true;
  if (!objet) return false;
  const source = objet.ability ? (g.cards[objet.ability.sourceId] ?? objet) : objet;
  return contre.some((q) => {
    if (q === "activated and triggered abilities") return !!objet.ability || objet.zone === "battlefield";
    // Tam, Mindful First-Year : les couleurs que la créature a maintenant.
    if (q === "each of its colors") return colorsOf(g, card).some((c) => colorsOf(g, source).includes(c));
    const couleur = ({ white: "W", blue: "U", black: "B", red: "R", green: "G" } as Record<string, string>)[q];
    return couleur ? (colorsOf(g, source) as string[]).includes(couleur) : sourceAQualite(g, source, q);
  });
}

/** Ce joueur est-il un adversaire de l'autre (ni lui-même, ni coéquipier) ? */
function isOpponent(g: GameState, playerId: PlayerId, otherId: PlayerId): boolean {
  return playerId !== otherId && !areTeammates(g, playerId, otherId);
}

/**
 * Le joueur est-il protégé de ce que contrôle `controllerId` (702.16, Teferi's Protection) ? « Protection from everything » :
 * de tout, y compris de ses propres sorts ; « protection from each opponent » : seulement de ce que contrôlent ses adversaires.
 * Ni ciblé par ses sorts et capacités, ni blessé par ses sources.
 */
export function playerProtectedFrom(g: GameState, playerId: PlayerId, controllerId: PlayerId, source?: CardInstance): boolean {
  const pf = g.players[playerId]?.protectionFrom;
  if (pf?.turn === g.turn.number && source && colorsOf(g, source).some((c) => pf.colors.includes(c))) return true;
  // Runed Halo : « You have protection from the chosen card name. »
  if (source && !source.faceDown && g.players[playerId]?.zones.battlefield.some((id) => staticsOfKind(g, g.cards[id]!, "protectionDuNom").length > 0 && nomsDeCarte(g, source).some((n) => memeNomQue(n, g.cards[id]!.chosenType)))) return true;
  // Absolute Virtue (« each of your opponents »), Serra's Emissary (« the chosen card type »).
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    for (const s of staticsOfKind(g, g.cards[id]!, "joueurProtege")) {
      if (s.contre === "adversaires" ? isOpponent(g, playerId, controllerId) : !!source && !!g.cards[id]!.chosenType && stateOf(g, source).types.some((t) => t.toLowerCase() === g.cards[id]!.chosenType!.toLowerCase())) return true;
    }
  }
  const duTour = g.players[playerId]?.protectionJoueursTour;
  if (duTour?.turn === g.turn.number && duTour.joueurs.includes(controllerId)) return true;
  const shield = g.players[playerId]?.untilNextTurn;
  if (!shield) return false;
  if (shield.protectionDe?.some((x) => x.joueur === controllerId)) return true;
  return !!shield.protection || (!!shield.protectionFromOpponents && isOpponent(g, playerId, controllerId));
}

/** Le permanent est-il protégé de cette source ? */
export function protectedFrom(...args: Parameters<typeof protectedFromIn>): ReturnType<typeof protectedFromIn> {
  return withReadOnlyLayers(args[0], () => protectedFromIn(...args));
}
function protectedFromIn(g: GameState, card: CardInstance, sourceColors: string[]): boolean {
  const prot = protectionColors(g, card);
  return prot.length > 0 && sourceColors.some((c) => prot.includes(c));
}
export type CombatKeyword = (typeof COMBAT_KEYWORDS)[number];

function faceOf(g: GameState, card: CardInstance) {
  const data = g.cardData[card.cardId];
  const face = data?.faces?.[card.faceIndex];
  // Chaque appel ne lit qu'un champ, tout de suite : la ligne de type et le texte (couches) ne se calculent qu'à la lecture (#469).
  return {
    // La ligne de type et le texte tels que les couches les laissent (613.1d, 613.1f).
    get typeLine() {
      return cardTypeLine(g, card);
    },
    get oracleText() {
      return lostPrintedAbilities(g, card) ? "" : (textBoxOf(g, card)?.join("\n") ?? face?.oracleText ?? data?.oracleText ?? "");
    },
    power: face?.power ?? data?.power,
    toughness: face?.toughness ?? data?.toughness,
  };
}

export function isCreature(...args: Parameters<typeof isCreatureIn>): ReturnType<typeof isCreatureIn> {
  return withReadOnlyLayers(args[0], () => isCreatureIn(...args));
}
function isCreatureIn(g: GameState, card: CardInstance): boolean {
  // 708.2a : face cachée = créature 2/2, sauf caractéristiques imposées sans le type créature (Yedora : « It's a Forest land »).
  if (card.faceDown && !card.faceDownAs?.notCreature) return true;
  return (card.zone === "battlefield" ? characteristicsBeforePT(g, card) : stateOf(g, card)).types.includes("Creature");
}

/** Valeur de toxique totale (702.164b) : somme des N du toxique imprimé et de celui qu'un effet lui donne (Necrogen Communion, Skrelv). */
export function totalToxic(g: GameState, card: CardInstance): number {
  return withReadOnlyLayers(g, () =>
    staticsOf(g, card).reduce((n, s) => n + (s.kind === "toxic" ? s.n : 0), 0)
    + grantedTo(g, card).keywords.reduce((n, k) => n + (/^toxic \d+$/.test(k) ? parseInt(k.slice(6), 10) : 0), 0));
}

/**
 * La carte a-t-elle ce mot-clé ? On regarde la liste de Scryfall et le texte
 * de la face visible (« Flying », « Flying, vigilance »…).
 */
export function hasKeyword(...args: Parameters<typeof hasKeywordIn>): ReturnType<typeof hasKeywordIn> {
  return withReadOnlyLayers(args[0], () => hasKeywordIn(...args));
}
function hasKeywordIn(g: GameState, card: CardInstance, keyword: CombatKeyword): boolean {
  // Suspecté (701.60c) : la menace vient de la désignation, même face cachée.
  if (card.suspected && keyword.toLowerCase() === "menace" && card.zone === "battlefield") return true;
  if (grantedTo(g, card).keywords.includes(keyword.toLowerCase())) return true;
  // 702.11e : « hexproof from [qualité] » est une défense talismanique pour tout ce qui en cherche une (le ciblage, lui, lit `protegeParTalisman`).
  if (keyword === "Hexproof" && grantedTo(g, card).keywords.some((k) => k.startsWith("hexproof from "))) return true;
  // 708.2 : face cachée, aucun mot-clé imprimé ; seuls comptent ceux que les effets lui donnent (Thunderfoot Baloth : piétinement).
  if (card.faceDown) return false;
  // « loses flying » (couche 6) : le mot-clé imprimé est perdu, sauf si un effet plus récent le redonne (traité ci-dessus).
  if (card.zone === "battlefield" && characteristicsBeforePT(g, card).lost?.includes(keyword.toLowerCase())) return false;
  // Les capacités imprimées sont perdues (Darksteel Mutation) : il ne reste que celles qu'on lui a données.
  if (lostPrintedAbilities(g, card)) return false;
  // Un effet de texte a remplacé la zone de texte (Exchange of Words) : ses lignes remplacent aussi la liste de mots-clés de la carte.
  const box = textBoxOf(g, card);
  if (box) return textHasKeyword(box.join("\n"), keyword);
  const data = g.cardData[card.cardId];
  const listed = (data?.keywords ?? []).some((k) => k.toLowerCase() === keyword.toLowerCase());
  // Pour une carte double face, la liste de Scryfall couvre les deux faces : on vérifie le texte de la face visible.
  if (listed && !(data?.faces && data.faces.length > 1)) return true;
  return textHasKeyword(faceOf(g, card).oracleText, keyword);
}

/** Armure d'ombre (702.89, « umbra armor », anciennement « totem armor ») : l'Aura a-t-elle ce mot-clé ? */
export function hasUmbraArmor(g: GameState, card: CardInstance): boolean {
  if (card.faceDown) return false;
  const granted = grantedTo(g, card).keywords;
  if (granted.includes("umbra armor") || granted.includes("totem armor")) return true;
  // Umbra Mystic : les Auras attachées à un permanent contrôlé par un joueur qui a cette capacité.
  const hote = card.attachedTo ? g.cards[card.attachedTo] : undefined;
  if (hote?.zone === "battlefield" && stateOf(g, card).subtypes.includes("Aura") && battlefield(g).some((c) => c.controllerId === hote.controllerId && staticsOfKind(g, c, "umbraAuras").length > 0)) return true;
  const text = faceOf(g, card).oracleText;
  return textHasKeyword(text, "Umbra armor") || textHasKeyword(text, "Totem armor");
}

/** Le texte a-t-il une ligne de mots-clés qui cite ce mot-clé ? */
/** Le texte de règles du permanent tel que les couches le laissent ; vide face cachée (708.2). */
export function printedRulesText(g: GameState, card: CardInstance): string {
  return card.faceDown ? "" : faceOf(g, card).oracleText;
}

/** Everlasting Torment : toutes les blessures comme si leur source avait la flétrissure (702.80). */
export const toutFletrit = (g: GameState): boolean => battlefield(g).some((c) => staticsOfKind(g, c, "toutFletrit").length > 0);

/**
 * Les mots-clés de l'objet qui changent le résultat de ses blessures. Hors du champ de bataille (sort sur la pile), seuls comptent les
 * lignes de mots-clés et ce qu'on lui a donné : la liste de Scryfall cite aussi ceux que la carte donne à d'autres.
 */

export function motsClesDeBlessures(g: GameState, card: CardInstance): MotCleDeBlessures[] {
  const mots: MotCleDeBlessures[] = ["Lifelink", "Deathtouch", "Infect", "Wither"];
  if (card.zone === "battlefield") return mots.filter((m) => hasKeyword(g, card, m));
  const donnes = withReadOnlyLayers(g, () => grantedTo(g, card).keywords);
  const auSort = card.zone === "stack" ? (card.spellGrants ?? []) : [];
  return mots.filter((m) => auSort.includes(m) || ((m === "Lifelink" || m === "Deathtouch") && motCleDeSortControle(g, card, m === "Lifelink" ? "lifelink" : "deathtouch")) || donnes.includes(m.toLowerCase()) || (!card.faceDown && textHasKeyword(faceOf(g, card).oracleText, m)));
}

function textHasKeyword(text: string, keyword: string): boolean {
  return text.split("\n").some((line) => {
    const clean = line.replace(/\([^)]*\)/g, "").trim();
    // Une ligne de mots-clés n'est pas une phrase (Odric cite « trample » dans une phrase).
    if (clean.includes(".")) return false;
    return clean.split(/[,;]\s*/).some((part) => part.toLowerCase() === keyword.toLowerCase());
  });
}

function toNumber(value: string | undefined): number {
  const n = parseInt(value ?? "0", 10);
  return Number.isFinite(n) ? n : 0;
}

/** Force et endurance actuelles : la carte, ses marqueurs +1/+1 et -1/-1, et les bonus jusqu'à la fin du tour. */
export function creatureStats(g: GameState, card: CardInstance): { power: number; toughness: number } {
  // Face cachée : 2/2 de base (708.2) ; ensuite les effets passent par les couches 7a à 7d (règle 613.4).
  const printed = card.faceDown ? { power: 2, toughness: 2 } : { power: toNumber(faceOf(g, card).power), toughness: toNumber(faceOf(g, card).toughness) };
  return computePT(g, card, printed);
}

/** La force d'une carte ou d'un sort hors du champ de bataille : une force « * » se lit avec la capacité de définition de la carte, active dans toutes les zones (208.2a, 604.3). */
export function forceHorsJeu(g: GameState, card: CardInstance): number {
  if (card.faceDown) return 2;
  const imprimee = faceOf(g, card).power ?? "";
  if (/^-?\d+$/.test(imprimee)) return Number(imprimee);
  const cda = staticsOfData(g.cardData[card.cardId], card.faceIndex).find((s) => s.kind === "ptEquals");
  return cda?.kind === "ptEquals" && cda.only !== "toughness" ? countValue(g, cda.count, card) : creatureStats(g, card).power;
}

/** L'endurance d'une carte qui n'est pas sur le champ de bataille (208.2a), comme `forceHorsJeu`. */
export function enduranceHorsJeu(g: GameState, card: CardInstance): number {
  if (card.faceDown) return 2;
  const imprimee = faceOf(g, card).toughness ?? "";
  if (/^-?\d+$/.test(imprimee)) return Number(imprimee);
  const cda = staticsOfData(g.cardData[card.cardId], card.faceIndex).find((s) => s.kind === "ptEquals");
  return cda?.kind === "ptEquals" && cda.only !== "power" ? countValue(g, cda.count, card) : creatureStats(g, card).toughness;
}

/** L'endurance imprimée est-elle un nombre (et non « * » ou absente) ? */
function hasKnownToughness(g: GameState, card: CardInstance): boolean {
  return card.faceDown || /^-?\d+$/.test(faceOf(g, card).toughness ?? "") || staticsOfKind(g, card, "ptEquals").some((s) => s.kind === "ptEquals");
}

/** Blessures qu'il faut encore infliger pour détruire la créature. */
export function lethalDamage(g: GameState, card: CardInstance, sourceHasDeathtouch: boolean): number {
  const remaining = Math.max(0, creatureStats(g, card).toughness - (card.damage ?? 0));
  return sourceHasDeathtouch ? Math.min(1, remaining) : remaining;
}

/** La créature a-t-elle reçu des blessures mortelles (ou une endurance nulle) ? */
export function hasLethalDamage(...args: Parameters<typeof hasLethalDamageIn>): ReturnType<typeof hasLethalDamageIn> {
  return withReadOnlyLayers(args[0], () => hasLethalDamageIn(...args));
}
function hasLethalDamageIn(g: GameState, card: CardInstance): boolean {
  // Endurance inconnue (« * », données manquantes) : on laisse les joueurs gérer à la main.
  if (!hasKnownToughness(g, card)) return false;
  const { toughness } = creatureStats(g, card);
  if (toughness <= 0) return true;
  if (hasKeyword(g, card, "Indestructible")) return false;
  return (card.damage ?? 0) >= toughness || card.deathtouched === true;
}

/**
 * « ~ can't block », « ~ can't attack or block unless you control three or more creatures » (Bast) : la
 * restriction s'applique-t-elle maintenant ?
 */
function hasRestriction(g: GameState, card: CardInstance, what: "attack" | "block"): boolean {
  return staticsOf(g, card).some(
    (s) =>
      s.kind === "restriction" &&
      s[what] === true &&
      !s.unlessMoreCreatures && // comparé au joueur adverse : voir `cantAttackPlayer` et `blockRestriction`
      !(s.unless && countValue(g, s.unless.count, card) >= s.unless.min) &&
      !(s.unlessCond && staticConditionHolds(g, s.unlessCond, card)) &&
      !(s.ifCond && !staticConditionHolds(g, s.ifCond, card)) &&
      !(s.whileCounter && !(card.counters[s.whileCounter] ?? 0)),
  );
}

/**
 * Les restrictions et permissions de combat de cette créature : mots-clés donnés (couches), et statiques de groupe (`groupRestriction` : Bedlam, Ensnaring
 * Bridge, Slivers imblocables…). `attaquant` : l'attaquant à bloquer (Kraken of the Straits ne parle que de lui-même).
 */
function restrictionsDe(g: GameState, card: CardInstance, attaquant?: CardInstance): string[] {
  return [...grantedTo(g, card).keywords, ...restrictionsDeGroupe(g, card, attaquant)];
}

/** Ce joueur contrôle-t-il un permanent du filtre ? */
function controleParmi(g: GameState, playerId: PlayerId | undefined, filter: PermFilter, source: CardInstance): boolean {
  return !!playerId && (g.players[playerId]?.zones.battlefield ?? []).some((id) => matchesFilter(g, g.cards[id]!, filter, source));
}

/** Les créatures que contrôle un joueur. */
const creaturesDe = (g: GameState, playerId: PlayerId): CardInstance[] => (g.players[playerId]?.zones.battlefield ?? []).map((id) => g.cards[id]!).filter((c) => isCreature(g, c));

/** La part des statiques de groupe ou d'hôte seule (aussi affichée sur la carte touchée : `cardEffects`). `autres` : sans ce que la carte dit d'elle-même. */
export function restrictionsDeGroupe(g: GameState, card: CardInstance, attaquant?: CardInstance, autres = false): string[] {
  const out: string[] = [];
  if (card.zone !== "battlefield") return out;
  for (const p of g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield)) {
    const source = g.cards[p]!;
    for (const s of staticsOfKind(g, source, "groupRestriction")) {
      if (autres && source.instanceId === card.instanceId) continue;
      if (s.contre === "source" && attaquant?.instanceId !== source.instanceId) continue;
      if (s.hote ? source.attachedTo !== card.instanceId : !s.filters.some((f) => matchesFilter(g, card, f, source))) continue;
      if (s.when && !staticConditionHolds(g, s.when, s.hote ? card : source)) continue;
      // Tanglewalker : le joueur que cette créature attaque (hors combat, la condition n'est pas remplie).
      if (s.defenderControls && !controleParmi(g, g.combat?.attackers[card.instanceId], s.defenderControls, source)) continue;
      if (s.seuil) {
        const n = countValue(g, s.seuil.count, source);
        const v = creatureStats(g, card)[s.seuil.stat];
        if (s.seuil.cmp === "gt" ? v <= n : v >= n) continue;
      }
      out.push(...s.keywords);
    }
  }
  return out;
}

/** « This creature can't block. » */
export function cantBlock(g: GameState, card: CardInstance): boolean {
  if (g.combat?.blocagesRefuses?.includes(card.instanceId)) return true;
  if (g.pariteSansBlocage?.some((p) => p.turn === g.turn.number && p.paire === (objectInfo(g, card).manaValue % 2 === 0))) return true;
  return hasRestriction(g, card, "block") || restrictionsDe(g, card).some((k) => k === DETAINED || k === CANT_BLOCK) || !!card.suspected;
}

/** « This creature can't attack. » */
export function cantAttack(g: GameState, card: CardInstance): boolean {
  // Bumi, Unleashed : « Only land creatures can attack during that combat phase » (phase de combat supplémentaire).
  const seules = g.turn.attackOnly;
  if (seules && !(Array.isArray(seules) ? seules.every((t) => new RegExp(`\\b${t}\\b`, "i").test(cardTypeLine(g, card))) : seules.ids.includes(card.instanceId))) return true;
  // Know Evil, Choose Your Champion : « can't attack with creatures » jusqu'au prochain tour d'un joueur.
  if (g.playerBans?.some((b) => b.what === "attack" && b.playerId === card.controllerId)) return true;
  // Angelic Arbiter : « Each opponent who cast a spell this turn can't attack with creatures. »
  if (cantAfterDoing(g, card.controllerId, "attack")) return true;
  return hasRestriction(g, card, "attack") || creaturesCantAttack(g, card.controllerId) || groupCantAttack(g, card) || restrictionsDe(g, card).some((k) => k === DETAINED || k === CANT_ATTACK);
}

/** Moat, Evil Eye : « Creatures without flying can't attack » : un permanent quelconque l'interdit à cette créature. */
function groupCantAttack(g: GameState, card: CardInstance): boolean {
  for (const p of g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield)) {
    const source = g.cards[p]!;
    if (staticsOfKind(g, source, "groupCantAttack").some((s) => s.kind === "groupCantAttack" && matchesFilter(g, card, s.filter, source))) return true;
  }
  return false;
}

/**
 * La créature ne peut pas être bloquée par ce bloqueur : « ~ can't be blocked » (éventuellement « by creatures with
 * power 2 or less »), ou donné par un équipement ou un effet (Whispersilk Cloak, « can't be blocked this turn »).
 */
export function unblockableBy(g: GameState, attacker: CardInstance, blocker?: CardInstance): boolean {
  const granted = restrictionsDe(g, attacker);
  if (granted.includes(CANT_BE_BLOCKED)) return true;
  if (granted.includes(CANT_BE_BLOCKED_SAUF_PROPRIETAIRE)) {
    const vise = g.combat?.attackTargets?.[attacker.instanceId];
    if ((vise ? g.cards[vise]?.controllerId : g.combat?.attackers[attacker.instanceId]) !== attacker.ownerId) return true;
  }
  // Space Beleren (702.158e) : dans deux secteurs différents, ou sans secteur en face.
  if (blocker && g.blocageParSecteur?.turn === g.turn.number && attacker.secteur && blocker.secteur !== attacker.secteur) return true;
  // Verdant Outrider, Gingerbrute : « can't be blocked by creatures with power 2 or less this turn », « … except by creatures with haste ».
  if (blocker) {
    if (granted.some((k) => k.startsWith(CANT_BE_BLOCKED_BY_PLAYER_PREFIX) && k.slice(CANT_BE_BLOCKED_BY_PLAYER_PREFIX.length).toLowerCase() === blocker.controllerId.toLowerCase())) return true;
    if (granted.includes(CANT_BE_BLOCKED_POWER_LE_2) && creatureStats(g, blocker).power <= 2) return true;
    if (granted.includes(CANT_BE_BLOCKED_EXCEPT_HASTE) && !hasKeyword(g, blocker, "Haste")) return true;
    if (granted.includes(CANT_BE_BLOCKED_EXCEPT_DEFENDER) && !hasKeyword(g, blocker, "Defender")) return true;
    // Kithkin Armor, Seeker, Slivers : « can't be blocked (except) by … », donné par une Aura, un groupe ou un effet.
    for (const k of granted) {
      const r = lireRestriction(k);
      if (r?.kind === "bloqueePar" && blockerMatches(g, blocker, attacker, r.match) !== r.except) return true;
    }
    for (const k of granted) {
      if (!k.startsWith(CANT_BE_BLOCKED_EXCEPT_TYPE_PREFIX)) continue;
      const wanted = k.slice(CANT_BE_BLOCKED_EXCEPT_TYPE_PREFIX.length);
      // Rime Transfusion : « snow » est un supertype, pas un type de créature.
      if (wanted === "snow" ? !/\bSnow\b/.test(cardTypeLine(g, blocker)) : !hasCreatureType(g, blocker, wanted.replace(/^./, (c) => c.toUpperCase()))) return true;
    }
    // Skrelv, Defector Mite : « can't be blocked by creatures of that color » (couleur choisie à la résolution).
    for (const k of granted) {
      if (!k.startsWith(CANT_BE_BLOCKED_BY_COLOR_PREFIX)) continue;
      const letter = { white: "W", blue: "U", black: "B", red: "R", green: "G" }[k.slice(CANT_BE_BLOCKED_BY_COLOR_PREFIX.length)];
      if (letter && colorsOf(g, blocker).includes(letter)) return true;
    }
    if (granted.includes(CANT_BE_BLOCKED_EXCEPT_FLYING_REACH) && !hasKeyword(g, blocker, "Flying") && !hasKeyword(g, blocker, "Reach")) return true;
  }
  return staticsOf(g, attacker).some((s) => {
    if (s.kind !== "cantBeBlocked") return false;
    if (s.when && !staticConditionHolds(g, s.when, attacker)) return false;
    if (s.defenderCounter) {
      const defender = g.players[g.combat?.attackers[attacker.instanceId] ?? blocker?.controllerId ?? ""];
      if (!defender || (defender.counters[s.defenderCounter] ?? 0) <= 0) return false;
    }
    if (s.defenderControls) {
      // Bouncing Beebles : « as long as defending player controls an artifact » : le joueur attaqué, ou le contrôleur du bloqueur.
      const defender = g.players[g.combat?.attackers[attacker.instanceId] ?? blocker?.controllerId ?? ""];
      if (!defender || defender.zones.battlefield.filter((id) => matchesFilter(g, g.cards[id]!, s.defenderControls!, attacker)).length < (s.defenderMin ?? 1)) return false;
    }
    if (s.defenderMostCreatures || s.unlessDefenderShares) {
      const defender = g.combat?.attackers[attacker.instanceId] ?? blocker?.controllerId;
      if (!defender) return false;
      const siennes = creaturesDe(g, defender);
      // Hooded Horror : personne n'en contrôle plus que lui.
      if (s.defenderMostCreatures && g.turnOrder.some((id) => creaturesDe(g, id).length > siennes.length)) return false;
      if (s.unlessDefenderShares) {
        // Graxiplon : un type porté par assez de ses créatures (une créature de tous les types, « * », compte pour chacun).
        const types = siennes.map((c) => typesDeCreature(g, c));
        const tous = types.filter((l) => l.includes("*")).length;
        const max = Math.max(0, ...[...new Set(types.flat())].filter((t) => t !== "*").map((t) => types.filter((l) => !l.includes("*") && l.includes(t)).length));
        if (tous + max >= s.unlessDefenderShares) return false;
      }
    }
    if (!s.by) return true;
    if (!blocker) return false;
    // « can't be blocked by artifact creatures », « can't be blocked except by creatures with flying or reach ».
    if ("match" in s.by) return blockerMatches(g, blocker, attacker, s.by.match) !== !!s.by.except;
    const v = creatureStats(g, blocker)[s.by.stat];
    if (s.by.cmp === "gtSelf") return v > creatureStats(g, attacker).power;
    if (s.by.cmp === "ltSelf") return v < creatureStats(g, attacker).power;
    if (!("n" in s.by)) return false;
    return s.by.cmp === "le" ? v <= s.by.n : v >= s.by.n;
  });
}

/** Le bloqueur correspond-il à la description (filtre, puis mot-clé) ? `source` : la créature qui porte la capacité. */
function blockerMatches(g: GameState, blocker: CardInstance, source: CardInstance, match: BlockerMatch): boolean {
  if (match.ou) return match.ou.some((m) => blockerMatches(g, blocker, source, m));
  if (match.filter && !matchesFilter(g, blocker, match.filter, source)) return false;
  if (match.plusForte && creatureStats(g, blocker).power <= creatureStats(g, source).power) return false;
  return !match.keywords || match.keywords.some((k) => hasKeyword(g, blocker, k as CombatKeyword));
}

/** Nombre minimal de bloqueurs d'un attaquant (509.1b) : 2 pour la menace, N pour « can't be blocked except by N or more creatures ». */
export function minBlockersOf(g: GameState, attacker: CardInstance): number {
  return withReadOnlyLayers(g, () => minBlockersOfIn(g, attacker));
}

function minBlockersOfIn(g: GameState, attacker: CardInstance): number {
  let n = hasKeyword(g, attacker, "Menace") ? 2 : 0;
  for (const s of staticsOf(g, attacker)) if (s.kind === "minBlockers") n = Math.max(n, s.toutes ? creaturesDe(g, g.combat?.attackers[attacker.instanceId] ?? "").length : s.n);
  for (const k of restrictionsDe(g, attacker)) {
    const r = lireRestriction(k);
    if (r?.kind === "minBloqueurs") n = Math.max(n, r.n);
  }
  return n;
}

/** Nombre maximal de bloqueurs d'un attaquant (« can't be blocked by more than one creature »), ou `Infinity`. */
export function maxBlockersOf(g: GameState, attacker: CardInstance): number {
  return withReadOnlyLayers(g, () => maxBlockersOfIn(g, attacker));
}

function maxBlockersOfIn(g: GameState, attacker: CardInstance): number {
  let n = Infinity;
  for (const s of staticsOf(g, attacker)) if (s.kind === "maxBlockers" && !s.subject) n = Math.min(n, s.n);
  for (const k of restrictionsDe(g, attacker)) {
    const r = lireRestriction(k);
    if (r?.kind === "maxBloqueurs") n = Math.min(n, r.n);
  }
  // Yuan Shao : un autre permanent limite les bloqueurs des créatures qu'il décrit.
  for (const p of g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield)) {
    const source = g.cards[p]!;
    for (const s of staticsOf(g, source)) if (s.kind === "maxBlockers" && s.subject && matchesFilter(g, attacker, s.subject, source)) n = Math.min(n, s.n);
  }
  return n;
}

/**
 * Combien d'attaquants cette créature peut bloquer (509.1a : un seul) : « can block an additional creature each combat » s'ajoutent
 * (High Ground deux fois : trois attaquants), « can block any number of creatures » : `Infinity`.
 */
export function blockLimit(g: GameState, card: CardInstance): number {
  let n = 1;
  for (const k of grantedTo(g, card).keywords) {
    if (k === CAN_BLOCK_ANY) return Infinity;
    n += extraBlocksOf(k);
  }
  // Kemba's Legion : « … for each Equipment attached to this creature ».
  for (const s of staticsOfKind(g, card, "extraBlocks")) if (s.kind === "extraBlocks") n += s.n * countValue(g, s.per, card);
  return n;
}

/** « ~ can't attack alone », « … unless a black or green creature also attacks » (508.1c) : `autres` : les autres attaquantes déclarées. */
export function cantAttackAlone(g: GameState, card: CardInstance, autres: CardInstance[] = []): boolean {
  if (staticsOfKind(g, card, "attackAlone").some((s) => s.kind === "attackAlone" && s.avec && !autres.some((a) => s.avec!.some((f) => matchesFilter(g, a, f, card))))) return true;
  if (autres.length > 0) return false;
  return staticsOfKind(g, card, "attackAlone").some((s) => s.kind === "attackAlone" && !s.avec && !(s.unlessCond && staticConditionHolds(g, s.unlessCond, card))) || grantedTo(g, card).keywords.includes(CANT_ATTACK_ALONE);
}

/** « ~ can only attack alone » (508.1c) : aucune autre créature ne peut attaquer avec elle. */
export function canOnlyAttackAlone(g: GameState, card: CardInstance): boolean {
  return staticsOfKind(g, card, "onlyAttackAlone").some((s) => s.kind === "onlyAttackAlone");
}

/** « ~ can't block alone », « ~ can't attack or block alone » (509.1b) : une autre créature doit aussi bloquer. */
export function cantBlockAlone(g: GameState, card: CardInstance): boolean {
  return staticsOf(g, card).some((s) => s.kind === "blockAlone" || (s.kind === "attackAlone" && s.block));
}

/** Mogg Toady : le contrôleur de la créature contrôle-t-il plus de créatures que cet adversaire ? */
function controlsMoreCreatures(g: GameState, card: CardInstance, opponentId: PlayerId): boolean {
  const count = (id: PlayerId) => (g.players[id]?.zones.battlefield ?? []).filter((c) => isCreature(g, g.cards[c]!)).length;
  return count(card.controllerId) > count(opponentId);
}

/**
 * Pourquoi la créature ne peut pas attaquer ce joueur, ou null : Queen Mother Ramonda (« As long as you're the
 * monarch, creatures with power 2 or less can't attack you »).
 */
/** L'adversaire encore en jeu le plus proche à gauche (le suivant dans l'ordre du tour, 101.4) ou à droite (le précédent). */
export function nearestOpponent(g: GameState, playerId: PlayerId, dir: "left" | "right"): PlayerId | undefined {
  const n = g.turnOrder.length;
  const start = g.turnOrder.indexOf(playerId);
  // Aeon Engine : l'ordre du tour est inversé, mais la place des joueurs autour de la table ne change pas.
  const versLaSuite = (dir === "left") !== !!g.ordreInverse;
  for (let k = 1; k < n; k++) {
    const id = g.turnOrder[(start + (versLaSuite ? k : n - k)) % n]!;
    if (!g.players[id]!.hasConceded && !areTeammates(g, id, playerId)) return id;
  }
  return undefined;
}

/** `permanent` : la créature attaque un planeswalker ou une bataille de ce joueur, pas le joueur lui-même. */
export function cantAttackPlayer(g: GameState, card: CardInstance, defenderId: PlayerId, permanent?: string): string | null {
  const defender = g.players[defenderId];
  if (!defender) return null;
  const power = creatureStats(g, card).power;
  // Weathered Sentinels : la défense ne s'efface que contre ces joueurs, pas contre leurs planeswalkers.
  if (staticsOfKind(g, card, "attaqueMalgreDefense").length > 0 && hasKeyword(g, card, "Defender") && !restrictionsDe(g, card).includes(CAN_ATTACK_DESPITE_DEFENDER) && (permanent || !aAttaqueAuDernierTour(g, defenderId, card.controllerId)))
    return `La défense empêche cette créature d'attaquer ${permanent ? "les permanents de " : ""}${defender.name}.`;
  // Mogg Toady : « ~ can't attack unless you control more creatures than defending player ».
  for (const s of staticsOfKind(g, card, "restriction")) {
    if (s.kind === "restriction" && s.attack && s.unlessMoreCreatures && !controlsMoreCreatures(g, card, defenderId)) return `${defender.name} contrôle autant de créatures que toi, ou plus.`;
  }
  // « ~ can't attack unless defending player controls an Island » (508.1c).
  for (const s of staticsOfKind(g, card, "attackDefender")) {
    if (s.kind !== "attackDefender") continue;
    const has = defender.zones.battlefield.some((id) => matchesFilter(g, g.cards[id]!, s.filter, card) || (!!s.ou && matchesFilter(g, g.cards[id]!, s.ou, card)));
    if (has === s.unless) continue;
    return s.unless ? `${defender.name} doit contrôler un tel permanent.` : `${defender.name} contrôle un permanent qui l'en empêche.`;
  }
  // Chained Throatseeker, Crown-Hunter Hireling, Vantress Gargoyle : « ~ can't attack unless defending player is poisoned / the monarch / has seven or more cards in their graveyard ».
  for (const s of staticsOfKind(g, card, "attackDefenderState")) {
    if (s.kind !== "attackDefenderState") continue;
    const ok = s.state === "poisoned" ? defender.poison > 0 : s.state === "monarch" ? g.monarch === defenderId : defender.zones.graveyard.length >= (s.min ?? 1);
    if (!ok) return s.state === "poisoned" ? `${defender.name} n'a aucun marqueur poison.` : s.state === "monarch" ? `${defender.name} n'est pas le monarque.` : `${defender.name} a trop peu de cartes dans son cimetière.`;
  }
  // Vow of Duty : « Enchanted creature … can't attack you or planeswalkers you control ».
  if (grantedTo(g, card).keywords.some((k) => k.startsWith(CANT_ATTACK_PLAYER) && k.slice(CANT_ATTACK_PLAYER.length) === defenderId.toLowerCase())) return `Cette créature ne peut pas attaquer ${defender.name} ni ses planeswalkers.`;
  // Fealty to the Realm : « … can't attack you » (le joueur seul).
  if (!permanent && grantedTo(g, card).keywords.some((k) => k.startsWith(CANT_ATTACK_ONLY_PLAYER) && k.slice(CANT_ATTACK_ONLY_PLAYER.length) === defenderId.toLowerCase())) return `Cette créature ne peut pas attaquer ${defender.name}.`;
  // Xantcha : son propriétaire et les planeswalkers qu'il contrôle.
  if (defenderId === card.ownerId && staticsOfKind(g, card, "pasAttaquerProprietaire").length > 0 && (!permanent || /\bPlaneswalker\b/.test(cardTypeLine(g, g.cards[permanent]!)))) return `Cette créature ne peut pas attaquer son propriétaire (${defender.name}) ni ses planeswalkers.`;
  // Mystic Barrier : chaque barrière compte, avec sa dernière direction choisie.
  for (const barriere of battlefield(g)) {
    if (!barriere.directionChoisie || staticsOfKind(g, barriere, "attaqueDansLaDirection").length === 0) continue;
    const proche = nearestOpponent(g, card.controllerId, barriere.directionChoisie);
    if (proche !== defenderId || (permanent && !/\bPlaneswalker\b/.test(cardTypeLine(g, g.cards[permanent]!)))) return `${g.cardData[barriere.cardId]?.name ?? "Un effet"} : tu ne peux attaquer que l'adversaire le plus proche à ${barriere.directionChoisie === "left" ? "gauche" : "droite"}${proche ? ` (${g.players[proche]!.name})` : ""} et ses planeswalkers.`;
  }
  // Orzhov Advokist : « creatures that player controls can't attack you or planeswalkers you control until your next turn ».
  // Teyo, Geometric Tactician : seulement l'adversaire le plus proche dans la direction choisie (et ses planeswalkers).
  if (g.attackDirection) {
    const nearest = nearestOpponent(g, card.controllerId, g.attackDirection.dir);
    if (nearest !== defenderId) return `${g.attackDirection.source} : tu ne peux attaquer que l'adversaire le plus proche à ${g.attackDirection.dir === "left" ? "gauche" : "droite"}${nearest ? ` (${g.players[nearest]!.name})` : ""}.`;
  }
  // Port Razer : un joueur déjà attaqué ce tour (par cette créature) ne peut plus l'être.
  if (card.attackedPlayers?.turn === g.turn.number && card.attackedPlayers.ids.includes(defenderId) && staticsOfKind(g, card, "cantAttackAgain").some((s) => s.kind === "cantAttackAgain")) {
    return `${g.cardData[card.cardId]?.name ?? "Cette créature"} ne peut pas attaquer un joueur qu'elle a déjà attaqué ce tour (${defender.name}).`;
  }
  const ban = g.attackBans?.find((b) => (!b.sonProchainTour || b.sonProchainTour.en !== undefined) && b.attacker === card.controllerId && b.protectedId === defenderId && (!b.playerOnly || !permanent) && (!b.combat || (b.combat.turn === g.turn.number && b.combat.n === (g.turn.combats ?? 0))));
  if (ban?.combat) return `${ban.source} : tes créatures ne peuvent pas attaquer ${defender.name} pendant ce combat.`;
  if (ban?.sonProchainTour) return `${ban.source} : tes créatures ne peuvent pas attaquer ${defender.name} ni ses permanents pendant ce tour.`;
  if (ban) return `${ban.source} : tes créatures ne peuvent pas attaquer ${defender.name} ni ses planeswalkers jusqu'à son prochain tour.`;
  // Call for Aid, Overencumbered, Jace, Multiverse Architect : interdictions d'attaquer de ce tour (ou de ce combat).
  for (const i of g.interdictionsAttaque ?? []) {
    if (i.turn !== g.turn.number || (i.combat !== undefined && i.combat !== (g.turn.combats ?? 0))) continue;
    if (i.attaquant !== undefined && i.attaquant !== card.controllerId) continue;
    if (i.joueur !== undefined && (permanent || i.joueur !== defenderId)) continue;
    if (i.permanents) {
      const vise = permanent ? g.cards[permanent] : undefined;
      if (!vise || vise.controllerId !== i.permanents.controleur || !new RegExp(`\\b${i.permanents.sousType}\\b`).test(cardTypeLine(g, vise))) continue;
      return `${i.source} : tes créatures ne peuvent pas attaquer les ${i.permanents.sousType} de ${defender.name} ce tour-ci.`;
    }
    return i.joueur !== undefined ? `${i.source} : tu ne peux pas attaquer ${defender.name} ce tour-ci.` : `${i.source} : les créatures ne peuvent pas attaquer ${i.combat !== undefined ? "à ce combat" : "ce tour-ci"}.`;
  }
  // Illusionist's Gambit : « They can't attack you or planeswalkers you control that combat » (une bataille que ce joueur protège reste attaquable).
  const obligee = g.turn.attaqueObligee;
  if (obligee?.epargne === defenderId && obligee.ids.includes(card.instanceId) && (!permanent || /\bPlaneswalker\b/.test(cardTypeLine(g, g.cards[permanent]!)))) return `${obligee.source} : cette créature ne peut pas attaquer ${defender.name} ni ses planeswalkers pendant ce combat.`;
  // Promise of Loyalty, Immortal Obligation : tant que la créature a le marqueur.
  const bond = card.bondedTo?.find((b) => b.player === defenderId && (card.counters[b.counter] ?? 0) > 0);
  if (bond) return `Cette créature ne peut pas attaquer ${defender.name} ni ses planeswalkers tant qu'elle a un marqueur ${bond.counter}.`;
  // Chronomantic Escape : « Until your next turn, creatures can't attack you » (emblème temporaire du défenseur, 611.2a).
  for (const id of [...defender.zones.battlefield, ...defender.zones.command]) {
    const source = g.cards[id]!;
    for (const s of staticsOfOrEmblem(g, source)) {
      if (s.kind === "cantAttackYouWith" && hasKeyword(g, card, (s.keyword.charAt(0).toUpperCase() + s.keyword.slice(1)) as CombatKeyword)) return `${g.cardData[source.cardId]?.name ?? "Un permanent"} : les créatures avec ${s.keyword} ne peuvent pas attaquer ${defender.name} ni ses planeswalkers.`;
      if (s.kind === "cantAttackYouNamed" && g.cardData[card.cardId]?.name === s.name && !card.faceDown) return `${g.cardData[source.cardId]?.name ?? "Un permanent"} : les créatures nommées ${s.name} ne peuvent pas attaquer ${defender.name}.`;
      if (s.kind !== "cantAttackYou" || power > s.maxPower) continue;
      // « can't attack you » ne protège que le joueur : ses planeswalkers et ses batailles restent attaquables (508.1b).
      if (permanent && !s.chosenPlayer && !(s.planeswalkers && /\bPlaneswalker\b/.test(cardTypeLine(g, g.cards[permanent]!)))) continue;
      if (s.filter && !matchesFilter(g, card, { ...s.filter, whose: "all" }, source)) continue;
      if (s.monarch && monarchOf(g) !== defenderId) continue;
      const data = g.cardData[source.cardId];
      // Bow to My Command : le joueur choisi seulement ; ses planeswalkers aussi, mais pas ses batailles.
      if (s.chosenPlayer) {
        if (!source.chosenPlayers?.includes(card.controllerId) || (permanent && !/\bPlaneswalker\b/.test(cardTypeLine(g, g.cards[permanent]!)))) continue;
        return `${data?.name ?? "Un effet"} : les créatures de ${g.players[card.controllerId]?.name ?? "ce joueur"} ne peuvent pas attaquer ${defender.name} ni ses planeswalkers.`;
      }
      if (s.maxPower === CANT_ATTACK_YOU_ANY) return `${data?.name ?? "Un effet"} : ${s.filter?.enchantedByYou ? "cette créature ne peut" : "les créatures ne peuvent"} pas attaquer ${defender.name}.`;
      return `${data?.name ?? "Un permanent"} : les créatures de force ${s.maxPower} ou moins ne peuvent pas attaquer ${defender.name}.`;
    }
  }
  return null;
}

/** Le monarque de la partie (champ posé par la gestion du monarque), ou undefined. */
function monarchOf(g: GameState): PlayerId | undefined {
  return (g as GameState & { monarch?: PlayerId | null }).monarch ?? undefined;
}

/** Le défenseur (702.3) empêche-t-il d'attaquer ? Pas si un effet l'ignore ce tour (Krotiq Nestguard : « can attack this turn as though it didn't have defender »). */
export function defenderBlocksAttack(g: GameState, card: CardInstance): boolean {
  if (!hasKeyword(g, card, "Defender") || restrictionsDe(g, card).includes(CAN_ATTACK_DESPITE_DEFENDER)) return false;
  // Weathered Sentinels : seulement ceux qui l'ont attaqué (`cantAttackPlayer` écarte les autres).
  return !staticsOfKind(g, card, "attaqueMalgreDefense").length || !g.turnOrder.some((id) => aAttaqueAuDernierTour(g, id, card.controllerId));
}

/** Ce joueur a-t-il attaqué `victime` pendant son dernier tour ? */
const aAttaqueAuDernierTour = (g: GameState, id: PlayerId, victime: PlayerId): boolean => !g.players[id]!.hasConceded && (g.players[id]!.attaquesDernierTour ?? []).includes(victime);

/** La créature peut-elle attaquer maintenant (dégagée, sans mal d'invocation, sans défenseur) ? */
export function canAttack(...args: Parameters<typeof canAttackIn>): ReturnType<typeof canAttackIn> {
  return withReadOnlyLayers(args[0], () => canAttackIn(...args));
}
const sansTaxe = (t: ReturnType<typeof combatTaxOn>): boolean => t.generic === 0 && t.couts.length === 0;

/**
 * Peut attaquer sans rien payer : une taxe d'attaque n'est jamais obligatoire (508.1d), donc une créature taxée (Qal Sisma Behemoth, Brainwash…)
 * n'est ni forcée d'attaquer ni choisie par un bot.
 */
export function canAttackFree(g: GameState, card: CardInstance): boolean {
  return canAttack(g, card) && sansTaxe(combatTaxOn(g, card, "attack"));
}
function canAttackIn(g: GameState, card: CardInstance): boolean {
  return (
    card.zone === "battlefield" &&
    isCreature(g, card) &&
    !card.tapped &&
    (!card.summoningSick || hasKeyword(g, card, "Haste") || canAttackAsThoughHaste(g, card)) &&
    !defenderBlocksAttack(g, card) &&
    !cantAttack(g, card)
  );
}

/**
 * Pourquoi cette créature ne peut pas bloquer cet attaquant (règle 509.1b), ou null : vol / portée, imblocable,
 * peur, intimidation, rôder, cavalerie, ombre, marcheurs de terrain, protection. Le défenseur est le joueur
 * attaqué (le contrôleur du planeswalker attaqué, le protecteur de la bataille), à défaut le contrôleur du bloqueur.
 */
export function blockRestriction(...args: Parameters<typeof blockRestrictionIn>): ReturnType<typeof blockRestrictionIn> {
  return withReadOnlyLayers(args[0], () => blockRestrictionIn(...args));
}
function blockRestrictionIn(g: GameState, blocker: CardInstance, attacker: CardInstance): string | null {
  const name = g.cardData[blocker.cardId]?.name ?? "Cette créature";
  const aName = g.cardData[attacker.cardId]?.name ?? "l'attaquant";
  const no = (why: string) => `${name} ne peut pas bloquer ${aName}${why ? `, ${why}` : ""}.`;
  if (unblockableBy(g, attacker, blocker)) return `${aName} ne peut pas être bloqué(e) par ${name}.`;
  // Immortal Obligation : « can't block creatures you control » tant qu'elle a le marqueur de devoir.
  if (blocker.bondedTo?.some((b) => b.cantBlockYours && b.player === attacker.controllerId && (blocker.counters[b.counter] ?? 0) > 0)) return no("tant qu'elle a son marqueur");
  // Spin Engine : « Target creature can't block this creature this turn ».
  if (grantedTo(g, blocker).keywords.includes(`${CANT_BLOCK_PREFIX}${attacker.instanceId.toLowerCase()}`)) return no("car un effet l'en empêche ce tour");
  // Mogg Toady : « ~ can't block unless you control more creatures than attacking player ».
  for (const s of staticsOf(g, blocker)) if (s.kind === "restriction" && s.block && s.unlessMoreCreatures && !controlsMoreCreatures(g, blocker, attacker.controllerId)) return no("car son contrôleur ne contrôle pas plus de créatures que l'attaquant");
  // « ~ can't block creatures with power 4 or greater », « ~ can't block Humans », « Cowards can't block Warriors » (509.1b).
  for (const p of g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield)) {
    const source = g.cards[p]!;
    for (const s of staticsOfKind(g, source, "cantBlockMatch")) {
      if (s.kind !== "cantBlockMatch") continue;
      if (s.subject ? !matchesFilter(g, blocker, s.yours ? { ...s.subject, whose: "all" } : s.subject, source) : source.instanceId !== blocker.instanceId) continue;
      if (s.yours && attacker.controllerId !== source.controllerId) continue;
      if (s.yours && !s.power && !s.match) return no("car un effet l'en empêche");
      const ap = creatureStats(g, attacker).power;
      const byPower = s.power && (s.power.cmp === "gtSelf" ? ap > creatureStats(g, blocker).power : s.power.cmp === "ge" ? ap >= s.power.n : ap <= s.power.n);
      if (byPower || (s.match && blockerMatches(g, attacker, blocker, s.match))) return no("car elle ne peut pas bloquer une telle créature");
    }
  }
  for (const s of staticsOf(g, blocker)) if (s.kind === "blocksOnly" && !blockerMatches(g, attacker, blocker, s.match)) return no("car elle ne peut bloquer que certaines créatures");
  const restrictions = restrictionsDe(g, blocker, attacker);
  // Kraken of the Straits (la créature trop faible face à lui), Burden of Proof (« can't block Detectives »), Stratus Walk (« can block only creatures with flying »).
  if (restrictions.includes(CANT_BLOCK)) return no("car un effet l'en empêche");
  for (const k of restrictions) {
    const r = lireRestriction(k);
    if (r?.kind === "bloquePas" && blockerMatches(g, attacker, blocker, r.match)) return no("car elle ne peut pas bloquer une telle créature");
    if (r?.kind === "bloqueSeulement" && !blockerMatches(g, attacker, blocker, r.match)) return no("car elle ne peut bloquer que certaines créatures");
  }
  if (hasKeyword(g, attacker, "Flying") && !hasKeyword(g, blocker, "Flying") && !hasKeyword(g, blocker, "Reach")) return no("qui vole");
  const blockerColors = colorsOf(g, blocker);
  const isArtifact = /\bArtifact\b/.test(faceOf(g, blocker).typeLine);
  // Peur : seulement par des créatures-artefacts et/ou noires.
  if (hasKeyword(g, attacker, "Fear") && !blockerColors.includes("B") && !isArtifact) return no("qui a la peur");
  // Intimidation : créatures-artefacts, ou qui partagent une couleur avec l'attaquant.
  if (hasKeyword(g, attacker, "Intimidate") && !isArtifact) {
    const shared = colorsOf(g, attacker).some((c) => blockerColors.includes(c));
    if (!shared) return no("qui a l'intimidation");
  }
  // L'Anneau (701.54, niveau 1) : le porteur ne peut pas être bloqué par des créatures de plus grande force.
  if (isRingBearer(g, attacker) && creatureStats(g, blocker).power > creatureStats(g, attacker).power) return no("qui porte l'Anneau");
  // Rôder : pas par des créatures de plus grande force.
  if (hasKeyword(g, attacker, "Skulk") && creatureStats(g, blocker).power > creatureStats(g, attacker).power) return no("qui a le rôder");
  // Cavalerie : seulement par des créatures qui l'ont aussi.
  if (hasKeyword(g, attacker, "Horsemanship") && !hasKeyword(g, blocker, "Horsemanship")) return no("qui a la cavalerie");
  // Ombre : bloquée seulement par l'ombre, et l'ombre ne bloque que l'ombre.
  const shadowA = hasKeyword(g, attacker, "Shadow");
  const shadowB = hasKeyword(g, blocker, "Shadow");
  if (shadowA && !shadowB && !restrictions.includes(BLOCKS_SHADOW)) return no("qui a l'ombre");
  if (!shadowA && shadowB) return no("car une créature avec l'ombre ne peut bloquer que des créatures avec l'ombre");
  // Marcheurs de terrain : imblocable si le joueur attaqué contrôle un terrain de ce type.
  const defenderId = g.combat?.attackers[attacker.instanceId] ?? blocker.controllerId;
  const defender = g.players[defenderId];
  // Traversées qualifiées (702.14a) : « snow swampwalk », « legendary landwalk », « nonbasic landwalk ».
  const qualifiees = traverseesQualifiees(g, attacker);
  if (qualifiees.length > 0 && defender && !restrictions.includes(BLOCKS_LANDWALK) && !g.turnOrder.some((id) => g.players[id]!.zones.battlefield.some((p) => staticsOfKind(g, g.cards[p]!, "ignoreLandwalk").some((s) => s.walk === "*")))) {
    for (const { qualite, type } of qualifiees) {
      const convient = defender.zones.battlefield.some((id) => {
        const ligne = g.cards[id]!.faceDown ? "" : faceOf(g, g.cards[id]!).typeLine;
        return /\bLand\b/.test(ligne) && (!type || new RegExp(`\\b${type}\\b`).test(ligne)) && (!qualite || (qualite === "nonbasic" ? !/\bBasic\b/.test(ligne) : qualite === "snow" ? /\bSnow\b/.test(ligne) : /\bLegendary\b/.test(ligne)));
      });
      if (convient) return `${aName} ne peut pas être bloqué(e) : ${defender.name} contrôle ${!qualite ? "un désert" : `un terrain ${qualite === "nonbasic" ? "non de base" : qualite === "snow" ? `neigeux${type ? ` ${type}` : ""}` : "légendaire"}`}.`;
    }
  }
  for (const [keyword, landType] of Object.entries(LANDWALKS)) {
    // Legions of Lim-Dûl : « Snow swampwalk » n'est pas une traversée des marais, même si la liste de mots-clés de la carte le dit.
    if (qualifiees.some((q) => q.type === landType) && !grantedTo(g, attacker).keywords.includes(keyword.toLowerCase())) continue;
    if (!hasKeyword(g, attacker, keyword as CombatKeyword) || !defender || restrictions.includes(BLOCKS_LANDWALK)) continue;
    // Undertow : « Creatures with islandwalk can be blocked as though they didn't have islandwalk. »
    if (g.turnOrder.some((id) => g.players[id]!.zones.battlefield.some((p) => staticsOfKind(g, g.cards[p]!, "ignoreLandwalk").some((s) => s.walk === keyword || s.walk === "*")))) continue;
    const walks = defender.zones.battlefield.some((id) => {
      const land = g.cards[id]!;
      return !land.faceDown && /\bLand\b/.test(faceOf(g, land).typeLine) && new RegExp(`\\b${landType}\\b`).test(faceOf(g, land).typeLine);
    });
    if (walks) return `${aName} ne peut pas être bloqué(e) : ${defender.name} contrôle un terrain ${landType}.`;
  }
  if (protectedFromObject(g, attacker, blocker)) return no("qui a la protection contre cette créature");
  // Champion of Lambholt : les créatures de force inférieure à la sienne ne peuvent pas bloquer les créatures de son contrôleur.
  const blockerPower = creatureStats(g, blocker).power;
  for (const id of g.players[attacker.controllerId]?.zones.battlefield ?? []) {
    const source = g.cards[id]!;
    if (!isCreature(g, source) || !staticsOfKind(g, source, "cantBlockYoursWeaker").some((s) => s.kind === "cantBlockYoursWeaker")) continue;
    if (blockerPower < creatureStats(g, source).power) return no(`car sa force est inférieure à celle de ${g.cardData[source.cardId]?.name ?? "une créature"}`);
  }
  return null;
}

/** Masako the Humorless : cette créature engagée bloque comme si elle était dégagée (509.1a). */
export const bloqueEngagee = (g: GameState, card: CardInstance): boolean => statiquesEnVigueur(g, card.controllerId, "bloqueEngagee").length > 0;

/**
 * Nowhere to Run, Glaring Spotlight, Detection Tower : ce joueur cible-t-il ce que contrôle `vise` comme sans défense talismanique ?
 * « your opponents and creatures your opponents control » : les adversaires du contrôleur de l'effet.
 */
export function cibleMalgreTalisman(g: GameState, casterId: PlayerId, vise: PlayerId, joueur = false): boolean {
  return statiquesEnVigueur(g, undefined, "malgreTalisman").some((a) => (a.s.parTous || a.controllerId === casterId) && (!joueur || a.s.joueurs) && isOpponent(g, a.controllerId, vise));
}

/** La créature peut-elle bloquer cet attaquant ? Sans attaquant : peut-elle bloquer tout court ? */
export function canBlock(...args: Parameters<typeof canBlockIn>): ReturnType<typeof canBlockIn> {
  return withReadOnlyLayers(args[0], () => canBlockIn(...args));
}
/** Peut bloquer sans rien payer (les bots ne paient pas de taxe de blocage : Qal Sisma Behemoth, Archangel of Tithes, Heat Wave). */
export function canBlockFree(g: GameState, card: CardInstance, attacker: CardInstance): boolean {
  if (!canBlock(g, card, attacker)) return false;
  const t = blockTaxFor(g, card, attacker);
  return sansTaxe(combatTaxOn(g, card, "block", [attacker])) && t.generic === 0 && t.life === 0 && !t.mana;
}
function canBlockIn(g: GameState, card: CardInstance, attacker?: CardInstance): boolean {
  if (card.zone !== "battlefield" || !isCreature(g, card) || (card.tapped && !bloqueEngagee(g, card)) || cantBlock(g, card)) return false;
  return !attacker || blockRestriction(g, card, attacker) === null;
}

/** Le permanent sur le point d'être sacrifié, tel qu'il est (608.2h : « the sacrificed creature's power », « the mana value of the sacrificed permanent »). Force et endurance 0 si ce n'est pas une créature. */
export function sacrificedInfo(g: GameState, card: CardInstance): { power: number; toughness: number; manaValue: number; typesCreature?: string[]; typeLine: string; colors: string[]; suspected?: true } {
  return { ...(card.zone !== "battlefield" || isCreature(g, card) ? creatureStats(g, card) : { power: 0, toughness: 0 }), manaValue: card.faceDown ? 0 : (g.cardData[card.cardId]?.manaValue ?? 0), ...(isCreature(g, card) ? { typesCreature: typesDeCreature(g, card) } : {}), typeLine: g.cardData[card.cardId] ? cardTypeLine(g, card) : "", colors: colorsOf(g, card), ...(card.suspected ? { suspected: true as const } : {}) };
}

/** Les valeurs d'un objet, où qu'il soit : permanent (couches), carte d'une autre zone (valeurs imprimées), sort sur la pile (202.3e : le X choisi compte). */
export interface ObjectInfo { power: number; toughness: number; manaValue: number; colors: number }

export function objectInfo(g: GameState, card: CardInstance): ObjectInfo {
  const data = g.cardData[card.cardId];
  const stats = card.zone !== "battlefield" || isCreature(g, card) ? creatureStats(g, card) : { power: 0, toughness: 0 };
  const x = card.zone === "stack" ? (card.xValue ?? 0) * ((data?.manaCost ?? "").match(/\{X\}/g)?.length ?? 0) : 0;
  return { power: stats.power, toughness: stats.toughness, manaValue: card.faceDown ? 0 : (data?.manaValue ?? 0) + x, colors: colorsOf(g, card).length };
}
