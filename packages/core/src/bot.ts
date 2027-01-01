/**
 * Un adversaire simple, joué par l'hôte : il joue un terrain, lance ses
 * permanents les plus chers qu'il peut payer, attaque quand c'est sans
 * risque, bloque quand c'est rentable, et passe sinon.
 *
 * Il ne fait que des actions du moteur, validées comme celles d'un joueur.
 * Il n'applique pas les effets des cartes (le moteur ne les connaît pas
 * encore) : il lance donc surtout des permanents.
 */
import { blocageAFaire } from "./combat-choisi.js";
import { attaqueImposee, groupeConseille, trouverAttaque } from "./reducer-attaque-choisie.js";
import type { GameAction } from "./actions.js";
import { blockLimit, canAttack, canAttackFree, canBlockFree as canBlockAttacker, cantAttackPlayer, cantBlock, creatureStats, hasKeyword, isCreature, maxBlockersOf, minBlockersOf } from "./combat.js";
import { targetSetError } from "./effects-match.js";
import { fixerNombresDeCibles, isLegalTarget, placerCible, rangsFiables, spellEffectsOf, type Target } from "./effects.js";
import { abilitiesOf, stackAbilityEffects, stackTrigger } from "./triggers.js";
import { areTeammates, isActivePlayer, playersChoosingOpeningHand, teamOf, turnDriverId } from "./modes.js";
import { freezeState } from "./etat-copie.js";
import { attackDutyBreach, lesPlusRiches, permanentAttaquableSansTaxe } from "./reducer-tour.js";
import { abilityEffects, attackRequirementsObeyed, bestSingleAttack, forcedAttackFor, forcedPlayerAttackFor, tryAction, tryActionThrough, handSizeDiscards, legalModes, requiredBlocks } from "./reducer.js";
import { assignsDamageOf, permanentDefender } from "./reducer-combat.js";
import { payXMax } from "./reducer-effets.js";
import { exchangePairLegal, stackTargetSpecs } from "./reducer-cibles.js";
import { activeTurnControl, controlledToAct } from "./clock.js";
import { CANT_CREW } from "./restrictions-combat.js";
import { grantedTo, attackTaxFor, attackTaxPerCreature, combatDuties, landPlaysAllowed, crewCost, crewPower, goadersOf, maxOneCreature, isCreatureSubtype } from "./statics.js";
import { ATTACKS_A_PLAYER, ATTACKS_EACH_COMBAT } from "./text.js";
import { withLayerScope } from "./layers.js";
import type { CardInstance, CardInstanceId, GameState, PlayerId } from "./types.js";
import { availableManaUpperBound, lancerObligatoire, legalActions } from "./ia/coups.js";
import { copieDePileExcessive } from "./ia/garde-copies.js";
import { RE_TYPE_PERMANENT_NON_TERRAIN } from "./motifs-types.js";

function cardPower(g: GameState, id: string): number {
  const c = g.cards[id];
  return c && isCreature(g, c) ? creatureStats(g, c).power : -1;
}

/** La prochaine action du bot, ou `null` s'il n'a rien à faire pour l'instant. */
export function chooseBotAction(g: GameState, botId: PlayerId): GameAction | null {
  // Le bot ne modifie pas la partie (il essaie ses coups sur des copies) : les caractéristiques de chaque permanent ne sont calculées qu'une fois.
  return withLayerScope(g, () => chooseBotActionIn(g, botId));
}

function chooseBotActionIn(g: GameState, botId: PlayerId): GameAction | null {
  // Tour contrôlé (722) : un bot contrôlé ne décide plus ; un bot qui contrôle joue le tour de l'autre (le moteur transmet l'action au joueur contrôlé).
  const control = activeTurnControl(g);
  if (control?.controlledId === botId) return null;
  // Le bot ne fait que lire la partie (ses essais passent par `applyAction`, sur une copie) : les caractéristiques de
  // chaque permanent sont calculées une seule fois pour tout le choix (sinon, avec Jodah, un blocage coûte des secondes).
  return withLayerScope(g, () => {
    const own = botActionFor(g, botId);
    if (own || control?.controllerId !== botId || !controlledToAct(g)) return own;
    return botActionFor(g, control.controlledId);
  });
}

/** L'action serait-elle acceptée ? Pour un joueur dont un autre contrôle le tour, c'est le contrôleur qui la soumet (722). */
export function accepted(g: GameState, playerId: PlayerId, action: GameAction): boolean {
  // L'état est gelé (aucune action ne le modifie en place) : un essai refusé se voit alors sans copier la partie
  // (`refusalWithoutCopy`). Gelé au premier essai seulement : la plupart des choix du bot n'en font aucun.
  freezeState(g);
  const control = activeTurnControl(g);
  return tryActionThrough(g, { actorId: control?.controlledId === playerId ? control.controllerId : playerId, action }).ok;
}

function botActionFor(g: GameState, botId: PlayerId): GameAction | null {
  const me = g.players[botId];
  if (!me || me.hasConceded) return null;

  // Commandant : le bot le remet toujours dans la zone de commandement (903.9). Le moteur exige ce choix avant tout autre,
  // même le mana « any combination » en attente d'un autre joueur (sinon interblocage, #720).
  // Pendant un lancer en attente, le choix attend la fin de la résolution (903.9a, 704.3, #875).
  const mine = g.pendingCast ? undefined : g.commanderChoices?.find((c) => g.cards[c.cardId]?.ownerId === botId);
  if (mine) return { type: "commanderZone", cardId: mine.cardId, accept: true };
  if (g.commanderChoices?.length && !g.pendingCast) return null;

  // Mana « any combination » : le bot prend la première couleur permise (une fois les choix de commandant faits).
  if (g.pendingMana?.playerId === botId) return { type: "chooseMana", mana: Array(g.pendingMana.count).fill(g.pendingMana.allowed[0]!) };
  if (g.pendingMana) return null;

  // Psychic Paper : le nom et le type de la créature équipée, sans changement.
  if (g.nameTypeChoice?.playerId === botId) return defaultNameType(g);
  if (g.nameTypeChoice) return null;
  // Ordre des effets de remplacement (avant un lancer en attente : la question du coût d'un lancer le précède) : le bot prend l'ordre le plus favorable pour lui.
  if (g.replacementChoice?.playerId === botId) return { type: "chooseReplacement", optionId: g.replacementChoice.recommended };
  if (g.replacementChoice) return null;

  // Lancer pendant une résolution (cascade, suspension, Mindclaw Shaman…) : il lance le sort s'il le peut, sinon il y renonce.
  // Avant l'ordre des capacités déclenchées : elles ne vont sur la pile qu'à la fin de la résolution (603.3, #626).
  if (g.pendingCast?.playerId === botId) return pendingCastAction(g, botId) ?? lancerObligatoire(g, botId) ?? { type: "declineCast", cardId: g.pendingCast.cardId };
  if (g.pendingCast) return null;

  // Capacités déclenchées simultanées : le bot garde l'ordre actuel ; les autres actions attendent.
  const order = g.triggerOrder?.find((o) => o.playerId === botId);
  if (order) return { type: "orderTriggers", ids: [...order.ids] };
  if (g.triggerOrder?.length) return null;

  // Règle des légendes : le bot garde le plus récent.
  const legend = g.legendChoices?.find((c) => c.playerId === botId);
  if (legend) return { type: "keepLegend", cardId: legend.ids[legend.ids.length - 1]! };
  if (g.legendChoices?.length) return null;

  // Après un mulligan : les cartes les plus chères au-dessous.
  if (me.mulliganBottom > 0) {
    const sorted = [...me.zones.hand].sort((a, b) => manaValue(g, b) - manaValue(g, a));
    return { type: "bottomMulligan", cardIds: sorted.slice(0, me.mulliganBottom) };
  }
  // Main de départ : le bot repart d'une main sans terrain ou presque, ou n'ayant que des terrains (jusqu'à deux mulligans) ; puis il attend les autres.
  if (me.handKept === false) return { type: botShouldMulligan(g, me) ? "mulligan" : "keepHand" };
  if (playersChoosingOpeningHand(g).length > 0) return null;

  const decision = stackDecision(g, botId);
  if (decision) return decision;

  // Le bot ne répond jamais : il passe la priorité (pile non vide, ou avant
  // qu'un autre joueur avance dans son tour) et attend sinon.
  if (g.priority) {
    const holder = g.priority.playerId;
    if (holder === botId || (g.settings.sharedTurns && areTeammates(g, holder, botId))) {
      return { type: "passPriority" };
    }
    return null;
  }

  if (mustDeclareBlockers(g, botId)) {
    // Un blocage refusé par le moteur ne doit jamais figer le bot : repli sur « aucun blocage ».
    return blockWith(g, botId);
  }
  // Répartition des blessures de combat (510.1c-d) : le bot garde la répartition proposée par le moteur.
  const assign = g.turn.step === "combatDamage" ? damageToAssign(g, botId) : undefined;
  // Une répartition périmée (un bloqueur est parti du combat) est refusée : le moteur retire ce qui n'est plus à répartir.
  if (assign && accepted(g, botId, assign)) return assign;
  if (!isActivePlayer(g, botId)) {
    // 800.4j : le joueur actif est parti pendant son tour et le bot le remplace pour faire avancer les étapes (il ne joue rien de plus).
    if (!g.players[g.turn.activePlayerId]!.hasConceded || turnDriverId(g) !== botId) return null;
    if (g.turn.step === "declareBlockers" && waitingForBlockers(g)) return null;
    if (g.turn.step === "combatDamage" && waitingForDamage(g)) return null;
    return g.turn.step === "cleanup" ? { type: "passTurn" } : { type: "nextStep" };
  }

  if (assign) return { type: "nextStep" };
  // Un bloqueur de plusieurs attaquants : son contrôleur répartit ses blessures (510.1d).
  if (g.turn.step === "combatDamage" && waitingForDamage(g)) return null;

  // Tant que d'autres joueurs doivent finir leur mulligan ou bloquer, on attend.
  if (Object.values(g.players).some((p) => !p.hasConceded && p.mulliganBottom > 0)) return null;
  if (g.turn.step === "declareBlockers" && waitingForBlockers(g)) return null;

  switch (g.turn.step) {
    case "main1":
    case "main2": {
      // Taxe d'attaque adverse (Ghostly Prison, Propaganda, Sphere of Safety) : avant le combat, seulement un terrain ; les sorts
      // attendent la seconde phase principale, sinon le mana part avant l'attaque et plus personne n'attaque (#456).
      const candidates = mainPhaseCandidates(g, botId);
      const play = firstValid(g, botId, g.turn.step === "main1" && holdsManaForAttackTax(g, botId) ? candidates.filter((a) => a.type === "playLand") : candidates);
      if (play) return play;
      const crew = g.turn.step === "main1" ? crewAction(g, botId) : null;
      if (crew) return crew;
      return { type: "nextStep", to: g.turn.step === "main1" ? "declareAttackers" : "cleanup" };
    }
    case "declareAttackers":
      if (g.combat && !g.combat.attackersDeclared) {
        return { type: "declareAttackers", attackers: affordableAttacks(g, botId, chooseAttacks(g, botId)) };
      }
      return { type: "nextStep" };
    case "cleanup": {
      const excess = handSizeDiscards(g, botId);
      if (excess > 0) {
        // Défausse : d'abord les cartes les plus chères.
        const worst = [...me.zones.hand].sort((a, b) => manaValue(g, b) - manaValue(g, a)).slice(0, excess);
        return { type: "discardToHandSize", cardIds: worst };
      }
      return { type: "passTurn" };
    }
    default:
      return { type: "nextStep" };
  }
}

/**
 * Les choix en attente sur la pile pour ce joueur (cibles, « peut », cartes à
 * choisir, modes, regard) : la réponse la plus simple. Sert au bot et au chrono
 * de réflexion (réponse par défaut quand le temps est écoulé).
 */
export function stackDecision(g: GameState, botId: PlayerId): GameAction | null {
  // Ses capacités déclenchées qui attendent des cibles : un adversaire de préférence.
  // Mysterious Stranger : une copie lancée sans cibles (707.12) les choisit comme une capacité qui attend ses cibles.
  const blankCopy = g.stack.map((id) => g.cards[id]!).find((c) => c.newTargets && c.controllerId === botId && (c.targets ?? []).length === 0 && !c.ability);
  const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets && (c.ability.targetChooser ?? c.controllerId) === botId) ?? blankCopy;
  if (waiting) {
    // Les cibles des modes choisis comptent aussi (Retreat to Kazandu : « choose one — Put a +1/+1 counter on target creature »).
    const specs = (waiting.ability ? fixerNombresDeCibles(abilityEffects(g, waiting)?.targets ?? [], waiting.ability.nombresDeCibles) : spellEffectsOf(g, waiting)?.targets) ?? [];
    const players = [...g.turnOrder].sort((a, b) => Number(areTeammates(g, a, botId) || a === botId) - Number(areTeammates(g, b, botId) || b === botId));
    const candidates = [
      ...players.map((id) => ({ kind: "player", id }) as Target),
      // Les créatures les plus fortes d'abord (Kotori : le Véhicule équipé de 3 de force, pas le plus ancien permanent).
      ...g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).sort((a, b) => cardPower(g, b) - cardPower(g, a)).map((id) => ({ kind: "card", id }) as Target),
      // Cartes de cimetière et objets sur la pile (Emeria Shepherd : « return target nonland permanent card from your graveyard ») :
      // sans elles, le bot ne trouvait aucune cible et la partie se bloquait.
      ...g.turnOrder.flatMap((id) => g.players[id]!.zones.graveyard).map((id) => ({ kind: "card", id }) as Target),
      ...g.stack.filter((id) => id !== waiting.instanceId).map((id) => ({ kind: "card", id }) as Target),
      // Cartes en exil (Time Reaper : « target face-up card they own in exile », #1238).
      ...g.turnOrder.flatMap((id) => g.players[id]!.zones.exile).map((id) => ({ kind: "card", id }) as Target),
    ];
    // Les cibles facultatives qui manquent ne bloquent pas (« up to », « any number of » : le bot n'en choisit aucune de plus).
    const picked: Target[] = [];
    let ok = true;
    // Une cible choisie après un « up to one target » laissé vide dit l'emplacement qu'elle remplit (`slot`).
    const slots = rangsFiables(specs);
    for (const [rang, spec] of specs.entries()) {
      // « For each player, choose target … that player controls » : un permanent valide par joueur.
      // « For each opponent, … target permanent that player controls » (Chaos Is My Plaything) : un par adversaire, le plus fort d'abord.
      if (spec.perOpponent) {
        for (const pid of g.turnOrder) {
          const t = candidates.find((c) => c.kind === "card" && (g.cards[c.id]!.zone === "graveyard" ? g.cards[c.id]!.ownerId : g.cards[c.id]!.controllerId) === pid && isLegalTarget(g, spec, c, waiting.controllerId, waiting.instanceId));
          if (t) picked.push(slots ? t : placerCible(specs, rang, picked.length, t));
        }
        continue;
      }
      if (spec.perPlayer) {
        for (const pid of g.turnOrder) {
          // Mysterious Stranger : « for each graveyard … » : une carte par cimetière.
          const t = g.players[pid]!.zones[spec.graveyard ? "graveyard" : "battlefield"].find((id) => isLegalTarget(g, spec, { kind: "card", id }, waiting.controllerId, waiting.instanceId));
          if (t) picked.push(slots ? { kind: "card", id: t } : placerCible(specs, rang, picked.length, { kind: "card", id: t }));
        }
        continue;
      }
      // Une cible « distincte » (115.3, « another target ») se cherche parmi les objets pas encore choisis :
      // sinon la 2e reprenait la 1re (Saheeli + Repeated Reverberation) et le bot passait la priorité en boucle.
      // Les contraintes d'ensemble du moteur (« another target », « controlled by different players ») se vérifient au fur et à mesure (#1240).
      const t = candidates.find((c) => isLegalTarget(g, spec, c, waiting.controllerId, waiting.instanceId) && !(spec.distinct && picked.some((p) => p.kind === c.kind && p.id === c.id)) && !targetSetError(g, specs, [...picked, placerCible(specs, rang, picked.length, c)], waiting.xValue));
      if (t && !spec.anyNumber) picked.push(placerCible(specs, rang, picked.length, t));
      else if (!spec.upTo && !spec.anyNumber) ok = false;
    }
    // Échange de contrôle avec relation (Puca's Mischief : « valeur de mana égale ou inférieure ») : le premier candidat de chaque cible
    // ne forme pas toujours une paire légale ; on cherche une paire acceptée par le moteur (sinon le bot recommençait le même choix).
    const eff = waiting.ability ? abilityEffects(g, waiting) : spellEffectsOf(g, waiting);
    if (ok && eff?.effects.some((e) => e.type === "exchangeControl" && e.relation) && !specs.some((s) => s.perPlayer) && !exchangePairLegal(g, eff, (i) => (picked[i] ? [picked[i]!] : []))) {
      const lists = specs.map((spec) => candidates.filter((c) => isLegalTarget(g, spec, c, waiting.controllerId, waiting.instanceId)));
      const found: Target[] = [];
      const search = (i: number): boolean => {
        if (i === specs.length) return exchangePairLegal(g, eff, (k) => (found[k] ? [found[k]!] : []));
        for (const c of lists[i]!) {
          if (specs[i]!.distinct && found.some((p) => p.kind === c.kind && p.id === c.id)) continue;
          found[i] = c;
          if (search(i + 1)) return true;
        }
        found.length = i;
        return false;
      };
      // Aucune paire légale : le bot ne propose rien (la capacité n'aurait pas dû rester en attente, 603.3d).
      if (specs.length > 0 && search(0)) return { type: "chooseTargets", cardId: waiting.instanceId, targets: [...found] };
    }
    if (ok) return coupAccepte(g, botId, { type: "chooseTargets", cardId: waiting.instanceId, targets: picked });
  }

  // Ses copies de sorts dont il peut changer les cibles : il garde les mêmes.
  // 115.7 : c'est le joueur qui change les cibles (`retargetBy`, Bolt Bend, Wyll's Reversal) qui les choisit, pas le contrôleur du sort.
  const copy = g.stack.map((id) => g.cards[id]!).find((c) => c.newTargets && (c.retargetBy ?? c.controllerId) === botId);
  if (copy) {
    const kept = copy.targets ?? [];
    // « Change the target » (115.7a) : une autre cible légale si elle existe (légalité du point de vue du contrôleur du sort).
    if (copy.mustChange && kept.length === 1) {
      const spec = stackTargetSpecs(g, copy)[0];
      if (spec) {
        const others: Target[] = [
          ...g.turnOrder.map((id) => ({ kind: "player", id }) as Target),
          ...Object.values(g.cards).filter((c) => c.zone === "battlefield" || c.zone === "stack" || c.zone === "graveyard").map((c) => ({ kind: "card", id: c.instanceId }) as Target),
        ];
        const other = others.find((t) => !(t.kind === kept[0]!.kind && t.id === kept[0]!.id) && t.id !== copy.instanceId && isLegalTarget(g, spec, t, copy.controllerId, copy.instanceId));
        if (other) return { type: "chooseTargets", cardId: copy.instanceId, targets: [other] };
      }
    }
    return { type: "chooseTargets", cardId: copy.instanceId, targets: kept };
  }

  // Ses capacités facultatives : oui, sauf s'il faut sacrifier (ou payer sans le pouvoir), ou copier une pile déjà grande.
  const deciding = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision && (c.ability.decider ?? c.controllerId) === botId);
  if (deciding) {
    const trigger = stackTrigger(g.cardData[deciding.cardId], deciding.ability!);
    const sacrifice = trigger?.effects.effects.some((e) => e.type === "sacrifice");
    const payX = !!trigger?.payMana && /\{X\}/i.test(trigger.payMana);
    const accept = (x: number): GameAction => ({ type: "decideOptional", cardId: deciding.instanceId, accept: true, ...(payX ? { x } : {}) });
    // « You may pay {X} » : le plus grand X qu'il peut payer (sous le plafond éventuel). Si l'effet vise une valeur de mana exacte, X = 0 comme avant.
    if (trigger && payX && !sacrifice && !/"manaValueX":(?:true|"eq")/.test(JSON.stringify(trigger.effects))) {
      const top = Math.min(20, availableManaUpperBound(g, botId), payXMax(g, deciding, trigger) ?? 20);
      for (let x = top; x > 0; x--) if (accepted(g, botId, accept(x))) return accept(x);
    }
    const yes = accept(0);
    // #864 : pas de copie facultative de la pile quand elle est déjà grande (Ulalek, la pile double à chaque paiement).
    if (!sacrifice && !copieDePileExcessive(g, trigger?.effects.effects) && accepted(g, botId, yes)) return yes;
    return { type: "decideOptional", cardId: deciding.instanceId, accept: false };
  }

  // La fenêtre de choix : la première carte proposée.
  const picking = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice && (c.cardChoice.playerId ?? c.controllerId) === botId);
  if (picking) {
    const choice = picking.cardChoice!;
    // « Counter unless pays » (118.3) : ne payer que si le mana disponible couvre le coût, sinon ne rien payer (le sort est contré).
    // Magnetic Mountain : autant de créatures que le mana disponible permet de payer (la plus grande sélection acceptée).
    if (choice.payManaPer) {
      for (let k = choice.options.length; k >= 1; k--) {
        const pay: GameAction = { type: "chooseCards", cardId: picking.instanceId, cardIds: choice.options.slice(0, k) };
        if (accepted(g, botId, pay)) return pay;
      }
      return { type: "chooseCards", cardId: picking.instanceId, cardIds: [] };
    }
    if (choice.payMana) {
      const pay: GameAction = { type: "chooseCards", cardId: picking.instanceId, cardIds: choice.options.slice(0, 1) };
      return accepted(g, botId, pay) ? pay : { type: "chooseCards", cardId: picking.instanceId, cardIds: [] };
    }
    // Grave Sifter : toutes les cartes proposées ; Birthing Ritual : pas de sacrifice sans amélioration.
    if (choice.botTout) return { type: "chooseCards", cardId: picking.instanceId, cardIds: choice.options };
    if (choice.botRien) return { type: "chooseCards", cardId: picking.instanceId, cardIds: [] };
    // Prolifération : il ne fait croître que ce qui est à lui (jamais les marqueurs poison ou -1/-1 d'un adversaire… ni les siens).
    if (choice.proliferate) {
      const mine = choice.options.filter((id) => g.cards[id]?.controllerId === botId && !Object.keys(g.cards[id]!.counters).some((k) => k === "-1/-1" || k === "poison"));
      return { type: "chooseCards", cardId: picking.instanceId, cardIds: mine };
    }
    // 609.7a : la source dont les blessures seront prévenues : une source adverse (un sort sur la pile d'abord, puis un permanent).
    if (choice.damageSource) {
      const foes = choice.options.filter((id) => g.cards[id]!.controllerId !== botId);
      const pick = foes.find((id) => g.cards[id]!.zone === "stack") ?? foes[0] ?? choice.options[0]!;
      return { type: "chooseCards", cardId: picking.instanceId, cardIds: [pick] };
    }
    // Défausse « deux cartes, ou une seule carte d'un type » (Tezzeret) : un seul artefact s'il en a, sinon les cartes les plus chères.
    if (choice.lessIfType) {
      const typed = choice.options.find((id) => new RegExp(`\\b${choice.lessIfType}\\b`, "i").test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? ""));
      if (typed) return { type: "chooseCards", cardId: picking.instanceId, cardIds: [typed] };
      const dearest = [...choice.options].sort((a, b) => manaValue(g, b) - manaValue(g, a)).slice(0, choice.max);
      return { type: "chooseCards", cardId: picking.instanceId, cardIds: dearest };
    }
    // « With different names » (Shared Summons) : la première carte de chaque nom.
    if (choice.differentNames) {
      const named = choice.options.filter((id, i) => choice.options.findIndex((o) => g.cardData[g.cards[o]!.cardId]?.name === g.cardData[g.cards[id]!.cardId]?.name) === i).slice(0, choice.max);
      return { type: "chooseCards", cardId: picking.instanceId, cardIds: named };
    }
    if (choice.differentManaValues) {
      const valued = choice.options.filter((id, i) => choice.options.findIndex((o) => g.cardData[g.cards[o]!.cardId]?.manaValue === g.cardData[g.cards[id]!.cardId]?.manaValue) === i).slice(0, choice.max);
      return { type: "chooseCards", cardId: picking.instanceId, cardIds: valued };
    }
    // Mount Doom : les créatures choisies survivent ; le bot garde les siennes.
    if (choice.keepOwn) return { type: "chooseCards", cardId: picking.instanceId, cardIds: choice.options.filter((id) => g.cards[id]!.controllerId === botId).slice(0, choice.max) };
    // Une carte par joueur (The Eternal Wanderer) : la première de chacun.
    const ids = choice.perPlayer
      ? choice.options.filter((id, i) => choice.options.findIndex((o) => g.cards[o]!.controllerId === g.cards[id]!.controllerId) === i)
      : choice.options.slice(0, Math.min(choice.max, Math.max(1, choice.min)));
    return { type: "chooseCards", cardId: picking.instanceId, cardIds: ids };
  }

  // Ses modes : le premier (ou le nombre minimum).
  const choosing = g.stack.map((id) => g.cards[id]!).find((c) => c.modes && !c.modes.chosen && c.controllerId === botId);
  if (choosing) {
    // Survivor's Med Kit : une capacité activée modale se relit aussi (`stackAbilityEffects`), avec ses modes déjà pris exclus.
    const effects = choosing.ability ? stackAbilityEffects(g.cardData[choosing.cardId], choosing.ability) : spellEffectsOf(g, choosing);
    // Doomsday Confluence : « Choose X » : exactement X modes (aucun si X = 0).
    const n = effects?.modes?.countX ? (choosing.xValue ?? 0) : Math.max(1, effects?.modes?.min ?? 1);
    // 700.2b : seulement des modes possibles (une cible légale pour chacun) ; le moteur refuse les autres.
    const possible = choosing.ability && (choosing.modes?.atStack || choosing.ability.activated) ? legalModes(g, choosing) : Array.from({ length: effects?.modes?.list.length ?? n }, (_, i) => i);
    return coupAccepte(g, botId, { type: "chooseModes", cardId: choosing.instanceId, modes: effects?.modes?.repeat ? Array.from({ length: n }, (_, i) => possible[i % Math.max(1, possible.length)] ?? 0) : (possible.length >= n ? possible : Array.from({ length: n }, (_, i) => i)).slice(0, n) });
  }

  // Son regard : il garde tout au-dessus.
  const scrying = g.stack.map((id) => g.cards[id]!).find((c) => c.scry && !c.scry.done && c.controllerId === botId);
  if (scrying) {
    const looked = g.players[botId]!.zones.library.slice(0, scrying.scry!.count);
    // Thassa's Oracle : une carte au plus au-dessus.
    if (scrying.scry!.keepOne) return { type: "scry", cardId: scrying.instanceId, top: looked.slice(0, 1), bottom: looked.slice(1) };
    return { type: "scry", cardId: scrying.instanceId, top: looked, bottom: [] };
  }
  return null;
}

/**
 * Avant d'attaquer, pilote un Véhicule qui pourrait attaquer avec des
 * créatures qui, elles, ne le peuvent pas (mal d'invocation, défenseur).
 */
function crewAction(g: GameState, botId: PlayerId): GameAction | null {
  const mine = g.players[botId]!.zones.battlefield.map((id) => g.cards[id]!);
  const idle = mine.filter((c) => isCreature(g, c) && !c.tapped && !canAttack(g, c));
  for (const vehicle of mine) {
    if (vehicle.crewed || vehicle.tapped || isCreature(g, vehicle) || (vehicle.summoningSick && !hasKeyword(g, vehicle, "Haste"))) continue;
    const index = abilitiesOf(g.cardData[vehicle.cardId], vehicle.faceIndex).activated.findIndex((a) => a.cost.crew !== undefined);
    if (index < 0) continue;
    const needed = crewCost(g, vehicle, abilitiesOf(g.cardData[vehicle.cardId], vehicle.faceIndex).activated[index]!.cost.crew!);
    const crew: CardInstanceId[] = [];
    let power = 0;
    for (const c of [...idle].sort((a, b) => crewPower(g, b, creatureStats(g, b).power) - crewPower(g, a, creatureStats(g, a).power))) {
      if (power >= needed) break;
      if (crewPower(g, c, creatureStats(g, c).power) <= 0 || grantedTo(g, c).keywords.includes(CANT_CREW)) continue;
      crew.push(c.instanceId);
      power += crewPower(g, c, creatureStats(g, c).power);
    }
    if (power < needed) continue;
    const action: GameAction = { type: "activateAbility", cardId: vehicle.instanceId, index, crew };
    if (accepted(g, botId, action) && attacksOnceResolved(g, botId, action, vehicle.instanceId)) return action;
  }
  return null;
}

/**
 * Le permanent attaquerait-il une fois la capacité résolue (pilotage, « devient une créature-artefact ») ? La capacité est
 * jouée sur une copie, la pile résolue (chaque joueur passe), puis le bot choisit ses attaquants : piloter un Véhicule qui
 * resterait au repos engage ses pilotes pour rien (partie fd23bfc6 : des Véhicules animés, puis aucune attaque).
 */
function attacksOnceResolved(g: GameState, botId: PlayerId, action: GameAction, cardId: CardInstanceId): boolean {
  let r = tryActionThrough(g, { actorId: botId, action });
  for (let i = 0; i < 12 && r.ok && r.state.stack.length > 0 && r.state.priority; i++) {
    r = tryAction(r.state, { actorId: r.state.priority.playerId, action: { type: "passPriority" } });
  }
  if (!r.ok) return false;
  return chooseAttacks(r.state, botId).some((a) => a.cardId === cardId);
}

/** Un sort qui nuit à ses cibles (blessures, destruction, exil, renvoi, -X/-X, défausse…) : il vise un adversaire. */
const HOSTILE_SPELL = /\b(?:destroy|exile|damage|counter target|return target [^.]*? to (?:its|their) owner's hand|tap target|gets -\d|loses|discards?|sacrifices?|mills?)\b/i;

/**
 * Le lancer proposé pendant une résolution (`pendingCast`) : le premier que le moteur accepte, ses cibles chez un
 * adversaire pour un sort hostile, chez lui sinon (Expedite sur sa créature, Lightning Bolt sur un adversaire).
 */
function pendingCastAction(g: GameState, botId: PlayerId): GameAction | null {
  const card = g.cards[g.pendingCast!.cardId];
  if (!card) return null;
  const casts = legalActions(g, botId, { limit: 12 }).actions.filter((a): a is Extract<GameAction, { type: "castSpell" }> => a.type === "castSpell" && a.cardId === card.instanceId);
  if (casts.length === 0) return null;
  const data = g.cardData[card.cardId];
  const hostile = HOSTILE_SPELL.test(data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "");
  const mine = (t: Target) => (t.kind === "player" ? t.id === botId : g.cards[t.id]?.controllerId === botId);
  const score = (a: Extract<GameAction, { type: "castSpell" }>) => (a.targets ?? []).reduce((n, t) => n + (mine(t) === hostile ? -1 : 1), 0);
  return casts.reduce((best, a) => (score(a) > score(best) ? a : best));
}

/** Le premier coup accepté par le moteur parmi les candidats. */
/**
 * La réponse simple du bot si le moteur l'accepte ; sinon le premier coup de la même sorte parmi tous les coups légaux
 * (modes visant des joueurs différents, mode déjà choisi…) : un refus répété figeait la partie (#1240).
 */
function coupAccepte(g: GameState, botId: PlayerId, voulu: GameAction): GameAction {
  if (accepted(g, botId, voulu)) return voulu;
  return legalActions(g, botId).actions.find((a) => a.type === voulu.type) ?? voulu;
}

function firstValid(g: GameState, botId: PlayerId, candidates: GameAction[]): GameAction | null {
  for (const action of candidates) {
    if (accepted(g, botId, action)) return action;
  }
  return null;
}

function mainPhaseCandidates(g: GameState, botId: PlayerId): GameAction[] {
  const me = g.players[botId]!;
  const candidates: GameAction[] = [];
  const hand = me.zones.hand.map((id) => g.cards[id]!);
  // Un terrain d'abord, de préférence un qui donne du mana. Pas d'essai quand le moteur le refuserait de toute façon
  // (même test que `playLand` : terrains déjà joués ce tour) : chaque essai copie toute la partie.
  const landsLeft = me.landsPlayed < landPlaysAllowed(g, botId);
  if (landsLeft) for (const card of hand) {
    if (/\bLand\b/.test(typeLine(g, card))) candidates.push({ type: "playLand", cardId: card.instanceId });
  }
  // Puis les permanents, du plus cher au moins cher (le commandant compris).
  const spells = [...hand, ...me.zones.command.map((id) => g.cards[id]!).filter((c) => c.isCommander)]
    .filter((c) => isPermanentSpell(typeLine(g, c)) && !/\{X\}/.test(manaCost(g, c)))
    .sort((a, b) => manaValue(g, b) - manaValue(g, a));
  for (const card of spells) candidates.push({ type: "castSpell", cardId: card.instanceId });
  return candidates;
}

function isPermanentSpell(type: string): boolean {
  return RE_TYPE_PERMANENT_NON_TERRAIN.test(type) && !/\bLand\b/.test(type);
}

/**
 * Attaque : on vise l'adversaire le plus faible (moins de points de vie), et
 * on n'envoie que les créatures qu'aucun bloqueur adverse ne peut tuer sans
 * mourir… ou toutes si l'adversaire n'a rien pour bloquer.
 */
function chooseAttacks(g: GameState, botId: PlayerId, free: FreeAttacks = chooseFreeAttacks): BotAttack[] {
  const foes = g.turnOrder.filter((id) => !g.players[id]!.hasConceded && !isActivePlayer(g, id));
  if (foes.length === 0) return [];
  const chosen = free(g, botId, foes);
  // Gideon Jura & co (508.1d) : les créatures qui le peuvent attaquent le planeswalker désigné.
  for (const card of attackersOf(g, botId)) {
    const pw = forcedAttackFor(g, botId, card.instanceId);
    if (!pw || cantAttackPlayer(g, card, pw.controllerId, pw.instanceId) || attackTaxPerCreature(g, pw.controllerId, true) > 0) continue;
    const entry = { cardId: card.instanceId, defender: pw.controllerId, permanent: pw.instanceId };
    const i = chosen.findIndex((a) => a.cardId === card.instanceId);
    if (i >= 0) chosen[i] = entry;
    else chosen.push(entry);
  }
  // Ravener : la créature attaque le joueur désigné si elle le peut.
  for (const card of attackersOf(g, botId)) {
    const defender = forcedPlayerAttackFor(g, card.instanceId) ?? lesPlusRiches(g, card).find((d) => !cantAttackPlayer(g, card, d) && attackTaxPerCreature(g, d) === 0);
    if (!defender || cantAttackPlayer(g, card, defender) || attackTaxPerCreature(g, defender) > 0) continue;
    const entry = { cardId: card.instanceId, defender };
    const i = chosen.findIndex((a) => a.cardId === card.instanceId);
    if (i >= 0) chosen[i] = entry;
    else chosen.push(entry);
  }
  // Les créatures provoquées attaquent forcément, un autre joueur que celui qui les a provoquées si possible.
  for (const card of attackersOf(g, botId)) {
    const goaders = goadersOf(g, card);
    if (!goaders.length) continue;
    const allowed = foes.filter((f) => !cantAttackPlayer(g, card, f) && attackTaxPerCreature(g, f) === 0);
    if (allowed.length === 0) continue;
    const defender = allowed.find((f) => !goaders.includes(f)) ?? allowed[0]!;
    const existing = chosen.find((a) => a.cardId === card.instanceId);
    if (existing) {
      if (!existing.permanent && ((goaders.includes(existing.defender) && !goaders.includes(defender)) || !allowed.includes(existing.defender))) existing.defender = defender;
    } else chosen.push({ cardId: card.instanceId, defender });
  }
  // « Attacks each combat if able » (Khârn) : vers un adversaire sans taxe d'attaque.
  for (const card of attackersOf(g, botId)) {
    const devoirs = combatDuties(g, card);
    const deja = chosen.find((a) => a.cardId === card.instanceId);
    if (!devoirs.has(ATTACKS_EACH_COMBAT) || (deja && !(deja.permanent && devoirs.has(ATTACKS_A_PLAYER)))) continue;
    const defender = foes.find((f) => !cantAttackPlayer(g, card, f) && attackTaxPerCreature(g, f) === 0);
    if (deja) {
      if (defender && forcedAttackFor(g, botId, card.instanceId)?.instanceId !== deja.permanent) Object.assign(deja, { defender, permanent: undefined });
    } else if (defender) chosen.push({ cardId: card.instanceId, defender });
  }
  // Seeker of Slaanesh (508.1d) : au moins une créature attaque, si l'une le peut sans rien payer.
  if (chosen.length === 0) {
    const due = attackDutyBreach(g, g.players[botId]!, []);
    const defender = due && foes.find((f) => !cantAttackPlayer(g, due, f) && attackTaxPerCreature(g, f) === 0);
    if (due && defender) chosen.push({ cardId: due.instanceId, defender });
  }
  // Obligée d'attaquer sans pouvoir attaquer un joueur : un planeswalker ou une bataille encore attaquable (508.1d).
  for (const card of attackersOf(g, botId)) {
    if (chosen.some((a) => a.cardId === card.instanceId) || (goadersOf(g, card).length === 0 && !combatDuties(g, card).has(ATTACKS_EACH_COMBAT))) continue;
    if (foes.some((f) => !cantAttackPlayer(g, card, f) && attackTaxPerCreature(g, f) === 0)) continue;
    const vise = permanentAttaquableSansTaxe(g, card);
    if (vise) chosen.push({ cardId: card.instanceId, defender: permanentDefender(g, vise)!, permanent: vise.instanceId });
  }
  // 508.1d : « une seule créature peut attaquer » (Silent Arbiter) : l'attaque d'une seule créature qui respecte le plus
  // d'obligations (Gideon Jura, provocation, « attaque à chaque combat »), comme l'exige le moteur.
  if (maxOneCreature(g, true)) {
    const best = bestSingleAttack(g, g.players[botId]!);
    const mine = chosen.length === 1 ? attackRequirementsObeyed(g, g.players[botId]!, chosen[0]!) : 0;
    if (best && (chosen.length !== 1 || mine < best.obeyed)) return [best.attack];
  }
  return chosen;
}

/**
 * Le moteur refuse une attaque que le bot ne peut pas payer (Propaganda, Ghostly
 * Prison : « pay {2} for each creature ») et un coup refusé figerait le bot. On
 * retire donc des attaquants, les moins menaçants d'abord, jusqu'à ce que
 * l'attaque soit acceptée, quitte à n'attaquer personne.
 */
function affordableAttacks(g: GameState, botId: PlayerId, attackers: { cardId: CardInstanceId; defender: PlayerId; permanent?: CardInstanceId }[]): { cardId: CardInstanceId; defender: PlayerId; permanent?: CardInstanceId }[] {
  const power = (id: CardInstanceId) => creatureStats(g, g.cards[id]!).power;
  // Master Warcraft : le groupe est choisi par un autre ; le bot garde ses cibles pour ces créatures si le moteur l'accepte.
  const imposee = attaqueImposee(g, g.players[botId]!);
  if (imposee) {
    const voulue = imposee.map((a) => attackers.find((x) => x.cardId === a.cardId) ?? a);
    return accepted(g, botId, { type: "declareAttackers", attackers: voulue }) ? voulue : imposee;
  }
  // Les créatures obligées d'attaquer (508.1d) se retirent en dernier : retirer une créature facultative suffit d'abord.
  const forced = (id: CardInstanceId) => goadersOf(g, g.cards[id]!).length > 0 || combatDuties(g, g.cards[id]!).has(ATTACKS_EACH_COMBAT) || !!forcedAttackFor(g, botId, id) || !!forcedPlayerAttackFor(g, id) || lesPlusRiches(g, g.cards[id]!).length > 0;
  const kept = [...attackers].sort((a, b) => Number(forced(b.cardId)) - Number(forced(a.cardId)) || power(b.cardId) - power(a.cardId));
  // Une limite par défenseur (« une seule créature peut attaquer ce joueur ») refuse la liste : avant de retirer une créature, on
  // les répartit entre les adversaires qu'elles peuvent attaquer (un défenseur de départ différent à chaque essai).
  while (kept.length > 0) {
    if (accepted(g, botId, { type: "declareAttackers", attackers: kept })) return kept;
    const spread = spreadAttacks(g, botId, kept, accepted);
    if (spread) return spread;
    kept.pop();
  }
  if (accepted(g, botId, { type: "declareAttackers", attackers: kept })) return kept;
  // Aucun attaquant n'est pas une déclaration légale (508.1d : Master of Cruelties obligée, qui n'attaque que seule ;
  // Gideon Jura) : un groupe légal qui contient les créatures obligées.
  const libres = attackersOf(g, botId);
  const groupe = groupeConseille(g, g.players[botId]!, libres);
  return (groupe && trouverAttaque(g, g.players[botId]!, groupe)) ?? kept;
}

export type BotAttack = { cardId: CardInstanceId; defender: PlayerId; permanent?: CardInstanceId };
/** Les attaques voulues, avant les obligations (provocation, « attaque à chaque combat »…) et les taxes. */
type FreeAttacks = (g: GameState, botId: PlayerId, foes: PlayerId[]) => BotAttack[];

/** L'attaque du bot, acceptée par le moteur, à partir d'une autre façon de choisir ses attaquants (`ia/politique-suite.ts`). */
export function attackWith(g: GameState, botId: PlayerId, free: FreeAttacks): GameAction {
  return { type: "declareAttackers", attackers: affordableAttacks(g, botId, chooseAttacks(g, botId, free)) };
}

/**
 * Répartit les attaquants (hors planeswalkers et batailles) entre les adversaires qu'ils ont le droit d'attaquer, sans taxe d'attaque,
 * en préférant ceux qui ne les ont pas provoqués (508.1d) ; renvoie la première répartition acceptée par le moteur, sinon null.
 */
function spreadAttacks(g: GameState, botId: PlayerId, attackers: BotAttack[], ok: (g: GameState, botId: PlayerId, a: GameAction) => boolean): BotAttack[] | null {
  const foes = g.turnOrder.filter((id) => !g.players[id]!.hasConceded && !isActivePlayer(g, id));
  const options = attackers.map((a) => {
    if (a.permanent) return [a.defender];
    const card = g.cards[a.cardId]!;
    const goaders = goadersOf(g, card);
    const allowed = foes.filter((f) => !cantAttackPlayer(g, card, f) && attackTaxPerCreature(g, f) === 0);
    const preferred = allowed.filter((f) => !goaders.includes(f));
    // Les défenseurs préférés d'abord, puis les autres (un défenseur limité à une créature peut obliger à viser le provocateur).
    return allowed.length > 0 ? [...preferred, ...allowed.filter((f) => !preferred.includes(f))] : [a.defender];
  });
  const width = Math.max(1, ...options.map((o) => o.length));
  for (let shift = 0; shift < width; shift++) {
    const tried = attackers.map((a, i) => ({ ...a, defender: options[i]![(i + shift) % options[i]!.length]! }));
    if (ok(g, botId, { type: "declareAttackers", attackers: tried })) return tried;
  }
  return null;
}

function chooseFreeAttacks(g: GameState, botId: PlayerId, foes: PlayerId[]): { cardId: CardInstanceId; defender: PlayerId; permanent?: CardInstanceId }[] {
  const ready = attackersOf(g, botId);
  const foePower = foes.reduce((sum, f) => sum + untappedCreatures(g, f).reduce((a, c) => a + Math.max(0, creatureStats(g, c).power), 0), 0);
  // Fin de partie : plus le tour avance (tours de tous les joueurs confondus ; une victoire sur deux tombe avant le tour 40), plus le bot
  // accepte de s'exposer à la riposte (puissance adverse jusqu'à 1,5 puis 3 fois sa vie), jusqu'à tout engager en fin de partie.
  const exposure = g.turn.number >= 40 ? Infinity : g.turn.number >= 32 ? 3 : g.turn.number >= 24 ? 1.5 : 0;
  const late = foePower < g.players[botId]!.life * exposure;
  // Une attaque contre un adversaire : les créatures qu'on peut y engager, et si elle est mortelle pour lui.
  const attackOn = (defender: PlayerId) => {
    const blockers = untappedCreatures(g, defender);
    // Sans fin de partie en vue (benchmark de bots : 13 parties sur 440 à 60 tours, deux bots prudents face à face) : quand les
    // blocages ne peuvent plus empêcher les dégâts mortels, ou très tard dans la partie, il attaque avec tout ce qu'il peut sans se mettre en danger.
    const powers = ready.filter((c) => !cantAttackPlayer(g, c, defender)).map((c) => creatureStats(g, c).power).filter((p) => p > 0).sort((a, b) => b - a);
    const unblocked = powers.slice(blockers.length).reduce((a, b) => a + b, 0);
    const lethal = unblocked >= g.players[defender]!.life;
    const sent = ready.filter((card) => {
      const { power, toughness } = creatureStats(g, card);
      if (power <= 0 || cantAttackPlayer(g, card, defender)) return false;
      if (lethal || late) return true;
      if (blockers.length === 0) return true;
      const able = blockers.filter((b) => canBlockAttacker(g, b, card));
      // Un bloqueur capable de tuer l'attaquant en survivant rend l'attaque risquée.
      return !able.some((b) => {
        const s = creatureStats(g, b);
        return (s.power >= toughness || hasKeyword(g, b, "Deathtouch")) && s.toughness > power;
      });
    });
    return { defender, sent, lethal, damage: sent.reduce((n, c) => n + Math.max(0, creatureStats(g, c).power), 0) };
  };
  // L'adversaire le plus faible (moins de points de vie) d'abord ; mais si l'attaque contre lui est trop risquée (rien ne peut
  // attaquer sans mourir) alors qu'un autre adversaire est ouvert, on attaque celui qui encaisse le plus (une partie à quatre
  // restait figée parce que le plus faible était bien gardé alors que les autres n'avaient aucun bloqueur).
  const options = [...foes].sort((a, b) => g.players[a]!.life - g.players[b]!.life).map(attackOn);
  const best = options.find((o) => o.lethal) ?? options.reduce((m, o) => (o.damage > m.damage * 1.5 || (m.sent.length === 0 && o.sent.length > 0) ? o : m));
  return best.sent.map((card) => ({ cardId: card.instanceId, defender: best.defender }));
}

/**
 * Avant le combat, le bot garde son mana pour une taxe d'attaque (Ghostly Prison, Propaganda, Windborn Muse, Sphere of Safety) :
 * un adversaire en impose une et l'une de ses créatures prêtes pourrait l'attaquer. Sans cela, le bot dépensait tout son mana
 * en phase principale et n'attaquait plus jamais le deck « pillow fort » (Zedruu : 11 parties sur 43 à 60 tours, #456).
 */
export function holdsManaForAttackTax(g: GameState, botId: PlayerId): boolean {
  if (!isActivePlayer(g, botId) || g.turn.step !== "main1") return false;
  const taxed = g.turnOrder.filter((f) => f !== botId && !g.players[f]!.hasConceded && !areTeammates(g, f, botId)).filter((f) => {
    const t = attackTaxFor(g, f);
    return t.generic > 0 || t.mana !== "";
  });
  if (taxed.length === 0) return false;
  return attackersOf(g, botId).some((c) => creatureStats(g, c).power > 0 && taxed.some((f) => !cantAttackPlayer(g, c, f)));
}

/** Ses créatures qui peuvent attaquer maintenant. */
export function attackersOf(g: GameState, botId: PlayerId): CardInstance[] {
  return g.players[botId]!.zones.battlefield
    .map((id) => g.cards[id]!)
    .filter((c) => canAttackFree(g, c));
}

export function untappedCreatures(g: GameState, playerId: PlayerId): CardInstance[] {
  return g.players[playerId]!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => isCreature(g, c) && !c.tapped);
}

function defendingSide(g: GameState, playerId: PlayerId): PlayerId[] {
  return g.settings.sharedTurns ? teamOf(g, playerId) : [playerId];
}

export function mustDeclareBlockers(g: GameState, botId: PlayerId): boolean {
  return blocageAFaire(g, botId) !== undefined;
}

/** La répartition des blessures que ce joueur doit faire maintenant (510.1c-d), telle que le moteur la propose. */
export function damageToAssign(g: GameState, playerId: PlayerId): Extract<GameAction, { type: "assignCombatDamage" }> | undefined {
  const id = g.combat?.damagePending?.find((c) => assignsDamageOf(g, c, playerId) && g.combat!.damageSplit?.[c]);
  const split = id ? g.combat!.damageSplit![id]! : undefined;
  return id && split ? { type: "assignCombatDamage", attackerId: id, blockers: split.blockers, defender: split.defender } : undefined;
}

/** Les blessures attendent-elles la répartition d'un joueur encore en jeu ? */
export function waitingForDamage(g: GameState): boolean {
  return (g.combat?.damagePending ?? []).some((id) => g.cards[id]?.zone === "battlefield" && !g.players[g.cards[id]!.controllerId]?.hasConceded);
}

export function waitingForBlockers(g: GameState): boolean {
  const combat = g.combat;
  if (!combat) return false;
  return Object.entries(combat.attackers).some(
    ([id, defender]) =>
      g.cards[id]?.zone === "battlefield" &&
      defendingSide(g, defender).some((p) => !g.players[p]!.hasConceded && !combat.blocksDeclared.includes(p)),
  );
}

/** Le blocage du bot, accepté par le moteur ; `worth` : il échange aussi une créature contre un attaquant qui vaut au moins autant. */
export function blockWith(g: GameState, botId: PlayerId, worth?: (c: CardInstance) => number): GameAction {
  // Choisir pour un autre (Master Warcraft, Brutal Hordechief) : seulement les blocages obligatoires.
  const pour = blocageAFaire(g, botId);
  if (pour !== undefined && pour !== botId) return { type: "declareBlockers", pour, blocks: requiredBlocks(g, pour).blocks };
  const blocks = chooseBlocks(g, botId, worth);
  const wanted: GameAction = { type: "declareBlockers", blocks };
  if (blocks.length === 0 || accepted(g, botId, wanted)) return wanted;
  // Silent Arbiter, Mirri : une seule créature peut bloquer.
  const seul: GameAction = { type: "declareBlockers", blocks: blocks.slice(0, 1) };
  return blocks.length > 1 && accepted(g, botId, seul) ? seul : { type: "declareBlockers", blocks: [] };
}

/**
 * Blocages : on bloque un attaquant quand un bloqueur le tue en survivant,
 * ou survit simplement ; et on sacrifie des bloqueurs quand les blessures
 * qui arrivent seraient mortelles.
 */
function chooseBlocks(g: GameState, botId: PlayerId, worth?: (c: CardInstance) => number): { cardId: CardInstanceId; attackerId: CardInstanceId }[] {
  const combat = g.combat!;
  const me = g.players[botId]!;
  const attackers = Object.entries(combat.attackers)
    .filter(([id, defender]) => g.cards[id]?.zone === "battlefield" && defendingSide(g, defender).includes(botId))
    .map(([id]) => g.cards[id]!)
    .sort((a, b) => creatureStats(g, b).power - creatureStats(g, a).power);
  const available = untappedCreatures(g, botId).filter((c) => !cantBlock(g, c));
  const blocks: { cardId: CardInstanceId; attackerId: CardInstanceId }[] = [];
  const canBlock = (blocker: CardInstance, attacker: CardInstance) => canBlockAttacker(g, blocker, attacker);
  // « can block an additional creature » (509.1a) : la créature reste disponible tant qu'il lui reste un blocage.
  const taken = (blocker: CardInstance) => blocks.filter((b) => b.cardId === blocker.instanceId).map((b) => g.cards[b.attackerId]!);
  const take = (blocker: CardInstance, attacker: CardInstance) => {
    blocks.push({ cardId: blocker.instanceId, attackerId: attacker.instanceId });
    if (taken(blocker).length >= blockLimit(g, blocker)) available.splice(available.indexOf(blocker), 1);
  };
  /** Ce que lui infligent déjà les attaquants qu'elle bloque, et ce qu'il faut de force pour les tuer. */
  const loadOf = (blocker: CardInstance) => taken(blocker).map((x) => creatureStats(g, x)).reduce((n, x) => ({ power: n.power + Math.max(0, x.power), toughness: n.toughness + x.toughness }), { power: 0, toughness: 0 });

  /**
   * Le plus petit groupe légal contre un attaquant qui demande plusieurs bloqueurs (menace) : de préférence un groupe qui le tue, avec le
   * moins de force engagée ; sinon les plus faibles. `null` s'il n'y a pas assez de bloqueurs.
   */
  const groupe = (attacker: CardInstance, garde: (b: CardInstance) => boolean = () => true): CardInstance[] | null => {
    const n = minBlockersOf(g, attacker);
    const force = (b: CardInstance) => Math.max(0, creatureStats(g, b).power);
    const libres = available.filter((b) => canBlock(b, attacker) && garde(b)).sort((x, y) => force(x) - force(y));
    if (libres.length < n || maxBlockersOf(g, attacker) < n) return null;
    const faibles = libres.slice(0, n);
    if (hasKeyword(g, attacker, "Indestructible")) return faibles;
    const vise = creatureStats(g, attacker).toughness;
    const total = (bs: CardInstance[]) => bs.reduce((s, b) => s + force(b), 0);
    // On remplace les plus faibles par de plus forts, un à un, jusqu'à tuer l'attaquant.
    for (let fin = n; fin <= libres.length; fin++) {
      const pris = libres.slice(fin - n, fin);
      if (total(pris) >= vise) return pris;
    }
    return faibles;
  };

  // Exigences de blocage (509.1c : Tangle Angler, Lure…) : on respecte le maximum, et ces créatures ne bloquent rien d'autre.
  const required = requiredBlocks(g, botId);
  for (const { cardId, attackerId } of required.blocks) {
    const blocker = available.find((c) => c.instanceId === cardId);
    if (blocker) take(blocker, g.cards[attackerId]!);
  }
  for (const id of required.locked) {
    const i = available.findIndex((c) => c.instanceId === id);
    if (i >= 0) available.splice(i, 1);
  }
  let incoming = attackers.reduce((n, a) => n + Math.max(0, creatureStats(g, a).power), 0);
  for (const attacker of attackers) {
    if (blocks.some((b) => b.attackerId === attacker.instanceId)) continue;
    // Menace (702.111b) : à plusieurs, seulement si aucun bloqueur ne peut mourir ; le reste se décide face à des blessures mortelles.
    if (minBlockersOf(g, attacker) > 1) {
      const surs = hasKeyword(g, attacker, "Deathtouch") ? null : groupe(attacker, (b) => creatureStats(g, b).toughness > creatureStats(g, attacker).power + loadOf(b).power);
      if (surs) {
        for (const b of surs) take(b, attacker);
        if (!hasKeyword(g, attacker, "Trample")) incoming -= Math.max(0, creatureStats(g, attacker).power);
      }
      continue;
    }
    const a = creatureStats(g, attacker);
    const good =
      available.find((b) => {
        const s = creatureStats(g, b);
        const load = loadOf(b);
        return canBlock(b, attacker) && s.toughness > a.power + load.power && s.power >= a.toughness + load.toughness && !hasKeyword(g, attacker, "Deathtouch");
      }) ??
      available.find((b) => canBlock(b, attacker) && creatureStats(g, b).toughness > a.power + loadOf(b).power && !hasKeyword(g, attacker, "Deathtouch")) ??
      (worth && !hasKeyword(g, attacker, "First strike") && !hasKeyword(g, attacker, "Double strike") && !hasKeyword(g, attacker, "Indestructible")
        ? available
            .filter((b) => canBlock(b, attacker) && taken(b).length === 0 && (creatureStats(g, b).power >= a.toughness || (creatureStats(g, b).power > 0 && hasKeyword(g, b, "Deathtouch"))) && worth(b) <= worth(attacker))
            .sort((x, y) => worth(x) - worth(y))[0]
        : undefined);
    if (good) {
      take(good, attacker);
      if (!hasKeyword(g, attacker, "Trample")) incoming -= a.power;
    }
  }
  // Blessures mortelles : on bloque coûte que coûte, en commençant par les plus gros attaquants.
  for (const attacker of attackers) {
    if (incoming < me.life) break;
    if (blocks.some((b) => b.attackerId === attacker.instanceId)) continue;
    if (minBlockersOf(g, attacker) > 1) {
      const ensemble = groupe(attacker);
      if (!ensemble) continue;
      for (const b of ensemble) take(b, attacker);
      if (!hasKeyword(g, attacker, "Trample")) incoming -= Math.max(0, creatureStats(g, attacker).power);
      continue;
    }
    const chump = [...available]
      .filter((b) => canBlock(b, attacker))
      .sort((x, y) => creatureStats(g, x).power - creatureStats(g, y).power)[0];
    if (chump) {
      take(chump, attacker);
      if (!hasKeyword(g, attacker, "Trample")) incoming -= creatureStats(g, attacker).power;
    }
  }
  return blocks;
}

/** Une main de départ injouable : au plus un terrain, ou au plus un sort pour tout le reste (jamais après deux mulligans). */
function botShouldMulligan(g: GameState, me: GameState["players"][string]): boolean {
  if (me.mulligans >= 2) return false;
  const hand = me.zones.hand.map((id) => g.cards[id]!);
  const lands = hand.filter((c) => /\bLand\b/.test(typeLine(g, c))).length;
  return lands <= 1 || hand.length - lands <= 1;
}

function typeLine(g: GameState, card: CardInstance): string {
  const data = g.cardData[card.cardId];
  return data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "";
}

function manaCost(g: GameState, card: CardInstance): string {
  const data = g.cardData[card.cardId];
  return data?.faces?.[0]?.manaCost || data?.manaCost || "";
}

function manaValue(g: GameState, card: CardInstanceId | CardInstance): number {
  const c = typeof card === "string" ? g.cards[card]! : card;
  return g.cardData[c.cardId]?.manaValue ?? 0;
}

/** Psychic Paper : le choix par défaut (bot, chrono) : le nom et le premier type de créature de la créature équipée. */
export function defaultNameType(g: GameState): GameAction | null {
  const pending = g.nameTypeChoice;
  if (!pending) return null;
  const host = g.cards[g.cards[pending.cardId]?.attachedTo ?? ""];
  const data = host ? g.cardData[host.cardId] : undefined;
  // « Time Lord » est un seul type (205.3m) ; un type qui n'est pas un type de créature (véhicule, équipement) est refusé.
  const types = ((data?.typeLine ?? "").split("—")[1] ?? "").replace("Time Lord", "Time-Lord").trim().split(/\s+/).filter((t) => t && isCreatureSubtype(t));
  const type = types[0]?.replace("Time-Lord", "Time Lord") ?? "Human";
  return { type: "chooseNameType", cardId: pending.cardId, name: data?.name ?? "Psychic Paper", creatureType: type };
}
