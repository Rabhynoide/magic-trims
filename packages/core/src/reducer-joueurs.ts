import { editCard, editCardOf, liveCard } from "./etat-copie.js";
import { areTeammates, teamOf, turnDriverId } from "./modes.js";
import { aStatiqueImprime, cantLoseGame, cantWinGame, staticsOf, staticsOfData } from "./statics.js";
import { battlefield } from "./statics-acces.js";
import { exilePermissionHolds } from "./reducer-sorts.js";
import { type CardInstance, type GameState, type PlayerId, type PlayerState } from "./types.js";
import { activePlayers } from "./reducer-verification.js";
import { cardName, log, logGameEnd, names, setMonarch, takeInitiative } from "./reducer-divers.js";
import { emit, nextActivePlayer } from "./reducer-instances.js";
import { moveCardTo } from "./reducer-zones.js";
import { resolveTop, syncControl } from "./reducer-pile.js";
import { removeAttacker } from "./reducer-combat.js";
import { startTurn } from "./reducer-etapes.js";
import { abilityEffects, emplacementsCibles, legalTargets, obligatoires, PROLIFERATE_PLAYER, resolveAbility } from "./reducer-cibles.js";
import { fixerNombresDeCibles } from "./effects-types.js";
import { askReplacementChoice } from "./replacement.js";
import { opponentsOf } from "./reducer-degats.js";
import { applySpellEffects } from "./reducer-effets.js";
import { checkStateBasedActionsInner } from "./reducer-marqueurs.js";

/**
 * Des joueurs quittent la partie (abandon ou défaite). Avec les règles, leurs
 * cartes la quittent aussi (règle 800.4a) : on les range dans leur exil ; les
 * effets qui leur donnaient le contrôle d'objets prennent fin ; leurs capacités
 * et copies sur la pile cessent d'exister ; ce qu'ils contrôlent encore est
 * exilé. Si c'était leur tour, le tour passe au suivant.
 */
/**
 * Rebond (702.88a) : une carte exilée par rebond est proposée à son propriétaire au début de son entretien,
 * une à la fois (`pendingCast`). Appelée à l'entrée de l'entretien puis après chaque réponse.
 */
export function offerRebound(g: GameState): void {
  if (g.pendingCast || g.turn.step !== "upkeep") return;
  for (const p of activePlayers(g)) {
    for (const id of p.zones.exile) {
      const c = editCard(g, id);
      if (c.rebound !== p.id) continue;
      delete c.rebound;
      c.castPermission = { free: true, turn: g.turn.number, step: "upkeep", ignoreTiming: true, reason: "rebond" };
      g.pendingCast = { cardId: c.instanceId, playerId: p.id, declined: "stay" };
      log(g, null, `${p.name} peut relancer ${cardName(g, c)} depuis l'exil sans payer son coût (rebond) ; sinon elle reste exilée.`);
      return;
    }
  }
}


/**
 * Everybody Lives! (104.3, 104.2) : les joueurs qui ne peuvent pas perdre la partie ce tour restent en lice ; si le gagnant
 * annoncé (`winner`) ne peut pas gagner, personne ne perd. La concession reste toujours possible (104.3a).
 */
export function gameLosers(g: GameState, losers: PlayerState[], winner?: PlayerState): PlayerState[] {
  if (winner && cantWinGame(g, winner.id)) {
    if (losers.length > 0) log(g, null, `${winner.name} ne peut pas gagner la partie ce tour.`);
    return [];
  }
  const kept = losers.filter((p) => cantLoseGame(g, p.id));
  if (kept.length > 0) log(g, null, `${names(kept)} ne ${kept.length > 1 ? "peuvent" : "peut"} pas perdre la partie ce tour.`);
  return losers.filter((p) => !cantLoseGame(g, p.id));
}


export function leaveGame(g: GameState, leaving: PlayerState[]): void {
  for (const p of leaving) p.hasConceded = true;
  for (const p of leaving) emit(g, { type: "playerLost", playerId: p.id });
  // Dernière équipe en lice : la victoire est dite dans le journal (le joueur n'a pas à la deviner).
  const over = evaluateOutcomeOver(g);
  if (over) {
    const alive = g.turnOrder.filter((id) => !g.players[id]!.hasConceded).map((id) => g.players[id]!);
    if (alive.length > 0) logGameEnd(g, `${names(alive)} ${alive.length > 1 ? "gagnent" : "gagne"} la partie.`);
  }
  // Le monarque quitte la partie : le joueur actif le devient, ou le suivant dans l'ordre du tour si c'est lui qui part (règle 724.4).
  // L'initiative quitte la partie avec son joueur : le joueur actif la prend, ou le suivant (725.4).
  // La partie est finie (104.1) : plus rien ne passe d'un joueur à l'autre (sinon « X devient le monarque » suit l'annonce de la victoire).
  if (over) {
    if (g.initiative && leaving.some((p) => p.id === g.initiative)) delete g.initiative;
    if (g.monarch && leaving.some((p) => p.id === g.monarch)) delete g.monarch;
  }
  if (g.initiative && leaving.some((p) => p.id === g.initiative)) {
    const from = Math.max(0, g.turnOrder.indexOf(g.turn.activePlayerId));
    const next = [...g.turnOrder.slice(from), ...g.turnOrder.slice(0, from)].map((id) => g.players[id]!).find((p) => !p.hasConceded);
    delete g.initiative;
    if (next) takeInitiative(g, next.id);
  }
  if (g.monarch && leaving.some((p) => p.id === g.monarch)) {
    const from = Math.max(0, g.turnOrder.indexOf(g.turn.activePlayerId));
    const next = [...g.turnOrder.slice(from), ...g.turnOrder.slice(0, from)].map((id) => g.players[id]!).find((p) => !p.hasConceded);
    delete g.monarch;
    if (next) setMonarch(g, next.id);
  }
  const ids = new Set(leaving.map((p) => p.id));
  for (let card of Object.values(g.cards)) {
    // Un objet peut cesser d'exister en route (un jeton, une copie ou une capacité liée à une carte déjà partie) : on ne le revoit pas.
    card = liveCard(g, card);
    if (g.cards[card.instanceId] !== card) continue;
    if (card.zone === "exile" && ids.has(card.ownerId) && card.castPermission) {
      // 800.4a : ses cartes en exil quittent aussi la partie : plus personne ne peut les jouer.
      card = editCardOf(g, card);
      delete card.castPermission;
    }
    if (card.zone === "exile" || card.zone === "planarDeck" || card.zone === "plane") continue;
    if (ids.has(card.ownerId)) {
      // Ses capacités et copies sur la pile cessent d'exister plus bas (dites dans le journal).
      if (card.zone === "stack" && (card.ability || card.spellCopy) && ids.has(card.controllerId)) continue;
      if (card.zone !== "library" && card.zone !== "schemes") moveCardTo(g, card.instanceId, "exile", "top");
    }
  }
  // 800.4a : les effets qui donnent à un joueur qui part le contrôle d'objets prennent fin ; les permanents reviennent au contrôleur suivant.
  if (g.continuousEffects) g.continuousEffects = g.continuousEffects.filter((e) => !(e.mod.kind === "control" && ids.has(e.mod.playerId)));
  // 800.4a : les capacités déclenchées retardées que contrôlait un joueur qui part cessent d'exister.
  if (g.delayedTriggers) g.delayedTriggers = g.delayedTriggers.filter((d) => !ids.has(d.controllerId));
  if (g.delayedTriggers?.length === 0) delete g.delayedTriggers;
  // Les permanents qu'un effet de contrôle avait donnés à un joueur qui part reviennent au contrôleur suivant (couche 2).
  syncControl(g);
  // 800.4a : les objets de la pile qui ne sont pas des cartes (capacités, copies) et que contrôlait un joueur qui part cessent d'exister ;
  // les autres objets qu'il contrôle encore (sorts d'un autre propriétaire, permanents mis sous son contrôle sans effet de contrôle) sont exilés.
  const gone: string[] = [];
  const exiled: string[] = [];
  for (let card of Object.values(g.cards)) {
    card = liveCard(g, card);
    if (g.cards[card.instanceId] !== card) continue;
    if ((card.zone !== "stack" && card.zone !== "battlefield" && card.zone !== "phasedOut") || !ids.has(card.controllerId)) continue;
    (card.ability || card.spellCopy ? gone : exiled).push(cardName(g, card));
    moveCardTo(g, card.instanceId, "exile", "top");
  }
  if (gone.length > 0) log(g, null, `${names(leaving)} ${leaving.length > 1 ? "quittent" : "quitte"} la partie : ${gone.join(", ")} ${gone.length > 1 ? "cessent" : "cesse"} d'exister (800.4a).`);
  if (exiled.length > 0) log(g, null, `${names(leaving)} ${leaving.length > 1 ? "quittent" : "quitte"} la partie : ${exiled.join(", ")} ${exiled.length > 1 ? "sont exilés" : "est exilé"} (800.4a).`);
  if (g.combat) {
    for (const [id, defender] of Object.entries(g.combat.attackers)) {
      if (ids.has(defender)) removeAttacker(g.combat, id);
    }
  }
  const active = g.players[g.turn.activePlayerId]!;
  if (active.hasConceded) {
    const stillActive = g.settings.sharedTurns
      ? teamOf(g, active.id).find((id) => !g.players[id]!.hasConceded)
      : undefined;
    if (stillActive) {
      g.turn.activePlayerId = stillActive;
    } else {
      const next = nextActivePlayer(g, active.id);
      // Partie finie : on donne la main sans dérouler de nouveau tour.
      if (next !== null && evaluateOutcomeOver(g)) g.turn.activePlayerId = next;
      else if (next !== null) {
        // 800.4j : le tour continue jusqu'au bout sans joueur actif ; le suivant dans l'ordre du tour reçoit la priorité et fait avancer les étapes.
        log(g, null, `Le tour de ${active.name} continue sans joueur actif : ${g.players[turnDriverId(g)]!.name} reçoit la priorité à sa place (800.4j).`);
        if (g.priority && g.players[g.priority.playerId]!.hasConceded) g.priority.playerId = turnDriverId(g);
      } else if (next !== null) startTurn(g, next);
    }
  }
}


/**
 * 800.4g : un objet demande un choix à un joueur qui a quitté la partie. Si ce choix ne porte que sur des objets de ce joueur
 * (sa main, ses permanents, son vote), il n'a plus d'objet et l'effet reprend sans lui ; sinon, le contrôleur de l'objet choisit
 * un autre joueur pour le faire (un autre adversaire si le joueur parti était son adversaire, si possible).
 */
export function settleLeftChoices(g: GameState): void {
  // Cibles d'une capacité au choix d'un joueur parti (Bladegriff Prototype : le joueur blessé éliminé par ces blessures) : 800.4g, un autre
  // adversaire du contrôleur les choisit s'il en reste (le contrôleur désigne lequel), sinon le contrôleur.
  for (const id of g.stack) {
    const c = g.cards[id];
    const chooser = c?.ability?.needsTargets ? c.ability.targetChooser : undefined;
    if (!c || !chooser || !g.players[chooser]?.hasConceded || g.players[c.controllerId]?.hasConceded) continue;
    const autres = opponentsOf(g, c.controllerId).filter((p) => p.id !== chooser);
    const next =
      autres.length <= 1
        ? (autres[0]?.id ?? c.controllerId)
        : askReplacementChoice(c.controllerId, `${g.players[chooser]!.name} a quitté la partie : quel adversaire choisit les cibles de la capacité de ${c.ability!.sourceName} à sa place ?`, autres.map((p) => ({ id: p.id, label: p.name })), autres[0]!.id);
    const card = editCardOf(g, c);
    card.ability = { ...card.ability!, targetChooser: next };
    log(g, null, `${g.players[chooser]!.name} a quitté la partie : ${g.players[next]!.name} choisit les cibles de la capacité de ${card.ability.sourceName} à sa place (800.4g).`);
  }
  // 603.3d : une capacité déclenchée qui attend ses cibles et n'en a plus aucune de légale (les objets du joueur parti) est retirée de la pile.
  for (const id of g.turnOrder.some((p) => g.players[p]!.hasConceded) ? [...g.stack] : []) {
    const c = g.cards[id];
    if (!c?.ability?.needsTargets || g.players[c.controllerId]?.hasConceded) continue;
    const effects = abilityEffects(g, c);
    const specs = emplacementsCibles(g, fixerNombresDeCibles(effects?.targets ?? [], c.ability.nombresDeCibles), c.controllerId);
    if (obligatoires(specs).every((i) => legalTargets(g, specs[i]!, c.controllerId, id).length > 0)) continue;
    log(g, null, `Capacité de ${c.ability.sourceName} : plus aucune cible légale, elle est retirée de la pile (603.3d).`);
    g.stack = g.stack.filter((x) => x !== id);
    delete g.cards[id];
  }
  const retried = new Set<string>();
  for (let guard = 0; guard < 20; guard++) {
    let card = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice && g.players[c.cardChoice.playerId ?? c.controllerId]?.hasConceded);
    if (!card) return;
    const pending = card.cardChoice!;
    const gone = g.players[pending.playerId ?? card.controllerId]!;
    const controller = g.players[card.controllerId]!;
    if (controller.hasConceded) return;
    // 800.4f : un coût que le joueur parti devait payer (ou choisir de payer) n'est pas payé.
    if (pending.payMana) {
      log(g, null, `${gone.name} a quitté la partie : le coût de ${cardName(g, card)} n'est pas payé (800.4f).`);
      card = editCardOf(g, card);
      card.choices = { ...(card.choices ?? {}), [pending.index]: [] };
      delete card.cardChoice;
      if (card.ability) resolveAbility(g, card);
      else resolveTop(g, card.instanceId);
      continue;
    }
    const live = pending.options.filter((id) => {
      if (id.startsWith(PROLIFERATE_PLAYER)) return !g.players[id.slice(PROLIFERATE_PLAYER.length)]?.hasConceded;
      const c = g.cards[id];
      if (!c) return id.includes(":");
      return !g.players[c.ownerId]?.hasConceded;
    });
    // « Perdre 2 PV (la capacité elle-même) ou défausser une carte » : le choix ne portait que sur les objets et les points de vie du joueur parti.
    const lesSiens = pending.options.length > 1 && live.length === 1 && live[0] === card.instanceId;
    if (pending.kind === "vote" || live.length === 0 || lesSiens) {
      // L'effet reprend sans lui (les joueurs encore en lice sont recomptés) ; si la même question lui revient, elle reste sans réponse.
      const key = `${card.instanceId}:${pending.index}`;
      if (!retried.has(key)) log(g, null, `${gone.name} a quitté la partie : son choix pour ${cardName(g, card)} n'a plus d'objet (800.4a).`);
      if (retried.has(key)) card.choices = { ...(card.choices ?? {}), [pending.index]: [] };
      retried.add(key);
      card = editCardOf(g, card);
      delete card.cardChoice;
      if (card.ability) resolveAbility(g, card);
      else resolveTop(g, card.instanceId);
      continue;
    }
    const inGame = g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded);
    const wasOpponent = gone.id !== controller.id && !areTeammates(g, gone.id, controller.id);
    const foes = opponentsOf(g, controller.id);
    const candidates = wasOpponent && foes.length > 0 ? foes : inGame;
    const original = { ...pending, options: live };
    if (candidates.length === 1) {
      card = editCardOf(g, card);
      card.cardChoice = { ...original, playerId: candidates[0]!.id };
      log(g, null, `${gone.name} a quitté la partie : ${candidates[0]!.name} fait son choix pour ${cardName(g, card)} (800.4g).`);
      return;
    }
    card = editCardOf(g, card);
    card.cardChoice = {
      index: pending.index,
      options: candidates.map((p) => `${PROLIFERATE_PLAYER}${p.id}`),
      min: 1,
      max: 1,
      label: `${gone.name} a quitté la partie : choisis ${wasOpponent && foes.length > 0 ? "l'adversaire" : "le joueur"} qui fait son choix à sa place (« ${pending.label} »)`,
      playerId: controller.id,
      reassign: original,
    };
    log(g, null, `${gone.name} a quitté la partie : ${controller.name} choisit qui fait son choix pour ${cardName(g, card)} (800.4g).`);
    return;
  }
}


/** La partie est-elle finie (une seule équipe en lice) ? */
export function evaluateOutcomeOver(g: GameState): boolean {
  const alive = g.turnOrder.filter((id) => !g.players[id]!.hasConceded);
  return alive.length === 0 || g.teams.filter((t) => t.some((id) => alive.includes(id))).length <= 1;
}


/**
 * Actions d'état (règle 704), vérifiées après chaque action jusqu'à ce que
 * plus rien ne change. Les blessures mortelles s'appliquent toujours ; le
 * reste seulement quand l'hôte fait respecter les règles.
 */
/**
 * Vitesse (702.179) : une fois par tour, quand un adversaire du joueur actif perd des points de vie pendant son tour,
 * la vitesse du joueur actif (de 1 à 3) augmente de 1. La vitesse ne diminue jamais.
 */
export function speedUp(g: GameState, loserId: PlayerId): void {
  const active = g.players[g.turn.activePlayerId];
  if (!active || active.speed === undefined || active.speed < 1 || active.speed >= 4 || active.speedUpTurn === g.turn.number) return;
  if (loserId === active.id || areTeammates(g, loserId, active.id)) return;
  // « This ability triggers only once each turn » : c'est une capacité déclenchée de la désignation de vitesse.
  active.speedUpTurn = g.turn.number;
  emit(g, { type: "speedTrigger", playerId: active.id });
}


/** Start your engines! (702.179a) : un joueur sans vitesse qui contrôle un permanent avec ce mot-clé a une vitesse de 1. */
export function startEngines(g: GameState): void {
  for (const card of Object.values(g.cards)) {
    if (card.zone !== "battlefield" || card.faceDown) continue;
    const p = g.players[card.controllerId];
    if (!p || p.speed !== undefined) continue;
    const data = g.cardData[card.cardId];
    if (!/^Start your engines!/im.test(data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "")) continue;
    p.speed = 1;
    log(g, null, `${p.name} démarre ses moteurs : sa vitesse est de 1 (${cardName(g, card)}).`);
  }
}


/**
 * 615.5 : la suite d'une prévention a lieu juste après l'événement de blessures (pas de pile) : « that much » vaut les blessures prévenues,
 * « that source's controller » le contrôleur de leur source. Les cibles choisies à la résolution doivent être encore là.
 */
export function runPreventionFollowUps(g: GameState): void {
  const queue = g.preventionFollowUps;
  if (!queue?.length) return;
  delete g.preventionFollowUps;
  // 615.13 : « When damage is prevented this way » se déclenche une fois par événement, pour le total des blessures prévenues en même temps.
  const items: typeof queue = [];
  for (const q of queue) {
    const same = q.followUp.effects.every((e) => e.type === "reflexive") && items.find((o) => o.followUp.source.instanceId === q.followUp.source.instanceId && JSON.stringify(o.followUp.effects) === JSON.stringify(q.followUp.effects) && (o.sourcePlayerId === q.sourcePlayerId || !JSON.stringify(q.followUp.effects).includes('"target":"event"')));
    if (same) same.amount += q.amount;
    else items.push({ ...q });
  }
  for (const { followUp, amount, sourcePlayerId, sourceCardId, replaced } of items) {
    const base = followUp.source;
    const ability = base.ability ?? { sourceId: base.instanceId, sourceName: cardName(g, base), text: "", index: -1, faceIndex: 0 };
    const src: CardInstance = { ...base, ability: { ...ability, eventAmount: amount, eventPlayerId: sourcePlayerId, ...(sourceCardId ? { eventCardId: sourceCardId } : {}) } };
    const legal = followUp.targets.map((t, i) => followUp.legal[i] === true && (t.kind === "player" ? !!g.players[t.id] && !g.players[t.id]!.hasConceded : g.cards[t.id]?.zone === "battlefield" || g.cards[t.id]?.zone === "stack"));
    if (!replaced) log(g, null, `${ability.sourceName} : ${amount} blessure${amount > 1 ? "s" : ""} prévenue${amount > 1 ? "s" : ""}.`);
    applySpellEffects(g, src, followUp.effects, followUp.targets, legal);
  }
}


/**
 * Emblème de Tibalt, Cosmic Impostor : « You may play cards exiled with Tibalt » : chaque carte exilée avec l'objet lié à l'emblème (`exileLink`)
 * reçoit la permission de son propriétaire d'emblème (jouer, terrains compris ; mana de n'importe quelle couleur), tant qu'elle reste exilée.
 */
export function emblemExilePermissions(g: GameState): void {
  for (const p of Object.values(g.players)) {
    if (p.hasConceded) continue;
    for (const id of p.zones.command) {
      const emblem = g.cards[id];
      if (!emblem?.exileLink) continue;
      const st = staticsOfData(g.cardData[emblem.cardId], 0).find((s) => s.kind === "playExiledLinked");
      if (st?.kind !== "playExiledLinked") continue;
      for (const c of Object.values(g.cards)) {
        if (c.zone !== "exile" || c.exiledWith !== emblem.exileLink || c.faceDown || c.castPermission) continue;
        c.castPermission = { free: false, turn: g.turn.number, reason: cardName(g, emblem), lands: true, lasting: true, caster: p.id, ...(st.anyColor ? { anyColor: true } : {}) };
      }
    }
  }
}


/**
 * Draugr Necromancer : « You may cast spells from among cards in exile your opponents own with ice counters on them » : chaque carte exilée
 * d'un adversaire qui porte ce marqueur reçoit la permission du contrôleur de la source, tant que la source reste sur le champ de bataille
 * (sorts seulement, pas de terrain) ; une permission encore valable n'est pas remplacée.
 */
export function exileCounterPermissions(g: GameState): void {
  for (const src of battlefield(g)) {
    if (!aStatiqueImprime(g, src, "playExiledLinked", "castExiledCounter")) continue;
    for (const st of staticsOf(g, src)) {
      // Valgavoth, Terror Eater : les cartes exilées avec ce permanent (607.2a) se jouent pendant le tour de son contrôleur, en PV pour un sort.
      if (st.kind === "playExiledLinked") {
        const me = src.controllerId;
        for (const c of Object.values(g.cards)) {
          if (c.zone !== "exile" || (c.faceDown && !st.faceDown) || c.exiledWith !== src.instanceId || c.spellCopy) continue;
          // « You may look at cards exiled with ~ » (406.3).
          if (c.faceDown && !c.revealedTo?.includes(me)) editCardOf(g, c).revealedTo = [...(c.revealedTo ?? []), me];
          const held = c.castPermission;
          if (held && held.whileOnBattlefield === src.instanceId && held.caster === me) continue;
          if (held && !held.whileOnBattlefield && exilePermissionHolds(g, c)) continue;
          editCardOf(g, c).castPermission = { free: false, turn: g.turn.number, reason: cardName(g, src), caster: me, whileOnBattlefield: src.instanceId, ...(st.castOnly ? {} : { lands: true }), ...(st.cond ? { when: { cond: st.cond, sourceId: src.instanceId } } : {}), ...(st.yourTurn ? { casterTurnOnly: true } : {}), ...(st.lifeForMv ? { lifeForMv: true } : {}), ...(st.anyColor ? { anyColor: true } : {}) };
        }
        continue;
      }
      if (st.kind !== "castExiledCounter") continue;
      const me = src.controllerId;
      for (const c of Object.values(g.cards)) {
        if (c.zone !== "exile" || c.faceDown || (c.counters[st.counter] ?? 0) <= 0 || (st.exiledByYou ? c.exiledBy !== me : c.ownerId === me || areTeammates(g, c.ownerId, me))) continue;
        // Une permission de cette même source se met à jour si son contrôleur a changé.
        if (c.castPermission && exilePermissionHolds(g, c) && !(c.castPermission.whileOnBattlefield === src.instanceId && c.castPermission.caster !== me)) continue;
        editCardOf(g, c).castPermission = { free: false, turn: g.turn.number, reason: cardName(g, src), caster: me, whileOnBattlefield: src.instanceId, ...(st.snowAnyColor ? { snowAnyColor: true } : {}), ...(st.lands ? { lands: true } : {}), ...(st.nonCreature ? { nonCreature: true } : {}), ...(st.anyColor ? { anyColor: true } : {}) };
      }
    }
  }
}


export function checkStateBasedActions(g: GameState): void {
  const outerBatch = g.zoneBatch;
  try {
    checkStateBasedActionsInner(g);
  } finally {
    if (outerBatch === undefined) delete g.zoneBatch;
    else g.zoneBatch = outerBatch;
  }
}
