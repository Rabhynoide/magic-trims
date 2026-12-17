import { matchesPermanent, type Effect } from "./effects.js";
import { isSuspended, hasCreatureType } from "./statics.js";
import { isCreature } from "./combat.js";
import { type CardInstance } from "./types.js";
import { BOTTOM_ORDER_LABEL, applySpellEffects, askBottomOrder, askOrder, confirmKey, counterTweakOptions, graveyardBottomRun, isGraveyardBottom, orderKey, timeTravelObjects, timeTravelRemoveKey } from "./reducer-effets.js";
import { faceTypeLine } from "./reducer-mana.js";
import { cardName } from "./reducer-divers.js";
import { pairedPartner } from "./reducer-permanents.js";
import { type ContexteChoix } from "./reducer-choix-cartes.js";

/**
 * Étape de `startCardChoice` (reducer-choix-cartes.ts) : dessous du cimetière, exil depuis la main, marqueurs temps, suspension, voyage dans le temps, ordre au-dessous de la bibliothèque.
 * Rend true si un choix est demandé (la résolution attend), false pour passer à l'effet suivant, undefined pour l'étape suivante.
 */
export function choixExilTemps(c: ContexteChoix, effect: Effect, index: number): boolean | undefined {
  const { g, card, effects, targets, legal, controller } = c;
  // Bow of Nylea : « Put up to four target cards from your graveyard on the bottom of your library in any order » : une fois les cibles connues, leur propriétaire les range (401.4).
  if (isGraveyardBottom(effects[index]) && !isGraveyardBottom(effects[index - 1])) {
    const ids = graveyardBottomRun(g, effects, index, targets, legal);
    const owner = ids[0] ? g.cards[ids[0]]!.ownerId : controller.id;
    if (askOrder(card, orderKey(index), ids, BOTTOM_ORDER_LABEL, owner)) return true;
  }
  // The Wedding of River Song : la carte de la main à exiler avec des marqueurs de temps (après la pioche qui précède) ; « target opponent does the same » : l'adversaire ciblé choisit.
  if (effect.type === "exileFromHandTime") {
    if (card.choices?.[index]) return false;
    if ((card.appliedBefore ?? 0) < index) {
      applySpellEffects(g, card, effects.slice(0, index), targets, legal);
      card.appliedBefore = index;
    }
    const t = effect.who === "you" ? undefined : targets[effect.who.target];
    const chooser = effect.who === "you" ? controller : t?.kind === "player" && legal[effect.who.target] ? g.players[t.id] : undefined;
    const options = (chooser?.zones.hand ?? []).filter((id) => !effect.nonland || !/\bLand\b/.test(faceTypeLine(g, g.cards[id]!, 0)));
    if (!chooser || options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux exiler une carte${effect.nonland ? " non-terrain" : ""} de ta main avec autant de marqueurs de temps que sa valeur de mana`, playerId: chooser.id };
    return true;
  }
  // The Day of the Doctor IV : d'abord les créatures gardées (jusqu'à `max` du sous-type), puis oui / non pour l'exil des autres.
  if (effect.type === "chooseKeepExileOthers") {
    if (!card.choices?.[index]) {
      const options = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield).filter((id) => hasCreatureType(g, g.cards[id]!, effect.subtype));
      card.cardChoice = { index, options, min: 0, max: Math.min(effect.max, options.length), label: `Choisis jusqu'à ${effect.max} ${effect.subtype} (ils ne seront pas exilés)`, playerId: controller.id };
      if (options.length === 0) card.choices = { ...(card.choices ?? {}), [index]: [] };
      else return true;
    }
    if (!card.choices?.[confirmKey(index)]) {
      card.cardChoice = { index: confirmKey(index), options: [card.instanceId], min: 0, max: 1, label: `Exiler toutes les autres créatures ? (${cardName(g, card)} t'inflige alors ${effect.damage} blessures)`, confirm: true, playerId: controller.id };
      return true;
    }
    return false;
  }
  // Clockspinning : le marqueur choisi sur la cible, et retirer ou ajouter (une seule question : « Retirer / Ajouter un marqueur X »).
  if (effect.type === "counterTweak") {
    if (card.choices?.[index]) return false;
    const t = legal[effect.target] && targets[effect.target]?.kind === "card" ? g.cards[(targets[effect.target] as { id: string }).id] : undefined;
    const kinds = t ? Object.keys(t.counters).filter((k) => (t.counters[k] ?? 0) > 0) : [];
    if (!t || kinds.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options: counterTweakOptions(kinds), min: 1, max: 1, label: `Choisis un marqueur sur ${cardName(g, t)} : le retirer, ou en mettre un autre`, playerId: controller.id };
    return true;
  }
  // Idris : le permanent à exiler, parmi ceux du contrôleur (obligatoire s'il y en a un).
  if (effect.type === "exileChosenOwn") {
    if (card.choices?.[index]) return false;
    const src = card.ability ? g.cards[card.ability.sourceId] : undefined;
    const options = controller.zones.battlefield.filter((id) => (!effect.another || id !== src?.instanceId) && matchesPermanent(g, g.cards[id]!, effect.filter, controller.id));
    // Abdel Adrian : « any number of » (de 0 à tous, au choix du contrôleur).
    if (effect.upTo !== undefined) {
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        return false;
      }
      card.cardChoice = { index, options, min: 0, max: effect.upTo === "any" ? options.length : Math.min(effect.upTo, options.length), label: "Choisis les permanents à exiler", playerId: controller.id };
      return true;
    }
    if (options.length <= 1) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    card.cardChoice = { index, options, min: 1, max: 1, label: "Choisis le permanent à exiler", playerId: controller.id };
    return true;
  }
  // Âme liée (702.95a) : la créature à apparier (facultatif), parmi les créatures non appariées du contrôleur.
  if (effect.type === "soulbondPair") {
    if (card.choices?.[index]) return false;
    const src = card.ability ? g.cards[card.ability.sourceId] : undefined;
    const free = (c: CardInstance | undefined): c is CardInstance => !!c && c.zone === "battlefield" && c.controllerId === controller.id && isCreature(g, c) && !pairedPartner(g, c);
    const options = !free(src) ? [] : effect.event ? [card.ability?.eventCardId ?? ""].filter((id) => id !== src.instanceId && free(g.cards[id])) : controller.zones.battlefield.filter((id) => id !== src.instanceId && free(g.cards[id]));
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux apparier ${cardName(g, src!)} avec une autre créature (âme liée)`, playerId: controller.id };
    return true;
  }
  // Amy Pond : la carte suspendue qui perd les marqueurs de temps.
  if (effect.type === "removeTimeSuspended") {
    if (card.choices?.[index]) return false;
    const options = controller.zones.exile.filter((id) => isSuspended(g, g.cards[id]!));
    if (options.length <= 1) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    card.cardChoice = { index, options, min: 1, max: 1, label: "Choisis une carte suspendue qui perd des marqueurs de temps", playerId: controller.id };
    return true;
  }
  // Voyage dans le temps (701.56a) : les effets qui précèdent ont lieu d'abord (les cartes exilées avec des marqueurs de temps comptent déjà),
  // puis le joueur choisit les objets qui reçoivent un marqueur, puis ceux qui en perdent un (chaque objet au plus une fois).
  if (effect.type === "timeTravel") {
    if (card.choices?.[index] && card.choices?.[timeTravelRemoveKey(index)]) return false;
    if ((card.appliedBefore ?? 0) < index) {
      applySpellEffects(g, card, effects.slice(0, index), targets, legal);
      card.appliedBefore = index;
    }
    const options = timeTravelObjects(g, controller.id);
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [], [timeTravelRemoveKey(index)]: [] };
      return false;
    }
    if (!card.choices?.[index]) {
      card.cardChoice = { index, options, min: 0, max: options.length, label: "Voyage dans le temps : choisis les permanents et les cartes suspendues qui reçoivent un marqueur de temps (les autres pourront en perdre un)", playerId: controller.id };
      return true;
    }
    const rest = options.filter((id) => !card.choices![index]!.includes(id));
    if (rest.length === 0) {
      card.choices = { ...card.choices, [timeTravelRemoveKey(index)]: [] };
      return false;
    }
    card.cardChoice = { index: timeTravelRemoveKey(index), options: rest, min: 0, max: rest.length, label: "Voyage dans le temps : choisis ceux qui perdent un marqueur de temps", playerId: controller.id };
    return true;
  }
  // 401.4 : une fois les prises faites, les cartes laissées « on the bottom of your library in any order » sont rangées par leur propriétaire.
  if (card.choices?.[index]) {
    if (askBottomOrder(g, card, effect, index, controller)) return true;
    return false;
  }
  return undefined;
}
