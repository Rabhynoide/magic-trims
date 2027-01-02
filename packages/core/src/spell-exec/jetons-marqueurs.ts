import { contreParExil } from "./manquantes-o1.js";
import { joueurDeLEvenement } from "../joueur-evenement.js";
import { sourceContree } from "./de-cette-facon.js";
import { actionsRemplacees, executerRemplacement } from "../remplacements-actifs.js";
import { tapCard } from "../reducer-permanents.js";
import { V } from "../reducer-variables.js";
import { editCard, editCardOf, liveCard } from "../etat-copie.js";
import { blockedBy, blockersOf, formerlyBlockedBy, creatureStats, isCreature } from "../combat.js";
import { counterLabel, playerCounterAmount } from "../counters.js";
import { depuis, rangsDepuis, type Effect, matchesPermanent, parseToken, remplacerCible } from "../effects.js";
import { addContinuousEffect } from "../layers.js";
import { lifeSharers } from "../modes.js";
import { premierDuTour } from "../reducer-instances.js";
import { changeLife, PROLIFERATE_PLAYER, addCounters, playerCounterCount, addRevealed, announceReveal, eachCounterKey, sacrificeOrder, pairedPartner, counterTweakOptions, removeCounters, timeTravelObjects, timeTravelRemoveKey, cardName, createLandTokens, createNamedTokens, createIncubators, createRoleTokens, currentTypeLine, drawCards, dealDamage, distributeKey, actingPermanent, discardCard, discardCards, emit, givePoison, grantCitysBlessing, log, moveCardTo, newInstance, opponentsOf, plural, sacrificePermanent, retargetSlotsToSelf } from "../reducer.js";
import { capacitesIncontrables, cantBeCountered, countersForbiddenOn, hasSuspend, isSuspended, playersCantGetCounters, proliferateCount } from "../statics.js";
import { askReplacementChoice } from "../replacement.js";
import { apnapRank } from "../reducer-effets.js";
import type { PermanentFilter } from "../effects-types.js";
import type { CardInstance, CardInstanceId, PlayerState } from "../types.js";
import { choisirFletrie } from "../reducer-mots-cles-cout.js";
import type { EffectContext } from "./context.js";

/** Jetons, emblèmes, marqueurs et prolifération. Retourne faux si l'effet n'est pas de cette famille. */
export function applyJetonsMarqueursEffect(c: EffectContext, effect: Effect): boolean {
  const contexte = c;
  const { g, source, effects, targets, legal, caster, ability, sourceName, damageFrom, state, amountOf, self, whoOf, card, makeTokens, allMatching, noteObject, destroy } = c;
  /** Les permanents d'un « each … explores / connives » : ceux du filtre, ou toutes les cibles encore légales. */
  const ceuxQuiAgissent = (on: "self" | "event" | { target: number; each?: boolean } | { all: PermanentFilter }): (CardInstanceId | undefined)[] =>
    typeof on === "object" && "all" in on ? allMatching(on.all).map((c) => c.instanceId)
      : typeof on === "object" && on.each ? rangsDepuis(targets, on.target).flatMap((i) => (legal[i] ? [card(i)?.instanceId] : [])).filter(Boolean)
      : [actingPermanent(g, source, on, targets, legal)?.instanceId].filter(Boolean);
  /**
   * 701.44d, 701.50c : plusieurs permanents explorent ou connivent l'un après l'autre : le premier joueur dans l'ordre APNAP qui en contrôle
   * encore (ou en contrôlait en dernier) choisit le suivant. Un permanent parti le fait quand même, avec sa dernière information connue.
   */
  const chacunSonTour = (ids: (CardInstanceId | undefined)[], question: string, agit: (who: CardInstance | undefined, controller: PlayerState) => void): void => {
    const controllerOf = (id: CardInstanceId | undefined) => {
      const c = id ? g.cards[id] : undefined;
      return c?.zone === "battlefield" ? c.controllerId : caster.id;
    };
    const remaining = [...ids];
    while (remaining.length > 0) {
      const chooser = remaining.map(controllerOf).sort((a, b) => apnapRank(g, a) - apnapRank(g, b))[0]!;
      const mine = remaining.map((id, i) => ({ id, i })).filter(({ id }) => controllerOf(id) === chooser);
      const labelOf = (id: CardInstanceId | undefined) => (id && g.cards[id] ? cardName(g, g.cards[id]!) : "une créature");
      const pickAt = mine.length === 1 || mine.every(({ id }) => id === mine[0]!.id)
        ? mine[0]!.i
        : Number(askReplacementChoice(chooser, question, mine.map(({ id, i }) => ({ id: String(i), label: labelOf(id) })), String(mine[0]!.i)));
      const id = remaining.splice(pickAt, 1)[0];
      agit(id ? g.cards[id] : undefined, g.players[controllerOf(id)]!);
    }
  };
  switch (effect.type) {
    case "removeCountersAmong": {
      // Overseer of Vault 76 : les marqueurs peuvent venir de plusieurs permanents ; le joueur choisit chacun (rien sans assez de marqueurs).
      const holders = () => caster.zones.battlefield.map((id) => g.cards[id]!).filter((c) => (c.counters[effect.kind] ?? 0) > 0);
      const total = holders().reduce((n, c) => n + (c.counters[effect.kind] ?? 0), 0);
      if (total < effect.count) break;
      if (effect.optional && askReplacementChoice(caster.id, `${sourceName} : retirer ${effect.count} marqueurs ${effect.kind} parmi tes permanents ?`, [{ id: "yes", label: "Retirer" }, { id: "no", label: "Ne pas retirer" }], "yes") !== "yes") break;
      for (let i = 0; i < effect.count; i++) {
        const options = holders().map((c) => ({ id: c.instanceId, label: `${cardName(g, c)} (${c.counters[effect.kind]})` }));
        const pick = options.length === 1 ? options[0]!.id : askReplacementChoice(caster.id, `${sourceName} : marqueur ${effect.kind} à retirer (${i + 1}/${effect.count})`, options, options[0]!.id);
        removeCounters(g, g.cards[pick]!, effect.kind, 1);
      }
      log(g, null, `${caster.name} retire ${effect.count} marqueurs ${effect.kind} de ses permanents (${sourceName}).`);
      state.paid = true;
      break;
    }
    case "eachPutCounter": {
      const index = effects.indexOf(effect);
      const eventPlayer = g.players[joueurDeLEvenement(g, source, effects) ?? ""];
      for (const { player: p, seat } of sacrificeOrder(g, effect.who, caster, eventPlayer, targets, legal, source)) {
        const chosen = (source.choices?.[eachCounterKey(index, seat)] ?? []).map((id) => g.cards[id]).filter((x): x is CardInstance => !!x && x.zone === "battlefield" && x.controllerId === p.id && isCreature(g, x));
        for (const x of chosen) {
          if (addCounters(g, x, effect.kind, effect.count) > 0) {
            (state.counteredThisWay ??= []).push({ id: x.instanceId, kind: effect.kind, by: p.id });
            log(g, null, `${p.name} met ${plural(effect.count, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`)} sur ${cardName(g, liveCard(g, x))}.`);
          }
        }
        if (chosen.length === 0 && effect.optional) log(g, null, `${p.name} ne met pas de marqueur.`);
        if (effect.sacrificeRest) {
          const keep = new Set(chosen.map((x) => x.instanceId));
          const doomed = p.zones.battlefield.map((id) => g.cards[id]!).filter((x) => isCreature(g, x) && !keep.has(x.instanceId));
          const partis = doomed.filter((x) => sacrificePermanent(g, x));
          if (partis.length > 0) log(g, null, `${p.name} sacrifie ${partis.map((x) => cardName(g, liveCard(g, x))).join(", ")}.`);
        }
      }
      return true;
    }
    case "banAttackThisWay": {
      // « If a player does » : chaque joueur qui a mis des marqueurs ; jusqu'au prochain tour du contrôleur (levé à son étape de dégagement).
      const players = effect.fromDrew
        ? [...new Set(state.drewThisWay ?? [])].filter((p) => opponentsOf(g, caster.id).some((o) => o.id === p))
        : [...new Set((state.counteredThisWay ?? []).map((r) => r.by).filter((p): p is string => !!p))];
      for (const pid of players) {
        (g.attackBans ??= []).push({ attacker: pid, protectedId: caster.id, source: sourceName });
        log(g, null, `${sourceName} : les créatures de ${g.players[pid]!.name} ne peuvent pas attaquer ${caster.name} ni ses planeswalkers jusqu'à son prochain tour.`);
      }
      return true;
    }
    case "cantAttackYouWhileCounter": {
      const list = (state.counteredThisWay ?? []).filter((r) => r.kind === effect.kind).map((r) => g.cards[r.id]).filter((x): x is CardInstance => !!x && x.zone === "battlefield");
      for (const x of list) {
        x.bondedTo = [...(x.bondedTo ?? []), { player: caster.id, counter: effect.kind, ...(effect.goaded ? { goaded: true, by: caster.id } : {}), ...(effect.cantBlockYours ? { cantBlockYours: true } : {}) }];
        log(g, null, `${cardName(g, x)} ne peut pas attaquer ${caster.name} tant qu'elle a un marqueur ${counterLabel(effect.kind)}.`);
      }
      return true;
    }
    case "emblem": {
      const dataId = `emblem-${sourceName}-${effect.text.length}`;
      g.cardData[dataId] ??= {
        id: dataId,
        oracleId: dataId,
        name: `Emblème de ${sourceName}`,
        manaCost: "",
        manaValue: 0,
        typeLine: "Emblem",
        oracleText: effect.text,
        colors: [],
        colorIdentity: [],
        keywords: [],
        commanderLegality: "legal",
        set: "emb",
        collectorNumber: "0",
      };
      if (effect.ceTour || (effect.duration && effect.duration !== "forever")) g.cardData[dataId] = { ...g.cardData[dataId]!, name: `Effet de ${sourceName}` };
      for (const owner of effect.who ? whoOf(effect.who, "seat") : [caster]) {
        const emblem = newInstance(g, dataId, owner.id, "command");
        owner.zones.command.push(emblem.instanceId);
        emblem.revealedTo = [...g.turnOrder];
        // Oko, Shadowmoor Scion : « Choose a creature type. You get an emblem with "Creatures you control of the chosen type …" ».
        if (source.chosenType && /\bchosen type\b/i.test(effect.text)) emblem.chosenType = source.chosenType;
        if (self?.zone === "battlefield" && /~/.test(effect.text)) emblem.regleDe = { id: self.instanceId, moves: self.moves ?? 0 };
        // Capacité retardée à durée (603.7) : elle disparaît au début du prochain tour du lanceur.
        if (effect.ceTour) {
          emblem.expireFinDe = { playerId: g.turn.activePlayerId, apres: g.turn.number - 1 };
          log(g, null, `Ce tour : « ${effect.text} » (${sourceName}).`);
        } else if (effect.duration === "untilYourNextTurn") {
          emblem.expiresTurnOf = caster.id;
          log(g, null, `Jusqu'au prochain tour de ${caster.name} : « ${effect.text} » (${sourceName}).`);
        } else if (effect.duration === "untilEndOfYourNextTurn") {
          emblem.expireFinDe = { playerId: caster.id, apres: g.turn.number };
          log(g, null, `Jusqu'à la fin du prochain tour de ${caster.name} : « ${effect.text} » (${sourceName}).`);
        } else log(g, null, `${owner.name} obtient un emblème : « ${effect.text} »`);
      }
      break;
    }
    case "namedToken": {
      // Les quantités sont lues pour tous les joueurs avant de créer le moindre jeton.
      for (const { owner, n } of (effect.who ? whoOf(effect.who) : [caster]).map((o) => ({ owner: o, n: Math.max(amountOf(effect.count, o), effect.atLeast ?? 0) }))) {
        const names = [effect.name, ...(effect.orName ? [effect.orName] : []), ...(effect.orNames ?? [])];
        const name = names.length > 1 ? askReplacementChoice(owner.id, `${sourceName} : quel jeton créer ?`, names.map((n) => ({ id: n, label: `Jeton ${n}` })), names[names.length - 1]!) : effect.name;
        createNamedTokens(g, owner, name, effect.siSacrifiee && ((ability?.sacrificedStats ?? state.sacrificedStats)?.toughness ?? 0) >= effect.siSacrifiee.endurance ? effect.siSacrifiee.nombre : n, effect.tapped);
      }
      break;
    }
    case "roleToken": {
      // Rôles (111.10j-r) : le jeton Aura arrive attaché à la créature ; la règle 303.7a (un seul Rôle par contrôleur et par hôte) est une action basée sur l'état.
      const hosts: CardInstance[] =
        effect.host === "it"
          ? [g.cards[ability?.eventCardId ?? ""]?.zone === "battlefield" ? g.cards[ability!.eventCardId!]! : g.cards[ability?.sourceId ?? source.instanceId]].filter((h): h is CardInstance => !!h)
          : "target" in effect.host
            ? [legal[effect.host.target] ? card(effect.host.target) : undefined].filter((h): h is CardInstance => !!h)
            : allMatching(effect.host.each);
      for (const host of hosts) {
        if (host.zone !== "battlefield" || !isCreature(g, host)) continue;
        createRoleTokens(g, caster, effect.role, host, effect.custom);
      }
      break;
    }
    case "shieldCounter": {
      const [id] = source.choices?.[effects.indexOf(effect)] ?? [];
      let c = id ? g.cards[id] : undefined;
      if (!c || c.zone !== "battlefield") break;
      c = editCardOf(g, c);
      c.counters.shield = (c.counters.shield ?? 0) + 1;
      log(g, null, `${cardName(g, c)} reçoit un marqueur bouclier.`);
      break;
    }
    case "customArtifactToken": {
      const avant = new Set(caster.zones.battlefield);
      createNamedTokens(g, caster, effect.name.replace(/~/g, sourceName.split(",")[0]!), Math.max(0, amountOf(effect.count)), !!effect.tapped, { oracleText: effect.text, ...(effect.snow ? { snow: true } : {}), ...(effect.legendary ? { legendary: true } : {}), ...(effect.subtype ? { subtype: effect.subtype } : {}), ...(effect.color ? { color: effect.color } : {}) });
      state.jetonsNommes = caster.zones.battlefield.filter((id) => !avant.has(id));
      break;
    }
    case "distributeAmong": {
      // Blessing of Frost : chaque marqueur est attribué, un par un, à l'un des permanents du filtre (choix du contrôleur, `distributeKey`).
      const n = Math.max(0, Math.min(99, amountOf(effect.amount)));
      const options = caster.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, caster.id));
      if (n <= 0 || options.length === 0) break;
      const given = new Map<CardInstanceId, number>();
      for (let j = 0; j < n; j++) {
        const pick = source.choices?.[distributeKey(effects.indexOf(effect), j)]?.[0] ?? options[0]!;
        const target = options.includes(pick) ? pick : options[0]!;
        given.set(target, (given.get(target) ?? 0) + 1);
      }
      const parts: string[] = [];
      for (const [id, k] of given) {
        const c = g.cards[id]!;
        if (addCounters(g, c, effect.kind, k) === 0) continue;
        parts.push(`${cardName(g, liveCard(g, c))} (${k})`);
      }
      log(g, null, `${plural(n, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`)} répartis : ${parts.join(", ")}.`);
      break;
    }
    case "distributeCounters": {
      // Numa : X marqueurs répartis entre les cibles choisies (au moins un chacune, règle 601.2d) ;
      // chaque marqueur en plus est attribué par le contrôleur (`distributeKey`).
      const n = source.xValue ?? 0;
      const chosen = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => g.cards[id]?.zone === "battlefield");
      if (n <= 0 || chosen.length === 0) break;
      const given = new Map<CardInstanceId, number>(chosen.map((id) => [id, 1]));
      for (let j = 0; j < n - chosen.length; j++) {
        const pick = source.choices?.[distributeKey(effects.indexOf(effect), j)]?.[0] ?? chosen[0]!;
        given.set(pick, (given.get(pick) ?? 0) + 1);
      }
      const parts: string[] = [];
      for (const [id, k] of given) {
        const c = g.cards[id]!;
        if (addCounters(g, c, effect.kind, k) === 0) continue;
        parts.push(`${cardName(g, liveCard(g, c))} (${k})`);
      }
      log(g, null, `${plural(n, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`)} répartis : ${parts.join(", ")}.`);
      break;
    }
    case "eachPlayerTokenExiledPower": {
      // 101.4 : chaque joueur, dans l'ordre du tour à partir du joueur actif, crée son jeton puis y met ses marqueurs.
      const at = g.turnOrder.indexOf(g.turn.activePlayerId);
      const order = [...g.turnOrder.slice(at), ...g.turnOrder.slice(0, at)].map((id) => g.players[id]!).filter((p) => !p.hasConceded);
      for (const p of order) {
        const before = new Set(p.zones.battlefield);
        makeTokens(effect.token, [p], 1, false);
        const n = state.exiledPower?.[p.id] ?? 0;
        for (const id of p.zones.battlefield.filter((id) => !before.has(id))) {
          const put = n > 0 ? addCounters(g, g.cards[id]!, effect.kind, n) : 0;
          if (put > 0) log(g, null, `${cardName(g, g.cards[id]!)} de ${p.name} reçoit ${plural(put, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`)}.`);
        }
      }
      break;
    }
    case "moveCounter": {
      const a = card(effect.from);
      const b = card(effect.to);
      if (!a || !b || a.zone !== "battlefield" || b.zone !== "battlefield" || a.instanceId === b.instanceId) break;
      const kinds = Object.keys(a.counters).filter((k) => (a.counters[k] ?? 0) > 0 && (!effect.kind || k === effect.kind));
      if (kinds.length === 0) break;
      const kind = kinds.length === 1 ? kinds[0]! : askReplacementChoice(caster.id, `${sourceName} : quel marqueur déplacer de ${cardName(g, a)} ?`, kinds.map((k) => ({ id: k, label: `Marqueur ${counterLabel(k)}` })), kinds[0]!);
      const n = removeCounters(g, a, kind, 1);
      const put = n > 0 ? addCounters(g, b, kind, n) : 0;
      if (n > 0) log(g, null, `Un marqueur ${counterLabel(kind)} passe de ${cardName(g, a)} sur ${cardName(g, b)}${put !== n ? " (non posé)" : ""}.`);
      break;
    }
    case "moveAllCounters": {
      const a = effect.from < 0 ? self : card(effect.from);
      const b = card(effect.to);
      if (!a || !b || a.zone !== "battlefield" || b.zone !== "battlefield" || a.instanceId === b.instanceId) break;
      const parts: string[] = [];
      for (const k of Object.keys(a.counters).filter((k) => (a.counters[k] ?? 0) > 0)) {
        const n = removeCounters(g, a, k, a.counters[k] ?? 0);
        const put = n > 0 ? addCounters(g, b, k, n) : 0;
        if (n > 0) parts.push(`${n} ${counterLabel(k)}${put !== n ? ` (${put} mis)` : ""}`);
      }
      if (parts.length > 0) log(g, null, `Les marqueurs de ${cardName(g, a)} passent sur ${cardName(g, b)} : ${parts.join(", ")}.`);
      break;
    }
    case "removeCounterTarget": {
      const t = card(effect.target);
      if (!t || t.zone !== "battlefield") break;
      let left = effect.count;
      let removed = 0;
      // Une sorte à la fois : celle de la phrase, sinon au choix du contrôleur (122.1).
      while (left > 0) {
        const kinds = effect.kind ? [effect.kind].filter((k) => (t.counters[k] ?? 0) > 0) : Object.keys(t.counters).filter((k) => (t.counters[k] ?? 0) > 0);
        if (kinds.length === 0) break;
        const kind = kinds.length === 1 ? kinds[0]! : askReplacementChoice(caster.id, `${sourceName} : retirer un marqueur de ${cardName(g, t)} (quelle sorte ?)`, kinds.map((k) => ({ id: k, label: counterLabel(k) })), kinds[0]!);
        const n = removeCounters(g, t, kind, 1);
        if (n === 0) break;
        removed += n;
        left -= n;
      }
      if (removed > 0) log(g, null, `${cardName(g, t)} perd ${plural(removed, "marqueur", "marqueurs")}.`);
      break;
    }
    case "removeAllCounters": {
      const t = card(effect.target);
      let n = 0;
      if (t && t.zone === "battlefield") for (const k of Object.keys(t.counters).filter((k) => (t.counters[k] ?? 0) > 0)) n += removeCounters(g, t, k, t.counters[k] ?? 0);
      state.countersRemoved = n;
      if (t && n > 0) log(g, null, `${cardName(g, t)} perd ${plural(n, "marqueur", "marqueurs")}.`);
      break;
    }
    case "counterChosen": {
      const picked = (source.choices?.[effects.indexOf(effect)] ?? []).map((id) => g.cards[id]).find((x) => x?.zone === "battlefield");
      if (!picked) break;
      const put = addCounters(g, picked, effect.kind, effect.count);
      if (put > 0) log(g, null, `${cardName(g, liveCard(g, picked))} reçoit ${plural(put, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`)}.`);
      break;
    }
    case "countersDivided": {
      // Comme `damageDivided` : chaque emplacement valide vaut un marqueur ; ceux d'un même objet s'additionnent ; le reste va à la première cible (601.2d).
      const total = !ability && typeof effect.amount === "object" && source.nombreAuLancement !== undefined ? source.nombreAuLancement : amountOf(effect.amount);
      let left = total;
      const shares = new Map<string, number>();
      for (const i of rangsDepuis(targets, effect.from)) {
        if (left <= 0) break;
        const t = targets[i];
        if (!legal[i] || t?.kind !== "card") continue;
        shares.set(t.id, (shares.get(t.id) ?? 0) + 1);
        left--;
      }
      const unchosen = Math.max(0, total - rangsDepuis(targets, effect.from).length);
      const first = targets[effect.from];
      if (unchosen > 0 && first?.kind === "card" && legal[effect.from]) shares.set(first.id, (shares.get(first.id) ?? 0) + unchosen);
      const parts: string[] = [];
      for (const [id, n] of shares) {
        const c = g.cards[id];
        if (!c || c.zone !== "battlefield") continue;
        const put = addCounters(g, c, effect.kind, n);
        if (put > 0) parts.push(`${cardName(g, liveCard(g, c))} (${put})`);
      }
      if (parts.length > 0) log(g, null, `Marqueurs ${counterLabel(effect.kind)} répartis : ${parts.join(", ")}.`);
      break;
    }
    case "removeCountersKeepGain": {
      // Lily Bowen : retire tous les marqueurs sauf `keep`, puis gagne `gain` PV par marqueur retiré.
      if (!self || self.zone !== "battlefield") break;
      const removed = removeCounters(g, self, effect.kind, Math.max(0, (self.counters[effect.kind] ?? 0) - effect.keep));
      if (removed > 0) {
        log(g, null, `${cardName(g, self)} perd ${plural(removed, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`)}.`);
        changeLife(g, caster.id, removed * effect.gain);
      }
      break;
    }
    case "doubleCounters": {
      // 701.10e : doubler, c'est donner autant de marqueurs qu'il y en a déjà (remplacements et déclencheurs « counters are put » compris).
      // The Thing : chaque sorte de marqueur sur les permanents visés (autant de cibles que voulu) ; Tanazir Quandrix : une cible, une sorte.
      const hosts: CardInstance[] = [];
      if (effect.each) hosts.push(...allMatching(effect.each));
      else if (effect.target === undefined) {
        const c = effect.on === "self" ? self : ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        if (c) hosts.push(c);
      } else
        for (const [i, tgt] of targets.entries()) {
          if (!depuis(targets, i, effect.target) || (effect.single && i !== effect.target) || !legal[i] || tgt.kind !== "card") continue;
          const c = g.cards[tgt.id];
          if (c) hosts.push(c);
        }
      for (const c of hosts) {
        if (c.zone !== "battlefield" || countersForbiddenOn(g, c)) continue;
        const kinds = Object.keys(c.counters).filter((k) => (c.counters[k] ?? 0) > 0 && (!effect.kind || k === effect.kind));
        const parts: string[] = [];
        for (const k of kinds) {
          const put = addCounters(g, c, k, c.counters[k] ?? 0);
          if (put > 0) parts.push(`+${put} ${counterLabel(k)}`);
        }
        if (parts.length > 0) log(g, null, `${caster.name} double les marqueurs de ${cardName(g, liveCard(g, c))} (${parts.join(", ")}).`);
      }
      break;
    }
    case "poison": {
      for (const p of whoOf(effect.who)) givePoison(g, p.id, effect.jusqua !== undefined ? Math.max(0, effect.jusqua - (p.poison ?? 0)) : amountOf(effect.count));
      break;
    }
    case "counterTweak": {
      const t = card(effect.target);
      const picked = (source.choices?.[effects.indexOf(effect)] ?? [])[0];
      if (!t || !picked || (t.zone !== "battlefield" && t.zone !== "exile")) break;
      const kinds = Object.keys(t.counters).filter((k) => (t.counters[k] ?? 0) > 0);
      const at = counterTweakOptions(kinds).indexOf(picked);
      if (at < 0) break;
      const kind = kinds[Math.floor(at / 2)]!;
      if (at % 2 === 0) {
        removeCounters(g, t, kind, 1);
        log(g, null, `${cardName(g, t)} perd un marqueur ${counterLabel(kind)}.`);
      } else if (addCounters(g, t, kind, 1) > 0) log(g, null, `${cardName(g, t)} reçoit un marqueur ${counterLabel(kind)} de plus.`);
      break;
    }
    case "removeTimeSuspended": {
      const picked = (source.choices?.[effects.indexOf(effect)] ?? [])[0];
      const t = picked ? g.cards[picked] : undefined;
      if (!t || !isSuspended(g, t)) break;
      const n = removeCounters(g, t, "time", amountOf(effect.amount));
      log(g, null, `${cardName(g, t)} perd ${plural(n, "marqueur de temps", "marqueurs de temps")}.`);
      break;
    }
    case "timeCountersExiled": {
      // Ecstatic Beauty, The Parting of the Ways : les cartes exilées par l'effet précédent.
      const names: string[] = [];
      for (const id of state.exiledThisWay) {
        const ex = g.cards[id];
        if (!ex || ex.zone !== "exile") continue;
        const data = g.cardData[ex.cardId];
        if (effect.nonland && /\bLand\b/.test(data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "")) continue;
        if (effect.onlySuspend && !hasSuspend(g, ex)) continue;
        const n = effect.count === "mv" ? (data?.manaValue ?? 0) : effect.count;
        addCounters(g, ex, "time", n);
        if (effect.gainSuspend && !hasSuspend(g, ex)) ex.gainsSuspend = true;
        names.push(`${cardName(g, ex)} (${n})`);
      }
      if (names.length > 0) log(g, null, `Marqueurs de temps : ${names.join(", ")}${effect.gainSuspend ? " ; les cartes sans suspension la gagnent" : ""}.`);
      break;
    }
    case "exileFromHandTime": {
      // La carte choisie part en exil avec autant de marqueurs de temps que sa valeur de mana (et gagne la suspension si demandé).
      const chosen = (source.choices?.[effects.indexOf(effect)] ?? [])[0];
      const c0 = chosen ? g.cards[chosen] : undefined;
      if (!c0 || c0.zone !== "hand") break;
      const n = g.cardData[c0.cardId]?.manaValue ?? 0;
      const ex = moveCardTo(g, c0.instanceId, "exile", "top");
      addCounters(g, ex, "time", n);
      if (effect.gainSuspend && !hasSuspend(g, ex)) ex.gainsSuspend = true;
      log(g, null, `${g.players[ex.ownerId]!.name} exile ${cardName(g, ex)} de sa main avec ${plural(n, "marqueur de temps", "marqueurs de temps")}${ex.gainsSuspend ? " (elle gagne la suspension)" : ""}.`);
      break;
    }
    case "soulbondPair": {
      const chosen = (source.choices?.[effects.indexOf(effect)] ?? [])[0];
      const src = ability ? g.cards[ability.sourceId] : undefined;
      let other = chosen ? g.cards[chosen] : undefined;
      if (!src || !other || src.zone !== "battlefield" || other.zone !== "battlefield" || pairedPartner(g, src) || pairedPartner(g, other) || src.controllerId !== caster.id || other.controllerId !== caster.id) break;
      src.pairedWith = other.instanceId;
      other = editCardOf(g, other);
      other.pairedWith = src.instanceId;
      log(g, null, `${cardName(g, src)} et ${cardName(g, other)} sont appariées (âme liée).`);
      break;
    }
    case "timeTravel": {
      // 701.56a : un marqueur de temps de plus ou de moins sur chaque objet choisi (qui doit encore en avoir un).
      const index = effects.indexOf(effect);
      const eligible = new Set(timeTravelObjects(g, caster.id));
      const added: string[] = [];
      const removed: string[] = [];
      for (const id of source.choices?.[index] ?? []) {
        const c = g.cards[id];
        if (!c || !eligible.has(id)) continue;
        if (addCounters(g, c, "time", 1) > 0) added.push(cardName(g, liveCard(g, c)));
      }
      for (const id of source.choices?.[timeTravelRemoveKey(index)] ?? []) {
        const c = g.cards[id];
        if (!c || !eligible.has(id) || (source.choices?.[index] ?? []).includes(id)) continue;
        if (removeCounters(g, c, "time", 1) > 0) removed.push(cardName(g, liveCard(g, c)));
      }
      log(g, null, `${caster.name} voyage dans le temps${added.length ? ` : un marqueur de temps de plus sur ${added.join(", ")}` : ""}${removed.length ? `${added.length ? ", " : " : "}un de moins sur ${removed.join(", ")}` : ""}${added.length + removed.length === 0 ? " (rien ne change)" : ""}.`);
      break;
    }
    case "proliferate": {
      // Prolifération (701.27) : chaque permanent ou joueur choisi qui a des marqueurs en reçoit un de plus de chaque type.
      const at = effects.indexOf(effect);
      // Tekuthal (614.1a) : « If you would proliferate, proliferate twice instead » (même compte que pour les choix, `proliferateCount`).
      const rounds = proliferateCount(g, caster.id, effect.times !== undefined ? Math.max(0, Math.min(99, amountOf(effect.times))) : 1);
      const multi = effect.times !== undefined || rounds !== 1;
      for (let round = 0; round < rounds; round++) {
      if (round > 0) V.lot++;
      const chosen = (multi ? source.choices?.[distributeKey(at, round)] : source.choices?.[at]) ?? [];
      const grown: string[] = [];
      for (const id of chosen) {
        if (id.startsWith(PROLIFERATE_PLAYER)) {
          const p = g.players[id.slice(PROLIFERATE_PLAYER.length)];
          if (!p || p.hasConceded) continue;
          const sharers = lifeSharers(g, p.id).filter((q) => !q.hasConceded);
          let any = false;
          if (playersCantGetCounters(g)) continue;
          if (p.poison > 0) {
            for (const q of sharers) q.poison += playerCounterCount(g, q, "poison", 1);
            any = true;
          }
          for (const [kind, n] of Object.entries(p.counters)) {
            if (n > 0) {
              p.counters[kind] = n + playerCounterCount(g, p, kind, 1);
              any = true;
            }
          }
          if (any) grown.push(p.name);
          continue;
        }
        const c = g.cards[id];
        if (!c || c.zone !== "battlefield") continue;
        const kinds = Object.keys(c.counters).filter((k) => (c.counters[k] ?? 0) > 0);
        if (kinds.length === 0 || countersForbiddenOn(g, c)) continue;
        // 701.27a : un marqueur de plus de chaque sorte, mis comme tout marqueur (remplacements 614 et déclencheurs « counters are put »).
        let mis = 0;
        for (const k of kinds) mis += addCounters(g, c, k, 1);
        if (mis === 0) continue;
        (state.proliferes ??= []).push(id);
        grown.push(cardName(g, liveCard(g, c)));
      }
      log(g, null, grown.length > 0 ? `${caster.name} prolifère : ${grown.join(", ")}.` : `${caster.name} prolifère (aucun marqueur de plus).`);
      // 701.34 : chaque prolifération est une action (« Whenever you proliferate »), même sans marqueur de plus.
      emit(g, { type: "proliferated", playerId: caster.id });
      }
      break;
    }
    case "monstrosity": {
      if (!self || self.zone !== "battlefield" || self.monstrous) break;
      const n = effect.x !== undefined ? Math.max(0, amountOf(effect.x)) : effect.count;
      self.monstrous = true;
      addCounters(g, self, "+1/+1", n);
      emit(g, { type: "monstrous", cardId: self.instanceId });
      log(g, null, `${cardName(g, self)} devient monstrueux (${plural(n, "marqueur +1/+1", "marqueurs +1/+1")}).`);
      break;
    }
    case "playTopThisTurn": {
      caster.playTopTurn = { turn: g.turn.number, lifeForMv: !!effect.lifeForMv };
      log(g, null, `${caster.name} peut regarder le dessus de sa bibliothèque et en jouer les cartes jusqu'à la fin du tour${effect.lifeForMv ? " (en payant des PV égaux à leur valeur de mana)" : ""}.`);
      break;
    }
    case "harness": {
      // 701.64a : si ce permanent n'est pas exploité, il le devient (701.64b : seulement un permanent).
      if (!self || self.zone !== "battlefield" || self.harnessed) break;
      self.harnessed = true;
      log(g, null, `${cardName(g, self)} est exploité (∞).`);
      break;
    }
    case "eventSpellEntersCounter": {
      const spell = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (!spell || spell.zone !== "stack") break;
      editCardOf(g, spell).enterExtraCounters = [...(spell.enterExtraCounters ?? []), { kind: effect.kind, n: Math.max(0, amountOf(effect.count)) }];
      break;
    }
    case "counterSelfEvent": {
      if (!self || self.zone !== "battlefield") break;
      for (const [kind, n] of Object.entries(ability?.eventCounters ?? {})) {
        const put = addCounters(g, self, kind, n);
        if (put > 0) log(g, null, `${cardName(g, self)} reçoit ${plural(put, `marqueur ${counterLabel(kind)}`, `marqueurs ${counterLabel(kind)}`)}.`);
      }
      break;
    }
    case "moveCounterSelfToTarget": {
      // 122.5 : le marqueur est retiré de la source et mis sur la cible (qui doit encore être là).
      const to = card(effect.target);
      if (!self || self.zone !== "battlefield" || !to || to.zone !== "battlefield" || (self.counters[effect.kind] ?? 0) <= 0) break;
      const deplaces = Math.min(self.counters[effect.kind]!, effect.nombre === undefined ? 1 : amountOf(effect.nombre));
      if (deplaces <= 0) break;
      self.counters[effect.kind] = self.counters[effect.kind]! - deplaces;
      if (self.counters[effect.kind] === 0) delete self.counters[effect.kind];
      if (addCounters(g, to, effect.kind, deplaces) > 0) log(g, null, `${cardName(g, self)} déplace ${plural(deplaces, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`)} sur ${cardName(g, to)}.`);
      break;
    }
    case "moveCountersFromSelf": {
      // 122.5 : chaque marqueur est retiré de la source et mis sur la créature choisie (qui doit encore être là).
      if (!self || self.zone !== "battlefield") break;
      const index = effects.indexOf(effect);
      const moved = new Map<CardInstanceId, number>();
      for (let j = 0; j < 99; j++) {
        const id = source.choices?.[distributeKey(index, j)]?.[0];
        if (!id) break;
        const to = g.cards[id];
        if (!to || to.zone !== "battlefield" || (self.counters[effect.kind] ?? 0) <= 0) continue;
        self.counters[effect.kind] = (self.counters[effect.kind] ?? 0) - 1;
        if (self.counters[effect.kind] === 0) delete self.counters[effect.kind];
        if (addCounters(g, to, effect.kind, 1) > 0) moved.set(id, (moved.get(id) ?? 0) + 1);
      }
      if (moved.size > 0) log(g, null, `${cardName(g, self)} déplace ses marqueurs ${counterLabel(effect.kind)} : ${[...moved].map(([id, k]) => `${cardName(g, g.cards[id]!)} (${k})`).join(", ")}.`);
      break;
    }
    case "grantReboundEvent": {
      let spell = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (!spell || spell.zone !== "stack") break;
      spell = editCardOf(g, spell);
      spell.gainsRebound = true;
      log(g, null, `${cardName(g, spell)} gagne le rebond.`);
      break;
    }
    case "counterAttached": {
      // Le permanent auquel l'Aura ou l'Équipement source est attaché (rien s'il n'est plus attaché).
      const host = actingPermanent(g, source, "enchanted", targets, legal);
      if (!host || host.zone !== "battlefield") break;
      const count = addCounters(g, host, effect.kind, effect.double ? (host.counters[effect.kind] ?? 0) : effect.count);
      if (count > 0) log(g, null, `${cardName(g, liveCard(g, host))} reçoit ${plural(count, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`)}.`);
      break;
    }
    case "removeCounterEach": {
      // Les permanents choisis à la résolution perdent chacun un marqueur ; leur nombre sert à « that many ».
      const chosen = (source.choices?.[effects.indexOf(effect)] ?? []).map((id) => g.cards[id]).filter((c): c is CardInstance => !!c && c.zone === "battlefield" && c.controllerId === caster.id);
      let n = 0;
      for (const c of chosen) {
        if (removeCounters(g, c, effect.kind, 1) > 0) {
          n++;
          log(g, null, `${cardName(g, liveCard(g, c))} perd un marqueur ${counterLabel(effect.kind)}.`);
        }
      }
      state.countersRemoved = n;
      break;
    }
    case "counterSelf": {
      // Your Inescapable Doom : une machination face visible (zone de commandement) reçoit aussi ses marqueurs (122.1).
      if (!self || (self.zone !== "battlefield" && !(self.zone === "command" && /\bScheme\b/.test(g.cardData[self.cardId]?.typeLine ?? "")))) break;
      // Reluctant Role Model : le genre de marqueur est choisi à la résolution.
      const kind = effect.choiceKinds
        ? askReplacementChoice(caster.id, `${sourceName} : quel marqueur mettre sur ${cardName(g, self)} ?`, effect.choiceKinds.map((k) => ({ id: k, label: `Marqueur ${counterLabel(k)}` })), effect.kind)
        : effect.kind;
      const had = self.counters[kind] ?? 0;
      let count = effect.all ? -had : effect.count * (effect.times !== undefined ? amountOf(effect.times) : 1);
      if (effect.all) state.countersRemoved = had;
      // Clockwork Steed : le total ne peut pas dépasser le plafond (on en met au plus ce qui reste de place), et « up to » laisse le joueur choisir.
      if (effect.maxTotal !== undefined && count > 0) count = Math.max(0, Math.min(count, effect.maxTotal - had));
      if (effect.upTo && count > 1) {
        const options = Array.from({ length: count + 1 }, (_, i) => ({ id: String(i), label: String(i) }));
        count = Number(askReplacementChoice(caster.id, `${sourceName} : combien de marqueurs ${counterLabel(kind)} mettre sur ${cardName(g, self)} ?`, options, String(count)));
      }
      if (count === 0) break;
      // Mettre des marqueurs passe par les remplacements (Hardened Scales, Doubling Season) et prévient les déclencheurs (« counter is put on »).
      if (count > 0) {
        count = addCounters(g, self, kind, count);
        if (count === 0) break;
        log(g, null, `${cardName(g, self)} reçoit ${plural(count, `marqueur ${counterLabel(kind)}`, `marqueurs ${counterLabel(kind)}`)}.`);
        if (effect.evolve) emit(g, { type: "evolves", cardId: self.instanceId });
        break;
      }
      // Fading : pas de marqueur à retirer → le permanent est sacrifié.
      if (effect.orSacrifice && count < 0 && had < -count) {
        const name = cardName(g, self);
        if (sacrificePermanent(g, self)) log(g, null, `${name} est sacrifié(e) (plus de marqueur ${counterLabel(effect.kind)} à retirer).`);
        break;
      }
      // Un retrait prévient les déclencheurs (« when the last … counter is removed », disparition 702.63a).
      // On ne retire que les marqueurs présents : rien à dire s'il n'y en avait plus (Arixmethes sans marqueur sommeil).
      const n = removeCounters(g, self, effect.kind, -count);
      state.countersRemoved = n;
      if (n === 0) break;
      log(g, null, `${cardName(g, self)} perd ${plural(n, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`)}.`);
      break;
    }
    case "selfCounterDamageChoice": {
      const n = self?.counters[effect.kind] ?? 0;
      if (!self || self.zone !== "battlefield" || n <= 0) break;
      const creatures = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield).filter((id) => isCreature(g, g.cards[id]!));
      const players = g.turnOrder.filter((pid) => !g.players[pid]!.hasConceded);
      const options = [
        ...creatures.map((id) => ({ id, cardId: id, label: `${cardName(g, g.cards[id]!)} (${g.players[g.cards[id]!.controllerId]!.name})` })),
        ...players.map((pid) => ({ id: `joueur:${pid}`, label: g.players[pid]!.name })),
      ];
      const pick = askReplacementChoice(caster.id, `${sourceName} : à qui infliger ${n} blessures ?`, options, `joueur:${opponentsOf(g, caster.id)[0]?.id ?? caster.id}`);
      if (pick.startsWith("joueur:")) state.dealt += dealDamage(g, sourceName, { kind: "player", id: pick.slice(7) }, n, damageFrom);
      else state.dealt += dealDamage(g, sourceName, { kind: "card", id: pick }, n, damageFrom);
      break;
    }
    case "extraLoyaltySelf": {
      if (!self) break;
      self.extraLoyalty = { turn: g.turn.number, count: (self.extraLoyalty?.turn === g.turn.number ? self.extraLoyalty.count : 0) + effect.count };
      log(g, null, `${cardName(g, self)} peut activer ${plural(effect.count, "capacité de loyauté", "capacités de loyauté")} de plus ce tour.`);
      break;
    }
    case "selfCounterDamage": {
      const n = self?.counters[effect.kind] ?? 0;
      if (self && n > 0) state.dealt += dealDamage(g, sourceName, { kind: "player", id: caster.id }, n, damageFrom);
      break;
    }
    case "token":
      // Skyclave Apparition : le propriétaire de chaque carte exilée par la source crée le jeton, de taille sa valeur de mana (607.2a).
      if (effect.exiledOwner) {
        const holder = ability?.sourceId ?? source.instanceId;
        for (const id of g.turnOrder.flatMap((pid) => g.players[pid]!.zones.exile)) {
          const c = g.cards[id]!;
          if (c.exiledWith !== holder) continue;
          const owner = g.players[c.ownerId]!;
          if (owner.hasConceded) continue;
          makeTokens(effect.token, [owner], 1, effect.tapped, { sizeX: c.isToken ? 0 : (g.cardData[c.cardId]?.manaValue ?? 0) });
        }
        break;
      }
      // Adeline : pour chaque adversaire (encore dans la partie), des jetons qui l'attaquent (sans combat, ils sont seulement créés engagés).
      if (effect.attackingEachOpponent) {
        for (const foe of opponentsOf(g, caster.id)) {
          makeTokens(effect.token, [caster], amountOf(effect.count, caster), effect.tapped, { attacking: true, defender: foe.id, ...(effect.attackingEachOpponent.orPlaneswalker ? { orPlaneswalker: true } : {}) });
        }
        break;
      }
      // Rotted Ones, Lay Siege : pour chaque adversaire, des jetons obligés de l'attaquer à chaque combat (508.1d).
      if (effect.mustAttackEachOpponent) {
        for (const foe of opponentsOf(g, caster.id)) makeTokens(effect.token, [caster], amountOf(effect.count, caster), effect.tapped, { mustAttack: foe.id });
        break;
      }
      // Quantité propre à chaque joueur (Waiting in the Weeds) : un jeton par joueur, autant de fois que lui-même en compte.
      for (const { owner, n } of (effect.who ? whoOf(effect.who) : [caster]).map((o) => ({ owner: o, n: amountOf(effect.count, o) }))) {
        makeTokens(effect.token, [owner], n, effect.tapped, {
          ...(effect.attacking ? { attacking: true, ...(effect.attackingEvent && ability?.eventPlayerId ? { defender: ability.eventPlayerId } : {}) } : {}),
          ...(effect.blockingEvent && ability?.eventCardId ? { blocks: ability.eventBlockedId ?? blockedBy(g.combat, ability.eventCardId)[0] ?? formerlyBlockedBy(g.combat, ability.eventCardId)[0] ?? ability.eventCardId } : {}),
          ...(effect.exileEndOfCombat ? { exileEndOfCombat: true } : {}),
          ...(effect.attacksIfAble ? { attacksIfAble: effect.attacksIfAble } : {}),
          ...(effect.gainsHaste ? { gainsHaste: effect.gainsHaste } : {}),
          ...(effect.sizeX !== undefined ? { sizeX: amountOf(effect.sizeX) } : {}),
          ...(effect.goadWhileSource ? { goadWhileSource: true } : {}),
        });
      }
      break;
    case "connive": {
      if (effect.on === "convokers" || effect.n !== undefined || (typeof effect.on === "object" && ("all" in effect.on || effect.on.each))) {
        const n = Math.max(0, effect.n === undefined ? 1 : amountOf(effect.n));
        // 701.50e : conniver 0 n'est pas un événement.
        if (n === 0) break;
        const acteurs = effect.on === "convokers" ? (source.convokedBy ?? []).map((e) => e.id) : ceuxQuiAgissent(effect.on);
        chacunSonTour(acteurs, "Choisis la créature qui connive maintenant (701.50c)", (who, p) => {
          const label = who ? cardName(g, who) : "une créature";
          const avant = actionsRemplacees(g, who, "connive").pioches;
          if (avant > 0) drawCards(g, p, avant);
          drawCards(g, p, n);
          // 701.50d : N cartes choisies puis défaussées ensemble, un marqueur par carte non-terrain.
          const reste = [...p.zones.hand];
          const picks: CardInstanceId[] = [];
          while (picks.length < n && reste.length > 0) {
            const manque = n - picks.length;
            const pick = reste.length <= manque ? reste[0]! : askReplacementChoice(p.id, `${label} connive : choisis la carte à défausser${n > 1 ? ` (${picks.length + 1}/${n})` : ""} (si ce n'est pas un terrain, elle reçoit un marqueur +1/+1)`, reste.map((h) => ({ id: h, label: cardName(g, g.cards[h]!) })), reste[0]!, true);
            picks.push(...reste.splice(reste.indexOf(pick), 1));
          }
          if (picks.length > 0) {
            const nonland = picks.filter((id) => !/\bLand\b/.test(currentTypeLine(g, g.cards[id]!))).length;
            const noms = picks.map((id) => cardName(g, g.cards[id]!)).join(", ");
            if (picks.length === 1) discardCard(g, picks[0]!);
            else discardCards(g, picks);
            log(g, null, `${p.name} défausse ${noms} (${label} connive${n > 1 ? ` ${n}` : ""}).`);
            const ici = who ? g.cards[who.instanceId] : undefined;
            if (nonland > 0 && ici?.zone === "battlefield") addCounters(g, ici, "+1/+1", nonland);
          }
          if (who) emit(g, { type: "connived", cardId: who.instanceId, controllerId: p.id });
        });
        break;
      }
      // 701.50a : la défausse choisie ; un non-terrain donne un marqueur +1/+1 à la créature (si elle est encore là).
      const who = actingPermanent(g, source, effect.on as "self" | "event" | { target: number }, targets, legal);
      const [id] = (source.choices?.[effects.indexOf(effect)] ?? []).filter((x) => g.cards[x]?.zone === "hand");
      if (!who) break;
      const p = g.players[who.controllerId]!;
      let nonland = false;
      if (id) {
        nonland = !/\bLand\b/.test(currentTypeLine(g, g.cards[id]!));
        const n = cardName(g, g.cards[id]!);
        discardCard(g, id);
        log(g, null, `${p.name} défausse ${n} (${cardName(g, who)} connive).`);
      }
      if (nonland && who.zone === "battlefield") addCounters(g, who, "+1/+1", 1);
      emit(g, { type: "connived", cardId: who.instanceId, controllerId: p.id });
      break;
    }
    case "suspect": {
      let who = actingPermanent(g, source, effect.on, targets, legal);
      if (!who || who.zone !== "battlefield" || !isCreature(g, who)) break;
      who = editCardOf(g, who);
      who.suspected = true;
      log(g, null, `${cardName(g, who)} est suspecté(e) : menace, et ne peut pas bloquer.`);
      const holder = source.ability ? g.cards[source.ability.sourceId] : undefined;
      if (effect.goadWhileSource && holder?.zone === "battlefield") {
        (who.goadedWhileSource ??= []).push({ by: caster.id, source: holder.instanceId });
        log(g, null, `${cardName(g, who)} est aussi provoqué(e) par ${caster.name} tant que ${cardName(g, holder)} reste sur le champ de bataille.`);
      }
      break;
    }
    case "noteLife": {
      const holder = source.ability ? g.cards[source.ability.sourceId] : source;
      if (holder?.zone === "battlefield") editCardOf(g, holder).notedLife = caster.life;
      break;
    }
    case "ascend":
      if (caster.zones.battlefield.length >= 10) grantCitysBlessing(g, caster);
      break;
    case "landToken":
      createLandTokens(g, caster, effect.name, effect.subtypes, effect.count, effect.tapped, effect.texte);
      break;
    case "manifestDread": {
      // 701.62a : regarder les deux cartes du dessus au moment où l'effet s'applique, en manifester une, l'autre au cimetière.
      const top2 = caster.zones.library.slice(0, 2);
      if (top2.length === 0) break;
      const pick =
        top2.length === 2
          ? askReplacementChoice(caster.id, "Manifester la terreur : choisis la carte à manifester (l'autre va au cimetière)", top2.map((id, i) => ({ id: String(i), cardId: id, label: `${cardName(g, g.cards[id]!)} (${i === 0 ? "dessus" : "deuxième"})` })), "0", true)
          : "0";
      const chosen = top2[Number(pick)]!;
      const moved = moveCardTo(g, chosen, "battlefield", "top", { controllerId: caster.id, faceDown: true });
      moved.revealedTo = [caster.id];
      moved.manifested = "manifest";
      const other = top2.find((id) => id !== chosen && g.cards[id]?.zone === "library");
      if (other) moveCardTo(g, other, "graveyard", "top");
      log(g, null, `${caster.name} manifeste la terreur (créature 2/2 face cachée)${top2.length > 1 ? " et met l'autre carte au cimetière" : ""}.`);
      emit(g, { type: "manifestedDread", playerId: caster.id, ...(other && g.cards[other]?.zone === "graveyard" ? { cardId: other } : {}) });
      break;
    }
    case "explore": {
      // 701.44d : plusieurs créatures, ou plusieurs fois : l'une après l'autre.
      const fois = Math.max(0, effect.times === undefined ? 1 : amountOf(effect.times));
      const explorers = typeof effect.on === "object" && ("all" in effect.on || effect.on.each) ? ceuxQuiAgissent(effect.on) : [actingPermanent(g, source, effect.on as "self" | "event" | { target: number }, targets, legal)?.instanceId];
      const explorer1 = (explorer: CardInstance | undefined, owner: PlayerState): void => {
        // 701.44a : révélation au moment où l'effet s'applique (après les effets écrits plus tôt) ; terrain en main, sinon marqueur +1/+1
        // et le contrôleur de la créature explorante choisit de laisser la carte ou de la mettre au cimetière.
        const explorerName = explorer ? cardName(g, explorer) : "La créature";
        const onField = !!explorer && explorer.zone === "battlefield";
        const top = owner.zones.library[0];
        if (!top) {
          log(g, null, `${explorerName} explore : la bibliothèque est vide.`);
          if (onField) addCounters(g, explorer!, "+1/+1", 1);
          if (explorer) emit(g, { type: "explored", cardId: explorer.instanceId, controllerId: owner.id, land: false });
          return;
        }
        const revealed = g.cards[top]!;
        addRevealed(g, revealed, g.turnOrder);
        announceReveal(g, owner.id, [top]);
        const name = cardName(g, revealed);
        if (/\bLand\b/.test(currentTypeLine(g, revealed))) {
          moveCardTo(g, top, "hand", "top");
          log(g, null, `${explorerName} explore : ${name} (terrain) va dans la main de ${owner.name}.`);
          if (explorer) emit(g, { type: "explored", cardId: explorer.instanceId, controllerId: owner.id, land: true });
          return;
        }
        if (onField) addCounters(g, explorer!, "+1/+1", 1);
        log(g, null, `${explorerName} explore : ${name} est révélée${onField ? `, ${explorerName} reçoit un marqueur +1/+1` : ""}.`);
        if (explorer) emit(g, { type: "explored", cardId: explorer.instanceId, controllerId: owner.id, land: false });
        const answer = askReplacementChoice(owner.id, `${explorerName} explore : mettre ${name} dans ton cimetière ?`, [{ id: "graveyard", label: "Au cimetière" }, { id: "keep", label: "Laisser sur le dessus" }], "keep");
        if (answer === "graveyard" && g.cards[top]?.zone === "library") {
          moveCardTo(g, top, "graveyard", "top");
          log(g, null, `${owner.name} met ${name} dans son cimetière.`);
        }
      };
      const explore = (qui: CardInstance | undefined, owner: PlayerState): void => {
        // Topography Tracker : « instead it explores, then it explores again ».
        const { fois: reprises, regards } = actionsRemplacees(g, qui, "explore");
        // Twists and Turns : « instead you scry 1, then that creature explores ».
        for (const a of regards) executerRemplacement(g, a.source, a.controllerId, [{ type: "scryPlayer", who: "you", count: 1 }]);
        for (let r = 0; r < reprises; r++) explorer1(qui ? (g.cards[qui.instanceId] ?? qui) : undefined, owner);
      };
      for (let k = 0; k < fois; k++) chacunSonTour(explorers, "Choisis la créature qui explore maintenant (701.44d)", explore);
      break;
    }
    case "blight": {
      // 701.68a, 101.4 : chaque joueur choisit sa créature dans l'ordre APNAP, puis tous les marqueurs sont mis.
      const choix = [...whoOf(effect.who)].sort((a, b) => apnapRank(g, a.id) - apnapRank(g, b.id)).map((p) => ({ p, k: choisirFletrie(g, p.id, effect.count, sourceName) }));
      for (const { p, k } of choix) {
        if (!k) continue;
        const mis = addCounters(g, k, "-1/-1", effect.count);
        if (mis > 0) log(g, null, `${p.name} met ${plural(mis, "marqueur -1/-1", "marqueurs -1/-1")} sur ${cardName(g, liveCard(g, k))} (${sourceName}).`);
      }
      break;
    }
    case "investigate": {
      // 701.16a : enquêter = créer un jeton Indice ; « investigate twice » = deux actions, chacune avec son événement.
      const n = Math.max(0, amountOf(effect.count));
      for (const p of effect.who ? whoOf(effect.who) : [caster]) {
        for (let i = 0; i < n; i++) {
          createNamedTokens(g, p, "Clue", 1, false);
          emit(g, { type: "investigated", playerId: p.id });
          emit(g, { type: "action", action: "enquete", playerId: p.id, ...(premierDuTour(g, "enquete", p.id) ? { premier: true } : {}) });
        }
        if (n > 0) log(g, null, `${p.name} enquête${n > 1 ? ` ${n} fois` : ""}.`);
      }
      break;
    }
    case "incubate": {
      // 701.53a : une action par fois ; la valeur de X se lit à chaque fois.
      const n = Math.max(0, amountOf(effect.counters));
      for (const p of whoOf(effect.who ?? "you")) for (let i = 0; i < (effect.times ?? 1); i++) createIncubators(g, p, n);
      break;
    }
    case "bolster": {
      // 701.39a : la créature d'endurance la plus faible (choisie à la résolution s'il y a égalité).
      const n = amountOf(effect.count);
      const [id] = source.choices?.[effects.indexOf(effect)] ?? [];
      const target = id ? g.cards[id] : undefined;
      if (!target || target.zone !== "battlefield" || target.controllerId !== caster.id || n <= 0) break;
      const least = Math.min(...caster.zones.battlefield.map((x) => g.cards[x]!).filter((x) => isCreature(g, x)).map((x) => creatureStats(g, x).toughness));
      if (creatureStats(g, target).toughness !== least) break;
      const put = addCounters(g, target, "+1/+1", n);
      if (put > 0) log(g, null, `${caster.name} renforce ${n} : ${cardName(g, liveCard(g, target))} reçoit ${plural(put, "marqueur +1/+1", "marqueurs +1/+1")}.`);
      break;
    }
    case "adapt": {
      // 701.46a : seulement si le permanent n'a aucun marqueur +1/+1.
      if (!self || self.zone !== "battlefield") break;
      // Biomancer's Familiar : cette adaptation se fait comme s'il n'en avait pas.
      const libre = self.adaptationLibre?.turn === g.turn.number && self.adaptationLibre.moves === (self.moves ?? 0);
      if (libre) delete editCard(g, self.instanceId).adaptationLibre;
      if (!libre && (self.counters["+1/+1"] ?? 0) > 0) {
        log(g, null, `${cardName(g, self)} a déjà un marqueur +1/+1 : l'adaptation ne fait rien.`);
        break;
      }
      const put = addCounters(g, self, "+1/+1", effect.count);
      if (put > 0) log(g, null, `${cardName(g, self)} s'adapte : ${plural(put, "marqueur +1/+1", "marqueurs +1/+1")}.`);
      break;
    }
    case "endure": {
      // 701.63a : N marqueurs +1/+1 sur le permanent, ou un jeton Esprit blanc N/N ; 701.63b : jeton seulement si le permanent n'est plus là.
      const n = amountOf(effect.count);
      if (n <= 0) break;
      const [id] = source.choices?.[effects.indexOf(effect)] ?? [];
      const on = id ? g.cards[id] : undefined;
      if (on && on.zone === "battlefield") {
        const put = addCounters(g, on, "+1/+1", n);
        log(g, null, `${cardName(g, on)} endure ${n} : ${plural(put, "marqueur +1/+1", "marqueurs +1/+1")}.`);
      } else {
        const spirit = parseToken(`${n}/${n} white Spirit creature tokens`);
        if (spirit) makeTokens(spirit, [caster], 1, false);
      }
      break;
    }
    case "empower": {
      const n = Math.max(0, amountOf(effect.count));
      const jetons = () => caster.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.isToken && new RegExp(`\\b${effect.subtype}\\b`).test(currentTypeLine(g, c).split("—")[1] ?? ""));
      if (jetons().length === 0) makeTokens({ power: "", toughness: "", colors: ["U"], subtypes: [effect.subtype], keywords: [], abilities: ["−1: Surveil 1.", "−3: Draw a card."], artifact: false, notCreature: true, planeswalker: true }, [caster], 1, false);
      const options = jetons();
      if (options.length === 0) break;
      const pick = options.length === 1 ? options[0]!.instanceId : askReplacementChoice(caster.id, `${sourceName} : quel jeton ${effect.subtype} reçoit les marqueurs « loyauté » ?`, options.map((c) => ({ id: c.instanceId, label: `${cardName(g, c)} (loyauté ${c.counters["loyalty"] ?? 0})` })), options[0]!.instanceId);
      const put = addCounters(g, editCardOf(g, g.cards[pick]!), "loyalty", n);
      log(g, null, `${caster.name} habilite ${effect.subtype} ${n} : ${cardName(g, g.cards[pick]!)} reçoit ${plural(put, "marqueur « loyauté »", "marqueurs « loyauté »")}.`);
      break;
    }
    case "amass": {
      const [joueur] = whoOf(effect.who ?? "you");
      if (!joueur) break;
      // 701.47a : sans Armée, on en crée une 0/0 noire ; on choisit une Armée, on y met les marqueurs, elle devient du sous-type donné.
      const armies = () => joueur.zones.battlefield.map((id) => g.cards[id]!).filter((c) => isCreature(g, c) && /\bArmy\b/.test(currentTypeLine(g, c)));
      if (armies().length === 0) {
        const spec = parseToken("0/0 black Army creature tokens");
        if (spec) makeTokens(spec, [joueur], 1, false);
      }
      const options = armies();
      // Un autre joueur que le contrôleur choisit pendant la résolution.
      const autre = joueur.id !== caster.id && options.length > 1 ? askReplacementChoice(joueur.id, `${sourceName} : choisis l'Armée qui reçoit les marqueurs +1/+1`, options.map((c) => ({ id: c.instanceId, label: cardName(g, c) })), options[0]!.instanceId) : undefined;
      const picked = autre ? g.cards[autre] : (source.choices?.[effects.indexOf(effect)] ?? []).map((id) => g.cards[id]).find((c) => c && options.some((o) => o.instanceId === c.instanceId));
      let army = picked ?? options[0];
      if (!army) break;
      state.amassed = army.instanceId;
      const nombre = Math.max(0, amountOf(effect.count));
      addCounters(g, army, "+1/+1", nombre);
      army = g.cards[army.instanceId]!;
      if (!new RegExp(`\\b${effect.subtype}\\b`).test(currentTypeLine(g, army))) {
        addContinuousEffect(g, { layer: 4, duration: { type: "forever" }, affected: [army.instanceId], mod: { kind: "addSubtypes", subtypes: [effect.subtype] } });
      }
      log(g, null, `${joueur.name} amasse ${effect.subtype} ${nombre} : ${cardName(g, army)} reçoit ${plural(nombre, "marqueur +1/+1", "marqueurs +1/+1")}.`);
      break;
    }
    case "fabricate": {
      if (ability?.accepted) {
        if (self?.zone === "battlefield" && addCounters(g, self, "+1/+1", effect.count) > 0) {
          log(g, null, `${cardName(g, self)} reçoit ${plural(effect.count, "marqueur +1/+1", "marqueurs +1/+1")}.`);
        }
      } else {
        const servo = parseToken("1/1 colorless Servo artifact creature tokens");
        if (servo) makeTokens(servo, [caster], effect.count, false);
      }
      break;
    }
    case "counter": {
      const c = card(effect.target);
      if (!c || c.zone !== "stack") break;
      // Une capacité contrecarrée quitte la pile sans effet (701.6b).
      if (c.ability) {
        if (capacitesIncontrables(g)) {
          log(g, null, `La capacité de ${c.ability.sourceName} ne peut pas être contrecarrée.`);
          break;
        }
        const abilitySource = g.cards[c.ability.sourceId];
        g.stack = g.stack.filter((id) => id !== c.instanceId);
        delete g.cards[c.instanceId];
        log(g, null, `La capacité de ${c.ability.sourceName} est contrecarrée.`);
        // Green Slime : « If a permanent's ability is countered this way, destroy that permanent. »
        if (effect.sourceContree && abilitySource?.zone === "battlefield") sourceContree(contexte, abilitySource, effect.sourceContree);
        if (effect.destroySource && abilitySource?.zone === "battlefield") destroy(abilitySource);
        break;
      }
      const name = cardName(g, c);
      if (cantBeCountered(g, c, source)) {
        log(g, null, `${name} ne peut pas être contré(e).`);
        break;
      }
      // Malevolent Hermit : le contrôleur du sort a choisi de payer (le paiement a eu lieu en répondant).
      // Bring the Ending (Corrupted) : avec assez de marqueurs, le contrôleur du sort n'a pas pu payer (aucun choix ne lui a été posé).
      const noPay = !!effect.noPayIf && playerCounterAmount(g.players[c.controllerId]!, effect.noPayIf.counter) >= effect.noPayIf.atLeast;
      if (noPay) log(g, null, `${g.players[c.controllerId]!.name} a ${plural(effect.noPayIf!.atLeast, "marqueur")} ${effect.noPayIf!.counter === "poison" ? "poison" : effect.noPayIf!.counter} ou plus : ${name} est contré(e) sans paiement possible.`);
      if (!noPay && effect.unless && (source.choices?.[effects.indexOf(effect)] ?? []).length > 0) {
        log(g, null, `${name} n'est pas contré(e) : ${g.players[c.controllerId]!.name} a payé le coût demandé.`);
        break;
      }
      if (contreParExil(contexte, c)) break;
      // Baral, Multani's Presence : le sort contrecarré, qui l'avait lancé et qui le contrecarre (701.6a).
      emit(g, { type: "action", action: "contre", playerId: caster.id, cardId: c.instanceId, lanceur: c.controllerId });
      // 614 : « exile it instead » / « put it on top of its owner's library instead ».
      // Desertion, Thranduil's Decree : seulement si le sort contrecarré est du bon type.
      const ligne = currentTypeLine(g, c);
      const bonType = (!effect.insteadSi || effect.insteadSi.some((t) => (t === "permanent" ? !/\b(?:Instant|Sorcery)\b/.test(ligne) : new RegExp(`\\b${t}\\b`, "i").test(ligne)))) && !(effect.insteadSauf && new RegExp(`\\b${effect.insteadSauf}\\b`).test(ligne));
      const instead = !bonType ? undefined : effect.instead === "topOrBottom" ? (askReplacementChoice(caster.id, `${sourceName} : où mettre ${name} ?`, [{ id: "top", label: "Sur le dessus de sa bibliothèque" }, { id: "bottom", label: "Au-dessous de sa bibliothèque" }], "bottom") === "top" ? "libraryTop" : "libraryBottom") : effect.instead;
      const vers = instead === "libraryTop" || instead === "libraryBottom" ? "library" : (instead ?? "graveyard");
      // Desertion : un nouvel objet, sans rien de la façon dont le sort a été lancé (400.7).
      if (vers === "battlefield") for (const cle of ["xValue", "kicked", "kickCount", "extraPaid", "castAlt", "escaped", "castFromHand", "colorsSpent", "manaSpentCast"] as const) delete editCardOf(g, c)[cle];
      // 111.12 : une copie de sort de permanent ne devient un jeton qu'en se résolvant ; contrecarrée, elle cesse d'exister.
      const moved = moveCardTo(g, c.instanceId, vers === "battlefield" && c.isToken ? "graveyard" : vers, instead === "libraryBottom" ? "bottom" : "top", instead === "battlefield" ? { controllerId: caster.id, contrecarre: true } : {});
      // Transcendent Dragon : « … exile it instead …, then you may cast it » : la carte exilée ainsi (`castFree`).
      if (instead === "exile" && moved.zone === "exile") state.exiledThisWay = [moved.instanceId];
      log(g, null, `${name} est contré(e)${instead ? { exile: " et exilé(e)", libraryTop: " et remis(e) sur le dessus de sa bibliothèque", libraryBottom: " et mis(e) au-dessous de sa bibliothèque", hand: " et renvoyé(e) dans la main de son propriétaire", battlefield: ` et arrive sur le champ de bataille sous le contrôle de ${caster.name}` }[instead] : ""}.`);
      break;
    }
    case "counterAllSpells": {
      // 701.6a : chaque sort sur la pile, sauf celui qui résout ; un sort « can't be countered » reste.
      for (const id of [...g.stack]) {
        const c = g.cards[id];
        if (!c || c.ability || c.instanceId === source.instanceId || c.zone !== "stack") continue;
        const name = cardName(g, c);
        if (cantBeCountered(g, c, source)) {
          log(g, null, `${name} ne peut pas être contré(e).`);
          continue;
        }
        if (contreParExil(contexte, c)) continue;
        emit(g, { type: "action", action: "contre", playerId: caster.id, cardId: c.instanceId, lanceur: c.controllerId });
        moveCardTo(g, c.instanceId, "graveyard", "top");
        log(g, null, `${name} est contré(e).`);
      }
      break;
    }
    case "changeTargets": {
      const target = card(effect.target);
      let c = target;
      if (!c || c.zone !== "stack" || !(c.targets?.length)) break;
      if (effect.toSelf) {
        // Spellskite (115.7) : la cible devient la source si c'est une cible légale ; sinon rien ne change.
        const self = ability ? g.cards[ability.sourceId] : source;
        const slots = self ? retargetSlotsToSelf(g, c, self) : [];
        // 115.7c : le contrôleur de Spellskite a choisi laquelle de ses cibles change (la première par défaut).
        const chosenId = source.choices?.[effects.indexOf(effect)]?.[0];
        const i = (chosenId && target ? slots.find((k) => target.targets![k]!.kind === "card" && target.targets![k]!.id === chosenId) : undefined) ?? slots[0] ?? -1;
        if (!self || i < 0) { log(g, null, `La cible de ${cardName(g, c)} ne peut pas devenir ${cardName(g, self ?? source)}.`); break; }
        c = editCardOf(g, c);
        c.targets![i] = remplacerCible(c.targets![i], { kind: "card", id: self.instanceId });
        log(g, null, `La cible de ${cardName(g, c)} devient ${cardName(g, self)}.`);
        break;
      }
      c = editCardOf(g, c);
      c.newTargets = true;
      c.retargetBy = caster.id;
      if (effect.mustChange) c.mustChange = true;
      log(g, null, effect.mustChange ? `${caster.name} doit changer la cible de ${cardName(g, c)} si possible.` : `${caster.name} peut choisir de nouvelles cibles pour ${cardName(g, c)}.`);
      break;
    }
    case "spellToZone": {
      // Pas un contre : « can't be countered » n'empêche rien (701.6).
      const evenement = effect.event && ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      const cibles = effect.event ? [evenement] : effect.target === undefined ? [] : (effect.each ? rangsDepuis(targets, effect.target) : [effect.target]).map((i) => card(i));
      for (const c of cibles) {
        if (!c || c.zone !== "stack" || c.ability) continue;
        const name = cardName(g, c);
        const moved = moveCardTo(g, c.instanceId, effect.to, "top");
        if (moved.zone === "exile") state.exiledThisWay = [...state.exiledThisWay, moved.instanceId];
        if (effect.linked && moved.zone === "exile") editCardOf(g, moved).exiledWith = ability?.sourceId ?? source.instanceId;
        log(g, null, effect.to === "exile" ? `${name} est exilé(e) de la pile.` : `${name} retourne dans la main de son propriétaire.`);
      }
      break;
    }
    case "counterTriggering": {
      // Garde : le sort ou la capacité qui ciblait le permanent, s'il est encore sur la pile.
      const c = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (!c || c.zone !== "stack") break;
      const name = c.ability ? `la capacité de ${c.ability.sourceName}` : cardName(g, c);
      if (c.ability ? capacitesIncontrables(g) : cantBeCountered(g, c, source)) {
        log(g, null, `${name} ne peut pas être contré(e).`);
        break;
      }
      if (!c.ability && contreParExil(contexte, c)) break;
      // Chalice of the Void, garde : contrecarrer un sort (701.6a) se voit aussi (Multani's Presence, Baral).
      if (!c.ability) emit(g, { type: "action", action: "contre", playerId: caster.id, cardId: c.instanceId, lanceur: c.controllerId });
      moveCardTo(g, c.instanceId, "graveyard", "top");
      log(g, null, `${name.charAt(0).toUpperCase()}${name.slice(1)} est contré(e) par ${sourceName}.`);
      break;
    }
    case "extraCounterKindTarget": {
      const t = card(effect.target);
      if (!t || t.zone !== "battlefield") break;
      const kinds = Object.entries(t.counters).filter(([, n]) => n > 0).map(([k]) => k);
      if (kinds.length === 0) break;
      const pick = kinds.length === 1 ? kinds[0]! : askReplacementChoice(caster.id, `${sourceName} : choisis une sorte de marqueur sur ${cardName(g, t)}`, kinds.map((k) => ({ id: k, label: `Un marqueur ${counterLabel(k)} de plus` })), kinds[0]!);
      if (addCounters(g, t, pick, 1) > 0) log(g, null, `${cardName(g, t)} reçoit un marqueur ${counterLabel(pick)} de plus.`);
      break;
    }
    case "extraCounterKindEach": {
      // Un permanent à la fois, dans l'ordre du champ de bataille : le contrôleur de l'effet choisit une sorte de marqueur déjà présente, ou rien.
      for (const t of allMatching(effect.filter)) {
        const kinds = Object.entries(t.counters).filter(([, n]) => n > 0).map(([k]) => k);
        if (kinds.length === 0) continue;
        const pick = askReplacementChoice(caster.id, `${sourceName} : ajouter un marqueur sur ${cardName(g, t)} ?`, [{ id: "none", label: "Aucun" }, ...kinds.map((k) => ({ id: k, label: `Un marqueur ${counterLabel(k)} de plus` }))], kinds[0]!);
        if (pick === "none") continue;
        if (addCounters(g, t, pick, 1) > 0) log(g, null, `${cardName(g, t)} reçoit un marqueur ${counterLabel(pick)} de plus.`);
      }
      break;
    }
    case "counterBatch": {
      // Vrestin, Menoptra Leader : un marqueur sur chaque créature du lot (attaquants qui correspondent au déclencheur).
      for (const id of ability?.batch ?? []) {
        const t = g.cards[id];
        if (!t || t.zone !== "battlefield") continue;
        const name = cardName(g, t);
        if (effect.tap && !t.tapped) {
          tapCard(g, editCardOf(g, t));
          log(g, null, `${name} est engagé(e).`);
        }
        const put = addCounters(g, g.cards[id]!, effect.kind, effect.count);
        if (put > 0) log(g, null, `${name} reçoit ${plural(put, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`)}.`);
      }
      break;
    }
    case "counterEvent": {
      // « Create a 0/0 … Fractal creature token. Put X +1/+1 counters on it » : « it » est le jeton créé juste avant (sinon l'objet de l'événement).
      const at = effects.indexOf(effect);
      const fresh = effects[at - 1]?.type === "token" && state.lastObjectsEffect === state.current - 1 ? state.lastObjects.map((id) => g.cards[id]).filter((x): x is CardInstance => !!x && x.zone === "battlefield") : null;
      if (fresh) {
        for (const t of fresh) noteObject(t.instanceId);
        const n = effect.count * (effect.times !== undefined ? amountOf(effect.times) : 1);
        for (const t of fresh) {
          const put = n > 0 ? addCounters(g, t, effect.kind, n) : 0;
          if (put > 0) log(g, null, `${cardName(g, t)} reçoit ${plural(put, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`)}.`);
        }
        break;
      }
      // Rocketeer Boostbuggy : « This Vehicle becomes an artifact creature. Put a +1/+1 counter on it. » : sans objet d'événement, « it » est la source.
      const c = ability?.eventCardId ? g.cards[ability.eventCardId] : self;
      if (!c || c.zone !== "battlefield") break;
      const blockers = effect.perBlocker ? blockersOf(g.combat, c.instanceId).length : 1;
      const n = effect.count * blockers * (effect.times !== undefined ? amountOf(effect.times) : 1);
      if (n <= 0) break;
      const put = addCounters(g, c, effect.kind, n);
      if (put === 0) break;
      log(g, null, `${cardName(g, liveCard(g, c))} reçoit ${plural(put, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`)}.`);
      break;
    }
    default:
      return false;
  }
  return true;
}
