import { CANT_BE_BLOCKED_BY_PLAYER_PREFIX } from "../restrictions-combat.js";
import { isActivePlayer } from "../modes.js";
import { rangsDepuis } from "../effects.js";
import { editCardOf, editCard } from "../etat-copie.js";
import { creatureStats, isCreature } from "../combat.js";
import type { Effect } from "../effects.js";
import { KEYWORD_HELP } from "../effects-support.js";
import { addContinuousEffect, nextTimestamp } from "../layers.js";
import { meldResultData } from "../meld.js";
import { arriveAttaquant } from "../reducer-combat.js";
import { COMBAT_STEPS, WORD_OPTION, keepSeatKey, addCounters, applySpellEffects, copyTokenKind, copyTokenReplacement, tokenCount, removeAttacker, assignAbilityTargets, modalAtStack, targetName, cardName, changeLife, currentTypeLine, emit, emitEnters, gameLosers, leaveGame, log, logGameEnd, meldInto, moveCardTo, newInstance, opponentsOf, plural, setClassLevel, setMonarch, untap } from "../reducer.js";
import type { CardInstance } from "../types.js";
import { repriseDe, type EffectContext } from "./context.js";
import { noterProvoquees } from "./revelees.js";
import { V } from "../reducer-variables.js";
import { deplacesAinsi } from "./de-cette-facon.js";
import { askReplacementChoice } from "../replacement.js";

/** Tour de jeu, phases, monarque, combat, niveaux de classe et effets de durée. Retourne faux si l'effet n'est pas de cette famille. */
export function applyTourCombatEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, effects, targets, legal, caster, ability, sourceName, state, self, whoOf, amountOf, card, player, allMatching } = c;
  switch (effect.type) {
    case "lifeLockTurn":
      caster.lifeLockTurn = g.turn.number;
      log(g, null, `Jusqu'à la fin du tour, les points de vie de ${caster.name} ne peuvent pas changer.`);
      break;
    case "playerUntilNextTurn": {
      const beneficiaire = effect.cible === undefined ? caster : legal[effect.cible] ? player(effect.cible) : undefined;
      if (!beneficiaire) break;
      const shield = (beneficiaire.untilNextTurn ??= {});
      if (effect.lifeCantChange) shield.lifeCantChange = true;
      if (effect.protection) shield.protection = true;
      if (effect.protectionFromOpponents) shield.protectionFromOpponents = true;
      if (effect.hexproof) shield.hexproof = true;
      if (effect.opponentsCreaturesEnterTapped) shield.opponentsCreaturesEnterTapped = true;
      const parts = [
        effect.opponentsCreaturesEnterTapped ? "les créatures de ses adversaires arrivent engagées" : "",
        effect.lifeCantChange ? "ses points de vie ne peuvent pas changer" : "",
        effect.protection ? "il a la protection contre tout" : "",
        effect.hexproof ? "il a la défense talismanique" : "",
        effect.protectionFromOpponents ? "il a la protection contre chaque adversaire" : "",
      ].filter(Boolean);
      log(g, null, `Jusqu'au prochain tour de ${beneficiaire.name}, ${parts.join(" et ")}.`);
      break;
    }
    case "siegeDefeated": {
      const siege = ability ? g.cards[ability.sourceId] : undefined;
      if (siege?.zone === "battlefield") {
        const name = cardName(g, siege);
        const hasBack = Boolean(g.cardData[siege.cardId]?.faces?.[1]);
        moveCardTo(g, siege.instanceId, "exile", "top");
        if (hasBack && g.cards[siege.instanceId]?.zone === "exile") {
          g.cards[siege.instanceId]!.castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, reason: `${name} vaincue`, caster: caster.id, castFace: 1 };
          log(g, null, `${name} est vaincue : exilée, ${caster.name} peut la lancer transformée sans payer son coût.`);
        } else {
          log(g, null, `${name} est vaincue : exilée.`);
        }
      }
      break;
    }
    case "monarch": {
      const [p] = effect.who === "you" ? [caster] : whoOf(effect.who);
      if (p) setMonarch(g, p.id);
      break;
    }
    case "extraTurn": {
      const players = effect.who === "you" ? [caster] : whoOf(effect.who);
      const tours = effect.count === undefined ? 1 : Math.max(0, amountOf(effect.count));
      if (tours === 0) break;
      for (const p of players) {
        if (p.hasConceded) continue;
        for (let i = 0; i < tours; i++) {
          (g.extraTurns ??= []).push(p.id);
          const index = g.extraTurns.length - 1;
          const cle = effect.endStep ? `${source.instanceId}:${g.turn.number}:${index}` : undefined;
          if (effect.skipUntap || effect.noSchemes || cle) (g.extraTurnRules ??= []).push({ index, ...(effect.skipUntap ? { skipUntap: true } : {}), ...(effect.noSchemes ? { noSchemes: true } : {}), ...(cle ? { endStep: cle } : {}) });
          // 603.7 : la capacité retardée existe dès maintenant ; elle attend l'étape de fin du tour supplémentaire (`extraTurn`).
          if (cle) (g.delayedTriggers ??= []).push({ text: `At the beginning of the end step, ${effect.endStep}.`, sourceId: ability?.sourceId ?? source.instanceId, controllerId: caster.id, cardId: source.instanceId, step: "end", playerId: p.id, extraTurn: cle });
        }
        log(g, null, `${p.name} prendra ${tours > 1 ? `${tours} tours supplémentaires` : "un tour supplémentaire"} après celui-ci.`);
      }
      break;
    }
    case "controlPlayerTurn": {
      // 722.1 : l'effet se résout maintenant, mais le contrôle ne commence qu'au prochain tour du joueur ciblé (le plus récent l'emporte).
      const p = player(effect.target);
      if (!p || p.hasConceded) break;
      if (p.id === caster.id) {
        log(g, null, `${caster.name} contrôle déjà son propre tour : sans effet.`);
        break;
      }
      (g.turnControlPending ??= []).push({ controllerId: caster.id, controlledId: p.id });
      log(g, null, `${caster.name} contrôlera ${p.name} pendant son prochain tour.`);
      break;
    }
    case "controlThenExtraTurn": {
      // « After that turn, that player takes an extra turn » : seulement si l'effet précédent a bien pris le contrôle.
      const last = g.turnControlPending?.[g.turnControlPending.length - 1];
      if (last && last.controllerId === caster.id) last.extraTurnAfter = true;
      break;
    }
    case "extraPhases": {
      const step = g.turn.step;
      const inMain = step === "main1" || step === "main2";
      const inCombat = COMBAT_STEPS.includes(step);
      const ok = (effect.during === "main" ? inMain : effect.during === "combat" ? inCombat : inMain || inCombat || step === "untap" || step === "upkeep" || step === "draw") && (!effect.yourTurn || isActivePlayer(g, caster.id));
      const condOk = !effect.onlyIf || (effect.onlyIf === "yourMainPhase" ? isActivePlayer(g, caster.id) && inMain : (g.turn.combats ?? 0) <= 1 && (effect.onlyIf === "firstCombat" || isActivePlayer(g, caster.id)));
      if (!condOk) break;
      if (!ok) {
        log(g, null, "Les phases supplémentaires n'ont pas lieu : l'effet doit se résoudre pendant la phase indiquée.");
        break;
      }
      // Les phases créées plus tard ont lieu avant celles créées plus tôt (500.8).
      const before = g.turn.extraPhases?.length ?? 0;
      g.turn.extraPhases = [...effect.phases, ...(g.turn.extraPhases ?? [])];
      // Position depuis la fin : elle ne bouge pas quand d'autres phases s'ajoutent en tête ou sont consommées (voir `extraCombatOnly`).
      const seules = effect.onlyTargetsFrom !== undefined ? { ids: rangsDepuis(targets, effect.onlyTargetsFrom).flatMap((i) => (card(i)?.zone === "battlefield" ? [card(i)!.instanceId] : [])) } : effect.onlyAttackers;
      if (seules) effect.phases.forEach((p, i) => { if (p === "combat") (g.turn.extraCombatOnly ??= {})[before + effect.phases.length - 1 - i] = seules; });
      const obligees = effect.obligees && { ids: [...(state.retiresDuCombat ?? [])], source: sourceName, ...(effect.obligees.epargne ? { epargne: caster.id } : {}) };
      if (obligees) effect.phases.forEach((p, i) => { if (p === "combat") (g.turn.extraCombatObligees ??= {})[before + effect.phases.length - 1 - i] = obligees; });
      if (effect.degage) effect.phases.forEach((p, i) => { if (p === "combat") ((g.turn.combatsDegages ??= {})[before + effect.phases.length - 1 - i] ??= []).push({ source: ability?.sourceId ?? source.instanceId, controllerId: caster.id }); });
      log(g, null, `Après cette phase : ${effect.phases.map((p) => (p === "combat" ? "une phase de combat supplémentaire" : p === "beginning" ? "une phase de début supplémentaire" : "une phase principale supplémentaire")).join(", puis ")}.`);
      break;
    }
    case "extraUpkeep":
      g.turn.extraUpkeeps = (g.turn.extraUpkeeps ?? 0) + 1;
      log(g, null, `${g.players[g.turn.activePlayerId]!.name} aura une étape d'entretien supplémentaire.`);
      break;
    case "approach": {
      const name = cardName(g, source);
      const castCount = (caster.castNames ?? []).filter((n) => n === name).length;
      if (source.castFromHand && castCount >= 2) {
        const losers = gameLosers(g, opponentsOf(g, caster.id), caster);
        if (losers.length > 0) {
          for (const p of losers) p.lostReason = `${caster.name} gagne avec ${name}`;
          logGameEnd(g, `${caster.name} gagne la partie grâce à ${name} !`);
          leaveGame(g, losers);
        }
        break;
      }
      if (source.zone === "stack") {
        const owner = g.players[source.ownerId]!;
        moveCardTo(g, source.instanceId, "library", Math.min(effect.position - 1, owner.zones.library.length));
        log(g, null, `${name} va en ${effect.position}e position de la bibliothèque de ${owner.name}.`);
      }
      changeLife(g, caster.id, effect.life);
      break;
    }
    case "goadChosenName": {
      const holder = ability ? g.cards[ability.sourceId] : undefined;
      const said = source.choices?.[effects.indexOf(effect)]?.[0]?.slice(WORD_OPTION.length);
      if (holder && said) {
        holder.chosenNames = [...new Set([...(holder.chosenNames ?? []), said])];
        log(g, null, `${sourceName} : nom choisi, ${said}.`);
      }
      const names = holder?.chosenNames ?? (said ? [said] : []);
      for (const id of g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield)) {
        const c = editCard(g, id);
        if (c.faceDown || !isCreature(g, c) || !names.includes(cardName(g, c))) continue;
        c.goadedBy = [...new Set([...(c.goadedBy ?? []), caster.id])];
        log(g, null, `${cardName(g, c)} est provoqué(e) par ${caster.name}.`);
      }
      break;
    }
    case "attackerDoesSame": {
      // 506.2 : le joueur attaquant est le joueur actif ; seulement s'il est un adversaire du contrôleur de la Malédiction.
      const attacker = g.turn.activePlayerId;
      if (attacker === caster.id || !opponentsOf(g, caster.id).some((p) => p.id === attacker)) break;
      applySpellEffects(g, { ...source, controllerId: attacker }, effect.effects, [], []);
      break;
    }
    case "devientBloquee": {
      // 509.1h : elle devient bloquée et le reste jusqu'à la fin du combat, sans bloqueur ; 509.3c : « becomes blocked » se déclenche.
      const liste = effect.filter ? allMatching(effect.filter) : [card(effect.target!)];
      for (const c of liste) {
        if (!c || c.zone !== "battlefield" || !g.combat?.attackers[c.instanceId] || g.combat.blocked.includes(c.instanceId)) continue;
        g.combat.blocked.push(c.instanceId);
        emit(g, { type: "blocked", cardId: c.instanceId });
        log(g, null, `${cardName(g, c)} devient bloqué(e).`);
      }
      break;
    }
    case "perdMotsCles": {
      const c = g.cards[ability?.eventCardId ?? ability?.sourceId ?? source.instanceId];
      if (c?.zone !== "battlefield") break;
      addContinuousEffect(g, { layer: 6, duration: { type: effect.duration === "forever" ? "forever" : "endOfTurn" }, affected: [c.instanceId], mod: { kind: "loseKeywords", keywords: effect.keywords } });
      log(g, null, `${cardName(g, c)} perd ${effect.keywords.map((k) => KEYWORD_HELP[k]?.name.toLowerCase() ?? k).join(" et ")}.`);
      break;
    }
    case "unblockableByMostLife": {
      // The Black Gate : le joueur est choisi à la résolution (608.2d) ; la restriction vaut pour les créatures qu'il contrôle au moment du blocage (611.2c).
      const c = card(effect.target);
      if (!c || c.zone !== "battlefield") break;
      const alive = g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded);
      const most = Math.max(...alive.map((p) => p.life));
      const tied = alive.filter((p) => p.life === most);
      const chosen = tied.length === 1 ? tied[0]!.id : askReplacementChoice(caster.id, `${sourceName} : quel joueur parmi ceux qui ont le plus de points de vie ?`, tied.map((p) => ({ id: p.id, label: p.name })), (tied.find((p) => p.id !== c.controllerId) ?? tied[0]!).id);
      addContinuousEffect(g, { layer: 6, duration: { type: "endOfTurn" }, affected: [c.instanceId], mod: { kind: "keywords", keywords: [CANT_BE_BLOCKED_BY_PLAYER_PREFIX + chosen] } });
      log(g, null, `${cardName(g, c)} ne peut pas être bloquée par les créatures de ${g.players[chosen]!.name} ce tour-ci.`);
      break;
    }
    case "choisirPermanents": {
      const index = effects.indexOf(effect);
      const rangs = effect.parAdversaire ? opponentsOf(g, caster.id).map((_, rang) => rang) : [0];
      const choisis = rangs.flatMap((rang) => source.choices?.[keepSeatKey(index, rang, 0)] ?? []).flatMap((id) => (g.cards[id]?.zone === "battlefield" ? [g.cards[id]!] : []));
      state.choisis = choisis.map((c) => c.instanceId);
      const forces = choisis.map((c) => creatureStats(g, c).power);
      state.ecartForceChoisis = forces.length > 1 ? Math.max(...forces) - Math.min(...forces) : 0;
      if (choisis.length > 0) log(g, null, `${caster.name} choisit ${choisis.map((c) => cardName(g, c)).join(", ")}.`);
      break;
    }
    case "changerCouleur": {
      const une = effect.soi ? self : effect.target !== undefined ? card(effect.target) : undefined;
      const liste = effect.filter ? allMatching(effect.filter) : une && (une.zone === "battlefield" || une.zone === "stack") ? [une] : [];
      if (liste.length === 0) break;
      const noms: Record<string, string> = { W: "blanc", U: "bleu", B: "noir", R: "rouge", G: "vert" };
      const choisirCouleurs = (): string[] => {
        // « The color or colors of your choice » : une couleur au moins, puis d'autres ou aucune.
        const prises: string[] = [];
        for (;;) {
          const reste = Object.keys(noms).filter((k) => !prises.includes(k));
          if (reste.length === 0) return prises;
          const pris = askReplacementChoice(caster.id, `${sourceName} : ${prises.length === 0 ? "quelle couleur" : `${prises.map((k) => noms[k]).join(" et ")}, et quelle autre couleur`} ?`, [...reste.map((k) => ({ id: k, label: noms[k]! })), ...(prises.length > 0 ? [{ id: "fin", label: "Aucune autre" }] : [])], prises.length > 0 ? "fin" : "W");
          if (pris === "fin") return prises;
          prises.push(pris);
        }
      };
      const colors = effect.auChoix === "choisie" ? (source.chosenType ? [source.chosenType] : []) : effect.auChoix === "plusieurs" ? choisirCouleurs() : effect.auChoix ? [askReplacementChoice(caster.id, `${sourceName} : quelle couleur ?`, Object.keys(noms).map((k) => ({ id: k, label: noms[k]! })), "W")] : effect.colors;
      addContinuousEffect(g, { layer: 5, duration: { type: effect.duration === "forever" ? "forever" : "endOfTurn" }, affected: liste.map((c) => c.instanceId), mod: { kind: "setColors", colors } });
      log(g, null, `${liste.map((c) => cardName(g, c)).join(", ")} : ${colors.length === 5 ? "toutes les couleurs" : colors.length === 0 ? "incolore" : colors.map((k) => noms[k] ?? k).join(" et ")}${effect.duration === "forever" ? "" : " jusqu'à la fin du tour"}.`);
      break;
    }
    case "removeFromCombat": {
      // 506.4 : la créature n'est plus attaquante ni bloqueuse ; un attaquant qu'elle bloquait reste bloqué.
      if (effect.groupe) {
        const retires = g.combat ? allMatching(effect.groupe) : [];
        for (const c of retires) {
          removeAttacker(g.combat!, c.instanceId);
          delete g.combat!.blockers[c.instanceId];
        }
        state.retiresDuCombat = retires.map((c) => c.instanceId);
        if (retires.length > 0) log(g, null, `${retires.map((c) => cardName(g, c)).join(", ")} ${retires.length > 1 ? "sont retiré(e)s" : "est retiré(e)"} du combat.`);
        if (effect.degage) for (const c of retires) if (g.cards[c.instanceId]!.tapped) untap(g, editCardOf(g, g.cards[c.instanceId]!));
        break;
      }
      const c = card(effect.target!);
      if (!c || c.zone !== "battlefield" || !g.combat) break;
      removeAttacker(g.combat, c.instanceId);
      delete g.combat.blockers[c.instanceId];
      log(g, null, `${cardName(g, c)} est retiré(e) du combat.`);
      break;
    }
    case "removeEventFromCombat": {
      // 506.4 : la créature de l'événement (sinon la source) n'est plus attaquante ni bloqueuse ; un attaquant qu'elle bloquait reste bloqué.
      const id = (effect.soi ? undefined : ability?.eventCardId) ?? ability?.sourceId ?? source.instanceId;
      const c = g.cards[id];
      if (!c || c.zone !== "battlefield" || !g.combat) break;
      removeAttacker(g.combat, c.instanceId);
      delete g.combat.blockers[c.instanceId];
      log(g, null, `${cardName(g, c)} est retiré(e) du combat.`);
      break;
    }
    case "opponentSplitsCostExiled": {
      // Coin of Fate : le contrôleur désigne l'adversaire (« an opponent »), qui choisit ; 400.7 : seules les cartes restées en exil comptent.
      const cards = (ability?.costExiledIds ?? []).map((id) => g.cards[id]).filter((x): x is CardInstance => !!x && x.zone === "exile");
      if (cards.length === 0) break;
      const foes = opponentsOf(g, caster.id);
      if (foes.length === 0) break;
      const foe = foes.length === 1 ? foes[0]! : g.players[askReplacementChoice(caster.id, `${sourceName} : quel adversaire choisit ?`, foes.map((p) => ({ id: p.id, label: p.name })), foes[0]!.id)]!;
      const pickId = cards.length === 1 ? cards[0]!.instanceId : askReplacementChoice(foe.id, `${sourceName} : quelle carte ${caster.name} met-il sous sa bibliothèque (l'autre revient sur le champ de bataille engagée) ?`, cards.map((x) => ({ id: x.instanceId, label: cardName(g, x) })), cards[0]!.instanceId);
      const bottom = g.cards[pickId]!;
      log(g, null, `${foe.name} choisit ${cardName(g, bottom)} : elle va sous la bibliothèque de ${caster.name}.`);
      moveCardTo(g, pickId, "library", "bottom");
      for (const other of cards) {
        if (other.instanceId === pickId) continue;
        const name = cardName(g, other);
        moveCardTo(g, other.instanceId, "battlefield", "top", { controllerId: caster.id, tapped: true });
        log(g, null, `${name} revient sur le champ de bataille engagé(e).`);
      }
      break;
    }
    case "eventPlayerCantAttackYouThisCombat": {
      const pid = ability?.eventPlayerId;
      if (!pid || pid === caster.id || !g.players[pid]) break;
      (g.attackBans ??= []).push({ attacker: pid, protectedId: caster.id, source: sourceName, combat: { turn: g.turn.number, n: g.turn.combats ?? 0 }, playerOnly: true });
      log(g, null, `${sourceName} : les créatures de ${g.players[pid]!.name} ne peuvent pas attaquer ${caster.name} pendant ce combat.`);
      break;
    }
    case "goad": {
      let power = 0;
      // « Goad each creature target player controls » : toutes les créatures du filtre (du joueur ciblé, s'il est encore légal).
      const each = effect.each
        ? effect.player !== undefined
          ? legal[effect.player] && player(effect.player)
            ? allMatching(effect.each).filter((c) => c.controllerId === player(effect.player!)!.id)
            : []
          : allMatching(effect.each).filter((c) => !effect.deLEvenement || c.controllerId === ability?.eventPlayerId)
        : [];
      // « goad each creature that had a double strike counter put on it this way » (Spectacular Showdown, Agitator Ant).
      if (effect.thisWayCounter) each.push(...(state.counteredThisWay ?? []).filter((r) => effect.thisWayCounter === "*" || r.kind === effect.thisWayCounter).map((r) => g.cards[r.id]!).filter((c) => c && c.zone === "battlefield" && !each.includes(c)));
      const listed = effect.fromIndex ? rangsDepuis(targets, effect.targets[0]!).map((i) => card(i)) : effect.targets.map((i) => card(i));
      if (effect.whileYouControlSource) {
        // 611.2b : « for as long as you control ~ » : rien si la durée est déjà finie (source partie ou passée sous un autre contrôle).
        const holder = source.ability ? g.cards[source.ability.sourceId] : self;
        if (!holder || holder.zone !== "battlefield" || holder.controllerId !== caster.id) break;
        for (let c of [...(effect.withSelf ? [holder] : []), ...listed]) {
          if (!c || c.zone !== "battlefield") continue;
          c = editCardOf(g, c);
          (c.goadedWhileSource ??= []).push({ by: caster.id, source: holder.instanceId, controlled: true });
          log(g, null, `${cardName(g, c)} est provoqué(e) par ${caster.name} tant que ce joueur contrôle ${cardName(g, holder)}.`);
        }
        break;
      }
      noterProvoquees(g, [...new Set([...each, ...listed])].flatMap((c) => (c?.zone === "battlefield" ? [c.instanceId] : [])));
      for (let c of [...each, ...listed]) {
        // 701.15 : on peut provoquer n'importe quelle créature, même l'une des siennes (elle doit alors attaquer un autre joueur que soi).
        if (!c || c.zone !== "battlefield") continue;
        c = editCardOf(g, c);
        c.goadedBy = [...new Set([...(c.goadedBy ?? []), caster.id])];
        power += Math.max(0, creatureStats(g, c).power);
        log(g, null, `${cardName(g, c)} est provoqué(e) par ${caster.name}.`);
      }
      if (effect.countersFromPower && self?.zone === "battlefield" && power > 0 && addCounters(g, self, "+1/+1", power) > 0) {
        log(g, null, `${cardName(g, self)} reçoit ${plural(power, "marqueur +1/+1", "marqueurs +1/+1")}.`);
      }
      break;
    }
    case "myriad": {
      const attacker = ability ? g.cards[ability.sourceId] : undefined;
      const defending = attacker ? g.combat?.attackers[attacker.instanceId] : undefined;
      if (!attacker || attacker.zone !== "battlefield" || !defending || !g.combat) break;
      for (const opponent of opponentsOf(g, caster.id)) {
        if (opponent.id === defending) continue;
        // 111.1 / 614.1a : les jetons copie passent par les remplacements (doublement, substitution).
        for (let k = 0, made = tokenCount(g, caster.id, 1, copyTokenKind(g, attacker.cardId)), sub = made > 0 ? copyTokenReplacement(g, caster.id, attacker.cardId) : undefined; k < made; k++) {
          const token = newInstance(g, sub ?? attacker.cardId, caster.id, "battlefield");
          token.faceIndex = sub ? 0 : attacker.faceIndex;
          token.isToken = true;
          token.tapped = true;
          caster.zones.battlefield.push(token.instanceId);
          g.combat.attackers[token.instanceId] = opponent.id;
          (g.endOfCombatExile ??= []).push(token.instanceId);
          emitEnters(g, token);
          log(g, null, `Myriade : un jeton copie de ${cardName(g, token)} attaque ${opponent.name}.`);
        }
      }
      break;
    }
    case "reflexive": {
      if (effect.parCartePiochee) {
        const { parCartePiochee: _p, ...une } = effect;
        for (let i = 0; i < (state.cartesPiochees ?? 0); i++) applySpellEffects(g, source, [une], [], []);
        break;
      }
      if (effect.afterCost && !state.paid) break;
      // « If you do, … » sans « when » : la suite fait partie de la même résolution.
      if (effect.inline) {
        applySpellEffects(g, source, effect.effects.effects, [], []);
        break;
      }
      if (effect.sacrificedThisWay && !(state.sacrificedCount ?? 0)) break;
      if (effect.revealedNonland && state.revealedNonlandMv === undefined) break;
      // Narset of the Ancient Way : seulement si une carte défaussée a le bon type ; elle devient « that card ».
      let discarded: string | undefined;
      if (effect.revelee) {
        if (!state.revelee) break;
        discarded = state.revelee;
      }
      if (effect.exces && V.excessDamage <= 0) break;
      if (effect.ceci) {
        const ainsi = deplacesAinsi(c, effect.ceci);
        if (ainsi.length === 0) break;
        // Plusieurs objets posés ensemble : « attach one of them to … » les désigne tous ; « it » est le dernier.
        discarded = ainsi.at(-1)!.cardId;
      }
      if (effect.ifDiscarded) {
        const types = (id: string) => (g.cardData[g.cards[id]!.cardId]?.typeLine ?? "").split("—")[0]!;
        discarded = (state.discardedThisWay ?? []).find((id) => g.cards[id] && (!effect.ifDiscarded!.type || new RegExp(`\\b${effect.ifDiscarded!.type}\\b`, "i").test(types(id))) && effect.ifDiscarded!.notTypes.every((t) => !new RegExp(`\\b${t}\\b`, "i").test(types(id))));
        if (!discarded) break;
      }
      const jeton = effect.jetonNomme ? [...caster.zones.battlefield].reverse().find((id) => g.cards[id]!.isToken && cardName(g, g.cards[id]!) === effect.jetonNomme) : undefined;
      if (effect.jetonNomme && !jeton) break;
      // 603.12 : la capacité réflexe est mise sur la pile maintenant ; son contrôleur choisit ses cibles à ce moment-là.
      const origin = ability ? g.cards[ability.sourceId] : source;
      const reflex = newInstance(g, source.cardId, source.controllerId, "stack");
      reflex.faceIndex = source.faceIndex;
      reflex.ownerId = source.controllerId;
      reflex.revealedTo = [...g.turnOrder];
      reflex.ability = {
        sourceId: ability?.sourceId ?? source.instanceId,
        sourceName,
        text: "When you do, …",
        index: -1,
        faceIndex: source.faceIndex,
        reflexive: effect.effects,
        ...(effect.optional ? { reflexiveOptional: true } : {}),
        ...(discarded ? { eventCardId: discarded } : jeton ? { eventCardId: jeton } : ability?.eventCardId ? { eventCardId: ability.eventCardId } : {}),
        ...(ability?.eventPlayerId ? { eventPlayerId: ability.eventPlayerId } : {}),
        ...(effect.revealedNonland ? { eventAmount: state.revealedNonlandMv } : effect.sacrificedThisWay ? { eventAmount: state.sacrificedCount ?? 0 } : ability?.eventAmount !== undefined ? { eventAmount: ability.eventAmount } : {}),
        ...(ability?.sacrificedStats ? { sacrificedStats: ability.sacrificedStats } : {}),
        ...repriseDe(state, effect.effects),
      };
      // Tester of the Tangential : « you may pay {X}. When you do, move X … » : le X payé en acceptant la capacité (107.3).
      if (source.xValue !== undefined) reflex.xValue = source.xValue;
      // Unleash the Inferno : « that amount of excess damage » : fixé maintenant.
      if (effect.exces) {
        reflex.xValue = V.excessDamage;
        reflex.ability.eventAmount = V.excessDamage;
        reflex.ability.reflexive = { ...effect.effects, targets: effect.effects.targets.map((t) => (t.permanent?.manaValueX === "max" ? { ...t, permanent: { ...t.permanent, manaValueX: undefined, maxManaValue: V.excessDamage } } : t)) };
      }
      // Intrepid Adversary : « When you pay this cost one or more times, put that many … » : la capacité réflexe connaît le nombre payé.
      if (state.nombrePaye !== undefined) {
        reflex.xValue = state.nombrePaye;
        reflex.ability.eventAmount = state.nombrePaye;
        const { modes } = effect.effects;
        if (effect.modesPayes && modes) reflex.ability.reflexive = { ...effect.effects, modes: { ...modes, max: Math.min(state.nombrePaye, modes.list.length) } };
      }
      // Nyssa of Traken : « up to that many target creatures » : le nombre de cibles est fixé maintenant.
      if (effect.sacrificedThisWay && effect.effects.targets.some((t) => t.maxEvent)) {
        reflex.ability.reflexive = { ...effect.effects, targets: effect.effects.targets.map((t) => (t.maxEvent ? { ...t, max: state.sacrificedCount ?? 0 } : t)) };
      }
      // Ancient Brass Dragon (« total mana value X or less »), Slight Malfunction (« up to X target creatures ») : X, le résultat du dé, est fixé maintenant.
      if (effect.effects.targets.some((t) => t.duResultat)) {
        const x = state.dieRoll ?? 0;
        reflex.ability.reflexive = { ...effect.effects, targets: effect.effects.targets.map(({ duResultat, ...t }) => (duResultat === "valeur" ? { ...t, maxTotalManaValue: x } : duResultat === "nombre" ? { ...t, max: x } : t)) };
      }
      // 700.2b / 603.12 : capacité réflexe modale (Voltstorm Angel) : ses modes, puis ses cibles, sont choisis en la mettant sur la pile.
      if (modalAtStack(g, reflex, reflex.ability.reflexive ?? effect.effects)) {
        reflex.modes = { atStack: true };
        g.stack.push(reflex.instanceId);
        log(g, null, `Capacité réflexe de ${sourceName} (${caster.name} choisit les modes).`);
        break;
      }
      if (!assignAbilityTargets(g, reflex, (reflex.ability.reflexive ?? effect.effects).targets)) {
        log(g, null, `La capacité réflexe de ${origin ? cardName(g, origin) : sourceName} n'a pas de cible valide.`);
        break;
      }
      g.stack.push(reflex.instanceId);
      // Une seule cible possible : le moteur la prend, et le journal la nomme (sinon on ne sait pas qui reçoit l'effet).
      const chosen = reflex.targets ?? [];
      log(
        g,
        null,
        reflex.ability.needsTargets
          ? `Capacité réflexe de ${sourceName} (${caster.name} choisit ses cibles).`
          : chosen.length > 0
            ? `Capacité réflexe de ${sourceName} : ${caster.name} vise ${chosen.map((t) => targetName(g, t)).join(", ")} (seule cible possible).`
            : `Capacité réflexe de ${sourceName}.`,
      );
      break;
    }
    case "forceBlock": {
      let c = card(effect.target);
      const attacker = effect.attaquant !== undefined ? card(effect.attaquant) : effect.attackerIsEvent ? (ability?.eventCardId ? g.cards[ability.eventCardId] : undefined) : self;
      if (!c || c.zone !== "battlefield" || !attacker || attacker.zone !== "battlefield") break;
      c = editCardOf(g, c);
      (c.blockRequirements ??= []).push({ attackerId: attacker.instanceId, turn: g.turn.number, ...(effect.ceCombat ? { combat: g.turn.combats ?? 0 } : {}) });
      log(g, null, `${cardName(g, c)} doit bloquer ${cardName(g, attacker)} ${effect.ceCombat ? "pendant ce combat" : "ce tour-ci"} si elle le peut.`);
      break;
    }
    case "monarchIfDies": {
      const c = legal[effect.target] ? card(effect.target) : undefined;
      if (c && c.zone === "battlefield") c.monarchOnDeath = { playerId: caster.id, turn: g.turn.number, ifCommander: effect.ifCommander };
      break;
    }
    case "crewed":
      if (self?.zone === "battlefield") {
        const first = !self.crewedBy;
        if (!self.crewed) {
          self.crewed = nextTimestamp(g);
          log(g, null, `${cardName(g, self)} devient une créature-artefact jusqu'à la fin du tour.`);
        }
        self.crewedBy = [...new Set([...(self.crewedBy ?? []), ...(ability?.crewIds ?? [])])];
        emit(g, { type: "crewed", cardId: self.instanceId, crewIds: ability?.crewIds ?? [], first });
      }
      break;
    case "meld": {
      // Fusion : la source et la carte nommée, que le lanceur possède et contrôle toutes deux.
      const src = ability ? g.cards[ability.sourceId] : self;
      const mine = (c: CardInstance) => c.zone === "battlefield" && c.ownerId === caster.id && c.controllerId === caster.id && !c.faceDown && !c.merged;
      if (!src || !mine(src)) {
        log(g, null, "La fusion n'a pas lieu.");
        break;
      }
      const partners = caster.zones.battlefield
        .map((id) => g.cards[id]!)
        .filter((c) => c !== src && mine(c) && cardName(g, c) === effect.partner && new RegExp(`\\b${effect.partnerType}\\b`, "i").test(currentTypeLine(g, c)));
      // « a creature named … » : s'il y en a plusieurs, le joueur choisit ; une vraie carte est conseillée (une copie ne s'assemble pas, 701.42b).
      const conseil = partners.find((c) => !c.isToken && !c.copyBaseId) ?? partners[0];
      const choisi = partners.length > 1 ? askReplacementChoice(caster.id, `Avec quelle carte assembler ${cardName(g, src)} ?`, partners.map((c) => ({ id: c.instanceId, label: `${cardName(g, c)}${c.isToken ? " (jeton)" : c.copyBaseId ? " (copie)" : ""}` })), conseil!.instanceId) : conseil?.instanceId;
      const partner = choisi ? g.cards[choisi] : undefined;
      const mv = (c: CardInstance) => g.cardData[c.cardId]?.manaValue ?? 0;
      const data = partner ? meldResultData(effect.into, mv(src) + mv(partner)) : undefined;
      if (!partner || !data) {
        log(g, null, partner ? `${effect.into} : carte de fusion inconnue, à gérer à la main.` : `La fusion n'a pas lieu : il faut aussi ${effect.partner}.`);
        break;
      }
      meldInto(g, src, partner, data);
      break;
    }
    case "craftReturn": {
      // Fabrication : la carte exilée pour le coût revient transformée sous le contrôle de son propriétaire.
      let src = ability ? g.cards[ability.sourceId] : undefined;
      if (!src || src.zone !== "exile") break;
      const faces = g.cardData[src.cardId]?.faces;
      src = editCardOf(g, src);
      if (faces?.length === 2) src.faceIndex = 1;
      const back = moveCardTo(g, src.instanceId, "battlefield", "top", { controllerId: src.ownerId });
      log(g, null, `${cardName(g, back)} revient sur le champ de bataille${faces?.length === 2 ? " transformée" : ""}.`);
      break;
    }
    case "station":
      if (self?.zone === "battlefield") {
        // 702.184a : la force de la créature engagée quand la capacité se résout (sa dernière force connue si elle est partie).
        const tapped = ability?.stationCreatureId ? g.cards[ability.stationCreatureId] : undefined;
        const power = tapped?.zone === "battlefield" && isCreature(g, tapped) ? Math.max(0, creatureStats(g, tapped).power) : (ability?.stationPower ?? 0);
        const n = addCounters(g, self, "charge", power);
        log(g, null, `${cardName(g, self)} reçoit ${plural(n, "marqueur")} de charge (${self.counters["charge"] ?? 0} au total).`);
      }
      break;
    case "ninjutsu": {
      // 702.49a : la carte doit encore être dans la main (ou la zone de commandement) ; elle n'a pas été déclarée attaquante (pas de « whenever attacks »).
      const ninja = ability ? g.cards[ability.sourceId] : undefined;
      if (!ninja || (ninja.zone !== "hand" && ninja.zone !== "command")) break;
      const entered = moveCardTo(g, ninja.instanceId, "battlefield", "top", { controllerId: caster.id, tapped: true });
      const as = ability?.attackAs;
      const attaque = !!as && arriveAttaquant(g, entered, as);
      log(g, null, `${caster.name} met ${cardName(g, entered)} sur le champ de bataille (ninjutsu)${as && attaque ? `, engagé(e) et attaquant ${g.players[as.player]!.name}` : ""}.`);
      break;
    }
    case "saddled":
      if (effect.target !== undefined) {
        // 702.171b : la désignation est donnée par un effet, sans créature engagée.
        const c = card(effect.target);
        if (c?.zone !== "battlefield" || c.saddled) break;
        log(g, null, `${cardName(g, c)} est sellé jusqu'à la fin du tour.`);
        emit(g, { type: "action", action: "selle", playerId: c.controllerId, cardId: c.instanceId, premier: true });
        editCardOf(g, c).saddled = true;
        break;
      }
      if (self?.zone === "battlefield") {
        if (!self.saddled) log(g, null, `${cardName(g, self)} est sellé jusqu'à la fin du tour.`);
        // Fortune, Rambling Possum : « becomes saddled for the first time each turn » (la désignation cesse à la fin du tour, 702.171b).
        if (!self.saddled) emit(g, { type: "action", action: "selle", playerId: self.controllerId, cardId: self.instanceId, premier: true });
        // Reckless Velocitaur : « saddles a Mount » (702.171c : engagée pour payer le coût, une fois la capacité résolue).
        if (!self.saddled) for (const id of ability?.crewIds ?? []) emit(g, { type: "action", action: "selleUne", playerId: self.controllerId, cardId: id, autreId: self.instanceId });
        self.saddled = true;
        self.saddledBy = [...new Set([...(self.saddledBy ?? []), ...(ability?.crewIds ?? [])])];
      }
      break;
    case "classLevel": {
      // Une Classe monte d'un niveau (le niveau suivant seulement), puis ses capacités de ce niveau se déclenchent.
      if (!self || self.zone !== "battlefield" || effect.level !== (self.counters["niveau"] ?? 1) + 1) break;
      setClassLevel(g, self, effect.level);
      log(g, null, `${cardName(g, self)} monte au niveau ${effect.level}.`);
      emit(g, { type: "classLevel", cardId: self.instanceId, level: effect.level });
      break;
    }
    default:
      return false;
  }
  return true;
}
