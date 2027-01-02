import { statiquesActifs } from "./remplacements-actifs.js";
import { avancerInterdictions } from "./statics-interdits.js";
import { editCardOf, editCard, liveCard } from "./etat-copie.js";
import { noteDebutDuTour, photoDuTour } from "./conditions-entretien.js";
import { isActivePlayer, isArchenemy } from "./modes.js";
import { emptyPool, NOM_DU_MANA, type ManaOrigin, type ManaPool, type ManaType } from "./mana.js";
import { sagaChapters } from "./triggers.js";
import { doesntUntap, limitesDeDegagement, matchesFilter, untapDuringOthers, hasNoMaxHandSize, maxHandSizeOf, mayStayTapped, staticsOfKind, typeLineHasCreatureType } from "./statics.js";
import { endCombatEffects, endEffectsUntilTurnOf, endEffectsUntilUpkeepOf, endTurnEffects } from "./layers.js";
import { canAttack, canBlock, hasKeyword } from "./combat.js";
import { type TurnStep } from "./turn.js";
import { type CardInstanceId, type DamagePrevention, type GameState, type PhaseSautable, type PlayerId } from "./types.js";
import { NOM_PHASE, etapeSauteeParStatique, sauteMaintenant, sautsAuDebutDuTour } from "./sauts.js";
import { activeNames, cardName, drawCards, log, names, setDayNight, skipsFirstDraw } from "./reducer-divers.js";
import { activePlayers } from "./reducer-verification.js";
import { askReplacementChoice } from "./replacement.js";
import { finDePhase, followingStep } from "./reducer-tour.js";
import { phaseIn, phaseOut, sacrificePermanent, untap, untapHeld } from "./reducer-permanents.js";
import { moveCardTo } from "./reducer-zones.js";
import { addRevealed, announceReveal, emit } from "./reducer-instances.js";
import { offerRebound } from "./reducer-joueurs.js";
import { addCounters, avecPoseur } from "./reducer-marqueurs.js";
import { setSchemeInMotion } from "./reducer-machinations.js";
import { changeLife, replaceDestruction } from "./reducer-degats.js";
import { choisirLesAttaquants } from "./reducer-attaque-choisie.js";
import { dealCombatDamage, defendingSide, markBlocksDeclared, newCombat, pendingBlockers } from "./reducer-combat.js";
import { syncControl } from "./reducer-pile.js";

/**
 * Début d'un tour : l'étape de dégagement n'a pas de priorité (règle 502.4),
 * on enchaîne donc directement sur l'entretien.
 */
/** Interdictions, provocations et mana en plus « jusqu'au prochain tour » de ces joueurs : leur tour commence (ou aurait commencé, 800.4m). */
function endTableEffectsUntilTurnOf(g: GameState, active: PlayerId[]): void {
  if (g.attackBans) {
    // « during their next turn » : l'interdiction vaut pendant ce tour-là, et finit quand le tour suivant commence.
    g.attackBans = g.attackBans.flatMap((b) => {
      if (!b.sonProchainTour) return active.includes(b.protectedId) ? [] : [b];
      if (b.sonProchainTour.en !== undefined) return [];
      return active.includes(b.attacker) ? [{ ...b, sonProchainTour: { ...b.sonProchainTour, en: g.turn.number } }] : [b];
    });
    if (g.attackBans.length === 0) delete g.attackBans;
  }
  if (g.attaquesDuProchainTour) {
    g.attaquesDuProchainTour = g.attaquesDuProchainTour.flatMap((o) => (o.en !== undefined ? [] : [active.includes(o.playerId) ? { ...o, en: g.turn.number } : o]));
    if (g.attaquesDuProchainTour.length === 0) delete g.attaquesDuProchainTour;
  }
  if (g.interdictionsAttaque) {
    g.interdictionsAttaque = g.interdictionsAttaque.filter((i) => i.turn === g.turn.number);
    if (g.interdictionsAttaque.length === 0) delete g.interdictionsAttaque;
  }
  if (g.playerBans) {
    g.playerBans = g.playerBans.filter((b) => b.forever || (b.untilTurnOf ? !active.includes(b.untilTurnOf) : b.turn === g.turn.number));
    if (g.playerBans.length === 0) delete g.playerBans;
  }
  avancerInterdictions(g, active);
  if (g.damageRedirects?.some((r) => r.jusquAuTourDe)) {
    g.damageRedirects = g.damageRedirects.filter((r) => !r.jusquAuTourDe || !active.includes(r.jusquAuTourDe));
    if (g.damageRedirects.length === 0) delete g.damageRedirects;
  }
  if (g.obligationsAttaque) {
    g.obligationsAttaque = g.obligationsAttaque.filter((o) => !active.includes(o.jusqua));
    if (g.obligationsAttaque.length === 0) delete g.obligationsAttaque;
  }
  if (g.manaTapEffects) {
    g.manaTapEffects = g.manaTapEffects.filter((e) => !active.includes(e.controllerId) && (e.tour === undefined || e.tour === g.turn.number));
    if (g.manaTapEffects.length === 0) delete g.manaTapEffects;
  }
  if (g.attackDirection && active.includes(g.attackDirection.controllerId)) delete g.attackDirection;
  for (const pid of g.turnOrder) {
    for (const id of g.players[pid]!.zones.battlefield) {
      const c = editCard(g, id);
      if (!c.goadedBy) continue;
      c.goadedBy = c.goadedBy.filter((by) => !active.includes(by));
      if (c.goadedBy.length === 0) delete c.goadedBy;
    }
  }
}

export function startTurn(g: GameState, playerId: PlayerId, extra = false): void {
  // Sorts lancés pendant le tour qui se termine (726.3a, loups-garous d'Innistrad).
  const counts = Object.values(g.players).map((p) => ({ id: p.id, n: p.castHistory?.turn === g.turn.number ? p.castHistory.spells.length : 0 }));
  const previousActive = g.turn.activePlayerId;
  g.lastTurnSpells = { turn: g.turn.number, total: counts.reduce((s, c) => s + c.n, 0), max: Math.max(0, ...counts.map((c) => c.n)), byActive: counts.find((c) => c.id === previousActive)?.n ?? 0 };
  for (const p of activePlayers(g)) {
    p.lastTurnEnded = g.turn.number;
    if (p.attackedPlayersTurn?.turn === g.turn.number && p.attackedPlayersTurn.ids.length > 0) p.attaquesDernierTour = [...p.attackedPlayersTurn.ids];
    else delete p.attaquesDernierTour;
    // Le premier tour de la partie ne passe pas par ici.
    p.turnsBegun ??= 1;
  }
  // 800.4m : les effets « jusqu'au prochain tour » d'un joueur parti durent jusqu'au moment où son tour aurait commencé.
  if (!extra) {
    const order = g.turnOrder;
    const from = order.indexOf(g.turn.baseActiveId ?? previousActive);
    for (let i = 1; from >= 0 && i < order.length; i++) {
      const id = order[(from + i) % order.length]!;
      if (id === playerId) break;
      if (!g.players[id]!.hasConceded) continue;
      const before = g.continuousEffects?.length ?? 0;
      endEffectsUntilTurnOf(g, id);
      endEffectsUntilUpkeepOf(g, id);
      endTableEffectsUntilTurnOf(g, [id]);
      delete g.players[id]!.untilNextTurn;
      if ((g.continuousEffects?.length ?? 0) < before) log(g, null, `Les effets « jusqu'au prochain tour de ${g.players[id]!.name} » prennent fin : son tour aurait commencé (800.4m).`);
    }
  }
  photoDuTour(g);
  g.turn.number += 1;
  noteDebutDuTour(g);
  g.turn.activePlayerId = playerId;
  sautsAuDebutDuTour(g, activePlayers(g).map((p) => p.id));
  // Gideon Jura : « during target opponent's next turn » : ce tour-ci est le sien ; une obligation d'un tour passé prend fin.
  if (g.forcedAttacks) {
    g.forcedAttacks = g.forcedAttacks.filter((f) => f.turn === undefined || f.turn === g.turn.number);
    for (const f of g.forcedAttacks) if (f.turn === undefined && f.playerId === playerId) f.turn = g.turn.number;
    if (g.forcedAttacks.length === 0) delete g.forcedAttacks;
  }
  // Un tour supplémentaire n'avance pas l'ordre du tour (500.7).
  if (!extra) g.turn.baseActiveId = playerId;
  if (extra) g.turn.supplementaire = true;
  else delete g.turn.supplementaire;
  delete g.turn.extraPhases;
  delete g.turn.entretienSeul;
  delete g.turn.extraCombatOnly;
  delete g.turn.attackOnly;
  delete g.turn.extraCombatObligees;
  delete g.turn.attaqueObligee;
  delete g.turn.resumeStep;
  delete g.turn.cleanupAgain;
  g.turn.planarDieRolls = 0;
  // 722 : le contrôle d'un tour finit avec lui ; un nouvel effet prend le relais si le joueur qui commence son tour en subit un (le dernier résolu l'emporte).
  delete g.turnControl;
  const taken = (g.turnControlPending ?? []).filter((c) => c.controlledId === playerId && !c.combat);
  if (g.turnControlPending) {
    g.turnControlPending = g.turnControlPending.filter((c) => c.controlledId !== playerId || c.combat);
    if (g.turnControlPending.length === 0) delete g.turnControlPending;
  }
  const control = taken.reverse().find((c) => !g.players[c.controllerId]?.hasConceded);
  if (control) {
    g.turnControl = control;
    // Emrakul, the Promised End : le tour supplémentaire suit le tour contrôlé (il n'est pas contrôlé, 500.7).
    if (control.extraTurnAfter) (g.extraTurns ??= []).push(playerId);
    log(g, null, `${g.players[control.controllerId]!.name} contrôle le tour de ${g.players[playerId]!.name} : il prend toutes ses décisions.`);
  }
  delete g.turn.extraUpkeeps;
  delete g.turn.upkeeps;
  if (g.monarch) g.turn.monarchAtStart = g.monarch;
  else delete g.turn.monarchAtStart;
  delete g.turn.combats;
  delete g.turn.principales;
  delete g.turn.apresDeuxiemePrincipale;
  delete g.turn.finDeCombatSautee;
  delete g.turn.combatsDegages;
  for (const p of Object.values(g.players)) p.landsPlayed = 0;
  g.combat = null;
  // Les permanents des joueurs actifs ne sont plus « malades » (règle 302.6).
  for (const p of activePlayers(g)) {
    p.turnsBegun = (p.turnsBegun ?? 0) + 1;
    for (const id of p.zones.battlefield) delete editCard(g, id).summoningSick;
  }
  log(g, null, `Tour ${g.turn.number}${extra ? " (supplémentaire)" : ""} : c'est à ${activeNames(g)}.`);
  enterStep(g, "untap");
  enterStep(g, "upkeep");
}


/** L'étape ou la phase n'a pas lieu (500.11) : le tour reprend à celle qui la suit. */
function sauteEtape(g: GameState, quoi: PhaseSautable, principale?: TurnStep): void {
  log(g, null, `${names(activePlayers(g))} ${activePlayers(g).length > 1 ? "passent leur" : "passe son"} ${NOM_PHASE[quoi]}.`.replace("passe son phase", "passe sa phase"));
  g.turn.step = quoi === "main" ? principale! : quoi === "combat" ? "endCombat" : quoi;
  if (quoi === "combat") {
    delete g.turn.attackOnly;
    delete g.turn.attaqueObligee;
  }
  enterStep(g, followingStep(g));
}


/** 702.57b : une carte révélée par sa prévision est de nouveau cachée dès qu'une étape ou une phase autre qu'un entretien commence. */
function cacherPrevisions(g: GameState): void {
  for (const id of g.turnOrder.flatMap((p) => g.players[p]!.zones.hand)) {
    if (!g.cards[id]!.previsionCachee) continue;
    const card = editCard(g, id);
    card.revealedTo = card.previsionCachee!;
    delete card.previsionCachee;
  }
}

/** World at War : « After the second main phase this turn, there's an additional combat phase followed by an additional main phase » : ajoutées quand cette phase commence (500.8). */
function phasesApresLaPrincipale(g: GameState): void {
  const attente = g.turn.apresDeuxiemePrincipale;
  if (!attente || g.turn.principales !== 2) return;
  delete g.turn.apresDeuxiemePrincipale;
  for (const a of attente) ajouterCombatDegage(g, a);
}

/** Ajoute ces phases juste après celle en cours ; au début du combat ajouté, les créatures qui ont attaqué ce tour sont dégagées. */
export function ajouterCombatDegage(g: GameState, a: { phases: ("combat" | "main")[]; source: CardInstanceId; controllerId: PlayerId }): void {
  const avant = g.turn.extraPhases?.length ?? 0;
  g.turn.extraPhases = [...a.phases, ...(g.turn.extraPhases ?? [])];
  ((g.turn.combatsDegages ??= {})[avant + a.phases.length - 1] ??= []).push({ source: a.source, controllerId: a.controllerId, attaquants: true });
}

/** Entre dans une étape et fait ses actions obligatoires (actions de tour). */
export function enterStep(g: GameState, step: TurnStep): void {
  if (step !== "upkeep") cacherPrevisions(g);
  // Phases supplémentaires (500.8) : on consomme celle qui commence, ou le retour à la suite normale du tour.
  // Paradox Haze : une étape d'entretien de plus dans la même phase (500.9) passe avant la suite.
  const memePhase = step === "upkeep" && g.turn.step === "upkeep" && (g.turn.extraUpkeeps ?? 0) > 0;
  if (!memePhase && finDePhase(g)) {
    const queue = g.turn.extraPhases ?? [];
    if (queue.length > 0 && step === (queue[0] === "combat" ? "beginCombat" : queue[0] === "beginning" ? "untap" : queue[0] === "upkeep" ? "upkeep" : "main2")) {
      const fromEnd = queue.length - 1;
      const kind = queue.shift();
      if (queue.length === 0) delete g.turn.extraPhases;
      // Bumi, Unleashed : seuls certains attaquants pendant cette phase de combat supplémentaire.
      if (kind === "combat" && g.turn.extraCombatOnly?.[fromEnd]) g.turn.attackOnly = g.turn.extraCombatOnly[fromEnd];
      if (g.turn.extraCombatOnly) {
        delete g.turn.extraCombatOnly[fromEnd];
        if (Object.keys(g.turn.extraCombatOnly).length === 0) delete g.turn.extraCombatOnly;
      }
      // Illusionist's Gambit : les créatures qui doivent attaquer pendant cette phase, et le joueur qu'elles ne peuvent pas attaquer.
      if (g.turn.extraCombatObligees) {
        if (kind === "combat" && g.turn.extraCombatObligees[fromEnd]) g.turn.attaqueObligee = g.turn.extraCombatObligees[fromEnd];
        delete g.turn.extraCombatObligees[fromEnd];
        if (Object.keys(g.turn.extraCombatObligees).length === 0) delete g.turn.extraCombatObligees;
      }
      // Moraug : « At the beginning of that combat, untap all creatures you control » (603.7).
      if (kind === "combat" && g.turn.combatsDegages?.[fromEnd]) {
        for (const joueur of g.turn.combatsDegages[fromEnd]!) (g.delayedTriggers ??= []).push({ text: joueur.attaquants ? "At the beginning of each combat, untap all creatures that attacked this turn." : "At the beginning of each combat, untap all creatures you control.", sourceId: joueur.source, controllerId: joueur.controllerId, cardId: joueur.source, step: "beginCombat", playerId: g.turn.activePlayerId, ceTour: g.turn.number });
        delete g.turn.combatsDegages[fromEnd];
        if (Object.keys(g.turn.combatsDegages).length === 0) delete g.turn.combatsDegages;
      }
      if (kind === "upkeep") g.turn.entretienSeul = true;
      else delete g.turn.entretienSeul;
      if (kind === "beginning") g.turn.extraBeginning = true;
      else delete g.turn.extraBeginning;
      log(g, null, kind === "combat" ? "Phase de combat supplémentaire." : kind === "upkeep" ? "Étape d'entretien supplémentaire." : kind === "beginning" ? "Phase de début supplémentaire." : "Phase principale supplémentaire.");
    } else if (queue.length === 0 && g.turn.resumeStep === step) {
      delete g.turn.resumeStep;
      delete g.turn.extraBeginning;
      delete g.turn.entretienSeul;
    }
  }
  if (step === "upkeep") {
    if (memePhase) {
      g.turn.extraUpkeeps = Math.max(0, (g.turn.extraUpkeeps ?? 0) - 1);
      log(g, null, "Étape d'entretien supplémentaire.");
    }
    if (!sauteMaintenant(g, activePlayers(g).map((p) => p.id), "upkeep")) g.turn.upkeeps = (g.turn.upkeeps ?? 0) + 1;
    else return sauteEtape(g, "upkeep");
  }
  // 500.11 : une étape ou phase sautée n'a pas lieu ; on passe à la suivante (phases supplémentaires comprises).
  if (step === "draw" && sauteMaintenant(g, activePlayers(g).map((p) => p.id), "draw")) return sauteEtape(g, "draw");
  if (step === "beginCombat" && sauteMaintenant(g, activePlayers(g).map((p) => p.id), "combat")) return sauteEtape(g, "combat");
  if ((step === "main1" || step === "main2") && sauteMaintenant(g, activePlayers(g).map((p) => p.id), "main")) return sauteEtape(g, "main", step);
  if (step === "beginCombat") {
    const combat = (g.turn.combats = (g.turn.combats ?? 0) + 1);
    for (const p of activePlayers(g)) p.sesCombats = [{ turn: g.turn.number, combat }, ...(p.sesCombats ?? [])].slice(0, 2);
    // Trench Behemoth : l'obligation vaut pour cette phase de combat, puis disparaît.
    for (const c of Object.values(g.cards)) {
      if (!c.prochainCombat || c.zone !== "battlefield" || !isActivePlayer(g, c.controllerId)) continue;
      if (c.prochainCombat.pris) delete editCardOf(g, c).prochainCombat;
      else editCardOf(g, c).prochainCombat = { pris: { turn: g.turn.number, combat } };
    }
  }
  if (step === "endCombat" || step === "main2") {
    delete g.turn.attackOnly;
    delete g.turn.attaqueObligee;
  }
  if (step === "main1" || step === "main2") {
    g.turn.principales = (g.turn.principales ?? 0) + 1;
    phasesApresLaPrincipale(g);
  }
  if (step === "beginCombat") delete g.turn.finDeCombatSautee;
  g.turn.step = step;
  // Mise hors phase : les permanents du joueur actif reviennent avant son dégagement (règle 502.1).
  // Phasing (702.26a) : au même moment, les permanents en phase qui l'ont passent hors phase ; ceux qui reviennent n'y repartent pas.
  if (step === "untap") {
    const joueurs = activePlayers(g).filter((p) => !((p.skipUntapSteps ?? 0) > 0 || etapeSauteeParStatique(g, p.id, "untap")));
    const partants = joueurs.flatMap((p) => p.zones.battlefield.map((id) => g.cards[id]!)).filter((c) => hasKeyword(g, c, "Phasing"));
    phaseIn(g, joueurs);
    if (partants.length > 0) phaseOut(g, partants);
  }
  // Jour et nuit (726.3a) : le joueur actif du tour précédent n'a lancé aucun sort → la nuit ; deux ou plus → le jour.
  // Une phase de début supplémentaire (Sphinx of the Second Sun) n'est pas le début d'un tour : ni jour / nuit, ni fin des effets « until your next turn ».
  const turnStart = step === "untap" && !g.turn.extraBeginning;
  if (turnStart && g.dayNight && g.lastTurnSpells?.turn === g.turn.number - 1) {
    if (g.dayNight === "day" && g.lastTurnSpells.byActive === 0) setDayNight(g, "night");
    else if (g.dayNight === "night" && g.lastTurnSpells.byActive >= 2) setDayNight(g, "day");
  }
  // Provocation : elle dure jusqu'au prochain tour du joueur qui a provoqué.
  if (turnStart) {
    const active = activePlayers(g).map((p) => p.id);
    endTableEffectsUntilTurnOf(g, active);
  }
  // Ohran Viper, Thicket Basilisk : « destroy that creature at end of combat ».
  if (!g.turn.finDeCombatSautee && (step === "endCombat" || step === "main2" || step === "end") && g.endOfCombatDestroy?.length) {
    for (const id of g.endOfCombatDestroy) {
      const c = g.cards[id];
      if (c?.zone !== "battlefield") continue;
      const name = cardName(g, c);
      if (hasKeyword(g, c, "Indestructible")) log(g, null, `${name} est indestructible.`);
      else if (!replaceDestruction(g, c)) {
        log(g, null, `${name} est détruit(e) (fin du combat).`);
        moveCardTo(g, c.instanceId, "graveyard", "top");
      }
    }
    delete g.endOfCombatDestroy;
  }
  // Le nettoyage suit directement le combat quand un effet a terminé le tour (724.1d).
  const combatFini = step === "main2" || step === "end" || step === "beginCombat" || step === "cleanup";
  if (combatFini) endCombatEffects(g);
  // Secret of Bloodbending (723) : le contrôle d'une seule phase de combat commence et finit avec elle.
  if (combatFini && g.turnControl?.combat) {
    const avant = g.turnControl.avant;
    if (avant) g.turnControl = avant;
    else delete g.turnControl;
  }
  if (step === "beginCombat") controleDuCombat(g);
  // « this combat » (Ria Ivor, Suppressor Skyguard) : ces préventions finissent avec la phase de combat.
  if (combatFini && g.damagePreventions?.some((p) => p.untilEndOfCombat)) {
    g.damagePreventions = g.damagePreventions.filter((p) => !p.untilEndOfCombat);
    if (g.damagePreventions.length === 0) delete g.damagePreventions;
  }
  // Myriade : les jetons sont exilés à la fin du combat.
  if (!g.turn.finDeCombatSautee && (step === "endCombat" || step === "main2" || step === "end") && g.endOfCombatExile?.length) {
    for (const id of g.endOfCombatExile) {
      const c = g.cards[id];
      if (c?.zone === "battlefield") moveCardTo(g, id, "exile", "top");
    }
    delete g.endOfCombatExile;
  }
  // Actions retardées (603.7) : au début de la prochaine étape de fin (The Eternal Wanderer, Flickerwisp, Chandra…).
  if (step === "upkeep" || step === "draw" || step === "main1" || step === "main2" || step === "beginCombat" || step === "endCombat" || step === "end" || (step === "cleanup" && g.delayedTriggers?.some((d) => d.step === "cleanup"))) {
    // 800.4j : le tour d'un joueur parti continue ; ses étapes déclenchent encore les capacités « each … step » des autres.
    const stepPlayers = activePlayers(g);
    for (const p of stepPlayers.length > 0 ? stepPlayers : [g.players[g.turn.activePlayerId]!]) emit(g, { type: "step", step, playerId: p.id });
  }
  // « Until your next end step, you may play that card » : la permission cesse quand l'étape de fin du lanceur commence (611.2 : « until » finit à l'arrivée de ce moment).
  if (step === "end") {
    for (const card of Object.values(g.cards)) {
      const p = card.castPermission;
      if (p?.untilNextEndStep && p.caster === g.turn.activePlayerId) delete editCardOf(g, card).castPermission;
    }
  }
  // « Until your next turn », « until the beginning of your next upkeep, you may play that card » : fin au début de ce tour ou de cet entretien.
  if (step === "untap" || step === "upkeep") {
    for (const card of Object.values(g.cards)) {
      const p = card.castPermission;
      if (p?.until && (p.until === "nextTurn" || step === "upkeep") && p.caster === g.turn.activePlayerId && g.turn.number > p.turn) delete editCardOf(g, card).castPermission;
    }
  }
  if (step === "upkeep") for (const p of activePlayers(g)) endEffectsUntilUpkeepOf(g, p.id);
  // Monarque : il pioche une carte au début de son étape de fin (règle 724.2).
  if (step === "end" && g.monarch) {
    const monarch = activePlayers(g).find((p) => p.id === g.monarch);
    if (monarch) {
      log(g, null, `${monarch.name} est le monarque.`);
      drawCards(g, monarch, 1);
    }
  }
  // Rebond (702.88a) : au début de l'entretien, chaque sort exilé se relance gratuitement ou jamais.
  if (step === "upkeep" && (g.turn.upkeeps ?? 1) <= 1) offerRebound(g);
  // Herald's Horn : la carte du dessus va en main si c'est une créature du type choisi.
  if (step === "upkeep") {
    for (const p of activePlayers(g)) {
      for (const id of p.zones.battlefield) {
        const horn = g.cards[id]!;
        if (!horn.chosenType || !staticsOfKind(g, horn, "heraldsHorn").some((st) => st.kind === "heraldsHorn")) continue;
        const topId = p.zones.library[0];
        const top = topId ? g.cards[topId] : undefined;
        if (!top) continue;
        const data = g.cardData[top.cardId];
        const typeLine = data?.typeLine ?? "";
        if (/\bCreature\b/.test(typeLine) && typeLineHasCreatureType(typeLine, data?.oracleText ?? "", horn.chosenType)) {
          addRevealed(g, top, g.turnOrder);
          announceReveal(g, p.id, [top.instanceId]);
          moveCardTo(g, top.instanceId, "hand", "top");
          log(g, null, `${p.name} révèle ${cardName(g, liveCard(g, top))} avec ${cardName(g, horn)} et le met dans sa main.`);
        } else {
          log(g, null, `${p.name} regarde la carte du dessus de sa bibliothèque (${cardName(g, horn)}).`);
        }
      }
    }
  }
  // Archenemy (904.9) : juste après le début de sa première phase principale, un archenemy (chaque joueur en Supervillain Rumble, 904.12b-c) met en marche la machination du dessus
  // de sa pioche (action liée au tour, sans la pile ; « When you set this scheme in motion » se déclenche).
  if (step === "main1") {
    for (const p of activePlayers(g)) if (!p.hasConceded && isArchenemy(g, p.id)) setSchemeInMotion(g, p);
  }
  // Au début de la première phase principale, un marqueur de savoir sur chaque saga (règle 714.3b).
  if (step === "main1") {
    for (const p of activePlayers(g)) {
      for (const id of p.zones.battlefield) {
        const card = g.cards[id]!;
        if (card.faceDown || sagaChapters(g.cardData[card.cardId], card.faceIndex) === 0) continue;
        const from = card.counters["lore"] ?? 0;
        const mis = avecPoseur(p.id, () => addCounters(g, card, "lore", 1), true);
        if (mis === 0) continue;
        log(g, null, `${cardName(g, liveCard(g, card))} reçoit ${mis > 1 ? `${mis} marqueurs` : "un marqueur"} de savoir (${from + mis}).`);
      }
    }
  }
  // « Until your next turn » : les effets du joueur actif prennent fin au début de son tour.
  if (turnStart) {
    const active = new Set(activePlayers(g).map((p) => p.id));
    for (const id of active) endEffectsUntilTurnOf(g, id);
    // Jace, Architect of Thought : les capacités « until your next turn » (objets de la zone de commandement) prennent fin.
    for (const p of Object.values(g.players)) {
      for (const cid of [...p.zones.command]) {
        const c = g.cards[cid]!;
        if (!c.expiresTurnOf || !active.has(c.expiresTurnOf)) continue;
        p.zones.command = p.zones.command.filter((x) => x !== cid);
        delete g.cards[cid];
        log(g, null, `« ${g.cardData[c.cardId]?.oracleText ?? ""} » prend fin.`);
      }
    }
    for (const id of active) {
      const p = g.players[id]!;
      if (!p.untilNextTurn) continue;
      delete p.untilNextTurn;
      log(g, null, `Les effets « jusqu'à son prochain tour » sur ${p.name} prennent fin.`);
    }
  }
  // Le mana inutilisé disparaît entre deux étapes (règle 500.4).
  for (const p of Object.values(g.players)) {
    // Colossal Plow : le mana « gardé » survit aux changements d'étape jusqu'à la fin du tour.
    const kept = emptyPool();
    if (p.manaPersist?.turn === g.turn.number) {
      for (const k of Object.keys(kept) as ManaType[]) kept[k] = Math.min(p.manaPool[k], p.manaPersist.mana[k]);
      p.manaPersist = { turn: g.turn.number, mana: { ...kept } };
    } else delete p.manaPersist;
    // Firebending : le mana « jusqu'à la fin du combat » survit aux étapes de combat seulement.
    if (p.manaCombat?.turn === g.turn.number && ["beginCombat", "declareAttackers", "declareBlockers", "combatDamage", "endCombat"].includes(step)) {
      for (const k of Object.keys(kept) as ManaType[]) kept[k] = Math.max(kept[k], Math.min(p.manaPool[k], p.manaCombat.mana[k]));
      p.manaCombat = { turn: g.turn.number, mana: Object.fromEntries((Object.keys(kept) as ManaType[]).map((k) => [k, Math.min(p.manaPool[k], p.manaCombat!.mana[k])])) as ManaPool };
    } else delete p.manaCombat;
    // Leyline Tyrant : ce mana reste (106.4).
    for (const { s } of statiquesActifs(g, p.id, "manaGarde")) kept[s.couleur] = p.manaPool[s.couleur];
    if (p.snowMana) {
      const snow = emptyPool();
      for (const k of Object.keys(snow) as ManaType[]) snow[k] = Math.min(p.snowMana[k], kept[k]);
      p.snowMana = snow;
    }
    if (p.originMana) {
      for (const o of Object.keys(p.originMana) as ManaOrigin[]) {
        const pool = p.originMana[o]!;
        for (const k of Object.keys(pool) as ManaType[]) pool[k] = Math.min(pool[k], kept[k]);
      }
    }
    // Horizon Stone, Kruphix : « If you would lose unspent mana, that mana becomes colorless instead » (106.4, 614.1a).
    let perdu = (Object.keys(kept) as ManaType[]).reduce((n, k) => n + p.manaPool[k] - kept[k], 0);
    const devient = perdu > 0 ? statiquesActifs(g, p.id, "manaDevientIncolore")[0] : undefined;
    if (devient) {
      kept[devient.s.couleur ?? "C"] += perdu;
      log(g, null, `${p.name} garde ${perdu} mana, devenu ${devient.s.couleur ? NOM_DU_MANA[devient.s.couleur] : "incolore"}.`);
      perdu = 0;
    }
    perdu += (p.restrictedMana ?? []).filter((r) => r.persistTurn !== g.turn.number).length;
    p.manaPool = kept;
    // Karn, Legacy Reforged : le mana réservé qui « reste jusqu'à la fin du tour » survit aux étapes.
    const keptRestricted = (p.restrictedMana ?? []).filter((r) => r.persistTurn === g.turn.number);
    if (keptRestricted.length > 0) p.restrictedMana = keptRestricted;
    else delete p.restrictedMana;
    delete p.manaRiders;
    if (perdu > 0 && !p.hasConceded) {
      for (const _ of statiquesActifs(g, undefined, "manaPerduBlesse")) {
        log(g, null, `${p.name} perd ${perdu} mana non dépensé.`);
        changeLife(g, p.id, -perdu);
      }
    }
  }
  switch (step) {
    case "beginCombat":
      g.combat = newCombat();
      if (g.delayedTriggers?.some((d) => d.ceCombat)) g.delayedTriggers = g.delayedTriggers.filter((d) => !d.ceCombat);
      break;
    case "declareAttackers": {
      // Aucune créature ne peut attaquer : la déclaration (vide) se fait d'office.
      const combat = g.combat;
      if (!combat) break;
      const players = activePlayers(g);
      const able = players.some((p) => p.zones.battlefield.some((id) => canAttack(g, g.cards[id]!)));
      const foes = g.turnOrder.some((id) => !g.players[id]!.hasConceded && !isActivePlayer(g, id));
      if (!able || !foes) {
        combat.attackersDeclared = true;
        if (players.length === 0) log(g, null, "Personne n'attaque : le joueur actif a quitté la partie (800.4j).");
        else log(g, null, `${names(players)} n'${players.length > 1 ? "ont" : "a"} aucune créature pouvant attaquer.`);
      } else choisirLesAttaquants(g);
      break;
    }
    case "declareBlockers": {
      // Ceux qui n'ont aucune créature capable de bloquer un attaquant n'ont rien à déclarer.
      const combat = g.combat;
      if (!combat) break;
      for (const p of pendingBlockers(g)) {
        const attackers = Object.entries(combat.attackers)
          .filter(([, d]) => defendingSide(g, d).includes(p.id))
          .map(([id]) => g.cards[id]!)
          .filter((c) => c?.zone === "battlefield");
        const able = p.zones.battlefield.some((id) => attackers.some((a) => canBlock(g, g.cards[id]!, a)));
        if (!able) {
          markBlocksDeclared(g, p.id);
          log(g, null, `${p.name} n'a aucune créature pouvant bloquer.`);
        }
      }
      break;
    }
    case "combatDamage":
      dealCombatDamage(g);
      break;
    case "main2":
      g.combat = null;
      break;
    case "cleanup":
      // Spider Climb, Lightning Reflexes : lancé hors vitesse de rituel, le permanent est sacrifié au prochain nettoyage.
      for (let card of Object.values(g.cards)) {
        if (!card.sacrificeAtCleanup) continue;
        card = editCardOf(g, card);
        delete card.sacrificeAtCleanup;
        if (card.zone === "battlefield") {
          log(g, null, `${cardName(g, card)} est sacrifié (lancé avec le flash hors vitesse de rituel).`);
          sacrificePermanent(g, card);
        }
      }
      // « Until the end of your next turn, you may play … » : la permission finit au nettoyage du prochain tour du lanceur.
      for (const card of Object.values(g.cards)) {
        const p = card.castPermission;
        if (!p?.untilNextTurnEnd || p.caster !== g.turn.activePlayerId || g.turn.number <= p.turn) continue;
        delete editCardOf(g, card).castPermission;
      }
      for (const p of Object.values(g.players)) {
        for (const cid of [...p.zones.command]) {
          const fin = g.cards[cid]?.expireFinDe;
          if (!fin || fin.playerId !== g.turn.activePlayerId || g.turn.number <= fin.apres) continue;
          p.zones.command = p.zones.command.filter((x) => x !== cid);
          log(g, null, `« ${g.cardData[g.cards[cid]!.cardId]?.oracleText ?? ""} » prend fin.`);
          delete g.cards[cid];
        }
      }
      // Les blessures et les effets « jusqu'à la fin du tour » disparaissent (règle 514.2).
      for (let card of Object.values(g.cards)) {
        // Copie à l'écriture : seulement les cartes qui ont quelque chose à effacer.
        if (card.damage === undefined && card.deathtouched === undefined && card.damagedBy === undefined && card.blesseePar === undefined && card.blockRequirements === undefined && card.regenerationShield === undefined && card.ptBoost === undefined && card.ptBoostFrom === undefined && card.ptSwitches === undefined && card.crewed === undefined && card.crewedBy === undefined && card.saddled === undefined && card.saddledBy === undefined && !card.tempCopyRevert && !(card.animated && !card.animated.forever && !card.animated.untilTurnOf)) continue;
        card = editCardOf(g, card);
        delete card.damage;
        delete card.deathtouched;
        delete card.damagedBy;
        delete card.blesseePar;
        delete card.sourcesDeBlessures;
        delete card.blockRequirements;
        delete card.regenerationShield;
        delete card.regenerationSuite;
        { delete card.ptBoost; delete card.ptBoostFrom; }
        delete card.ptSwitches;
        delete card.crewed;
        delete card.crewedBy;
        delete card.saddled;
        delete card.saddledBy;
        delete card.saddledGone;
        if (card.tempCopyRevert) {
          card.cardId = card.tempCopyRevert;
          delete card.tempCopyRevert;
          if (card.copyBaseId === card.cardId) delete card.copyBaseId;
        }
        if (card.animated && !card.animated.forever && !card.animated.untilTurnOf) delete card.animated;
      }
      // 514.2 : les préventions « jusqu'à la fin du tour » prennent fin ; celles « until your next turn » restent (`endEffectsUntilTurnOf`).
      // « For as long as ~ remains on the battlefield » : tant que l'objet est là.
      const dure = (p: DamagePrevention) => !!p.untilTurnOf || !!p.tantQueReste?.every((x) => g.cards[x.id]?.zone === "battlefield" && (g.cards[x.id]!.moves ?? 0) === x.moves);
      if (g.damagePreventions?.some(dure)) g.damagePreventions = g.damagePreventions.filter(dure);
      else delete g.damagePreventions;
      if (g.damageModifiers?.some((d) => d.untilTurnOf)) g.damageModifiers = g.damageModifiers.filter((d) => d.untilTurnOf);
      else delete g.damageModifiers;
      delete g.graveyardReplaces;
      delete g.enterControls;
      delete g.prochainesEnCopies;
      delete g.drawShields;
      delete g.statiquesTour;
      delete g.detruitesAuLieu;
      delete g.damageUnpreventableTurn;
      delete g.sansRegleLegendesTour;
      g.damageRedirects = g.damageRedirects?.filter((r) => r.jusquAuTourDe);
      if (!g.damageRedirects?.length) delete g.damageRedirects;
      // Fin des effets « jusqu'à la fin du tour » (514.2), contrôle compris (Dihada −11) : le contrôleur est recalculé.
      endTurnEffects(g);
      syncControl(g);
      delete g.manaBonuses;
      break;
  }
  if (!g.settings.autoTurnActions) return;
  const players = activePlayers(g);
  switch (step) {
    case "untap":
      // Brine Elemental : « skips their next untap step » : rien ne se dégage pour ce joueur à cette étape (500.11).
      // Stasis : « Players skip their untap steps » ; le saut unique attend alors la prochaine étape qui aurait lieu (614.10a).
      for (const p of players.filter((x) => (x.skipUntapSteps ?? 0) > 0 || etapeSauteeParStatique(g, x.id, "untap"))) {
        if (!etapeSauteeParStatique(g, p.id, "untap") && --p.skipUntapSteps! <= 0) delete p.skipUntapSteps;
        log(g, null, `${p.name} passe son étape de dégagement.`);
        players.splice(players.indexOf(p), 1);
      }
      // « doesn't untap during its controller's next untap step » : l'étape de ces joueurs est consommée, même pour un permanent déjà dégagé.
      const skippedNow = new Set<string>();
      for (const other of Object.values(g.cards)) {
        if (other.zone !== "battlefield" || !other.skipUntap || !players.some((p) => p.id === other.skipUntap!.player)) continue;
        skippedNow.add(other.instanceId);
        if (other.skipUntap.steps > 1) other.skipUntap.steps--;
        else delete other.skipUntap;
      }
      // Winter Orb : « players can't untap more than one land during their untap steps » : le joueur choisit lequel (502.3).
      // Les limites sont celles du début de l'étape : tous les permanents se dégagent en même temps.
      const limites = new Map(players.map((p) => [p.id, limitesDeDegagement(g, p.id)]));
      for (const p of players) {
        const canUntap: string[] = [];
        for (const id of p.zones.battlefield) {
          const c = g.cards[id]!;
          // « doesn't untap during your untap step » (Traxos, Claustrophobia), « …next untap step » (Ojutai's Breath).
          if (c.tapped && (doesntUntap(g, c) || skippedNow.has(id) || untapHeld(g, c))) {
            log(g, null, `${cardName(g, c)} ne se dégage pas.`);
            continue;
          }
          // 502.3 : « You may choose not to untap ~ during your untap step » (The Pandorica, Vedalken Shackles) : le contrôleur décide
          // pendant l'étape ; un choix fait d'avance dans le menu de la carte (`stayTapped`) vaut réponse « laisser engagé ».
          if (c.tapped && mayStayTapped(g, c)) {
            const keep = c.stayTapped || askReplacementChoice(p.id, `Étape de dégagement : dégager ${cardName(g, c)} ?`, [{ id: "untap", label: "Dégager" }, { id: "keep", label: "Laisser engagé" }], "untap") === "keep";
            if (keep) {
              log(g, null, `${p.name} choisit de ne pas dégager ${cardName(g, c)}.`);
              continue;
            }
          }
          canUntap.push(id);
        }
        const refuses = new Set<string>();
        for (const l of limites.get(p.id)!) {
          const concernes = canUntap.filter((id) => !refuses.has(id) && g.cards[id]!.tapped && matchesFilter(g, g.cards[id]!, l.filter, l.source));
          if (concernes.length <= l.max) continue;
          const nom = cardName(g, l.source);
          const gardes: string[] = [];
          for (let n = 1; n <= l.max; n++) {
            const reste = concernes.filter((id) => !gardes.includes(id));
            gardes.push(askReplacementChoice(p.id, `Étape de dégagement : quel permanent dégager (${l.max > 1 ? `${n} sur ${l.max}` : "un seul"}, ${nom}) ?`, reste.map((id) => ({ id, label: cardName(g, g.cards[id]!) })), reste[0]!));
          }
          for (const id of concernes) if (!gardes.includes(id)) refuses.add(id);
          log(g, null, `${p.name} ne dégage que ${gardes.map((id) => cardName(g, g.cards[id]!)).join(", ")} (${nom}).`);
        }
        for (const id of canUntap) {
          if (refuses.has(id)) continue;
          untap(g, g.cards[id]!);
        }
      }
      if (players.length > 0) log(g, null, `${names(players)} ${players.length > 1 ? "dégagent leurs" : "dégage ses"} permanents.`);
      // Drumbellower, Unwinding Clock : les autres joueurs dégagent aussi ces permanents.
      for (const id of g.turnOrder) {
        const other = g.players[id]!;
        if (other.hasConceded || players.some((p) => p.id === id)) continue;
        const list = untapDuringOthers(g, id);
        for (const c of list) {
          if (doesntUntap(g, c)) continue;
          untap(g, c);
        }
        if (list.length > 0) log(g, null, `${other.name} dégage ${list.map((c) => cardName(g, c)).join(", ")} pendant l'étape de dégagement de ${names(players)}.`);
      }
      break;
    case "draw":
      if (skipsFirstDraw(g)) {
        log(g, null, `${names(players)} ne ${players.length > 1 ? "piochent" : "pioche"} pas au premier tour.`);
      } else {
        for (const p of players) drawCards(g, p, 1);
      }
      break;
    case "cleanup":
      for (const p of players) {
        const excess = p.zones.hand.length - maxHandSizeOf(g, p.id);
        if (excess > 0 && !hasNoMaxHandSize(g, p.id)) {
          log(g, null, `${p.name} a ${p.zones.hand.length} cartes en main et doit en défausser ${excess} (maximum ${maxHandSizeOf(g, p.id)}).`);
        }
      }
      break;
  }
}

/** 723 : « You control target opponent during their next combat phase » : le dernier effet résolu l'emporte (723.7). */
function controleDuCombat(g: GameState): void {
  const actifs = new Set(activePlayers(g).map((p) => p.id));
  const pris = (g.turnControlPending ?? []).filter((c) => c.combat && actifs.has(c.controlledId));
  if (pris.length === 0) return;
  g.turnControlPending = g.turnControlPending!.filter((c) => !pris.includes(c));
  if (g.turnControlPending.length === 0) delete g.turnControlPending;
  const controle = pris.reverse().find((c) => !g.players[c.controllerId]?.hasConceded);
  if (!controle) return;
  g.turnControl = { ...controle, ...(g.turnControl ? { avant: g.turnControl } : {}) };
  log(g, null, `${g.players[controle.controllerId]!.name} contrôle ${g.players[controle.controlledId]!.name} pendant cette phase de combat : il prend toutes ses décisions.`);
}
