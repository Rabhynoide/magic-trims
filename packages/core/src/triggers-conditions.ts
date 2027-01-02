import { NUMBER_WORDS, nomDansUnTexte } from "./text.js";
import { goadersOf, cardTypeLine, hasCreatureType, sharesCreatureType, isModified, staticConditionHolds, typeLineHasCreatureType } from "./statics.js";
import { colorsOf, creatureStats, hasKeyword, isCreature } from "./combat.js";
import { basePT, ligneHorsChamp } from "./layers.js";
import { areTeammates, isActivePlayer, teamOf } from "./modes.js";
import { matchesPermanent } from "./effects-match.js";
import { evenementTient } from "./triggers-evenements.js";
import { duringHolds, piecesMatch } from "./trigger-pieces.js";
import type { CardInstance, CardInstanceId, CastRecord, GameState, LastKnown, PlayerId } from "./types.js";
import { type TriggerCondition, type TriggerEvent, type Whose } from "./triggers-types.js";
import { statsConnues, type ContexteSi } from "./triggers-si.js";
import { type TriggeredAbility, castExtrasMatch, castFilterMatches, nombreDeTypes } from "./triggers-lancer.js";
import { statiquesEnVigueur } from "./statiques-en-vigueur.js";

/** 506.1 : les étapes de la phase de combat. */
const PHASE_DE_COMBAT = new Set(["beginCombat", "declareAttackers", "declareBlockers", "combatDamage", "endCombat"]);

export function whoseMatches(g: GameState, w: Whose, controllerId: PlayerId, playerId: PlayerId): boolean {
  if (w === "any") return true;
  const mine = playerId === controllerId;
  if (w === "you") return mine;
  return !mine && !areTeammates(g, playerId, controllerId);
}


/**
 * Tour partagé (805.4d) : l'étape commune de l'équipe active donne un événement par joueur. Une capacité « each player's » / « each opponent's »
 * ne se déclenche une fois par joueur que si elle parle de lui (« that player », « they ») ; toutes les autres (« the end step », « each combat »,
 * « your opponents' end step ») se déclenchent une seule fois. Renvoie vrai si cet événement est une répétition à ignorer.
 */
export function repeatedTeamStep(g: GameState, trigger: TriggeredAbility, event: TriggerEvent): boolean {
  const c = trigger.condition;
  if (!g.settings.sharedTurns || event.type !== "step" || c.on !== "step" || c.whose === "you" || c.enchanted || c.monarch || c.attachedController) return false;
  if (teamOf(g, event.playerId).find((id) => !g.players[id]!.hasConceded) === event.playerId) return false;
  const text = trigger.text.replace(/\([^)]*\)/g, "");
  const comma = text.indexOf(",");
  const perPlayer = /\beach (?:player|opponent)'s\b/i.test(text.slice(0, comma)) && /\b(?:that (?:player|opponent)|they|them|their)\b/i.test(text.slice(comma));
  return !perPlayer;
}


/** L'événement déclenche-t-il la capacité de cette source ? */
export function conditionMatches(
  g: GameState,
  condition: TriggerCondition,
  event: TriggerEvent,
  source: { instanceId: CardInstanceId; controllerId: PlayerId },
): boolean {
  const c = condition;
  // Conditions en pièces : le moment, puis l'objet de l'événement lu par son filtre.
  if (c.during && !duringHolds(g, c.during, source.controllerId)) return false;
  if (event.type === "targeted" && event.enPile && c.on !== "evenement") return false;
  // 305.4 : un terrain mis sur le champ de bataille par un effet n'a pas été joué.
  if (c.on === "enters" && c.sansEtreJouee && event.type === "enters" && event.jouee) return false;
  if (c.filter) return piecesMatch(g, c, event, source);
  if (c.on === "evenement") return evenementTient(g, c, event, source);
  // Curse of Vengeance : « enchanted player casts a spell » ; Aerial Extortionist : « another player casts … ».
  if (c.joueurEnchante && (!("playerId" in event) || g.cards[source.instanceId]?.attachedPlayer === undefined || g.cards[source.instanceId]!.attachedPlayer !== event.playerId)) return false;
  if (c.joueurChoisi && (!("playerId" in event) || !event.playerId || !g.cards[source.instanceId]?.chosenPlayers?.includes(event.playerId))) return false;
  if (c.autreJoueur && (!("playerId" in event) || event.playerId === source.controllerId)) return false;
  // Wedding Ring : « an opponent who controls an artifact named ~ draws a card during their turn ».
  if ((c.on === "draw" || c.on === "lifeGain" || c.on === "lifeLoss") && (event.type === "draw" || event.type === "lifeGain" || event.type === "lifeLoss")) {
    if (c.theirTurn && !isActivePlayer(g, event.playerId)) return false;
    if (c.notTheirTurn && isActivePlayer(g, event.playerId)) return false;
    if (c.nthMax !== undefined && (event.nth ?? 1) > c.nthMax) return false;
    if (c.premiereDeLEtape && (event.type !== "draw" || event.drawStepNth !== 1)) return false;
    if (c.exceptFirstInDrawStep && event.type === "draw" && event.drawStepNth === 1) return false;
    if (c.controlsSameName) {
      const name = g.cardData[g.cards[source.instanceId]?.cardId ?? ""]?.name;
      const controls = g.players[event.playerId]?.zones.battlefield.some((id) => g.cardData[g.cards[id]!.cardId]?.name === name);
      if (!name || !controls) return false;
    }
  }
  switch (event.type) {
    case "enters":
      if (c.on !== "enters") return false;
      if (c.fromGraveyard && event.fromZone !== "graveyard") return false;
      if (c.duCimetiereOuLancee && event.fromZone !== "graveyard" && !(event.cast && g.cards[event.cardId]?.castFromGraveyard)) return false;
      if (c.fromExile && event.fromZone !== "exile") return false;
      if (c.pasDeLaMain && !event.fromZone) return false;
      if (c.pasDepuis && event.fromZone && c.pasDepuis.some((z) => z === event.fromZone)) return false;
      if (c.fromYourGraveyard && g.cards[event.cardId]?.ownerId !== source.controllerId) return false;
      if (c.ifCast && !event.cast) return false;
      if (c.pendantCombat && !["beginCombat", "declareAttackers", "declareBlockers", "combatDamage", "endCombat"].includes(g.turn.step)) return false;
      if (c.tapped && !event.tapped) return false;
      if (c.attachee) {
        const hote = g.cards[g.cards[source.instanceId]?.attachedTo ?? ""];
        if (hote?.zone !== "battlefield" || !isCreature(g, hote)) return false;
      }
      if (c.self) return event.cardId === source.instanceId;
      if (c.enchantedPlayer && (g.cards[source.instanceId]?.attachedPlayer === undefined || g.cards[source.instanceId]?.attachedPlayer !== event.controllerId)) return false;
      if (c.commander) {
        const entered = g.cards[event.cardId];
        return Boolean(entered?.isCommander && entered.zone === "battlefield" && entered.ownerId === source.controllerId);
      }
      if (c.equipment) {
        const entered = g.cards[event.cardId];
        if (!entered || entered.zone !== "battlefield" || !/\bEquipment\b/.test((g.cardData[entered.cardId]?.faces?.[entered.faceIndex]?.typeLine ?? g.cardData[entered.cardId]?.typeLine ?? ""))) return false;
        if (c.nontoken && entered.isToken) return false;
        if (entered.instanceId === source.instanceId) return !!c.orSelf;
        return whoseMatches(g, c.whose, source.controllerId, event.controllerId);
      }
      if (c.orSelf && event.cardId === source.instanceId) return true;
      if (c.another && event.cardId === source.instanceId) return false;
      if (c.ownedByOpponent || c.nonland) {
        const entered = g.cards[event.cardId];
        if (!entered || entered.zone !== "battlefield") return false;
        if (c.nonland && event.land) return false;
        if (c.ownedByOpponent && !whoseMatches(g, "opponent", source.controllerId, entered.ownerId)) return false;
      }
      if (c.chosenType) {
        const chosen = g.cards[source.instanceId]?.chosenType;
        const entered = g.cards[event.cardId];
        if (!chosen || !entered || entered.zone !== "battlefield" || !hasCreatureType(g, entered, chosen)) return false;
      }
      if (c.orSubtype) {
        const entered = g.cards[event.cardId];
        if (!entered || entered.zone !== "battlefield") return false;
        if (!permanentMatches(g, entered, c) && !hasCreatureType(g, entered, c.orSubtype)) return false;
        return whoseMatches(g, c.whose, source.controllerId, event.controllerId);
      }
      if (c.subtype || c.landType || c.minPower !== undefined || c.legendary || c.nontoken || c.token || c.types || c.faceDown) {
        const entered = g.cards[event.cardId];
        if (!entered || entered.zone !== "battlefield") return false;
        if (c.faceDown && !entered.faceDown) return false;
        if (c.landType && !new RegExp(`\\b${c.landType}\\b`).test(cardTypeLine(g, entered))) return false;
        if (c.subtype && !hasCreatureType(g, entered, c.subtype)) return false;
        if (c.minPower !== undefined && creatureStats(g, entered).power < c.minPower) return false;
        if (!permanentMatches(g, entered, c)) return false;
      }
      if (c.creature && !event.creature) return false;
      if (c.land && !event.land) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.controllerId);
    case "dies":
      // Hantise : la source, en exil, hante la créature morte (choisie par `queueTriggers`).
      if (c.on === "hanteeMeurt") return g.cards[source.instanceId]?.zone === "exile";
      if (c.on !== "dies") return false;
      if (c.faceDown && !event.faceDown) return false;
      if (c.putWithSource && !g.cards[source.instanceId]?.putWith?.some((x) => x.id === event.cardId && (g.cards[x.id]?.moves ?? x.moves + 1) === x.moves + 1)) return false;
      if (event.cardId !== source.instanceId && (c.legendary || c.nontoken)) {
        if (c.nontoken && event.isToken) return false;
        const data = g.cardData[event.dataId];
        if (c.legendary && !/\bLegendary\b/.test(data?.faces?.[event.faceIndex]?.typeLine ?? data?.typeLine ?? "")) return false;
      }
      if (c.subtype && event.cardId !== source.instanceId) {
        const data = g.cardData[event.dataId];
        const face = data?.faces?.[event.faceIndex];
        if (!typeLineHasCreatureType(face?.typeLine ?? data?.typeLine ?? "", face?.oracleText ?? data?.oracleText ?? "", c.subtype)) return false;
      }
      if (c.subtypes && event.cardId !== source.instanceId) {
        const data = g.cardData[event.dataId];
        const face = data?.faces?.[event.faceIndex];
        if (!c.subtypes.some((s) => typeLineHasCreatureType(face?.typeLine ?? data?.typeLine ?? "", face?.oracleText ?? data?.oracleText ?? "", s))) return false;
      }
      if (c.keyword && event.cardId !== source.instanceId) {
        const had = c.keyword.keywords.some((k) => (event.keywords ?? []).includes(k));
        if (c.keyword.without ? had : !had) return false;
      }
      if (c.attacking && !event.attacking) return false;
      if (c.auCombat && !event.attacking && !event.blocking) return false;
      if (c.provoquee && !event.provoquee) return false;
      if (c.blesseeParTon && !event.sourcesDeBlessures?.some((b) => b.par === source.controllerId && new RegExp(`\\b${c.blesseeParTon}\\b`).test(b.types))) return false;
      if (c.damagedBySelf && !event.damagedBy?.includes(source.instanceId)) return false;
      if (c.notOwned && g.cards[event.cardId]?.ownerId === event.controllerId) return false;
      if (event.cardId === source.instanceId) return c.self;
      return c.others && whoseMatches(g, c.whose, source.controllerId, event.controllerId);
    case "step":
      if (c.on !== "step" || c.step !== event.step) return false;
      if (c.enchanted && g.cards[source.instanceId]?.attachedPlayer !== event.playerId) return false;
      if (c.attachedController) {
        const host = g.cards[g.cards[source.instanceId]?.attachedTo ?? ""];
        if (!host || host.zone !== "battlefield" || host.controllerId !== event.playerId) return false;
      }
      if (c.first && (g.turn.upkeeps ?? 1) > 1) return false;
      if (c.monarch && event.playerId !== g.monarch) return false;
      // 800.4j : le tour d'un joueur parti continue sans joueur actif : ce n'est l'étape d'aucun adversaire (« each opponent's end step »).
      if (c.whose === "opponent" && g.players[event.playerId]?.hasConceded) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "cast": {
      if (c.on !== "cast" || !whoseMatches(g, c.whose, source.controllerId, event.playerId)) return false;
      if (event.copied && !c.orCopy && !c.copie) return false;
      if (c.copie && !event.copied) return false;
      if (c.whileCommander && !controlsOwnCommander(g, source.controllerId)) return false;
      if (c.carte && g.cards[event.cardId]?.isToken) return false;
      if (c.notFromExile && event.spell?.zone === "exile") return false;
      if (c.paid) {
        const spell = g.cards[event.cardId];
        if (event.cardId !== source.instanceId || !spell || !(c.paid === "casualty" ? spell.casualtyPaid : c.paid === "conspire" ? spell.conspirePaid : (spell.replicatePaid ?? 0) > 0)) return false;
      }
      if (c.self) return event.cardId === source.instanceId;
      const spell: CastRecord = event.spell ?? { cardId: event.cardId, typeLine: event.typeLine, colors: [], manaValue: 0, fromHand: true, hasX: false };
      if (!castFilterMatches(c, spell)) return false;
      if (c.chosenType) {
        const chosen = g.cards[source.instanceId]?.chosenType;
        if (!chosen || !castFilterMatches({ types: [], notTypes: [], subtypes: [chosen] }, spell)) return false;
      }
      if (c.sharesType) {
        const me = g.cards[source.instanceId];
        const cast = g.cards[event.cardId];
        const castData = cast && g.cardData[cast.cardId];
        const meData = me && g.cardData[me.cardId];
        if (!me || !cast || !castData || !meData) return false;
        const castFace = castData.faces?.[cast.faceIndex];
        if (!sharesCreatureType({ typeLine: cardTypeLine(g, me), oracleText: meData.faces?.[me.faceIndex]?.oracleText ?? meData.oracleText ?? "" }, { typeLine: event.typeLine || (castFace?.typeLine ?? castData.typeLine), oracleText: castFace?.oracleText ?? castData.oracleText ?? "" })) return false;
      }
      if (c.chosenColor) {
        const couleur = g.cards[source.instanceId]?.chosenType;
        if (!couleur || !spell.colors.includes(couleur)) return false;
      }
      if (c.mainPhase && !(isActivePlayer(g, source.controllerId) && (g.turn.step === "main1" || g.turn.step === "main2"))) return false;
      if (c.casterTurn && !isActivePlayer(g, event.playerId)) return false;
      if (c.tonTour && !isActivePlayer(g, source.controllerId)) return false;
      if (c.enCombat && !PHASE_DE_COMBAT.has(g.turn.step)) return false;
      if (c.moinsQueForce && !(g.cards[source.instanceId] && spell.manaValue < creatureStats(g, g.cards[source.instanceId]!).power)) return false;
      if (c.forceSource) {
        const force = g.cards[source.instanceId] ? creatureStats(g, g.cards[source.instanceId]!).power : undefined;
        if (force === undefined || (c.forceSource === "eq" ? spell.manaValue !== force : spell.manaValue > force)) return false;
      }
      if (c.cibleAutre && (g.cards[event.cardId]?.targets ?? []).some((t) => t.kind === "card" && t.id === source.instanceId)) return false;
      if (c.typeInedit && !typeDeCreatureInedit(g, event.cardId, source.controllerId)) return false;
      if (c.plusQueExperience && spell.manaValue <= (g.players[source.controllerId]?.counters.experience ?? 0)) return false;
      if (c.manaValueCounters && spell.manaValue !== (g.cards[source.instanceId]?.counters[c.manaValueCounters] ?? 0)) return false;
      if (c.minNth !== undefined) {
        const historique = g.players[event.playerId]?.castHistory;
        const tous = historique?.turn === g.turn.number ? historique.spells : [spell];
        const sorts = tous.filter((s) => s.cardId === event.cardId || castFilterMatches(c, s));
        const rang = sorts.findIndex((s) => s.cardId === event.cardId) + 1;
        if ((rang || sorts.length) < c.minNth) return false;
      }
      if (c.targetsSelf && !g.cards[event.cardId]?.targets?.some((t) => t.kind === "card" && t.id === source.instanceId)) return false;
      if (c.targetsOnlySelf) {
        const ts = g.cards[event.cardId]?.targets ?? [];
        if (ts.length === 0 || !ts.every((t) => t.kind === "card" && t.id === source.instanceId)) return false;
      }
      if (!castExtrasMatch(g, c, event.cardId, source.controllerId, source as CardInstance)) return false;
      if (c.opponentsTurn && isActivePlayer(g, event.playerId)) return false;
      // Erayo : le quatrième sort lancé ce tour, tous joueurs confondus.
      if (c.rangDuTour !== undefined && g.turnOrder.reduce((n, id) => n + (g.players[id]!.castHistory?.turn === g.turn.number ? g.players[id]!.castHistory!.spells.filter((s) => castFilterMatches(c, s)).length : 0), 0) !== c.rangDuTour) return false;
      if (c.nth !== undefined) {
        // Rang parmi les sorts du même genre lancés par ce joueur ce tour, jusqu'à celui-ci compris.
        const player = g.players[event.playerId];
        const spells = player?.castHistory?.turn === g.turn.number ? player.castHistory.spells : [spell];
        const upTo = spells.findIndex((s) => s.cardId === event.cardId);
        const rank = (upTo < 0 ? spells : spells.slice(0, upTo + 1)).filter((s) => castFilterMatches(c, s)).length;
        if (rank !== c.nth) return false;
      }
      return true;
    }
    case "targeted":
      if (c.on === "chosenPlayer") return !!c.targeted && !!event.targetPlayerId && !!g.cards[source.instanceId]?.chosenPlayers?.includes(event.targetPlayerId);
      // Nowhere to Run : la garde des créatures adverses ne se déclenche pas (elle n'est pas « contrecarrée »).
      if (c.on === "targeted" && c.garde && /\bCreature\b/.test(cardTypeLine(g, g.cards[source.instanceId]!)) && statiquesEnVigueur(g, undefined, "malgreTalisman").some((a) => a.s.sansGarde && a.controllerId !== source.controllerId && !areTeammates(g, a.controllerId, source.controllerId))) return false;
      return c.on === "targeted" && event.cardId === source.instanceId && whoseMatches(g, "opponent", source.controllerId, event.playerId);
    case "attacks":
    case "blocks":
      if (c.on !== "combat" || !(event.type === "attacks" ? c.attacks : c.blocks)) return false;
      if (c.first && !(event.type === "attacks" && event.first)) return false;
      // 509.3a : « blocks » une seule fois, 509.3b : « blocks a creature » une fois par attaquant bloqué, 509.3e : « blocks two or more creatures ».
      if (event.type === "blocks" && event.suite && !c.blocksOne && !c.blocksKeyword && !c.orBecomesBlockedBy) return false;
      if (c.blocksMin !== undefined && !(event.type === "blocks" && event.bloques >= c.blocksMin)) return false;
      if (c.enlisted && !g.combat?.enlisted?.[event.cardId]) return false;
      if (c.defender) {
        const attacked = g.combat?.attackers[event.cardId];
        if (!attacked || event.type !== "attacks") return false;
        if (c.defender === "you" && attacked !== source.controllerId) return false;
        if (c.defender === "opponent" && !whoseMatches(g, "opponent", source.controllerId, attacked)) return false;
        if (c.defender === "monarch" && attacked !== g.monarch) return false;
        if (c.defender === "moreLife" && !((g.players[attacked]?.life ?? 0) > (g.players[source.controllerId]?.life ?? 0))) return false;
        if (c.defender === "mostLife") {
          const top = Math.max(...g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded).map((p) => p.life));
          if (g.players[attacked]?.life !== top) return false;
        }
      }
      if (c.keyword) {
        const attacker = g.cards[event.cardId];
        if (!attacker || !hasKeyword(g, attacker, c.keyword.replace(/\b\w/g, (l) => l.toUpperCase()) as Parameters<typeof hasKeyword>[2])) return false;
      }
      if (c.alone && Object.keys(g.combat?.attackers ?? {}).length !== 1) return false;
      if (c.withOthers !== undefined) {
        if (event.cardId !== source.instanceId || Object.keys(g.combat?.attackers ?? {}).length < c.withOthers + 1) return false;
      }
      if (c.blocksKeyword) {
        const blocked = event.type === "blocks" ? g.cards[event.attackerId] : undefined;
        if (!blocked || !hasKeyword(g, blocked, c.blocksKeyword.replace(/\b\w/g, (l) => l.toUpperCase()) as Parameters<typeof hasKeyword>[2])) return false;
      }
      if (c.saddled && !(event.cardId === source.instanceId && g.cards[source.instanceId]?.saddled)) return false;
      if (c.withGreaterPower) {
        if (event.type !== "attacks" || event.cardId !== source.instanceId) return false;
        const mine = creatureStats(g, g.cards[source.instanceId]!).power;
        return Object.keys(g.combat?.attackers ?? {}).some((id) => id !== source.instanceId && g.cards[id]?.zone === "battlefield" && creatureStats(g, g.cards[id]!).power > mine);
      }
      if (c.attached) return g.cards[source.instanceId]?.attachedTo === event.cardId || (!!c.orSelf && event.cardId === source.instanceId);
      if (c.yours) {
        const attacker = g.cards[event.cardId];
        if (!attacker || attacker.zone !== "battlefield" || attacker.controllerId !== source.controllerId) return false;
        if (c.yours.subtype && !hasCreatureType(g, attacker, c.yours.subtype)) return false;
        if (c.yours.commander && !(attacker.isCommander && attacker.ownerId === source.controllerId)) return false;
        if (c.yours.attachedState && !Object.values(g.cards).some((a) => a.attachedTo === attacker.instanceId && a.zone === "battlefield" && /\b(?:Aura|Equipment)\b/.test(cardTypeLine(g, a)))) return false;
        if (c.yours.chosenType) {
          const chosen = g.cards[source.instanceId]?.chosenType;
          if (!chosen || !hasCreatureType(g, attacker, chosen)) return false;
        }
        return true;
      }
      return c.anyCreature ? true : event.cardId === source.instanceId;
    case "blocked":
      if (c.on === "combat") return !!c.orBecomesBlocked && event.cardId === source.instanceId;
      if (c.on === "becomesBlocked" && c.whose) {
        const attacker = g.cards[event.cardId];
        return !!attacker && whoseMatches(g, c.whose, source.controllerId, attacker.controllerId) && (!c.subtype || hasCreatureType(g, attacker, c.subtype));
      }
      return c.on === "becomesBlocked" && event.cardId === source.instanceId;
    case "blockedBy": {
      if (c.on === "combat" && c.orBecomesBlockedBy) return event.cardId === source.instanceId;
      if (c.on !== "becomesBlockedBy") return false;
      if (c.attached ? g.cards[source.instanceId]?.attachedTo !== event.cardId : event.cardId !== source.instanceId) return false;
      if (c.withoutKeyword) {
        const blocker = g.cards[event.blockerId];
        if (!blocker || hasKeyword(g, blocker, c.withoutKeyword.replace(/\b\w/g, (l) => l.toUpperCase()) as Parameters<typeof hasKeyword>[2])) return false;
      }
      return true;
    }
    case "attackDeclared": {
      if (c.on !== "attack" || !whoseMatches(g, c.whose, source.controllerId, event.playerId)) return false;
      if (c.commander && !Object.keys(event.attackers).some((id) => (g.cards[id]?.isCommander && g.cards[id]!.ownerId === source.controllerId) || (c.orSelf && id === source.instanceId))) return false;
      if (c.modified && !Object.keys(event.attackers).some((id) => g.cards[id]?.controllerId === source.controllerId && isModified(g, g.cards[id]!))) return false;
      if (c.vehicles && !Object.keys(event.attackers).some((id) => g.cards[id]?.controllerId === source.controllerId && /\bVehicle\b/.test((g.cardData[g.cards[id]!.cardId]?.faces?.[g.cards[id]!.faceIndex]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")))) return false;
      if (c.alone) {
        const ids = Object.keys(event.attackers);
        if (ids.length !== 1 || g.cards[ids[0]!]?.controllerId !== source.controllerId) return false;
      }
      if (c.yourPlaneswalkers && !Object.keys(event.attackers).some((id) => { const pw = g.combat?.attackTargets?.[id]; return !!pw && g.cards[pw]?.controllerId === source.controllerId && /\bPlaneswalker\b/.test(cardTypeLine(g, g.cards[pw]!)); })) return false;
      if (c.attackersWith && Object.keys(event.attackers).filter((id) => g.cards[id]?.controllerId === source.controllerId && matchesPermanent(g, g.cards[id]!, c.attackersWith!, source.controllerId)).length < (c.min ?? 1)) return false;
      if (c.perOpponentDefender && !Object.values(event.attackers).some((d) => whoseMatches(g, "opponent", source.controllerId, d))) return false;
      const attackers = Object.entries(event.attackers).filter(([id]) => !c.playerOnly || !g.combat?.attackTargets?.[id]).map(([, d]) => d).filter((d) => c.defender === "initiative" ? !!g.initiative && d === g.initiative : c.defender !== "you" || d === source.controllerId);
      return attackers.length >= (c.min ?? 1);
    }
    case "replacedExile":
      return c.on === "replacedExile" && event.sourceId === source.instanceId;
    case "playerLost":
      return c.on === "playerLost" && whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "searched":
      return (c.on === "searchedLibrary" || (c.on === "scried" && !!c.orSearch)) && whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "doorUnlocked":
      if (c.on === "unlockDoor") return event.cardId === source.instanceId && (c.door === undefined || c.door === event.door);
      return c.on === "fullyUnlocked" && event.full && whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "playerAttacked":
      if (c.on === "chosenPlayer") return !!c.attacked && !!g.cards[source.instanceId]?.chosenPlayers?.includes(event.playerId);
      if (c.on === "enchantedPlayerAttacked") return g.cards[source.instanceId]?.attachedPlayer === event.playerId;
      if (c.on !== "attackPlayer" || !whoseMatches(g, c.whose, source.controllerId, event.attackerId)) return false;
      if (c.attackersWith && (event.cardIds ?? []).filter((id) => g.cards[id]?.controllerId === source.controllerId && matchesPermanent(g, g.cards[id]!, c.attackersWith!, source.controllerId)).length < (c.min ?? 1)) return false;
      return !c.equipped || (event.cardIds ?? []).some((id) => Object.values(g.cards).some((a) => a.attachedTo === id && a.zone === "battlefield" && /\bEquipment\b/.test(cardTypeLine(g, a))));
    case "unblocked":
      return c.on === "unblocked" && event.defender === source.controllerId && whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "sacrificed":
      if (c.on !== "sacrificed" || (c.nontoken && event.isToken) || (c.token && !event.isToken)) return false;
      if (c.self && event.cardId !== source.instanceId) return false;
      if (c.subtype && !sacrificedHasType(g, event, c.subtype) && !(c.orSubtype && sacrificedHasType(g, event, c.orSubtype))) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.controllerId);
    case "controlChanged":
      if (c.on === "lostControl") return event.cardId === source.instanceId && event.previousControllerId !== undefined && event.previousControllerId === source.controllerId;
      if (c.on === "controleGagne") return event.cardId === source.instanceId && event.controllerId === source.controllerId && event.previousControllerId !== undefined && event.previousControllerId !== event.controllerId;
      if (c.on === "controlePris") {
        const pris = g.cards[event.cardId];
        return event.previousControllerId === source.controllerId && !!pris && whoseMatches(g, "opponent", source.controllerId, event.controllerId) && matchesPermanent(g, pris, c.filtre, source.controllerId);
      }
      return c.on === "controlledByNonOwner" && event.cardId === source.instanceId && g.cards[source.instanceId]?.ownerId !== event.controllerId;
    case "exploits":
      // Colonel Autumn : « Whenever a creature you control exploits a creature ».
      if (c.on === "exploits" && c.yours) return g.cards[event.cardId]?.controllerId === source.controllerId;
      return c.on === "exploits" && event.cardId === source.instanceId;
    case "enlisted":
      return c.on === "enlisted" && event.cardId === source.instanceId;
    case "exerted":
      return c.on === "exerted" && (c.self ? event.cardId === source.instanceId : !!c.whose && whoseMatches(g, c.whose, source.controllerId, event.playerId));
    case "untapped":
      return c.on === "untapped" && event.cardId === source.instanceId && (!c.untapStep || !!event.untapStep);
    case "lastTimeCounter":
      return c.on === "timeCounter" && event.cardId === source.instanceId;
    case "countersRemoved":
      return c.on === "countersRemoved" && event.cardId === source.instanceId && event.kind === c.kind && (event.zone === "exile") === !!c.exiled;
    case "phasedOut":
    case "putIntoExile":
      if (c.on === "massZone" && event.type === "putIntoExile") {
        if (c.fromZones && !(event.from && c.fromZones.includes(event.from))) return false;
        if (c.ownedByYou && event.ownerId !== source.controllerId) return false;
      }
      return c.on === "massZone" && c.what === (event.type === "phasedOut" ? "phasedOut" : "exiled") && !(c.others && event.cardId === source.instanceId);
    case "miracleRevealed":
      return c.on === "miracle" && event.cardId === source.instanceId;
    case "sortResolu":
      return c.on === "sortResolu" && event.cardId === source.instanceId;
    case "madnessExiled":
      return c.on === "madness" && event.cardId === source.instanceId;
    case "transformed":
      return c.on === "transformed" && event.cardId === source.instanceId;
    case "dayNightChanged":
      return c.on === "dayNight";
    case "mutated":
      return c.on === "mutated" && event.cardId === source.instanceId;
    case "turnedFaceUp":
      if (c.on !== "turnedFaceUp") return false;
      if (c.another && event.cardId === source.instanceId && !c.orSelf) return false;
      if (c.creature && !/\bCreature\b/.test(cardTypeLine(g, g.cards[event.cardId]!))) return false;
      return c.self ? event.cardId === source.instanceId : whoseMatches(g, c.whose, source.controllerId, event.controllerId);
    case "tapped": {
      if (c.on !== "tapped" || (c.forMana && !event.forMana)) return false;
      if (c.self) return event.cardId === source.instanceId;
      const tapped = g.cards[event.cardId];
      if (!tapped || (c.types.length > 0 && !c.types.every((t) => new RegExp(`\\b${t}\\b`, "i").test(typeLineOf(g, tapped))))) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.controllerId);
    }
    case "classLevel":
      return c.on === "classLevel" && event.cardId === source.instanceId && event.level === c.level;
    case "crewed":
      return c.on === "crewed" && event.cardId === source.instanceId && (!c.first || event.first);
    case "damaged": {
      if (c.on !== "damaged" || (c.first && !event.first) || (c.combat && !event.combat) || (c.noncombat && event.combat) || (c.minAmount && event.amount < c.minAmount)) return false;
      if (c.orPaired && event.cardId !== source.instanceId && event.pairedWith === source.instanceId) return true;
      if (c.permanent) {
        // Wrathful Raptors : le permanent blessé (même mort de ces blessures : dernière information connue, 603.10a / 603.2).
        const hurt = g.cards[event.cardId];
        if (!hurt) return false;
        const seen = hurt.zone === "battlefield" ? hurt : event.was ? { ...hurt, zone: "battlefield" as const, controllerId: event.was.controllerId, cardId: event.was.dataId, faceIndex: event.was.faceIndex } : null;
        return !!seen && matchesPermanent(g, seen, c.permanent, source.controllerId);
      }
      return c.attached ? !!event.cardId && g.cards[source.instanceId]?.attachedTo === event.cardId : event.cardId === source.instanceId;
    }
    case "milled":
      return c.on === "milled" && !c.each && whoseMatches(g, c.whose, source.controllerId, event.playerId) && (!c.nonland || event.amount > 0);
    case "milledCard":
      return c.on === "milled" && !!c.each && whoseMatches(g, c.whose, source.controllerId, event.playerId) && (!c.nonland || !event.land);
    case "toGraveyard": {
      if (c.on !== "toGraveyard" || !whoseMatches(g, c.whose, source.controllerId, event.playerId)) return false;
      if (c.selfOnly) return event.cardId === source.instanceId && (!c.fromLibrary || event.from === "library");
      if (c.notSelf && event.cardId === source.instanceId) return false;
      if (c.fromLibrary && event.from !== "library") return false;
      if (c.notFromBattlefield && event.from === "battlefield") return false;
      if (c.fromHandOrLibrary && event.from !== "hand" && event.from !== "library") return false;
      if (c.cardSubtype) {
        const card = g.cards[event.cardId];
        const tl = card ? ligneHorsChamp(g, card) : "";
        if (!new RegExp(`\\b${c.cardSubtype}\\b`).test(tl.split("—")[1] ?? "")) return false;
      }
      if (c.cardType) {
        const card = g.cards[event.cardId];
        const data = card && g.cardData[card.cardId];
        if (!data || !new RegExp(`\\b${c.cardType}\\b`, "i").test(data.faces?.[0]?.typeLine ?? data.typeLine ?? "")) return false;
      }
      return true;
    }
    case "manaSpentCasting":
      return c.on === "expend" && event.playerId === source.controllerId && event.before < c.n && event.after >= c.n;
    case "leftGraveyard":
      return c.on === "leftGraveyard" && event.playerId === source.controllerId && (!c.types || c.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(event.typeLine)));
    case "damageDealt": {
      if (c.on !== "dealsDamage" || (c.combat && !event.combat) || (c.noncombat && event.combat)) return false;
      if (c.by === "self" && event.cardId !== source.instanceId) return false;
      if (c.excess && !((event.excess ?? 0) > 0)) return false;
      if (c.by === "attached" && !(event.attachments ?? []).some((a) => a.cardId === source.instanceId)) return false;
      if (c.by === "yours" && event.controllerId !== source.controllerId) return false;
      if (c.another && event.cardId === source.instanceId) return false;
      if (c.exactly !== undefined && event.amount !== c.exactly) return false;
      if (c.egalesALEndurance && event.amount !== event.endurance) return false;
      if (c.color) {
        const dealer = g.cards[event.cardId];
        if (!dealer || !colorsOf(g, dealer).includes(c.color)) return false;
      }
      if (c.yourTurn && !isActivePlayer(g, source.controllerId)) return false;
      if (c.creature) {
        const dealer = g.cards[event.cardId];
        const tl = dealer?.zone === "battlefield" ? cardTypeLine(g, dealer) : event.was ? (g.cardData[event.was.dataId]?.faces?.[event.was.faceIndex]?.typeLine ?? g.cardData[event.was.dataId]?.typeLine ?? "") : "";
        if (!/\bCreature\b/.test(tl)) return false;
      }
      if (c.noncreature) {
        const dealer = g.cards[event.cardId];
        if (!dealer || /\bCreature\b/.test(cardTypeLine(g, dealer))) return false;
      }
      const target = event.targetId ? g.cards[event.targetId] : undefined;
      const targetType = target ? cardTypeLine(g, target) : "";
      switch (c.to) {
        case "creature":
          return /\bCreature\b/.test(targetType);
        case "opponent":
          return !!event.playerId && whoseMatches(g, "opponent", source.controllerId, event.playerId);
        case "playerOrPlaneswalker":
          return !!event.playerId || /\bPlaneswalker\b/.test(targetType);
        case "playerOrBattle":
          return !!event.playerId || /\bBattle\b/.test(targetType);
        default:
          return true;
      }
    }
    case "countersPut":
      if (c.on === "countersPut" && c.byYouOnAny) {
        const target = g.cards[event.cardId];
        return !!target && target.zone === "battlefield" && /\bCreature\b/.test(cardTypeLine(g, target)) && event.by === source.controllerId && (c.kind === "*" || event.kind === c.kind) && (!c.yours || target.controllerId === source.controllerId);
      }
      if (c.on === "countersPut" && c.byYouOnPermanent) {
        const target = g.cards[event.cardId];
        return !!target && target.zone === "battlefield" && event.by === source.controllerId && event.kind === c.kind && target.controllerId === source.controllerId;
      }
      if (c.on === "countersPut" && c.byYouOnOther) {
        const other = g.cards[event.cardId];
        return !!other && other.instanceId !== source.instanceId && other.zone === "battlefield" && /\bCreature\b/.test(cardTypeLine(g, other)) && event.by === source.controllerId;
      }
      return c.on === "countersPut" && event.cardId === source.instanceId && (c.kind === "*" || event.kind === c.kind) && (!c.firstEachTurn || !!event.first) && (c.nth === undefined || (event.before < c.nth && event.before + event.amount >= c.nth));
    case "unattached":
      return c.on === "unattached" && event.cardId === source.instanceId;
    case "combatDamage":
    case "playerDamage": {
      if (c.on !== "combatDamage") return false;
      if (event.type === "playerDamage" && (!c.anyDamage || (event.horsCreature && !c.self && !c.attached))) return false;
      if (c.joueurNomme !== undefined && nomDansUnTexte(g.players[event.playerId]?.name ?? "") !== c.joueurNomme) return false;
      if (c.self && event.cardId !== source.instanceId) return false;
      if (c.attached && g.cards[source.instanceId]?.attachedTo !== event.cardId) return false;
      if (c.keyword) {
        const dealer = g.cards[event.cardId];
        if (!dealer || !hasKeyword(g, dealer, c.keyword.replace(/\b\w/g, (l) => l.toUpperCase()) as Parameters<typeof hasKeyword>[2])) return false;
      }
      if (c.commander && !g.cards[event.cardId]?.isCommander) return false;
      if (c.basePower !== undefined) {
        const dealer = g.cards[event.cardId];
        if (!dealer || basePT(g, dealer).power !== c.basePower) return false;
      }
      if (c.powerAboveBase) {
        const dealer = g.cards[event.cardId];
        if (!dealer || creatureStats(g, dealer).power <= basePT(g, dealer).power) return false;
      }
      if (c.toOwner && g.cards[event.cardId]?.ownerId !== event.playerId) return false;
      if (c.auJoueurEnchante && g.cards[source.instanceId]?.attachedPlayer !== event.playerId) return false;
      if (c.whileMonarch && !(event.type === "combatDamage" && event.wasMonarch)) return false;
      if (c.goaded) {
        const dealer = g.cards[event.cardId];
        if (!dealer || goadersOf(g, dealer).length === 0) return false;
      }
      if (c.modified) {
        const dealer = g.cards[event.cardId];
        if (!dealer || !isModified(g, dealer)) return false;
      }
      if (c.token || c.nontoken || c.legendary || c.types) {
        const dealer = g.cards[event.cardId];
        if (!dealer || !permanentMatches(g, dealer, c)) return false;
      }
      if (c.subtype) {
        const dealer = g.cards[event.cardId];
        if (!dealer || !hasCreatureType(g, dealer, c.subtype)) return false;
      }
      // « equipped creature … you draw » : la créature équipée peut être à un autre joueur.
      const creatureOk = c.attached || whoseMatches(g, c.creature, source.controllerId, event.controllerId);
      return creatureOk && whoseMatches(g, c.player, source.controllerId, event.playerId);
    }
    case "defeated":
      return c.on === "defeated" && event.cardId === source.instanceId;
    case "lifeState":
      return (c.on === "lifeAtLeast" || c.on === "stateHolds") && event.cardId === source.instanceId;
    case "lore":
      return c.on === "chapter" && event.cardId === source.instanceId && c.chapters.some((n) => n > event.from && n <= event.to);
    case "draw":
      if (c.on !== "draw" || (c.nth !== undefined && event.nth !== c.nth)) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "leaves":
      if (c.on !== "leaves") return false;
      if (c.to && !c.to.includes(event.to)) return false;
      if (c.enchanted) return Boolean(event.auras?.some((a) => a.cardId === source.instanceId));
      if (c.counter) return !!event.creature && (event.counters?.[c.counter] ?? 0) > 0;
      if (c.commander) return !!g.cards[event.cardId]?.isCommander && g.cards[event.cardId]!.ownerId === source.controllerId;
      if (c.others) return event.cardId !== source.instanceId && !!event.creature;
      return event.cardId === source.instanceId;
    case "playerDamaged":
      if (c.on === "youDealt") return event.playerId === source.controllerId && event.amount > 0;
      return c.on === "playerDamaged" && Boolean(g.cards[source.instanceId]?.chosenPlayers?.includes(event.playerId));
    case "damagePrevented":
      return c.on === "youPrevented" && event.playerId === source.controllerId;
    case "landPlayed": {
      if (c.on !== "landPlayed") return false;
      if (c.fromExile && !event.fromExile) return false;
      if (c.notSelf && event.cardId === source.instanceId) return false;
      if (c.minTypes !== undefined) {
        const jouee = event.cardId ? g.cards[event.cardId] : undefined;
        const d = jouee ? g.cardData[jouee.cardId] : undefined;
        if (nombreDeTypes(d?.faces?.[jouee!.faceIndex]?.typeLine ?? d?.typeLine ?? "") < c.minTypes) return false;
      }
      if (c.legendary) {
        const land = event.cardId ? g.cards[event.cardId] : undefined;
        const data = land ? g.cardData[land.cardId] : undefined;
        if (!/\bLegendary\b/.test(data?.faces?.[land!.faceIndex]?.typeLine ?? data?.typeLine ?? "")) return false;
      }
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    }
    case "crime":
      return c.on === "crime" && whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "connived":
      if (c.on !== "connived") return false;
      return whoseMatches(g, c.whose, source.controllerId, event.controllerId);
    case "roomEntered":
      return c.on === "roomEntered" && event.cardId === source.instanceId;
    case "speedTrigger":
      return c.on === "speedTrigger" && event.playerId === source.controllerId;
    case "initiativeHit":
      return c.on === "initiativeHit" && event.holderId === source.controllerId;
    case "tookInitiative":
      return c.on === "tookInitiative" && whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "becameMonarch":
      return c.on === "becameMonarch" && whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "dungeonCompleted":
      return c.on === "dungeonCompleted" && whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "ringTempted":
      if (c.on !== "ringTempted" || (c.chosen && !event.bearer)) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "coinFlip":
      if (c.on !== "coinFlip" || (c.won !== undefined && c.won !== event.won)) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "blockersDeclared":
      return c.on === "blockersDeclared";
    case "clashed":
      if (c.on !== "clashed" || (c.won && !event.won)) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "voteFini":
      return c.on === "voteFini";
    case "diceRolled":
      if (c.on !== "diceRolled") return false;
      if (c.groupe && event.rang) return false;
      if (c.naturel !== undefined && (event.naturel === undefined || event.naturel !== (c.naturel === "max" ? event.faces : c.naturel))) return false;
      if (c.rangDuTour !== undefined && event.duTour !== c.rangDuTour) return false;
      if (c.min !== undefined && (event.amount ?? 0) < c.min) return false;
      if (c.max !== undefined && (event.amount === undefined || event.amount > c.max)) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "explored":
      if (c.on !== "explored" || (c.terrain !== undefined && c.terrain !== event.land)) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.controllerId);
    case "manifestedDread":
      return c.on === "manifestedDread" && whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "scried":
      return c.on === "scried" && whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "evidenceCollected":
      return c.on === "evidenceCollected" && whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "proliferated":
      return c.on === "proliferated" && whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "surveilled":
      if (c.on === "scried") return Boolean(c.orSurveil) && whoseMatches(g, c.whose, source.controllerId, event.playerId);
      if (c.on !== "surveilled") return false;
      if (c.first && event.nth !== 1) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "activated":
      if (c.on !== "activated") return false;
      if (c.artifact && !/\bArtifact\b/.test(event.typeLine)) return false;
      if (c.loyalty && !event.loyalty) return false;
      if (c.hasX && !event.hasX) return false;
      if (c.minMana !== undefined && (event.mana ?? 0) < c.minMana) return false;
      if (c.targetsOnlySelf) {
        const ts = g.cards[event.cardId]?.targets ?? [];
        if (ts.length === 0 || !ts.every((t) => t.kind === "card" && t.id === source.instanceId)) return false;
      }
      if (c.planeswalkerType && !(/\bPlaneswalker\b/.test(event.typeLine) && new RegExp(`—.*\\b${c.planeswalkerType}\\b`).test(event.typeLine))) return false;
      if (c.attachedHost && g.cards[source.instanceId]?.attachedTo !== event.sourceId) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "cycled":
      if (c.on !== "cycled") return false;
      if (c.self) return event.cardId === source.instanceId;
      if (c.notSelf && event.cardId === source.instanceId) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    case "schemeSetInMotion":
      if (c.on !== "schemeSetInMotion") return false;
      if (c.nonOngoing) return event.playerId === source.controllerId && !/\bOngoing\b/.test(g.cardData[g.cards[event.cardId]?.cardId ?? ""]?.typeLine ?? "Ongoing");
      return event.cardId === source.instanceId;
    case "renowned":
      return c.on === "renowned" && event.cardId === source.instanceId;
    case "monstrous":
      return c.on === "monstrous" && event.cardId === source.instanceId;
    case "evolves":
      return c.on === "evolves" && event.cardId === source.instanceId;
    case "premiereRevelee": {
      if (c.on !== "premiereRevelee" || event.sourceId !== source.instanceId) return false;
      const card = g.cards[event.cardId];
      const data = card && g.cardData[card.cardId];
      const type = (data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "").toLowerCase();
      return c.mots.some((mots) => mots.every((w) => (w.startsWith("non") ? !new RegExp(`\\b${w.slice(3)}\\b`).test(type) : new RegExp(`\\b${w}\\b`).test(type))));
    }
    case "discarded": {
      if (c.on !== "discarded" || !whoseMatches(g, c.whose, source.controllerId, event.playerId)) return false;
      if (c.notSelf && event.cardId === source.instanceId) return false;
      if (c.cardType) {
        const card = g.cards[event.cardId];
        const data = card && g.cardData[card.cardId];
        const type = (data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "").toLowerCase();
        // « noncreature, nonland card » : chaque mot doit tenir.
        const ok = c.cardType.split(", ").every((w) => {
          const neg = w.startsWith("non");
          return new RegExp(`\\b${neg ? w.slice(3) : w}\\b`).test(type) !== neg;
        });
        if (!data || !ok) return false;
      }
      return true;
    }
    case "lifeGain":
    case "lifeLoss":
      if (c.on !== event.type || (c.nth !== undefined && event.nth !== c.nth) || (c.exactAmount !== undefined && event.amount !== c.exactAmount)) return false;
      return whoseMatches(g, c.whose, source.controllerId, event.playerId);
    default:
      return c.on === event.type && whoseMatches(g, c.whose, source.controllerId, event.playerId);
  }
}


/** Le joueur contrôle-t-il un de ses commandants (« if you control your commander ») ? */
/** Volo : le sort de créature ne partage de type ni avec une créature que l'on contrôle, ni avec une carte de créature de son cimetière. */
function typeDeCreatureInedit(g: GameState, sortId: CardInstanceId, joueur: PlayerId): boolean {
  const sort = g.cards[sortId];
  const p = g.players[joueur];
  if (!sort || !p) return false;
  const decrit = (card: CardInstance) => {
    const data = g.cardData[card.cardId];
    return { typeLine: cardTypeLine(g, card), oracleText: data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "" };
  };
  const lui = decrit(sort);
  const autres = [...p.zones.battlefield, ...p.zones.graveyard].map((id) => g.cards[id]!).filter((x) => x.instanceId !== sortId && !x.faceDown && /\bCreature\b/.test(cardTypeLine(g, x)));
  return !autres.some((x) => sharesCreatureType(decrit(x), lui));
}

export function controlsOwnCommander(g: GameState, playerId: PlayerId): boolean {
  return Boolean(g.players[playerId]?.zones.battlefield.some((id) => g.cards[id]?.isCommander && g.cards[id]!.ownerId === playerId));
}


/** Type actuel d'un permanent (face visible). */
export function typeLineOf(g: GameState, card: CardInstance): string {
  const data = g.cardData[card.cardId];
  return data?.faces?.[card.faceIndex]?.typeLine ?? data?.typeLine ?? "";
}


/** Le permanent a-t-il les qualités demandées (légendaire, jeton ou non, types) ? */
export function permanentMatches(g: GameState, card: CardInstance, f: { legendary?: boolean; nontoken?: boolean; token?: boolean; types?: string[] }): boolean {
  if (f.nontoken && card.isToken) return false;
  if (f.token && !card.isToken) return false;
  const type = typeLineOf(g, card);
  if (f.legendary && !/\bLegendary\b/.test(type)) return false;
  if (f.types && !f.types.every((t) => new RegExp(`\\b${t}\\b`, "i").test(type))) return false;
  return true;
}


/** Nom de la face visible d'une carte. */
export function nameOf(g: GameState, card: CardInstance): string | undefined {
  const data = g.cardData[card.cardId];
  // 709.5 : une Salle sans porte déverrouillée n'a pas de nom.
  return data?.sansNom ? undefined : (data?.faces?.[card.faceIndex]?.name ?? data?.name);
}


/** La condition « if … » d'une capacité déclenchée est-elle remplie pour ce joueur ? */
export function NUMBER_WORDS_AND_DIGITS(word: string): number | undefined {
  return /^\d+$/.test(word) ? parseInt(word, 10) : NUMBER_WORDS[word.toLowerCase()];
}


/** Les conditions d'état (`ifState`) d'une capacité sont-elles remplies ? */
export function ifStateHolds(g: GameState, ifState: TriggeredAbility["ifState"], controllerId: PlayerId, sourceId: CardInstanceId, eventCardId?: CardInstanceId, lastKnown?: LastKnown, moment?: Pick<ContexteSi, "eventCardMoves" | "eventStats">): boolean {
  if (!ifState) return true;
  // Norn's Decree : les joueurs attaqués par ce combat, y compris par une créature qui l'a quitté depuis.
  if (ifState.attackedPoisoned && !Object.values({ ...g.combat?.formerAttackers, ...g.combat?.attackers }).some((d) => (g.players[d]?.poison ?? 0) > 0)) return false;
  if (ifState.maxSpeed && (g.players[controllerId]?.speed ?? 0) < 4) return false;
  if (ifState.selfOnBattlefield && g.cards[sourceId]?.zone !== "battlefield") return false;
  if (ifState.condition) {
    const here = g.cards[sourceId];
    // 608.2h : une source partie du champ de bataille est lue sur sa dernière information connue (marqueurs, contrôleur, engagée).
    const src = here && lastKnown ? { ...here, counters: lastKnown.counters, controllerId: lastKnown.controllerId, tapped: lastKnown.tapped } : here;
    if (!src || !staticConditionHolds(g, ifState.condition, src)) return false;
  }
  if (ifState.noManaAddedThisTurn && g.cards[sourceId]?.manaAddedTurn === g.turn.number) return false;
  if (ifState.selfCounterThisTurn && g.cards[sourceId]?.countersPutTurn !== g.turn.number) return false;
  if (ifState.notRenowned && g.cards[sourceId]?.renowned) return false;
  if (ifState.selfAttackedWith !== undefined) {
    const declared = g.combat?.declared ?? [];
    if (!declared.includes(sourceId) || declared.filter((id) => id !== sourceId).length < ifState.selfAttackedWith) return false;
  }
  if (ifState.castUnderpaid) {
    const record = eventCardId ? g.players[controllerId]?.castHistory?.spells.find((r) => r.cardId === eventCardId) : undefined;
    if (!record || (record.manaSpent ?? record.manaValue) >= record.manaValue) return false;
  }
  if (ifState.castSpentOverPower) {
    const record = eventCardId ? g.players[controllerId]?.castHistory?.spells.find((r) => r.cardId === eventCardId) : undefined;
    const src = g.cards[sourceId];
    if (!record || !src || src.zone !== "battlefield" || (record.manaSpent ?? 0) <= (ifState.castSpentOverPower === "ouEndurance" ? Math.min(creatureStats(g, src).power, creatureStats(g, src).toughness) : creatureStats(g, src).power)) return false;
    // 702.191a : « if this permanent is a creature ».
    if (ifState.castSpentOverPower === "ouEndurance" && !isCreature(g, src)) return false;
  }
  if (ifState.evolve) {
    // 608.2h : la créature arrivée puis partie est lue sur sa dernière information connue ; `eventStats` : un jeton qui a cessé d'exister.
    const src = g.cards[sourceId];
    const a = statsConnues(g, eventCardId ? g.cards[eventCardId] : undefined, moment?.eventCardMoves) ?? moment?.eventStats;
    if (!src || !a || src.zone !== "battlefield") return false;
    const b = creatureStats(g, src);
    if (!(a.power > b.power || a.toughness > b.toughness)) return false;
  }
  if (ifState.opponentLostLife !== undefined) {
    const lost = g.turnOrder.some((id) => {
      const p = g.players[id]!;
      return id !== controllerId && !p.hasConceded && !areTeammates(g, id, controllerId) && (p.lifeLost?.turn === g.turn.number ? p.lifeLost.amount : 0) >= ifState.opponentLostLife!;
    });
    if (!lost) return false;
  }
  if (ifState.castNoncreature) {
    const player = g.players[controllerId];
    const spells = player?.castHistory?.turn === g.turn.number ? player.castHistory.spells : [];
    if (!spells.some((r) => !/\bCreature\b/.test(r.typeLine))) return false;
    if (ifState.castBoth && !spells.some((r) => /\bCreature\b/.test(r.typeLine))) return false;
  }
  if (ifState.heroTurn) {
    const seen = g.players[controllerId]?.turnSeen;
    const now = seen?.turn === g.turn.number ? seen : undefined;
    const has = (list: string[] | undefined, t: string | undefined) => !!t && !!list && (list.includes("*") || list.includes(t));
    if (!has(now?.attacked, ifState.heroTurn.attacked) && !has(now?.entered, ifState.heroTurn.entered)) return false;
  }
  if (ifState.eventNotSubtype) {
    const other = eventCardId ? g.cards[eventCardId] : undefined;
    if (!other || hasCreatureType(g, other, ifState.eventNotSubtype)) return false;
  }
  if (ifState.selfStat) {
    const src = g.cards[sourceId];
    if (!src) return false;
    const value = creatureStats(g, src)[ifState.selfStat.stat];
    if (ifState.selfStat.max !== undefined && value > ifState.selfStat.max) return false;
    if (ifState.selfStat.min !== undefined && value < ifState.selfStat.min) return false;
  }
  if (ifState.echoDue && !g.cards[sourceId]?.echoDue) return false;
  if (ifState.selfCounters && (g.cards[sourceId]?.counters[ifState.selfCounters.kind] ?? 0) < ifState.selfCounters.atLeast) return false;
  if (ifState.meld) {
    const mine = (c: CardInstance | undefined): c is CardInstance => !!c && c.zone === "battlefield" && c.ownerId === controllerId && c.controllerId === controllerId && !c.faceDown;
    const nameOf = (c: CardInstance) => g.cardData[c.cardId]?.faces?.[c.faceIndex]?.name ?? g.cardData[c.cardId]?.name;
    const src = g.cards[sourceId];
    const kind = new RegExp(`\\b${ifState.meld.partnerType}\\b`, "i");
    if (!mine(src)) return false;
    if (!(g.players[controllerId]?.zones.battlefield ?? []).some((id) => id !== sourceId && mine(g.cards[id]) && nameOf(g.cards[id]!) === ifState.meld!.partner && kind.test(cardTypeLine(g, g.cards[id]!)))) return false;
  }
  if (ifState.soulbond) {
    // 702.95a : condition d'intervention, vérifiée au déclenchement et à la résolution (603.4).
    const isCre = (c: CardInstance) => /\bCreature\b/.test(cardTypeLine(g, c));
    const free = (c: CardInstance | undefined): c is CardInstance => {
      if (!c || c.zone !== "battlefield" || c.controllerId !== controllerId || !isCre(c)) return false;
      const o = c.pairedWith ? g.cards[c.pairedWith] : undefined;
      return !(o && o.zone === "battlefield" && o.controllerId === c.controllerId && o.pairedWith === c.instanceId && isCre(o));
    };
    const src = g.cards[sourceId];
    if (!free(src)) return false;
    if (ifState.soulbond === "event") {
      if (!eventCardId || eventCardId === sourceId || !free(g.cards[eventCardId])) return false;
    } else if (!(g.players[controllerId]?.zones.battlefield ?? []).some((id) => id !== sourceId && free(g.cards[id]))) return false;
  }
  return true;
}


export function triggerConditionHolds(g: GameState, onlyIf: TriggeredAbility["onlyIf"], controllerId: PlayerId, eventCardId?: CardInstanceId, eventPlayerId?: PlayerId): boolean {
  if (onlyIf === "eventPlayerMoreCreatures" || onlyIf === "eventPlayerMoreLands") {
    const type = onlyIf === "eventPlayerMoreCreatures" ? "Creature" : "Land";
    const count = (id: PlayerId) => (g.players[id]?.zones.battlefield ?? []).filter((c) => new RegExp(`\\b${type}\\b`).test(typeLineOf(g, g.cards[c]!))).length;
    // Archaeomancer's Map : « Whenever a land an opponent controls enters, if that player controls more lands than you » : le contrôleur du permanent arrivé.
    const pid = eventPlayerId ?? (eventCardId ? g.cards[eventCardId]?.controllerId : undefined);
    return !!pid && !!g.players[pid] && count(pid) > count(controllerId);
  }
  // Guardian Project : la créature arrivée n'a pas le nom d'une autre de vos créatures ni d'une carte de créature de votre cimetière.
  if (onlyIf === "uniqueName") {
    const entered = eventCardId ? g.cards[eventCardId] : undefined;
    const name = entered && nameOf(g, entered);
    if (!name) return false;
    const player = g.players[controllerId]!;
    const clash = (id: CardInstanceId, zone: "battlefield" | "graveyard") => {
      if (id === eventCardId) return false;
      const other = g.cards[id];
      if (!other || other.faceDown) return false;
      return /\bCreature\b/.test(zone === "battlefield" ? typeLineOf(g, other) : (g.cardData[other.cardId]?.typeLine ?? "")) && nameOf(g, other) === name;
    };
    return !player.zones.battlefield.some((id) => clash(id, "battlefield")) && !player.zones.graveyard.some((id) => clash(id, "graveyard"));
  }
  if (onlyIf === "noMonarch") return !g.monarch;
  if (onlyIf === "wasMonarchAtStart") return g.turn.monarchAtStart === controllerId;
  if (onlyIf === "noSpellsLastTurn" || onlyIf === "twoSpellsLastTurn") {
    const last = g.lastTurnSpells?.turn === g.turn.number - 1 ? g.lastTurnSpells : undefined;
    return onlyIf === "noSpellsLastTurn" ? (last?.total ?? 0) === 0 : (last?.max ?? 0) >= 2;
  }
  if (onlyIf === "creatureDied") return g.creatureDiedTurn === g.turn.number;
  if (onlyIf === "controlsCommander") return controlsOwnCommander(g, controllerId);
  // M'Baku : le joueur attaqué par la créature de l'événement est le monarque.
  // 508.5a : si l'attaquant a quitté le combat, le joueur qu'il attaquait juste avant.
  if (onlyIf === "defenderYou") return Boolean(eventCardId && (g.combat?.attackers[eventCardId] ?? g.combat?.formerAttackers?.[eventCardId]) === controllerId);
  // `castHistory` garde le dernier tour où le joueur a lancé un sort : un sort lancé en réponse, pendant l'entretien, compte aussi (603.4).
  if (onlyIf === "opponentsSilent") return g.turnOrder.every((id) => id === controllerId || areTeammates(g, id, controllerId) || !g.players[id]!.castHistory?.spells.length || g.players[id]!.castHistory!.turn <= (g.players[controllerId]!.lastTurnEnded ?? 0));
  if (onlyIf === "defenderMonarch") return Boolean(eventCardId && g.monarch && g.combat?.attackers[eventCardId] === g.monarch);
  if (onlyIf === "greatestArtifact") {
    const mv = (c: CardInstance) => g.cardData[c.cardId]?.manaValue ?? 0;
    const artifacts = g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).map((id) => g.cards[id]!).filter((c) => !c.faceDown && /\bArtifact\b/.test(typeLineOf(g, c)));
    const best = Math.max(0, ...artifacts.map(mv));
    return artifacts.some((c) => c.controllerId === controllerId && mv(c) === best);
  }
  if (onlyIf === "defenderMoreLands") {
    const defender = eventCardId ? g.combat?.attackers[eventCardId] : undefined;
    const lands = (id: PlayerId) => g.players[id]!.zones.battlefield.filter((c) => /\bLand\b/.test(g.cardData[g.cards[c]!.cardId]?.typeLine ?? "")).length;
    return Boolean(defender && g.players[defender] && lands(defender) > lands(controllerId));
  }
  if (onlyIf === "defenderMoreHand") {
    // 508.4 : la créature attaque un joueur, ou un planeswalker ou une bataille que ce joueur contrôle ou protège.
    const defenseur = eventCardId ? g.combat?.attackers[eventCardId] : undefined;
    return Boolean(defenseur && g.players[defenseur] && g.players[defenseur]!.zones.hand.length > g.players[controllerId]!.zones.hand.length);
  }
  if (onlyIf === "opponentMoreLife") {
    const mine = g.players[controllerId]!.life;
    return g.turnOrder.some((id) => id !== controllerId && !g.players[id]!.hasConceded && !areTeammates(g, id, controllerId) && g.players[id]!.life > mine);
  }
  if (onlyIf === "opponentMoreCreatures") {
    const creatures = (id: PlayerId) => g.players[id]!.zones.battlefield.filter((c) => /\bCreature\b/.test(cardTypeLine(g, g.cards[c]!))).length;
    const mine = creatures(controllerId);
    return g.turnOrder.some((id) => id !== controllerId && !g.players[id]!.hasConceded && !areTeammates(g, id, controllerId) && creatures(id) > mine);
  }
  if (onlyIf === "opponentMoreLands") {
    const lands = (id: PlayerId) =>
      g.players[id]!.zones.battlefield.filter((c) => /\bLand\b/.test(g.cardData[g.cards[c]!.cardId]?.typeLine ?? "")).length;
    const mine = lands(controllerId);
    return g.turnOrder.some((id) => id !== controllerId && !g.players[id]!.hasConceded && !areTeammates(g, id, controllerId) && lands(id) > mine);
  }
  return true;
}


/** Le permanent sacrifié avait-il ce type ? Changelin compris (Morophon sacrifié par Ashling). */
function sacrificedHasType(g: GameState, event: Extract<TriggerEvent, { type: "sacrificed" }>, subtype: string): boolean {
  const data = g.cardData[event.dataId];
  return typeLineHasCreatureType(event.typeLine, data?.faces?.[event.faceIndex]?.oracleText ?? data?.oracleText ?? "", subtype);
}
