import { areTeammates } from "../modes.js";
import { editCardOf, liveCard, editCard } from "../etat-copie.js";
import { attacheInterdite } from "../statics.js";
import { interditPour } from "../interdits-objet.js";
import { blockersOf, type CombatKeyword, creatureStats, hasKeyword, isCreature, protectedFromObject } from "../combat.js";
import { counterLabel } from "../counters.js";
import { depuis, rangsDepuis, type Effect, KEYWORD_HELP, knownKeyword, auraTarget, matchesPermanent } from "../effects.js";
import { dureeAImposer } from "../duree-imposee.js";
import { animerTantQue } from "./tant-que.js";
import { addContinuousEffect, addPtBoost, nextTimestamp, printedTextLines, textBoxOf, withLayerScope } from "../layers.js";
import { emitAttache, emit, noteAttached, CREATURE_TYPE_OPTION, addCounters, addRevealed, announceReveal, faceTypeLine, turnFaceUpByEffect, cardName, trueCardName, currentTypeLine, drawCards, emitUnattached, exchangeRelationHolds, giveControl, sacrificePermanent, grantAbilityText, grantKeywords, log, loseKeywordsUntil, moveCardTo, sacrificeKey, sacrificeOrder, tapCard, untap } from "../reducer.js";
import { CANT_ACTIVATE, CANT_BLOCK_PREFIX, CANT_BLOCK_THIS, DETAINED, OPPONENT_UNTARGETABLE } from "../text.js";
import type { CardInstance, GameState, PlayerId } from "../types.js";
import { askReplacementChoice } from "../replacement.js";
import { NOM_PHASE } from "../sauts.js";
import { nextRandom } from "../rng.js";
import type { EffectContext } from "./context.js";
import { controleVoisin, prendreControle, quandControlePerdu } from "./controle.js";

/**
 * Attache un Équipement ou une Aura à un permanent (ou à un joueur) par un effet (701.3). Rien ne se passe si l'objet ne peut pas légalement y être attaché :
 * un Équipement ne s'attache qu'à une autre créature (301.5c-d), une Aura seulement à ce que dit son « Enchant » (303.4i) ; jamais à un objet dont la protection l'empêche (702.16d).
 */
export function attachByEffect(g: GameState, attachment: CardInstance, host: { kind: "card"; card: CardInstance } | { kind: "player"; id: string }): boolean {
  const typeLine = currentTypeLine(g, attachment);
  if (attachment.zone !== "battlefield") return false;
  const isEquipment = /\bEquipment\b/.test(typeLine);
  const isAura = /\bAura\b/.test(typeLine);
  if (!isEquipment && !isAura) return false;
  if (host.kind === "player") {
    const spec = isAura ? auraTarget(typeLine, g.cardData[attachment.cardId]?.faces?.[attachment.faceIndex]?.oracleText ?? g.cardData[attachment.cardId]?.oracleText ?? "") : null;
    if (!spec?.player || (spec.opponent && areTeammates(g, host.id, attachment.controllerId)) || attachment.attachedPlayer === host.id) return false;
    const before = attachment.attachedTo;
    const a = editCardOf(g, attachment);
    delete a.attachedTo;
    a.attachedPlayer = host.id as typeof a.attachedPlayer;
    emitUnattached(g, a, before);
    a.timestamp = nextTimestamp(g);
    log(g, null, `${cardName(g, a)} est attaché(e) à ${g.players[host.id]!.name}.`);
    return true;
  }
  const target = host.card;
  if (target.zone !== "battlefield" || target.instanceId === attachment.instanceId || attachment.attachedTo === target.instanceId) return false;
  if (isEquipment && !isCreature(g, target)) return false;
  if (!isEquipment) {
    const spec = auraTarget(typeLine, g.cardData[attachment.cardId]?.faces?.[attachment.faceIndex]?.oracleText ?? g.cardData[attachment.cardId]?.oracleText ?? "");
    if (!spec?.permanent || !matchesPermanent(g, target, spec.permanent, attachment.controllerId)) return false;
  }
  if (protectedFromObject(g, target, attachment) || attacheInterdite(g, target, attachment)) return false;
  const before = attachment.attachedTo;
  const a = editCardOf(g, attachment);
  delete a.attachedPlayer;
  a.attachedTo = target.instanceId;
  emitAttache(g, a);
  emitUnattached(g, a, before);
  a.timestamp = nextTimestamp(g);
  log(g, null, `${cardName(g, a)} est attaché(e) à ${cardName(g, target)}.`);
  noteAttached(g, a);
  return true;
}

/** 303.4i : cette Aura (hors du champ de bataille) peut-elle arriver attachée à ce permanent (« Enchant », protection) ? */
export function peutEnchanter(g: GameState, aura: CardInstance, host: CardInstance, controllerId: PlayerId): boolean {
  const data = g.cardData[aura.cardId];
  const spec = auraTarget(currentTypeLine(g, aura), data?.faces?.[aura.faceIndex]?.oracleText ?? data?.oracleText ?? "");
  return !!spec?.permanent && matchesPermanent(g, host, spec.permanent, controllerId) && !protectedFromObject(g, host, aura) && !attacheInterdite(g, host, aura);
}

/** Une Aura qui vient d'arriver s'attache à l'hôte annoncé (vérifié avant par `peutEnchanter`). */
export function enchanter(g: GameState, aura: CardInstance, host: CardInstance): void {
  const a = editCardOf(g, aura);
  a.attachedTo = host.instanceId;
  emitAttache(g, a);
  a.timestamp = nextTimestamp(g);
  log(g, null, `${cardName(g, a)} arrive attachée à ${cardName(g, host)}.`);
}

/** Bonus, capacités accordées, équipement, contrôle, animation, engager et dégager. Retourne faux si l'effet n'est pas de cette famille. */
export function applyModificationsEffect(c: EffectContext, effect: Effect): boolean {
  const { g, destroy, source, effects, targets, legal, caster, x, ability, sourceName, eventPlayer, amountOf, self, card, player, allMatching, state, whoOf, noteObject } = c;
  switch (effect.type) {
    case "noMaxHandSize":
      if (effect.duration === "forever") caster.noMaxHandSizeGame = true;
      else if (effect.duration === "whileControlSource") caster.noMaxHandSizeWhile = [...(caster.noMaxHandSizeWhile ?? []), ability?.sourceId ?? source.instanceId];
      else caster.untilNextTurn = { ...(caster.untilNextTurn ?? {}), noMaxHandSize: true };
      log(g, null, `${caster.name} n'a plus de taille maximale de main${effect.duration === "forever" ? " pour le reste de la partie" : " jusqu'à son prochain tour"}.`);
      break;
    case "spellsUncounterable":
      caster.uncounterableTurn = g.turn.number;
      log(g, null, `Les sorts de ${caster.name} ne peuvent pas être contrés ce tour-ci.`);
      break;
    case "playerHexproof":
      caster.hexproofTurn = g.turn.number;
      log(g, null, `${caster.name} a la défense talismanique jusqu'à la fin du tour.`);
      break;
    case "hexproofFromColors": {
      const names: Record<string, string> = { W: "blanc", U: "bleu", B: "noir", R: "rouge", G: "vert" };
      const en: Record<string, string> = { W: "white", U: "blue", B: "black", R: "red", G: "green" };
      caster.hexproofFrom = { turn: g.turn.number, colors: [...new Set([...(caster.hexproofFrom?.turn === g.turn.number ? caster.hexproofFrom.colors : []), ...effect.colors])] };
      // 611.2c : seulement les permanents qu'il contrôle maintenant.
      for (const id of caster.zones.battlefield) grantKeywords(g, g.cards[id]!, effect.colors.map((c) => `hexproof from ${en[c]}`));
      log(g, null, `${caster.name} et ses permanents ont la défense talismanique contre ${effect.colors.map((c) => names[c]).join(" et ")} jusqu'à la fin du tour.`);
      break;
    }
    case "untapPaying": {
      for (const id of source.choices?.[effects.indexOf(effect)] ?? []) {
        const c = g.cards[id];
        if (!c || c.zone !== "battlefield" || !c.tapped) continue;
        untap(g, c);
        log(g, null, `${cardName(g, liveCard(g, c))} est dégagé(e).`);
      }
      break;
    }
    case "untapChosen": {
      const picked = (source.choices?.[effects.indexOf(effect)] ?? []).map((id) => g.cards[id]).find((x) => x?.zone === "battlefield" && matchesPermanent(g, x, effect.filter, caster.id));
      if (!picked) break;
      untap(g, picked);
      log(g, null, `${caster.name} dégage ${cardName(g, liveCard(g, picked))}.`);
      break;
    }
    case "untapLands": {
      const lands = caster.zones.battlefield
        .map((id) => g.cards[id]!)
        .filter((c) => c.tapped && /\bLand\b/.test(currentTypeLine(g, c)))
        .slice(0, effect.count);
      for (const c of lands) untap(g, c);
      if (lands.length > 0) log(g, null, `${caster.name} dégage ${lands.map((c) => cardName(g, c)).join(", ")}.`);
      break;
    }
    case "grantTriggerAll": {
      const all = allMatching(effect.filter);
      for (const c of all) grantAbilityText(g, c, effect.text);
      if (all.length > 0) log(g, null, `${all.map((c) => cardName(g, c)).join(", ")} gagne(nt) « ${effect.text} » jusqu'à la fin du tour.`);
      break;
    }
    case "grantTrigger": {
      for (const c of effect.each ? rangsDepuis(targets, effect.target).map((i) => card(i)) : [card(effect.target)]) {
        if (!c || c.zone !== "battlefield") continue;
        grantAbilityText(g, c, effect.text, effect.forever ? { type: "forever" } : undefined);
        log(g, null, `${cardName(g, c)} gagne « ${effect.text} »${effect.forever ? "" : " jusqu'à la fin du tour"}.`);
      }
      break;
    }
    case "redirectDamageTo": {
      const c = card(effect.target);
      if (!c || c.zone !== "battlefield") break;
      (g.damageRedirects ??= []).push({ controllerId: caster.id, sourceName, toPlayers: [caster.id], ...(effect.permanents ? { permanentsOf: caster.id } : { creaturesOf: caster.id }), dest: { card: c.instanceId } });
      log(g, null, `${sourceName} : jusqu'à la fin du tour, les blessures destinées à ${caster.name} et à ses ${effect.permanents ? "permanents" : "créatures"} sont infligées à ${cardName(g, c)} à la place.`);
      break;
    }
    case "counterEventTo": {
      const c = card(effect.target);
      if (!c || c.zone !== "battlefield") break;
      for (const [kind, n] of Object.entries(ability?.eventCounters ?? {})) {
        const put = addCounters(g, c, kind, n);
        if (put > 0) log(g, null, `${cardName(g, c)} reçoit ${put} marqueur${put > 1 ? "s" : ""} ${kind}.`);
      }
      break;
    }
    case "grantTriggerSelf": {
      const c = ability ? g.cards[ability.sourceId] : undefined;
      if (!c || c.zone !== "battlefield") break;
      grantAbilityText(g, c, effect.text, effect.duration === "forever" ? { type: "forever" } : undefined);
      log(g, null, `${cardName(g, c)} gagne « ${effect.text} »${effect.duration === "forever" ? "" : " jusqu'à la fin du tour"}.`);
      break;
    }
    case "returnControlAll": {
      for (const c of allMatching({ types: ["creature"], notTypes: [] })) {
        if (c.controllerId !== c.ownerId && !g.players[c.ownerId]?.hasConceded) giveControl(g, c, c.ownerId);
      }
      log(g, null, "Chaque joueur reprend le contrôle des créatures dont il est propriétaire.");
      break;
    }
    case "animate": {
      const couleursDuSort = effect.protectionDesCouleursDuSort ? (Object.values(g.players).flatMap((p) => p.castHistory?.spells ?? []).find((r) => r.cardId === ability?.eventCardId)?.colors ?? []) : [];
      const motsCles = [...effect.keywords, ...couleursDuSort.map((k) => `protection from ${({ W: "white", U: "blue", B: "black", R: "red", G: "green" } as Record<string, string>)[k]!}`)];
      const cards = effect.self ? [self] : effect.event ? [g.cards[ability?.eventCardId ?? ""]] : effect.target !== undefined ? (effect.each ? rangsDepuis(targets, effect.target!).map((i) => card(i)) : [card(effect.target)]) : allMatching(effect.filter!);
      for (let c of cards) {
        if (!c || c.zone !== "battlefield" || c.faceDown) continue;
        const vehicle = /\bVehicle\b/.test(currentTypeLine(g, c));
        const fixed = effect.ptMv ? (c.faceDown ? 0 : (g.cardData[c.cardId]?.manaValue ?? 0)) : effect.ptX ? (effect.ptFrom !== undefined ? amountOf(effect.ptFrom) : x) : undefined;
        const base = fixed !== undefined ? { power: fixed, toughness: fixed } : effect.power !== undefined && !(effect.unlessVehicle && vehicle) ? { power: effect.power, toughness: effect.toughness } : {};
        // Inkmoth Nexus, Scale Up : types, sous-types et couleurs de ce qu'il devient (couches 4 et 5).
        const becomes = {
          ...(effect.types ? { types: effect.types } : {}),
          ...(effect.subtypes ? { subtypes: effect.subtypes } : {}),
          ...(effect.replaceCreatureTypes ? { replaceCreatureTypes: true } : {}),
          ...(effect.colors ? { colors: effect.colors } : {}),
          ...(effect.setTypes ? { setTypes: true } : {}),
          ...(effect.sansSousTypes ? { sansSousTypes: effect.sansSousTypes } : {}),
          ...(effect.loseAbilities ? { loseAbilities: true } : {}),
          ...(effect.name ? { name: effect.name } : {}),
          ...(effect.legendary ? { legendary: true } : {}),
        };
        if (effect.tantQue || dureeAImposer(effect) || effect.duration === "endOfCombat") {
          animerTantQue(g, c, effect, base);
        } else {
          c = editCardOf(g, c);
          const forever = effect.duration === "forever" || c.animated?.forever;
          c.animated = { ...c.animated, ...base, ...becomes, timestamp: nextTimestamp(g), ...(forever ? { forever: true } : {}) };
          // « Until your next turn » (611.2a) : la durée de l'animation la plus récente (une animation pour toujours le reste).
          if (!forever && effect.duration === "untilYourNextTurn") c.animated.untilTurnOf = caster.id;
          else delete c.animated.untilTurnOf;
          if (effect.duration === "forever") {
            if (motsCles.length > 0) addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [c.instanceId], mod: { kind: "keywords", keywords: motsCles.map((k) => k.toLowerCase()) } });
            for (const text of effect.abilities ?? []) grantAbilityText(g, c, text, { type: "forever" });
          } else if (effect.duration === "untilYourNextTurn") {
            grantKeywords(g, c, motsCles, caster.id);
            for (const text of effect.abilities ?? []) grantAbilityText(g, c, text, { type: "untilTurnOf", playerId: caster.id });
          } else {
            grantKeywords(g, c, motsCles);
            for (const text of effect.abilities ?? []) grantAbilityText(g, c, text);
          }
        }
        const stats = base.power !== undefined ? ` ${base.power}/${base.toughness}` : "";
        const colorNames: Record<string, string> = { W: "blanche", U: "bleue", B: "noire", R: "rouge", G: "verte" };
        const what = effect.subtypes || effect.colors
          ? `une créature${effect.types?.includes("Artifact") ? "-artefact" : ""} ${[...(effect.subtypes ?? []), ...(effect.colors ?? []).map((k) => colorNames[k] ?? k)].join(" ")}`
          : effect.types?.includes("Artifact") ? "une créature-artefact" : "une créature";
        log(g, null, `${cardName(g, c)} devient ${what}${stats}${motsCles.length > 0 ? ` avec ${motsCles.map((k) => KEYWORD_HELP[k]?.name.toLowerCase() ?? k).join(" et ")}` : ""}${effect.duration === "forever" ? "" : effect.duration === "untilYourNextTurn" ? ` jusqu'au prochain tour de ${caster.name}` : " jusqu'à la fin du tour"}.`);
      }
      break;
    }
    case "setBasePT": {
      // 611.2c : les objets touchés sont fixés à la résolution ; 608.2h : les valeurs aussi.
      const src = ability ? g.cards[ability.sourceId] : self;
      let power = effect.power !== undefined ? amountOf(effect.power) : 0;
      let toughness = effect.toughness !== undefined ? amountOf(effect.toughness) : 0;
      if (effect.fromSource) {
        if (!src || src.zone !== "battlefield") break;
        ({ power, toughness } = creatureStats(g, src));
      }
      // Mass Diminish : « creatures target player controls » : seulement les permanents de ce joueur (s'il est encore une cible légale).
      const ofPlayer = effect.ofTarget !== undefined ? player(effect.ofTarget) : undefined;
      if (effect.ofTarget !== undefined && !ofPlayer) break;
      if (effect.selfPowerOnly) {
        // 611.2c : la valeur est fixée à la résolution (608.2h) ; seule la force de base change (couche 7b).
        if (!src || src.zone !== "battlefield") break;
        // Eldrazi Mimic : la force et l'endurance de base de la source.
        const both = effect.toughness !== undefined;
        // Gigantoplasm : sans durée écrite, l'effet dure tant que le permanent reste sur le champ de bataille (611.2a).
        const toujours = effect.duration === "forever";
        addContinuousEffect(g, { layer: "7b", duration: { type: toujours ? "forever" : "endOfTurn" }, affected: [src.instanceId], mod: { kind: "basePT", power, ...(both ? { toughness } : {}) } });
        log(g, null, both ? `${cardName(g, src)} a une force et une endurance de base de ${power}/${toughness}${toujours ? "" : " jusqu'à la fin du tour"}.` : `${cardName(g, src)} a une force de base de ${power} jusqu'à la fin du tour.`);
        break;
      }
      const list = (effect.target !== undefined ? [card(effect.target)] : allMatching(effect.filter!)).filter((c): c is CardInstance => !!c && c.zone === "battlefield" && !(effect.exceptSelf && c.instanceId === src?.instanceId) && (!ofPlayer || c.controllerId === ofPlayer.id));
      if (list.length === 0) break;
      const duration = effect.duration === "forever" ? ({ type: "forever" } as const) : effect.duration === "untilYourNextTurn" ? ({ type: "untilTurnOf", playerId: caster.id } as const) : ({ type: "endOfTurn" } as const);
      // Mirror Entity : tous les types de créature (couche 4), pour les mêmes créatures et la même durée.
      if (effect.allCreatureTypes) addContinuousEffect(g, { layer: 4, duration, affected: list.map((c) => c.instanceId), mod: { kind: "addSubtypes", subtypes: [], allCreatureTypes: true } });
      addContinuousEffect(g, { layer: "7b", duration, affected: list.map((c) => c.instanceId), mod: { kind: "basePT", power, ...(effect.forceSeule ? {} : { toughness }) } });
      if (effect.forceSeule) {
        log(g, null, `${list.map((c) => cardName(g, c)).join(", ")} a une force de base de ${power} jusqu'à la fin du tour.`);
        break;
      }
      log(g, null, `${list.map((c) => cardName(g, c)).join(", ")} ${list.length > 1 ? "ont" : "a"} une force et une endurance de base de ${power}/${toughness}${effect.allCreatureTypes ? " et tous les types de créature" : ""}${effect.duration === "forever" ? "" : effect.duration === "untilYourNextTurn" ? ` jusqu'au prochain tour de ${caster.name}` : " jusqu'à la fin du tour"}.`);
      break;
    }
    case "loseAllAbilities": {
      // 613.1f : couche 6 ; l'objet touché est fixé à la résolution (611.2c).
      const deLui = effect.ofTarget !== undefined ? player(effect.ofTarget) : undefined;
      if (effect.ofTarget !== undefined && !deLui) break;
      const list = (effect.filter ? allMatching(effect.filter) : [card(effect.target!)]).filter((c): c is CardInstance => !!c && c.zone === "battlefield" && (!deLui || c.controllerId === deLui.id));
      if (list.length === 0) break;
      addContinuousEffect(g, { layer: 6, duration: effect.duration === "untilYourNextTurn" ? { type: "untilTurnOf", playerId: caster.id } : { type: "endOfTurn" }, affected: list.map((c) => c.instanceId), mod: { kind: "loseAllAbilities" } });
      log(g, null, `${list.map((c) => cardName(g, c)).join(", ")} ${list.length > 1 ? "perdent" : "perd"} toutes ses capacités ${effect.duration === "untilYourNextTurn" ? `jusqu'au prochain tour de ${caster.name}` : effect.duration === "endOfCombat" ? "jusqu'à la fin du combat" : "jusqu'à la fin du tour"}.`);
      break;
    }
    case "doublePt": {
      // 701.10b : la créature gagne +X/+Y (X sa force, Y son endurance) au moment où l'effet se résout ; un groupe est fixé ici (611.2c).
      const one = effect.self ? self : effect.event ? (ability?.eventCardId ? g.cards[ability.eventCardId] : self) : effect.attached ? (self?.attachedTo ? g.cards[self.attachedTo] : undefined) : effect.target !== undefined ? card(effect.target) : undefined;
      const list = (effect.filter ? allMatching(effect.filter).filter((c) => !effect.other || c.instanceId !== self?.instanceId) : [one]).filter((c): c is CardInstance => !!c && c.zone === "battlefield" && isCreature(g, c));
      const gains = list.map((c) => ({ c, ...creatureStats(g, c) }));
      for (const { c, power, toughness } of gains) {
        // Exponential Growth : X doublements successifs de la force = force × (2^X − 1) de plus (701.10c) ; X reste raisonnable (le bonus est un entier).
        const k = effect.timesX ? 2 ** Math.min(Math.max(0, x), 30) - 1 : 1;
        const dp = effect.stat === "toughness" ? 0 : power * k;
        const dt = effect.stat === "power" ? 0 : toughness * k;
        addPtBoost(g, c, dp, dt);
        log(g, null, `${cardName(g, liveCard(g, c))} voit ${effect.stat === "power" ? "sa force doublée" : effect.stat === "toughness" ? "son endurance doublée" : "sa force et son endurance doublées"} (+${dp}/+${dt}) jusqu'à la fin du tour.`);
      }
      break;
    }
    case "switchPT": {
      // Twisted Image, Inside Out : la force et l'endurance sont échangées jusqu'à la fin du tour (couche 7d, 613.4d).
      if (effect.filter) {
        const list = allMatching(effect.filter).filter((c) => c.zone === "battlefield");
        for (const c of list) c.ptSwitches = (c.ptSwitches ?? 0) + 1;
        if (list.length > 0) log(g, null, `La force et l'endurance de ${list.map((c) => cardName(g, c)).join(", ")} sont échangées jusqu'à la fin du tour.`);
        break;
      }
      let c = effect.self ? self : effect.target !== undefined ? card(effect.target) : undefined;
      if (!c || c.zone !== "battlefield") break;
      c = editCardOf(g, c);
      c.ptSwitches = (c.ptSwitches ?? 0) + 1;
      log(g, null, `La force et l'endurance de ${cardName(g, c)} sont échangées jusqu'à la fin du tour.`);
      break;
    }
    case "backupGrant": {
      // 702.165a, 702.165d : seulement une autre créature ; les capacités imprimées sous « Backup N » (pas celles au-dessus, ni le renfort lui-même).
      const c = card(effect.target);
      const src = ability ? g.cards[ability.sourceId] : self;
      if (!c || c.zone !== "battlefield" || !src || c.instanceId === src.instanceId) break;
      const data = g.cardData[src.cardId];
      const lines = (data?.faces?.[src.faceIndex]?.oracleText ?? data?.oracleText ?? "").split("\n").map((l) => l.replace(/\([^)]*\)/g, "").trim()).filter(Boolean);
      const at = lines.findIndex((l) => /^backup \w+$/i.test(l));
      if (at < 0) break;
      const keywords: string[] = [];
      for (const line of lines.slice(at + 1)) {
        if (/^backup \w+$/i.test(line)) continue;
        const parts = line.split(/,\s*/).map((p) => p.trim().toLowerCase());
        if (parts.every(knownKeyword)) keywords.push(...parts);
        else grantAbilityText(g, c, line);
      }
      grantKeywords(g, c, keywords);
      log(g, null, `${cardName(g, c)} gagne jusqu'à la fin du tour les capacités de ${cardName(g, src)} (renfort).`);
      break;
    }
    case "tapAttached": {
      const host = self?.attachedTo ? g.cards[self.attachedTo] : undefined;
      if (host?.zone === "battlefield" && !host.tapped) {
        tapCard(g, host);
        log(g, null, `${cardName(g, host)} s'engage.`);
      }
      break;
    }
    case "untapAttached": {
      const host = self?.attachedTo ? g.cards[self.attachedTo] : undefined;
      if (host?.zone === "battlefield" && host.tapped) {
        untap(g, host);
        log(g, null, `${cardName(g, host)} se dégage.`);
      }
      break;
    }
    case "untapTapChosen": {
      for (const i of effect.targets) {
        const c = card(i);
        if (!c || c.zone !== "battlefield") continue;
        if (c.controllerId === caster.id) {
          if (c.tapped) { untap(g, c); log(g, null, `${cardName(g, c)} se dégage.`); }
        } else if (!c.tapped) {
          tapCard(g, c);
          log(g, null, `${cardName(g, c)} s'engage.`);
        }
      }
      break;
    }
    case "untapTarget": {
      for (const c of effect.each ? rangsDepuis(targets, effect.target).map((i) => card(i)) : [card(effect.target)]) {
        if (c && c.zone === "battlefield" && c.tapped) {
          untap(g, c);
          log(g, null, `${cardName(g, c)} se dégage.`);
        }
      }
      break;
    }
    case "noUntap": {
      // 502.3 : l'effet porte sur la prochaine étape de dégagement du contrôleur actuel ; il est consommé même si le permanent est dégagé.
      const onFilter = typeof effect.on === "object" && "filter" in effect.on ? (effect.on as { filter: Parameters<typeof allMatching>[0]; player?: number; sauf?: "source" }) : undefined;
      const victim = onFilter?.player !== undefined ? player(onFilter.player) : undefined;
      if (onFilter?.player !== undefined && !victim) break;
      const hosts = onFilter ? allMatching(onFilter.filter).filter((h) => (!victim || h.controllerId === victim.id) && !(onFilter.sauf && h.instanceId === self?.instanceId)) : effect.on === "self" ? (self ? [self] : []) : effect.on === "event" ? (ability?.eventCardId && g.cards[ability.eventCardId] ? [g.cards[ability.eventCardId]!] : []) : (effect.on as { each?: boolean }).each ? rangsDepuis(targets, (effect.on as { target: number }).target).map((i) => card(i)) : [card((effect.on as { target: number }).target)];
      const held: string[] = [];
      for (const h of hosts) {
        if (!h || h.zone !== "battlefield") continue;
        if (effect.tap && !h.tapped) tapCard(g, h);
        if (effect.tantQue) {
          addContinuousEffect(g, { layer: 6, duration: { type: "endOfTurn" }, affected: [h.instanceId], mod: { kind: "pasDegager", ...(effect.jamais ? { jamais: true as const } : {}) } });
          held.push(cardName(g, h));
          continue;
        }
        const tenue = editCard(g, h.instanceId);
        if (effect.hold) tenue.untapHold = [...(h.untapHold ?? []), { source: source.instanceId, controllerId: caster.id, mode: effect.hold }];
        else tenue.skipUntap = { player: h.controllerId, steps: (h.skipUntap?.player === h.controllerId ? h.skipUntap.steps : 0) + (effect.steps ?? 1) };
        held.push(cardName(g, h));
      }
      if (held.length > 0) log(g, null, `${held.join(", ")} ne ${held.length > 1 ? "se dégageront" : "se dégagera"} pas ${effect.hold === "control" ? `tant que ${caster.name} contrôle ${sourceName}` : effect.hold === "tapped" ? `tant que ${sourceName} reste engagé` : effect.steps === 2 ? "pendant les deux prochaines étapes de dégagement de son contrôleur" : "pendant la prochaine étape de dégagement de son contrôleur"}.`);
      break;
    }
    case "untapSelf": {
      const c = effect.event && ability?.eventCardId && g.cards[ability.eventCardId] ? g.cards[ability.eventCardId] : self;
      if (c?.zone === "battlefield" && c.tapped) {
        untap(g, c);
        log(g, null, `${cardName(g, c)} se dégage.`);
      }
      break;
    }
    case "tap": {
      for (const c of effect.each ? rangsDepuis(targets, effect.target).map((i) => card(i)) : [card(effect.target)]) {
        if (c && c.zone === "battlefield" && !c.tapped) {
          tapCard(g, c);
          log(g, null, `${cardName(g, c)} s'engage.`);
        }
      }
      break;
    }
    case "tapOrUntap": {
      const c = effect.target === "hote" ? (self?.attachedTo ? g.cards[self.attachedTo] : undefined) : card(effect.target);
      if (!c || c.zone !== "battlefield") break;
      const name = cardName(g, c);
      // Pour le bot et le chrono : dégager son propre permanent engagé, engager celui d'un adversaire, sinon ne rien faire.
      const recommended = c.controllerId === caster.id ? (c.tapped ? "untap" : "none") : c.tapped ? "none" : "tap";
      const choice = askReplacementChoice(caster.id, `${sourceName} : que faire de ${name} ?`, [{ id: "tap", label: "L'engager" }, { id: "untap", label: "Le dégager" }, { id: "none", label: "Ne rien faire" }], recommended);
      if (choice === "tap" && !c.tapped) {
        tapCard(g, c);
        log(g, null, `${cardName(g, c)} s'engage.`);
      } else if (choice === "untap" && c.tapped) {
        untap(g, c);
        log(g, null, `${cardName(g, c)} se dégage.`);
      }
      break;
    }
    case "tapAll":
    case "untapAll": {
      const tapping = effect.type === "tapAll";
      const done: string[] = [];
      // Naya Charm : seulement les permanents du joueur ciblé (rien si la cible est devenue illégale).
      const owner = effect.player !== undefined ? player(effect.player) : undefined;
      if (effect.player !== undefined && !owner) break;
      for (const c of allMatching(effect.filter)) {
        if (owner && c.controllerId !== owner.id) continue;
        if (effect.exceptSelf && c.instanceId === self?.instanceId) continue;
        if (tapping && !c.tapped) {
          tapCard(g, c);
          done.push(cardName(g, c));
        } else if (!tapping && c.tapped) {
          untap(g, c);
          if (!c.tapped) done.push(cardName(g, c));
        }
      }
      if (done.length > 0) log(g, null, `${done.join(", ")} ${done.length > 1 ? (tapping ? "s'engagent" : "se dégagent") : tapping ? "s'engage" : "se dégage"}.`);
      break;
    }
    case "tapSelf":
      if (self?.zone === "battlefield" && !self.tapped) {
        tapCard(g, self);
        log(g, null, `${cardName(g, self)} s'engage.`);
      }
      break;
    case "shareKeywords": {
      // Odric : les mots-clés sont vérifiés à la résolution, puis donnés à toutes les créatures du contrôleur.
      // Lecture seule d'abord (une portée de couches : chaque mot-clé relit toutes les créatures), puis le don.
      const { mine, shared } = withLayerScope(g, () => {
        const mine = caster.zones.battlefield.map((id) => g.cards[id]!).filter((c) => !c.faceDown && isCreature(g, c));
        return { mine, shared: effect.keywords.filter((k) => mine.some((c) => hasKeyword(g, c, (k.charAt(0).toUpperCase() + k.slice(1)) as CombatKeyword))) };
      });
      for (const c of mine) grantKeywords(g, c, shared);
      const label = shared.map((k) => KEYWORD_HELP[k]?.name.toLowerCase() ?? k).join(", ");
      log(g, null, shared.length > 0 ? `Les créatures de ${caster.name} gagnent ${label} jusqu'à la fin du tour.` : `Aucun mot-clé à partager.`);
      break;
    }
    case "pumpBatch": {
      for (const id of ability?.batch ?? []) {
        const c = g.cards[id];
        if (!c || c.zone !== "battlefield") continue;
        if (effect.power || effect.toughness) addPtBoost(g, c, effect.power, effect.toughness);
        if (effect.keywords.length) grantKeywords(g, c, effect.keywords);
        log(g, null, `${cardName(g, c)} gagne ${effect.keywords.map((k) => KEYWORD_HELP[k]?.name.toLowerCase() ?? k).join(" et ")} jusqu'à la fin du tour.`);
      }
      break;
    }
    case "pumpEvent":
    case "pumpAttached":
    case "pumpSelf": {
      // My Followers Ascend : juste après `counterChoose`, « it » est la créature qui vient de recevoir les marqueurs.
      const chosenJustBefore = effect.type === "pumpEvent" && effects[effects.indexOf(effect) - 1]?.type === "counterChoose" ? (state.lastObjectsEffect === state.current - 1 ? state.lastObjects[0] : null) : undefined;
      // L'hôte de l'Aura ou de l'Équipement ; sacrifié pour le coût (Briar Shield), celui qu'il avait (608.2h).
      const porteur = effect.type === "pumpAttached" ? (self ?? g.cards[ability?.sourceId ?? source.instanceId]) : undefined;
      const hote = porteur?.zone === "battlefield" ? porteur.attachedTo : porteur?.lastKnown?.attachedTo;
      const pumped = effect.type === "pumpAttached" ? (hote ? g.cards[hote] : undefined) : effect.type === "pumpSelf" ? (ability ? g.cards[ability.sourceId] : undefined) : chosenJustBefore !== undefined ? (chosenJustBefore ? g.cards[chosenJustBefore] : undefined) : ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (!pumped || pumped.zone !== "battlefield") break;
      // « for each … », « where X is … » : la quantité est lue à la résolution.
      let xv = effect.x ? amountOf(effect.x.amount) : 0;
      // Sigil of Valor : « it gets +1/+1 … for each other creature you control » : « other » se rapporte à la créature de l'événement,
      // pas à la source de la capacité (l'Équipement) : la créature qui reçoit le bonus ne se compte pas.
      const counted = effect.type === "pumpEvent" && effect.x && typeof effect.x.amount === "object" && "q" in effect.x.amount ? (effect.x.amount.q as { count?: { kind?: string; filter?: { types?: string[]; whose?: string; others?: boolean } } }).count : undefined;
      const f = counted?.kind === "permanents" ? counted.filter : undefined;
      // Seulement le cas simple « each other creature you control » (aucun autre critère à vérifier sur la créature qui reçoit le bonus).
      if (f?.others && f.whose === "you" && f.types?.length === 1 && f.types[0] === "creature" && Object.keys(f).every((k) => ["types", "whose", "others", "notTypes"].includes(k)) && ability && pumped.instanceId !== ability.sourceId && pumped.controllerId === caster.id && isCreature(g, pumped)) xv = Math.max(0, xv - 1);
      const dPower = effect.power + (effect.x?.power ? xv : 0);
      const dToughness = effect.toughness + (effect.x?.toughness ? (effect.x.toughnessOpposite ? -xv : xv) : 0);
      addPtBoost(g, pumped, dPower, dToughness);
      const keywords = effect.chooseKeyword
        ? [askReplacementChoice(caster.id, `${sourceName} : choisis une capacité`, effect.chooseKeyword.map((k) => ({ id: k, label: KEYWORD_HELP[k]?.name ?? k })), effect.chooseKeyword[0]!)]
        : effect.keywords;
      if (keywords?.length) grantKeywords(g, pumped, keywords, undefined, undefined, effect.duration === "endOfCombat");
      if (effect.lose?.length) loseKeywordsUntil(g, pumped, effect.lose);
      const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
      const parts = [...(dPower || dToughness ? [`${sign(dPower)}/${sign(dToughness)}`] : []), ...(keywords ?? []).map((k) => KEYWORD_HELP[k]?.name.toLowerCase() ?? k)];
      const lost = (effect.lose ?? []).map((k) => KEYWORD_HELP[k]?.name.toLowerCase() ?? k);
      log(g, null, `${cardName(g, liveCard(g, pumped))} ${parts.length > 0 ? `gagne ${parts.join(" et ")}` : ""}${parts.length > 0 && lost.length > 0 ? " et " : ""}${lost.length > 0 ? `perd ${lost.join(" et ")}` : ""} jusqu'à la fin du ${effect.duration === "endOfCombat" ? "combat" : "tour"}.`);
      break;
    }
    case "rampage": {
      // 702.23a : compté à la résolution (les bloqueurs restés sur le champ de bataille).
      const src = ability ? g.cards[ability.sourceId] : undefined;
      if (!src || src.zone !== "battlefield" || !g.combat) break;
      const blockers = blockersOf(g.combat, src.instanceId).filter((b) => g.cards[b]?.zone === "battlefield").length;
      const k = Math.max(0, blockers - 1) * effect.n;
      if (k === 0) break;
      addPtBoost(g, src, k, k);
      log(g, null, `${cardName(g, src)} gagne +${k}/+${k} jusqu'à la fin du tour (rampage).`);
      break;
    }
    case "becomeRenowned": {
      const src = ability ? g.cards[ability.sourceId] : undefined;
      if (!src || src.zone !== "battlefield") break;
      const wasRenowned = !!src.renowned;
      src.renowned = true;
      log(g, null, `${cardName(g, src)} devient renommé(e).`);
      if (!wasRenowned) emit(g, { type: "renowned", cardId: src.instanceId });
      break;
    }
    case "moveCounterToEvent": {
      const src = ability ? g.cards[ability.sourceId] : undefined;
      const to = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (!src || !to || src.zone !== "battlefield" || to.zone !== "battlefield" || (src.counters[effect.kind] ?? 0) < 1) break;
      src.counters[effect.kind] = (src.counters[effect.kind] ?? 0) - 1;
      if (!src.counters[effect.kind]) delete src.counters[effect.kind];
      addCounters(g, to, effect.kind, 1);
      log(g, null, `${cardName(g, liveCard(g, src))} déplace un marqueur ${counterLabel(effect.kind)} sur ${cardName(g, liveCard(g, to))}${effect.kind === "+1/+1" ? " (greffe)" : ""}.`);
      break;
    }
    case "pumpTarget": {
      // Desperate Stand : « any number of target creatures each get … » : chaque cible encore légale à partir de `target`.
      const pumped = effect.each ? rangsDepuis(targets, effect.target).map((i) => card(i)) : [card(effect.target)];
      // Bast, Storm : « +X/+X, where X is … », lu maintenant (une seule fois pour toutes les cibles).
      const x = effect.x ? amountOf(effect.x.amount) : 0;
      const choisis = effect.chooseKeyword && pumped.some((c) => c?.zone === "battlefield")
        ? [askReplacementChoice(caster.id, `${sourceName} : choisis une capacité`, effect.chooseKeyword.map((k) => ({ id: k, label: KEYWORD_HELP[k]?.name ?? k })), effect.chooseKeyword[0]!)]
        : [];
      for (const c of pumped) {
        if (!c || c.zone !== "battlefield") continue;
        const power = effect.doubler ? creatureStats(g, c).power : effect.power + (effect.x?.power ? x : 0);
        const toughness = effect.toughness + (effect.x?.toughness ? (effect.x.toughnessOpposite ? -x : x) : 0);
        if (power || toughness) {
          addPtBoost(g, c, power, toughness);
        }
        // Giver of Runes : le contrôleur choisit à la résolution (608.2d) la couleur dont la créature est protégée, ou « incolore ».
        if (effect.protectionChoice) {
          const options = [{ id: "protection from colorless", label: "incolore" }, ...Object.entries({ white: "blanc", blue: "bleu", black: "noir", red: "rouge", green: "vert" }).map(([en, fr]) => ({ id: `protection from ${en}`, label: fr }))];
          const picked = askReplacementChoice(caster.id, `${sourceName} : protection contre quelle couleur ?`, options, options[0]!.id);
          grantKeywords(g, c, [picked]);
          log(g, null, `${cardName(g, c)} gagne la protection contre ${options.find((o) => o.id === picked)?.label ?? picked} jusqu'à la fin du tour.`);
          continue;
        }
        // Vines of Vastwood : « your opponents » désigne les adversaires du lanceur.
        grantKeywords(g, c, [...effect.keywords, ...choisis].map((k) => (k === OPPONENT_UNTARGETABLE ? `${k}${caster.id}` : k === CANT_BLOCK_THIS ? `${CANT_BLOCK_PREFIX}${(ability?.sourceId ?? self?.instanceId ?? "").toLowerCase()}` : interditPour(k, caster.id))), effect.duration === "untilYourNextTurn" ? caster.id : undefined, effect.duration === "whileControlSource" && (ability?.sourceId ?? self?.instanceId) ? { sourceId: (ability?.sourceId ?? self!.instanceId), playerId: caster.id } : undefined, effect.duration === "endOfCombat");
        if (effect.lose?.length) loseKeywordsUntil(g, c, effect.lose, effect.duration === "untilYourNextTurn" ? caster.id : undefined);
        const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
        const parts = [
          ...(power || toughness || effect.x ? [`${sign(power)}/${sign(toughness)}`] : []),
          ...[...effect.keywords, ...choisis].map((k) => (k === OPPONENT_UNTARGETABLE ? `« ne peut pas être la cible des sorts et capacités des adversaires de ${caster.name} »` : (KEYWORD_HELP[k]?.name.toLowerCase() ?? k))),
        ];
        const lost = (effect.lose ?? []).map((k) => KEYWORD_HELP[k]?.name.toLowerCase() ?? k);
        log(g, null, `${cardName(g, c)} ${parts.length > 0 ? `gagne ${parts.join(" et ")}` : ""}${parts.length > 0 && lost.length > 0 ? " et " : ""}${lost.length > 0 ? `perd ${lost.join(" et ")}` : ""} ${effect.duration === "untilYourNextTurn" ? `jusqu'au prochain tour de ${caster.name}` : "jusqu'à la fin du tour"}.`);
      }
      break;
    }
    case "grantAll": {
      const fromX = effect.xFrom ? amountOf(effect.xFrom) : null;
      let chosenKeywords = effect.keywords;
      // Linvala, Shield of Sea Gate : « Choose hexproof or indestructible » : le choix est fait par le contrôleur, à la résolution.
      if (effect.chooseKeyword) {
        const picked = askReplacementChoice(caster.id, `${sourceName} : choisis une capacité`, effect.chooseKeyword.map((k) => ({ id: k, label: KEYWORD_HELP[k]?.name ?? k })), effect.chooseKeyword[0]!);
        chosenKeywords = [picked];
      }
      // « -X/-X, where X is … » : la quantité lue, en négatif.
      const value = (v: number | "X" | "-X" | undefined) => (fromX !== null && v === "X" ? fromX : fromX !== null && v === "-X" ? -fromX : amountOf(v ?? 0));
      const power = value(effect.power);
      const toughness = value(effect.toughness);
      // Marsh Casualties : « Creatures target player controls … » : seulement les permanents de ce joueur (s'il est encore une cible légale).
      const ofPlayer = effect.ofTarget !== undefined ? player(effect.ofTarget) : undefined;
      if (effect.ofTarget !== undefined && !ofPlayer) break;
      const chez = effect.chez ? whoOf(effect.chez).map((p) => p.id) : undefined;
      const sauf = effect.sauf !== undefined ? targets[effect.sauf] : undefined;
      const sourceDefender = ability ? g.combat?.attackers[ability.sourceId] : undefined;
      const all = allMatching(effect.filter)
        // Martial Impetus : « each other creature » d'un déclencheur de la créature enchantée : autre que la créature de l'événement.
        .filter((c) => !(effect.others && (c.instanceId === ability?.sourceId || (!!ability?.eventCardId && g.cards[ability.sourceId]?.attachedTo === ability.eventCardId && c.instanceId === ability.eventCardId))))
        .filter((c) => !ofPlayer || c.controllerId === ofPlayer.id)
        .filter((c) => (!chez || chez.includes(c.controllerId)) && !(sauf?.kind === "card" && sauf.id === c.instanceId))
        .filter((c) => effect.powerEquals === undefined || creatureStats(g, c).power === amountOf(effect.powerEquals))
        .filter((c) => !effect.sameDefender || (sourceDefender !== undefined && g.combat?.attackers[c.instanceId] === sourceDefender));
      for (const c of all) {
        // « Prevent all damage that would be dealt to those permanents this turn » : le groupe est fixé ici (611.2c).
        noteObject(c.instanceId);
        if (effect.perControllerPoison) {
          // Un -1/-1 par marqueur poison du contrôleur de la créature (chaque contrôleur a son propre compte).
          const n = g.players[c.controllerId]?.poison ?? 0;
          if (n > 0) addPtBoost(g, c, power * n, toughness * n);
        } else if (power || toughness) {
          addPtBoost(g, c, power, toughness);
        }
        grantKeywords(g, c, chosenKeywords.map((k) => interditPour(k, caster.id)), effect.duration === "untilYourNextTurn" ? caster.id : undefined);
        if (effect.lose?.length) loseKeywordsUntil(g, c, effect.lose, effect.duration === "untilYourNextTurn" ? caster.id : undefined);
        if (effect.untap && c.tapped) {
          untap(g, c);
          log(g, null, `${cardName(g, c)} se dégage.`);
        }
      }
      // Faith's Shield : le contrôleur de l'effet a aussi la protection contre la couleur choisie (jusqu'à la fin du tour).
      if (effect.andYou) {
        const letters: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
        const colors = chosenKeywords.flatMap((k) => { const mm = /^protection from (white|blue|black|red|green)$/i.exec(k); return mm ? [letters[mm[1]!.toLowerCase()]!] : []; });
        if (colors.length > 0) {
          caster.protectionFrom = { turn: g.turn.number, colors: [...new Set([...(caster.protectionFrom?.turn === g.turn.number ? caster.protectionFrom.colors : []), ...colors])] };
          log(g, null, `${caster.name} a la protection contre ${colors.join(", ")} jusqu'à la fin du tour.`);
        }
      }
      const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
      const parts = [
        ...(power || toughness ? [effect.perControllerPoison ? `${sign(power)}/${sign(toughness)} par marqueur poison de leur contrôleur` : `${sign(power)}/${sign(toughness)}`] : []),
        ...chosenKeywords.map((k) => KEYWORD_HELP[k]?.name.toLowerCase() ?? k),
      ];
      const noun = effect.filter.types.includes("creature") ? "créatures" : "permanents";
      const what = `${effect.others ? "Les autres" : "Les"} ${noun}${effect.filter.legendary ? " légendaires" : ""}${effect.filter.controller === "you" ? ` de ${caster.name}` : ""}`;
      const lostAll = (effect.lose ?? []).map((k) => KEYWORD_HELP[k]?.name.toLowerCase() ?? k);
      if (lostAll.length > 0) log(g, null, `${what} perdent ${lostAll.join(", ")} ${effect.duration === "untilYourNextTurn" ? `jusqu'au prochain tour de ${caster.name}` : "jusqu'à la fin du tour"}.`);
      if (parts.length > 0) log(g, null, `${what} gagnent ${parts.join(", ")} ${effect.duration === "untilYourNextTurn" ? `jusqu'au prochain tour de ${caster.name}` : "jusqu'à la fin du tour"}.`);
      break;
    }
    case "attachedOfEventTo": {
      // Cass, Hand of Vengeance : chaque objet qui était attaché à la créature morte (dernière information connue), au choix de son contrôleur.
      const host = card(effect.target);
      if (!host || host.zone !== "battlefield") break;
      for (const id of ability?.eventAttachedIds ?? []) {
        const o = g.cards[id];
        if (!o) continue;
        const typeLine = g.cardData[o.cardId]?.faces?.[o.faceIndex]?.typeLine ?? g.cardData[o.cardId]?.typeLine ?? "";
        if (effect.kind === "aura") {
          // Une carte d'Aura de votre cimetière ; elle n'y arrive que si elle peut enchanter la cible (303.4i, 303.4g).
          if (o.zone !== "graveyard" || o.ownerId !== caster.id || !/\bAura\b/.test(typeLine)) continue;
          const spec = auraTarget(typeLine, g.cardData[o.cardId]?.faces?.[o.faceIndex]?.oracleText ?? g.cardData[o.cardId]?.oracleText ?? "");
          if (!spec?.permanent || !matchesPermanent(g, host, spec.permanent, caster.id) || protectedFromObject(g, host, o) || attacheInterdite(g, host, o)) continue;
          const name = cardName(g, o);
          if (askReplacementChoice(caster.id, `${sourceName} : renvoyer ${name} sur le champ de bataille, attachée à ${cardName(g, host)} ?`, [{ id: "oui", label: "Oui" }, { id: "non", label: "Non" }], "oui") !== "oui") continue;
          const back = moveCardTo(g, o.instanceId, "battlefield", "top", { controllerId: caster.id });
          if (back.zone !== "battlefield") continue;
          back.attachedTo = host.instanceId;
          emitAttache(g, back);
          back.timestamp = nextTimestamp(g);
          log(g, null, `${name} revient sur le champ de bataille, attachée à ${cardName(g, host)}.`);
          noteAttached(g, back);
        } else {
          if (o.zone !== "battlefield" || !/\bEquipment\b/.test(typeLine) || o.attachedTo === host.instanceId) continue;
          if (askReplacementChoice(caster.id, `${sourceName} : attacher ${cardName(g, o)} à ${cardName(g, host)} ?`, [{ id: "oui", label: "Oui" }, { id: "non", label: "Non" }], "oui") !== "oui") continue;
          attachByEffect(g, o, { kind: "card", card: host });
        }
      }
      break;
    }
    case "attachEventTo": {
      const equipment = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      const c = card(effect.target);
      if (!c || !equipment || c.zone !== "battlefield" || equipment.zone !== "battlefield") break;
      const eq = editCardOf(g, equipment);
      const before = eq.attachedTo;
      eq.attachedTo = c.instanceId;
      emitAttache(g, eq);
      emitUnattached(g, eq, before);
      eq.timestamp = nextTimestamp(g);
      log(g, null, `${cardName(g, eq)} est attaché(e) à ${cardName(g, c)}.`);
      noteAttached(g, eq);
      break;
    }
    case "attachEvent":
    case "attach": {
      // Arme vivante (702.92a) : « create a 0/0 … Germ creature token, then attach this Equipment to it » : « it » est le jeton créé juste avant.
      const fresh = effect.type === "attachEvent" && state.lastObjectsEffect === state.current - 1 ? state.lastObjects.map((id) => g.cards[id]).find((x) => x && x.zone === "battlefield" && x.instanceId !== self?.instanceId) : undefined;
      const c = effect.type === "attach" ? card(effect.target) : (fresh ?? (ability?.eventCardId ? g.cards[ability.eventCardId] : undefined));
      if (!c || c.zone !== "battlefield" || !self || self.zone !== "battlefield") break;
      // 701.3b : une Aura ne s'attache pas à ce qu'elle ne peut pas enchanter, ni de nouveau à son hôte.
      if (effect.type === "attach" && /\bAura\b/.test(currentTypeLine(g, self))) {
        attachByEffect(g, self, { kind: "card", card: c });
        break;
      }
      const before = self.attachedTo;
      self.attachedTo = c.instanceId;
      emitAttache(g, self);
      emitUnattached(g, self, before);
      self.timestamp = nextTimestamp(g);
      log(g, null, `${cardName(g, self)} est attaché(e) à ${cardName(g, c)}.`);
      noteAttached(g, self);
      break;
    }
    case "unattachSelf": {
      if (!self || self.zone !== "battlefield" || !self.attachedTo) break;
      const before = self.attachedTo;
      delete self.attachedTo;
      emitUnattached(g, self, before);
      self.timestamp = nextTimestamp(g);
      log(g, null, `${cardName(g, self)} se détache et redevient une créature.`);
      break;
    }
    case "attachTargetToSelf": {
      // 301.5c : un Équipement ne s'attache qu'à une créature ; il change seulement de place s'il n'est pas déjà attaché à la source.
      let e = card(effect.target);
      if (!e || e.zone !== "battlefield" || !self || self.zone !== "battlefield" || !isCreature(g, self) || e.attachedTo === self.instanceId) break;
      const before = e.attachedTo;
      e = editCardOf(g, e);
      e.attachedTo = self.instanceId;
      emitAttache(g, e);
      emitUnattached(g, e, before);
      e.timestamp = nextTimestamp(g);
      log(g, null, `${cardName(g, e)} est attaché(e) à ${cardName(g, self)}.`);
      noteAttached(g, e);
      break;
    }
    case "attachTargetTo": {
      const e = card(effect.target);
      const host = card(effect.to);
      if (e && host && /\bEquipment\b/.test(currentTypeLine(g, e))) attachByEffect(g, e, { kind: "card", card: host });
      break;
    }
    case "attachFoundToChosen": {
      // L'Équipement mis sur le champ de bataille par la recherche juste avant (`lastObjects`).
      const found = effect.soi ? (self?.zone === "battlefield" ? self : undefined) : state.lastObjectsEffect === state.current - 1 ? state.lastObjects.map((id) => g.cards[id]).find((x) => x && x.zone === "battlefield") : undefined;
      const host = g.cards[source.choices?.[effects.indexOf(effect)]?.[0] ?? ""];
      if (found && host && host.controllerId === caster.id) attachByEffect(g, found, { kind: "card", card: host });
      break;
    }
    case "attachAnyNumber": {
      const holder = ability ? g.cards[ability.sourceId] : self;
      const t = effect.to !== undefined ? targets[effect.to] : undefined;
      if (effect.to !== undefined && (!t || !legal[effect.to])) break;
      const dest = effect.toSelf ? (holder && holder.zone === "battlefield" ? ({ kind: "card", card: holder } as const) : undefined) : t?.kind === "player" ? ({ kind: "player", id: t.id } as const) : t && g.cards[t.id] ? ({ kind: "card", card: g.cards[t.id]! } as const) : undefined;
      if (!dest) break;
      for (const id of source.choices?.[effects.indexOf(effect)] ?? []) {
        const a = g.cards[id];
        if (a && a.zone === "battlefield" && a.controllerId === caster.id) attachByEffect(g, a, dest);
      }
      break;
    }
    case "unattachChosenEquipment": {
      const e = g.cards[source.choices?.[effects.indexOf(effect)]?.[0] ?? ""];
      const host = e?.attachedTo ? g.cards[e.attachedTo] : undefined;
      if (!e || e.zone !== "battlefield" || !host || host.zone !== "battlefield" || host.controllerId !== caster.id || !isCreature(g, host)) break;
      const before = e.attachedTo;
      const ed = editCardOf(g, e);
      delete ed.attachedTo;
      emitUnattached(g, ed, before);
      ed.timestamp = nextTimestamp(g);
      log(g, null, `${cardName(g, ed)} est détaché(e) de ${cardName(g, host)}.`);
      tapCard(g, host);
      grantKeywords(g, host, ["Indestructible"]);
      log(g, null, `${cardName(g, host)} est engagé(e) et gagne l'indestructibilité jusqu'à la fin du tour.`);
      break;
    }
    case "attachAllEquipment": {
      const c = card(effect.target);
      if (!c || c.zone !== "battlefield") break;
      const equipment = allMatching({ types: [], notTypes: [], controller: "you", subtype: "Equipment" }).filter((e) => e.instanceId !== c.instanceId);
      for (let e of equipment) {
        const before = e.attachedTo;
        e = editCardOf(g, e);
        e.attachedTo = c.instanceId;
        emitAttache(g, e);
        emitUnattached(g, e, before);
        e.timestamp = nextTimestamp(g);
        noteAttached(g, e);
      }
      if (equipment.length > 0) log(g, null, `${equipment.map((e) => cardName(g, e)).join(", ")} ${equipment.length > 1 ? "sont attachés" : "est attaché"} à ${cardName(g, c)}.`);
      break;
    }
    case "gainControl": {
      if (effect.suivi) state.optionalDone = false;
      const p = effect.player === "event" ? (eventPlayer && !eventPlayer.hasConceded ? eventPlayer : undefined) : player(effect.player);
      if (effect.fromIndex && typeof effect.permanent === "number") {
        // Coveted Falcon : chaque cible encore légale (toujours à toi) passe sous le contrôle du joueur ciblé.
        const from = effect.permanent;
        const list = targets.flatMap((tgt, i) => (depuis(targets, i, from) && legal[i] && tgt.kind === "card" && g.cards[tgt.id]?.zone === "battlefield" ? [g.cards[tgt.id]!] : []));
        let gained = 0;
        for (const c of list) {
          if (!p || c.controllerId !== caster.id) continue;
          giveControl(g, c, p.id);
          if (g.cards[c.instanceId]?.controllerId === p.id) gained++;
        }
        if (effect.drawPer && gained > 0) drawCards(g, caster, gained);
        break;
      }
      const c = effect.permanent === "self" ? (self?.zone === "battlefield" ? self : undefined) : card(effect.permanent);
      if (!c || !p || c.zone !== "battlefield") break;
      // « … you control » : le permanent doit toujours être à toi.
      if (effect.permanent === "self" ? c.controllerId !== caster.id : false) break;
      // Wrong Turn sur une créature que l'adversaire visé contrôle déjà : l'effet de contrôle existe (couche 2) mais rien ne change ; le journal le dit.
      const already = c.controllerId === p.id;
      if (already) log(g, null, `${p.name} contrôle déjà ${cardName(g, c)} : rien ne change.`);
      giveControl(g, c, p.id);
      // Yes Man : « When they do, … » (603.12) : la capacité réflexe suppose que le contrôle a bien changé.
      state.paid = !already && g.cards[c.instanceId]?.controllerId === p.id;
      if (effect.suivi) state.optionalDone = state.paid;
      break;
    }
    case "takeControlChosen": {
      for (const { player: p, seat } of sacrificeOrder(g, effect.who, caster, eventPlayer, targets, legal, source)) {
        for (const id of source.choices?.[sacrificeKey(effects.indexOf(effect), seat)] ?? []) {
          const c = (g.cards[id] && editCard(g, id));
          if (!c || c.zone !== "battlefield" || c.controllerId !== p.id || !isCreature(g, c)) continue;
          giveControl(g, c, caster.id, { type: "endOfTurn" });
          if (!effect.attacking || c.controllerId !== caster.id) continue;
          tapCard(g, c);
          // 506.3 : elle attaque ce joueur sans avoir été déclarée (pas de « Whenever … attacks »).
          if (g.combat && !p.hasConceded) {
            g.combat.attackers[c.instanceId] = p.id;
            log(g, null, `${cardName(g, c)} est engagée et attaque ${p.name}.`);
          }
        }
      }
      break;
    }
    case "chooseRandomPermanent": {
      const pool = allMatching(effect.filter);
      delete state.randomChosen;
      if (pool.length === 0) {
        log(g, null, `${sourceName} : aucun permanent à tirer au hasard.`);
        break;
      }
      const r = nextRandom(g.rngState);
      g.rngState = r.state;
      const pick = pool[Math.floor(r.value * pool.length)]!;
      state.randomChosen = pick.instanceId;
      log(g, null, `${sourceName} : ${cardName(g, pick)} est tiré au hasard.`);
      break;
    }
    case "takeControl":
      prendreControle(c, effect);
      break;
    case "quandControlePerdu":
      quandControlePerdu(c, effect);
      break;
    case "controleVoisin":
      controleVoisin(c, effect);
      break;
    case "commandersFromCommandZone": {
      // Tevesh Szat, Doom of Fools : chaque commandant (de chaque joueur) qui est dans une zone de commandement, dans l'ordre du tour.
      const ids = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.command.filter((id) => g.cards[id]?.isCommander && !g.cards[id]!.ability));
      const moved: string[] = [];
      for (const id of ids) {
        const c = g.cards[id];
        if (!c || c.zone !== "command") continue;
        const entered = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
        if (entered.zone === "battlefield") moved.push(cardName(g, entered));
      }
      if (moved.length > 0) log(g, null, `${caster.name} met ${moved.join(", ")} sur le champ de bataille sous son contrôle (depuis la zone de commandement).`);
      break;
    }
    case "donateSelfGoaded": {
      const c = ability ? g.cards[ability.sourceId] : self;
      const pick = source.choices?.[effects.indexOf(effect)]?.[0];
      const to = pick?.startsWith("joueur:") ? g.players[pick.slice("joueur:".length)] : undefined;
      if (!c || c.zone !== "battlefield" || !to || to.hasConceded) break;
      giveControl(g, c, to.id);
      if (c.controllerId !== to.id) break;
      c.goadedWhile = { by: caster.id, controller: to.id };
      log(g, null, `${to.name} prend le contrôle de ${cardName(g, c)}, provoquée par ${caster.name} tant qu'il la contrôle.`);
      break;
    }
    case "enterFromExileShuffleTurn": {
      g.enterFromExileShuffle = g.turn.number;
      log(g, null, "Jusqu'à la fin du tour, les créatures qui arriveraient depuis l'exil (ou lancées depuis l'exil) sont mélangées dans la bibliothèque de leur propriétaire.");
      break;
    }
    case "addCardTypes": {
      // Liquimetal Torque : couche 4 (613.1d), l'objet touché fixé à la résolution (611.2c).
      const c = card(effect.target);
      if (!c || c.zone !== "battlefield") break;
      addContinuousEffect(g, { layer: 4, duration: effect.duration === "forever" ? { type: "forever" } : { type: "endOfTurn" }, affected: [c.instanceId], mod: { kind: "addCardTypes", types: effect.types } });
      const noms: Record<string, string> = { Artifact: "un artefact", Enchantment: "un enchantement", Land: "un terrain", Creature: "une créature" };
      log(g, null, `${cardName(g, c)} devient ${effect.types.map((t) => noms[t] ?? t).join(" et ")} en plus de ses autres types${effect.duration === "forever" ? "" : " jusqu'à la fin du tour"}.`);
      break;
    }
    case "selfNotCreatureTurn": {
      if (!self || self.zone !== "battlefield") break;
      addContinuousEffect(g, { layer: 4, duration: { type: "endOfTurn" }, affected: [self.instanceId], mod: { kind: "removeCardTypes", types: ["Creature"] } });
      log(g, null, `${cardName(g, self)} n'est pas une créature jusqu'à la fin du tour.`);
      break;
    }
    case "exchangeText": {
      // Exchange of Words (612.5) : les deux zones de texte sont échangées tant que la source reste sur le champ de bataille.
      const a = card(effect.a);
      const b = card(effect.b);
      if (!self || !a || !b || a.zone !== "battlefield" || b.zone !== "battlefield" || a === b) break;
      // 612.5 : chacun reçoit la zone de texte actuelle de l'autre (effets de texte antérieurs compris) et la garde si l'autre part.
      const texts: [string[], string[]] = [textBoxOf(g, b) ?? printedTextLines(g, b), textBoxOf(g, a) ?? printedTextLines(g, a)];
      addContinuousEffect(g, { layer: 3, duration: { type: "sourceOnBattlefield" }, sourceId: self.instanceId, affected: [a.instanceId, b.instanceId], mod: { kind: "exchangeText", pair: [a.instanceId, b.instanceId], texts } });
      log(g, null, `Les zones de texte de ${cardName(g, a)} et de ${cardName(g, b)} sont échangées tant que ${cardName(g, self)} reste sur le champ de bataille.`);
      break;
    }
    case "replaceCreatureType": {
      // New Blood (612.2) : toutes les occurrences du type choisi deviennent le nouveau type, sans limite de durée.
      const t = card(effect.target);
      const chosen = (source.choices?.[effects.indexOf(effect)] ?? [])[0]?.slice(CREATURE_TYPE_OPTION.length);
      if (!t || t.zone !== "battlefield" || !chosen) break;
      addContinuousEffect(g, { layer: 3, duration: { type: "forever" }, affected: [t.instanceId], mod: { kind: "replaceCreatureType", from: chosen, to: effect.to } });
      log(g, null, `${cardName(g, t)} : chaque ${chosen} devient ${effect.to} dans son texte et sa ligne de type.`);
      break;
    }
    case "exchangeControl": {
      const a = card(effect.a);
      const b = card(effect.b);
      if (effect.suivi) state.optionalDone = false;
      if (!a || !b || a.controllerId === b.controllerId) break;
      if (effect.relation && !exchangeRelationHolds(g, a, b, effect.relation)) {
        log(g, null, `L'échange de contrôle n'a pas lieu : les deux permanents ne remplissent plus la condition.`);
        break;
      }
      const [ca, cb] = [a.controllerId, b.controllerId];
      giveControl(g, a, cb);
      giveControl(g, b, ca);
      if (effect.suivi) state.optionalDone = true;
      if (effect.detruireAuras) for (const x of allMatching({ types: [], notTypes: [], subtype: "Aura" })) if (x.attachedTo === a.instanceId || x.attachedTo === b.instanceId) destroy(x);
      break;
    }
    case "exchangeControlSelf": {
      // Gilded Drake (701.12a-b) : échange seulement si la source est encore là et que les deux permanents ont des contrôleurs différents ;
      // sinon « sacrifice ~ » (la source, si on la contrôle encore).
      const me = ability ? g.cards[ability.sourceId] : undefined;
      const other = card(effect.b);
      if (me?.zone === "battlefield" && other?.zone === "battlefield" && me.controllerId !== other.controllerId) {
        const [ca, cb] = [me.controllerId, other.controllerId];
        giveControl(g, editCardOf(g, me), cb);
        giveControl(g, other, ca);
        log(g, null, `${cardName(g, me)} et ${cardName(g, other)} changent de contrôleur.`);
        break;
      }
      if (effect.sacrificeIfNot && me?.zone === "battlefield" && me.controllerId === caster.id) {
        const name = cardName(g, me);
        if (sacrificePermanent(g, editCardOf(g, me))) log(g, null, `Aucun échange : ${caster.name} sacrifie ${name}.`);
      }
      break;
    }
    case "rotateControl": {
      // Aminatou −6 : le choix du sens se fait à la résolution (hors pile) ; gauche = sens du tour (joueur suivant), droite = joueur précédent.
      const dir = askReplacementChoice(caster.id, `${sourceName} : choisis un sens`, [{ id: "left", label: "Gauche (sens du tour)" }, { id: "right", label: "Droite (sens inverse du tour)" }], "left");
      const live = g.turnOrder.filter((id) => !g.players[id]!.hasConceded);
      const step = dir === "left" ? 1 : live.length - 1;
      const all = allMatching(effect.filter).filter((p) => !effect.exceptSelf || p.instanceId !== self?.instanceId);
      // Les nouveaux contrôleurs sont fixés d'après la situation de départ, puis appliqués ensemble.
      const moves = live.flatMap((pid, i) => {
        const from = live[(i + step) % live.length]!;
        return from === pid ? [] : all.filter((p) => p.controllerId === from).map((p) => ({ p, to: pid }));
      });
      for (const { p, to } of moves) giveControl(g, p, to);
      log(g, null, `${caster.name} choisit ${dir === "left" ? "la gauche" : "la droite"} : chaque joueur prend le contrôle des permanents du joueur suivant dans ce sens (${moves.length} permanent(s)).`);
      break;
    }
    case "turnFaceUpChoose": {
      const options = caster.zones.battlefield.filter((id) => g.cards[id]?.faceDown && (!effect.creature || isCreature(g, g.cards[id]!)));
      if (options.length === 0) break;
      const none = "aucun";
      const pick = askReplacementChoice(caster.id, `${sourceName} : retourner face visible un de tes permanents face cachée ?`, [...(effect.optional ? [{ id: none, label: "Aucun" }] : []), ...options.map((id) => ({ id, label: trueCardName(g, g.cards[id]!) }))], effect.optional ? none : options[0]!, true);
      if (pick !== none && g.cards[pick]) turnFaceUpByEffect(g, g.cards[pick]!);
      break;
    }
    case "revealFaceDown": {
      const t = card(effect.target);
      if (!t || t.zone !== "battlefield" || !t.faceDown) break;
      addRevealed(g, t, g.turnOrder);
      announceReveal(g, caster.id, [t.instanceId]);
      const name = cardName(g, t);
      log(g, null, `${caster.name} révèle ${name} (face cachée).`);
      if (!effect.mayTurnUpIfCreature || !/\bCreature\b/.test(faceTypeLine(g, t, 0))) break;
      const answer = askReplacementChoice(caster.id, `${sourceName} : retourner ${name} face visible ?`, [{ id: "oui", label: "Retourner face visible" }, { id: "non", label: "Laisser face cachée" }], "oui");
      if (answer === "oui") turnFaceUpByEffect(g, t);
      break;
    }
    case "skipNextTurn":
      for (const p of whoOf(effect.who)) {
        const n = effect.tours === undefined ? 1 : c.amountOf(effect.tours);
        if (n <= 0) continue;
        p.skipTurns = (p.skipTurns ?? 0) + n;
        log(g, null, `${p.name} passera ${n > 1 ? `ses ${n} prochains tours` : "son prochain tour"}.`);
      }
      break;
    case "sautePhase":
      for (const p of whoOf(effect.who)) {
        (p.sautsPhase ??= []).push({ quoi: effect.quoi, ...(effect.quand === "ceTour" ? { tour: g.turn.number, ...(effect.toutes ? { toutes: true as const } : {}) } : effect.quand ? { tour: "prochain" as const, toutes: true as const } : {}) });
        log(g, null, `${p.name} sautera ${effect.quand === "prochainTour" ? "toutes les phases de combat de son prochain tour" : `sa prochaine ${NOM_PHASE[effect.quoi]}${effect.quand ? " de ce tour" : ""}`}.`);
      }
      break;
    case "skipNextUntap":
      for (const p of whoOf(effect.who)) {
        p.skipUntapSteps = (p.skipUntapSteps ?? 0) + 1;
        log(g, null, `${p.name} passera sa prochaine étape de dégagement.`);
      }
      break;
    case "noActivationsTurn": {
      const t = card(effect.target);
      if (!t || t.zone !== "battlefield") break;
      grantKeywords(g, t, [CANT_ACTIVATE]);
      log(g, null, `Les capacités activées de ${cardName(g, t)} ne peuvent pas être activées ce tour-ci.`);
      break;
    }
    case "detain": {
      const t = card(effect.target);
      if (!t || t.zone !== "battlefield") break;
      grantKeywords(g, t, [DETAINED], caster.id);
      log(g, null, `${caster.name} détient ${cardName(g, t)} jusqu'à son prochain tour.`);
      break;
    }
    default:
      return false;
  }
  return true;
}
