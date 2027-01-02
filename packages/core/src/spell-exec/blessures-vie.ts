import { defaiteEstRemplacee } from "../remplacements-actifs.js";
import { type InterdictionEnCours, type Interdit, interditFr } from "../interdictions.js";
import { nomsDe } from "../statics-interdits.js";
import { donnerEmblemeAnneau } from "../anneau.js";
import { editCard } from "../etat-copie.js";
import { V } from "../reducer-variables.js";
import { askReplacementChoice } from "../replacement.js";
import { blockedBy, colorsOf, creatureStats, hasKeyword, isCreature } from "../combat.js";
import { depuis, rangsDepuis, type Effect, type Target, matchesPermanent } from "../effects.js";
import { areTeammates, lifeSharers, teamOf } from "../modes.js";
import { addCounters, emitMilled, WORD_OPTION, NO_CREATURE_VOTE, annoncerDes, secretNumberKey, drawCards, sacrificePermanent, cardName, currentTypeLine, millTop, plural, changeLife, clashResultKey, emit, gameLosers, takeInitiative, ventureInto, voteKey, voteParticipants, creatureDamage, dealDamage, leaveGame, log, logGameEnd, names, opponentsOf, targetName, setDayNight, transformPermanent, basculer } from "../reducer.js";
import { tapCard } from "../reducer-permanents.js";
import { chooseOpponent } from "../reducer-machinations.js";
import { lancerDes } from "../des.js";
import { flipCoin } from "../pile-ou-face.js";
import { countValue, sacrifiables, resolveChosenSource, sharesCreatureType, staticConditionHolds, staticsOf } from "../statics.js";
import type { EffectContext } from "./context.js";
import { damageOpLabel } from "../damage-modify.js";
import { withDamageEvent, typeFr } from "../reducer-effets.js";
import type { CardInstance, DamagePrevention, DamageRedirect } from "../types.js";

/** Blessures, points de vie, combats singuliers, victoire et défaite. Retourne faux si l'effet n'est pas de cette famille. */
export function applyBlessuresVieEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, effects, targets, legal, caster, ability, sourceName, eventAmount, eventPlayer, damageFrom, state, amountOf, self, controllers, whoOf, card, player, allMatching, destroy } = c;
  /** « a player dealt damage this way » (`dealtThisWay`) : le joueur ciblé compte aussi. */
  const noterJoueurBlesse = (t: Target, dealt: number): void => {
    state.dealt += dealt;
    if (dealt > 0 && t.kind === "player" && !state.playersDealt?.includes(t.id)) (state.playersDealt ??= []).push(t.id);
  };
  switch (effect.type) {
    case "damageModifyTurn": {
      // 614.1a : jusqu'à la fin du tour, appliqué par `modifyDamage` comme les statiques `damageModify`.
      const by = effect.byEvent ? (ability?.eventCardId && g.cards[ability.eventCardId]?.zone === "battlefield" ? ability.eventCardId : undefined) : undefined;
      if (effect.byEvent && !by) break;
      const vise = effect.target !== undefined ? (legal[effect.target] ? card(effect.target)?.instanceId : undefined) : undefined;
      if (effect.target !== undefined && !vise) break;
      const victime = effect.versEvent ? eventPlayer?.id : undefined;
      if (effect.versEvent && !victime) break;
      (g.damageModifiers ??= []).push({ controllerId: caster.id, ...(effect.duration === "untilYourNextTurn" ? { untilTurnOf: caster.id } : {}), sourceName, ...(ability?.sourceId ? { sourceCardId: ability.sourceId } : {}), mod: effect.mod, ...(by || vise ? { byCardIds: [(by ?? vise)!] } : {}), ...(victime ? { victime } : {}), ...(effect.once ? { once: true } : {}) });
      log(g, null, by ? `${sourceName} : la prochaine fois que ${cardName(g, g.cards[by]!)} infligerait des blessures${effect.mod.combat ? " de combat" : ""} ce tour, ${damageOpLabel(effect.mod.op)}.` : `${sourceName} : ${effect.duration === "untilYourNextTurn" ? `jusqu'au prochain tour de ${caster.name}` : "jusqu'à la fin du tour"}, ${damageOpLabel(effect.mod.op)}.`);
      break;
    }
    case "costReductionTurn": {
      const p = g.players[caster.id]!;
      const list = p.costReductionsTurn?.turn === g.turn.number ? p.costReductionsTurn.list : [];
      // Rowan, Will : le X est celui de la résolution (610.3 : une valeur fixée une fois).
      const r = effect.reduction.x ? { ...effect.reduction, amount: effect.reduction.amount * Math.max(0, countValue(g, effect.reduction.x, { ...(self ?? source), controllerId: caster.id })), x: undefined } : effect.reduction;
      p.costReductionsTurn = { turn: g.turn.number, list: [...list, r] };
      log(g, null, `${sourceName} : ce tour, les sorts${r.types.length ? ` (${r.types.map(typeFr).join(", ")})` : ""} de ${caster.name} coûtent {${r.amount}} de moins à lancer.`);
      break;
    }
    case "drawShield": {
      // 614.11 : la prochaine pioche du lanceur ce tour est remplacée (appliqué par `drawReplacement`, effacé au nettoyage).
      const qui = effect.event ? eventPlayer : caster;
      if (!qui) break;
      const shields = (g.drawShields ??= []);
      const base = ability?.sourceId ? g.cards[ability.sourceId] : undefined;
      shields.push({ id: (g.drawShieldSeq = (g.drawShieldSeq ?? 0) + 1), playerId: qui.id, controllerId: qui.id, sourceName, label: effect.label, source: structuredClone(base ?? source), effects: effect.effects, ...(effect.cibles ? { targets: [...targets] } : {}) });
      log(g, null, `${sourceName} : la prochaine fois que ${qui.name} piocherait une carte ce tour, ${effect.label}.`);
      break;
    }
    case "preventDamage": {
      // 615 : une prévention jusqu'à la fin du tour, appliquée par `modifyDamage`.
      const selfId = ability?.sourceId ?? source.instanceId;
      const dest = (t: number | undefined): Target | undefined => (t !== undefined && legal[t] ? targets[t] : undefined);
      // Une cible demandée mais devenue illégale : rien n'est prévenu pour elle.
      if ((effect.to?.target !== undefined && !effect.to.eachTarget && !dest(effect.to.target)) || (effect.by?.target !== undefined && !effect.by.eachTarget && !dest(effect.by.target))) break;
      const { player: parJoueur, except: sauf } = effect.by?.creatures ?? {};
      if (parJoueur !== undefined && !dest(parJoueur)) break;
      // « those permanents » : aucun permanent touché par l'effet précédent, rien n'est prévenu (sinon ce serait toutes les blessures).
      if (effect.to?.thoseGranted && (state.lastObjectsEffect !== state.current - 1 || state.lastObjects.length === 0)) break;
      const next = effect.next === undefined ? undefined : amountOf(effect.next);
      // « those creatures », « X target creatures » : les cibles encore légales du même mot (aucune : rien n'est prévenu, au lieu de toutes les blessures).
      const ciblesDuMot = (t: number): Target[] => rangsDepuis(targets, t).filter((i) => legal[i]).map((i) => targets[i]!);
      if ((effect.to?.eachTarget && ciblesDuMot(effect.to.target!).length === 0) || (effect.by?.eachTarget && ciblesDuMot(effect.by.target!).length === 0)) break;
      // Fylgja, Kithkin Armor : « enchanted creature » (608.2h : celle qu'enchantait l'Aura sacrifiée pour le coût).
      const porteuse = g.cards[selfId];
      const hote = effect.to?.attached ? (porteuse?.zone === "battlefield" ? porteuse.attachedTo : porteuse?.lastKnown?.attachedTo) : undefined;
      if (effect.to?.attached && (!hote || g.cards[hote]?.zone !== "battlefield")) break;
      const base = (): DamagePrevention => ({
        sourceName,
        controllerId: caster.id,
        ...(effect.combat ? { combat: true } : {}),
        ...(effect.noncombat ? { noncombat: true } : {}),
        ...(next !== undefined ? { remaining: next } : {}),
        ...(effect.part ? { part: effect.part } : {}),
        ...(effect.duration === "untilYourNextTurn" ? { untilTurnOf: caster.id } : {}),
        ...(effect.duration === "endOfCombat" ? { untilEndOfCombat: true } : {}),
        ...(effect.then?.length ? { followUp: { source: structuredClone(source), effects: effect.then, targets: [...targets], legal: [...legal], ...(effect.thenFrom ? { from: effect.thenFrom } : {}) } } : {}),
      });
      const withTo = (p: DamagePrevention) => {
        const to = effect.to;
        if (!to) return;
        if (to.you) p.toPlayers = [caster.id];
        if (to.planeswalkers) p.planeswalkersOf = caster.id;
        if (to.players) p.toAllPlayers = true;
        if (to.creatures) p.toCreatures = to.creatures;
        if (to.self) p.toCardIds = [...(p.toCardIds ?? []), selfId];
        if (to.thoseGranted) p.toCardIds = [...(p.toCardIds ?? []), ...(state.lastObjectsEffect === state.current - 1 ? state.lastObjects : [])];
        if (hote) p.toCardIds = [...(p.toCardIds ?? []), hote];
        for (const t of to.eachTarget ? ciblesDuMot(to.target!) : [dest(to.target)]) {
          if (t?.kind === "player") p.toPlayers = [...(p.toPlayers ?? []), t.id];
          else if (t) p.toCardIds = [...(p.toCardIds ?? []), t.id];
        }
      };
      const withBy = (p: DamagePrevention) => {
        const by = effect.by;
        if (!by) return;
        if (by.creatures) p.byCreatures = { ...(by.creatures.notType ? { notType: by.creatures.notType } : {}), ...(by.creatures.opponents ? { opponentsOf: caster.id } : {}), ...(by.creatures.filter ? { filter: by.creatures.filter } : {}), ...(parJoueur !== undefined ? { controlledBy: dest(parJoueur)!.id } : {}), ...(sauf || by.creatures.others ? { exceptIds: [...(sauf && dest(sauf.target) ? [dest(sauf.target)!.id] : []), ...(by.creatures.others ? [selfId] : [])] } : {}), ...(by.creatures.exceptFilter ? { exceptFilter: by.creatures.exceptFilter } : {}) };
        if (by.sources) p.bySources = by.sources;
        if (by.notYours) p.notControlledBy = caster.id;
        if (by.colors) p.bySourceColors = [...by.colors];
        if (colorLetter) p.bySourceColors = [colorLetter];
        if (by.self) p.byCardIds = [selfId];
        if (by.event && ability?.eventCardId) p.byCardIds = [...(p.byCardIds ?? []), ability.eventCardId];
        const cle = by.spell ? "bySpellIds" : "byCardIds";
        for (const t of by.eachTarget ? ciblesDuMot(by.target!) : [dest(by.target)]) if (t?.kind === "card") p[cle] = [...(p[cle] ?? []), t.id];
      };
      // 609.7a : la source choisie à la résolution (`startCardChoice`) ; aucune source possible : rien n'est prévenu.
      let chosenName: string | undefined;
      if (effect.by?.chosen) {
        const ids = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => g.cards[id]);
        if (ids.length === 0) {
          log(g, null, `${sourceName} : aucune source choisie, rien n'est prévenu.`);
          break;
        }
        chosenName = cardName(g, g.cards[ids[0]!]!);
      }
      // « sources of the color of your choice » : le contrôleur choisit la couleur en résolvant (608.2d) ; recommandée : la plus présente chez ses adversaires.
      let colorLetter: string | undefined;
      if (effect.by?.colorOfChoice) {
        const letters: Record<string, string> = { W: "blanc", U: "bleu", B: "noir", R: "rouge", G: "vert" };
        const seen: Record<string, number> = {};
        for (const o of opponentsOf(g, caster.id)) for (const id of o.zones.battlefield) for (const col of colorsOf(g, g.cards[id]!)) seen[col] = (seen[col] ?? 0) + 1;
        const best = Object.keys(letters).sort((a, b) => (seen[b] ?? 0) - (seen[a] ?? 0))[0]!;
        colorLetter = askReplacementChoice(caster.id, `${sourceName} : prévenir les blessures des sources de quelle couleur ?`, Object.entries(letters).map(([id, label]) => ({ id, label })), best);
        log(g, null, `${sourceName} : couleur choisie, ${letters[colorLetter]}.`);
      }
      const withChosen = (p: DamagePrevention) => {
        if (effect.once) p.once = true;
        const ch = effect.by?.chosen;
        if (ch) p.byChosen = { ids: (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => g.cards[id]), ...resolveChosenSource(g, ch, source) };
      };
      const list = g.damagePreventions ?? (g.damagePreventions = []);
      if (effect.once || effect.by?.chosen) {
        const p = base();
        withTo(p);
        withBy(p);
        withChosen(p);
        list.push(p);
        const eventCard = effect.by?.event && ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        const from = chosenName ?? (effect.by?.self ? cardName(g, g.cards[selfId]!) : effect.by?.target !== undefined ? targetName(g, targets[effect.by.target]!) : eventCard ? cardName(g, eventCard) : "la source");
        const dests = [...(p.toAllPlayers ? ["un joueur"] : []), ...(p.toPlayers ?? []).map((id) => g.players[id]?.name ?? "?"), ...(p.toCardIds ?? []).map((id) => cardName(g, g.cards[id]!))];
        const to = dests.length ? ` à ${dests.join(" ou ")}` : p.toCreatures ? " aux créatures concernées" : "";
        log(g, null, `${sourceName} : ${effect.once ? "la prochaine fois que" : "chaque fois que"} ${from} infligerait des blessures${effect.combat ? " de combat" : ""}${to} ${effect.duration === "untilYourNextTurn" ? `jusqu'au prochain tour de ${caster.name}` : effect.duration === "endOfCombat" ? "pendant ce combat" : "ce tour"}, ${effect.part ? ("half" in effect.part ? "la moitié en sera prévenue" : `toutes sauf ${effect.part.allBut} seront prévenues`) : `elles ${effect.once ? "seront prévenues" : "sont prévenues"}`}.`);
        break;
      }
      if (effect.to?.each || effect.to?.radiance) {
        // 615.7 : un bouclier de N blessures pour chaque objet concerné, fixés à la résolution (Kitsune Palliator, Samite Censer-Bearer ; irradiation : Wojek Apothecary).
        const cible = effect.to.radiance ? dest(effect.to.target) : undefined;
        const vue = cible ? colorsOf(g, g.cards[cible.id]!) : [];
        const ids = effect.to.radiance
          ? c.allMatching({ types: ["creature"], notTypes: [] }).filter((o) => o.instanceId === cible?.id || colorsOf(g, o).some((col) => vue.includes(col))).map((o) => o.instanceId)
          : c.allMatching(effect.to.creatures!).map((o) => o.instanceId);
        for (const id of ids) list.push({ ...base(), toCardIds: [id] });
        if (effect.to.players) for (const p of Object.values(g.players)) if (!p.hasConceded) list.push({ ...base(), toPlayers: [p.id] });
      } else if (effect.both) {
        // « to and dealt by » : deux préventions, l'une sur les blessures reçues, l'autre sur les blessures infligées.
        const a = base();
        withTo(a);
        const b = base();
        withBy(b);
        list.push(a, b);
      } else {
        const p = base();
        withTo(p);
        withBy(p);
        if (effect.tantQue) p.tantQueReste = [selfId, ...(p.byCardIds ?? [])].map((id) => ({ id, moves: g.cards[id]?.moves ?? 0 }));
        list.push(p);
      }
      log(g, null, `${sourceName} : ${next !== undefined ? `les ${next} prochaine${next > 1 ? "s" : ""} blessure${next > 1 ? "s" : ""}` : `les blessures${effect.combat ? " de combat" : effect.noncombat ? " hors combat" : ""}`} concernée${next !== undefined && next > 1 ? "s" : ""} ${next !== undefined ? "seront prévenues" : "sont prévenues"} ${effect.duration === "untilYourNextTurn" ? `jusqu'au prochain tour de ${caster.name}` : effect.duration === "endOfCombat" ? "jusqu'à la fin du combat" : effect.tantQue ? `tant que ${sourceName} reste sur le champ de bataille` : "jusqu'à la fin du tour"}.`);
      break;
    }
    case "preventDivided": {
      // Embolden : chaque emplacement valide vaut 1 blessure prévenue, ceux d'un même objet s'additionnent ; les emplacements laissés vides reviennent
      // à la première cible (601.2d, comme `damageDivided`) ; une cible devenue illégale perd sa part (608.2b).
      const total = amountOf(effect.amount);
      const shares = new Map<string, { t: Target; n: number }>();
      let left = total;
      for (const i of rangsDepuis(targets, effect.from)) {
        if (left <= 0) break;
        if (!legal[i]) continue;
        const t = targets[i]!;
        const key = `${t.kind}:${t.id}`;
        shares.set(key, { t, n: (shares.get(key)?.n ?? 0) + 1 });
        left--;
      }
      const unchosen = Math.max(0, total - rangsDepuis(targets, effect.from).length);
      const first = targets[effect.from];
      if (unchosen > 0 && first && legal[effect.from]) shares.get(`${first.kind}:${first.id}`)!.n += unchosen;
      const list = g.damagePreventions ?? (g.damagePreventions = []);
      for (const { t, n } of shares.values()) {
        list.push({ sourceName, controllerId: caster.id, remaining: n, ...(t.kind === "player" ? { toPlayers: [t.id] } : { toCardIds: [t.id] }) });
        log(g, null, `${sourceName} : les ${n > 1 ? `${n} prochaines blessures` : "prochaine blessure"} infligée${n > 1 ? "s" : ""} à ${targetName(g, t)} ce tour ${n > 1 ? "seront prévenues" : "sera prévenue"}.`);
      }
      break;
    }
    case "redirectDamage": {
      // 614.9 : jusqu'à la fin du tour, appliquée par `routeDamage` avant les remplacements et préventions de `modifyDamage`.
      const sp = effect.spec;
      const selfId = ability?.sourceId ?? source.instanceId;
      const tgt = (k: number | undefined): Target | undefined => (k !== undefined && legal[k] ? targets[k] : undefined);
      if ([sp.to?.target, sp.by?.target, sp.dest.target].some((k) => k !== undefined && !tgt(k))) {
        log(g, null, `${sourceName} : une cible n'est plus légale, rien n'est redirigé.`);
        break;
      }
      const attached = g.cards[selfId]?.attachedTo;
      if ((sp.to?.attached || sp.dest.attached) && (!attached || g.cards[attached]?.zone !== "battlefield")) break;
      const victimT = tgt(sp.to?.target);
      const byT = tgt(sp.by?.target);
      const destT = tgt(sp.dest.target);
      const toCardIds = [...(sp.to?.self ? [selfId] : []), ...(sp.to?.attached ? [attached!] : []), ...(victimT?.kind === "card" ? [victimT.id] : [])];
      const toPlayers = [...(sp.to?.you ? [caster.id] : []), ...(victimT?.kind === "player" ? [victimT.id] : [])];
      const chosen = sp.by?.chosen ? (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => g.cards[id]) : undefined;
      if (chosen && chosen.length === 0) {
        log(g, null, `${sourceName} : aucune source choisie, rien n'est redirigé.`);
        break;
      }
      const next = sp.next === "X" ? amountOf("X") : sp.next;
      const dest: DamageRedirect["dest"] = sp.dest.self
        ? { card: selfId }
        : sp.dest.attached
          ? { card: attached! }
          : sp.dest.you
            ? { player: caster.id }
            : destT
              ? destT.kind === "card"
                ? { card: destT.id }
                : { player: destT.id }
              : sp.dest.sourceController
                ? { sourceController: true }
                : sp.dest.victimController
                  ? { victimController: true }
                  : { source: true };
      const r: DamageRedirect = {
        sourceName,
        controllerId: caster.id,
        ...(sp.combat ? { combat: true } : {}),
        ...(toPlayers.length ? { toPlayers } : {}),
        ...(sp.to?.opponents ? { toOpponentsOf: caster.id } : {}),
        ...(toCardIds.length ? { toCardIds } : {}),
        ...(sp.to?.permanents ? { permanentsOf: caster.id } : {}),
        ...(sp.to?.creatures ? { creaturesOf: caster.id } : {}),
        ...(sp.by?.self || byT?.kind === "card" ? { byCardIds: [...(sp.by?.self ? [selfId] : []), ...(byT?.kind === "card" ? [byT.id] : [])] } : {}),
        ...(chosen ? { byChosen: { ids: chosen, ...resolveChosenSource(g, sp.by!.chosen!, source) } } : {}),
        ...(sp.by?.filter ? { byFilter: sp.by.filter } : {}),
        ...(sp.by?.spellTypes ? { bySpellTypes: sp.by.spellTypes } : {}),
        ...(next !== undefined ? { remaining: next } : {}),
        ...(sp.once ? { once: true } : {}),
        dest,
      };
      if (next !== undefined && next <= 0) break;
      (g.damageRedirects ??= []).push(r);
      const destName = dest.card ? cardName(g, g.cards[dest.card]!) : dest.player ? (g.players[dest.player]?.name ?? "?") : dest.source ? "leur source" : "le contrôleur concerné";
      log(g, null, `${sourceName} : ${next !== undefined ? next > 1 ? `les ${next} prochaines blessures` : "la prochaine blessure" : sp.once ? "la prochaine blessure" : "les blessures"} concernées ce tour seront infligées à ${destName} à la place.`);
      break;
    }
    case "sansRegleLegendesTour":
      if (!g.sansRegleLegendesTour?.includes(caster.id)) (g.sansRegleLegendesTour ??= []).push(caster.id);
      log(g, null, `La « règle des légendes » ne s'applique pas aux permanents de ${caster.name} ce tour-ci.`);
      break;
    case "damageUnpreventableTurn":
      g.damageUnpreventableTurn = true;
      log(g, null, `${sourceName} : les blessures ne peuvent pas être prévenues ce tour.`);
      break;
    case "damage": {
      const si = effect.unpreventableIf;
      let damageFrom = effect.unpreventable || (si && ("xAtLeast" in si ? c.x >= si.xAtLeast : staticConditionHolds(g, si.cond, source))) ? { ...c.damageFrom, unpreventable: true } : c.damageFrom;
      // Lava Burst : « If ~ would deal damage to a creature, that damage can't be prevented or dealt instead to another permanent or player. »
      if (effect.surCreature && typeof effect.target === "number") {
        const t = targets[effect.target];
        const v = t?.kind === "card" ? g.cards[t.id] : undefined;
        if (v && isCreature(g, v)) damageFrom = { ...damageFrom, unpreventable: true, sansRedirection: true };
      }
      let sourceName = c.sourceName;
      const evCreature = effect.fromEvent && ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (evCreature) {
        // La créature de l'événement inflige les blessures (contact mortel, lien de vie, protection) ; si elle est partie, sa dernière information connue.
        damageFrom = { ...damageFrom, controllerId: evCreature.controllerId, spell: false, sourceId: evCreature.instanceId, colors: colorsOf(g, evCreature) };
        sourceName = cardName(g, evCreature);
      }
      if (effect.target === "event") {
        if (eventPlayer && !eventPlayer.hasConceded) state.dealt += dealDamage(g, sourceName, { kind: "player", id: eventPlayer.id }, amountOf(effect.amount), damageFrom);
      } else if (effect.target === "you") {
        state.dealt += dealDamage(g, sourceName, { kind: "player", id: caster.id }, amountOf(effect.amount), damageFrom);
      } else if (effect.target === "eventRecipient") {
        // Ghyrson Starn : le permanent blessé s'il est encore là, sinon le joueur.
        const victim = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        if (victim) {
          if (victim.zone === "battlefield") state.dealt += dealDamage(g, sourceName, { kind: "card", id: victim.instanceId }, amountOf(effect.amount), damageFrom);
        } else if (eventPlayer && !eventPlayer.hasConceded) state.dealt += dealDamage(g, sourceName, { kind: "player", id: eventPlayer.id }, amountOf(effect.amount), damageFrom);
      } else if (effect.target === "eventCard") {
        // Storm : la créature de l'événement, si elle est toujours là.
        const victim = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        if (victim?.zone === "battlefield") state.dealt += dealDamage(g, sourceName, { kind: "card", id: victim.instanceId }, amountOf(effect.amount), damageFrom);
      } else if (effect.fromIndex) {
        // Une cible par adversaire : chaque cible encore légale reçoit les blessures.
        const n = amountOf(effect.amount);
        targets.forEach((to, i) => {
          if (depuis(targets, i, effect.target as number) && legal[i]) noterJoueurBlesse(to, dealDamage(g, sourceName, to, n, damageFrom));
        });
      } else if (legal[effect.target]) {
        let to = targets[effect.target]!;
        // Channel Harm : « you may have ~ deal that much damage to target creature » (choix à la résolution).
        if (effect.peut && askReplacementChoice(caster.id, `${sourceName} : infliger ${amountOf(effect.amount)} blessure(s) à ${targetName(g, to)} ?`, [{ id: "oui", label: "Oui" }, { id: "non", label: "Non" }], "oui") === "non") break;
        // Craig Boone : le contrôleur de la créature visée choisit qui subit les blessures (608.2d : choix à la résolution).
        const victim = to.kind === "card" ? g.cards[to.id] : undefined;
        const n = amountOf(effect.amount);
        if (effect.orController && victim && n > 0 && !g.players[victim.controllerId]!.hasConceded) {
          const pick = askReplacementChoice(victim.controllerId, `${sourceName} : ${n} blessure(s) à ${cardName(g, victim)}, ou à toi ?`, [{ id: "creature", label: `Les infliger à ${cardName(g, victim)}` }, { id: "player", label: "Les subir toi-même" }], "creature");
          if (pick === "player") to = { kind: "player", id: victim.controllerId };
        }
        noterJoueurBlesse(to, dealDamage(g, sourceName, to, n, damageFrom));
      }
      break;
    }
    case "damageEventPlayerCreatures": {
      // Les blessures sont infligées en même temps (120.2) : on liste d'abord les créatures, puis on inflige.
      const n = amountOf(effect.amount);
      if (!eventPlayer || n <= 0) break;
      const victims = eventPlayer.zones.battlefield.map((id) => g.cards[id]!).filter((cr) => isCreature(g, cr));
      for (const cr of victims) state.dealt += dealDamage(g, sourceName, { kind: "card", id: cr.instanceId }, n, damageFrom);
      break;
    }
    case "damageAttacked": {
      // Myr Battlesphere : le joueur, le planeswalker ou la bataille qu'attaque la source.
      const ev = effect.fromEvent && ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      const attackerEv = effect.attackerFromEvent && ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      const attacker = attackerEv?.instanceId ?? ev?.instanceId ?? ability?.sourceId ?? source.instanceId;
      const pw = g.combat?.attackTargets?.[attacker];
      const defender = g.combat?.attackers[attacker];
      const t: Target | undefined = pw && g.cards[pw]?.zone === "battlefield" ? { kind: "card", id: pw } : defender && !g.players[defender]?.hasConceded ? { kind: "player", id: defender } : undefined;
      const n = amountOf(effect.amount);
      // Mage Slayer : la créature équipée inflige elle-même les blessures (contact mortel, lien de vie).
      const from = ev ? { ...damageFrom, controllerId: ev.controllerId, spell: false, sourceId: ev.instanceId, colors: colorsOf(g, ev) } : damageFrom;
      if (t && n > 0) noterJoueurBlesse(t, dealDamage(g, ev ? cardName(g, ev) : sourceName, t, n, from));
      break;
    }
    case "damageDivided": {
      // Chaque emplacement valide vaut 1 blessure, dans la limite du total ; les emplacements d'un même objet s'additionnent (une seule blessure par objet, 120.2).
      const total = !ability && typeof effect.amount === "object" && source.nombreAuLancement !== undefined ? source.nombreAuLancement : amountOf(effect.amount);
      let left = total;
      // Shatterskull Smashing : X de 6 ou plus, chaque emplacement vaut 2 blessures (« twice X damage », division par paquets de 2).
      const unit = effect.doubleIfXAtLeast !== undefined && c.x >= effect.doubleIfXAtLeast ? 2 : 1;
      const shares = new Map<string, { t: Target; n: number }>();
      for (const i of rangsDepuis(targets, effect.from)) {
        if (left <= 0) break;
        if (!legal[i]) continue;
        const t = targets[i]!;
        const key = `${t.kind}:${t.id}`;
        shares.set(key, { t, n: (shares.get(key)?.n ?? 0) + unit });
        left--;
      }
      // 601.2d : tout le total est réparti ; les emplacements laissés vides (« up to eight targets ») reviennent à la première cible choisie
      // (une cible devenue illégale perd sa part, 608.2b).
      const unchosen = Math.max(0, total - rangsDepuis(targets, effect.from).length);
      const first = targets[effect.from];
      if (unchosen > 0 && first && legal[effect.from]) shares.get(`${first.kind}:${first.id}`)!.n += unchosen * unit;
      for (const { t, n } of shares.values()) noterJoueurBlesse(t, dealDamage(g, sourceName, t, n, damageFrom));
      break;
    }
    case "damageSharedType": {
      const t = card(effect.target);
      if (!t || t.zone !== "battlefield") break;
      const n = amountOf(effect.amount);
      const typed = (c: CardInstance) => ({ typeLine: currentTypeLine(g, c), oracleText: g.cardData[c.cardId]?.oracleText ?? "" });
      const hit = [t, ...allMatching({ types: ["creature"], notTypes: [] }).filter((c) => c.instanceId !== t.instanceId && sharesCreatureType(typed(t), typed(c)))];
      for (const c of hit) state.dealt += dealDamage(g, sourceName, { kind: "card", id: c.instanceId }, n, damageFrom);
      break;
    }
    case "damageGroup": {
      // Les blessures sont infligées en même temps (120.2) : on liste d'abord toutes les victimes, puis on inflige.
      const n = amountOf(effect.amount);
      const sourceId = ability?.sourceId ?? source.instanceId;
      const hit = new Map<string, CardInstance>();
      for (const filter of effect.permanents) {
        for (const c of allMatching(filter)) if (!(effect.other && c.instanceId === sourceId)) hit.set(c.instanceId, c);
      }
      // Brique « sujet » : les joueurs blessés, dans l'ordre des sièges (blessures simultanées, 120.2).
      const players = effect.players ? whoOf(effect.players, "seat") : [];
      for (const c of hit.values()) {
        const dealt = dealDamage(g, sourceName, { kind: "card", id: c.instanceId }, n, damageFrom);
        state.dealt += dealt;
        // 614.1a : posé avant les actions d'état qui suivent la résolution, seulement si des blessures ont été infligées.
        if (effect.exileIfDies && dealt > 0 && g.cards[c.instanceId]?.zone === "battlefield") editCard(g, c.instanceId).exileIfDiesTurn = g.turn.number;
      }
      // Vengeful Ancestor : la créature de l'événement est la source (si elle est encore sur le champ de bataille).
      const ev = effect.fromEvent && ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      const playerFrom = ev && ev.zone === "battlefield" ? { ...damageFrom, controllerId: ev.controllerId, spell: false, sourceId: ev.instanceId, colors: colorsOf(g, ev) } : damageFrom;
      for (const p of players) {
        // « equal to the number of lands that player controls » (`perPlayer`) : évalué pour chaque joueur.
        const dealt = dealDamage(g, ev ? cardName(g, ev) : sourceName, { kind: "player", id: p.id }, typeof effect.amount === "object" && "perPlayer" in effect.amount ? amountOf(effect.amount, p) : n, playerFrom);
        state.dealt += dealt;
        if (dealt > 0) (state.playersDealt ??= []).push(p.id);
      }
      break;
    }
    case "life": {
      // « the life they state.lost this turn » : relevé pour chacun avant d'appliquer les pertes.
      const amounts = whoOf(effect.who).map((p) => ({
        p,
        n: effect.amount === "-lostThisTurn" ? -(p.lifeLost?.turn === g.turn.number ? p.lifeLost.amount : 0) : amountOf(effect.amount, p),
      }));
      for (const { p, n } of amounts) {
        // « that much » / « the life state.lost this way » : la perte réelle (doublée par Bloodletter, nulle si les PV sont bloqués).
        const applied = changeLife(g, p.id, n);
        if (applied < 0) state.lost += -applied;
      }
      break;
    }
    case "exchangeLife": {
      // 119.7 : chaque joueur gagne ou perd la différence ; si l'un ne peut pas changer de total, l'échange n'a pas lieu (701.12b).
      const ta = effect.a === "you" ? caster : legal[effect.a] && targets[effect.a]?.kind === "player" ? g.players[(targets[effect.a] as { id: string }).id] : undefined;
      const tb = legal[effect.b] && targets[effect.b]?.kind === "player" ? g.players[(targets[effect.b] as { id: string }).id] : undefined;
      if (!ta || !tb || ta.id === tb.id || ta.hasConceded || tb.hasConceded) break;
      const la = ta.life;
      const lb = tb.life;
      if (la === lb) break;
      const da = changeLife(g, ta.id, lb - la);
      if (da !== lb - la) {
        // Le total de A n'a pas pu changer en entier : on annule pour ne faire aucun échange partiel.
        changeLife(g, ta.id, -da);
        log(g, null, `${ta.name} et ${tb.name} ne peuvent pas échanger leurs totaux de vie.`);
        break;
      }
      changeLife(g, tb.id, la - lb);
      log(g, null, `${ta.name} et ${tb.name} échangent leurs totaux de vie (${lb} et ${la}).`);
      break;
    }
    case "setLife": {
      // 119.5 : le joueur gagne ou perd la différence.
      const parJoueur = typeof effect.value === "object" && "perPlayer" in effect.value;
      const value0 = parJoueur ? 0 : amountOf(effect.value);
      const joueurs = whoOf(effect.who);
      // « the number of creatures they control » : les valeurs sont relevées avant tout changement (119.5, effet simultané).
      const valeurs = new Map(joueurs.map((p) => [p.id, parJoueur ? amountOf(effect.value, p) : value0] as const));
      for (const p of joueurs) {
        const value = valeurs.get(p.id)!;
        if (p.hasConceded || p.life === value) continue;
        changeLife(g, p.id, value - p.life);
        log(g, null, `Le total de vie de ${p.name} devient ${value}.`);
      }
      break;
    }
    case "playersMaySacrifice": {
      // Pendant un tour partagé (Archenemy, 805), « they » désigne toute l'équipe du joueur actif : chacun, dans l'ordre du tour, peut faire le sacrifice.
      const base = whoOf(effect.who);
      const players = g.settings.sharedTurns && effect.who === "event" && base[0] ? teamOf(g, base[0].id).map((id) => g.players[id]!).filter((p) => !p.hasConceded) : base;
      for (const p of players) {
        const options = sacrifiables(g, caster.id, p.id, p.zones.battlefield).filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, p.id));
        if (options.length < effect.count) continue;
        const picked: string[] = [];
        for (let k = 0; k < effect.count; k++) {
          const left = options.filter((id) => !picked.includes(id));
          const answer = askReplacementChoice(
            p.id,
            k === 0 ? `${sourceName} : sacrifier ${effect.count > 1 ? `${effect.count} permanents` : "un permanent"} ?` : `${sourceName} : permanent à sacrifier (${k + 1} sur ${effect.count})`,
            [...(k === 0 ? [{ id: "none", label: "Ne rien sacrifier" }] : []), ...left.map((id) => ({ id, label: `Sacrifier ${cardName(g, g.cards[id]!)}` }))],
            k === 0 ? "none" : left[0]!,
          );
          if (answer === "none") break;
          picked.push(answer);
        }
        if (picked.length < effect.count) continue;
        for (const id of picked) {
          const c = g.cards[id];
          if (!c || c.zone !== "battlefield") continue;
          log(g, null, `${p.name} sacrifie ${cardName(g, c)}.`);
          sacrificePermanent(g, c);
        }
        state.paid = state.optionalDone = true;
        break;
      }
      break;
    }
    case "playersMayTapPower": {
      const base = whoOf(effect.who);
      const players = g.settings.sharedTurns && effect.who === "event" && base[0] ? teamOf(g, base[0].id).map((id) => g.players[id]!).filter((p) => !p.hasConceded) : base;
      const power = (id: string) => creatureStats(g, g.cards[id]!).power;
      const total = (ids: string[]) => ids.reduce((n, id) => n + power(id), 0);
      const available = players.map((p) => p.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!) && !g.cards[id]!.tapped).sort((a, b) => power(b) - power(a)));
      const best = (ids: string[]) => total(ids.filter((id) => power(id) > 0));
      const picked: string[] = [];
      for (const [i, p] of players.entries()) {
        // Ce que les coéquipiers suivants peuvent encore ajouter.
        const later = best(available.slice(i + 1).flat());
        while (true) {
          const left = available[i]!.filter((id) => !picked.includes(id));
          if (left.length === 0 || total(picked) + best(left) + later < effect.power) break;
          const enough = total(picked) >= effect.power;
          const answer = askReplacementChoice(
            p.id,
            `${sourceName} : engager des créatures (force totale ${total(picked)} sur ${effect.power}) ?`,
            [{ id: "none", label: enough ? "Valider" : "Ne rien engager de plus" }, ...left.map((id) => ({ id, label: `Engager ${cardName(g, g.cards[id]!)} (force ${power(id)})` }))],
            enough ? "none" : left[0]!,
          );
          if (answer === "none") break;
          picked.push(answer);
        }
      }
      if (picked.length === 0 || total(picked) < effect.power) break;
      for (const id of picked) tapCard(g, g.cards[id]!);
      log(g, null, `${picked.map((id) => cardName(g, g.cards[id]!)).join(", ")} : force totale ${total(picked)}, engagées pour ${sourceName}.`);
      state.paid = state.optionalDone = true;
      break;
    }
    case "epique": {
      // Une copie faite par Twincast garde la capacité épique (707.10) ; celles de l'entretien ne l'ont plus.
      const d = g.cardData[source.cardId]!;
      const sansEpique = (texte: string) => texte.split("\n").filter((l) => !/^epic\b/i.test(l)).join("\n");
      const id = `epique:${d.id}`;
      g.cardData[id] ??= { ...d, id, oracleText: sansEpique(d.oracleText) };
      for (const what of ["creatureSpells", "noncreatureSpells"] as const) (g.playerBans ??= []).push({ playerId: caster.id, what, forever: true, source: sourceName });
      (g.delayedTriggers ??= []).push({
        text: "At the beginning of your upkeep, copy this spell. You may choose new targets for the copy.",
        sourceId: source.instanceId,
        controllerId: caster.id,
        cardId: source.instanceId,
        step: "upkeep",
        playerId: caster.id,
        repeat: true,
        sortCopie: { ...structuredClone(source), cardId: id },
      });
      log(g, null, `${caster.name} ne peut plus lancer de sort de la partie : ${sourceName} sera copié au début de chacun de ses entretiens (épique).`);
      break;
    }
    case "banPlayers": {
      const label = { attack: "ne peut pas attaquer", creatureSpells: "ne peut pas lancer de sort de créature", noncreatureSpells: "ne peut pas lancer de sort non-créature" };
      for (const [k, i] of effect.targets.entries()) {
        const p = legal[i] ? player(i) : undefined;
        if (!p) continue;
        const what = effect.whats[k]!;
        (g.playerBans ??= []).push({ playerId: p.id, what, untilTurnOf: caster.id, source: sourceName });
        log(g, null, `${p.name} ${label[what]} jusqu'au prochain tour de ${caster.name} (${sourceName}).`);
      }
      break;
    }
    case "interdire": {
      const cible = typeof effect.who === "object" && "ownerOf" in effect.who ? g.cards[targets[effect.who.ownerOf]?.id ?? ""] : undefined;
      const joueurs = typeof effect.who === "object" && "ownerOf" in effect.who ? (cible ? [g.players[cible.ownerId]!] : []) : whoOf(effect.who);
      // Flames of the Blood Hand : « that player or that planeswalker's controller » quand la cible est un planeswalker (parti ou non, 608.2h).
      const visee = typeof effect.who === "object" && "target" in effect.who ? targets[effect.who.target] : undefined;
      if (joueurs.length === 0 && visee?.kind === "card" && legal[(effect.who as { target: number }).target] && g.cards[visee.id]) joueurs.push(g.players[g.cards[visee.id]!.controllerId]!);
      // Ce que la phrase désigne se fixe maintenant (608.2h) : la valeur de mana du sort de l'événement, le nom de la dernière cible.
      const quoi: Interdit[] = [];
      const nomChoisi = effect.nommer ? source.choices?.[effects.indexOf(effect)]?.[0]?.slice(WORD_OPTION.length) : undefined;
      if (nomChoisi) log(g, null, `${caster.name} choisit le nom « ${nomChoisi} » (${sourceName}).`);
      for (const i of effect.quoi) {
        if (i.quoi === "terrain" && i.nom) {
          if (nomChoisi) quoi.push({ quoi: "terrain", noms: [nomChoisi] });
          continue;
        }
        if (i.quoi === "lancer" && i.sort.nom === "choisi") {
          const { nom: _nom, ...sort } = i.sort;
          if (nomChoisi) quoi.push({ ...i, sort: { ...sort, noms: [nomChoisi] } });
          continue;
        }
        if (i.quoi !== "lancer" || (!i.sort.memeMv && i.sort.nom !== "cible")) {
          quoi.push(i);
          continue;
        }
        const { memeMv, nom, ...sort } = i.sort;
        const evenement = ability?.eventCardId ? (g.cards[ability.eventCardId] ?? ability.sortParti) : undefined;
        const lance = evenement ? g.players[evenement.controllerId]?.castHistory?.spells.find((r) => r.cardId === evenement.instanceId) : undefined;
        const objet = nom ? [...targets].reverse().find((t) => t.kind === "card") : undefined;
        const carte = objet ? g.cards[objet.id] : undefined;
        if ((memeMv && !lance) || (nom && !carte)) continue;
        quoi.push({ ...i, sort: { ...sort, ...(memeMv ? { mv: lance!.manaValue } : {}), ...(nom ? { noms: nomsDe(g, carte!) } : {}) } });
      }
      if (quoi.length === 0) break;
      const duree = (): InterdictionEnCours["duree"] => {
        if (effect.duree === "turn") return { type: "tour", tour: g.turn.number };
        if (effect.duree === "game") return { type: "partie" };
        if (effect.duree === "theirNextTurn") return { type: "sonProchainTour" };
        return { type: effect.duree === "untilYourNextTurn" ? "avant" : "fin", de: caster.id };
      };
      const quand = { turn: "ce tour", game: "pour le reste de la partie", theirNextTurn: "pendant son prochain tour", untilYourNextTurn: `jusqu'au prochain tour de ${caster.name}`, endOfYourNextTurn: `jusqu'à la fin du prochain tour de ${caster.name}` }[effect.duree];
      for (const p of joueurs) {
        if (p.hasConceded) continue;
        (g.interdictions ??= []).push({ playerId: p.id, quoi, source: sourceName, duree: duree() });
        log(g, null, `${p.name} ne peut pas ${quoi.map(interditFr).join(" ni ")} ${quand} (${sourceName}).`);
      }
      break;
    }
    case "sortsIncontrables": {
      (caster.sortsIncontrables ??= []).push({ turn: g.turn.number, classes: effect.classes, ...(effect.prochain ? { prochain: true as const } : {}), ...(effect.par ? { par: effect.par } : {}) });
      caster.sortsIncontrables = caster.sortsIncontrables.filter((x) => x.turn === g.turn.number);
      log(g, null, effect.prochain ? `Le prochain sort de ce type que ${caster.name} lance ce tour ne peut pas être contré (${sourceName}).` : `Les sorts${effect.classes.length > 0 ? " de ce type" : ""} de ${caster.name} ne peuvent pas être contrés ce tour${effect.par ? " par des sorts de ces couleurs" : ""} (${sourceName}).`);
      break;
    }
    case "sortIncontrable": {
      const vise = legal[effect.target] ? g.cards[targets[effect.target]?.id ?? ""] : undefined;
      if (!vise || vise.zone !== "stack" || vise.ability) break;
      const sort = editCard(g, vise.instanceId);
      sort.spellGrants = [...new Set([...(sort.spellGrants ?? []), "Can't be countered"])];
      log(g, null, `${cardName(g, sort)} ne peut pas être contré(e) (${sourceName}).`);
      break;
    }
    case "chooseChampion": {
      const chooser = legal[effect.target] ? player(effect.target) : undefined;
      if (!chooser) break;
      const alive = g.turnOrder.filter((id) => !g.players[id]!.hasConceded);
      const champion = askReplacementChoice(chooser.id, `${sourceName} : choisis un joueur (lui et ${caster.name} seront les seuls à pouvoir lancer des sorts et attaquer)`, alive.map((id) => ({ id, label: g.players[id]!.name })), chooser.id);
      for (const id of alive) {
        if (id === caster.id || id === champion) continue;
        for (const what of ["attack", "creatureSpells", "noncreatureSpells"] as const) (g.playerBans ??= []).push({ playerId: id, what, untilTurnOf: caster.id, source: sourceName });
      }
      log(g, null, `${chooser.name} choisit ${g.players[champion]!.name} : seuls ${names([caster, ...(champion === caster.id ? [] : [g.players[champion]!])])} peuvent lancer des sorts et attaquer jusqu'au prochain tour de ${caster.name}.`);
      break;
    }
    case "chooseOpponentForSource": {
      const holder = g.cards[ability?.sourceId ?? source.instanceId];
      const foes = g.turnOrder.filter((id) => id !== caster.id && !g.players[id]!.hasConceded && !areTeammates(g, id, caster.id));
      if (!holder || (holder.zone !== "battlefield" && holder.zone !== "command") || foes.length === 0) break;
      const chosen = chooseOpponent(g, caster.id, sourceName, foes);
      editCard(g, holder.instanceId).chosenPlayers = [chosen];
      log(g, null, `${caster.name} choisit ${g.players[chosen]!.name} (${sourceName}).`);
      break;
    }
    case "opponentsMaySacrifice": {
      // Un par un (le joueur actif en premier, puis dans l'ordre du tour) : chaque adversaire peut sacrifier une créature de son choix (question rejouée avec la même graine).
      const order = g.turnOrder.filter((id) => id !== caster.id && !g.players[id]!.hasConceded && !areTeammates(g, id, caster.id));
      const start = Math.max(0, order.indexOf(g.turn.activePlayerId));
      // Une seule suite quel que soit le nombre de sacrifices (règle officielle de Desecration Demon : au plus un marqueur par combat).
      let done = false;
      for (const oppId of [...order.slice(start), ...order.slice(0, start)]) {
        const opp = g.players[oppId]!;
        const options = sacrifiables(g, caster.id, opp.id, opp.zones.battlefield).filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, caster.id));
        if (options.length === 0) continue;
        const answer = askReplacementChoice(
          opp.id,
          `${sourceName} : sacrifier une créature pour l'engager et lui donner un marqueur ?`,
          [{ id: "none", label: "Ne rien sacrifier" }, ...options.map((id) => ({ id, label: `Sacrifier ${cardName(g, g.cards[id]!)}` }))],
          "none",
        );
        const picked = g.cards[answer];
        if (!picked || picked.zone !== "battlefield" || picked.controllerId !== opp.id) continue;
        log(g, null, `${opp.name} sacrifie ${cardName(g, picked)}.`);
        sacrificePermanent(g, picked);
        const me = g.cards[ability?.sourceId ?? source.instanceId];
        if (done || !me || me.zone !== "battlefield") continue;
        done = true;
        if (effect.tapSelf) tapCard(g, me);
        if (effect.counterOnSelf) addCounters(g, me, effect.counterOnSelf, 1);
      }
      break;
    }
    case "sacrificeBlockCreatures": {
      // Chaque créature est sacrifiée par son contrôleur (701.21) ; la liste est établie avant : un sacrifice ne change pas les autres.
      const ids = effect.which === "blocking" ? Object.keys(g.combat?.blockers ?? {}) : [...new Set(Object.keys(g.combat?.blockers ?? {}).flatMap((b) => blockedBy(g.combat, b)))];
      for (const id of ids) {
        const p = g.cards[id];
        if (p && p.zone === "battlefield") sacrificePermanent(g, p);
      }
      break;
    }
    case "flipCoins": {
      // 705 : chaque pièce est un tirage gagné ou perdu (« Whenever you win a coin flip » se déclenche pour chacun).
      state.flipsWon = 0;
      for (let i = 0; i < effect.count; i++) {
        if (flipCoin(g, caster.id, { label: `pour ${sourceName}`, ...(i > 0 ? { suite: true } : {}) })) state.flipsWon++;
      }
      break;
    }
    case "flipCoinsUntilLose": {
      // « Flip a coin until you lose a flip or choose to stop flipping » : après chaque tirage gagné, le joueur choisit de continuer (la question est rejouée avec la même graine).
      state.flipsWon = 0;
      state.flipLost = false;
      for (;;) {
        if (!flipCoin(g, caster.id, { label: `pour ${sourceName}` })) {
          state.flipLost = true;
          break;
        }
        state.flipsWon++;
        const more = askReplacementChoice(
          caster.id,
          `${sourceName} : ${plural(state.flipsWon, "tirage gagné", "tirages gagnés")}. Lancer la pièce encore une fois ?`,
          [
            { id: "continue", label: "Lancer encore (risque de tout perdre)" },
            { id: "stop", label: "M'arrêter ici" },
          ],
          state.flipsWon >= 3 ? "stop" : "continue",
        );
        if (more === "stop") break;
      }
      break;
    }
    case "noEffectIfFlipLost": {
      if (state.flipLost) state.noEffect = true;
      break;
    }
    case "flipCoinEach": {
      // 705.2 : pile ou face seulement ; la pièce est lancée par le contrôleur de l'effet, qui préfère « pile » pour ses créatures et « face » pour les autres.
      state.coinTails = [];
      let premiere = true;
      for (const p of allMatching(effect.filter)) {
        const heads = flipCoin(g, caster.id, { headsTails: true, ...(premiere ? {} : { suite: true }), prefer: p.controllerId === caster.id, label: `pour ${cardName(g, p)}` });
        premiere = false;
        if (!heads) state.coinTails.push(p.instanceId);
      }
      break;
    }
    case "destroyCoinTails": {
      for (const id of state.coinTails ?? []) {
        const p = g.cards[id];
        if (p) destroy(p);
      }
      state.coinTails = [];
      break;
    }
    case "flipCoin": {
      // 705.1 : chaque issue a une chance égale ; le joueur qui tire « gagne » s'il obtient le côté annoncé.
      if (effect.siEnJeu && g.cards[ability?.sourceId ?? source.instanceId]?.zone !== "battlefield") break;
      state.flipWon = flipCoin(g, effect.eventPlayer && c.eventPlayer ? c.eventPlayer.id : caster.id, effect.pileOuFace ? { headsTails: true } : {});
      break;
    }
    case "flipUntilLose": {
      // Mirror March : on tire jusqu'au premier tirage perdu ; chaque tirage gagné compte (« for each flip you won »).
      let won = 0;
      while (flipCoin(g, caster.id, { silent: true })) won++;
      state.flipsWon = won;
      log(g, null, `${caster.name} tire à pile ou face jusqu'à perdre : ${won} tirage${won > 1 ? "s" : ""} gagné${won > 1 ? "s" : ""}.`);
      break;
    }
    case "secretNumberGuess": {
      const idx = effects.indexOf(effect);
      const secret = Number((source.choices?.[secretNumberKey(idx, 0)]?.[0] ?? "").slice(WORD_OPTION.length));
      if (!secret) break;
      const trap = ability ? g.cards[ability.sourceId] : undefined;
      if (trap) trap.chosenNumbers = [...(trap.chosenNumbers ?? []), secret];
      const foe = g.players[(source.choices?.[secretNumberKey(idx, 1)]?.[0] ?? "").slice("joueur:".length)];
      const guess = Number((source.choices?.[secretNumberKey(idx, 2)]?.[0] ?? "").slice(WORD_OPTION.length));
      if (!foe || !guess) break;
      log(g, null, `${foe.name} devine ${guess} ; ${caster.name} révèle le nombre choisi : ${secret}.`);
      if (guess !== secret) {
        changeLife(g, foe.id, -guess);
        drawCards(g, caster, 1);
      } else if (trap && trap.zone === "battlefield") {
        log(g, null, `${foe.name} a deviné juste : ${caster.name} sacrifie ${cardName(g, trap)}.`);
        sacrificePermanent(g, trap);
      }
      break;
    }
    case "chaosEnsues": {
      // Comme la face chaos du dé planaire : seulement dit au journal (les capacités de chaos des plans ne sont pas lues).
      const plane = g.plane?.[0];
      log(g, null, `Le chaos survient${plane ? ` (${cardName(g, g.cards[plane]!)})` : ""}.`);
      break;
    }
    case "vote": {
      if (effect.objets) {
        // Vote pour des objets (701.38b) : décompte par identifiant ; une option en mots = pas de vote.
        const votes: Record<string, number> = {};
        const voteBy: Record<string, string[]> = {};
        if (effect.secret) log(g, null, "Les votes secrets sont révélés.");
        for (const [seat, { joueur: p }] of voteParticipants(g, caster.id, effect).entries()) {
          const said = source.choices?.[voteKey(state.current, seat)]?.[0];
          if (!said || said.startsWith(WORD_OPTION) || !g.cards[said]) {
            if (said === `${WORD_OPTION}${NO_CREATURE_VOTE}`) log(g, null, `${p.name} ne vote pour aucune créature.`);
            continue;
          }
          votes[said] = (votes[said] ?? 0) + 1;
          (voteBy[p.id] ??= []).push(said);
          log(g, null, `${p.name} vote pour ${cardName(g, g.cards[said]!)}.`);
        }
        state.votes = votes;
        state.voteBy = voteBy;
        emit(g, { type: "voteFini", voteBy });
        break;
      }
      // Vote pour un joueur : le décompte est tenu par identifiant de joueur (le nom n'est que l'option affichée).
      const idOf = (name: string) => (effect.forPlayer ? g.turnOrder.find((id) => g.players[id]!.name === name) : name);
      const votes: Record<string, number> = effect.forPlayer ? Object.fromEntries(g.turnOrder.map((id) => [id, 0])) : Object.fromEntries(effect.options.map((o) => [o, 0]));
      const voteBy: Record<string, string[]> = {};
      if (effect.secret) log(g, null, effect.voters === "opponents" ? "Les choix secrets sont révélés." : "Les votes secrets sont révélés.");
      for (const [seat, { joueur: p }] of voteParticipants(g, caster.id, effect).entries()) {
        const said = source.choices?.[voteKey(state.current, seat)]?.[0]?.slice(WORD_OPTION.length);
        const choice = said === undefined ? undefined : idOf(said);
        if (!choice || !(choice in votes)) continue;
        votes[choice]!++;
        (voteBy[p.id] ??= []).push(choice);
        log(g, null, effect.voters === "opponents" ? `${p.name} a choisi « ${said} ».` : `${p.name} vote pour ${effect.forPlayer ? said : `« ${said} »`}.`);
      }
      state.votes = votes;
      state.voteBy = voteBy;
      if (!effect.voters) emit(g, { type: "voteFini", voteBy });
      if (!effect.voters) log(g, null, `Résultat du vote : ${Object.entries(votes).map(([o, n]) => `${effect.forPlayer ? g.players[o]!.name : o} ${n}`).join(", ")}.`);
      break;
    }
    case "voteCreatureOutcome": {
      const votes = state.votes ?? {};
      const best = Math.max(0, ...Object.values(votes));
      if (best === 0) {
        log(g, null, "Aucune créature n'a reçu de vote : chaque joueur pioche une carte.");
        for (const id of g.turnOrder) if (!g.players[id]!.hasConceded) drawCards(g, g.players[id]!, 1);
        break;
      }
      for (const [id, n] of Object.entries(votes)) {
        const c = g.cards[id];
        if (n === best && c?.zone === "battlefield") destroy(c);
      }
      break;
    }
    case "chooseSecretOpponent": {
      const holder = ability ? g.cards[ability.sourceId] : self;
      const picked = source.choices?.[voteKey(state.current, 0)]?.[0]?.slice("joueur:".length);
      if (holder?.zone === "battlefield" && picked && g.players[picked]) {
        holder.secretPlayer = picked;
        delete holder.secretRevealed;
        log(g, null, `${caster.name} choisit un adversaire en secret pour ${cardName(g, holder)}.`);
      }
      break;
    }
    case "voteDamage": {
      const opponents = g.turnOrder.filter((id) => id !== caster.id && !g.players[id]!.hasConceded && !areTeammates(g, id, caster.id));
      if (effect.perVote) {
        for (const id of opponents) {
          const n = (state.votes?.[id] ?? 0) * effect.perVote.amount;
          if (n <= 0) continue;
          state.dealt += dealDamage(g, sourceName, { kind: "player", id }, n, damageFrom);
          if (effect.perVote.creatures) for (const cid of [...g.players[id]!.zones.battlefield]) if (g.cards[cid] && isCreature(g, g.cards[cid]!)) state.dealt += dealDamage(g, sourceName, { kind: "card", id: cid }, n, damageFrom);
        }
      }
      const chose = (id: string) => state.voteBy?.[id]?.[0];
      const unanimous = opponents.length > 0 ? Object.entries(effect.unanimous ?? {}).find(([option]) => opponents.every((id) => chose(id) === option)) : undefined;
      if (unanimous) {
        for (const id of opponents) state.dealt += dealDamage(g, sourceName, { kind: "player", id }, unanimous[1], damageFrom);
      } else if (effect.otherwise) {
        for (const id of opponents) if (chose(id) === effect.otherwise.option) state.dealt += dealDamage(g, sourceName, { kind: "player", id }, effect.otherwise.amount, damageFrom);
      }
      break;
    }
    case "basculer": {
      const src = ability ? g.cards[ability.sourceId] : self;
      if (!src || src.zone !== "battlefield" || src.faceIndex !== 0) break;
      if (effect.optional && askReplacementChoice(caster.id, `${cardName(g, src)} : la faire basculer ?`, [{ id: "yes", label: "Basculer" }, { id: "no", label: "Ne pas basculer" }], "yes") !== "yes") break;
      basculer(g, src);
      break;
    }
    case "transformSelf": {
      const src = ability ? g.cards[ability.sourceId] : self;
      // 701.27f : une capacité du permanent ne le transforme que s'il ne s'est pas transformé depuis qu'elle a été mise sur la pile.
      if (src && ability?.sourceTransforms !== undefined && (src.transforms ?? 0) !== ability.sourceTransforms) {
        log(g, null, `${cardName(g, src)} s'est déjà transformé depuis la mise sur la pile de la capacité : il ne se transforme pas de nouveau (701.27f).`);
        break;
      }
      if (src && effect.optional && src.zone === "battlefield" && askReplacementChoice(caster.id, `${cardName(g, src)} : la transformer ?`, [{ id: "yes", label: "Transformer" }, { id: "no", label: "Ne pas transformer" }], "yes") !== "yes") break;
      if (src) transformPermanent(g, src);
      break;
    }
    case "setDayNight":
      setDayNight(g, effect.to);
      break;
    case "ringTempts": {
      const index = c.effects.indexOf(effect);
      const [chosen] = (source.choices?.[index] ?? []).filter((id) => g.cards[id]?.zone === "battlefield" && g.cards[id]!.controllerId === caster.id);
      const ring = (caster.ring ??= { tempted: 0 });
      ring.tempted++;
      donnerEmblemeAnneau(g, caster);
      if (chosen) ring.bearer = chosen;
      else delete ring.bearer;
      log(g, null, `L'Anneau tente ${caster.name} (${ring.tempted} fois)${chosen ? ` : ${cardName(g, g.cards[chosen]!)} devient son porteur de l'Anneau` : ""}.`);
      emit(g, { type: "ringTempted", playerId: caster.id, ...(chosen ? { bearer: chosen } : {}) });
      break;
    }
    case "venture": {
      const chosen = (source.choices?.[c.effects.indexOf(effect)] ?? [])[0];
      ventureInto(g, caster, chosen?.startsWith(WORD_OPTION) ? chosen.slice(WORD_OPTION.length) : undefined, effect.undercity);
      break;
    }
    case "increaseSpeed":
      if (caster.speed !== undefined && caster.speed < 4) {
        caster.speed += 1;
        log(g, null, `La vitesse de ${caster.name} passe à ${caster.speed}${caster.speed === 4 ? " (vitesse maximale)" : ""}.`);
      }
      break;
    case "radiation": {
      // Les cartes meulées une à une : chaque non-terrain fait perdre 1 PV et retire un marqueur rad.
      const rad = caster.counters.rad ?? 0;
      if (rad <= 0) break;
      let nonland = 0;
      const milled: string[] = [];
      const milledIds: string[] = [];
      for (let i = 0; i < rad && caster.zones.library.length > 0; i++) {
        const m = millTop(g, caster)!;
        milled.push(cardName(g, m));
        milledIds.push(m.instanceId);
        if (!/\bLand\b/.test(currentTypeLine(g, m))) nonland++;
      }
      emitMilled(g, caster.id, milledIds);
      log(g, null, `Radiation : ${caster.name} meule ${milled.length > 0 ? milled.join(", ") : "aucune carte"}.`);
      if (nonland > 0) {
        // Strong, the Brutish Thespian : les PV sont gagnés au lieu d'être perdus.
        const gains = caster.zones.battlefield.some((id) => staticsOf(g, g.cards[id]!).some((s) => s.kind === "radiationGains"));
        changeLife(g, caster.id, gains ? nonland : -nonland);
        caster.counters.rad = Math.max(0, (caster.counters.rad ?? 0) - nonland);
        if (caster.counters.rad <= 0) delete caster.counters.rad;
        log(g, null, `${caster.name} ${gains ? "gagne" : "perd"} ${nonland} PV et retire ${plural(nonland, "marqueur")} de radiation.`);
      }
      break;
    }
    case "takeInitiative":
      for (const p of whoOf(effect.who)) takeInitiative(g, p.id);
      break;
    // Capacités retardées (603.7) : elles se déclenchent au début de l'étape de fin de combat et passent par la pile.
    case "sacrificeEventAtEndOfCombat":
    case "sacrificeSelfAtEndOfCombat": {
      const soi = effect.type === "sacrificeSelfAtEndOfCombat";
      const id = soi ? c.ability?.sourceId : c.ability?.eventCardId;
      if (!id || g.cards[id]?.zone !== "battlefield") break;
      const text = soi ? "At end of combat, sacrifice ~." : "At end of combat, the controller of that creature sacrifices it.";
      (g.delayedTriggers ??= []).push({ text, sourceId: soi ? id : (c.ability?.sourceId ?? id), controllerId: caster.id, cardId: id, step: "endCombat", playerId: g.turn.activePlayerId, zone: "battlefield" });
      break;
    }
    case "clash": {
      // Le résultat est établi pendant le choix (révélation et dessus / dessous) ; « whenever you clash » se déclenche ensuite.
      const res = source.choices?.[clashResultKey(state.current)] ?? [];
      state.clashWon = res[0] === "win";
      if (res[1]) {
        // Captivating Glance : « Otherwise, that player gains control of … » : l'adversaire de l'affrontement.
        c.eventPlayer = g.players[res[1]];
        emit(g, { type: "clashed", playerId: caster.id, won: state.clashWon });
        emit(g, { type: "clashed", playerId: res[1], won: res[2] === "win" });
      }
      break;
    }
    case "rollDie": {
      // 706.1 : tous les dés de l'instruction sont lancés ensemble. 614.1a (Wyll, Barbarian Class) : un dé de plus par effet pour tout le lancer,
      // le plus faible ignoré à chaque fois (706.6 : un dé ignoré n'a jamais été lancé).
      const plusieurs = effect.count !== undefined || !!effect.plusTreasureMana;
      const n = (effect.count !== undefined ? amountOf(effect.count) : 1) + (effect.plusTreasureMana ? (ability?.treasureMana ?? 0) : 0);
      const lance = lancerDes(g, caster, effect.sides, n, sourceName, effect.garder);
      const gardes = lance.resultats;
      const kept = lance.note;
      if (plusieurs) {
        state.diceResults = gardes;
        if (gardes.length > 0) state.dieRoll = gardes[gardes.length - 1];
        log(g, null, n === 0 ? `${caster.name} ne lance aucun dé.` : `${caster.name} lance ${plural(n, `d${effect.sides}`, `d${effect.sides}`)} : ${gardes.join(", ")}${kept}.`);
        if (effect.choisir && gardes.length > 0) {
          const best = String(gardes.indexOf(Math.max(...gardes)));
          const pris = new Set(gardes).size === 1 ? best : askReplacementChoice(caster.id, `${sourceName} : quel résultat choisir ? (l'autre sert à la suite)`, gardes.map((r, i) => ({ id: String(i), label: String(r) })), best);
          state.dieRoll = gardes[Number(pris)]!;
          state.otherDie = gardes.find((_, i) => i !== Number(pris)) ?? 0;
          log(g, null, `${caster.name} choisit ${state.dieRoll}.`);
        }
      } else {
        // 706.2 : le modificateur s'ajoute au résultat naturel.
        const natural = gardes[0]!;
        const bonus = effect.add !== undefined ? amountOf(effect.add) * (effect.moins ? -1 : 1) : 0;
        state.dieRoll = natural + bonus;
        log(g, null, `${caster.name} lance un d${effect.sides} : ${natural}${kept}${bonus ? ` + ${bonus} = ${state.dieRoll}` : ""}.`);
        state.diceResults = [state.dieRoll];
      }
      annoncerDes(g, caster, state.diceResults!, lance.naturels, effect.sides);
      break;
    }
    case "coinFlipDamage": {
      const won = flipCoin(g, caster.id, { label: `pour ${sourceName}` });
      if (!won) state.dealt += dealDamage(g, sourceName, { kind: "player", id: caster.id }, effect.amount, damageFrom);
      break;
    }
    case "damageCreaturesOf": {
      const t = targets[effect.target];
      if (!t || !legal[effect.target]) break;
      // Planeswalker ciblé : son contrôleur (dernière information connue s'il vient de quitter le champ de bataille, 608.2h).
      const victim = t.kind === "player" ? g.players[t.id] : g.players[g.cards[t.id]?.controllerId ?? ""];
      if (!victim) break;
      const n = amountOf(effect.amount);
      // Le groupe est fixé avant les blessures, infligées en même temps (120.2).
      const hit = victim.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!) && (!effect.filter || matchesPermanent(g, g.cards[id]!, effect.filter, caster.id)));
      for (const id of hit) {
        if (g.cards[id]?.zone === "battlefield") state.dealt += dealDamage(g, sourceName, { kind: "card", id }, n, damageFrom);
      }
      break;
    }
    case "loseLifeManaValue": {
      const t = targets[effect.target];
      const target = t?.kind === "card" ? g.cards[t.id] : undefined;
      const mv = target ? (g.cardData[target.cardId]?.manaValue ?? 0) : 0;
      if (mv > 0) changeLife(g, caster.id, -mv);
      break;
    }
    case "drawPerDamage": {
      // Grothama : chaque joueur pioche autant que les blessures faites à la source ce tour par ses sources (dernière information connue, 608.2h).
      const recues = self?.zone === "battlefield" ? (self.blessuresRecues?.turn === g.turn.number ? self.blessuresRecues.par : {}) : (self?.lastKnown?.blessuresRecues ?? {});
      for (const pid of [g.turn.activePlayerId, ...g.turnOrder.filter((x) => x !== g.turn.activePlayerId)]) {
        const p = g.players[pid]!;
        if (!p.hasConceded && (recues[pid] ?? 0) > 0) drawCards(g, p, recues[pid]!);
      }
      break;
    }
    case "fightGiver":
    case "fight":
    case "fightSelf": {
      const a = effect.type === "fightGiver" ? self : effect.type === "fightSelf" ? (effect.event ? (ability?.eventCardId ? g.cards[ability.eventCardId] : undefined) : effect.attached ? g.cards[(self?.zone === "battlefield" ? self.attachedTo : self?.lastKnown?.attachedTo) ?? ""] : self) : legal[effect.a] ? card(effect.a) : undefined;
      const b = effect.type === "fightGiver" ? g.cards[effect.donneur] : legal[effect.b] ? card(effect.b) : undefined;
      if (!a || !b || a.zone !== "battlefield" || b.zone !== "battlefield" || !isCreature(g, a) || !isCreature(g, b)) break;
      const pa = Math.max(0, creatureStats(g, a).power);
      const pb = Math.max(0, creatureStats(g, b).power);
      if ((effect.type === "fight" || effect.type === "fightGiver") && effect.may && askReplacementChoice(caster.id, `${sourceName} : faire se battre ${cardName(g, a)} et ${cardName(g, b)} ?`, [{ id: "yes", label: "Se battre" }, { id: "no", label: "Ne pas se battre" }], "yes") !== "yes") break;
      log(g, null, `${cardName(g, a)} et ${cardName(g, b)} se battent.`);
      (state.battus ??= []).push(a.instanceId, b.instanceId);
      for (const k of [a, b]) emit(g, { type: "action", action: "bat", playerId: k.controllerId, cardId: k.instanceId });
      // Les deux créatures s'infligent leurs blessures en même temps (701.12).
      creatureDamage(g, a, { kind: "card", id: b.instanceId }, pa);
      creatureDamage(g, b, { kind: "card", id: a.instanceId }, pb);
      break;
    }
    case "tokensFightDifferent": {
      // Ezuri's Predation : le lanceur associe chaque jeton créé à une créature différente du groupe ; chaque combat se joue ensuite (701.14).
      const tokens = state.lastObjects.map((id) => g.cards[id]).filter((x): x is CardInstance => !!x && x.zone === "battlefield" && isCreature(g, x));
      const tokenIds = new Set(tokens.map((t) => t.instanceId));
      let pool = allMatching(effect.filter).filter((c) => !tokenIds.has(c.instanceId) && isCreature(g, c));
      const pairs: [CardInstance, CardInstance][] = [];
      for (const t of tokens) {
        if (pool.length === 0) break;
        const pick = pool.length === 1 ? pool[0]!.instanceId : askReplacementChoice(caster.id, `${sourceName} : quelle créature ${cardName(g, t)} doit-il affronter ?`, pool.map((o) => ({ id: o.instanceId, cardId: o.instanceId, label: cardName(g, o) })), pool[0]!.instanceId);
        pairs.push([t, g.cards[pick]!]);
        pool = pool.filter((o) => o.instanceId !== pick);
      }
      for (const [a, b] of pairs) {
        if (a.zone !== "battlefield" || b.zone !== "battlefield") continue;
        V.lot++;
        log(g, null, `${cardName(g, a)} et ${cardName(g, b)} se battent.`);
        creatureDamage(g, a, { kind: "card", id: b.instanceId }, Math.max(0, creatureStats(g, a).power));
        creatureDamage(g, b, { kind: "card", id: a.instanceId }, Math.max(0, creatureStats(g, b).power));
      }
      break;
    }
    case "biteAll": {
      // Nova Flame : la créature ciblée inflige des blessures égales à sa force (après les marqueurs) à chaque autre créature.
      const a = legal[effect.source] ? card(effect.source) : undefined;
      if (!a || a.zone !== "battlefield" || !isCreature(g, a)) break;
      const power = Math.max(0, creatureStats(g, a).power);
      log(g, null, `${cardName(g, a)} inflige ${power} blessures à ${effect.noCreatures ? "chaque adversaire" : effect.opponents ? "chaque autre créature et chaque adversaire" : "chaque autre créature"}.`);
      // 120.3 : blessures simultanées aux créatures et aux joueurs.
      if (!effect.noCreatures) {
        for (const c of allMatching({ types: ["creature"], notTypes: [] })) {
          if (c.instanceId === a.instanceId) continue;
          creatureDamage(g, a, { kind: "card", id: c.instanceId }, power);
        }
      }
      if (effect.opponents) for (const foe of opponentsOf(g, caster.id)) creatureDamage(g, a, { kind: "player", id: foe.id }, power);
      break;
    }
    case "bite": {
      // La cible `b` peut être une créature, un planeswalker, une bataille ou un joueur (Flesh // Blood : « any target »).
      const a = legal[effect.a] ? card(effect.a) : undefined;
      if (!a || a.zone !== "battlefield" || !isCreature(g, a) || !legal[effect.b]) break;
      const bt = targets[effect.b]!;
      const b = bt.kind === "card" ? g.cards[bt.id] : undefined;
      if (bt.kind === "card" && (!b || b.zone !== "battlefield")) break;
      if (bt.kind === "player" && g.players[bt.id]?.hasConceded) break;
      const power = Math.max(0, creatureStats(g, a).power) * (effect.times ?? 1);
      const victimName = b ? cardName(g, b) : g.players[bt.id]!.name;
      // La ligne des blessures suit (« X inflige 2 blessures à Y ») : l'annonce ne sert que pour « deux fois sa force » ou une force nulle.
      if ((effect.times ?? 1) > 1 || power === 0) log(g, null, `${cardName(g, a)} inflige des blessures égales à ${effect.times === 2 ? "deux fois " : effect.times === 3 ? "trois fois " : ""}sa force (${power}) à ${victimName}.`);
      let toVictim = power;
      let excess = 0;
      // Ram Through : avec le piétinement, seules les blessures létales vont à la créature, le surplus à son contrôleur (120.4a).
      if (b && isCreature(g, b) && effect.trampleExcess && hasKeyword(g, a, "Trample") && power > 0) {
        const lethal = hasKeyword(g, a, "Deathtouch") ? (b.deathtouched ? 0 : 1) : Math.max(0, creatureStats(g, b).toughness - (b.damage ?? 0));
        toVictim = Math.min(power, lethal);
        excess = power - toVictim;
      }
      creatureDamage(g, a, bt, toVictim);
      if (b && excess > 0 && !g.players[b.controllerId]?.hasConceded) creatureDamage(g, a, { kind: "player", id: b.controllerId }, excess);
      break;
    }
    case "biteController": {
      const a = legal[effect.a] ? card(effect.a) : undefined;
      if (!a || a.zone !== "battlefield" || !isCreature(g, a) || g.players[a.controllerId]?.hasConceded) break;
      creatureDamage(g, a, { kind: "player", id: a.controllerId }, Math.max(0, creatureStats(g, a).power));
      break;
    }
    case "biteSelf": {
      if (effect.each) {
        // Living Inferno, Polukranos : chaque créature visée inflige ses blessures à la source, en même temps.
        const victim = ability ? g.cards[ability.sourceId] : self;
        if (!victim || victim.zone !== "battlefield") break;
        withDamageEvent(g, () => {
          for (const i of rangsDepuis(targets, effect.a)) {
            const a = legal[i] ? card(i) : undefined;
            if (!a || a.zone !== "battlefield" || !isCreature(g, a)) continue;
            const power = Math.max(0, creatureStats(g, a).power);
            if (power === 0) log(g, null, `${cardName(g, a)} inflige des blessures égales à sa force (0) à ${cardName(g, victim)}.`);
            creatureDamage(g, a, { kind: "card", id: victim.instanceId }, power);
          }
        });
        break;
      }
      const a = legal[effect.a] ? card(effect.a) : undefined;
      const victim = effect.toYou ? undefined : ability ? g.cards[ability.sourceId] : self;
      const stat = effect.stat ?? "power";
      if (!a || (stat !== "manaValue" && (a.zone !== "battlefield" || !isCreature(g, a)))) break;
      if (effect.toYou ? g.players[caster.id]?.hasConceded : !victim || victim.zone !== "battlefield") break;
      // La valeur de mana est celle du début de la résolution (dernière information connue si l'objet a été détruit, 608.2h).
      const power = stat === "manaValue" ? (c.debut.valeurs[effect.a] ?? 0) : Math.max(0, creatureStats(g, a)[stat]);
      const to: Target = effect.toYou ? { kind: "player", id: caster.id } : { kind: "card", id: victim!.instanceId };
      if (power === 0) log(g, null, `${cardName(g, a)} inflige des blessures égales à ${stat === "manaValue" ? "sa valeur de mana" : stat === "toughness" ? "son endurance" : "sa force"} (0) à ${effect.toYou ? caster.name : cardName(g, victim!)}.`);
      creatureDamage(g, a, to, power);
      break;
    }
    case "damageControllerOf": {
      // Word of Blasting : le contrôleur de la cible au début de la résolution (même si elle a été détruite entre-temps).
      const id = legal[effect.of] ? controllers[effect.of] : undefined;
      if (id && !g.players[id]?.hasConceded) state.dealt += dealDamage(g, sourceName, { kind: "player", id }, amountOf(effect.amount), damageFrom);
      break;
    }
    case "eachDealsDamage": {
      if (effect.to === "eventCreature") {
        const victimCard = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        // Les blessures de toutes les sources sont infligées en même temps (un seul événement).
        withDamageEvent(g, () => {
          for (const a of caster.zones.battlefield.map((id) => g.cards[id]!).filter((p) => matchesPermanent(g, p, { ...effect.filter, controller: "you" }, caster.id))) {
            if (!victimCard || victimCard.zone !== "battlefield") break;
            state.dealt += creatureDamage(g, a, { kind: "card", id: victimCard.instanceId }, effect.amount);
          }
        });
        break;
      }
      const victim = effect.to === "event" ? eventPlayer : player(effect.to);
      if (!victim || victim.hasConceded) break;
      withDamageEvent(g, () => {
        for (const a of caster.zones.battlefield.map((id) => g.cards[id]!).filter((p) => matchesPermanent(g, p, { ...effect.filter, controller: "you" }, caster.id))) {
          state.dealt += creatureDamage(g, a, { kind: "player", id: victim.id }, effect.amount);
        }
      });
      break;
    }
    case "reflectPrevented": {
      // Comeuppance : `eventCardId` = l'objet source des blessures prévenues, `eventPlayerId` = son contrôleur.
      const obj = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      const n = eventAmount;
      if (n <= 0) break;
      if (obj && obj.zone === "battlefield" && isCreature(g, obj)) {
        if (effect.toCreature) state.dealt += dealDamage(g, sourceName, { kind: "card", id: obj.instanceId }, n, damageFrom);
      } else if (effect.toController && eventPlayer && !eventPlayer.hasConceded) state.dealt += dealDamage(g, sourceName, { kind: "player", id: eventPlayer.id }, n, damageFrom);
      break;
    }
    case "damageEachCreatureToController": {
      const n = amountOf(effect.amount);
      for (const c of allMatching({ types: ["creature"], notTypes: [] })) {
        if (c.zone !== "battlefield" || g.players[c.controllerId]?.hasConceded) continue;
        const from = { ...damageFrom, controllerId: c.controllerId, spell: false, sourceId: c.instanceId, colors: colorsOf(g, c) };
        state.dealt += dealDamage(g, cardName(g, c), { kind: "player", id: c.controllerId }, n, from);
      }
      break;
    }
    case "damageSelf": {
      // Repentance : la créature est la source de blessures égales à sa force, infligées à elle-même (120.3 : contact mortel, lien de vie).
      const list: CardInstance[] = [];
      if (effect.self !== undefined) {
        const n = Math.max(0, amountOf(effect.self));
        if (!self || self.zone !== "battlefield" || n <= 0) break;
        log(g, null, `${cardName(g, self)} s'inflige ${plural(n, "blessure", "blessures")}.`);
        creatureDamage(g, self, { kind: "card", id: self.instanceId }, n);
        break;
      }
      if (effect.each) list.push(...allMatching(effect.each));
      else if (effect.target !== undefined && legal[effect.target]) {
        const t = targets[effect.target]!;
        const c = t.kind === "card" ? g.cards[t.id] : undefined;
        if (c) list.push(c);
      }
      const hits = list.filter((c) => c.zone === "battlefield" && isCreature(g, c)).map((c) => ({ c, n: Math.max(0, creatureStats(g, c).power) * (effect.fois ?? 1) }));
      for (const { c, n } of hits) {
        log(g, null, `${cardName(g, c)} s'inflige des blessures égales à ${effect.fois ? `${effect.fois} fois ` : ""}sa force (${n}).`);
        creatureDamage(g, c, { kind: "card", id: c.instanceId }, n);
      }
      break;
    }
    case "otherChosenLoses": {
      const chosen = self?.chosenPlayers ?? [];
      const other = chosen.find((id) => id !== ability?.eventPlayerId);
      if (other && eventAmount > 0 && g.players[other] && !g.players[other]!.hasConceded) {
        // `changeLife` journalise déjà la perte (« X perd N PV (vie) ») : pas de seconde ligne.
        changeLife(g, other, -eventAmount);
      }
      break;
    }
    case "winIfLibraryAtMost": {
      // Thassa's Oracle : X (la dévotion, relue à la résolution) au moins égal au nombre de cartes de sa bibliothèque.
      const x = amountOf(effect.amount);
      if (x < caster.zones.library.length) break;
      const losers = gameLosers(g, opponentsOf(g, caster.id), caster);
      if (losers.length === 0) break;
      for (const p of losers) p.lostReason = `${caster.name} gagne avec ${sourceName}`;
      logGameEnd(g, `${caster.name} gagne la partie grâce à ${sourceName} (X = ${x}, ${plural(caster.zones.library.length, "carte")} dans sa bibliothèque) !`);
      leaveGame(g, losers);
      break;
    }
    case "winIf": {
      const ok =
        effect.always ||
        (effect.life !== undefined && caster.life >= effect.life) ||
        (effect.handExactly !== undefined && caster.zones.hand.length === effect.handExactly);
      if (!ok) break;
      const losers = gameLosers(g, opponentsOf(g, caster.id), caster);
      if (losers.length === 0) break;
      for (const p of losers) p.lostReason = `${caster.name} gagne avec ${sourceName}`;
      logGameEnd(g, `${caster.name} gagne la partie grâce à ${sourceName} !`);
      leaveGame(g, losers);
      break;
    }
    case "playersTurnShield": {
      const players = g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded);
      for (const p of players) {
        if (effect.hexproof) p.hexproofTurn = g.turn.number;
        if (effect.cantLoseLife) p.cantLoseLifeTurn = g.turn.number;
        if (effect.cantLoseGame) p.cantLoseGameTurn = g.turn.number;
        if (effect.cantWinGame) p.cantWinGameTurn = g.turn.number;
      }
      const what = [effect.hexproof ? "ont la défense talismanique" : "", effect.cantLoseLife ? "ne peuvent pas perdre de PV" : "", effect.cantLoseGame ? "ne peuvent pas perdre la partie" : "", effect.cantWinGame ? "ne peuvent pas la gagner" : ""].filter(Boolean).join(", ");
      log(g, null, `Jusqu'à la fin du tour, les joueurs ${what} (${sourceName}).`);
      break;
    }
    case "loseGame": {
      const quiPerd = effect.who ? whoOf(effect.who) : [caster];
      if (quiPerd.length === 0) break;
      const losers = gameLosers(g, quiPerd.flatMap((who) => (g.settings.sharedTeamLife ? lifeSharers(g, who.id) : [who]))).filter((p) => !defaiteEstRemplacee(g, p));
      if (losers.length === 0) break;
      for (const p of losers) p.lostReason = sourceName;
      log(g, null, `${names(losers)} perd la partie (${sourceName}).`);
      leaveGame(g, losers);
      break;
    }
    case "opponentsLoseUnlessControl": {
      const candidates = opponentsOf(g, caster.id).filter((p) => !p.zones.battlefield.some((id) => matchesPermanent(g, g.cards[id]!, { ...effect.filter, controller: "you" }, p.id)));
      const losers = gameLosers(g, candidates);
      for (const p of losers) p.lostReason = sourceName;
      if (losers.length > 0) {
        log(g, null, `${names(losers)} perd la partie (${sourceName}).`);
        leaveGame(g, losers);
      }
      break;
    }
    case "targetLoses": {
      const losers = gameLosers(g, whoOf({ target: effect.target }));
      for (const p of losers) p.lostReason = `${sourceName} (${caster.name})`;
      if (losers.length > 0) {
        log(g, null, `${names(losers)} perd la partie (${sourceName}).`);
        leaveGame(g, losers);
      }
      break;
    }
    default:
      return false;
  }
  return true;
}
