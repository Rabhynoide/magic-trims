/**
 * Prises de contrôle (613.1b, couche 2) : qui prend le contrôle (`pour`), de quoi (cible, source, objet de l'événement, groupe), pour combien de temps.
 * Lecture : `lecteurs/combat-controle.ts` et `lecteurs/controle.ts`.
 */
import { type Effect, matchesPermanent, rangsDepuis } from "../effects.js";
import { editCard } from "../etat-copie.js";
import { cardName, log } from "../reducer-divers.js";
import { giveControl } from "../reducer-pile.js";
import { grantKeywords, untap } from "../reducer.js";
import { askReplacementChoice } from "../replacement.js";
import type { CardInstance, EffectDuration } from "../types.js";
import type { EffectContext } from "./context.js";
import { permanentsTouches } from "./types-creature.js";

type Prise = Extract<Effect, { type: "takeControl" }>;

/** Les permanents dont le contrôle change, fixés à la résolution (611.2c). */
function permanentsPris(c: EffectContext, effect: Prise): CardInstance[] {
  const { g, state, whoOf } = c;
  if (effect.attached) return permanentsTouches(c, { sur: "hote" });
  if (effect.chosen) {
    const tire = state.randomChosen ? g.cards[state.randomChosen] : undefined;
    return tire?.zone === "battlefield" ? [tire] : [];
  }
  if (effect.target !== undefined) return (effect.fromIndex || effect.each ? rangsDepuis(c.targets, effect.target) : [effect.target]).flatMap((i) => c.card(i) ?? []);
  if (effect.sur) return permanentsTouches(c, { sur: effect.sur });
  const chez = effect.chez === undefined ? undefined : whoOf(effect.chez).map((p) => p.id);
  const source = c.ability?.sourceId ?? c.source.instanceId;
  return permanentsTouches(c, { filter: effect.filter! }).filter((x) => (!chez || chez.includes(x.controllerId)) && !(effect.sauf && x.instanceId === source));
}

export function prendreControle(c: EffectContext, effect: Prise): void {
  const { g, caster, ability, self, state, whoOf } = c;
  if (effect.suivi) state.optionalDone = false;
  const pris = permanentsPris(c, effect).filter((x) => x.zone === "battlefield");
  if (pris.length === 0) return;
  const joueur = effect.pour === undefined ? caster : effect.pour === "proprietaire" ? undefined : whoOf(effect.pour)[0];
  if (!joueur && effect.pour !== "proprietaire") return;
  // « Jusqu'à la fin du tour » : l'effet de couche 2 prend fin au nettoyage et le contrôleur d'avant (autre effet ou arrivée) revient.
  // Kellogg : « for as long as you control ~ » : l'effet prend fin si la source part ou change de contrôleur (611.2b).
  const src = ability ? g.cards[ability.sourceId] : self;
  const tantQueSource = effect.duration === "whileControlSource";
  if (tantQueSource && (!src || src.zone !== "battlefield" || src.controllerId !== caster.id || (ability?.sourceMoves !== undefined && (src.moves ?? 0) !== ability.sourceMoves))) return;
  const duree: EffectDuration =
    effect.duration === "whileControlSource"
      ? { type: "sourceControlled", playerId: caster.id }
      : effect.duration === "untilEndOfYourNextTurn"
        ? { type: "finDuTourDe", playerId: caster.id, apres: g.turn.number }
        : effect.duration === "forever" || effect.duration === "endOfCombat"
          ? { type: effect.duration }
          : { type: "endOfTurn" };
  let change = false;
  for (const { instanceId } of pris) {
    const x = editCard(g, instanceId);
    const nouveau = joueur ?? g.players[x.ownerId]!;
    const avant = x.controllerId;
    if (nouveau.hasConceded) continue;
    // Chaque joueur reprend ce qu'il possède : rien à faire pour ce qu'il contrôle déjà, sauf si l'effet qui le lui donne est temporaire.
    if (avant === nouveau.id && effect.pour !== undefined && effect.pour !== "proprietaire") log(g, null, `${nouveau.name} contrôle déjà ${cardName(g, x)} : rien ne change.`);
    giveControl(g, x, nouveau.id, duree, tantQueSource ? src!.instanceId : undefined);
    if (avant !== nouveau.id && g.cards[x.instanceId]?.controllerId === nouveau.id) change = true;
    if (effect.untap) untap(g, x);
    if (effect.haste) grantKeywords(g, x, ["haste"]);
    if (effect.keywords) grantKeywords(g, x, effect.keywords);
    if (effect.attackOwner && x.ownerId !== nouveau.id) (g.forcedPlayerAttacks ??= []).push({ creatureId: x.instanceId, defender: x.ownerId, turn: g.turn.number });
  }
  if (effect.suivi) state.optionalDone = change;
}

/** « When you lose control of that creature, tap it » : une capacité retardée (603.7) qui se déclenche quand la prise de contrôle prend fin. */
export function quandControlePerdu(c: EffectContext, effect: Extract<Effect, { type: "quandControlePerdu" }>): void {
  const { g, caster, card } = c;
  const x = card(effect.target);
  if (x?.zone !== "battlefield" || x.controllerId !== caster.id) return;
  (g.delayedTriggers ??= []).push({
    text: `When you lose control of ~, ${effect.action} ~.`,
    sourceId: x.instanceId,
    controllerId: caster.id,
    cardId: x.instanceId,
    step: "event",
    playerId: caster.id,
    onlyCard: true,
    turn: g.turn.number,
  });
}

/** Inniaz : le contrôleur choisit un permanent chez le voisin de droite de chaque joueur, puis tous changent de contrôleur en même temps. */
export function controleVoisin(c: EffectContext, effect: Extract<Effect, { type: "controleVoisin" }>): void {
  const { g, caster, sourceName } = c;
  const vivants = g.turnOrder.filter((id) => !g.players[id]!.hasConceded);
  const depart = Math.max(0, vivants.indexOf(caster.id));
  const prises = vivants.flatMap((_, i) => {
    const pour = vivants[(depart + i) % vivants.length]!;
    const voisin = vivants[(depart + i - 1 + vivants.length) % vivants.length]!;
    const options = voisin === pour ? [] : g.players[voisin]!.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, caster.id));
    if (options.length === 0) return [];
    // Conseil : à prendre, le permanent le plus cher ; à donner, le moins cher.
    const mv = (id: string) => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
    const tri = [...options].sort((a, b) => (voisin === caster.id ? mv(a) - mv(b) : mv(b) - mv(a)));
    const id = options.length === 1 ? options[0]! : askReplacementChoice(caster.id, `${sourceName} : permanent de ${g.players[voisin]!.name} dont ${g.players[pour]!.name} prend le contrôle`, options.map((o) => ({ id: o, label: cardName(g, g.cards[o]!) })), tri[0]!, true);
    return [{ id, pour }];
  });
  for (const { id, pour } of prises) if (g.cards[id]) giveControl(g, editCard(g, id), pour);
}
