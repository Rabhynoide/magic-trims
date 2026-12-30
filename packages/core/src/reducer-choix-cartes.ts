import { type Effect, type Target } from "./effects.js";
import { kickConditionHolds } from "./statics.js";
import { type CardInstance, type GameState, type PlayerState } from "./types.js";
import { avancerJusqua, lancerRegard, villainChoosers } from "./reducer-effets.js";
import { choixRepartition } from "./reducer-choix-repartition.js";
import { choixSanctions } from "./reducer-choix-sanctions.js";
import { choixJoueurs } from "./reducer-choix-joueurs.js";
import { choixExilTemps } from "./reducer-choix-exil-temps.js";
import { choixPermanents } from "./reducer-choix-permanents.js";
import { choixMain } from "./reducer-choix-main.js";
import { choixChacun } from "./reducer-choix-chacun.js";
import { choixBibliotheque } from "./reducer-choix-bibliotheque.js";
import { choixRecherche } from "./reducer-choix-recherche.js";
import { hasDesignation } from "./reducer-marqueurs.js";

/** Ce que partagent les étapes de `startCardChoice` (une par famille de choix, modules reducer-choix-*.ts). */
export interface ContexteChoix {
  g: GameState;
  card: CardInstance;
  effects: Effect[];
  targets: Target[];
  legal: boolean[];
  controller: PlayerState;
}

const ETAPES: ((c: ContexteChoix, effect: Effect, index: number) => boolean | undefined)[] = [
  choixRepartition,
  choixSanctions,
  choixJoueurs,
  choixExilTemps,
  choixPermanents,
  choixMain,
  choixChacun,
  choixBibliotheque,
  choixRecherche,
];

/** Les effets dont le choix se fait par `cardChoice` (étapes `reducer-choix-*.ts`) : ceux qui les précèdent ont lieu d'abord (608.2c). */
const AVEC_CHOIX = new Set<Effect["type"]>([
  "amass", "attachAnyNumber", "attachFoundToChosen", "bolster", "bounceOwnChoose", "castExiledWithFree", "castFromHandFree",
  "chooseAttackDirection", "chooseDiscard", "chooseDrawn", "chooseKeepExileOthers", "chooseParity", "chooseSecretOpponent", "choisirPermanents",
  "clash", "connive", "copyEventSpellPerCreature", "copyThisSpell", "counter", "counterChosen", "counterTweak",
  "defenderSacrifices", "delayedCopyTriggers", "digPicks", "digTop", "discardChoose", "distributeAmong",
  "distributeCounters", "donateSelfGoaded", "eachChooseTypeReturn", "eachPutCounter", "endure", "exileChosenOwn", "exileCounterToHand",
  "exileFromEachGraveyardChoose", "exileFromHandTime", "exileMilledBecomeCopy", "exileNamedAll", "goadChosenName", "handSwapTop", "handToBottomDraw",
  "handToTop", "hideaway", "imprint", "interdire", "keepOnePerPlayer", "lifeUnlessSacrificeOrDiscard", "lookSplit", "lookTopChosen",
  "lookTopKeepOne", "mayPayMana", "moveCountersFromSelf", "namedRevealUntil", "nommerCarte", "opponentChoosesHand", "othersBecomeCopy",
  "payLifeOrTop", "phaseOutProliferated", "populate", "proliferate", "putExiledLand", "putFromHand", "removeCounterEach",
  "removeTimeSuspended", "replaceCreatureType", "returnCards", "returnChoose", "revealHandChoose", "revealLandRestGraveyard",
  "revealOpponentPicks", "revealPerType", "revealTopLoseLifeRepeat", "ringTempts", "sacrifice", "sacrificeKeep",
  "sacrificeMany", "sacrificeOneReveal", "sacrificeReturn", "sacrificeSharedOpponents", "sacrificeSharedReturn", "search", "searchEachBasic",
  "searchEachExile", "searchHands", "searchSharingType", "secretNumberGuess", "separatePermanentsSacrifice", "shieldCounter",
  "shuffleOwnCreature", "soulbondPair", "takeControlChosen", "takeMilled", "tapUntappedX", "timeTravel", "topLandOrHand",
  "twoPiles", "unattachChosenEquipment", "untapChosen", "untapPaying", "venture", "villainousChoice", "vote",
]);

/** L'étape de choix d'un effet qui n'est pas exécuté directement par l'objet sur la pile (`faireCommeJoueur`) : le choix est rendu dans `c.card.cardChoice`. */
export function etapeDeChoix(c: ContexteChoix, index: number): boolean {
  if (!demandeChoix(c.effects, index)) return false;
  for (const etape of ETAPES) {
    const r = etape(c, c.effects[index]!, index);
    if (r !== undefined) return r;
  }
  return false;
}

/** L'effet demande-t-il (peut-être) un choix au milieu de la résolution ? */
function demandeChoix(effects: Effect[], index: number): boolean {
  const e = effects[index]!;
  // Changer de cible vers la source (115.7c), source de blessures choisie (609.7a), ordre au-dessous de la bibliothèque : seulement ces formes.
  if (e.type === "changeTargets") return !!e.toSelf;
  if (e.type === "preventDamage") return !!e.by?.chosen;
  if (e.type === "redirectDamage") return !!e.spec.by?.chosen;
  if (e.type === "fromGraveyard") return e.to === "libraryBottom" || !!e.battlefieldIfEvent;
  // Plaguecrafter : « each player who can't » se lit dans les sacrifices possibles avant qu'ils n'aient lieu.
  if (e.type === "discardPlayers") return !e.ifCantSacrifice && !e.random;
  if (e.type === "interdire") return !!e.nommer;
  if (e.type === "exileNamedAll") return "choose" in e.name;
  return AVEC_CHOIX.has(e.type);
}

/** Une résolution qui revient en arrière (relancer un dé, « repeat this process ») ne se découpe pas : ses choix se font au début. */
const enBoucle = (effects: Effect[]): boolean => effects.some((e) => e.type === "rollAgain" || e.type === "repeatProcess");

/**
 * Un effet qui demande de choisir des cartes (recherche dans la bibliothèque,
 * carte d'une main révélée) : la résolution attend le choix du contrôleur.
 */
export function startCardChoice(g: GameState, card: CardInstance, effects: Effect[], targets: Target[], legal: boolean[]): boolean {
  const controller = g.players[card.controllerId]!;
  const c: ContexteChoix = { g, card, effects, targets, legal, controller };
  const boucle = enBoucle(effects);
  for (const [index, effect] of effects.entries()) {
    // Effet déjà appliqué avant un choix précédent.
    if (index < (card.pause?.avant ?? 0)) continue;
    // Kicker (702.33) : un effet réservé au sort avec ou sans kicker ne demande rien s'il n'aura pas lieu (Grow from the Ashes).
    if (!card.ability && (!kickConditionHolds(card, effect) || (effect.ifKicked === false && card.kicked))) continue;
    // Monarque, initiative, donjon terminé (« If you've completed a dungeon, untap all creatures you control instead ») : un effet qui n'aura pas lieu ne demande rien.
    if (effect.ifDesignation) {
      const d = effect.ifDesignation;
      const has = hasDesignation(g, controller, d.which);
      if (has === !!d.not) continue;
    }
    // Choix scélérat : un effet d'une option que personne n'a prise ne demande rien (ses choix viennent après ceux du choix scélérat).
    if (effect.villain && card.choices?.[effect.villain.index] && villainChoosers(g, card, { villain: effect.villain.index, option: effect.villain.option }).length === 0) continue;
    // 608.2c : les effets qui précèdent ont lieu avant que ce choix ne se fasse ; un effet dont la condition n'est pas remplie ne demande rien.
    if (!boucle && effect.type === "scry" && index > 0) {
      if (card.choices?.[index]) continue;
      if (avancerJusqua(g, card, effects, targets, legal, index) && lancerRegard(g, card, effect, index)) return true;
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      delete card.scry;
      continue;
    }
    if (!boucle && demandeChoix(effects, index) && !avancerJusqua(g, card, effects, targets, legal, index)) continue;
    // Les étapes, dans l'ordre : chacune rend true (choix demandé), false (effet suivant) ou undefined (étape suivante).
    for (const etape of ETAPES) {
      const r = etape(c, effect, index);
      if (r === true) return true;
      if (r === false) break;
    }
  }
  return false;
}
