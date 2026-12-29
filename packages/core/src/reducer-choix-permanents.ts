import { resoudreTypes } from "./effects-match.js";
import { counterLabel, playerCounterAmount } from "./counters.js";
import { matchesPermanent, permanentLabel, type Effect } from "./effects.js";
import { cantBeCountered, countersForbiddenOn, proliferateCount } from "./statics.js";
import { parseTypeLine, characteristics } from "./layers.js";
import { isCreature } from "./combat.js";
import { makeEffectContext } from "./spell-exec/context.js";
import { CREATURE_TYPE_OPTION, WORD_OPTION, creatureTypesInGame, distributeKey, keepKey } from "./reducer-effets.js";
import { currentTypeLine } from "./reducer-mana.js";
import { cardName, drawFirstCount, log } from "./reducer-divers.js";
import { PROLIFERATE_PLAYER, retargetSlotsToSelf } from "./reducer-cibles.js";
import { payMana } from "./reducer-pile.js";
import { type ContexteChoix } from "./reducer-choix-cartes.js";

/**
 * Étape de `startCardChoice` (reducer-choix-cartes.ts) : contresorts « à moins que », un permanent par joueur, types, cibles, proliférer, sacrifices, dégagements, parité, sens d'attaque.
 * Rend true si un choix est demandé (la résolution attend), false pour passer à l'effet suivant, undefined pour l'étape suivante.
 */
export function choixPermanents(c: ContexteChoix, effect: Effect, index: number): boolean | undefined {
  const { g, card, effects, targets, legal, controller } = c;
  // 608.2d : « you may pay {1}{G} [if ~ is attached to a creature you control] » (Springheart Nantuko) : le contrôleur répond et paie pendant la résolution.
  if (effect.type === "mayPayMana") {
    if (card.choices?.[index]) return false;
    const sourceId = card.ability?.sourceId ?? card.instanceId;
    const self = g.cards[sourceId];
    const host = self?.zone === "battlefield" && self.attachedTo ? g.cards[self.attachedTo] : undefined;
    if (effect.ifAttached && !(host && host.zone === "battlefield" && matchesPermanent(g, host, effect.ifAttached, controller.id))) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options: [card.instanceId], min: 0, max: 1, label: `Payer ${effect.cost} (${card.ability?.sourceName ?? cardName(g, card)}) ?`, playerId: controller.id, confirm: true, payMana: effect.cost };
    log(g, null, `${controller.name} peut payer ${effect.cost} (${card.ability?.sourceName ?? cardName(g, card)}).`);
    return true;
  }
  // Magnetic Mountain : le joueur dont c'est l'entretien choisit parmi ses créatures engagées et paie le coût de chacune (118.1, 608.2d).
  if (effect.type === "untapPaying") {
    const chooser = g.players[g.turn.activePlayerId]!;
    const options = chooser.zones.battlefield.filter((id) => g.cards[id]!.tapped && matchesPermanent(g, g.cards[id]!, { ...effect.filter, controller: undefined }, chooser.id));
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: 0, max: options.length, label: `Choisis les créatures engagées à dégager (${effect.cost} chacune)`, playerId: chooser.id, payManaPer: effect.cost };
    return true;
  }
  // Malevolent Hermit : « counter target spell unless its controller pays {3} » : son contrôleur répond (et paie) avant la résolution.
  if (effect.type === "counter" && effect.unless) {
    const t = legal[effect.target] && targets[effect.target]?.kind === "card" ? g.cards[(targets[effect.target] as { id: string }).id] : undefined;
    // Bring the Ending (Corrupted) : le contrôleur du sort a assez de marqueurs, le sort est contrecarré sans paiement possible.
    const noPay = !!t && !!effect.noPayIf && playerCounterAmount(g.players[t.controllerId]!, effect.noPayIf.counter) >= effect.noPayIf.atLeast;
    if (t && t.zone === "stack" && !t.ability && !cantBeCountered(g, t) && !noPay) {
      // Montant variable (Oppressive Will, Spell Rupture) : lu maintenant, à la résolution ; un montant nul se paie sans rien dépenser.
      let cost = effect.unless.mana ?? "";
      if (effect.unless.manaPer) {
        const n = Math.max(0, makeEffectContext(g, card, effects, targets, legal).amountOf(effect.unless.manaPer.amount)) * effect.unless.manaPer.each;
        const base = /^\{(\d+)\}$/.exec(cost);
        cost = base ? `{${parseInt(base[1]!, 10) + n}}` : n > 0 ? `${cost}{${n}}` : cost;
      }
      if (!cost || cost === "{0}") {
        card.choices = { ...(card.choices ?? {}), [index]: [card.instanceId] };
        return false;
      }
      card.cardChoice = {
        index,
        options: [card.instanceId],
        min: 0,
        max: 1,
        label: `Payer ${cost} pour que ${cardName(g, t)} ne soit pas contré(e) ?`,
        playerId: t.controllerId,
        confirm: true,
        payMana: cost,
      };
      log(g, null, `${g.players[t.controllerId]!.name} peut payer ${cost} pour éviter que ${cardName(g, t)} soit contré(e).`);
      return true;
    }
  }
  // The Eternal Wanderer −4 : une créature par joueur, choisie par le contrôleur de la capacité.
  if (effect.type === "keepOnePerPlayer") {
    const types = effect.types ?? ["creature"];
    // Un même permanent peut être choisi pour plusieurs types (Tragic Arrogance : une créature-artefact peut être l'artefact et la créature).
    for (const [ti, type] of types.entries()) {
      const key = keepKey(index, ti);
      if (card.choices?.[key]) {
        continue;
      }
      const options = g.turnOrder
        .map((id) => g.players[id]!)
        .filter((p) => !p.hasConceded)
        .flatMap((p) => p.zones.battlefield)
        .filter((id) => (type === "creature" ? isCreature(g, g.cards[id]!) : new RegExp(`\\b${type}\\b`, "i").test(currentTypeLine(g, g.cards[id]!))));
      const owners = new Set(options.map((id) => g.cards[id]!.controllerId));
      if (options.length === owners.size) {
        card.choices = { ...(card.choices ?? {}), [key]: options };
        continue;
      }
      const noun = { artifact: "artefact", creature: "créature", enchantment: "enchantement", planeswalker: "planeswalker" }[type] ?? type;
      card.cardChoice = { index: key, options, min: owners.size, max: owners.size, label: `Choisis un(e) ${noun} par joueur${effect.allNonland ? " (les autres permanents non-terrain seront sacrifiés)" : " (les autres seront sacrifiées)"}`, perPlayer: true };
      log(g, null, `${controller.name} choisit un(e) ${noun} par joueur pour ${cardName(g, card)}.`);
      return true;
    }
    return false;
  }
  // New Blood : le type de créature à remplacer se choisit à la résolution (612.2) ; les types sont proposés sous « type:<Nom> ».
  if (effect.type === "replaceCreatureType") {
    const t = legal[effect.target] && targets[effect.target]?.kind === "card" ? g.cards[(targets[effect.target] as { id: string }).id] : undefined;
    if (!t || t.zone !== "battlefield") {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    const options = creatureTypesInGame(g).map((name) => `${CREATURE_TYPE_OPTION}${name}`);
    card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis le type de créature à remplacer par ${effect.to} sur ${cardName(g, t)}`, playerId: controller.id };
    log(g, null, `${controller.name} choisit le type de créature à remplacer pour ${cardName(g, card)}.`);
    return true;
  }
  // Spellskite (115.7c) : si plusieurs cibles peuvent devenir la source, son contrôleur choisit laquelle change (parmi les cartes ciblées).
  if (effect.type === "changeTargets" && effect.toSelf) {
    const spell = legal[effect.target] && targets[effect.target]?.kind === "card" ? g.cards[(targets[effect.target] as { id: string }).id] : undefined;
    const self = card.ability ? g.cards[card.ability.sourceId] : card;
    const slots = spell && spell.zone === "stack" && self ? retargetSlotsToSelf(g, spell, self) : [];
    const options = [...new Set(slots.flatMap((k) => (spell!.targets![k]!.kind === "card" ? [spell!.targets![k]!.id] : [])))];
    if (options.length <= 1) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis la cible de ${cardName(g, spell!)} qui devient ${cardName(g, self!)}`, playerId: controller.id };
    log(g, null, `${controller.name} choisit la cible à changer pour ${cardName(g, card)}.`);
    return true;
  }
  // Ripples of Potential : parmi les permanents à soi qui prolifèrent (choisis juste avant), ceux qui seront mis hors phase.
  if (effect.type === "phaseOutProliferated") {
    // Tekuthal : plusieurs proliférations, un choix chacune (`distributeKey`) : tous les permanents choisis au moins une fois.
    const proliferated = [...new Set([...(card.choices?.[index - 1] ?? []), ...Array.from({ length: 99 }, (_, k) => card.choices?.[distributeKey(index - 1, k)] ?? []).flat()])];
    const options = proliferated.filter((id) => {
      const c = g.cards[id];
      return !!c && c.zone === "battlefield" && c.controllerId === controller.id && !countersForbiddenOn(g, c) && Object.values(c.counters).some((n) => n > 0);
    });
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: 0, max: options.length, label: "Choisis les permanents qui ont reçu un marqueur et qui sortent de phase (autant que tu veux)", playerId: controller.id };
    return true;
  }
  // Prolifération : les permanents et les joueurs qui ont au moins un marqueur (les joueurs sont proposés sous « joueur:<id> »).
  if (effect.type === "proliferate") {
    // Les marqueurs que les effets précédents du même sort ou de la même capacité posent avant la prolifération comptent déjà (Courage in Crisis).
    const gaining = new Set<string>();
    for (const earlier of card.pause ? [] : effects.slice(0, index)) {
      if (earlier.type === "counterTarget" && earlier.count > 0 && legal[earlier.target] && targets[earlier.target]?.kind === "card") gaining.add((targets[earlier.target] as { id: string }).id);
      if (earlier.type === "counterAll" && (typeof earlier.count !== "number" || earlier.count > 0)) {
        for (const id of g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield)) if (matchesPermanent(g, g.cards[id]!, earlier.filter, controller.id)) gaining.add(id);
      }
      if (earlier.type === "counterSelf" && earlier.count > 0 && card.ability?.sourceId) gaining.add(card.ability.sourceId);
    }
    const hasCounter = (id: string) => g.cards[id]?.zone === "battlefield" && (gaining.has(id) || Object.values(g.cards[id]!.counters).some((n) => n > 0));
    const options = [
      ...g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).filter(hasCounter),
      ...g.turnOrder
        .map((id) => g.players[id]!)
        .filter((p) => !p.hasConceded && (p.poison > 0 || Object.values(p.counters).some((n) => n > 0)))
        .map((p) => `${PROLIFERATE_PLAYER}${p.id}`),
    ];
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    // Expansion Algorithm : « Proliferate X times » : un choix par prolifération (les marqueurs ajoutés par les premières ne créent pas de nouvelle option).
    // Tromell : « Proliferate X times, where X is the number of nontoken creatures you control that entered this turn » (décompte de permanents).
    // Tekuthal (614.1a) : chaque prolifération en devient deux.
    const rounds = proliferateCount(g, controller.id, effect.times !== undefined ? Math.max(0, Math.min(99, drawFirstCount(g, controller, effect.times, card))) : 1);
    if (effect.times !== undefined || rounds !== 1) {
      const n = rounds;
      const j = Array.from({ length: n }, (_, k) => k).find((k) => !card.choices?.[distributeKey(index, k)]);
      if (j === undefined) return false;
      card.cardChoice = { index: distributeKey(index, j), options, min: 0, max: options.length, label: `Prolifération ${j + 1} sur ${n} : choisis les permanents et les joueurs qui reçoivent un marqueur de plus de chaque type déjà présent`, proliferate: true };
      return true;
    }
    card.cardChoice = { index, options, min: 0, max: options.length, label: "Prolifération : choisis les permanents et les joueurs qui reçoivent un marqueur de plus de chaque type déjà présent", proliferate: true };
    log(g, null, `${controller.name} choisit quoi prolifèrer.`);
    return true;
  }
  // Sacrifice obligatoire (« sacrifice another artifact ») : le contrôleur choisit dans la fenêtre commune.
  if (effect.type === "sacrifice" && !card.ability?.choice) {
    const sourceId = card.ability?.sourceId;
    const filtre = resoudreTypes(g, effect.filter, card);
    const options = controller.zones.battlefield.filter(
      (id) => matchesPermanent(g, g.cards[id]!, filtre, controller.id) && !(effect.another && id === sourceId),
    );
    if (options.length <= 1) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis un(e) ${permanentLabel(effect.filter)} à sacrifier` };
    log(g, null, `${controller.name} choisit quoi sacrifier pour ${cardName(g, card)}.`);
    return true;
  }
  // Spirit-Sister's Call : un permanent qui partage un type de carte avec la carte visée (facultatif).
  if (effect.type === "sacrificeSharedReturn") {
    const chosen = g.cards[targets[effect.target]?.id ?? ""];
    const types = chosen?.zone === "graveyard" ? parseTypeLine(g.cardData[chosen.cardId]?.typeLine.split(" // ")[0] ?? "").types : [];
    const options = types.length > 0 ? controller.zones.battlefield.filter((id) => characteristics(g, g.cards[id]!).types.some((t) => types.includes(t))) : [];
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux sacrifier un permanent qui partage un type de carte avec ${cardName(g, chosen!)} (il reviendra sur le champ de bataille)` };
    return true;
  }
  // Teyo, Geometric Tactician : gauche ou droite.
  // Zimone's Hypothesis : impair ou pair.
  if (effect.type === "chooseParity") {
    card.cardChoice = { index, options: [`${WORD_OPTION}Impair`, `${WORD_OPTION}Pair`], min: 1, max: 1, label: "Choisis impair ou pair (zéro est pair) : les créatures dont la force a cette parité retournent en main" };
    return true;
  }
  // « Put a +1/+1 counter on a creature » : le permanent est choisi à la résolution (sans ciblage).
  if (effect.type === "counterChosen") {
    const options = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield).filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, controller.id));
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: effect.optional ? 0 : 1, max: 1, label: `${effect.optional ? "Tu peux choisir" : "Choisis"} un(e) ${permanentLabel(effect.filter)} qui reçoit un marqueur ${effect.kind}` };
    return true;
  }
  // White Plume Adventurer : « Untap a creature you control » : la créature est choisie à la résolution (sans ciblage).
  if (effect.type === "untapChosen") {
    const options = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield).filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, controller.id));
    if (options.length <= 1) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis un(e) ${permanentLabel(effect.filter)} à dégager` };
    return true;
  }
  // Ardenn : « you may attach any number of Auras and Equipment you control to target permanent or player » : les objets attachés sont choisis à la résolution.
  if (effect.type === "attachAnyNumber") {
    const sortes = new RegExp(`\\b(?:${(effect.kinds ?? ["Aura", "Equipment"]).join("|")})\\b`);
    const options = controller.zones.battlefield.filter((id) => sortes.test(currentTypeLine(g, g.cards[id]!)) && id !== (card.ability?.sourceId ?? card.instanceId));
    if (options.length === 0 || (effect.to !== undefined && !legal[effect.to])) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: 0, max: options.length, label: "Choisis les Auras et Équipements à attacher (tu peux n'en choisir aucun)" };
    return true;
  }
  // Stonehewer Giant : la créature à qui attacher l'Équipement trouvé est choisie à la résolution.
  if (effect.type === "attachFoundToChosen") {
    const options = controller.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
    if (options.length <= 1) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis la créature à laquelle attacher ${effect.soi ? "l'Équipement" : "l'Équipement trouvé"}` };
    return true;
  }
  // Akiri : « You may unattach an Equipment from a creature you control » (sans ciblage).
  if (effect.type === "unattachChosenEquipment") {
    const options = controller.zones.battlefield.filter((id) => {
      const e = g.cards[id]!;
      const host = e.attachedTo ? g.cards[e.attachedTo] : undefined;
      return /\bEquipment\b/.test(currentTypeLine(g, e)) && !!host && host.zone === "battlefield" && host.controllerId === controller.id && isCreature(g, host);
    });
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: 0, max: 1, label: "Détacher un Équipement d'une créature que tu contrôles ? (facultatif)" };
    return true;
  }
  if (effect.type === "chooseAttackDirection") {
    card.cardChoice = { index, options: [`${WORD_OPTION}Gauche`, `${WORD_OPTION}Droite`], min: 1, max: 1, label: "Choisis une direction : gauche (le joueur suivant dans l'ordre du tour) ou droite" };
    return true;
  }
  // Leori : le type de planeswalker (parmi ceux des cartes de la partie).
  if (effect.type === "delayedCopyTriggers" && effect.chooseType) {
    const types = [...new Set(Object.values(g.cardData).filter((d) => /\bPlaneswalker\b/.test(d.typeLine)).flatMap((d) => (d.typeLine.split("—")[1] ?? "").trim().split(/\s+/).filter(Boolean)))].sort();
    if (types.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options: types.map((t) => `${WORD_OPTION}${t}`), min: 1, max: 1, label: "Choisis un type de planeswalker" };
    return true;
  }
  // Chandra, Legacy of Fire : les permanents (avec ce marqueur) dont on retire un marqueur, autant qu'on veut.
  if (effect.type === "removeCounterEach") {
    const options = controller.zones.battlefield.filter((id) => (g.cards[id]!.counters[effect.kind] ?? 0) > 0 && matchesPermanent(g, g.cards[id]!, { ...effect.filter, controller: "you" }, controller.id));
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: 0, max: options.length, label: `Choisis les permanents dont retirer un marqueur ${counterLabel(effect.kind)}` };
    return true;
  }
  // Scroll Rack : les cartes de la main à exiler face cachée (autant qu'on veut, dans l'ordre où elles reviendront sur la bibliothèque).
  if (effect.type === "handSwapTop") {
    const options = [...controller.zones.hand].filter((id) => id !== card.instanceId);
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: 0, max: options.length, label: "Choisis les cartes de ta main à exiler face cachée (la première choisie reviendra au-dessus de ta bibliothèque) ; tu en prends autant du dessus de ta bibliothèque" };
    return true;
  }
  // Valakut Awakening : les cartes de la main à mettre au-dessous de la bibliothèque (autant qu'on veut, dans l'ordre choisi).
  if (effect.type === "handToBottomDraw") {
    const options = [...controller.zones.hand].filter((id) => id !== card.instanceId);
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: 0, max: options.length, label: "Choisis les cartes de ta main à mettre au-dessous de ta bibliothèque (dans cet ordre) ; tu pioches ensuite autant de cartes plus une" };
    return true;
  }
  // Heart-Shaped Herb : la créature à sacrifier (facultatif).
  if (effect.type === "sacrificeReturn") {
    const options = controller.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: 0, max: 1, label: "Tu peux sacrifier une créature (elle reviendra avec des marqueurs +1/+1)" };
    return true;
  }
  return undefined;
}
