import { counterLabel } from "./counters.js";
import { matchesCardInHand, matchesPermanent, type Effect } from "./effects.js";
import { chosenSourceMatches, resolveChosenSource } from "./statics.js";
import { isCreature } from "./combat.js";
import { TYPE_FR, damageSourceCandidates, distributeKey } from "./reducer-effets.js";
import { currentTypeLine } from "./reducer-mana.js";
import { cardName, drawFirstCount } from "./reducer-divers.js";
import { type ContexteChoix } from "./reducer-choix-cartes.js";

/**
 * Étape de `startCardChoice` (reducer-choix-cartes.ts) : main choisie par l'adversaire, répartition de marqueurs, source de blessures choisie, empreinte.
 * Rend true si un choix est demandé (la résolution attend), false pour passer à l'effet suivant, undefined pour l'étape suivante.
 */
export function choixRepartition(c: ContexteChoix, effect: Effect, index: number): boolean | undefined {
  const { g, card, targets, legal, controller } = c;
  // Extract Brain : le joueur visé choisit X cartes de sa main (toutes s'il en a moins), que le lanceur regarde.
  if (effect.type === "opponentChoosesHand") {
    const w = effect.who;
    const victimId = typeof w === "object" && "target" in w && legal[w.target] && targets[w.target]?.kind === "player" ? targets[w.target]!.id : undefined;
    const victim = victimId ? g.players[victimId] : undefined;
    if (!victim || card.choices?.[index]) return false;
    const n = effect.count === "X" ? (card.xValue ?? 0) : typeof effect.count === "number" ? effect.count : 0;
    if (n <= 0 || victim.zones.hand.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    if (victim.zones.hand.length <= n) {
      card.choices = { ...(card.choices ?? {}), [index]: [...victim.zones.hand] };
      return false;
    }
    card.cardChoice = { index, options: [...victim.zones.hand], min: n, max: n, label: `Choisis ${n} carte${n > 1 ? "s" : ""} de ta main : ${controller.name} les regardera et pourra lancer l'un de ces sorts sans payer son coût de mana`, playerId: victim.id };
    return true;
  }
  // Numa : une fois les cibles choisies, le joueur attribue chaque marqueur au-delà du premier de chaque cible.
  if (effect.type === "distributeCounters" && card.choices?.[index]) {
    const n = card.xValue ?? 0;
    const targets = card.choices[index]!.filter((id) => g.cards[id]?.zone === "battlefield");
    if (targets.length > 1) {
      for (let j = 0; j < n - targets.length; j++) {
        const key = distributeKey(index, j);
        if (card.choices[key]) continue;
        card.cardChoice = { index: key, options: targets, min: 1, max: 1, label: `Choisis la cible du marqueur supplémentaire ${j + 1} sur ${n - targets.length}` };
        return true;
      }
    }
    return false;
  }
  // Blessing of Frost : le contrôleur attribue chaque marqueur, l'un après l'autre, à l'une de ses créatures (aucune cible, 601.2d ne s'applique pas).
  if (effect.type === "distributeAmong") {
    const n = Math.max(0, Math.min(99, drawFirstCount(g, controller, effect.amount, card)));
    const options = controller.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, controller.id));
    if (options.length > 1) {
      for (let j = 0; j < n; j++) {
        const key = distributeKey(index, j);
        if (card.choices?.[key]) continue;
        card.cardChoice = { index: key, options, min: 1, max: 1, label: `Choisis la créature qui reçoit le marqueur ${j + 1} sur ${n}` };
        return true;
      }
    }
    return false;
  }
  // Forgotten Ancient : chaque marqueur déplacé est attribué à une autre créature, un par un ; aucune créature choisie : on s'arrête.
  if (effect.type === "moveCountersFromSelf") {
    const self = card.ability ? g.cards[card.ability.sourceId] : undefined;
    const n = Math.min(99, self?.zone === "battlefield" ? (self.counters[effect.kind] ?? 0) : 0);
    const options = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield).filter((id) => id !== self?.instanceId && isCreature(g, g.cards[id]!));
    for (let j = 0; j < n && options.length > 0; j++) {
      const key = distributeKey(index, j);
      const got = card.choices?.[key];
      if (got && got.length === 0) break;
      if (got) continue;
      card.cardChoice = { index: key, options, min: 0, max: 1, label: `Déplacer un marqueur ${counterLabel(effect.kind)} (${j + 1} sur ${n} au plus) : choisis la créature qui le reçoit, ou aucune pour arrêter` };
      return true;
    }
    return false;
  }
  // Emeria Shepherd : « If that land is a Plains, you may return that nonland permanent card to the battlefield instead » : choix à la résolution.
  if (effect.type === "fromGraveyard" && effect.battlefieldIfEvent && !card.choices?.[index]) {
    const t = targets[effect.target];
    const back = legal[effect.target] && t?.kind === "card" ? g.cards[t.id] : undefined;
    const event = card.ability?.eventCardId ? g.cards[card.ability.eventCardId] : undefined;
    const eventType = event ? (event.zone === "battlefield" ? currentTypeLine(g, event) : (g.cardData[event.cardId]?.typeLine ?? "")) : "";
    if (!back || back.zone !== "graveyard" || !new RegExp(`\\b${effect.battlefieldIfEvent}\\b`).test(eventType)) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options: [back.instanceId], min: 0, max: 1, label: `Mettre ${cardName(g, back)} sur le champ de bataille ? (sinon elle va dans ta main)`, confirm: true };
    return true;
  }
  // 609.7a : « a [red] source of your choice » : la source est choisie à la résolution, parmi les objets qui peuvent l'être (`damageSourceCandidates`) et qui ont les propriétés demandées.
  const chosenBy = effect.type === "preventDamage" ? effect.by?.chosen : effect.type === "redirectDamage" ? effect.spec.by?.chosen : undefined;
  if (chosenBy && !card.choices?.[index]) {
    const spec = resolveChosenSource(g, chosenBy, card);
    const options = spec ? damageSourceCandidates(g).filter((id) => chosenSourceMatches(g, g.cards[id]!, spec)) : [];
    if (!spec || options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    const COLOR_FR: Record<string, string> = { W: "blanche", U: "bleue", B: "noire", R: "rouge", G: "verte" };
    const TYPE_FR: Record<string, string> = { Artifact: "d'artefact", Land: "de terrain", Creature: "créature" };
    const props = [...(spec.colors ?? []).map((c) => COLOR_FR[c] ?? c), ...(spec.types ?? []).map((t) => TYPE_FR[t] ?? t)].join(" ou ");
    card.cardChoice = { index, options, min: 1, max: 1, damageSource: true, label: `Choisis une source${props ? ` ${props}` : ""} : ses blessures seront ${effect.type === "redirectDamage" ? "redirigées" : "prévenues"} (${(effect.type === "redirectDamage" ? effect.spec.once : (effect as { once?: boolean }).once) ? "la prochaine fois" : "ce tour"})` };
    return true;
  }
  // Chrome Mox : la carte de la main à exiler (empreinte), choisie à la résolution.
  if (effect.type === "imprint" && !card.choices?.[index]) {
    if (effect.filter) {
      const possibles = controller.zones.hand.filter((id) => matchesCardInHand(g, g.cards[id]!, effect.filter!, controller.id, card.instanceId));
      if (possibles.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        return false;
      }
      card.cardChoice = { index, options: possibles, min: effect.optional ? 0 : 1, max: 1, label: effect.optional ? "Tu peux choisir une carte de ta main à exiler" : "Choisis une carte de ta main à exiler" };
      return true;
    }
    const options = controller.zones.hand.filter((id) => !effect.notTypes.some((t) => new RegExp(`\\b${t}\\b`, "i").test(currentTypeLine(g, g.cards[id]!))) && (!effect.colorless || (g.cardData[g.cards[id]!.cardId]?.colors.length ?? 0) === 0) && (effect.minManaValue === undefined || (g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0) >= effect.minManaValue));
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis une carte de ta main (${effect.colorless ? `incolore, valeur de mana ${effect.minManaValue ?? 0} ou plus` : `sans ${effect.notTypes.join(", ni ")}`}) à exiler avec l'empreinte` };
    return true;
  }
  return undefined;
}
