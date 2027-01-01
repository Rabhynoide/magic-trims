import { ATTACKS_A_PLAYER, ATTACKS_EACH_COMBAT, ATTACKS_THAT_PLAYER } from "./text.js";
import { areTeammates, isActivePlayer } from "./modes.js";
import { grantedTo, goadersOf, attackTaxPerCreature, extraTurnSkippedBy, maxOneCreature, maxAttackersOnPlayer, combatDuties, staticConditionHolds, staticsOfKind } from "./statics.js";
import { battlefield } from "./statics-acces.js";
import { canAttackFree, canOnlyAttackAlone, cantAttackAlone, cantAttackPlayer, creatureStats } from "./combat.js";
import { STEP_PHRASES, TURN_STEPS, stepIndex, type TurnStep } from "./turn.js";
import { type CardInstance, type CardInstanceId, type GameState, type PlayerId, type PendingAdvance, type PlayerState } from "./types.js";
import { attaquantDu } from "./reducer-attaque-choisie.js";
import { declarantsAttendus, pendingBlockers, permanentDefender, pruneDamagePending, secondDamageStepNext } from "./reducer-combat.js";
import { ActionError } from "./reducer-types.js";
import { cardName, handSizeDiscards, log, names } from "./reducer-divers.js";
import { openResponseWindow } from "./reducer-mana.js";
import { enterStep, startTurn } from "./reducer-etapes.js";
import { checkStateBasedActions } from "./reducer-joueurs.js";
import { flushTriggers } from "./reducer-declencheurs.js";
import { nextActivePlayer } from "./reducer-instances.js";
import { activePlayers } from "./reducer-verification.js";

/**
 * Obligation d'attaquer non respectée (508.1d) : une créature de `actor` qui doit attaquer, qui le peut (sans payer de taxe,
 * jamais obligatoire) et qui ne fait pas partie des attaquants déclarés. Rien si une seule créature peut attaquer et qu'une
 * attaque a déjà lieu.
 */
/** Gideon Jura : le planeswalker que les créatures de ce joueur doivent attaquer pendant ce tour, s'il est encore là. */
/**
 * 508.1d : parmi les créatures provoquées qui doivent attaquer un autre joueur que leur provocateur, combien au plus peuvent le faire
 * quand chaque défenseur ne peut être attaqué que par une créature (Judoon Enforcers) ? Vrai si la déclaration viole l'obligation
 * autant que la meilleure répartition (affectation maximale créatures → défenseurs), donc si la violation est inévitable.
 */
export function goadViolationUnavoidable(g: GameState, actor: PlayerState, attackers: { cardId: CardInstanceId; defender: PlayerId; permanent?: CardInstanceId }[], foes: PlayerId[]): boolean {
  const duty: { id: CardInstanceId; others: PlayerId[] }[] = [];
  for (const id of actor.zones.battlefield) {
    const c = g.cards[id]!;
    const goaders = goadersOf(g, c);
    if (!goaders.length || !canAttackFree(g, c)) continue;
    const allowed = foes.filter((f) => !cantAttackPlayer(g, c, f) && attackTaxPerCreature(g, f) === 0);
    const others = allowed.filter((f) => !goaders.includes(f));
    if (others.length > 0) duty.push({ id, others });
  }
  const capacity = (f: PlayerId) => maxAttackersOnPlayer(g, f);
  const taken = new Map<PlayerId, CardInstanceId[]>();
  const assign = (i: number, seen: Set<PlayerId>): boolean => {
    for (const f of duty[i]!.others) {
      if (seen.has(f)) continue;
      seen.add(f);
      const list = taken.get(f) ?? [];
      if (list.length < capacity(f)) { taken.set(f, [...list, duty[i]!.id]); return true; }
      for (const other of list) {
        const j = duty.findIndex((d) => d.id === other);
        if (j >= 0 && assign(j, seen)) { taken.set(f, [...list.filter((x) => x !== other), duty[i]!.id]); return true; }
      }
    }
    return false;
  };
  let matched = 0;
  duty.forEach((_, i) => { if (assign(i, new Set())) matched++; });
  const violations = duty.filter((d) => {
    const a = attackers.find((x) => x.cardId === d.id);
    return a && !d.others.includes(a.defender);
  }).length;
  return violations <= duty.length - matched;
}


export function forcedAttackFor(g: GameState, playerId: PlayerId, creatureId?: CardInstanceId): CardInstance | undefined {
  if (!isActivePlayer(g, playerId)) return undefined;
  for (const f of g.forcedAttacks ?? []) {
    if (f.playerId !== playerId || f.turn !== g.turn.number) continue;
    // Gideon, Battle-Forged : seulement la créature visée (ou, sans créature précisée, toutes les créatures du joueur).
    if (f.creatureId !== undefined && f.creatureId !== creatureId) continue;
    const pw = g.cards[f.permanentId];
    if (pw && pw.zone === "battlefield" && permanentDefender(g, pw) !== null && pw.controllerId !== playerId) return pw;
  }
  return undefined;
}


/** Galactus : les adversaires à égalité pour le plus de PV, ou aucun si rien ne l'oblige. */
export function lesPlusRiches(g: GameState, c: CardInstance): PlayerId[] {
  const oblige = isActivePlayer(g, c.controllerId) && staticsOfKind(g, c, "attaqueLePlusRiche").some((s) => s.kind === "attaqueLePlusRiche" && !(s.sauf && staticConditionHolds(g, s.sauf, c)));
  if (!oblige) return [];
  const foes = g.turnOrder.filter((id) => !g.players[id]!.hasConceded && id !== c.controllerId && !areTeammates(g, id, c.controllerId));
  const max = Math.max(...foes.map((id) => g.players[id]!.life));
  return foes.filter((id) => g.players[id]!.life === max);
}

/** Ravener : le joueur que la créature doit attaquer ce tour si elle le peut (508.1d). */
export function forcedPlayerAttackFor(g: GameState, creatureId: CardInstanceId): PlayerId | undefined {
  const c = g.cards[creatureId];
  if (!c || !isActivePlayer(g, c.controllerId)) return undefined;
  const permis = (id: PlayerId | undefined): id is PlayerId => !!id && !!g.players[id] && !g.players[id]!.hasConceded && id !== c.controllerId;
  const f = (g.forcedPlayerAttacks ?? []).find((x) => x.creatureId === creatureId && ((x.turn === g.turn.number && (x.combat === undefined || x.combat === (g.turn.combats ?? 0))) || (x.eachCombat && c.zone === "battlefield")));
  if (f) return permis(f.defender) ? f.defender : undefined;
  if (c.zone !== "battlefield") return undefined;
  // The Brothers' War : l'obligation d'un joueur (« each creature they control ») vaut aussi pour les créatures arrivées depuis (611.2c).
  const joueur = (g.obligationsAttaque ?? []).find((o) => o.controllerId === c.controllerId && permis(o.defender));
  if (joueur) return joueur.defender;
  for (const k of grantedTo(g, c).keywords) {
    if (!k.startsWith(ATTACKS_THAT_PLAYER)) continue;
    const vise = g.turnOrder.find((id) => id.toLowerCase() === k.slice(ATTACKS_THAT_PLAYER.length));
    if (permis(vise)) return vise;
  }
  return undefined;
}

/** 508.1d : cette créature a-t-elle au moins une obligation d'attaquer (provoquée, « attacks each combat if able », attaquer tel joueur ou tel planeswalker) ? */
export function devaitAttaquer(g: GameState, actor: PlayerState, cardId: CardInstanceId): boolean {
  const c = g.cards[cardId];
  if (!c) return false;
  const devoirs = combatDuties(g, c);
  return goadersOf(g, c).length > 0 || devoirs.has(ATTACKS_EACH_COMBAT) || devoirs.has(ATTACKS_A_PLAYER) || !!forcedAttackFor(g, actor.id, cardId) || !!forcedPlayerAttackFor(g, cardId);
}

type SingleAttack = { cardId: CardInstanceId; defender: PlayerId; permanent?: CardInstanceId };

/**
 * 508.1d avec « une seule créature peut attaquer » (Silent Arbiter) : nombre d'obligations d'attaque que respecte l'attaque
 * d'une seule créature. Gideon Jura : attaquer le planeswalker désigné (1) ; provocation : attaquer (1) et attaquer un autre
 * joueur que le provocateur, si un tel joueur peut être attaqué sans taxe (1, 701.15b) ; « attaque à chaque combat » (1).
 */
export function attackRequirementsObeyed(g: GameState, actor: PlayerState, a: SingleAttack): number {
  const c = g.cards[a.cardId];
  if (!c) return 0;
  let n = 0;
  const forced = forcedAttackFor(g, actor.id, a.cardId);
  if (forced && a.permanent === forced.instanceId) n++;
  const goaders = goadersOf(g, c);
  if (goaders.length > 0) {
    n++;
    const foes = g.turnOrder.filter((id) => !g.players[id]!.hasConceded && !isActivePlayer(g, id));
    const others = foes.filter((f) => !goaders.includes(f) && !cantAttackPlayer(g, c, f) && attackTaxPerCreature(g, f) === 0);
    if (others.length > 0 && !a.permanent && !goaders.includes(a.defender)) n++;
  }
  if (combatDuties(g, c).has(ATTACKS_A_PLAYER) ? !a.permanent : combatDuties(g, c).has(ATTACKS_EACH_COMBAT)) n++;
  const forcedPlayer = forcedPlayerAttackFor(g, a.cardId);
  if (forcedPlayer && !a.permanent && a.defender === forcedPlayer) n++;
  return n;
}

/**
 * 508.1d avec « une seule créature peut attaquer » : l'attaque d'une seule créature, sans taxe d'attaque (jamais obligatoire),
 * qui respecte le plus d'obligations, et ce nombre ; null si aucune attaque possible n'en respecte.
 */
export function bestSingleAttack(g: GameState, actor: PlayerState): { attack: SingleAttack; obeyed: number } | null {
  const foes = g.turnOrder.filter((id) => !g.players[id]!.hasConceded && !isActivePlayer(g, id));
  let best: { attack: SingleAttack; obeyed: number } | null = null;
  for (const id of actor.zones.battlefield) {
    const c = g.cards[id]!;
    if (!canAttackFree(g, c)) continue;
    const options: SingleAttack[] = foes.filter((f) => !cantAttackPlayer(g, c, f) && attackTaxPerCreature(g, f) === 0).map((f) => ({ cardId: id, defender: f }));
    const forced = forcedAttackFor(g, actor.id, id);
    if (forced && !cantAttackPlayer(g, c, forced.controllerId) && attackTaxPerCreature(g, forced.controllerId, true) === 0) {
      options.unshift({ cardId: id, defender: forced.controllerId, permanent: forced.instanceId });
    }
    for (const attack of options) {
      const obeyed = attackRequirementsObeyed(g, actor, attack);
      if (obeyed > (best?.obeyed ?? 0)) best = { attack, obeyed };
    }
  }
  return best;
}

/** 508.1d : un planeswalker ou une bataille que cette créature peut attaquer sans rien payer (quand elle ne peut attaquer aucun joueur). */
export function permanentAttaquableSansTaxe(g: GameState, c: CardInstance): CardInstance | undefined {
  return battlefield(g).find((pw) => {
    const defenseur = permanentDefender(g, pw);
    return defenseur !== null && !g.players[defenseur]!.hasConceded && !isActivePlayer(g, defenseur) && !cantAttackPlayer(g, c, defenseur, pw.instanceId) && attackTaxPerCreature(g, defenseur, true) === 0;
  });
}


const obligee = (g: GameState, c: CardInstance) => combatDuties(g, c).has(ATTACKS_EACH_COMBAT) || goadersOf(g, c).length > 0;

/**
 * « ~ can only attack alone » (Master of Cruelties) : on obéit au plus d'obligations possible sans enfreindre de restriction
 * (508.1d) : elle seule, ou les autres créatures obligées sans elle. Vrai si la créature obligée `c` peut rester en arrière
 * parce que les attaquants déclarés en respectent déjà autant.
 */
export function ecarteePourSeule(g: GameState, actor: PlayerState, c: CardInstance, declared: CardInstanceId[]): boolean {
  // Poids d'une créature obligée : attaquer (1), et pour une créature provoquée attaquer ailleurs que son provocateur (1, 701.15b).
  const poids = (o: CardInstance) => (goadersOf(g, o).length > 0 ? 2 : combatDuties(g, o).has(ATTACKS_EACH_COMBAT) ? 1 : 0);
  const somme = (ids: CardInstance[]) => ids.reduce((n, o) => n + poids(o), 0);
  const declarees = declared.map((id) => g.cards[id]!);
  if (somme(declarees) === 0) return false;
  if (canOnlyAttackAlone(g, c)) return somme(declarees) >= poids(c);
  const seule = declarees.length === 1 && canOnlyAttackAlone(g, declarees[0]!) ? declarees[0]! : undefined;
  if (!seule) return false;
  const autres = actor.zones.battlefield.map((id) => g.cards[id]!).filter((o) => o !== seule && canAttackFree(g, o) && !canOnlyAttackAlone(g, o));
  return poids(seule) >= somme(autres);
}


export function attackDutyBreach(g: GameState, actor: PlayerState, declared: CardInstanceId[]): CardInstance | null {
  if (declared.length > 0 && maxOneCreature(g, true)) return null;
  if (declared.length === 0) {
    const must = actor.zones.battlefield.map((id) => g.cards[id]!).find((c) => { const forced = forcedAttackFor(g, actor.id, c.instanceId); return !!forced && canAttackFree(g, c) && !cantAttackPlayer(g, c, forced.controllerId) && attackTaxPerCreature(g, forced.controllerId, true) === 0; });
    if (must) return must;
    // « attacks that player if able » : ne rien déclarer ne dispense pas de l'obligation.
    const joueur = actor.zones.battlefield.map((id) => g.cards[id]!).find((c) => { const d = forcedPlayerAttackFor(g, c.instanceId); return !!d && canAttackFree(g, c) && !cantAttackPlayer(g, c, d) && attackTaxPerCreature(g, d) === 0; });
    if (joueur) return joueur;
  }
  const foes = g.turnOrder.filter((id) => !g.players[id]!.hasConceded && !isActivePlayer(g, id));
  for (const id of actor.zones.battlefield) {
    const c = g.cards[id]!;
    if (!obligee(g, c) || !canAttackFree(g, c) || declared.includes(id) || ecarteePourSeule(g, actor, c, declared)) continue;
    if (!foes.some((f) => !cantAttackPlayer(g, c, f) && attackTaxPerCreature(g, f) === 0) && !permanentAttaquableSansTaxe(g, c)) continue;
    return c;
  }
  // Seeker of Slaanesh : « Each opponent must attack with at least one creature each combat if able » (508.1d).
  if (declared.length === 0 && battlefield(g).some((s) => !isActivePlayer(g, s.controllerId) && staticsOfKind(g, s, "adversairesDoiventAttaquer").length > 0)) {
    const seuls = actor.zones.battlefield.map((id) => g.cards[id]!).filter((c) => canAttackFree(g, c) && !cantAttackAlone(g, c, []) && foes.some((f) => !cantAttackPlayer(g, c, f) && attackTaxPerCreature(g, f) === 0));
    if (seuls.length > 0) return seuls.reduce((a, b) => (creatureStats(g, b).toughness > creatureStats(g, a).toughness ? b : a));
  }
  return null;
}


/**
 * Fait avancer le tour comme le demande le joueur actif. Avant de quitter
 * chaque étape clé, les autres joueurs qui le veulent peuvent répondre :
 * l'avancée reprend quand ils ont tous passé (`resumed` : la fenêtre de
 * l'étape en cours a déjà eu lieu).
 */
export function advanceTurn(g: GameState, actor: PlayerState, request: PendingAdvance, resumed = false): void {
  let target: TurnStep = request.type === "passTurn" ? "cleanup" : request.to ?? followingStep(g);
  const start = g.turn.step;
  // Phase supplémentaire : la cible précède l'étape en cours dans l'ordre normal du tour (on reboucle).
  let wrapped = request.type === "nextStep" && stepIndex(target) <= stepIndex(start);
  let moved = false;
  while (wrapped ? !(moved && g.turn.step === target) : stepIndex(g.turn.step) < stepIndex(target)) {
    const first = !moved;
    if (g.turn.step === "declareAttackers" && g.combat && !g.combat.attackersDeclared) {
      const breach = attackDutyBreach(g, g.players[g.turn.activePlayerId] ?? actor, []);
      if (breach) {
        if (first) throw new ActionError(`${cardName(g, breach)} attaque à chaque combat si elle le peut : déclarez les attaquants.`);
        log(g, actor.id, `${actor.name} passe à ${STEP_PHRASES[g.turn.step]}.`);
        return;
      }
      const due = attaquantDu(g);
      if (due) {
        if (first) throw new ActionError(`${g.players[g.combat.attaqueChoisie!.par]!.name} a choisi les attaquants, dont ${cardName(g, due)} : déclarez-les.`);
        log(g, actor.id, `${actor.name} passe à ${STEP_PHRASES[g.turn.step]}.`);
        return;
      }
      // 508.8 : quitter l'étape sans rien déclarer vaut une déclaration vide ; sans attaquant, ni bloqueurs ni blessures.
      g.combat.attackersDeclared = true;
      if (noAttack(g)) log(g, actor.id, `${g.players[g.turn.activePlayerId]!.name} n'attaque pas.`);
      // Ce qui s'est déclenché avant cette déclaration vide va maintenant sur la pile (508.2b).
      if (flushTriggers(g)) {
        if (!first) log(g, actor.id, `${actor.name} passe à ${STEP_PHRASES[g.turn.step]}.`);
        return;
      }
    }
    if (g.turn.step === "declareBlockers" && pendingBlockers(g).length > 0) {
      if (first) throw new ActionError(`En attente des bloqueurs de ${names(declarantsAttendus(g))}.`);
      log(g, actor.id, `${actor.name} passe à ${STEP_PHRASES[g.turn.step]}.`);
      logWaitingBlockers(g);
      return;
    }
    if (g.turn.step === "combatDamage") pruneDamagePending(g);
    if (g.turn.step === "combatDamage" && g.combat?.damagePending?.length) {
      if (first) throw new ActionError("En attente de la répartition des blessures de combat.");
      log(g, actor.id, `${actor.name} passe à ${STEP_PHRASES[g.turn.step]}.`);
      return;
    }
    if (!(first && resumed) && openResponseWindow(g, request)) {
      if (!first) log(g, actor.id, `${actor.name} passe à ${STEP_PHRASES[g.turn.step]}.`);
      return;
    }
    const before = stepIndex(g.turn.step);
    const voulue = followingStep(g);
    enterStep(g, voulue);
    moved = true;
    // L'étape demandée a été sautée (500.11) : on s'arrête à celle qui a lieu à sa place.
    if (wrapped && voulue === target && g.turn.step !== voulue) target = g.turn.step;
    if (stepIndex(g.turn.step) < before) wrapped = true;
    // Personne ne peut attaquer : le combat est sans objet, on va jusqu'à la seconde phase principale.
    if (g.turn.step === "declareAttackers" && noAttack(g) && request.type === "nextStep" && stepIndex(target) <= stepIndex("declareAttackers")) {
      target = "main2";
      request = { type: "nextStep", to: target };
    }
    // Des capacités se déclenchent (entretien, blessures, fin du tour…) : on s'arrête là pour les résoudre.
    checkStateBasedActions(g);
    if (flushTriggers(g)) {
      log(g, actor.id, `${actor.name} passe à ${STEP_PHRASES[g.turn.step]}.`);
      return;
    }
  }
  if (request.type === "passTurn") passTurn(g, actor);
  else log(g, actor.id, `${actor.name} passe à ${STEP_PHRASES[g.turn.step]}.`);
}


export function passTurn(g: GameState, actor: PlayerState): void {
  if (nextActivePlayer(g, g.turn.baseActiveId ?? g.turn.activePlayerId) === null) throw new ActionError("Plus aucun joueur en lice.");
  // Les étapes restantes ont lieu (le nettoyage rappelle la taille de main).
  if (advanceTo(g, "cleanup") !== "cleanup") {
    log(g, actor.id, `${actor.name} passe à ${STEP_PHRASES[g.turn.step]}.`);
    logWaitingBlockers(g);
    return;
  }
  for (;;) {
    // Une capacité s'est déclenchée pendant le nettoyage et a été résolue : nouvelle étape de nettoyage (514.3a).
    if (g.turn.cleanupAgain) {
      delete g.turn.cleanupAgain;
      log(g, null, "Nouvelle étape de nettoyage.");
      enterStep(g, "cleanup");
    }
    // Trop de cartes en main : le tour s'arrête au nettoyage le temps de choisir les défausses (règle 514.1)
    // (le rappel du nettoyage dit déjà combien de cartes défausser).
    if (activePlayers(g).some((p) => handSizeDiscards(g, p.id) > 0)) return;
    // Actions d'état et déclencheurs pendant le nettoyage : les joueurs reçoivent la priorité (514.3a).
    checkStateBasedActions(g);
    if (flushTriggers(g)) {
      g.turn.cleanupAgain = true;
      log(g, null, "Des capacités se déclenchent pendant le nettoyage : les joueurs reçoivent la priorité.");
      return;
    }
    break;
  }
  // Tour supplémentaire (500.7) : le dernier créé a lieu en premier ; sinon, le joueur suivant le dernier tour normal.
  g.turn.baseActiveId ??= g.turn.activePlayerId;
  let extra: PlayerId | undefined;
  while (g.extraTurns?.length) {
    const id = g.extraTurns.pop()!;
    const rule = g.extraTurnRules?.find((r) => r.index === g.extraTurns!.length);
    if (rule) g.extraTurnRules = g.extraTurnRules!.filter((r) => r !== rule);
    if (g.extraTurnRules?.length === 0) delete g.extraTurnRules;
    // Final Fortune : si ce tour n'a pas lieu (joueur parti, tour sauté), sa capacité retardée ne se déclenchera jamais.
    const retardee = rule?.endStep;
    const sansTour = () => {
      if (retardee && g.delayedTriggers) g.delayedTriggers = g.delayedTriggers.filter((d) => d.extraTurn !== retardee);
      if (g.delayedTriggers?.length === 0) delete g.delayedTriggers;
    };
    if (g.players[id]!.hasConceded) {
      sansTour();
      continue;
    }
    // 614.10 : « skip your next turn » saute aussi un tour supplémentaire à venir.
    if ((g.players[id]!.skipTurns ?? 0) > 0) {
      sauteLeTour(g, id);
      sansTour();
      continue;
    }
    const skipper = extraTurnSkippedBy(g, id);
    if (skipper) {
      log(g, null, `${g.players[id]!.name} passe son tour supplémentaire (effet de ${g.players[skipper]!.name}).`);
      sansTour();
      continue;
    }
    {
      extra = id;
      // Time Bends to My Will : « Skip the untap step of that turn » (500.11) ; All in Good Time : pas de machination pendant ce tour (701.32).
      if (rule?.skipUntap) g.players[id]!.skipUntapSteps = (g.players[id]!.skipUntapSteps ?? 0) + 1;
      if (retardee && g.delayedTriggers) g.delayedTriggers = g.delayedTriggers.map((d) => (d.extraTurn === retardee ? { ...d, turn: g.turn.number + 1 } : d));
      if (rule?.noSchemes) g.schemesBlockedTurn = g.turn.number + 1;
      break;
    }
  }
  if (g.extraTurns && g.extraTurns.length === 0) delete g.extraTurns;
  if (extra !== undefined) {
    startTurn(g, extra, true);
    return;
  }
  let next = nextActivePlayer(g, g.turn.baseActiveId ?? g.turn.activePlayerId);
  if (next === null) throw new ActionError("Plus aucun joueur en lice.");
  // 614.10 : un tour sauté n'a pas lieu ; le joueur suivant prend le sien.
  for (let garde = 0; garde < 100 && (g.players[next]!.skipTurns ?? 0) > 0; garde++) {
    sauteLeTour(g, next);
    g.turn.baseActiveId = next;
    const suivant = nextActivePlayer(g, next);
    if (suivant === null) throw new ActionError("Plus aucun joueur en lice.");
    next = suivant;
  }
  startTurn(g, next);
}

/** Lethal Vapors : le joueur saute son prochain tour (614.10). */
function sauteLeTour(g: GameState, id: PlayerId): void {
  const p = g.players[id]!;
  if (--p.skipTurns! <= 0) delete p.skipTurns;
  log(g, null, `${p.name} saute son tour.`);
}


/**
 * Avance d'étape en étape jusqu'à `target`, en s'arrêtant à l'étape des
 * bloqueurs tant que des joueurs attaqués n'ont pas déclaré leurs bloqueurs.
 * Retourne l'étape atteinte.
 */
function advanceTo(g: GameState, target: TurnStep): TurnStep {
  const start = g.turn.step;
  while (g.turn.step !== target) {
    if (g.turn.step === "declareBlockers" && pendingBlockers(g).length > 0) {
      if (start === "declareBlockers") {
        throw new ActionError(`En attente des bloqueurs de ${names(declarantsAttendus(g))}.`);
      }
      break;
    }
    if (g.turn.step === "combatDamage") pruneDamagePending(g);
    if (g.turn.step === "combatDamage" && g.combat?.damagePending?.length) {
      if (start === "combatDamage") throw new ActionError("En attente de la répartition des blessures de combat.");
      break;
    }
    enterStep(g, followingStep(g));
  }
  return g.turn.step;
}


/**
 * L'étape suivante. Sans attaquant, les étapes des bloqueurs et des blessures
 * de combat n'ont pas lieu (règle 508.8).
 */
export function followingStep(g: GameState): TurnStep {
  // 510.4 : après l'étape des blessures de l'initiative, une seconde étape des blessures de combat.
  if (secondDamageStepNext(g)) return "combatDamage";
  if (g.turn.step === "upkeep" && (g.turn.extraUpkeeps ?? 0) > 0) return "upkeep";
  const normal = g.turn.step === "declareAttackers" && noAttack(g) ? "endCombat" : TURN_STEPS[stepIndex(g.turn.step) + 1]!;
  // Fin d'une phase : les phases supplémentaires créées (500.8) ont lieu avant la phase normale suivante.
  if (finDePhase(g)) {
    const queue = g.turn.extraPhases ?? [];
    if (queue.length > 0) {
      g.turn.resumeStep ??= normal;
      return queue[0] === "combat" ? "beginCombat" : queue[0] === "beginning" ? "untap" : queue[0] === "upkeep" ? "upkeep" : "main2";
    }
    if (g.turn.resumeStep) return g.turn.resumeStep;
  }
  return normal;
}


/** Dernières étapes de phase où une phase supplémentaire peut s'insérer. */
const PHASE_END_STEPS: TurnStep[] = ["draw", "main1", "endCombat", "main2"];

/** L'étape en cours est la dernière de sa phase ; une phase de début créée pour un entretien n'a que lui (500.10). */
export const finDePhase = (g: GameState): boolean => PHASE_END_STEPS.includes(g.turn.step) || (g.turn.step === "upkeep" && !!g.turn.entretienSeul);


/** Les attaquants sont déclarés, et il n'y en a aucun. */
function noAttack(g: GameState): boolean {
  return !!g.combat?.attackersDeclared && Object.keys(g.combat.attackers).length === 0;
}


function logWaitingBlockers(g: GameState): void {
  log(g, null, `En attente des bloqueurs de ${names(declarantsAttendus(g))}.`);
}
