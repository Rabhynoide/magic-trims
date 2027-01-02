import { editCardOf, editCard } from "../etat-copie.js";
import { creatureStats, isCreature } from "../combat.js";
import { isLegalTarget, matchesPermanent } from "../effects-match.js";
import { addContinuousEffect } from "../layers.js";
import type { Effect } from "../effects.js";
import { WORD_OPTION, addDelayedAction, moveCardTo, stackTargetSpecs, targetName, arriverAttaquante, opponentsOf, cardName, copiable, copyDataWith, currentTypeLine, confirmKey, copyPerCreatureOptions, copySpellOnStack, copyTokenReplacement, copyTokenKind, emitEnters, giveControl, log, newInstance, plural, tokenCount } from "../reducer.js";
import type { EffectContext } from "./context.js";
import { creerJetonsCopies, valeursEvenement, hoteConnu, type ValeursCopie } from "./jetons-copies.js";
import type { CopyExcept } from "../effects-types.js";
import type { Duration } from "../effects-types-condition.js";
import { askReplacementChoice } from "../replacement.js";
import { rangCible, rangsDepuis, remplacerCible, specAt, type Target } from "../effects-types.js";
import type { CardInstance } from "../types.js";
import { selfToTilde } from "../text.js";
import { autresSortsLances, copierCapacite, copierPourCibles, copierSort, estSortDePermanent, peutEtreCopie, sortSurLaPile } from "./copies-sorts.js";
import { comptJournal } from "../statics-conditions-tour.js";

/**
 * 201.5 : la capacité gardée par la copie (« except it has this ability ») parle de l'objet lui-même. Volrath, the
 * Shapestealer s'y nomme : devenu une copie, il porte un autre nom, donc son nom y est remplacé par « this permanent ».
 */
const ligneSansNom = (ligne: string, nom: string): string => (nom ? selfToTilde(ligne, nom).replace(/~/g, "this permanent") : ligne);

/**
 * `carte` devient une copie des valeurs données (707.2, couche 1), avec les exceptions (707.9) et la durée de l'effet. Retourne son nom d'avant.
 * Sert à `becomeCopy` et à la brique `devientCopie`.
 */
export function devenirCopie({ g, caster }: EffectContext, carte: CardInstance, values: ValeursCopie, o: { except?: CopyExcept; duration?: Duration; tantQueEngage?: string; /** Copie liée à un objet, ou jusqu'à une étape de fin (`CardInstance.copieLiee`). */ liee?: Pick<NonNullable<CardInstance["copieLiee"]>, "par" | "finAuTour"> }): string {
  let except = o.except ?? {};
  const self = editCardOf(g, carte);
  // Thespian's Stage : « except it has this ability » : la ligne de la capacité activée qui fait la copie (prise dans le texte d'origine).
  if (except.thisAbility) {
    const own = g.cardData[self.copyBaseId ?? self.cardId];
    const line = (own?.oracleText ?? "").split("\n").find((l) => /\bbecomes? a copy of/i.test(l));
    except = { ...except, thisAbility: undefined, abilities: [...(except.abilities ?? []), ...(line ? [ligneSansNom(line, own?.name ?? "")] : [])] };
  }
  // Sunfrill Imitator : « except its name is ~ » : le nom de la carte d'origine (707.9b).
  if (except.name === "~") except = { ...except, name: g.cardData[self.copyBaseId ?? self.cardId]?.name ?? cardName(g, self) };
  const copyId = copyDataWith(g, values.dataId, values.faceIndex, except);
  const before = cardName(g, self);
  if (o.liee) {
    // 613.7 : la plus récente recouvre les copies temporaires d'avant, et leur survit.
    self.copieLiee = { ...o.liee, copie: copyId, revert: self.copieLiee?.revert ?? self.copyUntilTurnOf?.revert ?? self.tempCopyRevert ?? self.cardId };
    delete self.tempCopyRevert;
    delete self.copyUntilTurnOf;
  } else if (o.tantQueEngage) self.copyWhileTapped = { of: o.tantQueEngage, revert: self.copyWhileTapped?.revert ?? self.cardId };
  else if (o.duration === "untilYourNextTurn") {
    // 613.7 : posée après une copie « jusqu'à la fin du tour », elle la recouvre et lui survit.
    self.copyUntilTurnOf = { playerId: caster.id, revert: self.copyUntilTurnOf?.revert ?? self.tempCopyRevert ?? self.cardId };
    delete self.tempCopyRevert;
  } else if (o.duration !== "forever") self.tempCopyRevert ??= self.cardId;
  else {
    // Sans durée (611.2a) : elle recouvre pour de bon les copies temporaires d'avant.
    delete self.tempCopyRevert;
    delete self.copyUntilTurnOf;
    delete self.copieJusquaFaceCachee;
    delete self.copieLiee;
  }
  self.copyBaseId ??= self.cardId;
  self.cardId = copyId;
  self.faceIndex = 0;
  return before;
}

/** Copies de cartes, de sorts, de jetons et de capacités. Retourne faux si l'effet n'est pas de cette famille. */
export function applyCopiesEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, effects, targets, legal, caster, ability, sourceName, state, self, card, player, noteObject, allMatching, amountOf } = c;
  switch (effect.type) {
    case "copyEventCard": {
      // Ashling : un jeton copie de l'Élémental sacrifié, avec la célérité, sacrifié à la fin du tour sauf paiement.
      // Cadric : une copie du permanent arrivé (ses données actuelles).
      // The Scarab God : la carte ciblée, exilée par l'effet d'avant (sa face avant hors du champ de bataille, 712.8a).
      if (effect.eachExiled) {
        // Hour of Eternity : un jeton par carte exilée ainsi, copie de ses valeurs copiables (707.2 ; face avant hors du champ, 712.8a) avec l'exception (707.9b).
        for (const id of [...state.exiledThisWay]) {
          const ex = g.cards[id];
          if (ex && ex.zone === "exile" && g.cardData[ex.cardId]) creerJetonsCopies(c, { dataId: ex.cardId, faceIndex: 0 }, { except: effect.except, haste: effect.haste, duration: effect.duration });
        }
        break;
      }
      const aimed = effect.target !== undefined ? (legal[effect.target] ? card(effect.target) : undefined) : undefined;
      if (effect.target !== undefined && (!aimed || aimed.zone === "battlefield" || aimed.zone === "stack" || (effect.exiledOnly && aimed.zone !== "exile"))) break;
      const values = aimed ? { dataId: aimed.cardId, faceIndex: 0 } : valeursEvenement(c);
      if (!values || !g.cardData[values.dataId]) break;
      creerJetonsCopies(c, values, {
        nombre: effect.perFlipWon ? (state.flipsWon ?? 0) : (effect.count ?? 1),
        except: effect.except,
        haste: effect.haste,
        duration: effect.duration,
        ...(effect.endStepUnless ? { donne: `At the beginning of your end step, sacrifice this permanent unless you pay ${effect.endStepUnless}.` } : effect.sacrificeAtEnd ? { donne: "At the beginning of each end step, sacrifice this permanent." } : {}),
      });
      break;
    }
    case "copyEquipped": {
      const equipped = hoteConnu(c);
      if (!equipped) break;
      // 707.2 : les valeurs copiables (une créature elle-même copie d'autre chose est copiée telle quelle).
      creerJetonsCopies(c, equipped.valeurs, { except: effect.nonLegendary ? { nonLegendary: true } : undefined, haste: effect.haste, duration: effect.duration });
      break;
    }
    case "copyTarget": {
      // Ashling's Command : un jeton copie d'un permanent ciblé.
      for (const i of effect.each ? rangsDepuis(targets, effect.target) : [effect.target]) {
        const vise = card(i);
        if (!vise || vise.zone !== "battlefield") continue;
        creerJetonsCopies(c, copiable(g, vise), { nombre: effect.siSousType?.sousTypes.some((t) => matchesPermanent(g, vise, { types: [], notTypes: [], subtype: t }, caster.id)) ? effect.siSousType.nombre : effect.count === undefined ? 1 : amountOf(effect.count), except: effect.except, haste: effect.gainsHaste, duration: effect.duration, tapped: effect.tapped, attaque: effect.contreLui && ability?.eventPlayerId ? { joueur: ability.eventPlayerId } : effect.attacking });
      }
      break;
    }
    case "copyEach": {
      // Rhys the Redeemed : les permanents comptés à la résolution (608.2h), un jeton copie pour chacun, créés en même temps.
      // Clone Legion : les permanents du joueur ciblé (`of`).
      const holder = effect.of !== undefined ? player(effect.of) : undefined;
      const list = (effect.of !== undefined ? (holder?.zones.battlefield ?? []).map((id) => g.cards[id]!).filter((x) => matchesPermanent(g, x, { ...effect.filter, controller: "you" }, holder!.id)) : allMatching(effect.filter)).filter((x) => x.zone === "battlefield" && !x.faceDown);
      if (list.length === 0) log(g, null, `${caster.name} ne crée aucun jeton.`);
      for (const v of list.map((x) => copiable(g, x))) creerJetonsCopies(c, v, { haste: effect.haste, duration: effect.duration });
      break;
    }
    case "copySelf": {
      // Council of Reeds : copie de la source (valeurs copiables conservées même si elle a quitté le champ de bataille).
      const src = ability ? g.cards[ability.sourceId] : self;
      if (!src || src.faceDown) break;
      creerJetonsCopies(c, copiable(g, src), { nombre: effect.count === undefined ? 1 : amountOf(effect.count), except: effect.except, haste: effect.haste, duration: effect.duration });
      break;
    }
    case "doubleEventX": {
      // Unbound Flourishing : le X du sort lancé est doublé (107.3 : la valeur choisie en le lançant, 601.2b).
      let spell = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (!spell || spell.zone !== "stack" || spell.ability) break;
      spell = editCardOf(g, spell);
      spell.xValue = (spell.xValue ?? 0) * 2;
      log(g, null, `${sourceName} : X de ${cardName(g, spell)} est doublé (X = ${spell.xValue}).`);
      break;
    }
    case "copySpell": {
      // « When you cast this spell, copy it » : des copies du sort source, au-dessus de lui sur la pile (règle 707.10).
      // « When you cast this spell » : le sort source ; sinon (Cosmic Crucible, Galvanic Iteration) le sort de l'événement.
      const spell = sortSurLaPile(g, ability, ability?.sourceId) ?? sortSurLaPile(g, ability, ability?.eventCardId);
      // Rowan Kenrith : « Whenever you activate an ability …, copy it » : l'objet de l'événement est une capacité.
      const capacite = !spell && ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (capacite?.zone === "stack" && capacite.ability && peutEtreCopie(g, capacite)) {
        const fois = amountOf(effect.times ?? 1);
        for (let i = 0; i < fois; i++) copierCapacite(g, capacite, caster.id, effect.newTargets);
        log(g, null, `${caster.name} copie la capacité de ${capacite.ability.sourceName} ${plural(fois, "fois", "fois")}.`);
      }
      if (!spell) break;
      // Shiko and Narset : « copy that spell if it targets a permanent or player … If you don't copy a spell this way, draw a card. »
      if (effect.siCible) {
        const vise = (spell.targets ?? []).some((t) => t.kind === "player" || g.cards[t.id]?.zone === "battlefield");
        state.optionalDone = vise && peutEtreCopie(g, spell);
        if (!state.optionalDone) break;
      }
      // Cosmic Crucible : une seule copie par tour.
      if (effect.once && self) {
        if (self.copiedTurn === g.turn.number) break;
        self.copiedTurn = g.turn.number;
      }
      const n = effect.perReplicate ? (spell.replicatePaid ?? 0) : effect.perSpellCast ? (spell.stormCount ?? 0) : effect.parMisAuCimetiere ? comptJournal(g, { kind: "journal", fait: "part", vers: "graveyard" }, spell) : effect.perCommanderCast ? Object.values(caster.commanderCasts).reduce((a, b) => a + b, 0) : effect.parSortLance ? autresSortsLances(g, caster, spell, effect.parSortLance) : effect.times === undefined ? 1 : amountOf(effect.times);
      // Hive Mind, Curse of Echoes, Bonus Round, Parnesse : d'autres joueurs copient le sort, dans l'ordre du tour (101.4), et contrôlent leur copie.
      if (effect.copieurs || effect.facultatif) {
        const lanceur = ability?.eventPlayerId;
        const qui = effect.forPlayer !== undefined ? [player(effect.forPlayer)] : c.whoOf("all").filter((p) => (p.id === lanceur) === (effect.copieurs === "event"));
        for (const p of qui) {
          if (!p) continue;
          const oui = !effect.facultatif || askReplacementChoice(p.id, `${sourceName} : copier ${cardName(g, spell)}${(spell.targets?.length ?? 0) > 0 ? " (tu pourras choisir de nouvelles cibles)" : ""} ?`, [{ id: "oui", label: "Copier" }, { id: "non", label: "Ne pas copier" }], "oui") === "oui";
          if (oui && copierSort(g, spell, p.id, n, { newTargets: effect.newTargets }).length > 0) log(g, null, `${p.name} copie ${cardName(g, spell)}.`);
        }
        break;
      }
      // Démonstration : l'adversaire choisi contrôle sa copie et peut lui choisir de nouvelles cibles (707.10c).
      let copier = effect.forPlayer !== undefined ? player(effect.forPlayer) : caster;
      if (effect.chooseOpponent) {
        const opponents = opponentsOf(g, caster.id);
        const pick = opponents.length > 1 ? askReplacementChoice(caster.id, `Démonstration (${cardName(g, spell)}) : quel adversaire copie aussi le sort ?`, opponents.map((p) => ({ id: p.id, label: p.name })), opponents[0]!.id) : opponents[0]?.id;
        copier = pick ? g.players[pick] : undefined;
      }
      if (!copier) break;
      const copies = copierSort(g, spell, copier.id, n, { newTargets: effect.newTargets || effect.perSpellCast || effect.forPlayer !== undefined || !!effect.chooseOpponent, except: effect.except });
      state.copiesDuSort = copies.map((k) => k.instanceId);
      for (const copy of copies) {
        // Nalfeshnee : « If it's a permanent spell, the copy gains … » (400.7a : gardé par le jeton qu'elle devient).
        if (effect.permanentGains && estSortDePermanent(g, copy)) editCardOf(g, copy).enterGains = structuredClone(effect.permanentGains);
      }
      if (copies.length > 0) log(g, null, `${copier.name} copie ${cardName(g, spell)}${n > 1 ? ` ${n} fois` : ""}.`);
      else if (effect.perCommanderCast) log(g, null, `${cardName(g, spell)} n'est pas copié (commandant jamais lancé depuis la zone de commandement).`);
      break;
    }
    case "copyEventSpellPerCreature": {
      const spell = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (!spell || spell.zone !== "stack" || spell.ability) break;
      const allowed = copyPerCreatureOptions(g, source);
      for (const id of source.choices?.[state.current] ?? []) {
        if (!allowed.includes(id)) continue;
        // 707.10 : « The copy targets that creature » : chaque cible du sort (c'était ~) devient cette créature.
        copySpellOnStack(g, spell, caster.id, false, undefined, (spell.targets ?? []).map((t) => remplacerCible(t, { kind: "card", id })));
        log(g, null, `${caster.name} copie ${cardName(g, spell)} : la copie cible ${cardName(g, g.cards[id]!)}.`);
      }
      break;
    }
    case "copiePourCibles":
      copierPourCibles(c, effect);
      break;
    case "copyThisSpell": {
      if (source.ability || source.zone !== "stack") break;
      if (effect.ifCastFromGraveyard && !source.castFromGraveyard) break;
      // Chain of Vapor, Chain of Smog : le joueur touché décide pendant la résolution (608.2d) ; il contrôle la copie et en choisit la cible (707.10c).
      if (effect.who) {
        const copieur = c.whoOf(effect.who)[0];
        if (!copieur) break;
        const nom = cardName(g, source);
        const oui = askReplacementChoice(copieur.id, `${nom} : copier ce sort (tu pourras choisir une nouvelle cible pour la copie) ?`, [{ id: "oui", label: "Copier" }, { id: "non", label: "Ne pas copier" }], effect.ifPaid ? "oui" : "non");
        if (oui !== "oui") {
          log(g, null, `${copieur.name} ne copie pas ${nom}.`);
          break;
        }
        copierSort(g, source, copieur.id, 1, { newTargets: effect.newTargets });
        log(g, null, `${copieur.name} copie ${nom}.`);
        break;
      }
      if (effect.optional && !(source.choices?.[confirmKey(state.current)] ?? []).includes(source.instanceId)) break;
      copierSort(g, source, caster.id, 1, { newTargets: effect.newTargets });
      log(g, null, `${caster.name} copie ${cardName(g, source)}.`);
      break;
    }
    case "copyTriggered":
    case "copyEventAbility": {
      // 707.10 : une copie de capacité sur la pile (pas activée : elle ne redéclenche pas « whenever you activate »).
      const original = effect.type === "copyTriggered" ? (legal[effect.target] ? card(effect.target) : undefined) : ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (!original || original.zone !== "stack" || !original.ability || !peutEtreCopie(g, original)) break;
      const times = amountOf(effect.times ?? 1);
      for (let i = 0; i < times; i++) copierCapacite(g, original, caster.id, effect.newTargets);
      log(g, null, `${caster.name} copie la capacité de ${original.ability.sourceName} ${plural(times, "fois", "fois")}.`);
      break;
    }
    case "copyStackSpell": {
      // 707.10 : la copie est mise sur la pile (pas lancée) ; une copie de sort de permanent devient un jeton.
      // Return the Favor, Wyll's Reversal : la cible peut aussi être une capacité.
      const spell = legal[effect.target] ? card(effect.target) : undefined;
      if (!spell || spell.zone !== "stack") break;
      const times = amountOf(effect.times);
      // Meletis Charlatan : le contrôleur du sort le copie lui-même.
      const copieur = effect.parSonControleur ? g.players[spell.controllerId]! : caster;
      if (spell.ability) {
        if (!peutEtreCopie(g, spell)) break;
        for (let i = 0; i < times; i++) copierCapacite(g, spell, copieur.id, effect.newTargets);
        log(g, null, `${copieur.name} copie la capacité de ${spell.ability.sourceName}${times > 1 ? ` ${times} fois` : ""}.`);
        break;
      }
      const copies = copierSort(g, spell, copieur.id, times, { newTargets: effect.newTargets, except: effect.except });
      for (const copy of copies) if (effect.permanentGains && estSortDePermanent(g, copy)) editCardOf(g, copy).enterGains = structuredClone(effect.permanentGains);
      if (copies.length > 0) log(g, null, `${copieur.name} copie ${cardName(g, spell)}${times > 1 ? ` ${times} fois` : ""}.`);
      break;
    }
    case "tokenCopyOfChosenEach": {
      // Benthic Anomaly : pour chaque adversaire (ordre du tour), le lanceur choisit à la résolution une créature qu'il contrôle (608.2c : pas une cible),
      // puis laquelle copier ; force et endurance de la copie = totaux des créatures choisies, lus à la résolution (608.2h, 707.9b ; 107.1b : un total
      // négatif est gardé, l'effet fixe la force et l'endurance).
      const chosen: CardInstance[] = [];
      for (const opp of opponentsOf(g, caster.id)) {
        const options = opp.zones.battlefield.map((id) => g.cards[id]!).filter((x) => x.zone === "battlefield" && matchesPermanent(g, x, effect.filter, caster.id));
        if (options.length === 0) continue;
        const best = [...options].sort((a, b) => creatureStats(g, b).power - creatureStats(g, a).power)[0]!;
        const pick = options.length === 1 ? best.instanceId : askReplacementChoice(caster.id, `${sourceName} : quelle créature de ${opp.name} choisir ?`, options.map((x) => ({ id: x.instanceId, cardId: x.instanceId, label: cardName(g, x) })), best.instanceId);
        chosen.push(g.cards[pick]!);
      }
      if (chosen.length === 0) {
        log(g, null, `${sourceName} : aucun adversaire ne contrôle de créature, aucun jeton n'est créé.`);
        break;
      }
      const total = chosen.reduce((t, x) => { const st = creatureStats(g, x); return { power: t.power + st.power, toughness: t.toughness + st.toughness }; }, { power: 0, toughness: 0 });
      const copiedId = chosen.length === 1 ? chosen[0]!.instanceId : askReplacementChoice(caster.id, `${sourceName} : quelle créature copier ?`, chosen.map((x) => ({ id: x.instanceId, cardId: x.instanceId, label: cardName(g, x) })), chosen[0]!.instanceId);
      const copied = g.cards[copiedId]!;
      const values = copiable(g, copied);
      const except = { ...(effect.except ?? {}), ...(effect.totalPT ? { power: String(total.power), toughness: String(total.toughness) } : {}) };
      const dataId = Object.keys(except).length > 0 ? copyDataWith(g, values.dataId, values.faceIndex, except) : values.dataId;
      for (let k = 0, made = tokenCount(g, caster.id, 1, copyTokenKind(g, dataId)), sub = made > 0 ? copyTokenReplacement(g, caster.id, dataId) : undefined; k < made; k++) {
        const instance = newInstance(g, sub ?? dataId, caster.id, "battlefield");
        instance.faceIndex = sub ? 0 : dataId === values.dataId ? values.faceIndex : 0;
        instance.isToken = true;
        instance.summoningSick = true;
        caster.zones.battlefield.push(instance.instanceId);
        noteObject(instance.instanceId);
        emitEnters(g, instance);
      }
      log(g, null, `${caster.name} choisit ${chosen.map((x) => cardName(g, x)).join(", ")} et crée un jeton copie de ${cardName(g, copied)}${effect.totalPT ? ` (${total.power}/${total.toughness})` : ""}.`);
      break;
    }
    case "copyAllOnStack": {
      // Ulalek, Fused Atrocity (707.10) : les sorts que contrôle le joueur à la résolution, puis ses autres capacités activées et déclenchées
      // (celle qui se résout exclue ; les capacités de mana ne vont jamais sur la pile, 605.3b). La liste est fixée avant la première copie.
      const mine = g.stack.map((id) => g.cards[id]).filter((c): c is CardInstance => !!c && c.zone === "stack" && c.controllerId === caster.id && c.instanceId !== source.instanceId);
      const spells = mine.filter((c) => !c.ability);
      const abilities = effect.abilities ? mine.filter((c) => c.ability) : [];
      for (const sp of spells) copierSort(g, sp, caster.id, 1, { newTargets: effect.newTargets });
      for (const ab of abilities) if (peutEtreCopie(g, ab)) copierCapacite(g, ab, caster.id, effect.newTargets);
      const parts = [
        ...(spells.length > 0 ? [spells.map((c) => cardName(g, c)).join(", ")] : []),
        ...(abilities.length > 0 ? [`${plural(abilities.length, "capacité", "capacités")} (${abilities.map((c) => c.ability!.sourceName).join(", ")})`] : []),
      ];
      log(g, null, parts.length > 0 ? `${caster.name} copie ${parts.join(", puis ")}.` : `${caster.name} n'a aucun sort ni capacité à copier.`);
      break;
    }
    case "copyForEachOtherTarget": {
      // Radiant Performer (707.10) : une copie par autre permanent ou joueur que l'original pourrait cibler (vu par son contrôleur),
      // chacune ciblant l'un d'eux ; les copies sont mises sur la pile en même temps, contrôlées par le contrôleur de l'effet.
      const original = legal[effect.target] ? card(effect.target) : undefined;
      // 707.10d : plusieurs cibles sont permises si c'est le même objet ; chaque copie vise alors un seul objet partout, légal pour chaque « target ».
      const only = original?.zone === "stack" ? original.targets?.[0] : undefined;
      if (!original || !only) break;
      const specs = original.targets!.map((_, i) => specAt(stackTargetSpecs(g, original), rangCible(original.targets!, i)));
      if (specs.some((s) => !s)) break;
      const candidates: Target[] = [
        ...g.turnOrder.filter((id) => !g.players[id]!.hasConceded).map((id) => ({ kind: "player" as const, id })),
        ...g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield.map((id) => ({ kind: "card" as const, id }))),
      ].filter((t) => !(t.kind === only.kind && t.id === only.id) && specs.every((spec) => isLegalTarget(g, spec!, t, original.controllerId, original.instanceId)));
      for (const t of candidates) {
        const viser = original.targets!.map((o) => ({ ...o, ...t }));
        if (original.ability) copierCapacite(g, original, caster.id, false, viser);
        else copySpellOnStack(g, original, caster.id, false, undefined, viser);
      }
      const name = original.ability ? `la capacité de ${original.ability.sourceName}` : cardName(g, original);
      log(g, null, candidates.length === 0 ? `${caster.name} ne peut copier ${name} pour aucune autre cible.` : `${caster.name} copie ${name} ${plural(candidates.length, "fois", "fois")} (${candidates.map((t) => targetName(g, t)).join(", ")}).`);
      break;
    }
    case "copySaddler": {
      // Calamity, Galloping Inferno : une créature non légendaire qui l'a sellée ce tour, choisie à la résolution (pas une cible) ;
      // un jeton copie engagé et attaquant (508.4), sacrifié au début de la prochaine étape de fin (603.7). « Repeat this process once. »
      const mount = ability ? g.cards[ability.sourceId] : self;
      for (let round = 0; round < effect.times; round++) {
        // 608.2i : une créature partie depuis peut être choisie, telle qu'elle était sur le champ de bataille.
        const options = [
          ...(mount?.saddledBy ?? []).map((id) => g.cards[id]).filter((x): x is CardInstance => !!x && x.zone === "battlefield").map((x) => ({ id: x.instanceId, ...copiable(g, x), name: cardName(g, x), typeLine: currentTypeLine(g, x) })),
          ...(mount?.saddledGone ?? []),
        ].filter((x) => /\bCreature\b/.test(x.typeLine) && !/\bLegendary\b/.test(x.typeLine));
        if (options.length === 0) {
          log(g, null, `${sourceName} : aucune créature non légendaire ne l'a sellée ce tour.`);
          break;
        }
        const pick = options.length === 1 ? options[0]!.id : askReplacementChoice(caster.id, `${sourceName} : quelle créature copier${effect.times > 1 ? ` (${round + 1} sur ${effect.times})` : ""} ?`, options.map((x) => ({ id: x.id, label: x.name })), options[0]!.id);
        const chosen = options.find((x) => x.id === pick)!;
        const values = { dataId: chosen.dataId, faceIndex: chosen.faceIndex };
        const made: CardInstance[] = [];
        for (let k = 0, n = tokenCount(g, caster.id, 1, copyTokenKind(g, values.dataId)), sub = n > 0 ? copyTokenReplacement(g, caster.id, values.dataId) : undefined; k < n; k++) {
          const instance = newInstance(g, sub ?? values.dataId, caster.id, "battlefield");
          instance.faceIndex = sub ? 0 : values.faceIndex;
          instance.isToken = true;
          instance.summoningSick = true;
          instance.tapped = true;
          caster.zones.battlefield.push(instance.instanceId);
          arriverAttaquante(g, instance, mount?.instanceId);
          noteObject(instance.instanceId);
          emitEnters(g, instance);
          made.push(instance);
        }
        log(g, null, `${caster.name} crée un jeton copie de ${chosen.name}${g.combat ? ", engagé et attaquant" : ""}.`);
        addDelayedAction(g, { action: "sacrifice", cardIds: made.map((x) => x.instanceId), controllerId: caster.id, player: "any", ...(mount ? { sourceId: mount.instanceId } : {}) });
      }
      break;
    }
    case "chooseAttackDirection": {
      const pick = (source.choices?.[effects.indexOf(effect)]?.[0] ?? "").slice(WORD_OPTION.length);
      if (!pick) break;
      const dir = pick === "Droite" ? "right" : "left";
      g.attackDirection = { dir, controllerId: caster.id, source: sourceName };
      log(g, null, `${caster.name} choisit ${dir === "left" ? "la gauche" : "la droite"} : jusqu'à son prochain tour, chaque joueur ne peut attaquer que l'adversaire le plus proche dans cette direction et ses planeswalkers.`);
      break;
    }
    case "delayedCopyTriggers": {
      // Leori : le type de planeswalker choisi à la résolution.
      const chosen = effect.chooseType ? (source.choices?.[effects.indexOf(effect)]?.[0] ?? "").slice(WORD_OPTION.length) : "";
      if (effect.chooseType && !chosen) break;
      const group = effect.texts.length > 1 ? `${source.instanceId}:${g.turn.number}:${effects.indexOf(effect)}` : undefined;
      for (const text of effect.texts) {
        (g.delayedTriggers ??= []).push({
          text: text.replace("{TYPE}", chosen).replace(/\bX times\b/i, `${c.x} times`),
          sourceId: ability?.sourceId ?? source.instanceId,
          controllerId: caster.id,
          cardId: ability?.sourceId ?? source.instanceId,
          step: "event",
          playerId: caster.id,
          turn: g.turn.number,
          ...(effect.repeat ? { repeat: true } : {}),
          ...(group ? { group } : {}),
        });
      }
      log(g, null, effect.chooseType ? `${caster.name} choisit le type ${chosen} : jusqu'à la fin du tour, chaque capacité d'un planeswalker ${chosen} qu'il active est copiée (${sourceName}).` : `${caster.name} copiera ${effect.label ? effect.label : effect.texts.length > 1 ? "le prochain éphémère, rituel ou capacité de loyauté" : "la prochaine capacité de loyauté"} de ce tour (${sourceName}).`);
      break;
    }
    case "delayedCopyCast": {
      const kickee = !!(ability ? g.cards[ability.sourceId] : source)?.kicked;
      const fois = kickee && effect.timesKicked ? effect.timesKicked : effect.times;
      const genre = effect.types.length === 0 ? "a spell" : `${/^[aeiou]/i.test(effect.types[0]!) ? "an" : "a"} ${effect.types.join(" or ")} spell`;
      (g.delayedTriggers ??= []).push({
        text: `Whenever you cast ${genre}${effect.maxMv !== undefined ? ` with mana value ${effect.maxMv} or less` : ""}, copy that spell${fois === 2 ? " twice" : ""}.${effect.newTargets ? ` You may choose new targets for the cop${fois === 2 ? "ies" : "y"}.` : ""}`,
        sourceId: ability?.sourceId ?? source.instanceId,
        controllerId: caster.id,
        cardId: ability?.sourceId ?? source.instanceId,
        step: "cast",
        playerId: caster.id,
        turn: g.turn.number,
        castTypes: effect.types,
        ...(effect.maxMv !== undefined ? { verifierCondition: true } : {}),
      });
      log(g, null, `${caster.name} copiera le prochain sort ${effect.types.length === 0 ? "" : `${effect.types.join(" ou ")} `}${effect.maxMv !== undefined ? `de valeur de mana ${effect.maxMv} ou moins ` : ""}qu'il lance ce tour (${sourceName}).`);
      break;
    }
    case "nextSpellCascade": {
      // 702.85 : le prochain sort lancé ce tour a la cascade (mot-clé donné au sort, `spellGrants`), pas une capacité retardée.
      const who = effect.player !== undefined ? (player(effect.player) ?? caster) : caster;
      who.nextSpellCascade = g.turn.number;
      log(g, null, `Le prochain sort que ${who.name} lance ce tour a la cascade (${sourceName}).`);
      break;
    }
    case "nextSpellGrant": {
      // Le prochain sort lancé ce tour reçoit le mot-clé ou la propriété (`spellGrants`), comme la cascade de TARDIS.
      if (effect.types) {
        caster.prochainSortGagne = [...(caster.prochainSortGagne ?? []).filter((x) => x.turn === g.turn.number), { turn: g.turn.number, types: effect.types, ...(effect.notTypes ? { notTypes: effect.notTypes } : {}), grant: effect.grant }];
        const quoi = effect.notTypes ? "Le prochain sort non-créature" : effect.types.length === 0 ? "Le prochain sort" : effect.types.includes("creature") ? "Le prochain sort de créature" : "Le prochain sort d'éphémère ou de rituel";
        log(g, null, `${quoi} que ${caster.name} lance ce tour a ${effect.grant === "Cascade" ? "la cascade" : effect.grant === "Convoke" ? "la convocation" : effect.grant === "Undaunted" ? "l'intrépidité" : "le déluge"} (${sourceName}).`);
        break;
      }
      const cur = caster.nextSpellGrants?.turn === g.turn.number ? caster.nextSpellGrants.grants : [];
      // 702.41b : plusieurs occurrences de l'affinité s'appliquent chacune.
      caster.nextSpellGrants = { turn: g.turn.number, grants: effect.grant === "Affinity for artifacts" ? [...cur, effect.grant] : [...new Set([...cur, effect.grant])] };
      log(g, null, `Le prochain sort que ${caster.name} lance ce tour ${effect.grant === "Improvise" ? "a l'amélioration" : effect.grant === "Affinity for artifacts" ? "a l'affinité pour les artefacts" : "ne peut pas être contré"} (${sourceName}).`);
      break;
    }
    case "castTriggerThisTurn": {
      (g.delayedTriggers ??= []).push({
        text: effect.text,
        sourceId: ability?.sourceId ?? source.instanceId,
        controllerId: caster.id,
        cardId: ability?.sourceId ?? source.instanceId,
        step: "cast",
        playerId: caster.id,
        turn: g.turn.number,
        castTypes: effect.types,
        ...(effect.fromHand ? { castFromHand: true } : {}),
        ...(effect.once ? {} : { repeat: true }),
      });
      log(g, null, `${caster.name} : ${effect.text.replace(/\.$/, "")} (ce tour, ${sourceName}).`);
      break;
    }
    case "exchangeWithEventSpell": {
      // 701.12b : l'échange n'a lieu que si les deux objets sont encore là, l'un à toi, l'autre à un autre joueur.
      let spell = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (!self || self.zone !== "battlefield" || self.controllerId !== caster.id) break;
      if (!spell || spell.zone !== "stack" || spell.ability || spell.controllerId === caster.id) break;
      const other = spell.controllerId;
      spell = editCardOf(g, spell);
      spell.controllerId = caster.id;
      log(g, null, `${caster.name} prend le contrôle de ${cardName(g, spell)} et donne ${cardName(g, self)} à ${g.players[other]!.name}.`);
      giveControl(g, self, other);
      if (effect.newTargets && (spell.targets?.length ?? 0) > 0) spell.newTargets = true;
      break;
    }
    case "copyExiledForOthers": {
      const info = state.lastExiledInfo;
      if (!info) break;
      // 101.4 : dans l'ordre du tour en partant du joueur actif ; chaque autre joueur crée sa copie.
      const active = g.turnOrder.indexOf(g.turn.activePlayerId);
      const order = [...g.turnOrder.slice(active), ...g.turnOrder.slice(0, active)];
      for (const pid of order) {
        const p = g.players[pid];
        if (!p || p.hasConceded || pid === info.controllerId) continue;
        for (let k = 0, made = tokenCount(g, pid, 1, copyTokenKind(g, info.values.dataId)), sub = made > 0 ? copyTokenReplacement(g, pid, info.values.dataId) : undefined; k < made; k++) {
          const instance = newInstance(g, sub ?? info.values.dataId, pid, "battlefield");
          instance.faceIndex = sub ? 0 : info.values.faceIndex;
          instance.isToken = true;
          instance.summoningSick = true;
          p.zones.battlefield.push(instance.instanceId);
          emitEnters(g, instance);
          log(g, null, `${p.name} crée un jeton copie de ${info.name}.`);
        }
      }
      break;
    }
    case "populate": {
      // 701.30a : un jeton copie d'un jeton de créature que l'on contrôle (choisi à la résolution).
      const [id] = source.choices?.[c.effects.indexOf(effect)] ?? [];
      const tok = id ? g.cards[id] : undefined;
      if (!tok || tok.zone !== "battlefield" || !tok.isToken || tok.controllerId !== caster.id) break;
      const values = copiable(g, tok);
      for (let k = 0, made = tokenCount(g, caster.id, 1, copyTokenKind(g, values.dataId)), sub = made > 0 ? copyTokenReplacement(g, caster.id, values.dataId) : undefined; k < made; k++) {
        const instance = newInstance(g, sub ?? values.dataId, caster.id, "battlefield");
        instance.faceIndex = sub ? 0 : values.faceIndex;
        instance.isToken = true;
        instance.summoningSick = true;
        caster.zones.battlefield.push(instance.instanceId);
        if (effect.attacking) {
          instance.tapped = true;
          arriverAttaquante(g, instance, self?.instanceId);
        }
        emitEnters(g, instance);
        log(g, null, `${caster.name} peuple : un jeton copie de ${cardName(g, tok)}.`);
      }
      break;
    }
    case "copyToken": {
      const t = targets[effect.player];
      const self3 = ability ? g.cards[ability.sourceId] : undefined;
      if (!t || t.kind !== "player" || !self3) break;
      const owner = g.players[t.id]!;
      const values = copiable(g, self3);
      for (let k = 0, made = tokenCount(g, owner.id, 1, copyTokenKind(g, values.dataId)), sub = made > 0 ? copyTokenReplacement(g, owner.id, values.dataId) : undefined; k < made; k++) {
        const instance = newInstance(g, sub ?? values.dataId, owner.id, "battlefield");
        instance.faceIndex = sub ? 0 : values.faceIndex;
        instance.isToken = true;
        instance.summoningSick = true;
        owner.zones.battlefield.push(instance.instanceId);
        emitEnters(g, instance);
        log(g, null, `${owner.name} crée un jeton copie de ${cardName(g, self3)}.`);
      }
      break;
    }
    case "othersBecomeCopy": {
      // Nanogene Conversion : chaque autre créature devient une copie de la créature ciblée jusqu'à la fin du tour (couche 1).
      // Brudiclad : le modèle choisi à la résolution, et seulement les autres permanents du filtre (pour toujours, 611.2).
      const chosenId = effect.chosen ? source.choices?.[effects.indexOf(effect)]?.[0] : undefined;
      const src = effect.chosen ? (chosenId ? g.cards[chosenId] : undefined) : card(effect.target);
      if (!src || src.zone !== "battlefield") break;
      const values = copiable(g, src);
      const copyId = copyDataWith(g, values.dataId, values.faceIndex, effect.except ?? {});
      let n = 0;
      for (const id of g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield)) {
        const other = editCard(g, id);
        if (id === src.instanceId || (effect.others ? !matchesPermanent(g, other, effect.others, caster.id) : !isCreature(g, other))) continue;
        if (effect.duration !== "forever") other.tempCopyRevert ??= other.cardId;
        other.copyBaseId ??= other.cardId;
        other.cardId = copyId;
        other.faceIndex = 0;
        n++;
      }
      log(g, null, `${plural(n, effect.others ? "permanent devient" : "créature devient", effect.others ? "permanents deviennent" : "créatures deviennent")} une copie de ${cardName(g, src)}${effect.duration === "forever" ? "" : " jusqu'à la fin du tour"}.`);
      break;
    }
    case "copySelfOrLandType": {
      const t = legal[effect.target] ? card(effect.target) : undefined;
      if (!t || t.zone !== "battlefield") break;
      const typeLine = currentTypeLine(g, t);
      // 608.2h : « If it's a creature / a land » se vérifie à la résolution ; une créature-terrain fait les deux.
      if (/\bCreature\b/.test(typeLine) && self && (self.zone === "battlefield" || self.zone === "graveyard" || self.zone === "exile")) {
        const values = self.zone === "battlefield" ? copiable(g, self) : { dataId: self.cardId, faceIndex: self.faceIndex };
        const before = cardName(g, t);
        t.copyBaseId ??= t.cardId;
        t.cardId = copyDataWith(g, values.dataId, values.faceIndex, {});
        t.faceIndex = 0;
        log(g, null, `${before} devient une copie de ${cardName(g, self)}.`);
      }
      if (/\bLand\b/.test(typeLine)) {
        addContinuousEffect(g, { layer: 4, duration: { type: "forever" }, affected: [t.instanceId], mod: { kind: "addSubtypes", subtypes: [effect.landSubtype] } });
        log(g, null, `${cardName(g, t)} devient un(e) ${effect.landSubtype} en plus de ses autres types.`);
      }
      break;
    }
    case "exileMilledBecomeCopy": {
      // Shadow Kin : la carte choisie doit être une des cartes meulées par l'effet d'avant, encore au cimetière (400.7).
      const milled = c.state.milledThisWay ?? [];
      const pickId = (c.source.choices?.[c.effects.indexOf(effect)] ?? []).find((id) => milled.includes(id) && g.cards[id]?.zone === "graveyard");
      if (!pickId) break;
      const pickName = cardName(g, g.cards[pickId]!);
      const moved = moveCardTo(g, pickId, "exile", "top");
      log(g, null, `${c.caster.name} exile ${pickName} parmi les cartes meulées (${c.sourceName}).`);
      // « If you do » : seulement si la carte est bien exilée (un remplacement peut l'envoyer ailleurs).
      if (moved.zone !== "exile") break;
      let holder = c.ability ? g.cards[c.ability.sourceId] : c.self;
      if (!holder || holder.zone !== "battlefield" || (c.ability?.sourceMoves !== undefined && (holder.moves ?? 0) !== c.ability.sourceMoves)) break;
      holder = editCardOf(g, holder);
      let except = effect.except ?? {};
      // « except it has this ability » : la capacité d'origine (texte imprimé), pas celle d'une copie précédente (707.9b).
      if (except.thisAbility) {
        const own = g.cardData[holder.copyBaseId ?? holder.cardId];
        const line = (own?.oracleText ?? "").split("\n").find((l) => /\bbecomes? a copy of/i.test(l));
        except = { ...except, thisAbility: undefined, abilities: [...(except.abilities ?? []), ...(line ? [ligneSansNom(line, own?.name ?? "")] : [])] };
      }
      const before = cardName(g, holder);
      const copyId = copyDataWith(g, moved.cardId, 0, except);
      holder.copyBaseId ??= holder.cardId;
      holder.cardId = copyId;
      holder.faceIndex = 0;
      log(g, null, `${before} devient une copie de ${pickName}.`);
      break;
    }
    case "becomeCopyExiledWith": {
      const holder = c.ability ? g.cards[c.ability.sourceId] : c.self;
      if (!holder || holder.zone !== "battlefield") break;
      const x = c.x;
      const options = Object.values(g.cards).filter((o) => {
        if (o.zone !== "exile" || o.exiledWith !== holder.instanceId || o.faceDown) return false;
        const d = g.cardData[o.cardId];
        const typeLine = d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "";
        return effect.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(typeLine)) && (!effect.mvX || (d?.manaValue ?? 0) === x);
      });
      if (options.length === 0) {
        log(g, null, `${cardName(g, holder)} : aucune carte exilée ne convient (valeur de mana ${x}).`);
        break;
      }
      const pickId = options.length === 1 ? options[0]!.instanceId : askReplacementChoice(c.caster.id, `${cardName(g, holder)} : de quelle carte exilée devenir une copie ?`, options.map((o) => ({ id: o.instanceId, label: cardName(g, o) })), options[0]!.instanceId);
      const pick = g.cards[pickId]!;
      const before = cardName(g, holder);
      const copyId = copyDataWith(g, pick.cardId, 0, {});
      holder.copyBaseId ??= holder.cardId;
      holder.cardId = copyId;
      holder.faceIndex = 0;
      log(g, null, `${before} devient une copie de ${cardName(g, pick)}.`);
      break;
    }
    case "becomeCopy": {
      // Mirage Mirror, Mindlink Mech : la source devient une copie de la cible jusqu'à la fin du tour.
      // Unstable Shapeshifter, Cemetery Puca : « that creature » = l'objet de l'événement (ses dernières valeurs connues s'il a quitté le champ de bataille).
      const evenement = effect.deEvenement ? valeursEvenement(c) : undefined;
      const src = effect.deEvenement ? (ability?.eventCardId ? g.cards[ability.eventCardId] : undefined) : effect.target !== undefined ? card(effect.target) : undefined;
      // Saheeli, Sublime Artificer : une autre cible devient la copie (sinon, la source elle-même).
      let self = effect.who !== undefined ? (legal[effect.who] ? card(effect.who) : undefined) : c.self;
      // Likeness Looter, Dimir Doppelganger : une carte hors du champ de bataille (cimetière, exil) se copie avec ses valeurs imprimées (707.2, face avant d'une carte double, 712.8a).
      const fromGraveyard = !!src && (src.zone === "graveyard" || src.zone === "exile");
      if (!self || self.zone !== "battlefield" || !src || (src.zone !== "battlefield" && !fromGraveyard && !evenement)) break;
      if (effect.deEvenement && !evenement) break;
      if (effect.optional && askReplacementChoice(caster.id, `${cardName(g, self)} : devenir une copie de ${cardName(g, src)} ?`, [{ id: "yes", label: "Devenir une copie" }, { id: "no", label: "Non" }], "yes") !== "yes") break;
      const values = evenement ?? (fromGraveyard ? { dataId: src.cardId, faceIndex: 0 } : copiable(g, src));
      const before = devenirCopie(c, self, values, { except: effect.except, duration: effect.duration, tantQueEngage: effect.whileTapped ? src.instanceId : undefined });
      log(g, null, `${before} devient une copie de ${cardName(g, src)}${effect.duration === "forever" ? "" : effect.whileTapped ? ` tant que ${cardName(g, src)} reste engagée` : effect.duration === "untilYourNextTurn" ? ` jusqu'au prochain tour de ${caster.name}` : " jusqu'à la fin du tour"}.`);
      break;
    }
    default:
      return false;
  }
  return true;
}
