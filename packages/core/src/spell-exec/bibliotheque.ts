import { nombreMeule, regardRemplace } from "../remplacements-actifs.js";
import { editCardOf, editCard, liveCard } from "../etat-copie.js";
import { addContinuousEffect, nextTimestamp, withReadOnlyLayers } from "../layers.js";
import { counterLabel, playerCounterText } from "../counters.js";
import { blockedBy, creatureStats, isCreature } from "../combat.js";
import { noterRevelees } from "./revelees.js";
import { depuis, type Effect, typeLineMatches } from "../effects.js";
import { halve, isLegalTarget, matchesPermanent } from "../effects-match.js";
import { type TargetSpec, graveyardLabel, rangsDepuis } from "../effects-types.js";
import { emitAttache, emit, emitMilled, FINALITY, dealDamage, opponentsOf, askOrderByChoice, energyToPay, digPicksCount, digSacrificeKey, addCounters, addRevealed, announceReveal, attackDefender, addDelayedAction, cardName, changeLife, createNamedTokens, currentTypeLine, digPickKey, discardCard, discardCards, discardPlayerKey, drawCards, faceTypeLine, gainEnergy, playerCounterCount, millTop, spendEnergy, tapCard, WORD_OPTION, grantAbilityText, graveyardBottomRun, searchZones, grantKeywords, inChosenOrder, keepKey, log, moveCardTo, noncreatureSpellTypes, orderKey, payLife, plural, sacrificePermanent, sacrificeKey, sacrificeOrder, setCounter, shuffleLibrary, startLateSurveil, untap } from "../reducer.js";
import { nextRandom, shuffleInPlace } from "../rng.js";
import { askReplacementChoice } from "../replacement.js";
import { lifeLocked } from "../reducer-permanents.js";
import { nomsDeCarte } from "../statics-noms.js";
import { stateOf, cardTypeLine, sharesCreatureType, hasCreatureType, hasSuspend, fouillable, sacrifiables, searchHijacker, typeLineHasCreatureType } from "../statics.js";
import type { CardInstance, CardInstanceId, GameState, PlayerId } from "../types.js";
import { attachByEffect, enchanter, peutEnchanter } from "./modifications.js";
import type { EffectContext } from "./context.js";
import { nouveauDessus } from "./dessus.js";
import { resolvingStack } from "./lancer-jouer.js";
import { noteScry, searchDeclined, pilePickKey, pileSplitKey, typeFr } from "../reducer-effets.js";
import { RE_EPHEMERE_RITUEL, RE_TYPE_PERMANENT } from "../motifs-types.js";

/** Pioche, défausse, bibliothèque, cimetière, cartes révélées et regardées. Retourne faux si l'effet n'est pas de cette famille. */
export function applyBibliothequeEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, effects, caster, eventPlayer, x, ability, sourceName, state, amountOf, self, whoOf, card, targets, legal, noteObject, player, allMatching, makeTokens } = c;
  const c_noteObject = c.noteObject;
  switch (effect.type) {
    case "draw":
      for (const { p, n } of whoOf(effect.who).map((p) => ({ p, n: amountOf(effect.count, p) }))) {
        // Tataru Taru : « target opponent may draw a card » : le joueur concerné choisit, à la résolution (608.2d).
        if (effect.optional && askReplacementChoice(p.id, `${sourceName} : piocher ${n === 1 ? "une carte" : `${n} cartes`} ?`, [{ id: "oui", label: "Oui" }, { id: "non", label: "Non" }], "oui") !== "oui") {
          log(g, null, `${p.name} ne pioche pas (${sourceName}).`);
          continue;
        }
        const before = p.drawsThisTurn?.turn === g.turn.number ? p.drawsThisTurn.count : 0;
        drawCards(g, p, n);
        // Cut a Deal : « for each opponent who drew a card this way ».
        if ((p.drawsThisTurn?.turn === g.turn.number ? p.drawsThisTurn.count : 0) > before) (state.drewThisWay ??= []).push(p.id);
      }
      break;
    case "drawUpTo":
      // Arcane Denial : chaque joueur choisit combien de cartes piocher (de 0 à N), hors pile.
      // The Second Doctor (« Each opponent who does can't attack you ») : la réponse conseillée (celle des bots) est de ne pas piocher
      // pour un adversaire qui a une créature capable d'attaquer ; sinon les bots s'interdisaient d'attaquer à chaque tour (#456).
      const bans = effects.some((e) => e.type === "banAttackThisWay" && e.fromDrew);
      for (const p of whoOf(effect.who)) {
        const options = Array.from({ length: effect.max + 1 }, (_, n) => ({ id: String(n), label: plural(n, "carte") }));
        const attaquant = bans && opponentsOf(g, caster.id).some((o) => o.id === p.id)
          && p.zones.battlefield.some((id) => { const k = g.cards[id]!; return isCreature(g, k) && creatureStats(g, k).power > 0; });
        const n = Number(askReplacementChoice(p.id, `${sourceName} : combien de cartes piocher (jusqu'à ${effect.max}) ?`, options, attaquant ? "0" : String(effect.max)));
        if (n > 0) {
          drawCards(g, p, n);
          (state.drewThisWay ??= []).push(p.id);
        } else log(g, null, `${p.name} ne pioche pas (${sourceName}).`);
      }
      break;
    case "payLifeRounds": {
      // Plague of Vermin : tours de table (le lanceur d'abord, puis l'ordre du tour) tant qu'un joueur paie des PV ; chacun crée un jeton par PV payé (119.4, 119.8).
      // Réponse conseillée (celle des bots) : ne pas payer, ce qui termine la boucle. Approximation : 40 PV au plus par choix.
      const paid = new Map<PlayerId, number>();
      const ordre = whoOf("all");
      for (let tour = 0; tour < 200; tour++) {
        let quelquUn = false;
        for (const p of ordre) {
          if (p.hasConceded || lifeLocked(g, p.id) || p.life <= 0) continue;
          const max = Math.min(p.life, 40);
          const options = Array.from({ length: max + 1 }, (_, n) => ({ id: String(n), label: n === 0 ? "Ne pas payer" : `Payer ${n} PV` }));
          const n = Number(askReplacementChoice(p.id, `${sourceName} : combien de points de vie payer (0 à ${max}) ?`, options, "0"));
          if (n > 0) {
            payLife(g, p, n);
            paid.set(p.id, (paid.get(p.id) ?? 0) + n);
            quelquUn = true;
            log(g, null, `${p.name} paie ${n} PV (${sourceName}).`);
          } else log(g, null, `${p.name} ne paie pas de PV (${sourceName}).`);
        }
        if (!quelquUn) break;
      }
      for (const p of ordre) {
        const n = paid.get(p.id) ?? 0;
        if (n > 0) makeTokens(effect.token, [p], n, false);
      }
      break;
    }
    case "graveyardToBottom":
      for (const p of whoOf(effect.who)) {
        const ids = [...p.zones.graveyard];
        g.rngState = shuffleInPlace(ids, g.rngState);
        for (const id of ids) moveCardTo(g, id, "library", "bottom");
        log(g, null, `${p.name} met ${plural(ids.length, "carte")} de son cimetière au-dessous de sa bibliothèque.`);
      }
      break;
    case "shuffleGraveyard":
      for (const p of whoOf(effect.who)) {
        const ids = [...p.zones.graveyard];
        for (const id of ids) moveCardTo(g, id, "library", "top");
        shuffleLibrary(g, p);
        log(g, null, `${p.name} mélange son cimetière (${plural(ids.length, "carte")}) dans sa bibliothèque.`);
      }
      break;
    case "returnExiledToHand": {
      const holder = ability?.sourceId ?? source.instanceId;
      let ids = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.exile).filter((id) => g.cards[id]?.exiledWith === holder);
      if (effect.random && ids.length > 1) {
        // Gorex : une seule carte, tirée au hasard.
        const r = nextRandom(g.rngState);
        g.rngState = r.state;
        ids = [ids[Math.floor(r.value * ids.length)]!];
      }
      for (const id of ids) {
        const name = cardName(g, g.cards[id]!);
        moveCardTo(g, id, "hand", "top");
        log(g, null, `${name} retourne dans la main de son propriétaire.`);
      }
      break;
    }
    case "returnExiledToBattlefield": {
      // Prowling Geistcatcher : toutes les cartes exilées avec la source reviennent, sous le contrôle du lanceur.
      const holder = ability?.sourceId ?? source.instanceId;
      const ids = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.exile).filter((id) => g.cards[id]?.exiledWith === holder);
      for (const id of ids) {
        const name = cardName(g, g.cards[id]!);
        moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
        log(g, null, `${name} revient sur le champ de bataille sous le contrôle de ${caster.name}.`);
      }
      break;
    }
    case "exileEventSpellOnResolve": {
      // 614.1a : remplacement noté sur le sort ; appliqué par `finishSpell` s'il se résout (contrecarré, il va au cimetière).
      const spell = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (!spell || spell.zone !== "stack" || spell.ability || spell.spellCopy) break;
      const marque = editCardOf(g, spell);
      marque.exileOnResolveWith = ability?.sourceId ?? source.instanceId;
      if (effect.revient) marque.exileOnResolveRetour = caster.id;
      log(g, null, `${cardName(g, spell)} sera exilé(e) avec ${sourceName} en se résolvant.`);
      break;
    }
    case "exiledWithToBottom": {
      const holder = ability?.sourceId ?? source.instanceId;
      const ids = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.exile).filter((id) => g.cards[id]?.exiledWith === holder);
      for (const pid of [...new Set(ids.map((id) => g.cards[id]!.ownerId))]) {
        const ordered = askOrderByChoice(g, pid, ids.filter((id) => g.cards[id]!.ownerId === pid), `${sourceName} : cartes mises au-dessous de ta bibliothèque`);
        for (const id of ordered) {
          const name = cardName(g, g.cards[id]!);
          moveCardTo(g, id, "library", "bottom");
          log(g, null, `${name} est mis(e) au-dessous de la bibliothèque de ${g.players[pid]!.name}.`);
        }
      }
      break;
    }
    case "graveyardCardChoice": {
      const filter = effect.maxMv !== undefined ? { ...effect.filter, maxManaValue: Math.max(0, amountOf(effect.maxMv)) } : effect.filter;
      const spec = { label: graveyardLabel(filter), graveyard: filter };
      const options = caster.zones.graveyard.filter((id) => isLegalTarget(g, spec, { kind: "card", id }, caster.id, ability?.sourceId ?? source.instanceId, x));
      if (options.length === 0) break;
      const pick = options.length === 1 ? options[0]! : askReplacementChoice(caster.id, `${sourceName} : quelle carte de ton cimetière ${effect.to === "battlefield" ? "mettre sur le champ de bataille" : "mettre dans ta main"} ?`, options.map((id) => ({ id, cardId: id, label: cardName(g, g.cards[id]!) })), options[0]!);
      const name = cardName(g, g.cards[pick]!);
      if (effect.to === "battlefield") {
        moveCardTo(g, pick, "battlefield", "top", { controllerId: caster.id });
        log(g, null, `${caster.name} remet ${name} de son cimetière sur le champ de bataille (${sourceName}).`);
      } else {
        moveCardTo(g, pick, "hand", "top");
        log(g, null, `${caster.name} reprend ${name} de son cimetière dans sa main (${sourceName}).`);
      }
      break;
    }
    case "graveyardCards": {
      // Cartes visées en nombre libre : chacune qui est encore dans un cimetière part au même endroit (608.2b : celles qui ne sont plus légales sont ignorées).
      const shuffled = new Set<string>();
      let picked = targets.flatMap((tgt, i) => (depuis(targets, i, effect.first) && legal[i] && tgt.kind === "card" && g.cards[tgt.id]?.zone === "graveyard" ? [tgt.id] : []));
      // 401.4 : plusieurs cartes au même endroit d'une bibliothèque : chaque propriétaire range les siennes (de la plus haute à la plus basse).
      if (effect.to === "libraryBottom" || effect.to === "libraryTop") {
        const owners = [...new Set(picked.map((id) => g.cards[id]!.ownerId))];
        picked = owners.flatMap((pid) => {
          const ordered = askOrderByChoice(g, pid, picked.filter((id) => g.cards[id]!.ownerId === pid), `${sourceName} : cartes mises ${effect.to === "libraryTop" ? "sur le dessus" : "au-dessous"} de ta bibliothèque`);
          return effect.to === "libraryTop" ? ordered.reverse() : ordered;
        });
      }
      for (const id of picked) {
        const t = g.cards[id]!;
        const name = cardName(g, t);
        const owner = g.players[t.ownerId]!;
        if (effect.to === "exile") {
          const moved = moveCardTo(g, t.instanceId, "exile", "top");
          // « the exiled cards » (Gravegouger), « cards exiled with this » : la carte reste liée à la source.
          if (ability && moved.zone === "exile") moved.exiledWith = ability.sourceId;
          if (moved.zone === "exile") state.exiledThisWay.push(moved.instanceId);
          log(g, null, `${caster.name} exile ${name} du cimetière de ${owner.name} (${sourceName}).`);
        } else if (effect.to === "battlefield") {
          moveCardTo(g, t.instanceId, "battlefield", "top", { controllerId: caster.id, ...(effect.tapped ? { tapped: true } : {}) });
          log(g, null, `${name} revient du cimetière sur le champ de bataille sous le contrôle de ${caster.name}.`);
        } else if (effect.to === "hand") {
          moveCardTo(g, t.instanceId, "hand", "top");
          log(g, null, `${name} retourne dans la main de ${owner.name}.`);
        } else if (effect.to === "libraryBottom") {
          moveCardTo(g, t.instanceId, "library", "bottom");
          log(g, null, `${name} est mise au-dessous de la bibliothèque de ${owner.name}.`);
        } else {
          moveCardTo(g, t.instanceId, "library", "top");
          if (effect.to === "library") shuffled.add(owner.id);
          log(g, null, effect.to === "library" ? `${name} est mise dans la bibliothèque de ${owner.name}.` : `${name} est mise sur le dessus de la bibliothèque de ${owner.name}.`);
        }
      }
      for (const id of shuffled) {
        shuffleLibrary(g, g.players[id]!);
        log(g, null, `${g.players[id]!.name} mélange sa bibliothèque.`);
      }
      break;
    }
    case "lookRepeatPay": {
      // Regarder (pas révéler) les N cartes du dessus ; tant que le joueur veut et peut payer, elles vont au-dessous (ordre de son choix) et il en regarde N autres.
      const regarder = () => caster.zones.library.slice(0, effect.count);
      let vues = regarder();
      log(g, null, `${caster.name} regarde ${plural(vues.length, "carte")} du dessus de sa bibliothèque.`);
      for (let tours = 0; tours < 50 && vues.length > 0 && caster.life > effect.life; tours++) {
        if (askReplacementChoice(caster.id, `${sourceName} : payer ${effect.life} PV pour mettre ces cartes (${vues.map((id) => cardName(g, g.cards[id]!)).join(", ")}) au-dessous de ta bibliothèque et en regarder ${effect.count} autres ?`, [{ id: "oui", label: "Oui" }, { id: "non", label: "Non" }], "non") !== "oui") break;
        payLife(g, caster, effect.life);
        log(g, caster.id, `${caster.name} paie ${effect.life} PV.`);
        for (const id of askOrderByChoice(g, caster.id, vues, sourceName)) moveCardTo(g, id, "library", "bottom");
        vues = regarder();
        log(g, null, `${caster.name} met les cartes au-dessous de sa bibliothèque et en regarde ${plural(vues.length, "autre")}.`);
      }
      const ordre = askOrderByChoice(g, caster.id, vues, sourceName);
      // Les cartes regardées restent à part pendant le mélange (un mélange change les identifiants), puis reviennent au-dessus dans l'ordre choisi.
      const bibliotheque = g.players[caster.id]!.zones.library;
      for (const id of ordre) bibliotheque.splice(bibliotheque.indexOf(id), 1);
      shuffleLibrary(g, g.players[caster.id]!);
      bibliotheque.unshift(...ordre);
      log(g, null, `${caster.name} mélange sa bibliothèque, puis remet ${plural(ordre.length, "carte")} au-dessus.`);
      break;
    }
    case "handSwapTop": {
      const chosen = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => g.cards[id]?.zone === "hand" && g.cards[id]!.ownerId === caster.id);
      for (const id of chosen) {
        const moved = moveCardTo(g, id, "exile", "top");
        moved.faceDown = true;
      }
      const taken = caster.zones.library.slice(0, chosen.length);
      for (const id of taken) moveCardTo(g, id, "hand", "top");
      for (const id of [...chosen].reverse()) {
        const back = moveCardTo(g, id, "library", "top");
        back.faceDown = false;
      }
      log(g, null, `${caster.name} exile ${plural(chosen.length, "carte")} de sa main face cachée, prend autant de cartes du dessus de sa bibliothèque, puis remet les cartes exilées sur sa bibliothèque dans l'ordre de son choix.`);
      break;
    }
    case "handToBottomDraw": {
      const chosen = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => g.cards[id]?.zone === "hand" && g.cards[id]!.ownerId === caster.id);
      for (const id of chosen) moveCardTo(g, id, "library", "bottom");
      log(g, null, `${caster.name} met ${plural(chosen.length, "carte")} de sa main au-dessous de sa bibliothèque, puis pioche ${plural(chosen.length + effect.plus, "carte")}.`);
      drawCards(g, caster, chosen.length + effect.plus);
      break;
    }
    case "exileAllButBottom": {
      const p = player(effect.target);
      if (!p) break;
      const ids = p.zones.library.slice(0, Math.max(0, p.zones.library.length - 1));
      for (const id of ids) {
        const moved = moveCardTo(g, id, "exile", "top");
        if (ability) moved.exiledWith = ability.sourceId;
      }
      log(g, null, `${p.name} exile ${plural(ids.length, "carte")} de sa bibliothèque : il ne lui en reste qu'une.`);
      break;
    }
    case "revealCardPut": {
      // Eladamri : le joueur révèle une carte de sa main ou celle du dessus de sa bibliothèque (701.20) ; une carte du type voulu arrive sur le champ de bataille.
      const options: { id: string; label: string; cardId?: string }[] = [];
      if (effect.from.includes("hand")) for (const id of caster.zones.hand) options.push({ id, cardId: id, label: cardName(g, g.cards[id]!) });
      const topId = caster.zones.library[0];
      if (effect.from.includes("library") && topId) options.push({ id: "top", label: "Révéler la carte du dessus de la bibliothèque" });
      if (options.length === 0) {
        log(g, null, `${caster.name} n'a aucune carte à révéler (${sourceName}).`);
        break;
      }
      const pick = options.length === 1 ? options[0]!.id : askReplacementChoice(caster.id, `${sourceName} : quelle carte révéler ?`, options, options[0]!.id);
      const revealedId = pick === "top" ? topId! : pick;
      const revealed = g.cards[revealedId];
      if (!revealed) break;
      addRevealed(g, revealed, g.turnOrder);
      log(g, null, `${caster.name} révèle ${cardName(g, revealed)}${pick === "top" ? " (dessus de la bibliothèque)" : " (main)"}.`);
      if (effect.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(currentTypeLine(g, revealed)))) {
        const entered = moveCardTo(g, revealedId, "battlefield", "top", { controllerId: caster.id, ...(effect.tapped ? { tapped: true } : {}) });
        log(g, null, `${cardName(g, entered)} arrive sur le champ de bataille.`);
      }
      break;
    }
    case "revealTopSort": {
      const id = caster.zones.library[0];
      const c = id ? g.cards[id] : undefined;
      if (!c) break;
      // Isolated Watchtower : « you may reveal » : le joueur peut ne rien révéler.
      if (effect.mayReveal && askReplacementChoice(caster.id, `${sourceName} : révéler la carte du dessus de ta bibliothèque ?`, [{ id: "yes", label: "Révéler" }, { id: "no", label: "Ne pas révéler" }], "yes") === "no") break;
      addRevealed(g, c, g.turnOrder);
      announceReveal(g, caster.id, [c.instanceId]);
      const name = cardName(g, c);
      const fits = typeLineMatches(faceTypeLine(g, c, 0), effect.types) && (!effect.basic || /\bBasic\b/.test(faceTypeLine(g, c, 0))) && (effect.maxMv === undefined || (g.cardData[c.cardId]?.manaValue ?? 0) <= effect.maxMv);
      const zoneFr = (z: string) => (z === "battlefield" ? "sur le champ de bataille" : z === "hand" ? "dans ma main" : z === "graveyard" ? "dans mon cimetière" : z === "libraryBottom" ? "au-dessous de ma bibliothèque" : "en piochant");
      // « you may put it … » : le joueur choisit (608.2d) ; refusée, la carte reste dessus ou suit l'autre branche selon le texte.
      const may = (z: string) => askReplacementChoice(caster.id, `${sourceName} : mettre ${name} ${zoneFr(z)} ?`, [{ id: "oui", label: "Oui" }, { id: "non", label: "Non, la laisser" }], "oui") === "oui";
      let to: typeof effect.otherwise = fits ? effect.match : effect.otherwise;
      if (fits && effect.mayMatch && !may(effect.match)) to = effect.mayMatch === "stay" ? "libraryTop" : effect.otherwise;
      else if (!fits && effect.mayOtherwise && to !== "libraryTop" && !may(to)) to = "libraryTop";
      if (to === "libraryTop") {
        log(g, null, `${caster.name} révèle ${name} et la laisse sur sa bibliothèque.`);
        break;
      }
      if (to === "draw") {
        log(g, null, `${caster.name} révèle ${name}.`);
        drawCards(g, caster, 1);
        break;
      }
      if (to === "libraryBottom") {
        moveCardTo(g, id!, "library", "bottom");
        log(g, null, `${caster.name} révèle ${name} et la met au-dessous de sa bibliothèque.`);
        break;
      }
      if (to === "battlefield") moveCardTo(g, id!, "battlefield", "top", { controllerId: caster.id, ...(effect.tapped ? { tapped: true } : {}) });
      else moveCardTo(g, id!, to, "top");
      log(g, null, `${caster.name} révèle ${name} et la met ${to === "battlefield" ? "sur le champ de bataille" : to === "hand" ? "dans sa main" : "dans son cimetière"}.`);
      break;
    }
    case "revealTopDrawOrCounters": {
      // « you may reveal the top card » : si la carte révélée a le type, le joueur pioche ; sinon (ou s'il ne révèle pas), il ne pioche pas : marqueurs sur la source.
      const id = caster.zones.library[0];
      const top = id ? g.cards[id] : undefined;
      let drew = false;
      if (top && askReplacementChoice(caster.id, `${sourceName} : révéler la carte du dessus de ta bibliothèque ?`, [{ id: "yes", label: "Révéler" }, { id: "no", label: "Ne pas révéler" }], "yes") === "yes") {
        addRevealed(g, top, g.turnOrder);
        announceReveal(g, caster.id, [top.instanceId]);
        log(g, null, `${caster.name} révèle ${cardName(g, top)}.`);
        if (typeLineMatches(faceTypeLine(g, top, 0), effect.types)) {
          drawCards(g, caster, 1);
          drew = true;
        }
      }
      if (!drew && self && self.zone === "battlefield") {
        addCounters(g, self, "+1/+1", effect.counters);
        log(g, null, `${cardName(g, self)} reçoit ${plural(effect.counters, "marqueur +1/+1", "marqueurs +1/+1")}.`);
      }
      break;
    }
    case "revealLandRestGraveyard": {
      const top = caster.zones.library.slice(0, effect.count);
      for (const id of top) addRevealed(g, g.cards[id]!, g.turnOrder);
      announceReveal(g, caster.id, top);
      const chosen = source.choices?.[effects.indexOf(effect)] ?? [];
      for (const id of top) {
        const c = g.cards[id];
        if (!c || c.zone !== "library") continue;
        if (chosen.includes(id)) moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
        else moveCardTo(g, id, "graveyard", "top");
      }
      log(g, null, `${caster.name} révèle ${plural(top.length, "carte")}, met ${chosen.length > 0 ? "un terrain sur le champ de bataille" : "aucun terrain en jeu"} et le reste au cimetière.`);
      break;
    }
    case "shuffleEventCard": {
      const id = ability?.eventCardId;
      const c = id ? g.cards[id] : undefined;
      if (!c || c.zone !== (ability?.eventZone ?? "graveyard")) break;
      const owner = g.players[c.ownerId]!;
      const name = cardName(g, c);
      moveCardTo(g, c.instanceId, "library", "top");
      shuffleLibrary(g, owner);
      log(g, null, `${owner.name} mélange ${name} dans sa bibliothèque.`);
      break;
    }
    case "playerCounters": {
      if (effect.loseAll) {
        for (const p of whoOf(effect.who)) {
          const had = p.counters[effect.kind] ?? 0;
          if (had <= 0) continue;
          p.counters[effect.kind] = 0;
          log(g, null, `${p.name} perd ${playerCounterText(had, effect.kind)}.`);
        }
        break;
      }
      const n = amountOf(effect.count);
      if (n <= 0) break;
      for (const p of whoOf(effect.who)) {
        const got = effect.kind === "energy" ? gainEnergy(g, p, n) : playerCounterCount(g, p, effect.kind, n);
        if (effect.kind !== "energy") p.counters[effect.kind] = (p.counters[effect.kind] ?? 0) + got;
        if (got <= 0) continue;
        log(g, null, `${p.name} reçoit ${playerCounterText(got, effect.kind)}.`);
      }
      break;
    }
    case "tapUntappedX": {
      const picked = (source.choices?.[effects.indexOf(effect)] ?? []).map((id) => g.cards[id]).filter((c): c is NonNullable<typeof c> => !!c && c.zone === "battlefield" && !c.tapped && c.controllerId === caster.id && matchesPermanent(g, c, effect.filter, caster.id));
      if (picked.length === 0) {
        log(g, null, `${caster.name} n'engage rien.`);
        break;
      }
      for (const c of picked) tapCard(g, c);
      state.tappedThisWay = picked.length;
      state.paid = true;
      state.optionalDone = true;
      log(g, null, `${caster.name} engage ${picked.map((c) => cardName(g, c)).join(", ")} (X = ${picked.length}).`);
      break;
    }
    case "grantEscape": {
      const c = legal[effect.target] ? card(effect.target) : undefined;
      if (!c || c.zone !== "graveyard") break;
      c.escapeGrant = { turn: g.turn.number, exile: effect.exile };
      log(g, null, `${cardName(g, c)} gagne l'échappée jusqu'à la fin du tour (son coût de mana et ${plural(effect.exile, "autre carte exilée", "autres cartes exilées")} de son cimetière).`);
      break;
    }
    case "grantEscapeAll": {
      let n = 0;
      for (const id of [...caster.zones.graveyard]) {
        const c = g.cards[id]!;
        if (!typeLineMatches(currentTypeLine(g, c), effect.types)) continue;
        editCard(g, id).escapeGrant = { turn: g.turn.number, exile: effect.exile, mana: effect.mana };
        n++;
      }
      if (n > 0) log(g, null, `${plural(n, "carte")} de ${caster.name} au cimetière gagne${n > 1 ? "nt" : ""} l'échappée jusqu'à la fin du tour (${effect.mana}, ${plural(effect.exile, "autre carte exilée", "autres cartes exilées")}).`);
      break;
    }
    case "grantFlashback": {
      let c = legal[effect.target] ? card(effect.target) : undefined;
      if (!c || c.zone !== "graveyard") break;
      c = editCardOf(g, c);
      const cout = (effect.coutSiSellee && self?.zone === "battlefield" && self.saddled ? effect.coutSiSellee : undefined) ?? effect.cout;
      c.flashbackGrant = { turn: g.turn.number, ...(cout ? { cout } : {}) };
      log(g, null, `${cardName(g, c)} gagne la rétrospective (flashback) jusqu'à la fin du tour (${cout ?? "son coût de mana"}).`);
      break;
    }
    case "grantFlashbackAll": {
      let n = 0;
      for (const id of [...caster.zones.graveyard]) {
        const c = g.cards[id]!;
        const d = g.cardData[c.cardId];
        const tl = d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "";
        if (!effect.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(tl))) continue;
        editCardOf(g, c).flashbackGrant = { turn: g.turn.number };
        n++;
      }
      if (n > 0) log(g, null, `${plural(n, "carte")} du cimetière de ${caster.name} gagne${n > 1 ? "nt" : ""} la rétrospective (flashback) jusqu'à la fin du tour (leur coût de mana).`);
      break;
    }
    case "grantJumpStart": {
      let c = legal[effect.target] ? card(effect.target) : undefined;
      if (!c || c.zone !== "graveyard") break;
      c = editCardOf(g, c);
      c.jumpStartTurn = g.turn.number;
      log(g, null, `${cardName(g, c)} gagne le saut (jump-start) jusqu'à la fin du tour.`);
      break;
    }
    case "payEnergy": {
      // « You may pay … {E} » se décide au moment où l'effet s'applique (608.2c), avec les {E} reçus plus tôt dans la même résolution.
      const have = caster.counters.energy ?? 0;
      let n = -1;
      if (effect.amount === "any") {
        n = have <= 0 ? 0 : Number(askReplacementChoice(caster.id, `${sourceName} : combien de {E} payer ? (tu en as ${have})`, Array.from({ length: Math.min(have, 99) + 1 }, (_, k) => ({ id: String(k), label: k === 0 ? "Ne rien payer" : plural(k, "{E}") })), "0"));
      } else {
        const need = energyToPay(g, effect.amount, targets, legal, source);
        if (need <= have && askReplacementChoice(caster.id, `${sourceName} : payer ${need} {E} ? (tu en as ${have})`, [{ id: "pay", label: `Payer ${need} {E}` }, { id: "no", label: "Ne pas payer" }], "pay") === "pay") n = need;
      }
      // « that much », « for each {E} paid this way » : aussi quand rien n'est payé.
      if (effect.amount === "any") state.nombrePaye = Math.max(0, n);
      // « one or more {E} » : 0, c'est ne pas payer ; un montant fixe accepté peut valoir 0 (valeur de mana 0).
      if (n < 0 || (effect.amount === "any" && n === 0)) {
        log(g, null, `${caster.name} ne paie pas d'énergie.`);
        break;
      }
      if ((caster.counters.energy ?? 0) < n) {
        log(g, null, `${caster.name} n'a plus assez d'énergie : ${n} {E} non payés.`);
        break;
      }
      spendEnergy(g, caster, n);
      state.energyPaid = n;
      state.paid = true;
      state.optionalDone = true;
      log(g, null, `${caster.name} paie ${plural(n, "marqueur d'énergie", "marqueurs d'énergie")}.`);
      break;
    }
    case "discardPlayers": {
      const index = effects.indexOf(effect);
      const demande = effect.countAmount !== undefined ? Math.max(0, amountOf(effect.countAmount)) : effect.count;
      if (effect.downTo !== undefined) state.discardedThisWay = [];
      const sansSacrifice = state.impossible ?? [];
      state.impossible = whoOf(effect.who).filter((p) => p.zones.hand.length === 0).map((p) => p.id);
      const picked = Array.from({ length: 10 }, (_, seat) => source.choices?.[discardPlayerKey(index, seat)] ?? []).flat();
      for (const p of whoOf(effect.who)) {
        if (effect.ifCantSacrifice && !sansSacrifice.includes(p.id)) continue;
        const nombre = effect.moitie ? halve(p.zones.hand.length, effect.moitie) : demande;
        let chosen = picked.filter((id) => (g.cards[id]?.zone === "hand" || (effect.orPermanent && g.cards[id]?.zone === "battlefield" && g.cards[id]!.controllerId === p.id)) && g.cards[id]!.ownerId === p.id);
        if (effect.random) {
          const hand = [...p.zones.hand];
          chosen = [];
          while (chosen.length < nombre && hand.length > 0) {
            const r = nextRandom(g.rngState);
            g.rngState = r.state;
            chosen.push(hand.splice(Math.floor(r.value * hand.length), 1)[0]!);
          }
        } else if (chosen.length === 0 && effect.downTo === undefined && p.zones.hand.length <= nombre && !effect.orPermanent) chosen = [...p.zones.hand];
        if (chosen.length === 0) continue;
        const names = chosen.map((id) => cardName(g, g.cards[id]!));
        if (effect.exile) {
          for (const id of chosen) {
            const moved = moveCardTo(g, id, "exile", "top");
            // 607.2a : liée au permanent dont la capacité l'exile ; « that card » pour la suite (Fiend of the Shadows).
            if (moved.zone !== "exile") continue;
            if (ability) moved.exiledWith = ability.sourceId;
            state.exiledThisWay.push(moved.instanceId);
          }
          state.paid = true;
          log(g, null, `${p.name} exile ${names.join(", ")}.`);
          continue;
        }
        discardCards(g, chosen);
        if (effect.downTo !== undefined) state.discardedThisWay = [...(state.discardedThisWay ?? []), ...chosen];
        state.paid = true;
        log(g, null, `${p.name} défausse ${names.join(", ")}${effect.random ? " (au hasard)" : ""}.`);
        if (effect.random) emit(g, { type: "action", action: "hasard", playerId: p.id });
      }
      break;
    }
    case "discardChoose": {
      const chosen = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => g.cards[id]?.zone === "hand");
      if (effect.exileLinked) {
        const holder = ability?.sourceId ?? source.instanceId;
        for (const id of chosen) {
          const name = cardName(g, g.cards[id]!);
          const moved = moveCardTo(g, id, "exile", "top");
          if (moved.zone === "exile") moved.exiledWith = holder;
          log(g, null, `${caster.name} exile ${name} de sa main.`);
        }
        if (chosen.length > 0) state.paid = state.optionalDone = true;
        if (effect.thenDraw && chosen.length > 0) drawCards(g, caster, effect.thenDraw);
        break;
      }
      discardCards(g, chosen);
      state.discardedThisWay = chosen;
      if (chosen.length > 0) state.paid = state.optionalDone = true;
      if (chosen.length > 0) log(g, null, `${caster.name} défausse ${plural(chosen.length, "carte")}.`);
      if (effect.thenDrawThatMany && chosen.length > 0) drawCards(g, caster, chosen.length);
      if (effect.thenDraw && chosen.length > 0) {
        const typed = effect.thenDrawIfType && chosen.some((id) => typeLineMatches(faceTypeLine(g, g.cards[id]!, 0), [effect.thenDrawIfType!.type]));
        drawCards(g, caster, typed ? effect.thenDrawIfType!.count : effect.thenDraw);
      }
      break;
    }
    case "revealHandChoose": {
      const chosen = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => g.cards[id]?.zone === "hand");
      state.revealedCount = chosen.length;
      noterRevelees(g, chosen);
      if (chosen.length > 0) {
        for (const id of chosen) addRevealed(g, g.cards[id]!, g.turnOrder);
        announceReveal(g, caster.id, chosen);
      }
      log(g, null, `${caster.name} révèle ${plural(chosen.length, "carte")} de sa main.`);
      break;
    }
    case "handToTop": {
      const chosen = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => g.cards[id]?.zone === "hand");
      // Le premier choisi finit sur le dessus.
      for (const id of [...chosen].reverse()) moveCardTo(g, id, "library", "top");
      log(g, null, `${caster.name} met ${plural(chosen.length, "carte")} de sa main sur le dessus de sa bibliothèque.`);
      break;
    }
    case "chooseDrawn":
      break;
    case "payLifeOrTop": {
      const index = effects.indexOf(effect);
      const chosen = (source.choices?.[index - 1] ?? []).filter((id) => g.cards[id]?.zone === "hand");
      const kept = (source.choices?.[index] ?? []).filter((id) => chosen.includes(id));
      if (kept.length > 0) {
        payLife(g, caster, effect.life * kept.length);
        log(g, null, `${caster.name} paie ${effect.life * kept.length} points de vie pour garder ${plural(kept.length, "carte")}.`);
      }
      const back = chosen.filter((id) => !kept.includes(id));
      // La première choisie finit sur le dessus.
      for (const id of [...back].reverse()) moveCardTo(g, id, "library", "top");
      if (back.length > 0) log(g, null, `${caster.name} remet ${plural(back.length, "carte")} sur le dessus de sa bibliothèque.`);
      break;
    }
    case "searchSharingType": {
      emit(g, { type: "searched", playerId: caster.id });
      const [id] = source.choices?.[effects.indexOf(effect)] ?? [];
      const c = id ? g.cards[id] : undefined;
      if (c && c.zone === "library") {
        const entered = moveCardTo(g, c.instanceId, "battlefield", "top", { controllerId: caster.id });
        log(g, null, `${caster.name} cherche ${cardName(g, entered)} et le met sur le champ de bataille.`);
      } else log(g, null, `${caster.name} ne trouve aucune créature.`);
      shuffleLibrary(g, caster);
      break;
    }
    case "revealUntil": {
      const revealed: CardInstanceId[] = [];
      // Open the Way : plusieurs cartes à trouver (« until you reveal X land cards »), toutes mises ensuite au même endroit.
      if (effect.count !== undefined) {
        const want = Math.max(0, amountOf(effect.count));
        const hits: CardInstanceId[] = [];
        if (want > 0)
          for (const libId of [...caster.zones.library]) {
            revealed.push(libId);
            addRevealed(g, g.cards[libId]!, g.turnOrder);
            const f = g.cardData[g.cards[libId]!.cardId]?.faces?.[0] ?? g.cardData[g.cards[libId]!.cardId];
            const has = f ? effect.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(f.typeLine)) && (!effect.subtype || typeLineHasCreatureType(f.typeLine, f.oracleText ?? "", effect.subtype)) : false;
            if (effect.not ? !has : has) hits.push(libId);
            if (hits.length >= want) break;
          }
        const names: string[] = [];
        for (const id of hits) {
          const moved = moveCardTo(g, id, effect.to === "cast" ? "hand" : effect.to, "top", { controllerId: caster.id, ...(effect.tapped ? { tapped: true } : {}) });
          names.push(cardName(g, moved));
        }
        state.revealedCount = revealed.length;
        noterRevelees(g, revealed);
        announceReveal(g, caster.id, revealed);
        log(g, null, `${caster.name} révèle ${plural(revealed.length, "carte")} : ${names.length > 0 ? names.join(", ") : "aucune carte voulue"}${names.length > 0 ? (effect.to === "hand" ? " va dans sa main" : effect.to === "graveyard" ? ` va${names.length > 1 ? "nt" : ""} au cimetière` : ` arrive${names.length > 1 ? "nt" : ""} sur le champ de bataille${effect.tapped ? " engagé(s)" : ""}`) : ""}.`);
        const rest = revealed.filter((x) => !hits.includes(x) && g.cards[x]?.zone === "library");
        g.rngState = shuffleInPlace(rest, g.rngState);
        for (const x of rest) moveCardTo(g, x, "library", "bottom");
        break;
      }
      let hit: CardInstanceId | undefined;
      // Ensnared by the Mara : la bibliothèque du joueur de l'événement (celui qui a pris l'option du choix scélérat), qui exile lui-même.
      const owner = effect.libraryOf === "event" ? eventPlayer : effect.libraryOf ? (c.controllers[effect.libraryOf.controllerOf] ? g.players[c.controllers[effect.libraryOf.controllerOf]!] : undefined) : caster;
      // Wild Magic Surge : les types du permanent détruit, relus sur sa carte (information connue en dernier).
      const sharedTypes = effect.sharesTypeWith !== undefined ? (() => {
        const t = targets[effect.sharesTypeWith!];
        const tc = t?.kind === "card" ? g.cards[t.id] : undefined;
        const tl = tc ? (g.cardData[tc.cardId]?.faces?.[tc.faceIndex]?.typeLine ?? g.cardData[tc.cardId]?.typeLine ?? "") : "";
        return ["Artifact", "Creature", "Enchantment", "Land", "Planeswalker", "Battle"].filter((x) => new RegExp(`\\b${x}\\b`).test(tl));
      })() : undefined;
      if (!owner || owner.hasConceded) break;
      // « Exile cards from the top … until » : les autres cartes restent en exil (`restExile`), sauf « Put the rest … on the bottom ».
      for (const libId of [...owner.zones.library]) {
        revealed.push(libId);
        addRevealed(g, g.cards[libId]!, g.turnOrder);
        const d = g.cardData[g.cards[libId]!.cardId];
        const f = d?.faces?.[0] ?? d;
        const subOk = (st: string) => !!f && typeLineHasCreatureType(f.typeLine, f.oracleText ?? "", st);
        const has = effect.anyOf
          ? !!f && (effect.anyOf.subtypes.some(subOk) || (!!effect.anyOf.keyword && new RegExp(`^${effect.anyOf.keyword}\\b`, "im").test(f.oracleText ?? "")))
          : sharedTypes ? !!f && !RE_EPHEMERE_RITUEL.test(f.typeLine) && sharedTypes.some((t) => new RegExp(`\\b${t}\\b`).test(f.typeLine)) : f ? (effect.notTypes ? !effect.notTypes.some((t) => new RegExp(`\\b${t}\\b`, "i").test(f.typeLine)) : (effect.types.length === 0 && !!effect.subtype || effect.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(f.typeLine))) && (!effect.subtype || subOk(effect.subtype))) : false;
        const mvOk = (effect.minMv === undefined || (d?.manaValue ?? 0) >= effect.minMv) && (effect.maxMv === undefined || (d?.manaValue ?? 0) <= effect.maxMv);
        if ((effect.not ? !has : has) && mvOk) {
          hit = libId;
          break;
        }
      }
      state.revealedCount = revealed.length;
      noterRevelees(g, revealed);
      const kind = effect.anyOf ? [...effect.anyOf.subtypes, ...(effect.anyOf.keyword ? [effect.anyOf.keyword] : [])].join(" ou ") : [effect.types.map(typeFr).join(" ou "), effect.subtype].filter(Boolean).join(" ");
      const what = effect.notTypes ? `une carte ${effect.notTypes.map((t) => `non-${t}`).join(", ")}${effect.maxMv !== undefined ? ` de valeur de mana ${effect.maxMv} ou moins` : ""}` : effect.not ? `une carte non-${kind}` : `une carte ${kind}`;
      if (hit && effect.to === "cast") {
        // 608.2g : lancée pendant la résolution, depuis la bibliothèque ; non lancée, elle va dessous, mêlée au hasard aux autres cartes révélées.
        const c = g.cards[hit]!;
        const rest = revealed.filter((x) => x !== hit && g.cards[x]?.zone === "library");
        g.rngState = shuffleInPlace(rest, g.rngState);
        for (const x of rest) moveCardTo(g, x, "library", "bottom");
        c.castPermission = { free: true, turn: g.turn.number, ignoreTiming: true, fromLibrary: true, reason: sourceName, caster: caster.id };
        g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: hit, playerId: caster.id, declined: "bottom", randomBottom: rest };
        log(g, null, `${owner.name} révèle ${plural(revealed.length, "carte")} jusqu'à ${what} : ${cardName(g, c)}, qu'il peut lancer sans payer son coût.`);
        break;
      }
      if (hit) {
        // Songbirds' Blessing : « You may put that card onto the battlefield. If you don't, put it into your hand. »
        const to = effect.optional && effect.to === "battlefield" && askReplacementChoice(caster.id, `${sourceName} : mettre ${cardName(g, g.cards[hit]!)} sur le champ de bataille ?`, [{ id: "oui", label: "Sur le champ de bataille" }, { id: "non", label: "Dans ma main" }], "oui") !== "oui" ? "hand" : effect.to;
        const taken = moveCardTo(g, hit, to === "cast" ? "hand" : to, "top", { controllerId: effect.takeControl ? caster.id : owner.id, ...(to === "battlefield" && (effect.tapped || effect.attacking) ? { tapped: true } : {}) });
        if (to === "battlefield" && taken.zone === "battlefield") state.revealHits = [...(state.revealHits ?? []), taken.instanceId];
        // Fireflux Squad : arrive engagée et attaquante (508.4) ; son contrôleur choisit le joueur attaqué.
        if (effect.attacking && taken.zone === "battlefield" && g.combat) {
          const defender = attackDefender(g, ability?.sourceId, taken.controllerId, cardName(g, taken));
          if (defender) g.combat.attackers[taken.instanceId] = defender;
        }
        log(g, null, `${owner.name} révèle ${plural(revealed.length, "carte")} jusqu'à ${what}${effect.minMv !== undefined ? ` de valeur de mana ${effect.minMv} ou plus` : ""} : ${cardName(g, taken)} ${to === "hand" ? "va dans sa main" : to === "exile" ? "est exilée" : to === "graveyard" ? "va au cimetière" : `arrive sur le champ de bataille${effect.attacking ? " engagée et attaquante" : effect.tapped ? " engagée" : ""}`}.`);
        if (effect.to === "exile" && taken.zone === "exile") {
          if (ability?.sourceId) taken.exiledWith = ability.sourceId;
          if (effect.timeCounters) {
            addCounters(g, taken, "time", effect.timeCounters);
            log(g, null, `${cardName(g, taken)} reçoit ${plural(effect.timeCounters, "marqueur de temps", "marqueurs de temps")}.`);
          }
          if (effect.gainSuspend && !hasSuspend(g, taken)) {
            taken.gainsSuspend = true;
            log(g, null, `${cardName(g, taken)} gagne la suspension.`);
          }
          if (effect.playWhileSource) {
            const holder = ability?.sourceId ?? source.instanceId;
            taken.castPermission = { free: false, turn: g.turn.number, reason: sourceName, caster: caster.id, lands: true, whileOnBattlefield: holder };
            log(g, null, `${caster.name} peut jouer ${cardName(g, taken)} tant que ${sourceName} reste sur le champ de bataille.`);
          }
          state.exiledThisWay = [taken.instanceId];
          state.revealHits = [...(state.revealHits ?? []), taken.instanceId];
        }
      } else log(g, null, `${owner.name} révèle toute sa bibliothèque sans trouver de carte voulue.`);
      announceReveal(g, owner.id, revealed);
      const rest = revealed.filter((x) => x !== hit && g.cards[x]?.zone === "library");
      if (effect.restExile) {
        for (const x of rest) moveCardTo(g, x, "exile", "top");
        break;
      }
      if (effect.restGraveyard) {
        for (const x of rest) moveCardTo(g, x, "graveyard", "top");
        if (rest.length > 0) log(g, null, `${owner.name} met ${plural(rest.length, "carte révélée", "cartes révélées")} dans son cimetière.`);
        break;
      }
      if (effect.shuffleRest) {
        shuffleLibrary(g, owner);
        log(g, null, `${owner.name} mélange sa bibliothèque.`);
        break;
      }
      g.rngState = shuffleInPlace(rest, g.rngState);
      // Ryan Sinclair : la carte trouvée, si elle n'est pas lancée (`castFree.rest`), se mêle au hasard à celles mises dessous ici.
      state.revealedToBottom = rest.map((x) => moveCardTo(g, x, "library", "bottom").instanceId);
      break;
    }
    case "revealedDamagesOpponents": {
      const hit = (state.revealHits ?? []).map((id) => g.cards[id]).find((x) => x?.zone === "battlefield");
      if (!hit || !hasCreatureType(g, hit, effect.subtype)) break;
      const power = Math.max(0, creatureStats(g, hit).power);
      for (const p of opponentsOf(g, caster.id)) dealDamage(g, cardName(g, hit), { kind: "player", id: p.id }, power, { ...c.damageFrom, controllerId: hit.controllerId, spell: false, sourceId: hit.instanceId, colors: [] });
      break;
    }
    case "parleyMaps": {
      // Parley : chaque joueur révèle le dessus de sa bibliothèque ; une Carte (Map) par carte non-terrain ; puis chacun pioche.
      let nonland = 0;
      for (const pid of g.turnOrder) {
        const p = g.players[pid]!;
        if (p.hasConceded) continue;
        const top = p.zones.library[0];
        if (!top) continue;
        const c = g.cards[top]!;
        addRevealed(g, c, g.turnOrder);
        announceReveal(g, pid, [top]);
        const data = g.cardData[c.cardId];
        const isLand = /\bLand\b/.test(data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "");
        if (!isLand) nonland += 1;
        log(g, null, `${p.name} révèle ${cardName(g, c)}${isLand ? "" : " (non-terrain)"}.`);
      }
      if (nonland > 0) createNamedTokens(g, caster, "Map", nonland, false);
      for (const pid of g.turnOrder) {
        const p = g.players[pid]!;
        if (!p.hasConceded) drawCards(g, p, 1);
      }
      break;
    }
    case "putFromHand": {
      const chosen = source.choices?.[effects.indexOf(effect)] ?? [];
      // Shadowfax : le défenseur est fixé avant que les créatures n'arrivent.
      // Zara : « attacking that player or a planeswalker they control » : le contrôleur choisit parmi le joueur défenseur et ses planeswalkers (508.4).
      const zaraTarget = effect.fromDefenderHand && ability && g.combat ? g.combat.attackers[ability.sourceId] : undefined;
      const zaraWalker = effect.fromDefenderHand && ability ? g.combat?.attackTargets?.[ability.sourceId] : undefined;
      const defender = effect.fromDefenderHand ? zaraTarget : effect.sameDefender && ability && g.combat ? g.combat.attackers[ability.sourceId] : effect.attacking ? attackDefender(g, self?.instanceId, caster.id) : undefined;
      for (const id of effect.any ? chosen : chosen.slice(0, effect.upTo ?? 1)) {
        const c = g.cards[id];
        if (!c || c.zone !== "hand") continue;
        // The First Tyrannic War : arrive avec des marqueurs si le coût de mana de la carte contient {X} (remplacement à l'arrivée, 614.1c).
        if (effect.counters && (!effect.counters.ifManaCostX || /\{X\}/.test(g.cardData[c.cardId]?.manaCost ?? ""))) {
          const n = amountOf(effect.counters.count);
          if (n > 0) editCardOf(g, c).enterExtraCounters = [...(c.enterExtraCounters ?? []), { kind: effect.counters.kind, n }];
        }
        const entered = moveCardTo(g, c.instanceId, "battlefield", "top", { controllerId: caster.id });
        if (effect.haste) grantKeywords(g, entered, ["haste"]);
        // « Sacrifice it at the beginning of the next end step » : capacité retardée de l'effet (603.7), pas une capacité du permanent.
        if (effect.sacrificeAtEnd && entered.zone === "battlefield") addDelayedAction(g, { action: "sacrifice", cardIds: [entered.instanceId], controllerId: caster.id, player: "any" });
        if (effect.attacking || effect.tapped) entered.tapped = true;
        if (defender && g.combat && entered.zone === "battlefield") {
          // `attackers` désigne toujours un joueur ; le planeswalker attaqué va dans `attackTargets`.
          g.combat.attackers[entered.instanceId] = defender;
          const pick = effect.fromDefenderHand ? defenseurDe(g, caster.id, defender, zaraWalker, cardName(g, entered)) : defender;
          if (pick !== defender) (g.combat.attackTargets ??= {})[entered.instanceId] = pick;
        }
        if (effect.returnAtEnd && entered.zone === "battlefield") addDelayedAction(g, { action: "returnHand", cardIds: [entered.instanceId], controllerId: caster.id, player: "any" });
        const how = effect.haste ? " avec la célérité" : defender && g.combat ? `, engagé(e) et attaquant ${g.players[defender]!.name}` : effect.attacking ? ", engagé(e)" : "";
        log(g, null, `${caster.name} met ${cardName(g, entered)} sur le champ de bataille${how}.`);
      }
      break;
    }
    case "voyageStart": {
      const self = ability ? g.cards[ability.sourceId] : undefined;
      if (!self || self.zone !== "battlefield" || !ability?.accepted) break;
      const moved = moveCardTo(g, self.instanceId, "exile", "top");
      moved.voyage = 0;
      log(g, null, `${cardName(g, moved)} s'exile et part en voyage.`);
      break;
    }
    case "voyage": {
      const self = ability ? g.cards[ability.sourceId] : undefined;
      if (!self || self.zone !== "exile" || self.voyage === undefined) break;
      if (ability?.accepted) {
        self.voyage += 1;
        log(g, null, `${cardName(g, self)} reçoit un marqueur voyage (${self.voyage}).`);
        break;
      }
      const x = self.voyage;
      delete self.voyage;
      const back = moveCardTo(g, self.instanceId, "battlefield", "top", { controllerId: self.ownerId });
      addCounters(g, back, "+1/+1", x);
      log(g, null, `${cardName(g, back)} revient du voyage avec ${plural(x, "marqueur +1/+1", "marqueurs +1/+1")}.`);
      drawCards(g, g.players[back.controllerId]!, x);
      break;
    }
    case "manifest": {
      const fois = effect.nombre === undefined ? 1 : Math.max(0, amountOf(effect.nombre));
      for (const p of whoOf(effect.who).flatMap((x) => Array.from({ length: fois }, () => x))) {
        // 701.40a / 701.58a : une carte de la main, choisie quand l'effet s'applique (choix caché aux autres joueurs).
        const hand = p.zones.hand;
        const top = effect.fromHand
          ? hand.length > 1
            ? hand[Number(askReplacementChoice(p.id, `${effect.cloak ? "Masquer" : "Manifester"} : choisis une carte de ta main`, hand.map((id, i) => ({ id: String(i), cardId: id, label: cardName(g, g.cards[id]!) })), "0", true))]
            : hand[0]
          : (effect.libraryOf ? whoOf(effect.libraryOf)[0] : p)?.zones.library[0];
        if (!top) continue;
        const moved = moveCardTo(g, top, "battlefield", "top", { controllerId: p.id, faceDown: true });
        moved.revealedTo = [p.id];
        moved.manifested = effect.cloak ? "cloak" : "manifest";
        const what = effect.fromHand ? "une carte de sa main" : "la carte du dessus de sa bibliothèque";
        log(g, null, effect.cloak ? `${p.name} masque ${what} (créature 2/2 face cachée avec la garde {2}).` : `${p.name} manifeste ${what} (créature 2/2 face cachée).`);
      }
      break;
    }
    case "shuffleHandGraveyard": {
      // Immortus : chaque joueur met sa main et son cimetière dans sa bibliothèque, puis la mélange.
      for (const p of whoOf(effect.who)) {
        const ids = [...p.zones.hand, ...p.zones.graveyard];
        for (const id of ids) moveCardTo(g, id, "library", "top");
        shuffleLibrary(g, p);
        log(g, null, `${p.name} mélange sa main et son cimetière (${plural(ids.length, "carte")}) dans sa bibliothèque.`);
      }
      break;
    }
    case "shuffleHandDraw": {
      // Winds of Change : chaque joueur mélange sa main dans sa bibliothèque (103.3 : mélange), puis pioche autant de cartes qu'il en a mélangé (tous mélangent avant que quiconque pioche).
      const counts = whoOf(effect.who).map((p) => {
        const ids = [...p.zones.hand];
        for (const id of ids) moveCardTo(g, id, "library", "top");
        shuffleLibrary(g, p);
        log(g, null, `${p.name} mélange sa main (${plural(ids.length, "carte")}) dans sa bibliothèque.`);
        return { p, n: ids.length };
      });
      for (const { p, n } of counts) drawCards(g, p, n);
      break;
    }
    case "wheelHand": {
      for (const p of whoOf(effect.who)) {
        const n = p.zones.hand.length;
        // Mindmoil : « in any order » : le joueur choisit (401.4) ; la première choisie est la plus haute.
        const ordre = effect.who === "you" ? askOrderByChoice(g, p.id, [...p.zones.hand], `${sourceName} : ta main au-dessous de ta bibliothèque`) : [...p.zones.hand];
        for (const id of ordre) moveCardTo(g, id, "library", "bottom");
        log(g, null, `${p.name} met ${plural(n, "carte")} de sa main au-dessous de sa bibliothèque.`);
        drawCards(g, p, n);
      }
      break;
    }
    case "scryPlayer": {
      // 701.22 : le joueur visé regarde les N cartes du dessus de sa bibliothèque, en met autant qu'il veut au-dessous (dans l'ordre de son choix) et le reste au-dessus (dans l'ordre de son choix).
      for (const p of whoOf(effect.who)) {
        const regard = regardRemplace(g, p, Math.max(0, amountOf(effect.count)));
        const n = Math.min(regard ?? 0, p.zones.library.length);
        if (n === 0) continue;
        const looked = p.zones.library.slice(0, n);
        log(g, null, `${p.name} regarde ${plural(n, "carte")} du dessus de sa bibliothèque (regard ${n}).`);
        const top: CardInstanceId[] = [];
        const bottom: CardInstanceId[] = [];
        looked.forEach((id, k) => {
          const where = askReplacementChoice(p.id, `${sourceName} : ${cardName(g, g.cards[id]!)} (carte ${k + 1} sur ${n}) : au-dessus ou au-dessous de ta bibliothèque ?`, [{ id: "top", label: "Au-dessus" }, { id: "bottom", label: "Au-dessous" }], "top", true);
          (where === "bottom" ? bottom : top).push(id);
        });
        const order = (ids: CardInstanceId[], what: string): CardInstanceId[] => {
          const left = [...ids];
          const out: CardInstanceId[] = [];
          while (left.length > 1) {
            const pick = askReplacementChoice(p.id, `${sourceName} : ${what} : choisis la première parmi celles qui restent (place ${out.length + 1} sur ${ids.length})`, left.map((id) => ({ id, label: cardName(g, g.cards[id]!) })), left[0]!, true);
            out.push(pick);
            left.splice(left.indexOf(pick), 1);
          }
          return [...out, ...left];
        };
        const topOrdered = order(top, "ordre des cartes remises au-dessus");
        const bottomOrdered = order(bottom, "ordre des cartes mises au-dessous");
        p.zones.library.splice(0, n, ...topOrdered);
        p.zones.library.push(...bottomOrdered);
        log(g, null, `${p.name} garde ${plural(topOrdered.length, "carte")} au-dessus et en met ${bottomOrdered.length} au-dessous.`);
        noteScry(g, p, n);
      }
      break;
    }
    case "scry":
      // En premier effet : déjà fait avant la résolution (voir startScry).
      // Surveillance en dernier (Price of Fame), ou mode choisi après un autre : la résolution s'arrête à la fin en attendant le choix du joueur.
      // The Scarab God : « … and you scry X, where X is the number of Zombies you control » (X compté à la résolution).
      // Au milieu ou à la fin d'une résolution : déjà fait à son tour (`lancerRegard`). Reste un effet imbriqué, fait à la fin.
      if (!(c.principal && source.pause) && (effect.surveil || effect.after) && !source.scry) startLateSurveil(g, source, caster, effect.countOf !== undefined ? Math.max(0, amountOf(effect.countOf)) : effect.count, !!effect.surveil);
      break;
    case "search": {
      // The Five Doctors : sorte kickée → champ de bataille au lieu de la main.
      const sEff = effect.kickedTo && source.kicked ? { ...effect, to: effect.kickedTo } : effect;
      let chosen = source.choices?.[effects.indexOf(effect)] ?? [];
      const finder = sEff.who ? (whoOf(sEff.who)[0] ?? caster) : caster;
      // Scapeshift : « up to that many » : autant que de permanents sacrifiés par l'effet précédent, choisis un à un (le joueur peut s'arrêter).
      if (sEff.thatMany) {
        const limit = Math.max(0, state.sacrificedCount ?? 0);
        const picked: CardInstanceId[] = [];
        while (picked.length < limit) {
          const pool = (fouillable(g, finder.id, finder.id) ?? []).filter((id) => !picked.includes(id) && g.cards[id] && typeLineMatches((g.cardData[g.cards[id]!.cardId]?.faces?.[0]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? "").toLowerCase(), sEff.types));
          if (pool.length === 0) break;
          const pick = askReplacementChoice(finder.id, `${sourceName} : choisir une carte de ta bibliothèque (${picked.length} choisie${picked.length > 1 ? "s" : ""} sur ${limit} au plus) ?`, [{ id: "stop", label: picked.length > 0 ? "Terminer" : "Ne rien prendre" }, ...pool.map((id) => ({ id, label: cardName(g, g.cards[id]!) }))], "stop");
          if (pick === "stop") break;
          picked.push(pick);
        }
        chosen = picked;
      }
      if (sEff.to === "exile") state.exiledThisWay = [];
      // Archivist of Oghma : « whenever an opponent searches their library » (le joueur fouille sa propre bibliothèque, même s'il ne trouve rien).
      if (sEff.libraryOf === undefined) emit(g, { type: "searched", playerId: source.searchedBy ?? finder.id });
      const revealedToHand: CardInstanceId[] = [];
      if (sEff.castFree) {
        // Sunforger : la carte trouvée reste dans la bibliothèque ; elle se lance gratuitement pendant la résolution (608.2g), sinon elle y reste (mêlée ensuite).
        const found = g.cards[chosen[0] ?? ""];
        if (found && found.zone === "library") {
          editCard(g, found.instanceId).castPermission = { free: true, turn: g.turn.number, ignoreTiming: true, fromLibrary: true, reason: sourceName, caster: finder.id };
          g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: found.instanceId, playerId: finder.id, declined: "stay" };
          log(g, null, `${finder.name} trouve ${cardName(g, found)} dans sa bibliothèque et peut la lancer sans payer son coût.`);
        } else log(g, null, `${finder.name} ne trouve aucune carte à lancer.`);
        break;
      }
      for (const id of chosen) {
        const c = g.cards[id];
        if (!c || (c.zone !== "library" && !(sEff.alsoGraveyard && c.zone === "graveyard" && c.ownerId === finder.id))) continue;
        if (c.zone === "graveyard") state.foundInGraveyard = true;
        const name = cardName(g, c);
        const owner = g.players[c.ownerId]!;
        if (source.searchedBy && c.ownerId === source.searchedBy) {
          // Opposition Agent : le joueur contrôlé exile chaque carte qu'il trouve ; son contrôleur peut la jouer (mana de toute couleur).
          const boss = searchHijacker(g, source.searchedBy) ?? caster.id;
          const exiled = moveCardTo(g, id, "exile", "top");
          addRevealed(g, exiled, g.turnOrder);
          exiled.castPermission = { free: false, turn: g.turn.number, lasting: true, ignoreTiming: false, lands: true, anyColor: true, caster: boss, reason: "Opposition Agent" };
          log(g, null, `${g.players[boss]!.name} contrôle ${g.players[source.searchedBy]!.name} pendant sa recherche : ${name} est exilée, ${g.players[boss]!.name} peut la jouer en dépensant du mana comme s'il était de n'importe quelle couleur.`);
          continue;
        }
        if (sEff.to === "libraryTop") {
          // Vampiric Tutor : on mélange la bibliothèque, puis la carte trouvée est mise dessus (701.19 : mélanger, puis la mettre sur le dessus).
          const rest = owner.zones.library.filter((x) => x !== id);
          g.rngState = shuffleInPlace(rest, g.rngState);
          owner.zones.library = [id, ...rest];
          // Enlightened Tutor, Worldly Tutor : « reveal it » : tous les joueurs voient la carte trouvée (701.20a).
          if (sEff.reveal) announceReveal(g, finder.id, [id]);
          log(g, null, sEff.reveal ? `${owner.name} révèle ${name}, mélange sa bibliothèque et met ${name} sur le dessus.` : `${owner.name} prend une carte dans sa bibliothèque, la mélange et met la carte trouvée sur le dessus.`);
          continue;
        }
        // Dina's Guidance : la carte est révélée, puis son contrôleur choisit sa main ou son cimetière.
        if (sEff.orGraveyard && sEff.to === "hand" && c.zone === "library") {
          if (sEff.reveal) announceReveal(g, finder.id, [id]);
          const dest = askReplacementChoice(finder.id, `${sourceName} : mettre ${name} dans ta main ou dans ton cimetière ?`, [{ id: "hand", label: "Dans ma main", cardId: id }, { id: "graveyard", label: "Dans mon cimetière", cardId: id }], "hand");
          moveCardTo(g, id, dest === "graveyard" ? "graveyard" : "hand", "top");
          log(g, null, `${finder.name} ${sEff.reveal ? "révèle " + name + " et " : ""}met ${dest === "graveyard" ? "la carte trouvée dans son cimetière" : "la carte trouvée dans sa main"}.`);
          continue;
        }
        if (sEff.to === "graveyard") moveCardTo(g, id, "graveyard", "top");
        else if (sEff.to === "exile") {
          // Face cachée : seul le lanceur voit la carte.
          const exiled = moveCardTo(g, id, "exile", "top");
          if (sEff.faceUp) addRevealed(g, exiled, g.turnOrder);
          else exiled.revealedTo = [caster.id];
          state.exiledThisWay.push(id);
          exiled.exiledWith = ability?.sourceId ?? source.instanceId;
        } else if ((sEff.to === "hand" && !(sEff.landToBattlefieldTapped && /\bLand\b/.test(faceTypeLine(g, c, 0)))) || (sEff.split && id !== chosen[0])) {
          moveCardTo(g, id, "hand", "top");
          if (sEff.reveal) revealedToHand.push(id);
        }
        else {
          const entered = moveCardTo(g, id, "battlefield", "top", { controllerId: sEff.yourControl ? caster.id : owner.id, tapped: sEff.tapped ?? !!sEff.landToBattlefieldTapped });
          if (entered.zone === "battlefield") {
            // Nahiri, the Harbinger : « It gains haste. Return it to your hand at the beginning of the next end step. »
            c_noteObject(entered.instanceId);
            if (sEff.haste) addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [entered.instanceId], mod: { kind: "keywords", keywords: ["haste"] } });
          }
          // Fabled Passage : quatre terrains ou plus après l'arrivée → la terre est dégagée.
          if (sEff.untapIfLands !== undefined && entered.tapped) {
            const lands = Object.values(g.cards).filter((x) => x.zone === "battlefield" && x.controllerId === owner.id && /\bLand\b/.test(faceTypeLine(g, x, x.faceIndex))).length;
            if (lands >= sEff.untapIfLands) {
              untap(g, entered);
              log(g, null, `${owner.name} contrôle ${lands} terrains : ${name} est dégagée.`);
            }
          }
        }
        const taken = sEff.to === "graveyard" ? "met une carte de sa bibliothèque au cimetière" : sEff.to === "exile" ? `exile une carte de la bibliothèque de ${owner.name} face cachée` : sEff.reveal || sEff.to === "battlefield" ? `prend ${name}` : "prend une carte";
        log(g, null, `${sEff.to === "exile" ? caster.name : owner.name} ${taken}${sEff.to === "exile" || sEff.to === "graveyard" ? "" : state.foundInGraveyard ? " dans son cimetière" : " dans sa bibliothèque"}.`);
      }
      // « reveal it/them, put it into your hand » : les adversaires voient les cartes prises (701.20a).
      if (revealedToHand.length > 0) announceReveal(g, finder.id, revealedToHand);
      if (chosen.length === 0) log(g, null, `${finder.name} ne prend aucune carte dans sa bibliothèque.`);
      break;
    }
    case "shuffle": {
      // « You may search … then shuffle » : sans recherche, pas de mélange (701.23).
      {
        const i = effects.indexOf(effect);
        const prev = effects.slice(0, i).map((e, j) => ({ e, j })).reverse().find(({ e }) => e.type === "search");
        if (prev && searchDeclined(source, prev.j)) break;
      }
      // Finale of Devastation : « If you search your library this way, shuffle » : seulement si le joueur a choisi de fouiller sa bibliothèque.
      if (effect.ifLibrarySearched) {
        const i = effects.indexOf(effect);
        const search = effects.slice(0, i).map((e, j) => ({ e, j })).reverse().find(({ e }) => e.type === "search");
        if (search && searchZones(source, search.j) === "graveyard") break;
      }
      // Sans joueur désigné, ou si la cible joueur est devenue illégale : le lanceur mélange (comportement d'origine) ; « each player » mélange chacun.
      const players = effect.who ? whoOf(effect.who) : [];
      const fallback = !effect.who || (typeof effect.who === "object" && "target" in effect.who);
      for (const who of players.length > 0 || !fallback ? players : [caster]) {
        shuffleLibrary(g, who);
        log(g, null, `${who.name} mélange sa bibliothèque.`);
      }
      break;
    }
    case "revealHand":
      // Mindclaw Shaman : déjà révélée au moment du choix du sort à lancer (`castFromHandFree.revealedOf`).
      if (source.revealedHandFirst) break;
      for (const p of whoOf(effect.who)) {
        if (effect.look) {
          // Regarder n'est pas révéler : seul le lanceur voit la main.
          for (const id of p.zones.hand) addRevealed(g, g.cards[id]!, [caster.id]);
          announceReveal(g, p.id, p.zones.hand, [caster.id], `Main de ${p.name}`);
          log(g, null, `${caster.name} regarde la main de ${p.name}.`);
          continue;
        }
        for (const id of p.zones.hand) addRevealed(g, g.cards[id]!, g.turnOrder);
        announceReveal(g, p.id, p.zones.hand, g.turnOrder, `Main de ${p.name}`);
        log(g, null, `${p.name} révèle sa main : ${p.zones.hand.map((id) => cardName(g, g.cards[id]!)).join(", ") || "aucune carte"}.`);
      }
      break;
    case "exileRevealedEach": {
      // 610.3b : si la source a déjà quitté le champ de bataille, rien n'est exilé.
      const holder = ability ? g.cards[ability.sourceId] : self;
      if (!holder || holder.zone !== "battlefield") break;
      for (const p of opponentsOf(g, caster.id)) {
        const options = p.zones.hand.filter((id) => typeLineMatches(g.cardData[g.cards[id]!.cardId]?.faces?.[0]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? "", effect.types));
        if (options.length === 0) continue;
        const pick = options.length === 1 ? options[0]! : askReplacementChoice(caster.id, `${sourceName} : quelle carte de ${p.name} exiler ?`, options.map((id) => ({ id, label: cardName(g, g.cards[id]!) })), options[0]!);
        const name = cardName(g, g.cards[pick]!);
        const moved = moveCardTo(g, pick, "exile", "top");
        if (moved.zone !== "exile") continue;
        moved.exiledWith = holder.instanceId;
        moved.exiledUntilLeaves = holder.instanceId;
        moved.exiledUntilLeavesFrom = "hand";
        log(g, null, `${caster.name} exile ${name} de la main de ${p.name} jusqu'à ce que ${cardName(g, holder)} quitte le champ de bataille.`);
      }
      break;
    }
    case "chooseDiscard": {
      const chosen = source.choices?.[effects.indexOf(effect)] ?? [];
      // 610.3b : si la source a déjà quitté le champ de bataille, rien n'est exilé.
      const holder = ability ? g.cards[ability.sourceId] : self;
      if (effect.untilLeaves && (!holder || holder.zone !== "battlefield")) break;
      for (const id of chosen) {
        const c = g.cards[id];
        if (!c || (c.zone !== "hand" && !(effect.orGraveyard && c.zone === "graveyard"))) continue;
        const name = cardName(g, c);
        const depuisCimetiere = c.zone === "graveyard";
        if (effect.exile) {
          const moved = moveCardTo(g, id, "exile", "top");
          if (moved.zone === "exile") {
            if (ability) moved.exiledWith = ability.sourceId;
            if (effect.untilLeaves && holder) {
              moved.exiledUntilLeaves = holder.instanceId;
              moved.exiledUntilLeavesFrom = "hand";
            }
            state.exiledThisWay.push(moved.instanceId);
          }
          log(g, null, `${name} est exilé(e) ${depuisCimetiere ? "du cimetière" : "de la main"} de ${g.players[c.ownerId]!.name} (${sourceName}).`);
          continue;
        }
        if (effect.vers !== undefined) {
          const proprio = g.players[c.ownerId]!;
          moveCardTo(g, id, "library", "top");
          if (effect.vers === "melange") shuffleLibrary(g, proprio);
          else if (typeof effect.vers === "number") {
            const [dessus, ...reste] = proprio.zones.library;
            proprio.zones.library = [...reste.slice(0, effect.vers - 1), dessus!, ...reste.slice(effect.vers - 1)];
          }
          log(g, null, `${name} va ${effect.vers === "melange" ? "dans" : "sur"} la bibliothèque de ${proprio.name}${typeof effect.vers === "number" ? ` (${effect.vers}e carte depuis le dessus)` : ""}.`);
          continue;
        }
        discardCard(g, id);
        log(g, null, `${g.players[c.ownerId]!.name} défausse ${name}.`);
      }
      break;
    }
    case "discardHand":
      for (const p of whoOf(effect.who)) {
        const n = p.zones.hand.length;
        discardCards(g, [...p.zones.hand]);
        if (n > 0) log(g, null, `${p.name} défausse sa main (${plural(n, "carte")}).`);
      }
      break;
    case "revealTopLoseLifeRepeat":
    case "sacrificeSharedOpponents":
    case "lifeUnlessSacrificeOrDiscard":
      // Déjà joués pendant la résolution (voir startCardChoice).
      break;
    case "discardHandDraw": {
      // Tous défaussent d'abord, puis tous piochent autant de cartes moins `minus` (au moins zéro).
      const counts = whoOf(effect.who).filter((p) => !effect.optional || askReplacementChoice(p.id, `${sourceName} : défausser toute ta main puis piocher autant de cartes ?`, [{ id: "yes", label: "Défausser et piocher" }, { id: "no", label: "Ne pas défausser" }], p.zones.hand.length > 1 ? "yes" : "no") === "yes").map((p) => {
        const n = p.zones.hand.length;
        discardCards(g, [...p.zones.hand]);
        if (n > 0) log(g, null, `${p.name} défausse sa main (${plural(n, "carte")}).`);
        return { p, n };
      });
      state.mainsJetees = counts.map(({ p }) => p.id);
      // Your Plans Mean Nothing : « Each opponent draws … Then if you discarded a card this way, draw seven cards. »
      const others = effect.selfDraw === undefined ? counts : counts.filter(({ p }) => p.id !== caster.id);
      for (const { p, n } of others) drawCards(g, p, effect.pioche ?? Math.max(0, n - effect.minus));
      if (effect.selfDraw !== undefined && counts.some(({ p, n }) => p.id === caster.id && n > 0)) drawCards(g, caster, effect.selfDraw);
      break;
    }
    case "shuffleSelfAndGraveyard": {
      const self2 = ability ? g.cards[ability.sourceId] : undefined;
      const owner = self2 ? g.players[self2.ownerId]! : caster;
      if (self2 && (self2.zone === "battlefield" || self2.zone === "graveyard")) moveCardTo(g, self2.instanceId, "library", "top");
      for (const id of [...owner.zones.graveyard]) moveCardTo(g, id, "library", "top");
      shuffleLibrary(g, owner);
      log(g, null, `${owner.name} mélange son cimetière dans sa bibliothèque.`);
      break;
    }
    case "mill":
      state.milledThisWay = [];
      for (const p of whoOf(effect.who)) {
        const n = nombreMeule(g, p.id, effect.moitie ? halve(p.zones.library.length, effect.moitie) : effect.count === "theirHand" ? p.zones.hand.length : amountOf(effect.count, p));
        let milled = 0;
        const ids: CardInstanceId[] = [];
        for (let i = 0; i < n && p.zones.library.length > 0; i++) {
          const id = p.zones.library[0]!;
          millTop(g, p);
          state.milledThisWay.push(id);
          ids.push(id);
          milled++;
        }
        log(g, null, `${p.name} meule ${plural(milled, "carte")}.`);
        emitMilled(g, p.id, ids);
      }
      state.top = nouveauDessus(state.milledThisWay, "graveyard");
      break;
    case "fromGraveyard": {
      const c = card(effect.target);
      if (!c || c.zone !== (effect.fromExile ? "exile" : "graveyard")) break;
      const name = cardName(g, c);
      // Emeria Shepherd : sur le champ de bataille si le joueur l'a choisi (terrain de l'événement du bon type), sinon en main.
      const to = effect.battlefieldIfEvent ? ((source.choices?.[effects.indexOf(effect)]?.length ?? 0) > 0 ? "battlefield" : "hand") : effect.siValeurMax !== undefined && (g.cardData[c.cardId]?.manaValue ?? 0) > amountOf(effect.siValeurMax) ? "hand" : effect.to;
      if (to === "libraryTop") {
        moveCardTo(g, c.instanceId, "library", "top");
        log(g, null, `${name} est mise sur le dessus de la bibliothèque de ${g.players[c.ownerId]!.name}.`);
      } else if (to === "libraryBottom") {
        // 401.4 : les cartes visées ensemble (Bow of Nylea) partent dans l'ordre choisi par leur propriétaire, toutes au premier effet de la suite.
        const i = effects.indexOf(effect);
        let first = i;
        while (first > 0 && effects[first - 1]?.type === "fromGraveyard" && (effects[first - 1] as typeof effect).to === "libraryBottom") first--;
        const run = graveyardBottomRun(g, effects, first, targets, legal);
        for (const id of run.length > 1 ? inChosenOrder(source, orderKey(first), run) : [c.instanceId]) {
          const moved = g.cards[id]!;
          const movedName = cardName(g, moved);
          moveCardTo(g, id, "library", "bottom");
          log(g, null, `${movedName} est mise au-dessous de la bibliothèque de ${g.players[moved.ownerId]!.name}.`);
        }
      } else if (to === "hand") {
        moveCardTo(g, c.instanceId, "hand", "top");
        log(g, null, `${name} retourne dans la main de ${g.players[c.ownerId]!.name}.`);
      } else {
        const controllerId = effect.yourControl || c.ownerId === caster.id ? caster.id : c.ownerId;
        // « attached to ~ » : sans hôte, une Aura reste au cimetière (303.4i) ; un Équipement revient sans être attaché (301.5c).
        const aura = effect.attach === "source" && /\bAura\b/.test(currentTypeLine(g, c));
        if (aura && (!self || self.zone !== "battlefield" || !peutEnchanter(g, c, self, controllerId))) break;
        const entered = moveCardTo(g, c.instanceId, "battlefield", "top", { controllerId, ...(effect.tapped ? { tapped: true } : {}) });
        if (effect.attach && entered.zone === "battlefield" && self?.zone === "battlefield") {
          if (effect.attach === "sourceToIt") attachByEffect(g, self, { kind: "card", card: entered });
          else if (aura) enchanter(g, entered, self);
          else attachByEffect(g, entered, { kind: "card", card: self });
        }
        if (effect.counters && entered.zone === "battlefield" && addCounters(g, entered, effect.counters.kind, effect.counters.n) > 0) (state.counteredThisWay ??= []).push({ id: entered.instanceId, kind: effect.counters.kind, by: entered.controllerId });
        if (effect.attacking && entered.zone === "battlefield" && g.combat) {
          const defender = attackDefender(g, undefined, entered.controllerId, cardName(g, entered));
          if (defender) g.combat.attackers[entered.instanceId] = defender;
        }
        if (effect.finality) setCounter(g, entered, FINALITY, (entered.counters[FINALITY] ?? 0) + 1);
        if (effect.extraCounter && entered.zone === "battlefield" && hasCreatureType(g, entered, effect.extraCounter.subtype)) addCounters(g, entered, effect.extraCounter.kind, 1);
        if (entered.zone === "battlefield") {
          c_noteObject(entered.instanceId);
          // My Undead Horde Awakens : « a creature put onto the battlefield with this scheme » est relue par une autre capacité de la source (607.2).
          const holder = ability ? g.cards[ability.sourceId] : undefined;
          if (holder && /\bput onto the battlefield with this scheme\b/i.test(g.cardData[holder.cardId]?.oracleText ?? "")) editCardOf(g, holder).putWith = [...(holder.putWith ?? []), { id: entered.instanceId, moves: entered.moves ?? 0 }];
          if (effect.haste) addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [entered.instanceId], mod: { kind: "keywords", keywords: ["haste"] } });
          if (effect.exileIfLeaves) entered.exileIfLeavesBattlefield = true;
          // The Master, Transcendent : « It's a green Mutant with base power and toughness 3/3 » (couches 4, 5 et 7b, 613.1).
          const b = effect.becomes;
          if (b) {
            const at = [entered.instanceId];
            if (b.creatureTypes) addContinuousEffect(g, { layer: 4, duration: { type: "forever" }, affected: at, mod: { kind: "addSubtypes", subtypes: b.creatureTypes, ...(b.inAddition ? {} : { replaceCreatureTypes: true }) } });
            if (b.colors) addContinuousEffect(g, { layer: 5, duration: { type: "forever" }, affected: at, mod: b.inAddition ? { kind: "addColors", colors: b.colors } : { kind: "setColors", colors: b.colors } });
            if (b.power !== undefined) addContinuousEffect(g, { layer: "7b", duration: { type: "forever" }, affected: at, mod: { kind: "basePT", power: b.power, toughness: b.toughness } });
          }
        }
        log(g, null, `${name} arrive sur le champ de bataille sous le contrôle de ${g.players[entered.controllerId]?.name ?? caster.name}${effect.finality ? " avec un marqueur de finalité" : ""}.`);
      }
      break;
    }
    case "reanimateAttach": {
      // Animate Dead / Necromancy : l'Aura doit être encore sur le champ de bataille (même objet) ; la carte enchantée ou ciblée revient sous notre contrôle.
      let aura = self && self.zone === "battlefield" && (ability?.sourceMoves === undefined || (self.moves ?? 0) === ability.sourceMoves) ? self : undefined;
      const c = effect.target !== undefined ? card(effect.target) : aura?.attachedTo ? g.cards[aura.attachedTo] : undefined;
      if (!aura) break;
      aura = editCardOf(g, aura);
      delete aura.reanimated;
      if (effect.becomeAura) {
        // Necromancy : « it becomes an Aura » (couche 4, tant qu'elle reste sur le champ de bataille).
        addContinuousEffect(g, { layer: 4, duration: { type: "forever" }, affected: [aura.instanceId], mod: { kind: "addSubtypes", subtypes: ["Aura"] } });
      }
      if (!c || c.zone !== "graveyard" || !/\bCreature\b/.test(currentTypeLine(g, c))) {
        // Plus de carte à remettre : l'Aura n'enchante rien et va au cimetière (704.5m).
        log(g, null, `${cardName(g, aura)} n'a plus de carte de créature à ramener.`);
        delete aura.attachedTo;
        if (/\bAura\b/.test(currentTypeLine(g, aura))) moveCardTo(g, aura.instanceId, "graveyard", "top");
        break;
      }
      const name = cardName(g, c);
      const entered = moveCardTo(g, c.instanceId, "battlefield", "top", { controllerId: caster.id, ...(effect.tapped ? { tapped: true } : {}) });
      if (entered.zone !== "battlefield") break;
      c_noteObject(entered.instanceId);
      aura.reanimated = { id: entered.instanceId, moves: entered.moves ?? 0 };
      aura.attachedTo = entered.instanceId;
      emitAttache(g, aura);
      aura.timestamp = nextTimestamp(g);
      log(g, null, `${name} arrive sur le champ de bataille sous le contrôle de ${caster.name}, enchanté(e) par ${cardName(g, aura)}.`);
      break;
    }
    case "sacrificeReanimated": {
      // « that creature's controller sacrifices it » : la créature ramenée par cette Aura, si c'est encore le même objet.
      const aura = self ?? (ability ? g.cards[ability.sourceId] : undefined);
      const link = aura?.reanimated;
      if (!aura || !link) break;
      delete aura.reanimated;
      const c = g.cards[link.id];
      if (!c || c.zone !== "battlefield" || (c.moves ?? 0) !== link.moves) break;
      const name = cardName(g, c);
      const who = g.players[c.controllerId]!;
      if (sacrificePermanent(g, c)) log(g, null, `${who.name} sacrifie ${name} (${sourceName}).`);
      break;
    }
    case "namedRevealUntil": {
      const said = source.choices?.[effects.indexOf(effect)]?.[0]?.slice(WORD_OPTION.length) ?? "";
      if (said) log(g, null, `${caster.name} nomme « ${said} » (${sourceName}).`);
      const lib = caster.zones.library;
      const first = lib.slice(0, effect.exileFirst);
      for (const id of first) moveCardTo(g, id, "exile", "top");
      if (first.length > 0) log(g, null, `${caster.name} exile les ${plural(first.length, "carte")} du dessus de sa bibliothèque.`);
      // Révéler jusqu'à une carte du nom choisi (un nom de face compte aussi) ; les autres cartes révélées sont exilées.
      const named = (id: CardInstanceId) => {
        const d = g.cardData[g.cards[id]!.cardId];
        return !!d && (d.name === said || (d.faces ?? []).some((f) => f.name === said));
      };
      const revealed: CardInstanceId[] = [];
      let hit: CardInstanceId | undefined;
      while (lib.length > 0) {
        const id = lib[0]!;
        revealed.push(id);
        if (named(id)) {
          hit = id;
          break;
        }
        moveCardTo(g, id, "exile", "top");
      }
      if (hit) {
        const name = cardName(g, g.cards[hit]!);
        moveCardTo(g, hit, "hand", "top");
        log(g, null, `${caster.name} révèle ${plural(revealed.length, "carte")} et met ${name} dans sa main ; les autres sont exilées.`);
      } else log(g, null, `${caster.name} révèle et exile toute sa bibliothèque (${plural(revealed.length, "carte")}) sans trouver « ${said} ».`);
      break;
    }
    case "exileNamedAll": {
      // Slaughter Games, Lost Legacy, The End… : « Search [player]'s graveyard, hand, and library for any number of cards with that name and exile them » (701.23 : toutes les cartes de ce nom, dans les trois zones ; 701.23b : les cartes sont trouvées même sans bibliothèque à lire).
      let said = "";
      if ("choose" in effect.name) said = source.choices?.[effects.indexOf(effect)]?.[0]?.slice(WORD_OPTION.length) ?? "";
      else {
        const t = targets[effect.name.ofTarget];
        const named = t?.kind === "card" ? g.cards[t.id] : undefined;
        const d = named ? g.cardData[named.cardId] : undefined;
        said = named ? (named.faceIndex !== undefined && d?.faces?.[named.faceIndex] ? d.faces[named.faceIndex]!.name : (d?.name ?? "")) : "";
      }
      const who = effect.player;
      let owners: typeof caster[] = [];
      if (typeof who === "object" && ("controllerOf" in who || "ownerOf" in who)) {
        const t = targets[("controllerOf" in who ? who.controllerOf : who.ownerOf)];
        const c0 = t?.kind === "card" ? g.cards[t.id] : undefined;
        const p = c0 ? g.players["controllerOf" in who ? c0.controllerId : c0.ownerId] : undefined;
        owners = p && !p.hasConceded ? [p] : [];
      } else owners = whoOf(who as Parameters<typeof whoOf>[0]);
      for (const p of owners) {
        if (!said) continue;
        const nameOf = (id: CardInstanceId) => {
          const d = g.cardData[g.cards[id]!.cardId];
          return !!d && (d.name === said || (d.faces ?? []).some((f) => f.name === said));
        };
        const fromHand = p.zones.hand.filter(nameOf);
        // « up to four cards » : d'abord celles que le joueur a déjà (main, cimetière) ; toutes portent le même nom.
        const found = effect.max === undefined ? [...p.zones.graveyard.filter(nameOf), ...fromHand, ...p.zones.library.filter(nameOf)] : [...fromHand, ...p.zones.graveyard.filter(nameOf), ...p.zones.library.filter(nameOf)].slice(0, effect.max);
        for (const id of found) moveCardTo(g, id, "exile", "top");
        log(g, null, `${caster.name} exile ${plural(found.length, "carte")} nommée(s) « ${said} » du cimetière, de la main et de la bibliothèque de ${p.name} (${sourceName}).`);
        shuffleLibrary(g, p);
        if (effect.then === "draw") drawCards(g, p, fromHand.length);
        else if (effect.then && fromHand.length > 0) makeTokens(effect.then.token, [p], fromHand.length, false);
      }
      break;
    }
    case "exileUntilKeepOrPair": {
      // Tainted Pact : une carte à la fois ; le joueur peut la garder sauf si son nom est déjà parmi les cartes exilées ainsi.
      const seen = new Set<string>();
      let step = 0;
      while (caster.zones.library.length > 0) {
        const top = g.cards[caster.zones.library[0]!]!;
        const name = cardName(g, top);
        moveCardTo(g, top.instanceId, "exile", "top");
        step++;
        if (seen.has(name)) {
          log(g, null, `${caster.name} exile ${name}, un deuxième exemplaire du même nom : ${sourceName} s'arrête.`);
          break;
        }
        seen.add(name);
        const keep = askReplacementChoice(caster.id, `${sourceName} (carte ${step}) : mettre ${name} dans ta main ?`, [{ id: "yes", label: `Mettre ${name} dans ma main` }, { id: "no", label: "Continuer à exiler" }], "yes");
        if (keep === "yes") {
          const c = g.cards[top.instanceId];
          if (c?.zone === "exile") moveCardTo(g, c.instanceId, "hand", "top");
          log(g, null, `${caster.name} met ${name} dans sa main (${sourceName}, ${plural(step, "carte")} exilée${step > 1 ? "s" : ""}).`);
          break;
        }
        log(g, null, `${caster.name} exile ${name} et continue (${sourceName}).`);
      }
      break;
    }
    case "eachChooseTypeReturn": {
      // Les retours ont lieu en même temps, après tous les choix.
      for (const id of source.choices?.[effects.indexOf(effect)] ?? []) {
        const c = g.cards[id];
        if (c?.zone !== "graveyard") continue;
        const nom = cardName(g, c);
        moveCardTo(g, id, "hand", "top");
        log(g, null, `${g.players[c.ownerId]!.name} reprend ${nom} en main (${sourceName}).`);
      }
      break;
    }
    case "graveyardAll": {
      // « Return all … cards from your graveyard (from all graveyards) to … » : aucune cible, aucun choix.
      const spec: TargetSpec = { label: graveyardLabel(effect.filter), graveyard: effect.filter };
      const victim = effect.player !== undefined ? (legal[effect.player] && targets[effect.player]?.kind === "player" ? g.players[targets[effect.player]!.id] : undefined) : undefined;
      if (effect.player !== undefined && !victim) break;
      // Echoing Return, Moratorium Stone : la carte ciblée et toutes celles qui portent son nom (201.2), en même temps.
      let memes: string[] | undefined;
      if (effect.filter.memeNom) {
        const cible = card(effect.filter.memeNom.cible);
        if (!cible) break;
        const noms = nomsDeCarte(g, cible);
        memes = g.turnOrder.flatMap((p) => g.players[p]!.zones.graveyard).filter((id) => id === cible.instanceId || nomsDeCarte(g, g.cards[id]).some((n) => noms.includes(n)));
        const enJeu = effect.permanentsAussi ? allMatching({ types: [], notTypes: [] }).filter((x) => !x.faceDown && noms.includes(stateOf(g, x).name ?? cardName(g, x))) : [];
        for (const x of enJeu) {
          log(g, null, `${cardName(g, x)} est exilé(e).`);
          moveCardTo(g, x.instanceId, "exile", "top");
        }
      }
      const movers = (victim ? [victim] : effect.filter.whose === "you" ? [caster] : g.turnOrder.map((id) => g.players[id]!))
        .flatMap((p) => p.zones.graveyard.map((id) => g.cards[id]!))
        .filter((c) => c.zone === "graveyard" && (memes ? memes.includes(c.instanceId) : isLegalTarget(g, spec, { kind: "card", id: c.instanceId }, caster.id, source.instanceId)))
        .filter((c) => !effect.typesChoisis || (source.chosenTypes ?? []).some((t) => typeLineHasCreatureType(g.cardData[c.cardId]?.faces?.[0]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? "", g.cardData[c.cardId]?.faces?.[0]?.oracleText ?? g.cardData[c.cardId]?.oracleText ?? "", t)))
        .filter((c) => !effect.manaValueX || (g.cardData[c.cardId]?.manaValue ?? 0) === (source.xValue ?? 0));
      for (const c of movers) {
        const name = cardName(g, c);
        if (effect.to === "exile") {
          const gone = moveCardTo(g, c.instanceId, "exile", "top");
          if (gone.zone === "exile") state.exiledThisWay.push(gone.instanceId);
          log(g, null, `${name} est exilée du cimetière de ${g.players[c.ownerId]!.name}.`);
          continue;
        }
        if (effect.to === "hand") {
          moveCardTo(g, c.instanceId, "hand", "top");
          log(g, null, `${name} retourne dans la main de ${g.players[c.ownerId]!.name}.`);
          continue;
        }
        const entered = moveCardTo(g, c.instanceId, "battlefield", "top", { controllerId: effect.yourControl || c.ownerId === caster.id ? caster.id : c.ownerId, ...(effect.tapped ? { tapped: true } : {}) });
        if (entered.zone === "battlefield") c_noteObject(entered.instanceId);
        log(g, null, `${name} arrive sur le champ de bataille depuis le cimetière.`);
      }
      if (movers.length === 0) log(g, null, "Aucune carte ne revient du cimetière.");
      break;
    }
    case "keepOnePerPlayer": {
      const types = effect.types ?? ["creature"];
      const index = effects.indexOf(effect);
      const kept = new Set(types.flatMap((_, ti) => source.choices?.[keepKey(index, ti)] ?? []));
      for (const p of g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded)) {
        const doomed = p.zones.battlefield
          .map((id) => g.cards[id]!)
          .filter((c) => (effect.allNonland ? !/\bLand\b/.test(currentTypeLine(g, c)) : isCreature(g, c)) && !kept.has(c.instanceId));
        // Le sacrifice est simultané (701.21) : un permanent parti avec un autre (jeton d'Aura dont l'hôte vient d'être sacrifié, 704.5m) n'est plus là pour l'être.
        const sacrifies: string[] = [];
        for (const c of doomed) {
          const live = g.cards[c.instanceId];
          if (live?.zone !== "battlefield") continue;
          const nom = cardName(g, live);
          if (sacrificePermanent(g, live)) sacrifies.push(nom);
        }
        if (sacrifies.length > 0) log(g, null, `${p.name} sacrifie ${sacrifies.join(", ")}.`);
      }
      break;
    }
    case "selfToLibrary": {
      // Le sort lui-même (Ultimate Nullification, Seasons Past) ou le permanent source de la capacité (Sensei's Divining Top).
      const c = source.zone === "stack" && !source.ability ? source : self;
      if (!c || (c.zone !== "battlefield" && c !== source)) break;
      const name = cardName(g, c);
      const owner = g.players[c.ownerId]!;
      if (effect.position === "melangee") {
        moveCardTo(g, c.instanceId, "library", "top");
        shuffleLibrary(g, owner);
        log(g, null, `${name} est mélangée dans la bibliothèque de ${owner.name}.`);
        break;
      }
      moveCardTo(g, c.instanceId, "library", effect.position);
      log(g, null, `${name} est mis${effect.position === "top" ? " au-dessus" : " au-dessous"} de la bibliothèque de ${owner.name}.`);
      break;
    }
    case "permanentToLibrary": {
      for (const i of effect.each ? rangsDepuis(targets, effect.target) : [effect.target]) {
        const c = card(i);
        if (!c) continue;
        const owner = g.players[c.ownerId]!;
        const name = cardName(g, c);
        // 401.7 : s'il y a moins de X cartes, il va au-dessous.
        const position = typeof effect.position === "object" ? Math.min(Math.max(0, amountOf(effect.position.sous)), owner.zones.library.length) : effect.position;
        moveCardTo(g, c.instanceId, "library", position);
        log(g, null, typeof position === "number" ? `${name} est mis en ${position + 1}e position depuis le dessus de la bibliothèque de ${owner.name}.` : `${name} est mis${effect.position === "top" ? " au-dessus" : " au-dessous"} de la bibliothèque de ${owner.name}.`);
      }
      break;
    }
    case "reanimateEachPlayer": {
      // Ghouls' Night Out : une carte par cimetière, choisie par le lanceur avant que quoi que ce soit ne bouge, puis elles arrivent toutes ensemble sous son contrôle.
      const picks: CardInstanceId[] = [];
      for (const pid of g.turnOrder) {
        const owner = g.players[pid]!;
        const options = owner.zones.graveyard.filter((id) => effect.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")));
        if (options.length === 0) continue;
        picks.push(options.length === 1 ? options[0]! : askReplacementChoice(caster.id, `${sourceName} : quelle carte du cimetière de ${owner.name} remettre en jeu ?`, options.map((id) => ({ id, cardId: id, label: cardName(g, g.cards[id]!) })), options[0]!));
      }
      for (const id of picks) {
        const entered = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
        if (entered.zone !== "battlefield") continue;
        const at = [entered.instanceId];
        // 613.1 : types (couche 4), couleurs (couche 5), capacités (couche 6), en plus des caractéristiques d'origine, sans fin.
        if (effect.creatureTypes.length > 0) addContinuousEffect(g, { layer: 4, duration: { type: "forever" }, affected: at, mod: { kind: "addSubtypes", subtypes: effect.creatureTypes } });
        if (effect.colors.length > 0) addContinuousEffect(g, { layer: 5, duration: { type: "forever" }, affected: at, mod: { kind: "addColors", colors: effect.colors } });
        if (effect.keywords.length > 0) addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: at, mod: { kind: "keywords", keywords: effect.keywords } });
        log(g, null, `${cardName(g, entered)} arrive sur le champ de bataille sous le contrôle de ${caster.name}.`);
      }
      break;
    }
    case "returnRandomFromGraveyard": {
      const spec: TargetSpec = { label: graveyardLabel(effect.filter), graveyard: effect.filter };
      const options = caster.zones.graveyard.filter((id) => isLegalTarget(g, spec, { kind: "card", id }, caster.id, ability?.sourceId ?? source.instanceId, x));
      if (options.length === 0) {
        log(g, null, `${caster.name} n'a aucune carte correspondante dans son cimetière.`);
        break;
      }
      const n = effect.count === undefined ? 1 : amountOf(effect.count, caster);
      for (let i = 0; i < n && options.length > 0; i++) {
        let index = options.length - 1; // « the top card » : la dernière arrivée au cimetière.
        if (!effect.top) {
          const r = nextRandom(g.rngState);
          g.rngState = r.state;
          index = Math.floor(r.value * options.length);
        }
        const [pick] = options.splice(index, 1) as [CardInstanceId];
        const name = cardName(g, g.cards[pick]!);
        const comment = effect.top ? "du dessus du cimetière" : "tirée au hasard dans le cimetière";
        moveCardTo(g, pick, effect.to, "top", effect.to === "battlefield" ? { controllerId: caster.id } : undefined);
        log(g, null, effect.to === "battlefield" ? `${name}, ${comment} de ${caster.name}, revient sur le champ de bataille.` : `${name}, ${comment} de ${caster.name}, retourne dans sa main.`);
      }
      break;
    }
    case "graveyardEdge": {
      for (const p of whoOf(effect.who)) {
        const pile = p.zones.graveyard.map((id) => g.cards[id]!).filter((c) => c.zone === "graveyard");
        const convient = (c: CardInstance) => effect.types.length === 0 || effect.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(g.cardData[c.cardId]?.typeLine ?? ""));
        const carte = effect.strict ? (effect.edge === "top" ? pile.at(-1) : pile[0]) : effect.edge === "top" ? [...pile].reverse().find(convient) : pile.find(convient);
        if (!carte || !convient(carte)) {
          log(g, null, `Aucune carte ne convient dans le cimetière de ${p.name} (${sourceName}).`);
          continue;
        }
        const name = cardName(g, carte);
        if (effect.to === "exile") {
          const moved = moveCardTo(g, carte.instanceId, "exile", "top");
          if (ability && moved.zone === "exile") editCardOf(g, moved).exiledWith = ability.sourceId;
          if (moved.zone === "exile") (state.exiledThisWay.push(moved.instanceId), (state.optionalDone = true));
          log(g, null, `${name} est exilée du cimetière de ${p.name} (${sourceName}).`);
        } else if (effect.to === "battlefield") {
          const entered = moveCardTo(g, carte.instanceId, "battlefield", "top", { controllerId: effect.yourControl ? caster.id : carte.ownerId });
          if (entered.zone === "battlefield") (c_noteObject(entered.instanceId), (state.optionalDone = true));
          log(g, null, `${name} arrive du cimetière de ${p.name} sur le champ de bataille (${sourceName}).`);
        } else {
          const owner = g.players[carte.ownerId]!;
          const moved = moveCardTo(g, carte.instanceId, "library", effect.to === "libraryTop" ? "top" : "bottom");
          if (moved.zone === "library") state.optionalDone = true;
          log(g, null, `${name} est mise ${effect.to === "libraryTop" ? "sur le dessus" : "au-dessous"} de la bibliothèque de ${owner.name} (${sourceName}).`);
        }
      }
      break;
    }
    case "exileFromThisWay": {
      // Stitcher Geralf : parmi les cartes mises dans un cimetière par l'effet précédent (restées au cimetière), le lanceur en exile jusqu'à `count`.
      let options = (state.moves[state.current - 1] ?? [])
        .filter((r) => r.to === "graveyard" && (effect.types.length === 0 || effect.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(r.typeLine))))
        .map((r) => r.cardId)
        .filter((id) => g.cards[id]?.zone === "graveyard");
      state.exiledThisWay = [];
      const chosen: CardInstanceId[] = [];
      while (chosen.length < effect.count && options.length > 0) {
        const pick = askReplacementChoice(caster.id, `${sourceName} : exiler une carte mise dans un cimetière (${chosen.length}/${effect.count}) ?`, [...options.map((id) => ({ id, cardId: id, label: cardName(g, g.cards[id]!) })), { id: "stop", label: "Ne pas en exiler d'autre" }], "stop");
        if (pick === "stop") break;
        chosen.push(pick);
        options = options.filter((id) => id !== pick);
      }
      for (const id of chosen) {
        const name = cardName(g, g.cards[id]!);
        const moved = moveCardTo(g, id, "exile", "top");
        if (moved.zone === "exile") state.exiledThisWay.push(moved.instanceId);
        log(g, null, `${name} est exilé(e).`);
      }
      break;
    }
    case "groupToLibraryChoice": {
      // Aetherspouts : chaque propriétaire choisit, pour chacune de ses cartes, le dessus ou le dessous de sa bibliothèque, puis (401.4) l'ordre
      // dans lequel elles y sont posées. Les permanents quittent le champ de bataille ensemble ; les choix se font ensuite, joueur par joueur.
      // Subtlety : un sort sur la pile (pas un contre, 701.6) va aussi dans la bibliothèque de son propriétaire.
      const visees = effect.target === undefined ? [] : (effect.each ? rangsDepuis(targets, effect.target) : [effect.target]).map((i) => card(i));
      const group = effect.filter ? allMatching(effect.filter) : visees.filter((v): v is CardInstance => v !== undefined && (v.zone === "battlefield" || (v.zone === "stack" && !v.ability)));
      for (const pid of g.turnOrder) {
        const mine = group.filter((c) => c.ownerId === pid).map((c) => c.instanceId);
        if (mine.length === 0) continue;
        const where = new Map<string, "top" | "bottom">();
        for (const id of mine) {
          const choice = askReplacementChoice(pid, `${sourceName} : ${cardName(g, g.cards[id]!)} va ${effect.deuxieme ? "en deuxième depuis le dessus" : "sur le dessus"} ou sous la bibliothèque ?`, [{ id: "top", label: effect.deuxieme ? "Deuxième depuis le dessus" : "Dessus de la bibliothèque" }, { id: "bottom", label: "Dessous de la bibliothèque" }], "bottom");
          where.set(id, choice === "top" ? "top" : "bottom");
        }
        for (const position of ["top", "bottom"] as const) {
          let rest = mine.filter((id) => where.get(id) === position);
          // Cartes posées une à une : la dernière posée est tout au-dessus (ou tout au-dessous).
          while (rest.length > 0) {
            const pick = rest.length === 1 ? rest[0]! : askReplacementChoice(pid, `${sourceName} : quelle carte poser ${position === "top" ? "au-dessus de la bibliothèque (la dernière posée sera la première pioche)" : "sous la bibliothèque (la dernière posée sera la plus basse)"} en premier ?`, rest.map((id) => ({ id, cardId: id, label: cardName(g, g.cards[id]!) })), rest[0]!);
            const c = g.cards[pick]!;
            const name = cardName(g, c);
            const avant = g.players[pid]!.zones.library.length;
            moveCardTo(g, pick, "library", position);
            // Lost Days : sous la carte du dessus (seule carte : elle est au-dessus). La carte y a un nouvel identifiant (400.7) ; un jeton ou un commandant peut n'y être pas allé.
            if (effect.deuxieme && position === "top" && g.players[pid]!.zones.library.length > avant) {
              const biblio = g.players[pid]!.zones.library;
              if (biblio.length > 1) g.players[pid]!.zones.library = [biblio[1]!, biblio[0]!, ...biblio.slice(2)];
            }
            log(g, null, `${name} est mis${position === "top" ? (effect.deuxieme ? " en deuxième position" : " au-dessus") : " au-dessous"} de la bibliothèque de ${g.players[pid]!.name}.`);
            rest = rest.filter((id) => id !== pick);
          }
        }
      }
      break;
    }
    case "revealTopToHand": {
      // Augury Adept : la carte est révélée puis mise en main ; sa valeur de mana sert aux effets suivants (`revealedDrawnMv`, 0 sans coût de mana, 202.3).
      const top = caster.zones.library.slice(0, effect.count ?? 1);
      delete state.revealedNonlandMv;
      if (top.length === 0) break;
      for (const id of top) addRevealed(g, g.cards[id]!, g.turnOrder);
      announceReveal(g, caster.id, top);
      const nonland = top.filter((id) => !/\bLand\b/.test(faceTypeLine(g, g.cards[id]!, 0)));
      if (nonland.length > 0) state.revealedNonlandMv = nonland.reduce((n, id) => n + (g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0), 0);
      log(g, null, `${caster.name} révèle ${top.map((id) => cardName(g, g.cards[id]!)).join(", ")} et ${top.length > 1 ? "les" : "la"} met dans sa main.`);
      for (const id of top) state.drawnRevealed = moveCardTo(g, id, "hand", "top").instanceId;
      break;
    }
    case "revealTopToHandLoseLife": {
      // Dark Confidant : la carte est révélée, mise en main, puis le joueur perd autant de PV que sa valeur de mana (une carte sans coût de mana : 0, 202.3).
      const top = caster.zones.library[0];
      if (!top) break;
      const topCard = g.cards[top]!;
      addRevealed(g, topCard, g.turnOrder);
      announceReveal(g, caster.id, [top]);
      const mv = g.cardData[topCard.cardId]?.manaValue ?? 0;
      log(g, null, `${caster.name} révèle ${cardName(g, topCard)} et la met dans sa main.`);
      moveCardTo(g, top, "hand", "top");
      if (mv > 0) changeLife(g, caster.id, -mv);
      break;
    }
    case "revealTopCastSharingType": {
      // Descendants' Path : la carte est révélée ; lancée gratuitement (608.2g) si c'est une créature qui partage un type avec une créature que l'on contrôle, sinon (ou si on ne la lance pas) elle va dessous.
      const top = caster.zones.library[0];
      if (!top) break;
      const topCard = g.cards[top]!;
      addRevealed(g, topCard, g.turnOrder);
      announceReveal(g, caster.id, [top]);
      const data = g.cardData[topCard.cardId];
      const own = { typeLine: data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "", oracleText: data?.faces?.[0]?.oracleText ?? data?.oracleText ?? "" };
      const shares = /\bCreature\b/.test(own.typeLine) && caster.zones.battlefield.some((id) => {
        const c = g.cards[id]!;
        return !c.faceDown && isCreature(g, c) && sharesCreatureType(own, { typeLine: cardTypeLine(g, c), oracleText: g.cardData[c.cardId]?.faces?.[c.faceIndex]?.oracleText ?? g.cardData[c.cardId]?.oracleText ?? "" });
      });
      if (!shares) {
        moveCardTo(g, top, "library", "bottom");
        log(g, null, `${caster.name} révèle ${cardName(g, topCard)} : aucune créature ne partage de type, la carte va au-dessous de sa bibliothèque.`);
        break;
      }
      const c = editCard(g, top);
      c.castPermission = { free: true, turn: g.turn.number, ignoreTiming: true, fromLibrary: true, reason: sourceName, caster: caster.id };
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: top, playerId: caster.id, declined: "bottom" };
      log(g, null, `${caster.name} révèle ${cardName(g, topCard)} et peut la lancer sans payer son coût.`);
      break;
    }
    case "exiledToGraveyard": {
      const c = legal[effect.target] ? card(effect.target) : undefined;
      if (!c || c.zone !== "exile") break;
      const name = cardName(g, c);
      moveCardTo(g, c.instanceId, "graveyard", "top");
      log(g, null, `${name} est mis(e) dans le cimetière de son propriétaire.`);
      break;
    }
    case "exiledToBottom": {
      const c = legal[effect.target] ? card(effect.target) : undefined;
      if (!c || c.zone !== "exile" || c.faceDown) break;
      const name = cardName(g, c);
      const owner = g.players[c.ownerId]!;
      moveCardTo(g, c.instanceId, "library", "bottom");
      log(g, null, `${name} est mis au-dessous de la bibliothèque de ${owner.name}.`);
      if (effect.gainLife) changeLife(g, caster.id, effect.gainLife);
      break;
    }
    case "shuffleOwnCreature": {
      for (const { player: p, seat } of sacrificeOrder(g, effect.who, caster, eventPlayer, targets, legal, source)) {
        for (const id of source.choices?.[sacrificeKey(effects.indexOf(effect), seat)] ?? []) {
          const c = g.cards[id];
          if (!c || c.zone !== "battlefield" || c.ownerId !== p.id) continue;
          const name = cardName(g, c);
          moveCardTo(g, c.instanceId, "library", "top");
          g.rngState = shuffleInPlace(p.zones.library, g.rngState);
          log(g, null, `${p.name} mélange ${name} dans sa bibliothèque.`);
        }
      }
      break;
    }
    case "shuffleIntoLibrary": {
      const c = card(effect.target);
      if (!c) break;
      const owner = g.players[c.ownerId]!;
      const name = cardName(g, c);
      moveCardTo(g, c.instanceId, "library", "top");
      g.rngState = shuffleInPlace(owner.zones.library, g.rngState);
      log(g, null, `${owner.name} mélange ${name} dans sa bibliothèque.`);
      if (!effect.revealPermanent) break;
      const topId = owner.zones.library[0];
      if (!topId) break;
      const top = g.cards[topId]!;
      addRevealed(g, top, g.turnOrder);
      announceReveal(g, owner.id, [topId]);
      const topName = cardName(g, top);
      const typeLine = g.cardData[top.cardId]?.faces?.[0]?.typeLine ?? g.cardData[top.cardId]?.typeLine ?? "";
      if (RE_TYPE_PERMANENT.test(typeLine)) {
        moveCardTo(g, topId, "battlefield", "top", { controllerId: owner.id });
        log(g, null, `${owner.name} révèle ${topName} et le met sur le champ de bataille.`);
      } else {
        log(g, null, `${owner.name} révèle ${topName} (pas un permanent).`);
      }
      break;
    }
    case "drawIfNeither": {
      const a = card(effect.a);
      const b = card(effect.b);
      if (a?.controllerId === caster.id || b?.controllerId === caster.id) break;
      drawCards(g, caster, effect.count);
      break;
    }
    case "halfLibraryHalfLife": {
      for (const p of whoOf(effect.who)) {
        drawCards(g, p, Math.ceil(p.zones.library.length / 2));
        const loss = Math.ceil(Math.max(0, p.life) / 2);
        if (loss > 0) changeLife(g, p.id, -loss);
      }
      break;
    }
    case "revealPerType": {
      const index = effects.indexOf(effect);
      const looked = caster.zones.library.slice(0, effect.count);
      const types = effect.allTypes ? ALL_CARD_TYPES : noncreatureSpellTypes(caster, g.turn.number);
      const picked = types.flatMap((_, ti) => source.choices?.[keepKey(index, ti)] ?? []).filter((id) => looked.includes(id));
      for (const id of picked) moveCardTo(g, id, "hand", "top");
      const rest = looked.filter((id) => !picked.includes(id));
      g.rngState = shuffleInPlace(rest, g.rngState);
      for (const id of rest) moveCardTo(g, id, "library", "bottom");
      log(g, null, `${caster.name} révèle ${plural(looked.length, "carte")} : ${picked.length > 0 ? `${plural(picked.length, "carte")} en main` : "aucune en main"}, le reste au-dessous de sa bibliothèque dans un ordre aléatoire.`);
      break;
    }
    case "lookTopChosen": {
      const i = effects.indexOf(effect);
      const topId = caster.zones.library[0];
      if (!topId || (source.choices?.[i] ?? [])[0] !== topId) break;
      const top = g.cards[topId]!;
      const name = cardName(g, top);
      if ((source.choices?.[digPickKey(i, 0)] ?? []).includes(topId)) {
        addRevealed(g, top, g.turnOrder);
        announceReveal(g, caster.id, [topId]);
        moveCardTo(g, topId, "hand", "top");
        log(g, null, `${caster.name} révèle ${name} et la met dans sa main.`);
      } else if ((source.choices?.[digPickKey(i, 1)] ?? []).includes(topId)) {
        moveCardTo(g, topId, "graveyard", "top");
        log(g, null, `${caster.name} met ${name} dans son cimetière.`);
      } else log(g, null, `${caster.name} regarde la carte du dessus de sa bibliothèque et la laisse.`);
      break;
    }
    case "digTop": {
      const looked = caster.zones.library.slice(0, digPicksCount(g, source, effect));
      const chosen = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => looked.includes(id));
      const rest = looked.filter((id) => !chosen.includes(id));
      if (effect.annoncer && chosen.length > 0) {
        for (const id of chosen) addRevealed(g, g.cards[id]!, g.turnOrder);
        announceReveal(g, caster.id, chosen);
        log(g, null, `${caster.name} révèle ${chosen.map((id) => cardName(g, g.cards[id]!)).join(", ")}.`);
      }
      for (const id of chosen) moveCardTo(g, id, "hand", "top");
      if (effect.rest === "bottom") {
        for (const id of bottomOrder(g, source, effects.indexOf(effect), !!effect.randomOrder, rest)) moveCardTo(g, id, "library", "bottom");
      } else if (effect.rest === "top") {
        // Diabolic Vision : l'ordre choisi va du dessus vers le bas, donc on repose les cartes en partant de la plus basse.
        for (const id of inChosenOrder(source, orderKey(effects.indexOf(effect)), rest).reverse()) moveCardTo(g, id, "library", "top");
      } else {
        for (const id of rest) moveCardTo(g, id, "graveyard", "top");
      }
      const where = effect.rest === "bottom" ? "au-dessous de sa bibliothèque" : effect.rest === "top" ? "sur sa bibliothèque" : "au cimetière";
      log(g, null, `${caster.name} ${effect.reveal ? "révèle" : "regarde"} ${plural(looked.length, "carte")} du dessus de sa bibliothèque, en prend ${chosen.length} et met le reste ${where}.`);
      if (effect.treasurePerRest) createNamedTokens(g, caster, "Treasure", rest.length, false);
      break;
    }
    case "lookTopExileOne": {
      // 701.?? / 406.3 : le lanceur regarde les cartes (le propriétaire ne les voit pas), en exile une face cachée, puis le reste part dessous ou au cimetière.
      state.exiledThisWay = [];
      for (const p of whoOf(effect.who)) {
        const looked = p.zones.library.slice(0, effect.count);
        if (looked.length === 0) {
          log(g, null, `${sourceName} : la bibliothèque de ${p.name} est vide.`);
          continue;
        }
        const pick = looked.length === 1 ? looked[0]! : askReplacementChoice(caster.id, `${sourceName} : quelle carte de ${p.name} exiler${effect.faceDown ? " face cachée" : ""} ?`, looked.map((id) => ({ id, cardId: id, label: cardName(g, g.cards[id]!) })), looked[0]!, true);
        const exiled = moveCardTo(g, pick, "exile", "top", effect.faceDown ? { faceDown: true } : {});
        if (ability && exiled.zone === "exile") exiled.exiledWith = ability.sourceId;
        if (effect.faceDown) exiled.revealedTo = [caster.id];
        else addRevealed(g, exiled, g.turnOrder);
        if (effect.marqueur && exiled.zone === "exile") exiled.counters[effect.marqueur] = (exiled.counters[effect.marqueur] ?? 0) + 1;
        state.exiledThisWay.push(exiled.instanceId);
        const rest = looked.filter((id) => id !== pick);
        if (effect.rest === "graveyard") for (const id of rest) moveCardTo(g, id, "graveyard", "top");
        else {
          // 401.4 : sans « random order », le propriétaire de la bibliothèque range les cartes mises dessous.
          const ordered = effect.randomOrder ? bottomOrder(g, source, effects.indexOf(effect), true, rest) : askOrderByChoice(g, p.id, rest, `${sourceName} : cartes mises au-dessous de ta bibliothèque`);
          for (const id of ordered) moveCardTo(g, id, "library", "bottom");
        }
        log(g, null, `${caster.name} regarde ${plural(looked.length, "carte")} du dessus de la bibliothèque de ${p.name} et en exile une${effect.faceDown ? " face cachée" : ` (${cardName(g, exiled)})`}${rest.length > 0 ? `, ${plural(rest.length, "autre")} ${effect.rest === "graveyard" ? "au cimetière" : "dessous"}` : ""}.`);
      }
      break;
    }
    case "lookTopMayBottom": {
      // Jace, the Mind Sculptor +2 : le lanceur regarde la carte (le propriétaire ne la voit pas) et peut la mettre dessous (401.4 : une seule carte, pas d'ordre).
      for (const p of whoOf(effect.who)) {
        const topId = p.zones.library[0];
        if (!topId) {
          log(g, null, `${sourceName} : la bibliothèque de ${p.name} est vide.`);
          continue;
        }
        const name = cardName(g, g.cards[topId]!);
        const pick = askReplacementChoice(caster.id, `${sourceName} : la carte du dessus de la bibliothèque de ${p.name} est ${name}. La mettre dessous ?`, [{ id: "bottom", cardId: topId, label: "La mettre dessous" }, { id: "keep", label: "La laisser dessus" }], "keep", true);
        if (pick === "bottom") moveCardTo(g, topId, "library", "bottom");
        log(g, null, `${caster.name} regarde la carte du dessus de la bibliothèque de ${p.name}${pick === "bottom" ? " et la met dessous" : " et la laisse"}.`);
      }
      break;
    }
    case "exileLibraryShuffleHand": {
      for (const p of whoOf(effect.who)) {
        const lib = [...p.zones.library];
        for (const id of lib) moveCardTo(g, id, "exile", "top");
        const hand = [...p.zones.hand];
        for (const id of hand) moveCardTo(g, id, "library", "top");
        shuffleLibrary(g, p);
        log(g, null, `${sourceName} : ${plural(lib.length, "carte")} de la bibliothèque de ${p.name} sont exilées, puis ${p.name} mélange sa main (${plural(hand.length, "carte")}) dans sa bibliothèque.`);
      }
      break;
    }
    case "separatePermanentsSacrifice": {
      const victim = whoOf({ target: effect.target })[0];
      if (!victim) break;
      const index = effects.indexOf(effect);
      const all = victim.zones.battlefield;
      const split = source.choices?.[pileSplitKey(index)] ?? [];
      const first = all.filter((id) => split.includes(id));
      const second = all.filter((id) => !split.includes(id));
      const pile = (source.choices?.[pilePickKey(index)]?.[0] ?? "").startsWith(`${WORD_OPTION}Tas 1`) ? first : second;
      const partants = sacrifiables(g, caster.id, victim.id, [...pile]);
      const names = partants.map((id) => cardName(g, g.cards[id]!));
      for (const id of partants) {
        const c = g.cards[id];
        if (c?.zone === "battlefield") sacrificePermanent(g, c);
      }
      log(g, null, `${victim.name} sacrifie le tas choisi (${names.length > 0 ? names.join(", ") : "aucun permanent"}).`);
      break;
    }
    case "lookSplit": {
      const looked = caster.zones.library.slice(0, effect.count);
      const i = effects.indexOf(effect);
      const toHand = (source.choices?.[digPickKey(i, 0)] ?? []).filter((id) => looked.includes(id));
      const toBottom = (source.choices?.[digPickKey(i, 1)] ?? []).filter((id) => looked.includes(id) && !toHand.includes(id));
      state.exiledThisWay = [];
      for (const id of looked) {
        if (toHand.includes(id)) moveCardTo(g, id, "hand", "top");
        else if (toBottom.includes(id)) moveCardTo(g, id, "library", "bottom");
        else {
          const c = moveCardTo(g, id, "exile", "top");
          addRevealed(g, c, g.turnOrder);
          state.exiledThisWay.push(c.instanceId);
        }
      }
      log(g, null, `${caster.name} regarde ${plural(looked.length, "carte")} : ${toHand.length} en main, ${toBottom.length} au-dessous de sa bibliothèque, ${state.exiledThisWay.length} exilée(s).`);
      break;
    }
    case "digPicks": {
      const looked = caster.zones.library.slice(0, digPicksCount(g, source, effect));
      if (effect.sacrifice) {
        const id = (source.choices?.[digSacrificeKey(effects.indexOf(effect))] ?? [])[0];
        const victime = id ? g.cards[id] : undefined;
        if (victime?.zone === "battlefield" && victime.controllerId === caster.id) {
          const nom = cardName(g, victime);
          if (sacrificePermanent(g, victime)) log(g, null, `${caster.name} sacrifie ${nom}.`);
        }
      }
      const taken: string[] = [];
      for (const [k, pick] of effect.picks.entries()) {
        for (const id of (source.choices?.[digPickKey(effects.indexOf(effect), k)] ?? []).filter((id) => looked.includes(id) && !taken.includes(id))) {
          taken.push(id);
          const name = cardName(g, g.cards[id]!);
          if (pick.to === "cast") {
            // 608.2g : lancée pendant la résolution, depuis la bibliothèque ; sinon elle va dessous avec le reste.
            const c = editCard(g, id);
            c.castPermission = { free: true, turn: g.turn.number, ignoreTiming: true, fromLibrary: true, reason: sourceName, caster: caster.id };
            g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: id, playerId: caster.id, declined: "bottom" };
            log(g, null, `${caster.name} peut lancer ${name} sans payer son coût.`);
          } else if (pick.to === "hand") {
            moveCardTo(g, id, "hand", "top");
            log(g, null, `${caster.name} met ${name} dans sa main.`);
          } else {
            const c = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id, tapped: !!pick.tapped });
            if (c.zone === "battlefield") noteObject(c.instanceId);
            // Arthur : arrive engagée et attaquante (508.4) ; son contrôleur choisit le joueur attaqué.
            if (pick.attacking && c.zone === "battlefield" && g.combat) {
              const defender = pick.contreLui && ability?.eventPlayerId ? ability.eventPlayerId : attackDefender(g, ability?.sourceId, caster.id, name);
              if (defender) g.combat.attackers[c.instanceId] = defender;
            }
            if (pick.counter) addCounters(g, c, pick.counter, 1);
            log(g, null, `${caster.name} met ${name} sur le champ de bataille${pick.tapped ? " engagé(e)" : ""}${pick.counter ? ` avec un marqueur ${counterLabel(pick.counter)}` : ""}.`);
          }
        }
      }
      const rest = looked.filter((id) => !taken.includes(id));
      if (effect.rest === "bottom") {
        for (const id of bottomOrder(g, source, effects.indexOf(effect), !!effect.randomOrder, rest)) moveCardTo(g, id, "library", "bottom");
        if (effect.randomOrder && g.pendingCast && taken.includes(g.pendingCast.cardId)) g.pendingCast.randomBottom = rest;
      } else if (effect.rest === "hand") {
        for (const id of rest) moveCardTo(g, id, "hand", "top");
      } else {
        for (const id of rest) moveCardTo(g, id, "graveyard", "top");
      }
      const where = effect.rest === "bottom" ? "au-dessous de sa bibliothèque" : effect.rest === "hand" ? "dans sa main" : "au cimetière";
      log(g, null, `${caster.name} ${effect.reveal ? "révèle" : "regarde"} ${plural(looked.length, "carte")} du dessus de sa bibliothèque, en prend ${taken.length} et met le reste ${where}.`);
      break;
    }
    case "untapThisWay": {
      // « untap those lands » : les terrains que l'effet précédent a mis sur le champ de bataille.
      if (state.lastObjectsEffect !== state.current - 1) break;
      const lands = state.lastObjects.map((id) => g.cards[id]).filter((c): c is NonNullable<typeof c> => !!c && c.zone === "battlefield" && c.tapped);
      for (const c of lands) untap(g, c);
      if (lands.length > 0) log(g, null, `${lands.map((c) => cardName(g, c)).join(", ")} ${lands.length > 1 ? "se dégagent" : "se dégage"}.`);
      break;
    }
    case "takeMilled": {
      const chosen = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => g.cards[id]?.zone === "graveyard" && (effect.fromAll || g.cards[id]!.ownerId === caster.id));
      for (const id of chosen.slice(0, effect.max ?? 1)) {
        const name = cardName(g, g.cards[id]!);
        if (effect.to === "battlefield") {
          moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id, ...(effect.tapped ? { tapped: true } : {}) });
          log(g, null, `${caster.name} met ${name} sur le champ de bataille${effect.tapped ? " engagé(e)" : ""}, parmi les cartes meulées.`);
          continue;
        }
        moveCardTo(g, id, "hand", "top");
        log(g, null, `${caster.name} reprend ${name} parmi les cartes meulées.`);
      }
      break;
    }
    case "putExiledLand": {
      const chosen = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => state.exiledThisWay.includes(id) && g.cards[id]?.zone === "exile");
      for (const id of chosen) {
        const c = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
        log(g, null, `${caster.name} met ${cardName(g, c)} sur le champ de bataille (parmi les cartes exilées).`);
      }
      break;
    }
    case "castExiledPerType": {
      // Un groupe par résolution : chaque type de carte non-terrain sert une seule fois (le joueur choisit lequel pour un sort à plusieurs types).
      const group = `${source.instanceId}:${g.turn.number}:${Object.keys(g.typeQuotas ?? {}).length}`;
      // Les groupes des tours passés ne servent plus (la permission ne vaut que ce tour).
      g.typeQuotas = Object.fromEntries(Object.entries(g.typeQuotas ?? {}).filter(([k]) => k.split(":")[1] === String(g.turn.number)));
      g.typeQuotas[group] = [];
      let n = 0;
      for (const id of state.exiledThisWay) {
        const c = g.cards[id];
        if (!c || c.zone !== "exile" || /\bLand\b/.test(currentTypeLine(g, c))) continue;
        editCard(g, id).castPermission = { free: true, turn: g.turn.number, reason: sourceName, typeQuota: group, caster: caster.id };
        n++;
      }
      log(g, null, `${caster.name} peut lancer gratuitement ce tour, parmi ${plural(n, "carte exilée", "cartes exilées")}, un sort de chaque type de carte non-terrain (${sourceName}).`);
      break;
    }
    case "opponentChoosesHand": {
      // Extract Brain : le lanceur regarde les cartes choisies (701.20 : regarder n'est pas révéler).
      const ids = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => g.cards[id]?.zone === "hand");
      if (ids.length > 0) {
        for (const id of ids) addRevealed(g, g.cards[id]!, [caster.id]);
        announceReveal(g, g.cards[ids[0]!]!.ownerId, ids, [caster.id], "Cartes choisies");
        log(g, null, `${caster.name} regarde ${plural(ids.length, "carte")} choisie(s) dans la main de ${g.players[g.cards[ids[0]!]!.ownerId]!.name} (${sourceName}).`);
      }
      break;
    }
    case "exileUntil": {
      // Dazzling Sphinx, Chaos Wand, Stolen Goods : le joueur exile jusqu'à une carte du type voulu ; le lanceur peut la lancer gratuitement.
      state.exiledThisWay = [];
      for (const p of whoOf(effect.who)) {
        const rest: CardInstanceId[] = [];
        let hit: CardInstance | undefined;
        while (p.zones.library.length > 0) {
          const c = moveCardTo(g, p.zones.library[0]!, "exile", "top");
          if (c.zone !== "exile") continue;
          addRevealed(g, c, g.turnOrder);
          const d = g.cardData[c.cardId];
          const typeLine = d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "";
          if (d && (effect.types.length > 0 ? effect.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(typeLine)) : !/\bLand\b/.test(typeLine))) {
            hit = c;
            break;
          }
          rest.push(c.instanceId);
        }
        log(g, null, `${sourceName} : ${p.name} exile ${plural(rest.length + (hit ? 1 : 0), "carte")} du dessus de sa bibliothèque${hit ? `, jusqu'à ${cardName(g, hit)}` : ""}.`);
        if (hit) state.exiledThisWay.push(hit.instanceId);
        if (effect.bottomRest) {
          g.rngState = shuffleInPlace(rest, g.rngState);
          for (const id of rest) moveCardTo(g, id, "library", "bottom");
        }
        if (hit && effect.castFree) {
          hit.castPermission = { free: true, turn: g.turn.number, ignoreTiming: true, reason: sourceName, caster: caster.id };
          // 608.2g : lancée pendant la résolution ; sinon la carte va dessous avec les autres, au hasard.
          g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: hit.instanceId, playerId: caster.id, declined: effect.bottomRest ? "bottom" : "stay", ...(effect.bottomRest ? { randomBottom: rest } : {}) };
          if (effect.repeatIf) {
            // « Then if …, repeat this process once » : la suite de la même résolution, que la carte soit lancée ou non.
            const { repeatIf, ...once } = effect;
            const next = { sourceId: ability?.sourceId ?? source.instanceId, effects: [{ ...once, ifCond: repeatIf } as Effect] };
            g.pendingCast.onCast = next;
            g.pendingCast.onDecline = next;
          }
        } else if (hit === undefined && effect.bottomRest) log(g, null, `${p.name} n'a exilé aucun sort de ce type.`);
        break;
      }
      break;
    }
    case "exileTop": {
      state.exiledThisWay = [];
      for (const p of whoOf(effect.who)) {
        const n = amountOf(effect.count);
        for (let i = 0; i < n && p.zones.library.length > 0; i++) {
          const c = moveCardTo(g, p.zones.library[0]!, "exile", "top", effect.faceDown && p.id !== caster.id ? { faceDown: true } : {});
          // 406.6, 607.2a : une carte exilée par une capacité d'un permanent lui est liée (« cards exiled with ~ », Tibalt).
          if (effect.linked) c.exiledWith = ability?.sourceId ?? source.instanceId;
          else if (ability && c.zone === "exile") c.exiledWith = ability.sourceId;
          if (effect.faceDown) c.revealedTo = [caster.id];
          else addRevealed(g, c, g.turnOrder);
          state.exiledThisWay.push(c.instanceId);
        }
        log(g, null, `${sourceName} : ${plural(state.exiledThisWay.length, "carte")} du dessus de la bibliothèque de ${p.name} exilée(s)${effect.faceDown ? " face cachée" : ""}.`);
      }
      state.top = nouveauDessus(state.exiledThisWay, "exile");
      break;
    }
    case "counterExiled": {
      const cartes = state.exiledThisWay.map((id) => g.cards[id]).filter((c): c is CardInstance => c?.zone === "exile");
      for (const c of cartes) {
        const carte = editCardOf(g, c);
        carte.counters[effect.kind] = (carte.counters[effect.kind] ?? 0) + effect.count;
      }
      if (cartes.length > 0) log(g, null, `${sourceName} : ${plural(effect.count, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`)} sur ${cartes.map((c) => cardName(g, c)).join(", ")}.`);
      break;
    }
    case "imprint": {
      const id = (source.choices?.[effects.indexOf(effect)] ?? [])[0];
      const c = id ? g.cards[id] : undefined;
      const holder = ability ? g.cards[ability.sourceId] : undefined;
      if (!c || c.zone !== "hand" || !holder || holder.zone !== "battlefield") break;
      const name = cardName(g, c);
      const exilee = editCardOf(g, moveCardTo(g, c.instanceId, "exile", "top"));
      if (exilee.zone !== "exile") break;
      holder.imprinted = c.instanceId;
      // 607.2a : liée à la source, tant que celle-ci reste le même objet (400.7).
      exilee.exiledWith = holder.instanceId;
      exilee.exiledWithMoves = holder.moves ?? 0;
      log(g, null, `${caster.name} exile ${name} de sa main (empreinte de ${cardName(g, holder)}).`);
      break;
    }
    case "delayedToHand": {
      // Au début de la prochaine étape de fin de son contrôleur, la carte exilée est mise dans sa main (capacité retardée, sur la pile).
      for (const id of state.exiledThisWay) {
        (g.delayedTriggers ??= []).push({
          text: "At the beginning of the end step, put that card into your hand.",
          sourceId: ability?.sourceId ?? source.instanceId,
          controllerId: caster.id,
          cardId: id,
          step: "end",
          playerId: caster.id,
        });
      }
      break;
    }
    case "drawReveal": {
      // Jace, Mirror Mage : la carte piochée est révélée à tous ; sa valeur de mana sert à l'effet suivant.
      const before = caster.drawnThisTurn?.turn === g.turn.number ? caster.drawnThisTurn.ids.length : 0;
      drawCards(g, caster, 1);
      const ids = caster.drawnThisTurn?.turn === g.turn.number ? caster.drawnThisTurn.ids : [];
      const drawn = ids.length > before ? g.cards[ids.at(-1)!] : undefined;
      if (drawn && drawn.zone === "hand") {
        addRevealed(g, drawn, g.turnOrder);
        announceReveal(g, caster.id, [drawn.instanceId]);
        state.drawnRevealed = drawn.instanceId;
        log(g, null, `${caster.name} révèle ${cardName(g, drawn)} (valeur de mana ${g.cardData[drawn.cardId]?.manaValue ?? 0}).`);
      }
      break;
    }
    case "eventCardToHand": {
      const c = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      // Cartographer's Hawk : « When this creature deals combat damage …, return it to its owner's hand » (la source elle-même, sur le champ de bataille).
      if (c && c.zone === (ability?.eventZone ?? (c.instanceId === ability?.sourceId ? "battlefield" : "exile")) && ability?.eventCardId) {
        const name = cardName(g, c);
        moveCardTo(g, c.instanceId, effect.type === "eventCardToHand" && effect.libraryTop ? "library" : "hand", effect.type === "eventCardToHand" && effect.libraryBottom ? "bottom" : effect.type === "eventCardToHand" && effect.libraryPosition !== undefined ? effect.libraryPosition : "top");
        state.optionalDone = true;
        log(g, null, effect.type === "eventCardToHand" && effect.libraryTop ? `${name} est mis(e) ${effect.type === "eventCardToHand" && effect.libraryBottom ? "sous" : "sur le dessus de"} la bibliothèque de son propriétaire.` : `${caster.name} met ${name} dans sa main.`);
      }
      break;
    }
    case "toHandAtEndOfCombat": {
      const eventId = ability?.eventCardId ?? ability?.sourceId;
      const id = effect.of ? (legal[effect.of.target] ? card(effect.of.target)?.instanceId : undefined) : effect.blocked && eventId ? (ability?.eventBlockedId ?? blockedBy(g.combat, eventId)[0] ?? eventId) : eventId;
      const c = id ? g.cards[id] : undefined;
      if (!c || c.zone !== "battlefield") break;
      (g.delayedTriggers ??= []).push({ text: "At end of combat, return it to its owner's hand.", sourceId: c.instanceId, controllerId: caster.id, cardId: c.instanceId, step: "endCombat", playerId: g.turn.activePlayerId, zone: "battlefield" });
      log(g, null, `${cardName(g, c)} retournera dans la main de son propriétaire à la fin du combat.`);
      break;
    }
    case "eventCardToHandAtEnd": {
      // 603.7 : la capacité retardée suit la carte dans la zone où l'événement l'a mise (400.7 : rien si elle en part).
      const c = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (!c || c.zone === "stack") break;
      if (c.zone === "battlefield" && !effect.toBattlefield) {
        if (!effect.optional) addDelayedAction(g, { action: "returnHand", cardIds: [c.instanceId], controllerId: caster.id, player: "any" });
        if (!effect.optional) log(g, null, `${cardName(g, c)} retournera dans la main de son propriétaire au début de la prochaine étape de fin.`);
        break;
      }
      if (c.isToken || (effect.toBattlefield && c.zone === "battlefield")) break;
      const inEnd = g.turn.step === "end" || g.turn.step === "cleanup";
      const playerId = effect.yourNext ? caster.id : inEnd ? (g.turnOrder[(g.turnOrder.indexOf(g.turn.activePlayerId) + 1) % g.turnOrder.length] ?? g.turn.activePlayerId) : g.turn.activePlayerId;
      (g.delayedTriggers ??= []).push({
        text: `At the beginning of the end step, ${effect.optional ? "you may " : ""}return it to ${effect.toBattlefield ? `the battlefield under ${effect.toBattlefield === "owner" ? "its owner's" : "your"} control` : "its owner's hand"}.`,
        sourceId: c.instanceId,
        controllerId: caster.id,
        cardId: c.instanceId,
        step: "end",
        playerId,
        zone: c.zone,
      });
      log(g, null, `${cardName(g, c)} ${effect.toBattlefield ? "reviendra sur le champ de bataille" : "retournera dans la main de son propriétaire"} au début de la prochaine étape de fin.`);
      break;
    }
    case "topLandOrHand": {
      const top = caster.zones.library[0];
      if (!top) break;
      const name = cardName(g, g.cards[top]!);
      if ((source.choices?.[effects.indexOf(effect)] ?? []).includes(top)) {
        moveCardTo(g, top, "battlefield", "top", { controllerId: caster.id, tapped: !effect.permanent });
        log(g, null, `${caster.name} met ${name} sur le champ de bataille${effect.permanent ? "" : " engagé"}.`);
      } else if (effect.stays) {
        log(g, null, `${caster.name} laisse la carte du dessus sur sa bibliothèque.`);
      } else {
        moveCardTo(g, top, "hand", "top");
        log(g, null, `${caster.name} met la carte du dessus de sa bibliothèque dans sa main.`);
      }
      break;
    }
    case "hideaway": {
      const looked = caster.zones.library.slice(0, effect.count);
      const hidden = (source.choices?.[effects.indexOf(effect)] ?? []).find((id) => looked.includes(id)) ?? looked[0];
      const holder = ability?.sourceId ?? source.instanceId;
      if (hidden) {
        const exiled = moveCardTo(g, hidden, "exile", "top");
        exiled.revealedTo = [caster.id];
        exiled.exiledWith = holder;
      }
      for (const id of bottomOrder(g, source, effects.indexOf(effect), true, looked.filter((id) => id !== hidden))) moveCardTo(g, id, "library", "bottom");
      log(g, null, hidden ? `${caster.name} regarde ${plural(looked.length, "carte")}, en exile une face cachée (hideaway) et met le reste dessous dans un ordre aléatoire.` : `${caster.name} n'a aucune carte à cacher (hideaway).`);
      break;
    }
    case "lookTopKeepOne": {
      const chosen = source.choices?.[effects.indexOf(effect)] ?? [];
      const entered = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      const x = entered && entered.zone === "battlefield" ? Math.max(0, creatureStats(g, entered).power) : chosen.length;
      const looked = caster.zones.library.slice(0, x);
      const rest = looked.filter((id) => !chosen.includes(id));
      for (const id of inChosenOrder(source, orderKey(effects.indexOf(effect)), rest)) moveCardTo(g, id, "library", "bottom");
      log(g, null, `${caster.name} regarde ${plural(looked.length, "carte")} du dessus de sa bibliothèque et en met ${rest.length} dessous.`);
      break;
    }
    case "drawIfGreatestPower": {
      const entered = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (!entered || entered.zone !== "battlefield" || !isCreature(g, entered)) break;
      const power = creatureStats(g, entered).power;
      // Une seule lecture du champ de bataille (mille créatures : #848).
      const greatest = withReadOnlyLayers(g, () =>
        g.turnOrder
          .flatMap((id) => g.players[id]!.zones.battlefield)
          .map((id) => g.cards[id]!)
          .filter((c) => c.instanceId !== entered.instanceId && isCreature(g, c))
          .every((c) => creatureStats(g, c).power < power),
      );
      if (greatest) drawCards(g, g.players[entered.controllerId]!, 1);
      else log(g, null, `${cardName(g, entered)} n'a pas la plus grande force : pas de pioche.`);
      break;
    }
    default:
      return false;
  }
  return true;
}

/** Atraxa : les huit types de carte (205.2a). */
const ALL_CARD_TYPES = ["artifact", "battle", "creature", "enchantment", "instant", "land", "planeswalker", "sorcery"];

/** Les cartes qui vont au-dessous de la bibliothèque : « in a random order » mélangées, sinon dans l'ordre choisi par leur propriétaire (401.4). */
function bottomOrder(g: GameState, source: CardInstance, index: number, random: boolean, ids: CardInstanceId[]): CardInstanceId[] {
  if (!random) return inChosenOrder(source, orderKey(index), ids);
  const out = [...ids];
  g.rngState = shuffleInPlace(out, g.rngState);
  return out;
}

/** « Attacking that player or a planeswalker they control » : le joueur, ou l'un de ses planeswalkers, au choix du contrôleur de la créature (508.4). */
function defenseurDe(g: GameState, chooser: PlayerId, joueur: PlayerId, conseil: string | undefined, nom: string): string {
  const walkers = Object.values(g.cards).filter((c) => c.zone === "battlefield" && c.controllerId === joueur && /\bPlaneswalker\b/.test(currentTypeLine(g, c))).map((c) => c.instanceId);
  if (walkers.length === 0) return joueur;
  const options = [{ id: joueur, label: g.players[joueur]!.name }, ...walkers.map((id) => ({ id, cardId: id, label: cardName(g, g.cards[id]!) }))];
  return askReplacementChoice(chooser, `${nom} : qui attaque-t-elle ?`, options, options.some((o) => o.id === conseil) ? conseil! : joueur);
}
