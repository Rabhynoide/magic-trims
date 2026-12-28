import { creatureStats, isCreature } from "../combat.js";
import { editCardOf } from "../etat-copie.js";
import type { Effect } from "../effects.js";
import { type ManaType, emptyPool, formatMana } from "../mana.js";
import { log } from "../reducer.js";
import { manaOriginsOf } from "../reducer-mana.js";
import type { EffectContext } from "./context.js";

const ANY_COLORS: ManaType[] = ["W", "U", "B", "R", "G"];

/** Carpet of Flowers : « if you haven't added mana with this ability this turn » : la source note le tour où une de ses capacités a ajouté du mana. */
function markManaAdded(g: EffectContext["g"], ability: EffectContext["ability"], count: number): void {
  const src = ability ? g.cards[ability.sourceId] : undefined;
  if (src && count > 0) editCardOf(g, src).manaAddedTurn = g.turn.number;
}

/** Mana ajouté par une capacité de mana : sa sorte de source (Trésor sacrifié, artefact, créature, Désert…) est notée dans la réserve (601.2h). */
function noterOrigine(c: EffectContext, joueur: EffectContext["caster"], mana: ManaType[]): void {
  const { g, ability, source } = c;
  if (!ability || mana.length === 0) return;
  const data = g.cardData[source.cardId];
  const typeLine = data?.faces?.[source.faceIndex]?.typeLine ?? data?.typeLine ?? "";
  for (const origin of manaOriginsOf(typeLine)) {
    const o = ((joueur.originMana ??= {})[origin] ??= emptyPool());
    for (const m of mana) o[m] += 1;
  }
}

/** Production de mana. Retourne faux si l'effet n'est pas de cette famille. */
export function applyManaEffect(c: EffectContext, effect: Effect): boolean {
  const { g, caster, player, ability, sourceName, amountOf, effects } = c;
  switch (effect.type) {
    case "manaBonus":
      (g.manaBonuses ??= []).push({ turn: g.turn.number, subtype: effect.subtype, mana: effect.mana as ManaType });
      log(g, null, `Jusqu'à la fin du tour, chaque ${effect.subtype} engagé pour du mana donne {${effect.mana}} en plus.`);
      break;
    case "mana":
      // Castle Garenbrig : mana réservé aux sorts de créature et aux capacités de créature.
      if (effect.restrict) {
        for (const m of effect.mana) (caster.restrictedMana ??= []).push({ mana: m as ManaType, ...effect.restrict });
        log(g, null, `${caster.name} ajoute ${formatMana(effect.mana as ManaType[])} (réservé : ${effect.restrict.subtype.toLowerCase() === "creature" ? "sorts de créature et capacités de créatures" : `sorts ${effect.restrict.subtype.toLowerCase()}`}).`);
        break;
      }
      for (const m of effect.mana) caster.manaPool[m as ManaType] += 1;
      noterOrigine(c, caster, effect.mana as ManaType[]);
      if (effect.persist) {
        const keep = caster.manaPersist?.turn === g.turn.number ? caster.manaPersist.mana : emptyPool();
        for (const m of effect.mana) keep[m as ManaType] += 1;
        caster.manaPersist = { turn: g.turn.number, mana: keep };
      }
      if (effect.persistCombat) {
        const keep = caster.manaCombat?.turn === g.turn.number ? caster.manaCombat.mana : emptyPool();
        for (const m of effect.mana) keep[m as ManaType] += 1;
        caster.manaCombat = { turn: g.turn.number, mana: keep };
      }
      log(g, null, `${caster.name} ajoute ${formatMana(effect.mana as ManaType[])}${effect.persistCombat ? " (il reste jusqu'à la fin du combat)" : ""}${effect.persist ? " (il reste jusqu'à la fin du tour)" : ""}.`);
      break;
    case "doubleMana": {
      // Doubling Cube : chaque type de mana non dépensé en double (701.10f : autant de mana du même type que ce qu'il y a déjà dans la réserve).
      const parts: ManaType[] = [];
      for (const t of Object.keys(caster.manaPool) as ManaType[]) {
        const n = caster.manaPool[t] ?? 0;
        for (let i = 0; i < n; i++) parts.push(t);
        caster.manaPool[t] = n * 2;
      }
      log(g, null, `${caster.name} double son mana non dépensé${parts.length ? ` (${formatMana(parts)} de plus)` : ""}.`);
      break;
    }
    case "manaAny": {
      // Capacité déclenchée ou sort (Nissa, Resurgent Animist) : aucune couleur choisie à l'activation, le joueur la choisit maintenant (605.3b ne s'applique pas).
      if (!ability?.color && !effect.identity && effect.count !== "greatestPower") {
        if (effect.count > 0) g.pendingMana = { playerId: caster.id, count: effect.count, allowed: [...ANY_COLORS], sourceName, sameColor: true };
        markManaAdded(g, ability, effect.count);
        break;
      }
      const color = ability?.color ?? "B";
      const count =
        effect.count === "greatestPower"
          ? Math.max(0, ...caster.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!)).map((id) => creatureStats(g, g.cards[id]!).power))
          : effect.count;
      caster.manaPool[color] += count;
      noterOrigine(c, caster, Array(count).fill(color));
      log(g, null, `${caster.name} ajoute ${formatMana(Array(count).fill(color))}.`);
      break;
    }
    case "manaCombo": {
      const n = Math.max(0, amountOf(effect.count));
      const recipient = effect.player !== undefined ? (player(effect.player) ?? caster) : caster;
      if (n > 0) g.pendingMana = { playerId: recipient.id, count: n, allowed: effect.allowed as ManaType[], sourceName, ...(effect.sameColor ? { sameColor: true } : {}), ...(effect.persist ? { persist: true } : {}), ...(effect.distinct ? { distinct: true } : {}), ...(effect.restrict ? { restrict: effect.restrict } : {}), ...(effect.restrictMinMv !== undefined ? { restrictMinMv: effect.restrictMinMv } : {}) };
      break;
    }
    case "manaPer": {
      const recipient = effect.player !== undefined ? player(effect.player) : caster;
      if (!recipient) break;
      const color = effect.mana === "any" ? (ability?.color ?? "B") : (effect.mana as ManaType);
      const count = Math.max(0, amountOf(effect.amount));
      // Elementalist's Palette : réservé aux coûts qui contiennent {X} (sorts et capacités).
      if (effect.xOnly) {
        for (let i = 0; i < count; i++) (recipient.restrictedMana ??= []).push({ mana: color, subtype: "", abilities: true, anyAbility: true, xCost: true });
        log(g, null, `${recipient.name} ajoute ${formatMana(Array(count).fill(color))} (réservé aux coûts qui contiennent {X}).`);
        break;
      }
      // Karn, Legacy Reforged : réservé aux sorts d'un type (et aux capacités), et gardé jusqu'à la fin du tour s'il « persiste ».
      if (effect.onlySpellType) {
        for (let i = 0; i < count; i++) (recipient.restrictedMana ??= []).push({ mana: color, subtype: effect.onlySpellType, abilities: true, anyAbility: true, ...(effect.persist ? { persistTurn: g.turn.number } : {}) });
        log(g, null, `${recipient.name} ajoute ${formatMana(Array(count).fill(color))} (pas pour les sorts non-${effect.onlySpellType.toLowerCase()})${effect.persist ? ", il reste jusqu'à la fin du tour" : ""}.`);
        break;
      }
      // Immortus : « Spend this mana only to cast noncreature spells » : réservé, il n'entre pas dans la réserve ordinaire.
      if (effect.restrict) {
        for (let i = 0; i < count; i++) (recipient.restrictedMana ??= []).push({ mana: color, subtype: effect.restrict, abilities: false });
        log(g, null, `${recipient.name} ajoute ${formatMana(Array(count).fill(color))} (réservé aux sorts : ${effect.restrict.toLowerCase()}).`);
        break;
      }
      // « X mana of any one color » d'une capacité déclenchée (Carpet of Flowers) : la couleur est choisie à la résolution.
      if (effect.mana === "any" && !ability?.color) {
        if (count > 0) g.pendingMana = { playerId: recipient.id, count, allowed: [...ANY_COLORS], sourceName, sameColor: true, ...(effect.persist ? { persist: true } : {}) };
        markManaAdded(g, ability, count);
        break;
      }
      recipient.manaPool[color] += count;
      noterOrigine(c, recipient, Array(count).fill(color));
      if (effect.persist && count > 0) {
        // Tanuki Transplanter : le mana reste jusqu'à la fin du tour.
        const keep = recipient.manaPersist?.turn === g.turn.number ? recipient.manaPersist.mana : emptyPool();
        keep[color] += count;
        recipient.manaPersist = { turn: g.turn.number, mana: keep };
      }
      if (effect.persistCombat && count > 0) {
        const keep = recipient.manaCombat?.turn === g.turn.number ? recipient.manaCombat.mana : emptyPool();
        keep[color] += count;
        recipient.manaCombat = { turn: g.turn.number, mana: keep };
      }
      log(g, null, `${recipient.name} ajoute ${formatMana(Array(count).fill(color))}${effect.persistCombat ? " (il reste jusqu'à la fin du combat)" : ""}${effect.persist ? " (il reste jusqu'à la fin du tour)" : ""}.`);
      break;
    }
    case "lifeForMana":
      caster.lifeForMana = g.turn.number;
      log(g, null, `Jusqu'à la fin du tour, ${caster.name} peut payer 1 PV pour ajouter {C}, à tout moment où une capacité de mana peut être activée.`);
      break;
    case "manaRider": {
      // Le mana que vient d'ajouter l'effet précédent (une couleur choisie à l'activation) porte l'effet s'il sert à lancer le commandant.
      if (effect.rider === "creatureCounter") {
        // Biophagus : le mana de l'effet précédent (couleur choisie, ou couleurs fixes) porte un marqueur +1/+1 s'il sert à lancer un sort de créature.
        const prev = effects[effects.indexOf(effect) - 1];
        if (prev?.type === "mana") for (const m of prev.mana) (caster.manaRiders ??= []).push({ mana: m as ManaType, rider: "creatureCounter", sourceId: ability?.sourceId ?? "", sourceName });
        else if (prev?.type === "manaAny" && ability?.color) (caster.manaRiders ??= []).push({ mana: ability.color, rider: "creatureCounter", sourceId: ability?.sourceId ?? "", sourceName });
        break;
      }
      if (effect.rider === "creatureHaste") {
        // Le mana ajouté par l'effet précédent (couleurs fixes) porte l'effet s'il sert à lancer un sort de créature.
        const prev = effects[effects.indexOf(effect) - 1];
        if (prev?.type === "mana") for (const m of prev.mana) (caster.manaRiders ??= []).push({ mana: m as ManaType, rider: "creatureHaste", sourceId: ability?.sourceId ?? "", sourceName });
        break;
      }
      const color = ability?.color;
      if (!color) break;
      (caster.manaRiders ??= []).push({ mana: color, rider: effect.rider, sourceId: ability?.sourceId ?? "", sourceName });
      break;
    }
    default:
      return false;
  }
  return true;
}
