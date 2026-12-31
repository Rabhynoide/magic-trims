import { colorsOf, creatureStats, isCreature } from "../combat.js";
import type { RegleMana } from "../mana-regle.js";
import { askReplacementChoice } from "../replacement.js";
import type { PlayerState } from "../types.js";
import { editCardOf } from "../etat-copie.js";
import type { Effect } from "../effects.js";
import { type ManaType, emptyPool, formatMana, isManaType } from "../mana.js";
import { log } from "../reducer.js";
import { manaOriginsOf } from "../reducer-mana.js";
import type { EffectContext } from "./context.js";
import { verserMana } from "../mana-verse.js";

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

interface Garde { regle?: RegleMana; persist?: boolean; persistCombat?: boolean }

/** Du mana dont les couleurs sont connues, versé à ce joueur, avec sa ligne de journal. */
function ajouterFixe(c: EffectContext, joueur: PlayerState, mana: ManaType[], garde: Garde): void {
  if (mana.length === 0) return;
  verserMana(c.g, joueur, mana, garde);
  if (!garde.regle) noterOrigine(c, joueur, mana);
  if (joueur.id === c.caster.id) markManaAdded(c.g, c.ability, mana.length);
  log(c.g, null, `${joueur.name} ajoute ${formatMana(mana)}${garde.regle ? ` (réservé : ${garde.regle.texte})` : ""}${garde.persistCombat ? " (il reste jusqu'à la fin du combat)" : ""}${garde.persist ? " (il reste jusqu'à la fin du tour)" : ""}.`);
}

/** Du mana dont ce joueur choisit les couleurs (action `chooseMana`). */
function demanderMana(c: EffectContext, joueur: PlayerState, count: number, choix: { allowed: ManaType[]; sameColor?: boolean; distinct?: boolean }, garde: Garde): void {
  if (count <= 0) return;
  c.g.pendingMana = { playerId: joueur.id, count, sourceName: c.sourceName, ...choix, ...(garde.regle ? { regle: garde.regle } : {}), ...(garde.persist ? { persist: true } : {}), ...(garde.persistCombat ? { persistCombat: true } : {}) };
  if (joueur.id === c.caster.id) markManaAdded(c.g, c.ability, count);
}

/** Les couleurs que la source permet : celle choisie en arrivant, les siennes, celles d'une carte ou d'un permanent. */
function couleursDe(c: EffectContext, quoi: NonNullable<Extract<Effect, { type: "manaCombo" }>["couleurs"]>): ManaType[] {
  const { g, caster, source } = c;
  const trouvees = new Set<string>();
  if (quoi === "choisie") {
    if (source.chosenType && isManaType(source.chosenType)) trouvees.add(source.chosenType);
  } else if (quoi === "source") for (const m of colorsOf(g, source)) trouvees.add(m);
  else if (quoi === "permanents") for (const id of caster.zones.battlefield) for (const m of colorsOf(g, g.cards[id]!)) trouvees.add(m);
  else if (quoi === "cimetiere") for (const id of caster.zones.graveyard) for (const m of g.cardData[g.cards[id]!.cardId]?.colors ?? []) trouvees.add(m);
  else for (const carte of Object.values(g.cards)) if (carte.zone === "exile" && carte.exiledWith === source.instanceId) for (const m of g.cardData[carte.cardId]?.colors ?? []) trouvees.add(m);
  return ANY_COLORS.filter((m) => trouvees.has(m));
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
      // « That player adds {G}{G} », « Each player adds {B}{R}{G} », ou mana à usage restreint (106.6).
      if (effect.who !== undefined || effect.regle) {
        for (const p of effect.who !== undefined ? c.whoOf(effect.who) : [caster]) ajouterFixe(c, p, effect.mana as ManaType[], effect);
        break;
      }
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
      if ((effect.who !== undefined || effect.regle || effect.persist || effect.persistCombat) && !effect.identity && effect.count !== "greatestPower") {
        const p = effect.who !== undefined ? c.whoOf(effect.who)[0] : caster;
        if (p && ability?.color && effect.who === undefined) ajouterFixe(c, p, Array(effect.count).fill(ability.color), effect);
        else if (p) demanderMana(c, p, effect.count, { allowed: [...ANY_COLORS], sameColor: true }, effect);
        break;
      }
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
      const recipient = effect.who !== undefined ? c.whoOf(effect.who)[0] : effect.player !== undefined ? (player(effect.player) ?? caster) : caster;
      if (!recipient) break;
      // « Add mana of the chosen color », « of any of this creature's colors » : les couleurs permises se lisent sur la source (607.2d).
      if (effect.couleurs || effect.regle || effect.persistCombat || effect.fois) {
        const allowed = effect.couleurs ? couleursDe(c, effect.couleurs) : (effect.allowed as ManaType[]);
        // « … monocolored spells of that color » : la règle prend la couleur choisie par la source.
        const regle = effect.regle && allowed.length === 1 ? { ...effect.regle, ...(effect.regle.sorts ? { sorts: effect.regle.sorts.map((x) => (x.couleur === "chosen" ? { ...x, couleur: allowed[0]! } : x)) } : {}) } : effect.regle;
        const garde = { ...effect, ...(regle ? { regle } : {}) };
        if (n === 0 || allowed.length === 0) break;
        if (effect.fois) {
          // Open the Omenpaths : « two mana of any one color and two mana of any other color ».
          const prises: ManaType[] = [];
          for (let i = 0; i < effect.fois; i++) {
            const reste = allowed.filter((m) => !prises.includes(m));
            prises.push(askReplacementChoice(recipient.id, `${sourceName} : ${n} mana de quelle couleur ?`, reste.map((m) => ({ id: m, label: formatMana(Array(n).fill(m)) })), reste[0]!) as ManaType);
          }
          ajouterFixe(c, recipient, prises.flatMap((m) => Array<ManaType>(n).fill(m)), garde);
        } else if (allowed.length === 1) ajouterFixe(c, recipient, Array(n).fill(allowed[0]!), garde);
        else demanderMana(c, recipient, n, { allowed, ...(effect.sameColor ? { sameColor: true } : {}), ...(effect.distinct ? { distinct: true } : {}) }, garde);
        break;
      }
      if (n > 0) g.pendingMana = { playerId: recipient.id, count: n, allowed: effect.allowed as ManaType[], sourceName, ...(effect.sameColor ? { sameColor: true } : {}), ...(effect.persist ? { persist: true } : {}), ...(effect.distinct ? { distinct: true } : {}), ...(effect.restrict ? { restrict: effect.restrict } : {}), ...(effect.restrictMinMv !== undefined ? { restrictMinMv: effect.restrictMinMv } : {}) };
      break;
    }
    case "manaPer": {
      const recipient = effect.who !== undefined ? c.whoOf(effect.who)[0] : effect.player !== undefined ? player(effect.player) : caster;
      if (!recipient) break;
      if (effect.regle) {
        const n = Math.max(0, amountOf(effect.amount));
        if (effect.mana !== "any") ajouterFixe(c, recipient, Array(n).fill(effect.mana as ManaType), effect);
        else if (ability?.color) ajouterFixe(c, recipient, Array(n).fill(ability.color), effect);
        else if (n > 0) demanderMana(c, recipient, n, { allowed: [...ANY_COLORS], sameColor: true }, effect);
        break;
      }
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
    case "manaEngageCeTour": {
      let remplace = effect.remplace;
      if (effect.choisirCouleur && remplace) {
        // Hall of Gemstone : « that player chooses a color ».
        const joueur = c.whoOf("event")[0] ?? caster;
        const par = askReplacementChoice(joueur.id, `${sourceName} : quelle couleur les terrains produisent-ils ce tour ?`, ANY_COLORS.map((m) => ({ id: m, label: formatMana([m]) })), "G") as ManaType;
        remplace = { ...remplace, par };
        log(g, null, `${joueur.name} choisit ${formatMana([par])} pour ${sourceName}.`);
      }
      (g.manaTapEffects ??= []).push({ controllerId: caster.id, ...(effect.effect ? { effect: effect.effect } : {}), ...(remplace ? { remplace } : {}), tour: g.turn.number });
      log(g, null, `Jusqu'à la fin du tour, le mana des permanents engagés change (${sourceName}).`);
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
      if (effect.rider === "copier") {
        const prev = effects[effects.indexOf(effect) - 1];
        if (prev?.type === "mana") for (const m of prev.mana) (caster.manaRiders ??= []).push({ mana: m as ManaType, rider: "copier", sourceId: ability?.sourceId ?? "", sourceName });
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
