import { addContinuousEffect } from "../layers.js";
import { rangsDepuis } from "../effects.js";
import { editCard } from "../etat-copie.js";
import { askReplacementChoice } from "../replacement.js";
import type { CopyExcept, Effect } from "../effects.js";
import { typeFr } from "../reducer-effets.js";
import { lifeLocked } from "../reducer-permanents.js";
import { addRevealed, announceReveal, applySpellEffects, cardName, changeLife, copiable, copyDataWith, copyTokenKind, copyTokenReplacement, currentTypeLine, drawCards, eachSearchKey, emit, emitEnters, giveControl, log, moveCardTo, names, newInstance, opponentsOf, plural, sacrificeOrder, shuffleLibrary, tokenCount } from "../reducer.js";
import { areTeammates, lifeSharers } from "../modes.js";
import { cantGainLife } from "../statics.js";
import { shuffleInPlace } from "../rng.js";
import type { CardInstance, CardInstanceId, PlayerId, PlayerState } from "../types.js";
import type { EffectContext } from "./context.js";

const createCopies = (c: EffectContext, dataId: string, faceIndex: number, except?: CopyExcept): number => creerJetonsCopies(c, c.caster, dataId, faceIndex, 1, except);

/** Ce joueur crée `nombre` jetons copies (707.2) de ces valeurs copiables, doubleurs et remplacements de jetons compris ; rend le nombre de jetons créés. */
export function creerJetonsCopies(c: EffectContext, caster: PlayerState, dataId: string, faceIndex: number, nombre: number, except?: CopyExcept): number {
  const { g, noteObject } = c;
  const copyId = except ? copyDataWith(g, dataId, faceIndex, except) : dataId;
  const made = tokenCount(g, caster.id, nombre, copyTokenKind(g, copyId));
  const sub = made > 0 ? copyTokenReplacement(g, caster.id, copyId) : undefined;
  for (let k = 0; k < made; k++) {
    const instance = newInstance(g, sub ?? copyId, caster.id, "battlefield");
    instance.faceIndex = sub || copyId !== dataId ? 0 : faceIndex;
    instance.isToken = true;
    instance.summoningSick = true;
    caster.zones.battlefield.push(instance.instanceId);
    noteObject(instance.instanceId);
    emitEnters(g, instance);
    log(g, null, `${caster.name} crée un jeton copie de ${cardName(g, instance)}.`);
  }
  return made;
}

/** Choix faits à la résolution, sans cible, parmi les permanents de la table ou les cartes révélées. Retourne faux si l'effet n'est pas de cette famille. */
export function applyChoixTableEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, effects, targets, legal, caster, sourceName, state, card, player, destroy, allMatching, noteObject } = c;
  // 202.3, 708.2 : une carte face cachée n'a pas de valeur de mana.
  const mv = (x: CardInstance) => (x.faceDown ? 0 : (g.cardData[x.cardId]?.manaValue ?? 0));
  /** Du plus cher au moins cher : le premier est l'option recommandée. */
  const byValue = (list: CardInstance[]) => [...list].sort((a, b) => mv(b) - mv(a));
  const option = (x: CardInstance) => ({ id: x.instanceId, cardId: x.instanceId, label: `${cardName(g, x)} (${g.players[x.controllerId]!.name})` });
  const NONE = "none";
  /** Ligne de type de la face avant (712.8a : hors du champ de bataille et de la pile). */
  const frontType = (x: CardInstance) => g.cardData[x.cardId]?.faces?.[0]?.typeLine ?? g.cardData[x.cardId]?.typeLine ?? "";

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
        const best = left.find((x) => !areTeammates(g, x.controllerId, caster.id))?.instanceId ?? NONE;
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
          if (!new RegExp(`\\b${effect.cardType}\\b`, "i").test(frontType(g.cards[id]!))) continue;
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
    case "drawIfFewDiscarded":
      if ((state.discardedThisWay ?? []).length < effect.fewerThan) drawCards(g, caster, effect.count);
      break;
    case "searchHands": {
      const index = effects.indexOf(effect);
      const order = sacrificeOrder(g, "all", caster, undefined);
      for (const { player: p, seat } of [...order.filter((o) => o.player.id !== caster.id), ...order.filter((o) => o.player.id === caster.id)]) {
        const found = (source.choices?.[eachSearchKey(index, seat)] ?? []).filter((id) => g.cards[id]?.zone === "library" && g.cards[id]!.ownerId === p.id);
        emit(g, { type: "searched", playerId: p.id });
        const own = p.id === caster.id;
        if (!own && found.length > 0) announceReveal(g, p.id, found);
        log(g, null, own ? `${p.name} cherche ${plural(found.length, "carte")} et ${found.length > 1 ? "les" : "la"} met dans sa main (${sourceName}).` : `${p.name} révèle ${found.map((id) => cardName(g, g.cards[id]!)).join(", ") || "aucune carte"} et met cette carte dans sa main (${sourceName}).`);
        for (const id of found) moveCardTo(g, id, "hand", "top");
      }
      for (const { player: p } of order) shuffleLibrary(g, p);
      log(g, null, "Chaque joueur mélange sa bibliothèque.");
      break;
    }
    case "putFromHandPerType": {
      const theirs = opponentsOf(g, caster.id).flatMap((p) => p.zones.battlefield.map((id) => currentTypeLine(g, g.cards[id]!)));
      const types = ["Creature", "Artifact", "Enchantment", "Planeswalker", "Battle", "Land", "Kindred"].filter((t) => theirs.some((line) => new RegExp(`\\b${t}\\b`).test(line)));
      const chosen: CardInstanceId[] = [];
      for (const t of types) {
        const left = byValue(caster.zones.hand.filter((id) => !chosen.includes(id)).map((id) => g.cards[id]!).filter((x) => new RegExp(`\\b${t}\\b`).test(frontType(x)) && !/\b(?:Instant|Sorcery)\b/.test(frontType(x))));
        if (left.length === 0) continue;
        const id = askReplacementChoice(caster.id, `${sourceName} : quelle carte (${typeFr(t.toLowerCase())}) mettre de ta main sur le champ de bataille ?`, [...left.map((x) => ({ id: x.instanceId, cardId: x.instanceId, label: cardName(g, x) })), { id: NONE, label: "Aucune" }], left[0]!.instanceId, true);
        if (id !== NONE) chosen.push(id);
      }
      if (chosen.length === 0) log(g, null, `${caster.name} ne met aucune carte de sa main sur le champ de bataille (${sourceName}).`);
      for (const id of chosen) {
        const put = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
        log(g, null, `${caster.name} met ${cardName(g, put)} sur le champ de bataille (${sourceName}).`);
      }
      break;
    }
    case "eachRevealPermanent": {
      // 101.4 : chacun dans l'ordre du tour, à partir du joueur actif ; les cartes trouvées arrivent sous le contrôle de leur propriétaire.
      const found: CardInstanceId[] = [];
      const order = sacrificeOrder(g, "all", caster, undefined).map((o) => o.player);
      const rests: { p: PlayerState; ids: CardInstanceId[] }[] = [];
      for (const p of order) {
        const at = p.zones.library.findIndex((id) => !/\b(?:Instant|Sorcery)\b/.test(frontType(g.cards[id]!)));
        const ids = p.zones.library.slice(0, at < 0 ? undefined : at + 1);
        for (const id of ids) addRevealed(g, g.cards[id]!, g.turnOrder);
        if (ids.length > 0) announceReveal(g, p.id, ids);
        log(g, null, `${p.name} révèle ${ids.map((id) => cardName(g, g.cards[id]!)).join(", ") || "aucune carte"} (${sourceName}).`);
        if (at >= 0) found.push(ids.pop()!);
        rests.push({ p, ids });
      }
      for (const id of found) {
        const owner = g.players[g.cards[id]!.ownerId]!;
        const put = moveCardTo(g, id, "battlefield", "top", { controllerId: owner.id });
        log(g, null, `${owner.name} met ${cardName(g, put)} sur le champ de bataille.`);
      }
      for (const { ids } of rests) {
        g.rngState = shuffleInPlace(ids, g.rngState);
        for (const id of ids) moveCardTo(g, id, "library", "bottom");
      }
      break;
    }
    case "copyCommander": {
      const mine = Object.values(g.cards).filter((x) => x.isCommander && x.ownerId === caster.id && !x.isToken);
      if (mine.length === 0) {
        log(g, null, `${caster.name} n'a pas de commandant à copier (${sourceName}).`);
        break;
      }
      const sorted = byValue(mine);
      // Deux commandants (partenaires) : le contrôleur choisit lequel copier.
      const id = sorted.length > 1 ? askReplacementChoice(caster.id, `${sourceName} : quel commandant copier ?`, sorted.map((x) => ({ id: x.instanceId, cardId: x.instanceId, label: cardName(g, x) })), sorted[0]!.instanceId) : sorted[0]!.instanceId;
      const { dataId, faceIndex } = copiable(g, g.cards[id]!);
      createCopies(c, dataId, faceIndex, effect.except);
      break;
    }
    case "copyTargetsFill": {
      let made = 0;
      for (const i of rangsDepuis(targets, effect.first)) {
        const x = card(i);
        if (!x || x.zone !== "battlefield") continue;
        const { dataId, faceIndex } = copiable(g, x);
        made += createCopies(c, dataId, faceIndex);
      }
      if (made < effect.total && effect.fill.type === "token") applySpellEffects(g, source, [{ ...effect.fill, count: effect.total - made }], [], []);
      break;
    }
    case "reanimateTargets": {
      for (const i of rangsDepuis(targets, effect.first)) {
        const x = card(i);
        if (!x || x.zone !== "graveyard") continue;
        const name = cardName(g, x);
        if (effect.may && askReplacementChoice(caster.id, `${sourceName} : mettre ${name} sur le champ de bataille sous ton contrôle ?`, [{ id: "oui", label: "Oui" }, { id: "non", label: "Non" }], "oui") !== "oui") continue;
        const put = moveCardTo(g, x.instanceId, "battlefield", "top", { controllerId: caster.id });
        if (put.zone !== "battlefield") continue;
        noteObject(put.instanceId);
        if (effect.creatureTypes) addContinuousEffect(g, { layer: 4, duration: { type: "forever" }, affected: [put.instanceId], mod: { kind: "addSubtypes", subtypes: effect.creatureTypes } });
        if (effect.attackOwner) (g.forcedPlayerAttacks ??= []).push({ creatureId: put.instanceId, defender: put.ownerId, turn: g.turn.number, eachCombat: true });
        log(g, null, `${name} arrive sur le champ de bataille sous le contrôle de ${caster.name}${effect.attackOwner ? ` et attaque ${g.players[put.ownerId]!.name} à chaque combat si possible` : ""}.`);
      }
      break;
    }
    case "manaTapUntilNextTurn":
      (g.manaTapEffects ??= []).push({ controllerId: caster.id, effect: effect.effect });
      log(g, null, `${sourceName} : jusqu'au prochain tour de ${caster.name}, chaque terrain engagé pour du mana donne un mana de plus.`);
      break;
    case "facePiles": {
      const looked = caster.zones.library.slice(0, effect.count);
      const foes = opponentsOf(g, caster.id);
      if (looked.length === 0) break;
      const down: CardInstanceId[] = [];
      const up: CardInstanceId[] = [];
      looked.forEach((id, k) => {
        const where = askReplacementChoice(caster.id, `${sourceName} : ${cardName(g, g.cards[id]!)} (carte ${k + 1} sur ${looked.length}) : dans quel tas ?`, [{ id: "down", label: "Tas face cachée" }, { id: "up", label: "Tas face visible" }], k % 2 === 0 ? "down" : "up", true);
        (where === "down" ? down : up).push(id);
      });
      if (up.length > 0) {
        for (const id of up) addRevealed(g, g.cards[id]!, g.turnOrder);
        announceReveal(g, caster.id, up);
      }
      const upNames = up.map((id) => cardName(g, g.cards[id]!)).join(", ") || "vide";
      log(g, null, `${caster.name} sépare ${plural(looked.length, "carte")} en deux tas : ${down.length} face cachée, ${up.length} face visible (${upNames}).`);
      let kept = down;
      if (foes.length > 0) {
        const foe = foes.length === 1 ? foes[0]!.id : askReplacementChoice(caster.id, `${sourceName} : quel adversaire choisit le tas ?`, foes.map((p) => ({ id: p.id, label: p.name })), foes[0]!.id);
        const pick = askReplacementChoice(foe, `${sourceName} : quel tas ${caster.name} met-il dans sa main ?`, [{ id: "down", label: `Tas face cachée : ${plural(down.length, "carte")}` }, { id: "up", label: `Tas face visible : ${upNames}` }], up.length <= down.length ? "up" : "down");
        kept = pick === "down" ? down : up;
        log(g, null, `${g.players[foe]!.name} choisit le tas face ${kept === down ? "cachée" : "visible"}.`);
      }
      // « in any order » (401.4) : ordre choisi par le contrôleur, sans que les autres le voient.
      const left = [...(kept === down ? up : down)];
      const rest: CardInstanceId[] = [];
      // Riddles in the Dark : l'autre tas va au cimetière, sans ordre à choisir.
      while (effect.rest !== "graveyard" && left.length > 1) {
        const id = askReplacementChoice(caster.id, `${sourceName} : cartes mises au-dessous de ta bibliothèque : choisis la plus haute parmi celles qui restent (place ${rest.length + 1})`, left.map((x) => ({ id: x, label: cardName(g, g.cards[x]!) })), left[0]!, true);
        rest.push(id);
        left.splice(left.indexOf(id), 1);
      }
      for (const id of kept) moveCardTo(g, id, "hand", "top");
      for (const id of [...rest, ...left]) moveCardTo(g, id, effect.rest === "graveyard" ? "graveyard" : "library", effect.rest === "graveyard" ? "top" : "bottom");
      log(g, null, `${caster.name} met ${plural(kept.length, "carte")} dans sa main et ${rest.length + left.length} ${effect.rest === "graveyard" ? "dans son cimetière" : "au-dessous de sa bibliothèque"}.`);
      break;
    }
    case "redistributeLife": {
      // Une ligne par joueur, ou par équipe qui partage ses points de vie ; celle du contrôleur choisit en premier.
      const units: PlayerState[][] = [];
      for (const id of [caster.id, ...g.turnOrder]) {
        if (g.players[id]!.hasConceded || units.some((u) => u.some((p) => p.id === id))) continue;
        units.push(lifeSharers(g, id).filter((p) => !p.hasConceded));
      }
      const totals = units.map((u) => u[0]!.life);
      // 119.7, 119.8 : un joueur qui ne peut pas gagner (perdre) de points de vie ne peut pas recevoir un total plus haut (plus bas).
      const can = (i: number, value: number) => {
        const id = units[i]![0]!.id;
        if (value === totals[i]) return true;
        return !lifeLocked(g, id) && (value > totals[i]! ? !units[i]!.some((p) => cantGainLife(g, p.id)) : !units[i]!.some((p) => p.cantLoseLifeTurn === g.turn.number));
      };
      const feasible = (i: number, left: number[]): boolean => i >= units.length || left.some((v, k) => can(i, v) && feasible(i + 1, left.filter((_, j) => j !== k)));
      const left = [...totals];
      const given: number[] = [];
      units.forEach((u, i) => {
        const values = [...new Set(left)].filter((v) => can(i, v) && feasible(i + 1, left.filter((_, j) => j !== left.indexOf(v)))).sort((a, b) => b - a);
        // Le bot garde le plus haut total pour son camp, et laisse les plus bas aux adversaires.
        const best = u[0]!.id === caster.id || areTeammates(g, u[0]!.id, caster.id) ? values[0]! : values.at(-1)!;
        const pick = values.length === 1 ? values[0]! : Number(askReplacementChoice(caster.id, `${sourceName} : quel total de vie pour ${names(u)} (${totals[i]} actuellement) ?`, values.map((v) => ({ id: String(v), label: v === totals[i] ? `${v} (inchangé)` : String(v) })), String(best)));
        given.push(pick);
        left.splice(left.indexOf(pick), 1);
      });
      if (given.every((v, i) => v === totals[i])) {
        log(g, null, `${caster.name} ne redistribue aucun total de vie.`);
        break;
      }
      log(g, null, `${caster.name} redistribue les totaux de vie : ${units.map((u, i) => `${names(u)} ${given[i]}`).join(", ")}.`);
      units.forEach((u, i) => changeLife(g, u[0]!.id, given[i]! - totals[i]!));
      break;
    }
    default:
      return false;
  }
  return true;
}
