import type { Effect } from "../effects.js";
import { isCreature } from "../combat.js";
import { editCard, editCardOf } from "../etat-copie.js";
import { withZoneBatch } from "../reducer-effets.js";
import { grantAbilityText, turnFaceUpByEffect } from "../reducer-sorts.js";
import { cardName, currentTypeLine, giveControl, log, moveCardTo } from "../reducer.js";
import type { CardInstance, CardInstanceId, PlayerId, PlayerState } from "../types.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";

/** Effets de `lecteurs/precons-lot5e.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyPreconsLot5e(c: EffectContext, effect: Effect): boolean {
  if (effect.type !== "preconsLot5e") return false;
  const { g, caster, source, ability, sourceName, legal, state } = c;
  const op = effect.op;
  const nom = (id: CardInstanceId) => cardName(g, g.cards[id]!);
  const porteur = ability?.sourceId ?? source.instanceId;
  const cible = (i: number): CardInstance | undefined => (legal[i] ? c.card(i) : undefined);
  /** La valeur de mana d'un permanent (708.2 : 0 face cachée ; 712.8e : celle de la face avant). */
  const mv = (id: CardInstanceId) => (g.cards[id]!.faceDown ? 0 : (g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0));
  /** La source, si c'est encore l'objet dont la capacité se résout (400.7). */
  const soi = (): CardInstance | undefined => {
    const k = g.cards[porteur];
    return k?.zone === "battlefield" && (ability?.sourceMoves === undefined || (k.moves ?? 0) === ability.sourceMoves) ? k : undefined;
  };
  /** Les joueurs en jeu, dans l'ordre du tour à partir du joueur actif (101.4). */
  const dansLOrdre = (): PlayerState[] => {
    const i = Math.max(0, g.turnOrder.indexOf(g.turn.activePlayerId as PlayerId));
    return g.turnOrder.map((_, k) => g.players[g.turnOrder[(i + k) % g.turnOrder.length]!]!).filter((p) => !p.hasConceded);
  };

  switch (op.op) {
    case "rendreLePlusCher": {
      const adversaires = c.whoOf("opponents").map((p) => p.id);
      const choisis: CardInstanceId[] = [];
      for (const p of dansLOrdre().filter((x) => adversaires.includes(x.id))) {
        const max = Math.max(0, ...p.zones.battlefield.map(mv));
        const possibles = p.zones.battlefield.filter((id) => mv(id) === max && !/\bLand\b/.test(currentTypeLine(g, g.cards[id]!)));
        choisis.push(...choisir(c, p.id, `${sourceName} : quel permanent renvoyer dans la main de son propriétaire ?`, possibles, 1, { conseil: (id) => (g.cards[id]!.isToken ? 1 : 0) }));
      }
      withZoneBatch(g, () => {
        for (const id of choisis) {
          log(g, null, `${nom(id)} retourne dans la main de son propriétaire (${sourceName}).`);
          moveCardTo(g, id, "hand", "top");
        }
      });
      return true;
    }
    case "exilerDesCreaturesChacun": {
      const choisies = dansLOrdre().flatMap((p) => {
        const possibles = p.zones.battlefield.filter((id) => {
          const k = g.cards[id]!;
          return !k.isToken && isCreature(g, k) && !/\bVehicle\b/.test(currentTypeLine(g, k));
        });
        return choisir(c, p.id, `${sourceName} : quelle créature exiler ?`, possibles, op.nombre, { conseil: (id) => -mv(id) });
      });
      // 610.3b : la source est déjà partie, rien n'est exilé.
      if (!soi()) return true;
      withZoneBatch(g, () => {
        for (const id of choisies) {
          log(g, null, `${nom(id)} est exilé(e) jusqu'à ce que ${sourceName} quitte le champ de bataille.`);
          const k = moveCardTo(g, id, "exile", "top");
          if (k.zone !== "exile") continue;
          state.exiledThisWay.push(id);
          const exilee = editCardOf(g, k);
          exilee.exiledWith = porteur;
          exilee.exiledWithMoves = g.cards[porteur]!.moves ?? 0;
          exilee.exiledUntilLeaves = porteur;
        }
      });
      return true;
    }
    case "exileeAuCimetiere": {
      state.optionalDone = false;
      const liees = g.turnOrder.flatMap((p) => g.players[p]!.zones.exile).filter((id) => {
        const k = g.cards[id]!;
        return k.exiledWith === porteur && (k.exiledWithMoves === undefined || k.exiledWithMoves === (ability?.sourceMoves ?? g.cards[porteur]?.moves ?? 0));
      });
      // Le conseil : une carte d'un adversaire d'abord, la plus chère.
      const [id] = choisir(c, caster.id, `${sourceName} : quelle carte exilée mettre dans le cimetière de son propriétaire ?`, liees, 1, { conseil: (x) => (g.cards[x]!.ownerId === caster.id ? -20 : 0) + mv(x) });
      if (!id) return true;
      log(g, null, `${nom(id)} va dans le cimetière de son propriétaire (${sourceName}).`);
      moveCardTo(g, id, "graveyard", "top");
      state.optionalDone = true;
      return true;
    }
    case "resoudreLAffaire": {
      const moi = soi();
      if (!moi || moi.solved) return true;
      editCardOf(g, moi).solved = true;
      log(g, null, `${cardName(g, moi)} est résolue.`);
      return true;
    }
    case "donnerJusquAFinDeTonProchainTour": {
      const t = cible(op.target);
      if (t?.zone === "battlefield") grantAbilityText(g, t, op.capacite, { type: "finDuTourDe", playerId: caster.id, apres: g.turn.number });
      return true;
    }
    case "echangerSortEtCreature": {
      const sort = cible(op.sort);
      const creature = cible(op.creature);
      // 701.12a-b : l'échange se fait en entier ou pas du tout, entre deux contrôleurs différents.
      if (sort?.zone === "stack" && creature?.zone === "battlefield" && sort.controllerId !== creature.controllerId) {
        const [avant, apres] = [sort.controllerId, creature.controllerId];
        editCard(g, sort.instanceId).controllerId = apres;
        log(g, null, `${g.players[apres]!.name} prend le contrôle de ${cardName(g, sort)}, ${g.players[avant]!.name} celui de ${cardName(g, creature)} (${sourceName}).`);
        giveControl(g, g.cards[creature.instanceId]!, avant);
      }
      const k = sort && g.cards[sort.instanceId];
      if (k?.zone === "stack" && (k.targets?.length ?? 0) > 0) editCardOf(g, k).newTargets = true;
      return true;
    }
    case "nouvellesCibles": {
      const autres = g.stack.filter((id) => id !== source.instanceId && (g.cards[id]?.targets?.length ?? 0) > 0);
      const pris = choisir(c, caster.id, `${sourceName} : pour quels sorts et capacités choisir de nouvelles cibles ?`, [...autres].reverse(), autres.length, { min: 0, conseil: (id) => (g.cards[id]!.controllerId === caster.id ? 0 : 1) });
      for (const id of pris) {
        const k = editCard(g, id);
        k.newTargets = true;
        k.retargetBy = caster.id;
        log(g, null, `${caster.name} peut choisir de nouvelles cibles pour ${cardName(g, k)}.`);
      }
      return true;
    }
    case "retournerVisible": {
      const t = cible(op.target);
      if (t?.zone === "battlefield" && t.faceDown) turnFaceUpByEffect(g, t);
      return true;
    }
  }
}
