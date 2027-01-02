import { joueurDeLEvenement } from "../joueur-evenement.js";
import { blessuresDuTour } from "../reducer-degats.js";
import { addContinuousEffect, forceDeBase } from "../layers.js";
import { editCard } from "../etat-copie.js";
import { playerCounterAmount } from "../counters.js";
// Contexte partagé par les familles d'effets : tout ce que `applySpellEffects` calcule avant de parcourir les effets.
import { blockedBy, blockersOf, creatureStats, hasKeyword, isCreature, objectInfo, type ObjectInfo } from "../combat.js";
import { V } from "../reducer-variables.js";
import { rangsDepuis, type Effect, type PermanentFilter, type SpellEffects, type Target, type ThisWay, type TokenSpec, type Who, cibleRepond, matchesCardInHand, matchesPermanent, resolveAmount, resoudreTypes, typeLineMatches, withThresholdBounds } from "../effects.js";
import { type Duration } from "../effects-types.js";
import { symbolesDepenses, isManaType } from "../mana.js";
import { copiable, arriverAttaquante, defendingPlayerOf, cardName, villainChoosers, currentTypeLine, emit, emitEnters, grantKeywords, log, moveCardTo, newInstance, opponentsOf, playersWithMoreLands, replaceDestruction, tokenCount, tokenReplacement, registerTokenData } from "../reducer.js";
import { sousTypesDuJeton } from "../reducer-divers.js";
import { arriverBloquante } from "../reducer-combat.js";
import { askReplacementChoice } from "../replacement.js";
import { ATTACKS_EACH_COMBAT } from "../text.js";
import { type DamageSource, stateOf, devotionBonus, sourceLastKnown, colorsAmongPermanents, countValue, greatestCommonTypeCount, partySize, sharesCreatureType, typeLineHasCreatureType, cardTypeLine } from "../statics.js";
import type { CardInstance, CardInstanceId, GameState, PlayerId, PlayerState, Zone } from "../types.js";
import { RE_EPHEMERE_RITUEL } from "../motifs-types.js";
import { joueursEnTete, noteFait } from "../statics-conditions-tour.js";
import { descriptionFait } from "../reducer-instances.js";

const RE_TYPE_DE_CARTE = /^(?:Artifact|Battle|Creature|Enchantment|Instant|Kindred|Land|Planeswalker|Sorcery)$/;

/** Les valeurs qui changent d'un effet à l'autre pendant la résolution d'un même sort ou d'une même capacité. */
export interface EffectState {
  /** « Choose a card name » : le nom choisi (ou pris à une carte) pendant cette résolution ; vide si aucun. */
  nomChoisi?: string;
  /** Conditions vérifiées une seule fois pendant cette résolution (`Effect.condNote`). */
  condNotes?: Record<string, boolean>;
  dealt: number;
  /** La carte trouvée par `discover` dans cette résolution (Hit the Mother Lode). */
  decouverte?: CardInstanceId;
  /** The Mighty Will Fall : l'adversaire au plus de points de vie, choisi une fois pour toute la résolution (égalité départagée par le contrôleur). */
  mostLifeOpponent?: PlayerId;
  /** Chandra, Roaring Flame : les joueurs qui ont reçu des blessures pendant cette résolution (« each player dealt damage this way »). */
  playersDealt?: PlayerId[];
  /** Les créatures qui se sont battues (« a creature that fought this way »). */
  battus?: CardInstanceId[];
  /** Les permanents qui ont reçu un marqueur par prolifération. */
  proliferes?: CardInstanceId[];
  /** Spectacular Showdown, Agitator Ant : les permanents qui ont reçu des marqueurs pendant cette résolution (« that had counters put on it this way »), par genre. */
  counteredThisWay?: { id: CardInstanceId; kind: string; by?: PlayerId }[];
  /** Grub : « the blighted creature » : celle que « you may blight 1 » vient de faner (701.68). */
  fletrie?: CardInstanceId;
  /** The Second Doctor : les joueurs qui ont pioché avec « each player may draw a card ». */
  drewThisWay?: PlayerId[];
  /** Nyssa of Traken : le nombre de permanents sacrifiés par « sacrifice any number of … ». */
  sacrificedCount?: number;
  /** Cartes piochées par les effets « pioche » de cette résolution (Explosion of Riches). */
  cartesPiochees?: number;
  /** « If you can't », « each player who can't », « for each opponent who can't » : les joueurs qui n'ont pas pu faire la dernière action demandée (sacrifier, se défausser, payer…). */
  impossible?: PlayerId[];
  /** Entrapment Maneuver : « that creature's toughness » après « sacrifices an attacking creature » (dernière créature sacrifiée par l'effet). */
  sacrificedStats?: { power: number; toughness: number; manaValue?: number; typesCreature?: string[]; /** « If the sacrificed creature was a Human / red / legendary / suspected » (`ifSacrificed`). */ typeLine?: string; colors?: string[]; suspected?: true; /** Corpse Cobble : « sacrifice any number of creatures » : le nombre de permanents sacrifiés (les autres valeurs sont des totaux). */ count?: number };
  /** Rakdos, the Showstopper : les permanents dont la pièce est tombée sur face (« tails ») pour `flipCoinEach`. */
  coinTails?: CardInstanceId[];
  /** Pile ou face (705) : le dernier tirage a-t-il été gagné ? */
  flipWon?: boolean;
  /** Pile ou face : les tirages gagnés par le dernier `flipCoins` / `flipCoinsUntilLose`, et si l'un d'eux a été perdu (« until you lose a flip »). */
  flipsWon?: number;
  flipLost?: boolean;
  /** Les tirages perdus (ou les côtés face) du dernier `pieces`. */
  flipsLost?: number;
  /** Priority Boarding : la carte révélée dont la valeur de mana est sous le résultat du dé. */
  revelee?: CardInstanceId;
  /** Fiery Gambit : « has no effect » : plus aucun des effets suivants du sort n'a lieu. */
  noEffect?: boolean;
  /** Le numéro de l'événement du dernier effet appliqué, repris par l'effet suivant quand la phrase les fait en même temps (`Effect.ensemble`). */
  evenement?: number;
  /** Dé (706) : le dernier résultat. */
  dieRoll?: number;
  /** Luck Bobblehead : tous les résultats des dés lancés par cette résolution. */
  diceResults?: number[];
  /** « Roll two d6 and choose one result » : le résultat non choisi (« the other result »). */
  otherDie?: number;
  /** Affrontement : le dernier a-t-il été gagné ? */
  clashWon?: boolean;
  /** Vote : le nombre de votes de chaque option. */
  votes?: Record<string, number>;
  /** Ce que chaque joueur a voté ou choisi (id du joueur → options). */
  voteBy?: Record<string, string[]>;
  /** Ensnared by the Mara : les cartes trouvées par « exile cards … until » pendant cette résolution (une par joueur concerné). */
  revealHits?: CardInstanceId[];
  /** Les autres cartes révélées par « … until », mises dessous dans un ordre aléatoire. */
  revealedToBottom?: CardInstanceId[];
  /** The Nipton Lottery : le permanent tiré au hasard (« Choose a creature at random »). */
  randomChosen?: CardInstanceId;
  // Gix : les cartes exilées par l'effet précédent (« cards exiled this way »).
  exiledThisWay: CardInstanceId[];
  // Finale of Devastation : la carte trouvée vient du cimetière (pas de mélange « if you search your library this way »).
  foundInGraveyard: boolean;
  lost: number;
  // Ephemerate : « Exile target creature you control, then return it… » (la carte exilée par ce sort).
  lastExiled: { id: CardInstanceId; zone: Zone } | undefined;
  /** La source que cette résolution vient d'exiler (« Exile ~, then return it to the battlefield »). */
  sourceExilee?: CardInstanceId;
  // Fractured Identity : ses valeurs copiables et son contrôleur juste avant l'exil (dernières informations connues, 608.2h).
  lastExiledInfo: { values: { dataId: string; faceIndex: number }; controllerId: PlayerId; name: string } | undefined;
  exiledWithSource: boolean;
  /** Les objets touchés par l'effet précédent (jetons créés, carte exilée), pour « exile them at the beginning of the next end step » (603.7). */
  lastObjects: CardInstanceId[];
  /** Quel effet les a produits (les effets consécutifs du même genre s'accumulent). */
  lastObjectsEffect: number;
  /** Les objets notés par chaque effet, par indice d'effet (`of: { avant }` des capacités retardées). */
  objets?: Record<number, CardInstanceId[]>;
  /** Un coût « you may sacrifice / discard » a bien été payé (603.12 : la capacité réflexe « When you do » en dépend). */
  paid: boolean;
  /** « you may pay {X} », « … any number of times », « any amount of life » : le nombre payé, lu comme X et comme « that many » par la suite (107.3, 608.2c). */
  nombrePaye?: number;
  /** « you may pay … {E} » (`payEnergy`) : le nombre de marqueurs payés ; absent s'il n'a pas payé. */
  energyPaid?: number;
  /** Oversimplify : la force totale des créatures exilées par `exileAll`, par contrôleur (dernières informations connues). */
  exiledPower?: Record<PlayerId, number>;
  /** Coalition Relic : les marqueurs retirés par « remove all … counters from ~ ». */
  countersRemoved?: number;
  /** Madcap Experiment : le nombre de cartes révélées par le dernier `revealUntil`. */
  revealedCount?: number;
  /** Les jetons artefacts nommés que l'effet d'avant vient de créer (« Attach it to ~ »). */
  jetonsNommes?: CardInstanceId[];
  /** Les permanents retenus par `choisirPermanents`, et l'écart entre leurs forces à ce moment. */
  choisis?: CardInstanceId[];
  ecartForceChoisis?: number;
  /** Surrounded by Orcs : l'Armée du dernier `amass`. */
  amassed?: CardInstanceId;
  /** Illusionist's Gambit : les créatures que `removeFromCombat` (groupe) vient de retirer. */
  retiresDuCombat?: CardInstanceId[];
  /** Stinging Study : le commandant choisi pour « a commander you own » (celui qui en a deux). */
  commanderChosen?: CardInstanceId;
  /** Tevesh Szat, Doom of Fools : le permanent sacrifié par le coût facultatif (`mayPayCost`) était un commandant. */
  sacrificedCommander?: boolean;
  /** Les cartes meulées par le dernier effet « mill ». */
  milledThisWay?: CardInstanceId[];
  /** Spinerock Tyrant : « those spells gain wither » : les copies de sort faites par l'effet `copySpell` de cette résolution. */
  copiesDuSort?: CardInstanceId[];
  /** Snort : les joueurs qui ont défaussé leur main (« who discarded their hand this way »). */
  mainsJetees?: PlayerId[];
  /** Les cartes défaussées par l'effet `discardChoose` (Narset of the Ancient Way : « When you discard a nonland card this way »). */
  discardedThisWay?: CardInstanceId[];
  /** Valeur de mana totale des cartes non-terrain révélées par `revealTopToHand` ; absente si aucune ne l'a été. */
  revealedNonlandMv?: number;
  /** Jace, Mirror Mage : la carte piochée et révélée (`drawReveal`). */
  drawnRevealed?: CardInstanceId;
  /** « you may tap X untapped Myr you control » (`tapUntappedX`) : le nombre engagé. */
  tappedThisWay?: number;
  /** Un coût facultatif (« you may pay … {E} », « you may tap X … ») a été payé : « If you do, … » (`ifPaid`). */
  optionalDone?: boolean;
  /** Zimone : « the first time this ability has resolved this turn » (calculé une fois par résolution). */
  resolutionNumber?: number;
  /** Vexing Radgull : « … if they don't have any rad counters. Otherwise, … » (condition lue une fois, avant les marqueurs donnés). */
  eventPlayerRad?: boolean;
  /** Treasure Map : « Then if there are three or more landmark counters on it, remove those counters, … » (condition vérifiée une fois). */
  selfCountersHeld?: boolean;
  /** Brique « dessus de la bibliothèque » : les cartes regardées, révélées, meulées ou exilées (`spell-exec/dessus.ts`). */
  top?: EtatDessus;
  /** L'indice de l'effet en cours de résolution. */
  current: number;
  /** Les cartes déplacées par chaque effet de la résolution (« … this way »), par indice d'effet. */
  moves: Record<number, MoveRecord[]>;
  /** Les déplacements des tours déjà faits d'un processus répété (« repeat this process »), pour `ThisWay.cumul`. */
  repetees?: MoveRecord[];
  /** Le type de chaque effet : « up to three target … » donne un effet par cible, comptés ensemble par « … this way ». */
  kinds: Effect["type"][];
}

/** Ce que désignent « them », « it » et « the rest » (608.2c). */
export interface EtatDessus {
  /** Toutes les cartes, dans l'ordre, et leur zone de départ. */
  ids: CardInstanceId[];
  zone: Zone;
  /** Recherche (`topSearch`) : les cartes trouvées ailleurs que dans `zone`, et les bibliothèques fouillées (à mélanger par `topShuffle`). */
  zoneDe?: Record<CardInstanceId, Zone>;
  fouillees?: PlayerId[];
  /** « it », « that card » : la carte trouvée par « until », ou la dernière choisie. */
  hits: CardInstanceId[];
  /** Les cartes de la dernière prise (« If you put a Town card into your hand this way »). */
  prises: CardInstanceId[];
  /** Choisies (« reveal … from among them ») et pas encore déplacées : « the rest » ne les comprend pas. */
  enAttente: CardInstanceId[];
  /** Déjà rangées dans la bibliothèque : « the rest » ne les désigne plus. */
  rangees: CardInstanceId[];
  /** Le dernier choix facultatif a-t-il eu lieu, la dernière prise a-t-elle pris une carte ? */
  fait: boolean;
  /** Le type de créature choisi à la résolution d'une capacité. */
  typeChoisi?: string;
  /** Une condition est vérifiée une fois pour toute sa phrase. */
  verifiee?: { cond: string; index: number; tenue: boolean };
}

/** Un déplacement de carte pendant un effet : zones et type de carte juste avant (dernière information connue). */
export interface MoveRecord {
  cardId: CardInstanceId;
  from: Zone;
  to: Zone;
  typeLine: string;
  /** Son contrôleur juste avant (« creatures you controlled that were destroyed this way »). */
  controllerId: PlayerId;
  token?: boolean;
  /** Détruit (701.8), même si un remplacement l'a envoyé ailleurs qu'au cimetière (614). */
  destroyed?: boolean;
  /** Défaussée (701.9), même envoyée ailleurs qu'au cimetière (folie, Library of Leng). */
  discarded?: boolean;
  /** Parley : carte révélée (sans changer de zone) par l'effet ; ne compte que pour « revealed this way ». */
  revealed?: boolean;
  /** Kaima : provoquée (sans changer de zone) ; ne compte que pour « goaded this way ». */
  provoque?: true;
  /** Ses couleurs (W, U, B, R, G) juste avant : « for each blue card exiled this way ». */
  colors?: string[];
  /** Ses valeurs juste avant (608.2h). */
  info: ObjectInfo;
}

/** Ce qu'étaient les cibles au début de la résolution (dernières informations connues, 608.2h), dans l'ordre des cibles. */
export interface DebutCibles {
  /** Toutes leurs valeurs (« that card's power » après l'avoir renvoyée en main). */
  infos: (ObjectInfo | undefined)[];
  /** Valeur de mana (Aura Mutation : « that enchantment's mana value » après l'avoir détruit). */
  valeurs: (number | undefined)[];
  /** Ligne de type (Counterlash : « a spell that shares a card type with it »). */
  lignes: (string | undefined)[];
  /** Force et endurance (« Exile target creature. Its controller gains life equal to its power. »). */
  stats: (ReturnType<typeof creatureStats> | undefined)[];
  /** Contrôleur (« its controller » après « destroy target creature ») et propriétaire. */
  controleurs: (PlayerId | undefined)[];
  /** Ce que répondaient les cibles aux descriptions de l'effet (`EtatDeCible`), par description et numéro de cible. */
  etats?: Record<string, boolean>;
  proprietaires: (PlayerId | undefined)[];
  /** « that creature wasn't dealt damage this turn » : le permanent visé a déjà reçu des blessures ce tour (absent : cible illégale ou qui n'est pas une carte). */
  blessees: (boolean | undefined)[];
  /** « the number of counters on that creature » : ceux qu'elle portait. */
  marqueurs?: (Record<string, number> | undefined)[];
  /** « If it was a token » : la cible était un jeton. */
  jetons: (boolean | undefined)[];
  /** Saw in Half : ses valeurs copiables (707.2), notées seulement quand un effet en a besoin. */
  copiables?: ({ dataId: string; faceIndex: number } | undefined)[];
}

/** Les marqueurs d'un genre (`*` : tous). */
function nombreDeMarqueurs(marqueurs: Record<string, number> | undefined, genre: string): number {
  return genre === "*" ? Object.values(marqueurs ?? {}).reduce((n, v) => n + v, 0) : (marqueurs?.[genre] ?? 0);
}

export function debutDesCibles(g: GameState, targets: Target[], legal: boolean[]): DebutCibles {
  const legales = targets.map((t, i) => (legal[i] && t.kind === "card" ? g.cards[t.id] : undefined));
  return {
    infos: legales.map((c) => (c ? objectInfo(g, c) : undefined)),
    valeurs: legales.map((c) => {
      // Jolted Awake : « that card's mana value » (une carte du cimetière ciblée).
      if (c && c.zone === "stack" && !c.ability) {
        // Mana Drain : « that spell's mana value » (sur la pile, le X choisi compte, 202.3e).
        const data = g.cardData[c.cardId];
        return (data?.manaValue ?? 0) + (c.xValue ?? 0) * ((data?.manaCost ?? "").match(/\{X\}/g)?.length ?? 0);
      }
      return c && (c.zone === "battlefield" || c.zone === "graveyard") ? (c.isToken ? 0 : (g.cardData[c.cardId]?.manaValue ?? 0)) : undefined;
    }),
    lignes: legales.map((c) => {
      const d = c ? g.cardData[c.cardId] : undefined;
      return d ? (d.faces?.[c!.faceIndex]?.typeLine ?? d.typeLine) : undefined;
    }),
    stats: legales.map((c) => (c && c.zone === "battlefield" && isCreature(g, c) ? creatureStats(g, c) : undefined)),
    controleurs: targets.map((t) => (t.kind === "card" ? g.cards[t.id]?.controllerId : undefined)),
    proprietaires: targets.map((t) => (t.kind === "card" ? g.cards[t.id]?.ownerId : undefined)),
    blessees: legales.map((c) => (c ? c.lastDamagedTurn === g.turn.number : undefined)),
    marqueurs: legales.map((c) => (c && c.zone === "battlefield" ? { ...c.counters } : undefined)),
    jetons: legales.map((c) => (c ? !!c.isToken : undefined)),
  };
}

export function makeEffectContext(g: GameState, source: CardInstance, effects: Effect[], targets: Target[], legal: boolean[], repris?: EffectState) {
  const caster = g.players[source.controllerId]!;
  const x = source.xValue ?? 0;
  const ability = source.ability;
  const sourceName = ability?.sourceName ?? cardName(g, source);
  const eventAmount = ability?.eventAmount ?? 0;
  // Choix scélérat (701.55a) : « that player » devient tour à tour chaque joueur qui a pris l'option (`villain`).
  let eventPlayer = g.players[joueurDeLEvenement(g, source, effects) ?? ""];
  // D'où viennent les blessures : un éphémère ou un rituel, ou un permanent (pour les effets qui les modifient).
  const sourceLki = sourceLastKnown(g, source);
  const damageFrom: DamageSource = {
    controllerId: caster.id,
    spell: !ability && RE_EPHEMERE_RITUEL.test(currentTypeLine(g, source)),
    combat: false,
    colors: sourceLki ? sourceLki.colors : (g.cardData[source.cardId]?.colors ?? []),
    // Le permanent qui inflige les blessures (capacité d'une créature : Keen Sense).
    sourceId: ability ? ability.sourceId : source.instanceId,
    // 608.2h : la source partie du champ de bataille, telle qu'elle y était.
    ...(sourceLki ? { lastKnown: sourceLki } : {}),
  };
  const state: EffectState = {
    dealt: 0,
    exiledThisWay: [],
    // 603.12 : une capacité réflexe (« When you do, … cards discarded this way ») connaît la résolution qui l'a créée.
    moves: ability?.reprise ? { [-1]: ability.reprise.moves } : !ability && source.defausseesEnCout ? { [-1]: source.defausseesEnCout } : {},
    kinds: effects.map((e) => e.type),
    ...(ability?.reprise?.dieRoll !== undefined ? { dieRoll: ability.reprise.dieRoll } : {}),
    ...(ability?.reprise?.amassed ? { amassed: ability.reprise.amassed } : {}),
    foundInGraveyard: false,
    lost: 0,
    lastExiled: undefined,
    lastExiledInfo: undefined,
    exiledWithSource: false,
    lastObjects: [],
    lastObjectsEffect: -1,
    paid: false,
    current: -1,
    // Résolution interrompue par un choix : ce qu'elle avait retenu.
    ...(repris ? structuredClone(repris) : {}),
  };
  const given = () =>
    Object.values(g.cards).filter((c) => c.zone === "battlefield" && c.ownerId === caster.id && opponentsOf(g, caster.id).some((p) => p.id === c.controllerId)).length;
  // Dévotion au noir : les {B} des coûts des permanents qu'on contrôle (hybrides compris).
  const devotionTo = (color: string) =>
    caster.zones.battlefield
      .map((id) => g.cards[id]!)
      .filter((c) => !c.faceDown)
      .reduce((n, c) => {
        const data = g.cardData[c.cardId];
        const cost = data?.faces?.[c.faceIndex]?.manaCost || data?.manaCost || "";
        return n + [...cost.matchAll(/\{([^}]+)\}/g)].filter((m) => m[1]!.toUpperCase().split("/").includes(color)).length;
      }, devotionBonus(g, caster.id));
  const devotion = () => devotionTo("B");
  // `who` : le joueur touché, pour les quantités propres à chaque joueur (« for each creature they control »).
  const amountOf = (a: Parameters<typeof resolveAmount>[0], who: PlayerState = caster): number =>
    resolveAmount(a, state.nombrePaye ?? x, state.sacrificedCount ?? state.nombrePaye ?? eventAmount, {
      perPlayer: (pc) =>
        "thisWay" in pc
          ? countThisWay(state, pc.thisWay, ability?.sourceId ?? source.instanceId, who.id)
          : "count" in pc
          ? Math.max(0, countValue(g, pc.count, { ...(self ?? source), controllerId: who.id }))
          : "lifeFraction" in pc
          ? Math.max(0, (pc.down ? Math.floor : Math.ceil)(who.life / pc.lifeFraction))
          : "permanents" in pc
          ? who.zones.battlefield.map((id) => g.cards[id]!).filter((c) => matchesPermanent(g, c, { ...pc.permanents, controller: "you" }, who.id)).length
          : who.zones[pc.cards].filter((id) => !pc.types || typeLineMatches(currentTypeLine(g, g.cards[id]!), pc.types)).length,
      dealt: state.dealt,
      lost: state.lost,
      hand: caster.zones.hand.length,
      drew: a === "drew" ? new Set((state.drewThisWay ?? []).filter((id) => opponentsOf(g, caster.id).some((o) => o.id === id))).size : 0,
      given: a === "given" ? given() : 0,
      devotion: a === "devotion" || a === "-devotion" ? devotion() : 0,
      count: (filter, all, ofPlayer) => {
        // Ezuri's Predation : « for each creature your opponents control » : un filtre qui nomme un autre contrôleur que « you » compte tous les permanents.
        if (ofPlayer === undefined) return (all || (filter.controller !== undefined && filter.controller !== "you") ? allMatching(filter) : controlledMatching(filter)).length;
        // « for each Zombie that player controls » : les permanents du joueur ciblé (ou de l'événement).
        const who = ofPlayer === "event" ? eventPlayer : player(ofPlayer);
        return who ? who.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, { ...filter, controller: "you" }, who.id)).length : 0;
      },
      quantity: (q) => {
        if ("moins" in q) return Math.max(0, amountOf(q.moins[0], who) - amountOf(q.moins[1], who));
        if ("votes" in q) return state.votes?.[q.votes === "@you" ? caster.id : q.votes] ?? 0;
        if ("counters" in q) return (self?.zone !== "battlefield" && ability?.sourceCounters ? ability.sourceCounters : self?.counters)?.[q.counters] ?? 0;
        if ("dieRoll" in q) return state.dieRoll ?? 0;
        if ("colorsSpent" in q) return (ability ? self : source)?.colorsSpent ?? 0;
        if ("selonFolie" in q) return (ability ? self : source)?.castAlt === "madness" ? x : q.selonFolie.sinon;
        if ("kicks" in q) return self?.kickCount ?? (self?.kicked ? 1 : 0);
        if ("devotionToChosen" in q) return ability?.color && isManaType(ability.color) && ability.color !== "C" ? devotionTo(ability.color) : 0;
        // 202.3 : valeur de mana d'un permanent (valeurs copiables ; un jeton sans coût vaut 0).
        if ("greatest" in q) return q.greatest === "manaValue" ? Math.max(0, ...allMatching(q.filter).map((c) => g.cardData[c.cardId]?.manaValue ?? 0)) : Math.max(0, ...allMatching(q.filter).filter((c) => isCreature(g, c)).map((c) => creatureStats(g, c)[q.greatest as "power" | "toughness"]));
        if ("oddDice" in q) return (state.diceResults ?? []).filter((r) => r % 2 !== 0).length;
        if ("differentDice" in q) return new Set(state.diceResults ?? []).size;
        if ("totalDice" in q) return (state.diceResults ?? []).reduce((a, b) => a + b, 0);
        if ("otherDie" in q) return state.otherDie ?? 0;
        if ("votants" in q) return votantsDe(q.votants).length;
        if ("nbJoueurs" in q) return whoOf(q.nbJoueurs).length;
        if ("evenDice" in q) return (state.diceResults ?? []).filter((r) => r % 2 === 0).length;
        if ("sacrificed" in q && q.linked && !(ability?.sacrificedStats ?? source.sacrificedStats)) {
          // Bishop of Binding : sans carte exilée pour un coût, « the exiled card » est celle que la source a exilée (607.2a).
          const porteur = ability?.sourceId ?? source.instanceId;
          // 607.3 : plusieurs cartes exilées (capacité doublée) : la somme des valeurs.
          return Math.max(0, Object.values(g.cards).filter((c) => c.zone === "exile" && c.exiledWith === porteur).reduce((total, c) => total + objectInfo(g, c)[q.sacrificed], 0));
        }
        if ("sacrificed" in q) return Math.max(0, (state.sacrificedStats ?? ability?.sacrificedStats ?? source.sacrificedStats ?? (ability ? g.cards[ability.sourceId]?.sacrificedStats : undefined))?.[q.sacrificed] ?? 0);
        if ("commonType" in q) return greatestCommonTypeCount(g, caster.id);
        if ("sharedTypeAttackers" in q) {
          const me = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
          if (!me || !g.combat) return 0;
          const info = (c: CardInstance) => ({ typeLine: cardTypeLine(g, c), oracleText: g.cardData[c.cardId]?.oracleText ?? "" });
          return Object.keys(g.combat.attackers).filter((id) => id !== me.instanceId && g.cards[id]?.zone === "battlefield" && sharesCreatureType(info(g.cards[id]!), info(me))).length;
        }
        if ("cantDiscard" in q) return state.impossible?.length ?? 0;
        if ("mostDiscarded" in q) {
          // Windfall : le plus grand nombre de cartes défaussées « this way » par un même joueur (le dernier effet qui a défaussé).
          for (let i = state.current; i >= 0; i--) {
            const found = (state.moves[i] ?? []).filter((m) => m.from === "hand" && m.to === "graveyard");
            if (found.length === 0) continue;
            const per = new Map<string, number>();
            for (const m of found) per.set(g.cards[m.cardId]?.ownerId ?? "", (per.get(g.cards[m.cardId]?.ownerId ?? "") ?? 0) + 1);
            return Math.max(...per.values());
          }
          return 0;
        }
        if ("party" in q) return partySize(g, caster.id);
        if ("xPaid" in q) return state.nombrePaye ?? x;
        if ("powerDifference" in q) {
          const t = legal[q.powerDifference] && targets[q.powerDifference]?.kind === "card" ? g.cards[targets[q.powerDifference]!.id] : undefined;
          const src = (ability ? g.cards[ability.sourceId] : undefined) ?? source;
          return t && t.zone === "battlefield" && src.zone === "battlefield" ? Math.max(0, creatureStats(g, t).power - creatureStats(g, src).power) : 0;
        }
        if ("commanderCasts" in q) {
          const p = q.commanderCasts === "you" ? caster : legal[q.commanderCasts] && targets[q.commanderCasts]?.kind === "player" ? g.players[targets[q.commanderCasts]!.id] : undefined;
          return Object.values(p?.commanderCasts ?? {}).reduce((a, b) => a + b, 0) + (q.plusX ? x : 0);
        }
        if ("energyPaid" in q) return state.energyPaid ?? 0;
        if ("manaSpentOnSource" in q) return ((ability ? g.cards[ability.sourceId] : undefined) ?? source).manaSpentCast?.length ?? 0;
        if ("snowSpent" in q) return (source.snowSpentCast ?? "").length;
        if ("symbolsSpent" in q) return symbolesDepenses(((ability ? g.cards[ability.sourceId] : undefined) ?? source).manaSpentCast, q.symbolsSpent);
        if ("originSpent" in q) return ((ability ? g.cards[ability.sourceId] : undefined) ?? source).originSpentCast?.[q.originSpent] ?? 0;
        if ("countersRemoved" in q) return state.countersRemoved ?? (ability?.removedByCost ? x : 0);
        if ("eventManaValue" in q) {
          const e = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
          return e ? (g.cardData[e.cardId]?.manaValue ?? 0) : 0;
        }
        if ("flipsWon" in q) return state.flipsWon ?? 0;
        if ("flipsLost" in q) return state.flipsLost ?? 0;
        if ("viePayeeEnArrivant" in q) return ((ability ? g.cards[ability.sourceId] : undefined) ?? source).viePayeeEnArrivant ?? 0;
        if ("joueursAttaques" in q) return new Set(Object.values(g.combat?.attackers ?? {})).size;
        if ("enduranceSacrifiee" in q) return Object.values(state.moves).flat().filter((m) => m.from === "battlefield" && m.controllerId === caster.id).reduce((n, m) => n + (m.info.toughness ?? 0), 0);
        if ("mvDesCibles" in q) return debut.valeurs.reduce<number>((n, v) => n + (v ?? 0), 0);
        if ("creaturesMortesCeTour" in q) return mortesCeTour(g, caster).length;
        if ("milledMv" in q) return (state.milledThisWay ?? []).reduce((n, id) => n + (g.cards[id] ? (g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0) : 0), 0);
        if ("tappedThisWay" in q) return state.tappedThisWay ?? source.engagesPourLeCout ?? 0;
        if ("playerCounter" in q) return caster.counters[q.playerCounter] ?? 0;
        if ("toGraveyardThisTurnOfEnchanted" in q) {
          const src = (ability ? g.cards[ability.sourceId] : undefined) ?? source;
          const seen = src.attachedPlayer ? g.players[src.attachedPlayer]?.toGraveyardThisTurn : undefined;
          return seen?.turn === g.turn.number ? seen.count : 0;
        }
        if ("playerCounterTotal" in q) return Object.values(g.players).reduce((n, p) => n + (p.hasConceded ? 0 : (p.counters[q.playerCounterTotal] ?? 0)), 0);
        if ("playersMoreLands" in q) return playersWithMoreLands(g, caster.id, q.playersMoreLands === "opponents");
        if ("revealedDrawnMv" in q) {
          const d = state.drawnRevealed ? g.cards[state.drawnRevealed] : undefined;
          return d ? (g.cardData[d.cardId]?.manaValue ?? 0) : 0;
        }
        if ("opponentsCount" in q) return opponentsOf(g, caster.id).length;
        if ("opponentsFewerCreatures" in q) {
          const mine = caster.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!)).length;
          return opponentsOf(g, caster.id).filter((p) => p.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!)).length < mine).length;
        }
        if ("eventAmount" in q) return state.nombrePaye ?? eventAmount;
        if ("lifeLostThisWay" in q) return state.lost;
        if ("lifeDifference" in q) return Math.abs((player(q.lifeDifference[0])?.life ?? 0) - (player(q.lifeDifference[1])?.life ?? 0));
        if ("ecartForceChoisis" in q) return state.ecartForceChoisis ?? 0;
        if ("opponentsMoreCards" in q) return opponentsOf(g, caster.id).filter((p) => p.zones.hand.length > caster.zones.hand.length).length;
        if ("excessDamage" in q) return V.excessDamage;
        if ("revealedCount" in q) return state.revealedCount ?? 0;
        if ("resolutions" in q) return state.resolutionNumber ?? 1;
        if ("blessuresRecues" in q) {
          const subie = (ability ? g.cards[ability.sourceId] : undefined) ?? source;
          return blessuresDuTour(g, subie);
        }
        if ("timesMutated" in q) return ((ability ? g.cards[ability.sourceId] : undefined) ?? source).timesMutated ?? 0;
        if ("devoured" in q) {
          const eaten = ((ability ? g.cards[ability.sourceId] : undefined) ?? source).devoured ?? [];
          return q.devoured ? eaten.filter((line) => new RegExp(`\\b${q.devoured}\\b`).test(line)).length : eaten.length;
        }
        if ("sameNameAsEventSpell" in q) {
          const spell = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
          if (!spell || spell.faceDown) return 0;
          const spellName = cardName(g, spell);
          return Object.values(g.players).flatMap((p) => p.zones.graveyard).filter((id) => id !== spell.instanceId && cardName(g, g.cards[id]!) === spellName).length;
        }
        if ("objet" in q) {
          const { ref, way, value } = q.objet;
          if (value === "cardTypes") return new Set(movedThisWay(state, way ?? {}, undefined, caster.id).flatMap((m) => CARD_TYPES_ALL.filter((t) => new RegExp(`\\b${t}\\b`).test(m.typeLine)))).size;
          const event = ref === "event" && ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
          const army = ref === "army" && state.amassed ? g.cards[state.amassed] : undefined;
          const infos =
            ref === "moved"
              ? movedThisWay(state, way ?? {}, undefined, caster.id).map((m) => m.info)
              : typeof ref === "number"
                ? [infosAtStart[ref]]
                : [event?.zone === "battlefield" ? objectInfo(g, event) : event && ability?.eventStats ? { ...objectInfo(g, event), ...ability.eventStats } : ref === "army" && ability?.reprise?.armee ? ability.reprise.armee : army ? objectInfo(g, army) : undefined];
          const of = (i: ObjectInfo) => (value === "sum" ? i.power + i.toughness : value === "difference" ? Math.abs(i.power - i.toughness) : value === "totalManaValue" || value === "totalPower" ? 0 : i[value]);
          if (value === "totalManaValue") return infos.reduce((n, i) => n + (i?.manaValue ?? 0), 0);
          if (value === "totalPower") return infos.reduce((n, i) => n + Math.max(0, i?.power ?? 0), 0);
          return Math.max(0, ...infos.map((i) => (i ? of(i) : 0)));
        }
        // Vicious Betrayal : « for each creature sacrificed this way » compte les permanents sacrifiés pour le coût (« sacrifice any number of creatures »).
        if ("thisWay" in q && q.thisWay.from === "battlefield" && q.thisWay.to === "graveyard" && (state.sacrificedStats ?? ability?.sacrificedStats ?? source.sacrificedStats)?.count !== undefined) return (state.sacrificedStats ?? ability?.sacrificedStats ?? source.sacrificedStats)!.count!;
        if ("thisWay" in q) return countThisWay(state, q.thisWay, ability?.sourceId ?? source.instanceId, caster.id);
        // Stinging Study : « the mana value of a commander you own … » : avec deux commandants, le joueur choisit lequel (608.2d), une fois par résolution.
        if ("count" in q && q.count.kind === "commanderManaValue" && q.count.choose) {
          const mine = Object.values(g.cards).filter((c) => c.isCommander && c.ownerId === caster.id && (c.zone === "battlefield" || c.zone === "command"));
          const mv = (c: CardInstance) => g.cardData[c.cardId]?.manaValue ?? 0;
          if (mine.length > 1 && !state.commanderChosen) {
            const best = [...mine].sort((a, b) => mv(b) - mv(a));
            state.commanderChosen = askReplacementChoice(caster.id, `${sourceName} : choisis ton commandant (valeur de mana)`, best.map((c) => ({ id: c.instanceId, label: `${cardName(g, c)} (${mv(c)})` })), best[0]!.instanceId);
          }
          const chosen = mine.find((c) => c.instanceId === state.commanderChosen) ?? mine[0];
          return chosen ? mv(chosen) : 0;
        }
        // 107.1b : un calcul négatif (« minus ») vaut 0.
        if ("count" in q) return Math.max(0, countValue(g, q.count, self ?? source));
        if ("playerCount" in q) {
          const of = q.playerCount.of;
          const who = of === "event" ? eventPlayer : typeof of === "object" ? (controllers[of.controllerOf] ? g.players[controllers[of.controllerOf]!] : undefined) : player(of);
          return who ? Math.max(0, countValue(g, q.playerCount.count, { ...(self ?? source), controllerId: who.id })) : 0;
        }
        if ("blockingSelf" in q) {
          // Les bloqueurs encore sur le champ de bataille au moment de la résolution (608.2h).
          const bloquee = q.evenement ? ability?.eventCardId : self?.instanceId;
          const n = bloquee ? blockersOf(g.combat, bloquee).filter((b) => g.cards[b]?.zone === "battlefield").length : 0;
          return q.beyondFirst ? Math.max(0, n - 1) : n;
        }
        // Guardian of the Gateless : « for each creature it's blocking » (les attaquants encore au combat, à la résolution).
        if ("blockedBySelf" in q) return self ? blockedBy(g.combat, self.instanceId).filter((a) => g.combat!.attackers[a] !== undefined && g.cards[a]?.zone === "battlefield").length : 0;
        if ("eventAuras" in q) return (ability?.eventAuraControllers ?? []).filter((id) => id === caster.id).length;
        // Un objet encore là compte ses marqueurs actuels (Spider-Man Noir), un objet parti ceux qu'il portait en partant (608.2h).
        if ("eventCounters" in q) return nombreDeMarqueurs(ability?.eventCounters ?? (ability?.eventCardId ? g.cards[ability.eventCardId]?.counters : undefined), q.eventCounters);
        if ("marqueursDe" in q) {
          const { cible, genre } = q.marqueursDe;
          const t = targets[cible];
          const la = legal[cible] && t?.kind === "card" ? g.cards[t.id] : undefined;
          return nombreDeMarqueurs(la?.zone === "battlefield" ? la.counters : debut.marqueurs?.[cible], genre);
        }
        if ("drawnThisTurn" in q) return caster.drawsThisTurn?.turn === g.turn.number ? caster.drawsThisTurn.count : 0;
        if ("libraryOf" in q) return player(q.libraryOf)?.zones.library.length ?? 0;
        if ("countersAmongOf" in q) {
          const p = player(q.countersAmongOf);
          return p ? Object.values(g.cards).filter((c) => c.zone === "battlefield" && c.controllerId === p.id && isCreature(g, c)).reduce((n, c) => n + Object.values(c.counters).reduce((a, v) => a + (v ?? 0), 0), 0) : 0;
        }
        if ("handOf" in q) return player(q.handOf)?.zones.hand.length ?? 0;
        if ("exileOf" in q) {
          const owner = player(q.exileOf);
          return owner ? Object.values(g.cards).filter((c) => c.zone === "exile" && c.ownerId === owner.id).length : 0;
        }
        if ("forceDeBase" in q) return forceDeBase(g, ability?.sourceId ? g.cards[ability.sourceId] : source);
        if ("poisonDeLEvenement" in q) return eventPlayer?.poison ?? 0;
        if ("eventHand" in q) return eventPlayer?.zones.hand.length ?? 0;
        if ("exiledPower" in q) {
          // Force imprimée (les cartes exilées n'ont pas de caractéristiques variables) ; « * » vaut 0.
          return state.exiledThisWay.map((id) => g.cards[id]!).filter((c) => c && c.zone === "exile").reduce((n, c) => n + (parseInt(g.cardData[c.cardId]?.faces?.[0]?.power ?? g.cardData[c.cardId]?.power ?? "0", 10) || 0), 0);
        }
        if ("exiledMv" in q) {
          const cards = state.exiledThisWay.map((id) => g.cards[id]!).filter((c) => c && c.zone === "exile");
          const mine = eventPlayer ? cards.filter((c) => c.ownerId === eventPlayer!.id) : cards;
          return (eventPlayer && mine.length === 0 ? [] : mine).reduce((n, c) => n + (g.cardData[c.cardId]?.manaValue ?? 0), 0);
        }
        // Sandstone Oracle : « If that player has more cards in hand than you, draw cards equal to the difference » (0 sinon).
        if ("handBelow" in q) return Math.max(0, q.handBelow - caster.zones.hand.length);
        if ("handDifference" in q) return Math.max(0, (player(q.handDifference)?.zones.hand.length ?? 0) - caster.zones.hand.length);
        if ("manaValueOf" in q) return manaValueAtStart[q.manaValueOf] ?? 0;
        if ("eventSpell" in q) {
          // Dovescape, Pure Reflection : le sort peut avoir été lancé par n'importe quel joueur.
          const record = ability?.eventCardId ? [caster, ...Object.values(g.players)].flatMap((p) => p.castHistory?.spells ?? []).find((r) => r.cardId === ability.eventCardId) : undefined;
          // Induce Paranoia : un sort n'a pas d'événement, « the spell » est celui qu'il vise.
          if (!ability && q.eventSpell === "manaValue") return manaValueAtStart[targets.findIndex((t) => t.kind === "card")] ?? 0;
          if (!record) return 0;
          if (q.eventSpell === "kicks") return (ability?.eventCardId ? g.cards[ability.eventCardId] : undefined)?.kickCount ?? (g.cards[ability?.eventCardId ?? ""]?.kicked ? 1 : 0);
          if (q.eventSpell === "colorsSpent") return record.colorsSpent ?? 0;
          if (q.eventSpell === "manaSpent") return record.manaSpent ?? 0;
          // Ancient Cellarspawn : « the difference » entre la valeur de mana et le mana dépensé.
          if (q.eventSpell === "underpaid") return Math.max(0, record.manaValue - (record.manaSpent ?? record.manaValue));
          return q.eventSpell === "colors" ? record.colors.length : record.manaValue;
        }
        if ("colorsAmong" in q) {
          const found = new Set<string>(colorsAmongPermanents(g, caster.id));
          const spells = caster.castHistory?.turn === g.turn.number ? caster.castHistory.spells : [];
          for (const r of spells) for (const c of r.colors) found.add(c);
          return found.size;
        }
        if ("graveyard" in q) {
          const owner = q.graveyard.of !== undefined ? player(q.graveyard.of) : caster;
          return (owner?.zones.graveyard ?? []).filter((id) => {
            const data = g.cardData[g.cards[id]!.cardId];
            const typeLine = data?.typeLine ?? "";
            const has = (t: string) => new RegExp(`\\b${t}\\b`, "i").test(typeLine);
            return (q.graveyard.types.length === 0 || q.graveyard.types.some(has)) && !q.graveyard.notTypes.some(has);
          }).length;
        }
        if ("chosenTypeOf" in q) {
          const who = player(q.chosenTypeOf);
          const type = source.chosenType;
          if (!who || !type) return 0;
          return who.zones.battlefield.filter((id) => {
            const c = g.cards[id]!;
            const data = g.cardData[c.cardId];
            return isCreature(g, c) && typeLineHasCreatureType(currentTypeLine(g, c), data?.faces?.[c.faceIndex]?.oracleText ?? data?.oracleText ?? "", type);
          }).length;
        }
        if (q.of === "self") {
          if (self?.zone !== "battlefield" && ability?.sourceStats) return Math.max(0, ability.sourceStats[q.stat]);
          return self ? Math.max(0, creatureStats(g, self)[q.stat]) : 0;
        }
        // Dying Wish : « target player loses X life and you gain X life, where X is its power » : un joueur ciblé n'a pas de force, « its » est l'objet de l'événement.
        if (q.of === "event" || targets[q.of]?.kind === "player") {
          // Doomgape, Rupture, Momentous Fall : « sacrifice a creature. … equal to that creature's power » : aucun événement, mais une créature
          // sacrifiée par cette résolution ou pour le coût (608.2h : telle qu'elle était).
          const sacrifiee = ability?.eventCardId ? undefined : (state.sacrificedStats ?? ability?.sacrificedStats ?? source.sacrificedStats);
          if (sacrifiee) return Math.max(0, sacrifiee[q.stat]);
          const e = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
          if (e && e.zone === "battlefield" && isCreature(g, e)) return Math.max(0, creatureStats(g, e)[q.stat]);
          // La créature est morte : sa dernière information connue (608.2h).
          if (ability?.eventStats) return Math.max(0, ability.eventStats[q.stat]);
          // River Song : « ~ deals damage to that player equal to its power » après un événement de joueur (aucune carte) : « its » est la source.
          // Giggling Skitterspike : « Whenever this creature becomes the target of a spell, it deals damage equal to its power » : l'objet de
          // l'événement est le sort qui cible (sans force s'il n'est pas une créature) : « its » est la source.
          if (ability && ((!ability.eventCardId && !e) || (e?.zone === "stack" && !e.ability && !/\bCreature\b/.test(currentTypeLine(g, e))))) {
            if (self?.zone !== "battlefield" && ability.sourceStats) return Math.max(0, ability.sourceStats[q.stat]);
            return self && self.zone === "battlefield" && isCreature(g, self) ? Math.max(0, creatureStats(g, self)[q.stat]) : 0;
          }
          return 0;
        }
        return Math.max(0, statsAtStart[q.of]?.[q.stat] ?? 0);
      },
    });
  // 608.2h : les valeurs des cibles au début de la résolution, gardées si elle est interrompue par un choix.
  const debut = source.pause && repris ? source.pause.debut : debutDesCibles(g, targets, legal);
  if (!debut.copiables && effects.some((e) => e.type === "copiesDeMoitie")) debut.copiables = targets.map((t, i) => (legal[i] && t.kind === "card" && g.cards[t.id]?.zone === "battlefield" ? copiable(g, g.cards[t.id]!) : undefined));
  // « If it was attacking, … » : ce que les cibles sont maintenant, avant le premier effet (608.2h).
  debut.etats ??= Object.fromEntries(effects.flatMap((e) => (e.ifTargetIs?.etat && legal[e.ifTargetIs.target] ? [[JSON.stringify(e.ifTargetIs.etat) + e.ifTargetIs.target, cibleRepond(g, e.ifTargetIs.etat, targets[e.ifTargetIs.target]!, caster.id, source.instanceId)]] : [])));
  const { infos: infosAtStart, valeurs: manaValueAtStart, lignes: typeLinesAtStart, stats: statsAtStart, controleurs: controllers } = debut;
  const controlledMatching = (filter: PermanentFilter) => caster.zones.battlefield.map((id) => g.cards[id]!).filter((c) => matchesPermanent(g, c, resoudreTypes(g, { ...filter, controller: "you" }, source, targets), caster.id)).map((c) => editCard(g, c.instanceId));
  // La source de la capacité (« ~ ») : modifiable d'emblée (copie à l'écriture), la résolution y écrit souvent (marqueurs, monstruosité…).
  const self = ability && g.cards[ability.sourceId] ? editCard(g, ability.sourceId) : undefined;
  // 101.4 : plusieurs joueurs concernés par un même effet sont pris dans l'ordre APNAP (joueur actif d'abord, puis sens du tour).
  const apnap = (players: PlayerState[]): PlayerState[] => {
    const n = g.turnOrder.length;
    const start = Math.max(0, g.turnOrder.indexOf(g.turn.activePlayerId));
    const rank = (p: PlayerState) => (g.turnOrder.indexOf(p.id) - start + n) % n;
    return [...players].sort((a, b) => rank(a) - rank(b));
  };
  // Brique « sujet » (#846) : les joueurs désignés par `who`. Plusieurs joueurs sont pris dans l'ordre APNAP (101.4), ou dans
  // l'ordre des sièges (`seat`) pour un effet simultané sans choix (blessures, emblèmes).
  /** Les adversaires qui ont voté comme le contrôleur, ou pour un choix qu'il n'a pas fait (« whenever players finish voting »). */
  const votantsDe = (quels: "memes" | "autres"): PlayerState[] => {
    const votes = ability?.voteBy ?? state.voteBy ?? {};
    const miens = votes[caster.id] ?? [];
    return apnap(opponentsOf(g, caster.id).filter((p) => (votes[p.id] ?? []).some((v) => miens.includes(v) === (quels === "memes"))));
  };
  const whoOf = (who: Who, order: "apnap" | "seat" = "apnap"): PlayerState[] => {
    const ordered = (players: PlayerState[]) => (order === "seat" ? players : apnap(players));
    if (who === "you") return [caster];
    if (who === "opponents") return ordered(opponentsOf(g, caster.id));
    // Human Torch : « each other opponent » : sauf le joueur de l'événement.
    if (who === "otherOpponents") return ordered(opponentsOf(g, caster.id).filter((p) => p.id !== ability?.eventPlayerId));
    if (who === "adversairesDeLui") return eventPlayer ? ordered(opponentsOf(g, eventPlayer.id)) : [];
    if (who === "all") return ordered(g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded));
    // Chandra, Roaring Flame : « each player dealt damage this way » : les joueurs blessés par l'effet précédent, dans l'ordre des blessures.
    if (who === "dealtThisWay") return (state.playersDealt ?? []).map((id) => g.players[id]!).filter((p) => !p.hasConceded);
    // Skull Storm, Liliana, Waker of the Dead : « each opponent who can't ».
    if (who === "impossibles" || who === "adversairesImpossibles") return ordered(g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded && state.impossible?.includes(p.id) && (who === "impossibles" || opponentsOf(g, caster.id).some((o) => o.id === p.id))));
    // Angel of Destiny : « each player this creature attacked this turn ».
    if (who === "attackedBySource") {
      const holder = ability ? g.cards[ability.sourceId] : source;
      return apnap((holder?.attackedPlayers?.turn === g.turn.number ? holder.attackedPlayers.ids : []).map((id) => g.players[id]!).filter((p) => p && !p.hasConceded));
    }
    if (who === "eventController") {
      // Dingus Staff : la créature de l'événement est peut-être déjà au cimetière ; son contrôleur est alors celui d'avant (603.10a).
      const e = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      const id = e && e.zone === "battlefield" ? e.controllerId : (ability?.eventControllerId ?? e?.controllerId);
      const p = id ? g.players[id] : undefined;
      return p && !p.hasConceded ? [p] : [];
    }
    if (who === "event") return eventPlayer && !eventPlayer.hasConceded ? [eventPlayer] : [];
    if (who === "droite") {
      const vivants = g.turnOrder.filter((id) => !g.players[id]!.hasConceded);
      return [g.players[vivants[(vivants.indexOf(caster.id) - 1 + vivants.length) % vivants.length]!]!];
    }
    if (typeof who === "object" && ("choix" in who || "enTete" in who)) {
      const ids = "enTete" in who ? joueursEnTete(g, who.enTete, who.min) : who.choix === "joueur" ? g.turnOrder.filter((id) => !g.players[id]!.hasConceded) : who.choix === "autre" ? g.turnOrder.filter((id) => id !== caster.id && !g.players[id]!.hasConceded) : opponentsOf(g, caster.id).map((p) => p.id);
      const pick = ids.length > 1 ? askReplacementChoice(caster.id, `${sourceName} : choisis ${"enTete" in who ? "un des joueurs à égalité" : who.choix === "joueur" ? "un joueur" : who.choix === "autre" ? "un autre joueur" : "un adversaire"}`, ids.map((id) => ({ id, label: g.players[id]!.name })), ids[0]!) : ids[0];
      return pick ? [g.players[pick]!] : [];
    }
    if (who === "mostLifeOpponent") {
      const known = state.mostLifeOpponent ? g.players[state.mostLifeOpponent] : undefined;
      if (known) return known.hasConceded ? [] : [known];
      const opps = opponentsOf(g, caster.id);
      if (opps.length === 0) return [];
      const best = Math.max(...opps.map((p) => p.life));
      const top = opps.filter((p) => p.life === best);
      const pick = top.length > 1 ? askReplacementChoice(caster.id, `${sourceName} : choisis l'adversaire qui a le plus de points de vie`, top.map((p) => ({ id: p.id, label: `${p.name} (${p.life} PV)` })), top[0]!.id) : top[0]!.id;
      state.mostLifeOpponent = pick;
      return [g.players[pick]!];
    }
    if (who === "owner") {
      // Thieving Amalgam : « Whenever a creature you control but don't own dies, its owner loses 2 life » : le propriétaire de la créature de l'événement (sinon, de la source : Yes Man).
      const ev = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      const src = ev ?? (ability ? g.cards[ability.sourceId] : undefined) ?? source;
      const p = g.players[src.ownerId];
      return p && !p.hasConceded ? [p] : [];
    }
    if (who === "enchanted") {
      const src = (ability ? g.cards[ability.sourceId] : undefined) ?? source;
      const p = src.attachedPlayer ? g.players[src.attachedPlayer] : undefined;
      return p && !p.hasConceded ? [p] : [];
    }
    if (who === "attacking") {
      const p = g.players[g.turn.activePlayerId];
      return p && !p.hasConceded ? [p] : [];
    }
    if (who === "defending") {
      const d = defendingPlayerOf(g, source, caster.id);
      const p = d ? g.players[d] : undefined;
      return p && !p.hasConceded ? [p] : [];
    }
    // Cadeau (702.174) : l'adversaire choisi en lançant le sort (ou le permanent source de la capacité « when it enters »).
    if (who === "gift") {
      const id = source.ability ? g.cards[source.ability.sourceId]?.giftTo : source.giftTo;
      const p = id ? g.players[id] : undefined;
      return p && !p.hasConceded ? [p] : [];
    }
    // Ixhel, Scion of Atraxa : « each opponent who has three or more poison counters » (compté à la résolution).
    if ("opponentsWith" in who) {
      const { counter, atLeast } = who.opponentsWith;
      return apnap(opponentsOf(g, caster.id).filter((p) => playerCounterAmount(p, counter) >= atLeast));
    }
    if ("defausseurs" in who) {
      const d = who.defausseurs;
      const jetees = Object.values(state.moves).flat().filter((m) => m.discarded);
      const plusGrande = Math.max(0, ...jetees.filter((m) => m.typeLine !== "").map((m) => m.info.manaValue));
      const typesDe = (m: MoveRecord) => m.typeLine.split("—")[0]!.split(/\s+/).filter((t) => RE_TYPE_DE_CARTE.test(t));
      const miens = jetees.filter((m) => m.controllerId === caster.id).flatMap(typesDe);
      // Une carte partie cachée dans la bibliothèque n'a plus de caractéristiques connues (701.9c).
      const compte = (p: PlayerState) => jetees.filter((m) => m.controllerId === p.id && (!d.filtre || (m.typeLine !== "" && matchesCardInHand(g, g.cards[m.cardId]!, d.filtre, p.id))) && (!d.plusGrande || (m.typeLine !== "" && m.info.manaValue === plusGrande)) && (!d.typeCommun || typesDe(m).some((t) => miens.includes(t)))).length;
      return apnap((d.adversaires ? opponentsOf(g, caster.id) : g.turnOrder.map((id) => g.players[id]!)).filter((p) => !p.hasConceded && (d.main ? !!state.mainsJetees?.includes(p.id) : compte(p) >= (d.moins ?? 1)) !== !!d.not));
    }
    if ("votants" in who) return [...(who.toi ? [caster] : []), ...votantsDe(who.votants)];
    if ("sansControle" in who) return apnap(opponentsOf(g, caster.id).filter((p) => !p.hasConceded && !p.zones.battlefield.some((id) => matchesPermanent(g, g.cards[id]!, who.sansControle, p.id))));
    if ("quiControle" in who) return apnap(g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded && p.zones.battlefield.some((id) => matchesPermanent(g, g.cards[id]!, who.quiControle, p.id))));
    if ("sansVote" in who) return apnap(g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded && !(state.votes?.[p.id] ?? 0)));
    if ("villain" in who) return villainChoosers(g, source, who);
    if ("opponentsExcept" in who) {
      const t = targets[who.opponentsExcept];
      return ordered(opponentsOf(g, caster.id).filter((p) => !(t?.kind === "player" && p.id === t.id)));
    }
    if ("controllerOf" in who) {
      // « that player or planeswalker's controller » : un joueur ciblé est lui-même désigné.
      const t = targets[who.controllerOf];
      const id = legal[who.controllerOf] ? (t?.kind === "player" ? t.id : controllers[who.controllerOf]) : undefined;
      const p = id ? g.players[id] : undefined;
      return p && !p.hasConceded ? [p] : [];
    }
    if ("targetsFrom" in who) {
      const ps: PlayerState[] = [];
      for (const i of rangsDepuis(targets, who.targetsFrom)) {
        const p = player(i);
        if (p && !p.hasConceded && !ps.includes(p)) ps.push(p);
      }
      return apnap(ps);
    }
    const p = "target" in who ? player(who.target) : undefined;
    return p ? [p] : [];
  };
  // Copie à l'écriture : les cartes rendues aux effets (cibles, permanents concernés) sont modifiables d'emblée, la
  // résolution y écrit le plus souvent (marqueurs, bonus…) et relit ensuite la même référence.
  const card = (i: number) => (legal[i] && targets[i]?.kind === "card" && g.cards[targets[i]!.id] ? editCard(g, targets[i]!.id) : undefined);
  const player = (i: number) => (legal[i] && targets[i]?.kind === "player" ? g.players[targets[i]!.id] : undefined);
  const destroy = (stale: CardInstance, noRegen = false): boolean => {
    // Effet « tous » : la liste est faite avant la boucle ; un objet déjà parti (jeton Aura tombé avec son hôte, 704.5m / 111.7) est sauté.
    const c = g.cards[stale.instanceId];
    if (!c || c.zone !== "battlefield") return false;
    if (hasKeyword(g, c, "Indestructible")) {
      log(g, null, `${cardName(g, c)} est indestructible.`);
      return false;
    }
    if (replaceDestruction(g, c, noRegen)) return false;
    const name = cardName(g, c);
    // Le journal dit la destruction avant ses suites (aura qui tombe, capacités « dies ») : c'est l'ordre réel.
    log(g, null, `${name} est détruit(e).`);
    const fait = { p: c.controllerId, ...descriptionFait(g, c) };
    const typesAvant = fait.types ?? "";
    moveCardTo(g, c.instanceId, "graveyard", "top");
    // Karmic Justice : « a spell or ability an opponent controls destroys a noncreature permanent you control ».
    emit(g, { type: "destroyedBy", cardId: c.instanceId, controllerId: c.controllerId, by: caster.id, isToken: !!c.isToken, typeLine: typesAvant });
    const move = [...(V.moveJournal ?? [])].reverse().find((m) => m.cardId === c.instanceId && m.from === "battlefield");
    if (move) move.destroyed = true;
    // Cobra Trap : « a noncreature permanent under your control was destroyed this turn by a spell or ability an opponent controlled ».
    noteFait(g, { k: "detruit", par: caster.id, ...fait });
    return true;
  };
  /** « dealt damage this way » : ce que la source a blessé pendant cette résolution. */
  const blessesAinsi = (): CardInstanceId[] => [...new Set((g.events ?? []).flatMap((e) => (e.type === "damageDealt" && e.targetId && e.cardId === (ability?.sourceId ?? source.instanceId) ? [e.targetId] : [])))];
  // Gary Clone : « each creature you control named ~ » : le nom de la source (201.5 : celui qu'elle a maintenant, ou en dernier).
  const selfNamed = (filter: Parameters<typeof matchesPermanent>[2]) => {
    if (filter.objets?.includes("choisis")) {
      const { objets: _o, ...autres } = filter;
      return { ...autres, ids: state.choisis ?? [] };
    }
    if (filter.objets?.includes("blesses")) {
      const { objets: _o, ...autres } = filter;
      return { ...autres, ids: blessesAinsi() };
    }
    if (filter.named !== "~") return filter;
    const src = (ability ? g.cards[ability.sourceId] : undefined) ?? source;
    return { ...filter, named: stateOf(g, src).name };
  };
  const withX = (f0: Parameters<typeof matchesPermanent>[2]): Parameters<typeof matchesPermanent>[2] => {
    // Seuil variable (« with power greater than the number of cards in your hand ») : évalué à la résolution (608.2h).
    const f = f0.threshold ? withThresholdBounds(f0, amountOf(f0.threshold.amount)) : f0;
    if (!f.manaValueX) return f;
    const { manaValueX, ...rest } = f;
    // Wrath of the Skies : les {E} payés (`nombrePaye`), pas le X du sort.
    const n = state.nombrePaye ?? x;
    return manaValueX === "max" ? { ...rest, maxManaValue: n } : { ...rest, minManaValue: n, maxManaValue: n };
  };
  const allMatching = (filter: Parameters<typeof matchesPermanent>[2]) =>
    g.turnOrder
      .flatMap((id) => g.players[id]!.zones.battlefield)
      .map((id) => g.cards[id]!)
      // Ugin, the Spirit Dragon −X : « each permanent with mana value X or less » : le X de la capacité (107.3m).
      .filter((c) => matchesPermanent(g, c, resoudreTypes(g, withX(selfNamed(filter)), source, targets), caster.id))
      .map((c) => editCard(g, c.instanceId));

  const created = new Set<CardInstanceId>();
  /** Note un objet touché par l'effet en cours (jeton créé, carte exilée) : l'effet suivant peut le retarder (603.7). */
  const noteObject = (id: CardInstanceId) => {
    if (state.lastObjectsEffect !== state.current) {
      state.lastObjects = [];
      state.lastObjectsEffect = state.current;
    }
    state.lastObjects.push(id);
    (state.objets ??= {})[state.current] = [...(state.objets[state.current] ?? []), id];
  };
  /** Les objets créés, posés ou exilés par les effets situés `rangs` places avant l'effet en cours : notés, sinon lus dans le journal des déplacements. */
  const objetsAvant = (rangs: number[]): CardInstanceId[] => [
    ...new Set(rangs.flatMap((r) => {
      const i = state.current - r;
      return state.objets?.[i] ?? (state.moves[i] ?? []).filter((m) => m.to === "exile" || m.to === "battlefield").map((m) => m.cardId);
    })),
  ];
  const makeTokens = (original: TokenSpec, owners: PlayerState[], n: number, tapped: boolean, combat: { attacking?: boolean; /** L'attaquant que le jeton bloque en arrivant (509.4). */ blocks?: CardInstanceId; defender?: PlayerId; /** « … or a planeswalker they control » : le contrôleur du jeton choisit entre ce joueur et l'un de ses planeswalkers (508.4). */ orPlaneswalker?: boolean; exileEndOfCombat?: boolean; attacksIfAble?: "turn" | "combat"; gainsHaste?: { duration?: Extract<Duration, "forever"> }; sizeX?: number; goadWhileSource?: boolean; /** « … that attacks that player each combat if able » (508.1d). */ mustAttack?: PlayerId } = {}) => {
    // Divine Visitation : un seul propriétaire à la fois ; on traite les autres un par un.
    if (owners.length > 1) {
      for (const o of owners) makeTokens(original, [o], n, tapped, combat);
      return;
    }
    // 800.4b, 800.4d : aucun jeton n'est créé pour un joueur qui a quitté la partie.
    if (owners[0]?.hasConceded) {
      if (n > 0) log(g, null, `Aucun jeton n'est créé pour ${owners[0].name} : ce joueur a quitté la partie (800.4b).`);
      return;
    }
    let token = original;
    if (owners[0]) n = tokenCount(g, owners[0].id, n, { artifact: !!original.artifact, creature: !original.notCreature, ...(original.name ? { name: original.name } : {}) });
    // 614.1a : Divine Visitation (jetons de créature), Jinnie Fay (tous les jetons, au choix du joueur) ; seulement si des jetons sont créés.
    const replacement = owners[0] && n > 0 ? tokenReplacement(g, owners[0].id, { creature: !original.notCreature, artifact: !!original.artifact, sousTypes: sousTypesDuJeton(g, original), label: `${n > 1 ? `${n} jetons` : "un jeton"} ${original.name ?? (original.subtypes.join(" ") || "Créature")}${original.notCreature ? "" : ` ${original.power}/${original.toughness}`}`, valuable: !original.notCreature && !original.legendary && Number(original.power === "X" ? (combat.sizeX ?? x) : original.power) >= 3 }) : undefined;
    if (replacement) token = replacement;
    const sizeX = combat.sizeX ?? x;
    const { id, name, power, toughness } = registerTokenData(g, token, sizeX);
    for (const owner of owners) {
      for (let i = 0; i < n; i++) {
        const instance = newInstance(g, id, owner.id, "battlefield");
        instance.isToken = true;
        // « tokens created with this enchantment » : la source qui a créé ce jeton.
        instance.createdBy = ability ? ability.sourceId : source.instanceId;
        if (token.linkExile && ability) instance.exileLink = ability.sourceId;
        if (token.linkExiledCard) {
          // Ugin, the Ineffable : la carte exilée juste avant est liée à ce jeton (607.2a), et lui seul la rend en quittant le champ de bataille.
          instance.exileLink = instance.instanceId;
          for (const exiledId of state.exiledThisWay) if (g.cards[exiledId]?.zone === "exile") editCard(g, exiledId).exiledWith = instance.instanceId;
        }
        instance.tapped = tapped;
        instance.summoningSick = true;
        owner.zones.battlefield.push(instance.instanceId);
        // « Enters tapped and attacking » : attaque sans avoir été déclaré attaquant (pas de déclencheur « attacks »).
        if (combat.attacking) arriverAttaquante(g, instance, self?.instanceId, combat.defender ? { joueur: combat.defender, ...(combat.orPlaneswalker ? { ouPlaneswalker: true } : {}) } : {});
        // 506.3e : il ne bloque que si cet attaquant attaque encore son contrôleur, l'un de ses planeswalkers ou une bataille qu'il protège.
        if (combat.blocks && !original.notCreature) arriverBloquante(g, instance, combat.blocks);
        if (combat.exileEndOfCombat && g.combat) (g.endOfCombatExile ??= []).push(instance.instanceId);
        if (combat.gainsHaste && combat.gainsHaste.duration !== "forever") grantKeywords(g, instance, ["haste"]);
        if (combat.attacksIfAble) grantKeywords(g, instance, [ATTACKS_EACH_COMBAT], undefined, undefined, combat.attacksIfAble === "combat");
        if (combat.gainsHaste?.duration === "forever") addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [instance.instanceId], mod: { kind: "keywords", keywords: ["haste"] } });
        // The War Games : « The tokens are goaded for as long as this Saga remains on the battlefield » (provoqués par le contrôleur de la source).
        if (combat.goadWhileSource) {
          const holder = ability?.sourceId ?? source.instanceId;
          if (g.cards[holder]?.zone === "battlefield") instance.goadedWhileSource = [{ by: caster.id, source: holder }];
        }
        if (combat.mustAttack) g.forcedPlayerAttacks = [...(g.forcedPlayerAttacks ?? []), { creatureId: instance.instanceId, defender: combat.mustAttack, turn: g.turn.number, eachCombat: true }];
        created.add(instance.instanceId);
        noteObject(instance.instanceId);
        emitEnters(g, instance);
      }
      if (n > 0) log(g, null, `${owner.name} crée ${n > 1 ? `${n} jetons` : "un jeton"} ${name}${power === "" ? "" : ` ${power}/${toughness}`}${combat.attacking && g.combat ? (tapped ? ", engagé(s) et attaquant(s)" : ", attaquant(s)") : ""}.`);
    }
  };
  return {
    /** La résolution même du sort ou de la capacité (faux : effets imbriqués). */
    principal: false, g, source, effects, targets, legal, caster, x, ability, sourceName, debut, typeLinesAtStart, eventAmount, get eventPlayer() { return eventPlayer; }, set eventPlayer(p: PlayerState | undefined) { eventPlayer = p; }, damageFrom, state, given, devotionTo, devotion, amountOf, statsAtStart, controlledMatching, controllers, self, whoOf, card, player, destroy, allMatching, created, makeTokens, noteObject, objetsAvant };
}

/** Revivify : les cartes de créature de ce cimetière venues du champ de bataille ce tour. */
function mortesCeTour(g: GameState, p: PlayerState): CardInstanceId[] {
  return p.zones.graveyard.filter((id) => /\bCreature\b/.test(cardTypeLine(g, g.cards[id]!)) && g.cards[id]!.graveyardCause?.kind === "battlefield" && g.cards[id]!.graveyardCause!.turn === g.turn.number);
}

export type EffectContext = ReturnType<typeof makeEffectContext>;

/**
 * « … this way » : le nombre de cartes de ce genre déplacées par l'effet précédent le plus récent qui en a déplacé
 * (« Destroy all creatures. You gain 1 life for each creature destroyed this way. »).
 */
/** Les types de carte (205.2a) comptés par « for each card type among cards discarded this way ». */
const CARD_TYPES_ALL = ["Artifact", "Battle", "Creature", "Enchantment", "Instant", "Kindred", "Land", "Planeswalker", "Sorcery"];

/**
 * 603.12 : ce qu'une capacité réflexe doit savoir de la résolution qui la crée, si son texte y renvoie (Ill-Timed Explosion : « cards discarded
 * this way » ; Ancient Bronze Dragon : « the result » ; Foray of Orcs : « the amassed Army » ; Venom : « the exiled card »).
 */
export function repriseDe(state: EffectState, suite: SpellEffects): Pick<NonNullable<CardInstance["ability"]>, "reprise" | "sacrificedStats"> {
  const lu = JSON.stringify(suite);
  if (!/"(?:thisWay|dieRoll|linked)"|"ref":"(?:moved|army)"/.test(lu)) return {};
  const moves = Array.from({ length: state.current + 2 }, (_, k) => deplaces(state, state.current - k)).find((l) => l.length > 0) ?? [];
  const exilee = lu.includes('"linked"') ? moves.filter((m) => m.to === "exile").at(-1)?.info : undefined;
  return {
    reprise: { moves, ...(state.dieRoll !== undefined ? { dieRoll: state.dieRoll } : {}), ...(state.amassed ? { amassed: state.amassed } : {}) },
    ...(exilee ? { sacrificedStats: { power: exilee.power, toughness: exilee.toughness, manaValue: exilee.manaValue } } : {}),
  };
}

/** Les déplacements de l'effet `i` et des effets du même type juste avant lui (Terastodon : une destruction par cible). */
export function deplaces(state: EffectState, i: number): MoveRecord[] {
  const found = [...(state.moves[i] ?? [])];
  for (let j = i - 1; j >= 0 && state.kinds[j] === state.kinds[i]; j--) found.unshift(...(state.moves[j] ?? []));
  return found;
}

/** Les déplacements « this way » de ce genre : ceux de l'effet précédent le plus récent qui en a fait. */
export function movedThisWay(state: EffectState, w: ThisWay, sourceId?: string, playerId?: PlayerId): MoveRecord[] {
  for (let i = state.current; i >= -1; i--) {
    const found = deplaces(state, i).filter(fitsThisWay(w, sourceId, playerId));
    if (found.length > 0) return found;
  }
  return [];
}

export const fitsThisWay =
  (w: ThisWay, sourceId?: string, playerId?: PlayerId) =>
  (m: MoveRecord): boolean =>
    !(w.other && m.cardId === sourceId) &&
    !(w.controlled && m.controllerId !== playerId) &&
    // Declaration in Stone : un jeton qui est une copie n'a pas « Token » dans sa ligne de type (111.1).
    !((w.nontoken || w.notTypes?.includes("Token")) && m.token) &&
    (!w.destroyed || !!m.destroyed) &&
    (!w.discarded || !!m.discarded) &&
    !!w.revealed === !!m.revealed &&
    !!w.provoque === !!m.provoque &&
    !(w.tienOuJeton && m.controllerId !== playerId && !m.token) &&
    (!w.colors || w.colors.every((x) => !!m.colors?.includes(x))) &&
    (!w.from || m.from === w.from) &&
    (!w.to || m.to === w.to) &&
    (w.minManaValue === undefined || m.info.manaValue >= w.minManaValue) &&
    (w.types ?? []).every((t) => new RegExp(`\\b${t}\\b`, "i").test(m.typeLine)) &&
    (!w.anyTypes || w.anyTypes.some((t) => new RegExp(`\\b${t}\\b`, "i").test(m.typeLine))) &&
    !(w.notTypes ?? []).some((t) => new RegExp(`\\b${t}\\b`, "i").test(m.typeLine));

export function countThisWay(state: EffectState, w: ThisWay, sourceId?: string, playerId?: PlayerId): number {
  const fits = fitsThisWay(w, sourceId, playerId);
  // Belzenlok : « for each card put into your hand this way » : les répétitions déjà faites (`repriseDuProcessus`) s'ajoutent à la dernière.
  const avant = w.cumul ? (state.repetees ?? []).filter(fits).length : 0;
  for (let i = state.current; i >= -1; i--) {
    const found = deplaces(state, i).filter(fits);
    if (w.sharedTypes) {
      // Les types de carte (avant « — ») : un même ensemble pour au moins deux cartes.
      const sets = found.map((m) => [...new Set(m.typeLine.split("—")[0]!.split(/\s+/).filter(Boolean))].sort().join(" "));
      if (found.length > 0) return sets.some((x, k) => sets.indexOf(x) !== k) ? 1 : 0;
      continue;
    }
    if (w.partage) {
      const traits = (m: MoveRecord): string[] => (w.partage === "couleur" ? (m.colors ?? []) : (m.typeLine.split("—")[0]!.match(/\b(?:Artifact|Battle|Creature|Enchantment|Instant|Kindred|Land|Planeswalker|Sorcery)\b/g) ?? []));
      if (found.length > 0) return found.some((m, k) => found.slice(k + 1).some((n) => traits(n).some((t) => traits(m).includes(t)))) ? 1 : 0;
      continue;
    }
    if (w.auMoins !== undefined && found.length > 0) return found.length >= w.auMoins ? found.length : 0;
    if (found.length > 0) return avant + found.length;
  }
  return avant;
}
