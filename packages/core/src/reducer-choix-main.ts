import { joueurDeLEvenement } from "./joueur-evenement.js";
import { ligneHorsChamp } from "./layers.js";
import { counterLabel } from "./counters.js";
import { matchesPermanent, matchesCardInHand, resoudreTypes, permanentLabel, type Effect, typeLineMatches } from "./effects.js";
import { manaValueOfCost } from "./triggers.js";
import { fouillable, staticConditionHolds, suspendInfo, typeLineHasCreatureType, sharesCreatureType } from "./statics.js";
import { creatureStats, isCreature } from "./combat.js";
import { TYPE_FR } from "./reducer-effets.js";
import { faceTypeLine } from "./reducer-mana.js";
import { cardName, drawCards, drawFirstCount, log, plural } from "./reducer-divers.js";
import { addRevealed, announceReveal } from "./reducer-instances.js";
import { moveCardTo } from "./reducer-zones.js";
import { lifeLocked } from "./reducer-permanents.js";
import { RE_SUFFIXE_QUE_TU_CONTROLES } from "./motifs-phrases.js";
import { type ContexteChoix } from "./reducer-choix-cartes.js";

/**
 * Étape de `startCardChoice` (reducer-choix-cartes.ts) : cartes de la main ou du cimetière : défausser, remettre, lancer ou mettre en jeu gratuitement, renvoyer, répartir.
 * Rend true si un choix est demandé (la résolution attend), false pour passer à l'effet suivant, undefined pour l'étape suivante.
 */
export function choixMain(c: ContexteChoix, effect: Effect, index: number): boolean | undefined {
  const { g, card, effects, targets, legal, controller } = c;
  // Greater Good : « discard three cards » (choisies dans la main).
  if (effect.type === "discardChoose") {
    // Hordewing Skaab : « discard that many cards » (le nombre d'adversaires blessés, `eventAmount`).
    const written = effect.countEvent ? Math.max(0, card.ability?.eventAmount ?? 0) : effect.countAmount !== undefined ? Math.max(0, drawFirstCount(g, controller, effect.countAmount, card)) : effect.count;
    if (effect.drawFirst !== undefined && !card.drewFirst) {
      const drawn = () => (controller.drawsThisTurn?.turn === g.turn.number ? controller.drawsThisTurn.count : 0);
      const before = drawn();
      drawCards(g, controller, drawFirstCount(g, controller, effect.drawFirst, card));
      card.drewFirst = true;
      if (effect.countDrawn) card.drewCount = drawn() - before;
    }
    const count = effect.countDrawn ? (card.drewCount ?? 0) : written;
    if (effect.unlessCostNonbasicLand && card.ability?.sacrificedNonbasicLandType) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    if (effect.unlessCond && staticConditionHolds(g, effect.unlessCond, card.ability ? (g.cards[card.ability.sourceId] ?? card) : card)) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    const options = controller.zones.hand.filter((id) => !effect.onlyType || (effect.onlyType === "nonland" ? !/\bLand\b/i.test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "") : new RegExp(`\\b${effect.onlyType}\\b`, "i").test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")));
    if (count <= 0 && !effect.optional) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    const typed = effect.unlessType ? options.filter((id) => new RegExp(`\\b${effect.unlessType}\\b`, "i").test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")) : [];
    if (effect.optional) {
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        return false;
      }
      card.cardChoice = { index, options, min: 0, max: Math.min(count, options.length), label: `Tu peux défausser ${effect.anyNumber ? "autant de cartes que tu veux" : plural(count, "carte")}${effect.thenDraw ? ` pour piocher ${plural(effect.thenDraw, "carte")}` : ""}${effect.learn ? " (apprendre)" : ""}` };
      return true;
    }
    if (options.length <= count && typed.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    if (typed.length > 0) {
      card.cardChoice = { index, options, min: 1, max: Math.min(count, options.length), label: `Choisis ${plural(count, "carte")} de ta main à défausser (une seule suffit si c'est une carte ${effect.unlessType === "artifact" ? "d'artefact" : effect.unlessType})`, lessIfType: effect.unlessType! };
      return true;
    }
    card.cardChoice = { index, options, min: count, max: count, label: `Choisis ${plural(count, "carte")} de ta main à ${effect.exileLinked ? "exiler" : "défausser"}` };
    return true;
  }
  // Seers : « Reveal any number of red cards in your hand. » (les cartes qui correspondent, au choix du lanceur ; aucune carte : rien n'est révélé).
  if (effect.type === "revealHandChoose") {
    const options = controller.zones.hand.filter((id) => matchesCardInHand(g, g.cards[id]!, effect.filter, controller.id, card.instanceId));
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: 0, max: options.length, label: "Choisis les cartes de ta main à révéler (autant que tu veux)" };
    return true;
  }
  // Cavalier of Gales : les cartes de la main à remettre sur le dessus.
  if (effect.type === "handToTop") {
    if (effect.drawFirst && !card.drewFirst) {
      drawCards(g, controller, effect.drawFirst);
      card.drewFirst = true;
    }
    const options = [...controller.zones.hand];
    if (options.length <= effect.count) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    card.cardChoice = { index, options, min: effect.count, max: effect.count, label: `Choisis ${plural(effect.count, "carte")} de ta main à mettre sur le dessus de ta bibliothèque (la première choisie sera dessus)` };
    return true;
  }
  // Sylvan Library : pioche en plus, puis les cartes piochées ce tour qui doivent être payées ou remises.
  if (effect.type === "chooseDrawn") {
    if (effect.drawFirst && !card.drewFirst) {
      const drawsBefore = controller.drawsThisTurn?.turn === g.turn.number ? controller.drawsThisTurn.count : 0;
      drawCards(g, controller, effect.drawFirst);
      card.drewFirst = true;
      // « If you do » : si la pioche supplémentaire n'a pas eu lieu (Narset, Parter of Veils…), rien à choisir ni à payer (608.2c).
      const drawsAfter = controller.drawsThisTurn?.turn === g.turn.number ? controller.drawsThisTurn.count : 0;
      if (drawsAfter === drawsBefore) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        return false;
      }
    }
    const drawn = controller.drawnThisTurn?.turn === g.turn.number ? controller.drawnThisTurn.ids : [];
    const options = drawn.filter((id) => g.cards[id]?.zone === "hand" && controller.zones.hand.includes(id));
    if (options.length <= effect.count) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    card.cardChoice = { index, options, min: effect.count, max: effect.count, label: `Étape 1/2 : choisis ${plural(effect.count, "carte")} de ta main piochées ce tour (à l'étape 2, tu paieras des points de vie pour chacune que tu gardes ; les autres iront sur le dessus de ta bibliothèque)` };
    return true;
  }
  if (effect.type === "payLifeOrTop") {
    const options = (card.choices?.[index - 1] ?? []).filter((id) => g.cards[id]?.zone === "hand");
    // On ne paie des points de vie que si on les a (règle 119.4), et si ils peuvent changer (119.8).
    const affordable = controller.life > 0 && !lifeLocked(g, controller.id) ? Math.floor(controller.life / effect.life) : 0;
    const max = Math.min(options.length, affordable);
    if (max === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: 0, max, label: `Étape 2/2 : parmi les cartes choisies, coche celles que tu gardes en payant ${effect.life} points de vie chacune (les autres vont sur le dessus de ta bibliothèque ; ne coche rien pour tout remettre)` };
    return true;
  }
  // Pyre of Heroes : une créature qui partage un type avec la sacrifiée, de valeur de mana +1.
  if (effect.type === "searchSharingType") {
    const sacrificed = card.ability?.eventDataId ? g.cardData[card.ability.eventDataId] : undefined;
    const face = sacrificed?.faces?.[card.ability?.eventFaceIndex ?? 0] ?? sacrificed;
    const options = sacrificed
      ? (fouillable(g, controller.id, controller.id) ?? []).filter((id) => {
          const d = g.cardData[g.cards[id]!.cardId];
          const f = d?.faces?.[0] ?? d;
          return !!d && !!f && /\bCreature\b/.test(f.typeLine) && d.manaValue === sacrificed.manaValue + effect.mvPlus &&
            sharesCreatureType({ typeLine: f.typeLine, oracleText: f.oracleText ?? "" }, { typeLine: face!.typeLine, oracleText: face!.oracleText ?? "" });
        })
      : [];
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    for (const id of options) addRevealed(g, g.cards[id]!, [controller.id]);
    card.cardChoice = { index, options, min: 0, max: 1, label: `Choisis une créature de valeur de mana ${sacrificed!.manaValue + effect.mvPlus} à mettre sur le champ de bataille` };
    return true;
  }
  // Descendants' Fury : une des créatures qui ont infligé des blessures de combat.
  if (effect.type === "sacrificeOneReveal") {
    const options = (card.ability?.batch ?? []).filter((id) => g.cards[id]?.zone === "battlefield" && g.cards[id]!.controllerId === controller.id);
    if (options.length <= 1) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    card.cardChoice = { index, options, min: 1, max: 1, label: "Choisis la créature à sacrifier" };
    return true;
  }
  // Titan of Industry : la créature qui reçoit le marqueur bouclier.
  if (effect.type === "shieldCounter") {
    const options = controller.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
    if (options.length <= 1) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    card.cardChoice = { index, options, min: 1, max: 1, label: "Choisis la créature qui reçoit un marqueur bouclier" };
    return true;
  }
  // Haunting Voyage, Wake the Dead : des cartes de créature de son cimetière.
  if (effect.type === "returnCards") {
    const type = effect.chosenType ? card.chosenType : undefined;
    const options = controller.zones.graveyard.filter((id) => {
      const d = g.cardData[g.cards[id]!.cardId];
      const t = ligneHorsChamp(g, g.cards[id]!);
      if (effect.permanents) {
        const mv = manaValueOfCost(d?.faces?.[0]?.manaCost ?? d?.manaCost ?? "");
        return (/\bArtifact\b/.test(t) || (/\bEnchantment\b/.test(t) && !/\bAura\b/.test(t))) && mv <= (card.xValue ?? 0);
      }
      return /\bCreature\b/.test(t) && (!effect.chosenType || (!!type && typeLineHasCreatureType(t, d?.faces?.[0]?.oracleText ?? d?.oracleText ?? "", type)));
    });
    const count = effect.all || (effect.allIfForetold && card.foretold) ? options.length : effect.count === "X" ? (card.xValue ?? 0) : effect.count;
    if (options.length === 0 || (options.length <= count && !effect.upTo)) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    const what = effect.permanents ? `carte${count > 1 ? "s" : ""} d'artefact ou d'enchantement non-Aura de valeur de mana ${count} ou moins` : type ? `carte${count > 1 ? "s" : ""} de créature ${type}` : `carte${count > 1 ? "s" : ""} de créature`;
    card.cardChoice = { index, options, min: (effect.count === "X" && !effect.upTo) || effect.required ? count : 0, max: count, label: `Choisis jusqu'à ${count} ${what} de ton cimetière à mettre sur le champ de bataille` };
    if ((effect.count === "X" && !effect.upTo) || effect.required) card.cardChoice.label = `Choisis ${count} ${what} de ton cimetière à mettre sur le champ de bataille`;
    return true;
  }
  // Scarlet Witch : un sort (Héros ou non-créature) parmi les cartes exilées avec la source, lancé sans payer son coût de mana.
  if (effect.type === "castExiledWithFree") {
    const src = card.ability?.sourceId ?? card.instanceId;
    if (effect.exileFirst !== undefined && !card.exiledFirst) {
      const exiledNow: string[] = [];
      for (let i = 0; i < effect.exileFirst && controller.zones.library.length > 0; i++) {
        const c = moveCardTo(g, controller.zones.library[0]!, "exile", "top");
        c.exiledWith = src;
        c.revealedTo = [controller.id];
        exiledNow.push(c.instanceId);
      }
      card.exiledFirst = true;
      log(g, null, `${cardName(g, card)} : ${plural(exiledNow.length, "carte")} du dessus de la bibliothèque de ${controller.name} exilée(s) face cachée.`);
    }
    const options = Object.values(g.cards)
      .filter((c) => c.zone === "exile" && c.exiledWith === src && !c.isToken && typeLineMatches(faceTypeLine(g, c, c.faceIndex), effect.types) && !/\bLand\b/.test(faceTypeLine(g, c, c.faceIndex)))
      .map((c) => c.instanceId);
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux choisir un sort exilé avec ${cardName(g, g.cards[src] ?? card)} à lancer sans payer son coût de mana`, playerId: controller.id };
    return true;
  }
  // Rishkar's Expertise : on pioche, puis on peut choisir un sort de sa main de valeur de mana bornée (lancé pendant la résolution).
  if (effect.type === "castFromHandFree") {
    if (effect.drawFirst !== undefined && !card.drewFirst) {
      const avant = new Set(controller.zones.hand);
      drawCards(g, controller, drawFirstCount(g, controller, effect.drawFirst, card));
      card.drewFirst = true;
      if (effect.drawnOnly) {
        card.drawnForCast = controller.zones.hand.filter((id) => !avant.has(id));
        for (const id of card.drawnForCast) addRevealed(g, g.cards[id]!, g.turnOrder);
        if (card.drawnForCast.length > 0) {
          announceReveal(g, controller.id, card.drawnForCast);
          log(g, null, `${controller.name} révèle ${card.drawnForCast.map((id) => cardName(g, g.cards[id]!)).join(", ")}.`);
        }
      }
    }
    // Mindclaw Shaman : les cartes de la main révélée du joueur ciblé (instants et rêves).
    if (effect.revealedOf) {
      const w = effect.revealedOf;
      const victimId = w === "event" ? joueurDeLEvenement(g, card, effects) : typeof w === "object" && "target" in w && legal[w.target] && targets[w.target]?.kind === "player" ? targets[w.target]!.id : undefined;
      const victim = victimId ? g.players[victimId] : undefined;
      // 608.2c : la main est révélée avant le choix (« reveals their hand. You may cast … from among them ») : le lanceur
      // voit les cartes parmi lesquelles il choisit (interface, bot évalué). L'effet `revealHand` ne la révèle pas une 2e fois.
      const dejaRevelee = !!card.pause && c.effects.slice(0, index).some((e) => e.type === "revealHand");
      if (victim && !card.revealedHandFirst && !dejaRevelee && !effect.fromChosen) {
        if (effect.lookOnly) {
          // 701.20 : regarder n'est pas révéler : seul le lanceur voit la main.
          for (const id of victim.zones.hand) addRevealed(g, g.cards[id]!, [controller.id]);
          announceReveal(g, victim.id, victim.zones.hand, [controller.id], `Main de ${victim.name}`);
          log(g, null, `${controller.name} regarde la main de ${victim.name}.`);
        } else {
          for (const id of victim.zones.hand) addRevealed(g, g.cards[id]!, g.turnOrder);
          announceReveal(g, victim.id, victim.zones.hand, g.turnOrder, `Main de ${victim.name}`);
          log(g, null, `${victim.name} révèle sa main : ${victim.zones.hand.map((id) => cardName(g, g.cards[id]!)).join(", ") || "aucune carte"}.`);
        }
        card.revealedHandFirst = true;
      }
      // Extract Brain : seulement les cartes que le joueur visé vient de choisir.
      const chosenFirst = effect.fromChosen ? (card.choices?.[index - 1] ?? []) : null;
      const among = (chosenFirst ? chosenFirst.filter((id) => victim?.zones.hand.includes(id)) : (victim?.zones.hand ?? [])).filter((id) => {
        const d = g.cardData[g.cards[id]!.cardId];
        const t = (d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "").toLowerCase();
        return !!d && (effect.types ? effect.types.some((ty) => new RegExp(`\\b${ty}\\b`).test(t)) : !/\bland\b/.test(t));
      });
      if (among.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        return false;
      }
      card.cardChoice = { index, options: among, min: 0, max: 1, label: `Tu peux choisir ${effect.types ? effect.types.map((t) => `un ${TYPE_FR[t] ?? t}`).join(" ou ") : "un sort"} parmi la main révélée de ${victim!.name} à lancer sans payer son coût de mana` };
      return true;
    }
    const options = effect.ifX !== undefined && (card.xValue ?? 0) < effect.ifX ? [] : controller.zones.hand.filter((id) => {
      if (effect.drawnOnly && !card.drawnForCast?.includes(id)) return false;
      const d = g.cardData[g.cards[id]!.cardId];
      const t = ligneHorsChamp(g, g.cards[id]!);
      return !!d && !/\bLand\b/.test(t) && (effect.maxMv === undefined || d.manaValue <= effect.maxMv) && (!effect.subtype || typeLineHasCreatureType(t, d.faces?.[0]?.oracleText ?? d.oracleText ?? "", effect.subtype)) && (!effect.suspendCost || !!suspendInfo(d, 0)) && (!effect.types || effect.types.some((ty) => new RegExp(`\\b${ty}\\b`, "i").test(t)));
    });
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    if (effect.suspendCost) {
      card.cardChoice = { index, options, min: 0, max: 1, label: "Tu peux choisir un sort avec la suspension de ta main à lancer en payant son coût de suspension" };
      return true;
    }
    // Power Without Equal : les sorts sont choisis l'un après l'autre pendant les lancers (608.2g), dans la file de `pendingCast`.
    if ((effect.count ?? 1) > 1) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux choisir un sort${effect.types ? ` (${effect.types.map((ty) => TYPE_FR[ty] ?? ty).join(" ou ")})` : ""}${effect.subtype ? ` ${effect.subtype}` : ""}${effect.maxMv !== undefined ? ` de valeur de mana ${effect.maxMv} ou moins` : ""} de ta main à lancer sans payer son coût de mana` };
    return true;
  }
  // Incandescent Soulstoke : une créature du type de sa main ; Growth Spiral : un terrain (facultatif).
  if (effect.type === "putFromHand") {
    if (effect.drawFirst !== undefined && !card.drewFirst) {
      drawCards(g, controller, drawFirstCount(g, controller, effect.drawFirst, card));
      card.drewFirst = true;
    }
    // Shadowfax : force inférieure à celle de la source (au moment du choix ; 0 si elle a quitté le champ).
    const source = card.ability ? g.cards[card.ability.sourceId] : undefined;
    const maxPower = effect.lesserPower ? (source?.zone === "battlefield" && isCreature(g, source) ? creatureStats(g, source).power : 0) : Infinity;
    // Zara : la main du joueur attaqué (regardée par le contrôleur de la capacité).
    const defenderHand = (): typeof controller.zones.hand => {
      const target = card.ability && g.combat ? g.combat.attackers[card.ability.sourceId] : undefined;
      const pid = target && g.players[target] ? target : target ? g.cards[target]?.controllerId : undefined;
      const hand = pid && pid !== controller.id ? g.players[pid]!.zones.hand : [];
      for (const id of hand) addRevealed(g, g.cards[id]!, [controller.id]);
      return hand;
    };
    const options = (effect.fromDefenderHand ? defenderHand() : controller.zones.hand).filter((id) => {
      const d = g.cardData[g.cards[id]!.cardId];
      const t = ligneHorsChamp(g, g.cards[id]!);
      if (effect.maxMvSelfPower && (d?.manaValue ?? 0) > (source?.zone === "battlefield" && isCreature(g, source) ? creatureStats(g, source).power : 0)) return false;
      if (effect.maxMvEvent && (d?.manaValue ?? 0) > (card.ability?.eventAmount ?? 0)) return false;
      // « permanent card » : un éphémère ou un rituel n'est jamais une carte de permanent (110.1, 400.4a).
      if (effect.filter) return !/^(?:Instant|Sorcery)\b/.test(t.replace(/^(?:Tribal |Kindred )/, "")) && matchesCardInHand(g, g.cards[id]!, resoudreTypes(g, effect.filter, card), controller.id, card.instanceId);
      if (effect.land) return /\bLand\b/.test(t);
      if (effect.lesserPower && !((parseInt(d?.faces?.[0]?.power ?? d?.power ?? "0", 10) || 0) < maxPower)) return false;
      return /\bCreature\b/.test(t) && (!effect.subtype || typeLineHasCreatureType(t, d?.faces?.[0]?.oracleText ?? d?.oracleText ?? "", effect.subtype));
    });
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    const label = effect.filter
      ? `Tu peux choisir ${effect.any ? "autant de cartes que tu veux : " : ""}${permanentLabel(effect.filter).replace(RE_SUFFIXE_QUE_TU_CONTROLES, "")}${effect.maxMvSelfPower ? ` de valeur de mana ${source?.zone === "battlefield" && isCreature(g, source) ? creatureStats(g, source).power : 0} ou moins` : ""} de ta main à mettre sur le champ de bataille${effect.attacking ? ", engagé(e) et attaquant(e)" : effect.tapped ? " engagé(e)" : ""}`
      : effect.land
      ? "Tu peux choisir un terrain de ta main à mettre sur le champ de bataille"
      : effect.upTo
        ? `Tu peux choisir jusqu'à ${effect.upTo} cartes de créature de ta main à mettre sur le champ de bataille`
      : effect.any
        ? "Choisis les cartes de créature de ta main à mettre sur le champ de bataille (autant que tu veux)"
        : `Tu peux choisir une carte de créature${effect.subtype ? ` ${effect.subtype}` : ""}${effect.lesserPower ? ` de force inférieure à ${maxPower}` : ""} de ta main à mettre sur le champ de bataille${effect.attacking ? ", engagée et attaquante" : ""}`;
    card.cardChoice = { index, options, min: 0, max: effect.any ? options.length : Math.min(effect.upTo ?? 1, options.length), label };
    return true;
  }
  // Cavalier of Thorns : un terrain parmi les cartes révélées.
  if (effect.type === "revealLandRestGraveyard") {
    const top = controller.zones.library.slice(0, effect.count);
    for (const id of top) addRevealed(g, g.cards[id]!, g.turnOrder);
    announceReveal(g, controller.id, top);
    const lands = top.filter((id) => /\bLand\b/.test(g.cardData[g.cards[id]!.cardId]?.faces?.[0]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? ""));
    if (lands.length <= 1) {
      card.choices = { ...(card.choices ?? {}), [index]: lands };
      return false;
    }
    card.cardChoice = { index, options: lands, min: 1, max: 1, label: "Choisis le terrain à mettre sur le champ de bataille (le reste va au cimetière)" };
    return true;
  }
  // Golgari Rot Farm : le terrain à renvoyer en main, choisi parmi ses terrains.
  if (effect.type === "bounceOwnChoose") {
    const selfId = card.ability?.sourceId ?? card.instanceId;
    const options = controller.zones.battlefield.filter((id) => (!effect.other || id !== selfId) && matchesPermanent(g, g.cards[id]!, effect.filter, controller.id));
    const n = effect.anyNumber ? options.length : (effect.count ?? 1);
    const min = effect.optional || effect.upTo || effect.anyNumber ? 0 : Math.min(n, options.length);
    if (options.length === 0 || (options.length <= n && min === options.length && !effect.anyNumber)) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    card.cardChoice = { index, options, min, max: Math.min(n, options.length), label: `Choisis ${n > 1 ? `${effect.upTo ? "jusqu'à " : ""}${n} ` : ""}${permanentLabel(effect.filter).replace(RE_SUFFIXE_QUE_TU_CONTROLES, "")} à renvoyer dans ta main${effect.optional ? " (facultatif)" : ""}` };
    return true;
  }
  // Numa : les Elfes (ou autres cibles) qui se partagent les X marqueurs.
  if (effect.type === "distributeCounters") {
    const n = card.xValue ?? 0;
    if (!card.choices?.[index]) {
      const options = g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, controller.id));
      if (n <= 0 || options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        return false;
      }
      card.cardChoice = { index, options, min: 1, max: Math.min(n, options.length), label: `Choisis les cibles qui se partagent ${plural(n, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`)} (au moins un chacune)` };
      return true;
    }
    return false;
  }
  return undefined;
}
