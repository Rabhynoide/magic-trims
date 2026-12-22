import { editCard } from "../etat-copie.js";
import { askReplacementChoice } from "../replacement.js";
import type { Effect } from "../effects.js";
import { typeFr } from "../reducer-effets.js";
import { addRevealed, announceReveal, cardName, currentTypeLine, giveControl, log, moveCardTo, names, opponentsOf, plural, shuffleLibrary } from "../reducer.js";
import type { CardInstance, CardInstanceId, PlayerId } from "../types.js";
import type { EffectContext } from "./context.js";

/** Choix faits à la résolution, sans cible, parmi les permanents de la table ou les cartes révélées. Retourne faux si l'effet n'est pas de cette famille. */
export function applyChoixTableEffect(c: EffectContext, effect: Effect): boolean {
  const { g, legal, caster, sourceName, state, player, destroy, allMatching } = c;
  // 202.3, 708.2 : une carte face cachée n'a pas de valeur de mana.
  const mv = (x: CardInstance) => (x.faceDown ? 0 : (g.cardData[x.cardId]?.manaValue ?? 0));
  /** Du plus cher au moins cher : le premier est l'option recommandée. */
  const byValue = (list: CardInstance[]) => [...list].sort((a, b) => mv(b) - mv(a));
  const option = (x: CardInstance) => ({ id: x.instanceId, cardId: x.instanceId, label: `${cardName(g, x)} (${g.players[x.controllerId]!.name})` });
  const NONE = "none";

  switch (effect.type) {
    case "gainChosenExceptOne": {
      const chooser = legal[effect.target] ? player(effect.target) : undefined;
      if (!chooser) break;
      const chosen: CardInstance[] = [];
      while (chosen.length < effect.max) {
        const left = byValue(allMatching(effect.filter).filter((x) => x.controllerId !== caster.id && !chosen.some((y) => y.instanceId === x.instanceId)));
        if (left.length === 0) break;
        const id = askReplacementChoice(caster.id, `${sourceName} : quel permanent choisir (${chosen.length + 1} sur ${effect.max}) ?`, [...left.map(option), { id: NONE, label: "Aucun autre" }], left[0]!.instanceId);
        if (id === NONE) break;
        chosen.push(g.cards[id]!);
      }
      if (chosen.length === 0) {
        log(g, null, `${caster.name} ne choisit aucun permanent (${sourceName}).`);
        break;
      }
      log(g, null, `${caster.name} choisit ${chosen.map((x) => cardName(g, x)).join(", ")} (${sourceName}).`);
      const kept = chosen.length === 1 ? chosen[0]!.instanceId : askReplacementChoice(chooser.id, `${sourceName} : quel permanent ${caster.name} ne prendra-t-il pas ?`, byValue(chosen).map(option), byValue(chosen)[0]!.instanceId);
      log(g, null, `${chooser.name} choisit ${cardName(g, g.cards[kept]!)}, que ${caster.name} ne prend pas.`);
      for (const x of chosen) if (x.instanceId !== kept && g.cards[x.instanceId]?.zone === "battlefield") giveControl(g, g.cards[x.instanceId]!, caster.id);
      break;
    }
    case "destroyDifferentMv": {
      const chosen: CardInstance[] = [];
      for (;;) {
        const left = byValue(allMatching(effect.filter).filter((x) => !chosen.some((y) => mv(y) === mv(x))));
        if (left.length === 0) break;
        // Le bot s'arrête quand il ne reste que ses propres créatures.
        const best = left.find((x) => x.controllerId !== caster.id)?.instanceId ?? NONE;
        const id = askReplacementChoice(caster.id, `${sourceName} : quelle créature détruire (valeurs de mana toutes différentes) ?`, [...left.map((x) => ({ ...option(x), label: `${option(x).label}, valeur de mana ${mv(x)}` })), { id: NONE, label: "Aucune autre" }], best);
        if (id === NONE) break;
        chosen.push(g.cards[id]!);
      }
      log(g, null, `${caster.name} choisit ${chosen.length > 0 ? chosen.map((x) => cardName(g, x)).join(", ") : "aucune créature"} (${sourceName}).`);
      for (const x of chosen) destroy(x);
      break;
    }
    case "chosenToLibraryTop": {
      const chooser = legal[effect.target] ? player(effect.target) : undefined;
      if (!chooser) break;
      const owners = new Set<PlayerId>();
      for (const type of effect.types) {
        const left = byValue(allMatching({ types: [type], notTypes: [] }).filter((x) => x.controllerId !== caster.id));
        if (left.length === 0) continue;
        const cheapest = left.at(-1)!;
        const id = left.length === 1 ? cheapest.instanceId : askReplacementChoice(chooser.id, `${sourceName} : quel permanent (${typeFr(type)}) mettre sur la bibliothèque de son propriétaire ?`, left.map(option), cheapest.instanceId);
        const x = g.cards[id]!;
        owners.add(x.ownerId);
        log(g, null, `${chooser.name} choisit ${cardName(g, x)}, mis(e) sur la bibliothèque de ${g.players[x.ownerId]!.name} (${sourceName}).`);
        moveCardTo(g, id, "library", "top");
      }
      const shufflers = g.turnOrder.filter((id) => owners.has(id)).map((id) => g.players[id]!);
      for (const p of shufflers) shuffleLibrary(g, p);
      if (shufflers.length > 0) log(g, null, `Bibliothèque mélangée : ${names(shufflers)}.`);
      break;
    }
    case "revealUntilEachPick": {
      const revealed: CardInstanceId[] = [];
      const hits: CardInstance[] = [];
      for (const p of opponentsOf(g, caster.id)) {
        const ids: CardInstanceId[] = [];
        for (const id of p.zones.library) {
          ids.push(id);
          const d = g.cardData[g.cards[id]!.cardId];
          if (!new RegExp(`\\b${effect.cardType}\\b`, "i").test(d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "")) continue;
          hits.push(g.cards[id]!);
          break;
        }
        for (const id of ids) addRevealed(g, g.cards[id]!, g.turnOrder);
        if (ids.length > 0) announceReveal(g, p.id, ids);
        log(g, null, `${p.name} révèle ${ids.map((id) => cardName(g, g.cards[id]!)).join(", ") || "aucune carte"} (${plural(ids.length, "carte")}, ${sourceName}).`);
        revealed.push(...ids);
      }
      const sorted = byValue(hits);
      const pick = sorted.length > 1 ? askReplacementChoice(caster.id, `${sourceName} : quelle carte mettre sur le champ de bataille sous ton contrôle ?`, sorted.map((x) => ({ id: x.instanceId, cardId: x.instanceId, label: `${cardName(g, x)} (${g.players[x.ownerId]!.name})` })), sorted[0]!.instanceId) : sorted[0]?.instanceId;
      if (pick) {
        const name = cardName(g, g.cards[pick]!);
        const put = moveCardTo(g, pick, "battlefield", "top", { controllerId: caster.id });
        if (put.zone === "battlefield") log(g, null, `${name} arrive sur le champ de bataille sous le contrôle de ${caster.name}.`);
      }
      for (const id of revealed) if (id !== pick && g.cards[id]?.zone === "library") moveCardTo(g, id, "graveyard", "top");
      break;
    }
    default:
      return false;
  }
  return true;
}
