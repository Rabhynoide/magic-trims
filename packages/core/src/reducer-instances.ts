import { editCardOf } from "./etat-copie.js";
import { V } from "./reducer-variables.js";
import { nextRandom, shuffleInPlace } from "./rng.js";
import { isActivePlayer, lifeSharers, areTeammates, teamOf, turnDriverId } from "./modes.js";
import { type TriggerEvent, type TriggerCondition, conditionMatches, sagaChapters } from "./triggers.js";
import { cleDuLot } from "./triggers-evenements.js";
import { type PermFilter, type StaticAbility, matchesFilter, donnesParLesAttaches, doubleLesMorts, fouillable, maxHandSizeOf, staticsOf, staticsOfData, isChangeling, typeLineHasCreatureType, rawStaticsOf } from "./statics.js";
import { CARD_TYPES, staticConditionHolds } from "./statics-conditions.js";
import { askReplacementChoice, resolveReplacements, type Replacement } from "./replacement.js";
import { colorsOf, creatureStats, hasKeyword, isCreature } from "./combat.js";
import { noteFait } from "./statics-conditions-tour.js";
import { type CardInstance, type CardInstanceId, type FaitDuTour, type GameState, type PlayerId, type PlayerState, type Zone } from "./types.js";
import { removeFromZone, zoneList } from "./reducer-zones.js";
import { activePlayers } from "./reducer-verification.js";
import { cardName, handSizeDiscards, log, names } from "./reducer-divers.js";
import { ActionError } from "./reducer-types.js";
import { speedUp } from "./reducer-joueurs.js";
import { roomBase, setRoomDoors, subtypesOf } from "./reducer-sorts.js";
import { currentTypeLine } from "./reducer-mana.js";
import { arriveEnsemble, noterArrivee } from "./lot-simultane.js";
import { removeAttacker } from "./reducer-combat.js";
import { copiable, enterCopyData, marqueursArrivee } from "./reducer-marqueurs.js";

export function shuffleLibrary(g: GameState, player: PlayerState): void {
  shuffleZone(g, player.zones.library);
  emit(g, { type: "action", action: "melange", playerId: player.id, amount: 1, ...(V.countersActor ? { cause: V.countersActor } : {}) });
}


/** Mélange une pioche cachée (bibliothèque, machinations, plans). */
export function shuffleZone(g: GameState, library: CardInstanceId[]): void {
  g.rngState = shuffleInPlace(library, g.rngState);
  // Après un mélange, plus personne ne sait où sont les cartes : on leur
  // donne de nouveaux identifiants pour qu'on ne puisse pas les suivre.
  for (let i = 0; i < library.length; i++) {
    let card = g.cards[library[i]!]!;
    card = editCardOf(g, card);
    card.revealedTo = [];
    library[i] = renameInstance(g, card.instanceId, false);
  }
}


/** Crée une nouvelle instance de carte (non placée dans une zone). */
export function newInstance(g: GameState, cardId: string, ownerId: PlayerId, zone: Zone): CardInstance {
  const instance: CardInstance = {
    instanceId: newInstanceId(g),
    cardId,
    ownerId,
    controllerId: ownerId,
    zone,
    tapped: false,
    faceDown: false,
    faceIndex: 0,
    counters: {},
    isToken: false,
    isCommander: false,
    revealedTo: [],
  };
  if (zone === "battlefield") {
    instance.summoningSick = true;
    instance.enteredTurn = g.turn.number;
    instance.enteredUnder = instance.controllerId;
    // 306.5b : un planeswalker (jeton copie compris, Jace, Mirror Mage) arrive avec autant de marqueurs de loyauté que sa loyauté imprimée.
    const data = g.cardData[cardId];
    const loyalty = parseInt(data?.faces?.[0]?.loyalty ?? data?.loyalty ?? "", 10);
    if (Number.isFinite(loyalty) && /\bPlaneswalker\b/.test(data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "")) {
      instance.counters["loyalty"] = loyalty;
      instance.hasLoyalty = true;
    }
  }
  g.cards[instance.instanceId] = instance;
  return instance;
}


function newInstanceId(g: GameState): string {
  // Identifiant aléatoire : il ne révèle rien sur l'ordre ou le contenu du deck.
  let id: string;
  do {
    id = "c";
    for (let i = 0; i < 2; i++) {
      const r = nextRandom(g.rngState);
      g.rngState = r.state;
      id += Math.floor(r.value * 2 ** 32).toString(36).padStart(7, "0");
    }
  } while (g.cards[id]);
  return id;
}


/**
 * Donne un nouvel identifiant à une carte et met à jour toutes les
 * références (blessures et taxe de commandant comprises, car un commandant
 * reste le même commandant d'une zone à l'autre).
 */
export function renameInstance(g: GameState, oldId: CardInstanceId, updateZone = true): CardInstanceId {
  const card = g.cards[oldId]!;
  const newId = newInstanceId(g);
  delete g.cards[oldId];
  card.instanceId = newId;
  g.cards[newId] = card;
  if (updateZone) {
    const list = zoneList(g, card);
    const index = list.indexOf(oldId);
    if (index >= 0) list[index] = newId;
  }
  for (const other of Object.values(g.cards)) {
    if (other.attachedTo === oldId) other.attachedTo = newId;
  }
  // Sunforger : la carte trouvée reste dans la bibliothèque, lancée après le mélange (608.2g) : le lancer proposé la suit.
  if (g.pendingCast?.cardId === oldId) g.pendingCast = { ...g.pendingCast, cardId: newId };
  if (card.isCommander) {
    for (const player of Object.values(g.players)) {
      renameKey(player.commanderDamage, oldId, newId);
      renameKey(player.commanderCasts, oldId, newId);
    }
    for (const choice of g.commanderChoices ?? []) if (choice.cardId === oldId) choice.cardId = newId;
  }
  return newId;
}


export function renameKey(record: Record<string, number>, oldKey: string, newKey: string): void {
  if (oldKey in record) {
    record[newKey] = record[oldKey]!;
    delete record[oldKey];
  }
}


export function addRevealed(g: GameState, card: CardInstance, players: PlayerId[]): void {
  if (players.every((id) => card.revealedTo.includes(id))) return;
  card = editCardOf(g, card);
  for (const id of players) if (!card.revealedTo.includes(id)) card.revealedTo.push(id);
}


/** Annonce une révélation publique : l'interface montre les cartes (copies figées) à côté de la pile (#366). */
export function announceReveal(g: GameState, playerId: PlayerId, cardIds: CardInstanceId[], to: PlayerId[] = g.turnOrder, label?: string): void {
  const cards = cardIds.map((id) => g.cards[id]).filter((c): c is CardInstance => !!c).map((c) => ({ ...(JSON.parse(JSON.stringify(c)) as CardInstance), revealedTo: [...to] }));
  if (cards.length === 0) return;
  g.reveal = { seq: (g.reveal?.seq ?? 0) + 1, playerId, to: [...to], ...(label ? { label } : {}), cards };
}


/**
 * Prochain joueur actif dans l'ordre du tour. En tours partagés, on saute les
 * coéquipiers du joueur actuel : c'est l'équipe suivante qui joue.
 */
export function nextActivePlayer(g: GameState, from: PlayerId): PlayerId | null {
  const start = g.turnOrder.indexOf(from);
  const skip = g.settings.sharedTurns ? teamOf(g, from) : [from];
  for (let i = 1; i <= g.turnOrder.length; i++) {
    const candidate = g.turnOrder[(start + i) % g.turnOrder.length]!;
    if (skip.includes(candidate) && candidate !== from) continue;
    if (!g.players[candidate]!.hasConceded) return candidate;
  }
  return null;
}


/** Au nettoyage, le tour ne passe pas tant que le joueur actif a trop de cartes en main. */
export function assertHandSizeRespected(g: GameState): void {
  const waiting = activePlayers(g).filter((p) => handSizeDiscards(g, p.id) > 0);
  if (waiting.length === 0) return;
  throw new ActionError(
    `${names(waiting)} ${waiting.length > 1 ? "doivent" : "doit"} d'abord défausser jusqu'à ${[...new Set(waiting.map((p) => maxHandSizeOf(g, p.id)))].join(" / ")} cartes en main.`,
  );
}


/** Tant qu'un joueur n'a pas fini son mulligan, la partie n'avance pas. */
export function assertMulligansDone(g: GameState): void {
  const waiting = Object.values(g.players).filter((p) => !p.hasConceded && p.mulliganBottom > 0);
  if (waiting.length === 0) return;
  throw new ActionError(
    `${names(waiting)} ${waiting.length > 1 ? "doivent" : "doit"} d'abord mettre des cartes au-dessous de ${waiting.length > 1 ? "leur" : "sa"} bibliothèque (mulligan).`,
  );
}


export function assertStackEmpty(g: GameState): void {
  if (g.stack.length > 0) throw new ActionError("La pile n'est pas vide : elle doit d'abord se résoudre.");
}


/**
 * Ceux qui reçoivent la priorité, dans l'ordre du tour à partir du joueur
 * actif. En tours partagés, une équipe la reçoit en bloc.
 */
export function priorityUnits(g: GameState): PlayerId[][] {
  const start = g.turnOrder.indexOf(g.turn.activePlayerId);
  const units: PlayerId[][] = [];
  for (let i = 0; i < g.turnOrder.length; i++) {
    const id = g.turnOrder[(start + i) % g.turnOrder.length]!;
    if (g.players[id]!.hasConceded || units.some((u) => u.includes(id))) continue;
    const unit = g.settings.sharedTurns ? teamOf(g, id).filter((m) => !g.players[m]!.hasConceded) : [id];
    units.push(unit);
  }
  return units;
}


export function samePriorityUnit(g: GameState, a: PlayerId, b: PlayerId): boolean {
  return a === b || (g.settings.sharedTurns && areTeammates(g, a, b));
}


/**
 * Tient la priorité à jour après une action (hors « passer ») : quand un
 * joueur met un objet sur la pile, il reçoit la priorité et les passes
 * repartent de zéro ; si la pile change autrement, c'est au joueur actif.
 */
export function updatePriority(before: GameState, g: GameState, actor: PlayerState): void {
  if (g.stack.length === 0) {
    // Une fenêtre de réponse (pile vide) reste ouverte tant que le tour n'a pas changé.
    const keep =
      g.priority?.pending &&
      g.turn.number === before.turn.number &&
      g.turn.activePlayerId === before.turn.activePlayerId &&
      !g.players[g.priority.playerId]!.hasConceded;
    if (!keep) g.priority = null;
    return;
  }
  const addedIds = g.stack.filter((id) => !before.stack.includes(id));
  // Un sort lancé : son lanceur reçoit la priorité ; seulement des capacités déclenchées : le joueur actif.
  const added = addedIds.some((id) => !g.cards[id]?.ability || g.cards[id]!.ability!.activated);
  if (!added && addedIds.length > 0) {
    g.priority = { playerId: turnDriverId(g), passed: [] };
    return;
  }
  const changed = g.stack.length !== before.stack.length || g.stack.some((id, i) => before.stack[i] !== id);
  if (added) g.priority = { playerId: actor.id, passed: [] };
  else if (changed || !g.priority) g.priority = { playerId: turnDriverId(g), passed: [] };
  // Un joueur qui abandonne en tenant la priorité la laisse au suivant.
  if (g.players[g.priority.playerId]!.hasConceded) {
    const from = g.turnOrder.indexOf(g.priority.playerId);
    const next = g.turnOrder.map((_, i) => g.turnOrder[(from + 1 + i) % g.turnOrder.length]!).find((id) => !g.players[id]!.hasConceded);
    g.priority.playerId = next ?? turnDriverId(g);
  }
}


/**
 * Résout l'objet du dessus de la pile. Le moteur ne connaît pas encore les
 * effets des cartes : il range la carte (champ de bataille pour un permanent,
 * cimetière pour un éphémère ou un rituel) et les joueurs appliquent l'effet.
 */
/** Note un événement qui peut déclencher des capacités (seulement quand l'hôte fait respecter les règles). */
/** Note les points de vie perdus ce tour (Wound Reflection). */
export function noteLifeLost(g: GameState, playerId: PlayerId, amount: number): void {
  for (const p of lifeSharers(g, playerId)) {
    const before = p.lifeLost?.turn === g.turn.number ? p.lifeLost.amount : 0;
    p.lifeLost = { turn: g.turn.number, amount: before + amount };
  }
}


/** Grafted Exoskeleton : `card` vient de se détacher de `hostId` (« becomes unattached from a permanent »). */
export function emitUnattached(g: GameState, card: CardInstance, hostId: CardInstanceId | undefined): void {
  if (!hostId || card.attachedTo === hostId) return;
  emit(g, { type: "unattached", cardId: card.instanceId, hostId, controllerId: card.controllerId, dataId: card.cardId, faceIndex: card.faceIndex });
}


/** « an Aura becomes attached to … » (Brood Keeper) : `card` vient d'être attachée à `card.attachedTo`. */
export function emitAttache(g: GameState, card: CardInstance): void {
  if (card.attachedTo) emit(g, { type: "attache", cardId: card.instanceId, hostId: card.attachedTo, controllerId: card.controllerId });
}


export function emit(g: GameState, event: TriggerEvent): void {
  if (event.type === "cast") g.dernierSort = { turn: g.turn.number, colors: event.spell?.colors ?? [] };
  // Summon: Brynhildr : « during any turn you put a lore counter on ~ ».
  if (event.type === "lore") {
    // 714.2c : « I, II — … » sont deux capacités ; deux chapitres franchis d'un coup se déclenchent chacun.
    if (event.to - event.from > 1) {
      for (let n = event.from; n < event.to; n++) emit(g, { ...event, from: n, to: n + 1 });
      return;
    }
    const p = g.players[g.cards[event.cardId]?.controllerId ?? ""];
    if (p) p.savoirMis = { turn: g.turn.number, ids: [...(p.savoirMis?.turn === g.turn.number ? p.savoirMis.ids : []), event.cardId] };
  }
  // « Players can't search libraries » : aucune recherche n'a eu lieu.
  if (event.type === "searched" && !fouillable(g, event.playerId, event.playerId, null)) return;
  if ((event.type === "lifeGain" || event.type === "lifeLoss") && event.amount > 0 && g.players[event.playerId]) {
    const p = g.players[event.playerId]!;
    const seen = p.lifeEvents?.turn === g.turn.number ? p.lifeEvents : { turn: g.turn.number, gains: 0, losses: 0 };
    p.lifeEvents = event.type === "lifeGain" ? { ...seen, gains: seen.gains + 1 } : { ...seen, losses: seen.losses + 1 };
    event = { ...event, nth: event.type === "lifeGain" ? p.lifeEvents.gains : p.lifeEvents.losses };
  }
  if (event.type === "lifeLoss") noteLifeLost(g, event.playerId, event.amount);
  if (event.type === "lifeLoss" && event.amount > 0) speedUp(g, event.playerId);
  // Soif de sang (702.54) : un joueur a reçu des blessures ce tour.
  if (event.type === "playerDamaged" && event.amount > 0 && g.players[event.playerId]) {
    const hit = g.players[event.playerId]!;
    hit.damagedTurn = g.turn.number;
    if (event.combat) hit.combatSubiTour = g.turn.number;
    const deja = hit.damageTakenThisTurn?.turn === g.turn.number ? hit.damageTakenThisTurn : undefined;
    hit.damageTakenThisTurn = { turn: g.turn.number, total: (deja?.total ?? 0) + event.amount, combat: (deja?.combat ?? 0) + (event.combat ? event.amount : 0) };
  }
  if ((event.type === "attacks" || event.type === "enters") && g.cards[event.cardId]) noteTurnSeen(g, g.cards[event.cardId]!, event.type === "attacks" ? "attacked" : "entered");
  if (event.type === "toGraveyard" && g.players[event.playerId]) {
    const p = g.players[event.playerId]!;
    p.toGraveyardThisTurn = { turn: g.turn.number, count: (p.toGraveyardThisTurn?.turn === g.turn.number ? p.toGraveyardThisTurn.count : 0) + 1 };
  }
  if (event.type === "toGraveyard" && (event.from === "hand" || event.from === "library")) noteTurnCount(g, event.playerId, (n) => ({ handOrLibraryToGraveyard: (n.handOrLibraryToGraveyard ?? 0) + 1 }));
  if (event.type === "discarded") noteTurnCount(g, event.playerId, (n) => ({ discarded: (n.discarded ?? 0) + 1 }));
  if (event.type === "sacrificed") {
    const { typeLine } = event;
    const types = CARD_TYPES.filter((t) => new RegExp(`\\b${t}\\b`).test(typeLine));
    noteTurnCount(g, event.controllerId, (n) => ({ sacrificed: (n.sacrificed ?? 0) + 1, sacrificedTypes: [...new Set([...(n.sacrificedTypes ?? []), ...types])] }));
  }
  if (event.type === "enters" && g.cards[event.cardId] && !g.cards[event.cardId]!.isToken && isCreature(g, g.cards[event.cardId]!)) {
    noteTurnCount(g, g.cards[event.cardId]!.controllerId, (n) => ({ nontokenCreaturesEntered: (n.nontokenCreaturesEntered ?? 0) + 1 }));
  }
  const marque = marquerPremier(g, event);
  noteEvenement(g, marque);
  const successif = V.lot > 0 && (marque.type === "damageDealt" || marque.type === "damaged" || marque.type === "playerDamaged" || marque.type === "playerDamage" || marque.type === "countersPut");
  (g.events ??= []).push(successif ? ({ ...marque, lot: V.lot } as TriggerEvent) : marque);
}

/** « for the first time each turn » : le fait est-il le premier de sa sorte ce tour ? Il ne le sera plus ensuite. */
export function premierDuTour(g: GameState, genre: string, p?: PlayerId): boolean {
  if (g.journalTour?.turn === g.turn.number && g.journalTour.faits.some((f) => f.k === "premier" && f.genre === genre && f.p === p)) return false;
  noteFait(g, { k: "premier", genre, ...(p ? { p } : {}) });
  return true;
}

/** Les événements dont une carte demande s'ils sont les premiers du tour (Valiant Rescuer, Akim, Captain America, Botanical Brawler, Erdwal Illuminator). */
function marquerPremier(g: GameState, event: TriggerEvent): TriggerEvent {
  if (event.type === "cycled") return premierDuTour(g, "recycle", event.playerId) ? { ...event, premier: true } : event;
  if (event.type === "enters") return g.cards[event.cardId]?.isToken && !event.fromZone && premierDuTour(g, "jeton", event.controllerId) ? { ...event, premierJeton: true } : event;
  const card = event.type === "tapped" || event.type === "countersPut" ? g.cards[event.cardId] : undefined;
  if (!card) return event;
  // Un permanent qui a changé de zone est un nouvel objet (400.7).
  const objet = `${card.instanceId}.${card.moves ?? 0}`;
  if (event.type === "tapped") return premierDuTour(g, `engage|${objet}`) ? { ...event, premier: true } : event;
  if (event.type === "countersPut") return premierDuTour(g, `marqueur|${event.kind}|${objet}`) ? { ...event, premierDuGenre: true } : event;
  return event;
}

/** Ce que le journal du tour garde d'un permanent ou d'une carte : ligne de type d'alors, jeton, face cachée. */
export function descriptionFait(g: GameState, card: CardInstance): Pick<FaitDuTour, "id" | "types" | "toutType" | "jeton" | "cache" | "couleurs"> {
  return {
    couleurs: colorsOf(g, card),
    ...(card.isToken ? { jeton: true as const } : { id: card.instanceId }),
    types: card.faceDown ? "Creature" : currentTypeLine(g, card),
    ...(!card.faceDown && isChangeling(g, card) ? { toutType: true as const } : {}),
    ...(card.faceDown ? { cache: true as const } : {}),
  };
}

/** Journal du tour (`statics-conditions-tour.ts`) ; les départs du champ de bataille sont notés par `moveCardTo`. */
function noteEvenement(g: GameState, event: TriggerEvent): void {
  if (event.type === "crime") return noteFait(g, { k: "crime", p: event.playerId });
  if (event.type === "discarded") return noteFait(g, { k: "defausse", p: event.playerId });
  if (event.type === "landPlayed") return noteFait(g, { k: "terrain", p: event.playerId, ...(event.zone ? { genre: event.zone } : {}) });
  if (event.type === "leftGraveyard") return noteFait(g, { k: "cimetiere", p: event.playerId, types: event.typeLine });
  if (event.type === "cycled") {
    // Yidaro : combien de fois ce joueur a recyclé une carte de ce nom pendant la partie.
    const carte = g.cards[event.cardId];
    const nom = carte ? g.cardData[carte.cardId]?.name : undefined;
    const joueur = g.players[event.playerId];
    if (nom && joueur) joueur.recyclees = { ...joueur.recyclees, [nom]: (joueur.recyclees?.[nom] ?? 0) + 1 };
    return noteFait(g, { k: "recycle", p: event.playerId });
  }
  if (event.type === "activated") return event.duCimetiere ? noteFait(g, { k: "activeCimetiere", p: event.playerId }) : undefined;
  if (event.type === "damageDealt") return noteBlessures(g, event);
  if (event.type === "scried") return noteFait(g, { k: "regard", p: event.playerId });
  if (event.type === "surveilled") return noteFait(g, { k: "surveille", p: event.playerId });
  if (event.type === "diceRolled") return noteFait(g, { k: "de", p: event.playerId, ...(event.amount !== undefined ? { genre: String(event.amount) } : {}) });
  if (event.type === "countersRemoved" && event.zone === "battlefield") {
    const porteur = g.cards[event.cardId];
    return porteur ? noteFait(g, { k: "marqueurOte", p: porteur.controllerId, id: porteur.instanceId, genre: event.kind.toLowerCase() }) : undefined;
  }
  if (event.type === "searched") return noteFait(g, { k: "cherche", p: event.playerId });
  // Summoning Trap : « a creature spell you cast this turn was countered by a spell or ability an opponent controlled ».
  if (event.type === "action" && event.action === "contre" && event.cardId && event.lanceur) {
    const sort = g.cards[event.cardId];
    return noteFait(g, { k: "contre", p: event.lanceur, par: event.playerId, id: event.cardId, types: sort ? currentTypeLine(g, sort) : "", couleurs: sort ? colorsOf(g, sort) : [] });
  }
  if (event.type === "blockedBy") {
    const [bloqueur, attaquant] = [g.cards[event.blockerId], g.cards[event.cardId]];
    if (!bloqueur || !attaquant) return;
    editCardOf(g, bloqueur).bloqueTour = g.turn.number;
    editCardOf(g, attaquant).bloqueeTour = g.turn.number;
    const decrit = (c: CardInstance): FaitDuTour => ({ k: "bloque", p: c.controllerId, ...descriptionFait(g, c), id: c.instanceId });
    return noteFait(g, { ...decrit(bloqueur), face: decrit(attaquant), combat: g.turn.combats ?? 0 });
  }
  if (event.type === "sacrificed") return noteFait(g, { k: "sacrifie", p: event.controllerId, types: event.typeLine, ...(event.isToken ? { jeton: true as const } : {}) });
  if (event.type !== "enters" && event.type !== "putIntoExile" && event.type !== "countersPut") return;
  const card = g.cards[event.cardId];
  if (!card) return;
  if (event.type === "enters") noteFait(g, { k: "arrive", p: card.controllerId, ...descriptionFait(g, card) });
  else if (event.type === "putIntoExile") {
    if (!card.isToken) noteFait(g, { k: "exil", p: card.ownerId });
  } else noteFait(g, { k: "marqueur", ...(event.by ? { p: event.by } : {}), chez: card.controllerId, id: card.instanceId, genre: event.kind.toLowerCase(), types: card.faceDown ? "Creature" : currentTypeLine(g, card) });
}

/** Les blessures d'une source à un même destinataire, additionnées sur le tour ; l'événement précède leur effet : l'objet blessé est encore tel qu'il était. */
function noteBlessures(g: GameState, event: Extract<TriggerEvent, { type: "damageDealt" }>): void {
  const cible = event.targetId ? g.cards[event.targetId] : undefined;
  const source = g.cards[event.cardId];
  if (!source || (event.targetId && !cible)) return;
  const paire = `${event.cardId}:${source.moves ?? 0}>${cible ? `${cible.instanceId}:${cible.moves ?? 0}` : (event.playerId ?? "")}`;
  if (g.blessuresParPaire?.turn !== g.turn.number) g.blessuresParPaire = { turn: g.turn.number, montants: {} };
  g.blessuresParPaire.montants[paire] = (g.blessuresParPaire.montants[paire] ?? 0) + event.amount;
  if (event.combat && event.playerId) {
    const joueur = g.players[event.playerId];
    // 708.2a : une créature face cachée n'a pas de nom (et l'état envoyé aux joueurs ne doit pas le dévoiler).
    const n = source.faceDown ? undefined : g.cardData[source.cardId]?.name;
    if (joueur && n && !joueur.blesseParNoms?.includes(n)) joueur.blesseParNoms = [...(joueur.blesseParNoms ?? []), n];
  }
  const exces = !!cible && (isCreature(g, cible) ? (event.excess ?? 0) > 0 || blessuresEnExces(g, source, cible, event.amount) : !!cible.hasLoyalty && event.amount > (cible.counters.loyalty ?? 0));
  const fait: FaitDuTour = {
    k: "blesse",
    p: event.controllerId,
    id: event.cardId,
    objet: source.moves ?? 0,
    genre: event.combat ? "combat" : "autre",
    montant: event.amount,
    ...(cible ? { face: { k: "blesse", p: cible.controllerId, id: cible.instanceId, objet: cible.moves ?? 0, types: cible.faceDown ? "Creature" : currentTypeLine(g, cible) } } : {}),
    ...(exces ? { exces: true as const } : {}),
  };
  const deja = g.journalTour?.turn === g.turn.number ? g.journalTour.faits.find((f) => f.k === "blesse" && f.id === fait.id && f.objet === fait.objet && f.p === fait.p && f.genre === fait.genre && f.face?.id === fait.face?.id && f.face?.objet === fait.face?.objet && f.face?.types === fait.face?.types && f.face?.p === fait.face?.p) : undefined;
  if (!deja) return noteFait(g, fait);
  deja.montant = (deja.montant ?? 0) + event.amount;
  if (exces) deja.exces = true;
}

/** 120.4a : plus que les blessures mortelles (une seule suffit avec le contact mortel, 702.2c), compte tenu de celles déjà marquées. */
function blessuresEnExces(g: GameState, source: CardInstance, cible: CardInstance, montant: number): boolean {
  const reste = Math.max(0, creatureStats(g, cible).toughness - (cible.damage ?? 0));
  return montant > (source.zone === "battlefield" && hasKeyword(g, source, "Deathtouch") ? Math.min(1, reste) : reste);
}

/** Complète l'historique du tour d'un joueur (`turnCounts`), remis à zéro à chaque nouveau tour. */
function noteTurnCount(g: GameState, playerId: PlayerId, add: (now: NonNullable<PlayerState["turnCounts"]>) => Partial<NonNullable<PlayerState["turnCounts"]>>): void {
  const p = g.players[playerId];
  if (!p) return;
  const now = p.turnCounts?.turn === g.turn.number ? p.turnCounts : { turn: g.turn.number };
  p.turnCounts = { ...now, ...add(now) };
}

/** Annonce les cartes meulées d'un joueur (701.17) : un événement groupé, puis un par carte (déclencheurs « one or more » et « a player mills a card »). */
export function emitMilled(g: GameState, playerId: PlayerId, cardIds: CardInstanceId[]): void {
  if (cardIds.length === 0) return;
  const isLand = (id: CardInstanceId) => /\bLand\b/.test(currentTypeLine(g, g.cards[id]!));
  emit(g, { type: "milled", playerId, amount: cardIds.filter((id) => !isLand(id)).length, total: cardIds.length, cardIds });
  for (const id of cardIds) emit(g, { type: "milledCard", playerId, cardId: id, land: isLand(id) });
}


/** Retient les types de créature d'une créature qui attaque ou arrive ce tour (« if you attacked with a Hero this turn »). */
function noteTurnSeen(g: GameState, card: CardInstance, key: "attacked" | "entered"): void {
  const p = g.players[card.controllerId];
  if (!p || card.faceDown || !isCreature(g, card)) return;
  const seen = p.turnSeen?.turn === g.turn.number ? p.turnSeen : { turn: g.turn.number, attacked: [], entered: [] };
  const types = isChangeling(g, card) ? ["*"] : subtypesOf(currentTypeLine(g, card));
  seen[key] = [...new Set([...seen[key], ...types])];
  p.turnSeen = seen;
  if (key === "attacked") p.attaquantsTypes = { turn: g.turn.number, listes: [...(p.attaquantsTypes?.turn === g.turn.number ? p.attaquantsTypes.listes : []), types] };
}


/**
 * Crafty Cutpurse (616.1b) : le joueur sous le contrôle duquel iront les jetons que `playerId` créerait. Le contrôleur pressenti choisit l'un des effets
 * applicables, puis le nouveau contrôleur pressenti fait de même avec les autres ; chaque effet ne s'applique qu'une fois (614.5). Passe avant tout autre
 * remplacement : ce sont ensuite les effets de ce joueur (Doubling Season…) qui comptent.
 */
export function beneficiaireDesJetons(g: GameState, playerId: PlayerId): PlayerId {
  let restants = (g.jetonsDetournes ?? []).filter((d) => d.turn === g.turn.number && !g.players[d.controllerId]?.hasConceded);
  let actuel = playerId;
  for (;;) {
    const possibles = restants.filter((d) => d.controllerId !== actuel && !areTeammates(g, d.controllerId, actuel));
    if (possibles.length === 0) return actuel;
    const memes = possibles.every((d) => d.controllerId === possibles[0]!.controllerId);
    const pris = memes ? possibles[0]! : possibles.find((d) => d.id === askReplacementChoice(actuel, "Création de jetons : quel effet s'applique d'abord ?", possibles.map((d) => ({ id: d.id, label: `${d.nom} : sous le contrôle de ${g.players[d.controllerId]!.name}` })), possibles[0]!.id)) ?? possibles[0]!;
    restants = restants.filter((d) => d !== pris);
    actuel = pris.controllerId;
  }
}

/** Le jeton qui vient d'être créé passe sous le contrôle de ce joueur, qui l'a créé à la place (111.2) ; il ne reste en combat que si ce joueur attaque ou est attaqué. */
function detournerLeJeton(g: GameState, card: CardInstance): void {
  if (!g.jetonsDetournes?.some((d) => d.turn === g.turn.number)) return;
  const pour = V.jetonsPour?.[card.controllerId] ?? beneficiaireDesJetons(g, card.controllerId);
  if (pour === card.controllerId) return;
  removeFromZone(g, card);
  card.controllerId = pour;
  card.baseControllerId = pour;
  card.ownerId = pour;
  g.players[pour]!.zones.battlefield.push(card.instanceId);
  if (g.combat?.attackers[card.instanceId] !== undefined && !isActivePlayer(g, pour)) removeAttacker(g.combat, card.instanceId);
  if (g.combat?.blockers[card.instanceId]?.some((id) => g.combat!.attackers[id] !== pour)) delete g.combat.blockers[card.instanceId];
  log(g, null, `${cardName(g, card)} (jeton) est créé sous le contrôle de ${g.players[pour]!.name} à la place.`);
}

export function emitEnters(g: GameState, card: CardInstance, cast = false, x?: number, fromMove = false, fromZone?: string, castFromHand = false): void {
  // 800.4b, 800.4d : un jeton qui serait créé sous le contrôle (ou avec pour propriétaire) un joueur qui a quitté la partie n'est pas créé.
  if (!fromMove && card.isToken && card.zone === "battlefield" && (g.players[card.controllerId]?.hasConceded || g.players[card.ownerId]?.hasConceded)) {
    removeFromZone(g, card);
    if (g.combat) removeAttacker(g.combat, card.instanceId);
    delete g.cards[card.instanceId];
    log(g, null, `Aucun jeton ${cardName(g, card)} n'est créé : ${g.players[card.controllerId]!.name} a quitté la partie (800.4b).`);
    return;
  }
  noterArrivee(g, card.instanceId);
  // Un jeton créé directement sur le champ de bataille (111.1) : les remplacements d'arrivée s'appliquent aussi (614.1c, 616.1b-c).
  if (!fromMove && card.isToken && card.zone === "battlefield" && !card.faceDown) {
    detournerLeJeton(g, card);
    const e = entryReplacement(g, card, card.controllerId, card.cardId, card.faceIndex);
    if (e.dataId !== card.cardId) {
      card.copyBaseId = card.cardId;
      card.cardId = e.dataId;
      card.faceIndex = 0;
    }
    if (e.controllerId !== card.controllerId) {
      removeFromZone(g, card);
      card.controllerId = e.controllerId;
      card.baseControllerId = e.controllerId;
      g.players[e.controllerId]!.zones.battlefield.push(card.instanceId);
    }
  }
  // 714.3a : un jeton copie d'une Saga arrive avec un marqueur de savoir.
  if (!fromMove && card.isToken && card.zone === "battlefield" && !card.faceDown && !card.counters.lore && sagaChapters(g.cardData[card.cardId], card.faceIndex) > 0) marqueursArrivee(g, card, "lore", 1);
  // 709.5d : un jeton copie d'une Salle arrive sans porte déverrouillée.
  if (!fromMove && card.zone === "battlefield" && !card.faceDown && !card.unlocked && roomBase(g, card)) {
    setRoomDoors(g, card, [false, false]);
    card = g.cards[card.instanceId]!;
  }
  if (cast) card.lance = card.moves ?? 0;
  emit(g, {
    type: "enters",
    cardId: card.instanceId,
    controllerId: card.controllerId,
    creature: !card.faceDown && isCreature(g, card),
    ...(cast ? { cast } : {}),
    ...(castFromHand ? { castFromHand } : {}),
    ...(fromZone ? { fromZone } : {}),
    ...(card.tapped ? { tapped: true } : {}),
    ...(V.terrainJoue === card.instanceId ? { jouee: true as const } : {}),
    ...(x !== undefined ? { x } : {}),
    ...(!card.faceDown && /\bLand\b/.test(currentTypeLine(g, card)) ? { land: true } : {}),
  });
}


const creatureOuPlaneswalker = (g: GameState, e: EntryEvent): boolean => /\b(?:Creature|Planeswalker)\b/.test(g.cardData[e.dataId]?.faces?.[e.faceIndex]?.typeLine ?? g.cardData[e.dataId]?.typeLine ?? "");

type EntryEvent = { controllerId: PlayerId; dataId: string; faceIndex: number };


/**
 * Remplacements de l'arrivée sur le champ de bataille qui changent le contrôleur (Gather Specimens, 616.1b) ou font arriver
 * l'objet en copie (Essence of the Wild, Infinite Reflection, 616.1c). Ils passent avant les autres remplacements d'arrivée
 * (arrive engagé, avec des marqueurs, Mox Diamond…), qui sont ensuite lus sur l'objet tel qu'il arrive (614.12). Quand l'ordre
 * change le résultat (deux Essence, deux Gather Specimens), c'est le joueur sous le contrôle duquel l'objet arriverait qui choisit (616.1).
 */
export function entryReplacement(g: GameState, card: CardInstance, controllerId: PlayerId, dataId: string, faceIndex: number): EntryEvent {
  const start: EntryEvent = { controllerId, dataId, faceIndex };
  const effects = entryEffects(g, card);
  // Captive Audience (614.1c, 616.1b) : « enters under the control of an opponent of your choice » : le joueur qui l'aurait contrôlé choisit l'adversaire.
  if (!card.faceDown && staticsOfData(g.cardData[dataId], faceIndex).some((s) => s.kind === "entersUnderOpponent")) {
    const foes = Object.values(g.players).filter((p) => !p.hasConceded && p.id !== controllerId && !areTeammates(g, p.id, controllerId));
    if (foes.length > 0) {
      // Bots : l'adversaire qui a le plus de points de vie (l'effet lui nuit).
      const best = [...foes].sort((a, b) => b.life - a.life)[0]!;
      const chosen = foes.length === 1 ? best.id : askReplacementChoice(controllerId, `${cardName(g, card)} arrive sous le contrôle d'un adversaire de ton choix`, foes.map((p) => ({ id: p.id, label: p.name })), best.id);
      effects.unshift({ id: "enterUnderOpponent", label: `${cardName(g, card)} : sous le contrôle de ${g.players[chosen]!.name}`, self: true, tier: "control", applies: (e) => e.controllerId === controllerId, apply: (e) => ({ ...e, controllerId: chosen }) });
    }
  }
  if (effects.length === 0) return start;
  // « The next time one or more creatures or planeswalkers enter » : ce premier événement use l'effet.
  if (creatureOuPlaneswalker(g, start)) for (const r of g.prochainesEnCopies ?? []) r.premier ??= card.instanceId;
  const out = resolveReplacements<EntryEvent>(start, effects, {
    score: (e) => (e.controllerId === controllerId ? 0 : 1),
    chooser: { playerId: controllerId, what: `Arrivée de ${cardName(g, card)} sur le champ de bataille` },
  }).event;
  if (out.controllerId !== controllerId) log(g, null, `${cardName(g, card)} arrive sous le contrôle de ${g.players[out.controllerId]!.name} à la place.`);
  if (out.dataId !== dataId) log(g, null, `${cardName(g, card)} arrive en copie de ${g.cardData[out.dataId]?.name ?? "?"}.`);
  return out;
}


/** Les remplacements d'arrivée 616.1b-c qui pourraient s'appliquer à `card`. */
export function entryEffects(g: GameState, card: CardInstance): Replacement<EntryEvent>[] {
  if (card.faceDown) return [];
  const isCreatureData = (e: EntryEvent) => {
    const d = g.cardData[e.dataId];
    return /\bCreature\b/.test(d?.faces?.[e.faceIndex]?.typeLine ?? d?.typeLine ?? "");
  };
  const effects: Replacement<EntryEvent>[] = [];
  (g.enterControls ?? []).forEach((r, i) => {
    const taker = g.players[r.controllerId];
    if (!taker || taker.hasConceded) return;
    effects.push({
      id: `enterControl:${i}`,
      label: `${r.sourceName} : sous le contrôle de ${taker.name}`,
      tier: "control",
      applies: (e) => isCreatureData(e) && e.controllerId !== r.controllerId && !areTeammates(g, e.controllerId, r.controllerId),
      apply: (e) => ({ ...e, controllerId: r.controllerId }),
    });
  });
  (g.prochainesEnCopies ?? []).forEach((r, i) => {
    if (r.premier && !arriveEnsemble(g, r.premier)) return;
    const copyId = enterCopyData(g, card.cardId, r.dataId, r.faceIndex, false);
    effects.push({
      id: `prochainesEnCopies:${i}`,
      label: `${r.sourceName} : en copie de ${g.cardData[r.dataId]?.faces?.[r.faceIndex]?.name ?? g.cardData[r.dataId]?.name ?? "?"}`,
      tier: "copy",
      applies: (e) => creatureOuPlaneswalker(g, e),
      apply: (e) => ({ ...e, dataId: copyId, faceIndex: 0 }),
    });
  });
  for (const p of Object.values(g.players)) {
    if (p.hasConceded) continue;
    for (const id of p.zones.battlefield) {
      const source = g.cards[id];
      if (!source || id === card.instanceId || arriveEnsemble(g, id)) continue;
      // `staticsOf` ne garde que des statiques imprimés : sans « othersEnterAsCopy » imprimé, inutile de chercher plus loin.
      if (!rawStaticsOf(g, source).some((s) => s.kind === "othersEnterAsCopy")) continue;
      staticsOf(g, source).forEach((s, i) => {
        if (s.kind !== "othersEnterAsCopy" || (s.nontoken && card.isToken)) return;
        const model = s.of === "self" ? source : source.attachedTo ? g.cards[source.attachedTo] : undefined;
        if (!model || model.zone !== "battlefield") return;
        const values = copiable(g, model);
        const copyId = enterCopyData(g, card.cardId, values.dataId, values.faceIndex, false);
        effects.push({
          id: `enterCopy:${id}:${i}`,
          label: `${cardName(g, source)} : en copie de ${cardName(g, model)}`,
          tier: "copy",
          applies: (e) => e.controllerId === p.id && isCreatureData(e),
          apply: (e) => ({ ...e, dataId: copyId, faceIndex: 0 }),
        });
      });
    }
  }
  return effects;
}


/** Les capacités déclenchées « une fois par tour » sont notées dans `usedAbilities` à partir de cet index. */
export const TRIGGER_KEY = 1000;


/** Texte des jetons prédéfinis (règle 111.10). */
export const NAMED_TOKENS: Record<string, string> = {
  Treasure: "{T}, Sacrifice this artifact: Add one mana of any color.",
  Food: "{2}, {T}, Sacrifice this artifact: You gain 3 life.",
  Clue: "{2}, Sacrifice this artifact: Draw a card.",
  Blood: "{1}, {T}, Discard a card, Sacrifice this artifact: Draw a card.",
  // Marvel (Wakanda Forever) : artefact indestructible dont le mana ne sert qu'aux sorts d'artefact (et aux capacités).
  Vibranium: "Indestructible\n{T}: Add {C}. This mana can't be spent to cast a nonartifact spell.",
  // 111.10c, h, s, t, u, v, e : les autres jetons prédéfinis (« this token » du texte officiel devient « this artifact » comme pour Treasure).
  Gold: "Sacrifice this artifact: Add one mana of any color.",
  Powerstone: "{T}: Add {C}. This mana can't be spent to cast a nonartifact spell.",
  Map: "{1}, {T}, Sacrifice this artifact: Target creature you control explores. Activate only as a sorcery.",
  Junk: "{T}, Sacrifice this artifact: Exile the top card of your library. You may play that card this turn. Activate only as a sorcery.",
  Lander: "{2}, {T}, Sacrifice this artifact: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.",
  Mutagen: "{1}, {T}, Sacrifice this artifact: Put a +1/+1 counter on target creature. Activate only as a sorcery.",
  Shard: "{2}, Sacrifice this enchantment: Scry 1, then draw a card.",
  // Heartwood Crafter : « It's a red and green artifact with "{T}: Add {R} or {G}." » (sans sous-type).
  Heartwood: "{T}: Add {R} or {G}.",
};

/** Les jetons prédéfinis colorés et sans sous-type. */
export const NAMED_TOKEN_COLORS: Record<string, string[]> = { Heartwood: ["R", "G"] };


/** Index des capacités déclenchées données (Malakir Rebirth), pour les distinguer de celles de la carte. */
export const GRANTED_KEY = 2000;

/** Les deux capacités déclenchées d'une carte suspendue (702.62a), lues comme des capacités données. */
/** Déguisement (702.168a) : la capacité de la créature face cachée. */
export const DISGUISE_WARD = "Ward {2}";

/** Chiffrement (702.99a) : la capacité déclenchée donnée à la créature sur laquelle une carte est chiffrée. */
export const CIPHER_TEXT = "Whenever this creature deals combat damage to a player, its controller may cast a copy of the encoded card without paying its mana cost.";

export const SUSPEND_TICK = "At the beginning of your upkeep, remove a time counter from ~.";

export const SUSPEND_CAST = "When the last time counter is removed from ~, cast ~ without paying its mana cost.";

/** Folie (702.35a) : la capacité déclenchée que donne le mot-clé à la carte défaussée en exil. */
export const MADNESS_CAST = "When you discard ~ this way, cast ~ by paying its madness cost.";

export const MIRACLE_CAST = "When you reveal ~ this way, you may cast ~ by paying its miracle cost.";


/**
 * Au plus autant de capacités déclenchées mises sur la pile d'un coup : simple garde-fou mémoire.
 * Les événements d'une action sont en nombre fini, donc ce n'est pas une boucle : 603.3 veut qu'aucune ne soit perdue
 * (Peer into the Abyss qui fait piocher 40 cartes avec Sheoldred et Underworld Dreams : 80 capacités, #619).
 */
export const MAX_TRIGGERS_PER_ACTION = 2000;


/**
 * Met sur la pile les capacités déclenchées par les événements notés, dans
 * l'ordre du tour à partir du joueur actif (règle 603.3b). Retourne vrai si
 * au moins une capacité a été ajoutée.
 */
/** Yarok, Twinflame Travelers : combien de fois de plus la capacité se déclenche. */
export function extraTriggers(g: GameState, permanents: CardInstance[], source: CardInstance, dataId: string, faceIndex: number, event: TriggerEvent, events: readonly TriggerEvent[] = [event], condition?: TriggerCondition): number {
  let extra = dyingExtraTriggers(g, permanents, source, event, events) + blesseExtraTriggers(g, permanents, source, event, events, condition);
  // Une créature qui meurt n'a plus d'Équipement : ceux de sa dernière information connue (603.10a).
  const attachesA = (porteur: CardInstance, objet: CardInstance): boolean =>
    porteur.zone === "battlefield" ? objet.attachedTo === porteur.instanceId : event.type !== "enters" && events.some((e) => e.type === "dies" && e.cardId === porteur.instanceId && !!e.attachedIds?.includes(objet.instanceId));
  for (const doubler of permanents) {
    for (const st of source.ability ? [] : staticsOf(g, doubler)) {
      if (st.kind !== "triggerDoubler") continue;
      if (st.hote && attachesA(source, doubler)) extra++;
      if (st.soiEtEquipements && (doubler.instanceId === source.instanceId || (source.attachedTo === doubler.instanceId && /\bEquipment\b/.test(currentTypeLine(g, source)))) && (!st.when || staticConditionHolds(g, st.when, doubler))) extra++;
    }
    if (doubler.controllerId !== source.controllerId) continue;
    for (const st of staticsOf(g, doubler)) {
      if (st.kind !== "triggerDoubler" || (st.when && !staticConditionHolds(g, st.when, doubler))) continue;
      const permanentOuParti = !source.ability && (source.zone === "battlefield" || ((event.type === "dies" || event.type === "leaves") && event.cardId === source.instanceId));
      if (st.onlyChosen && doubler.chosenType !== st.onlyChosen) continue;
      // Hama Pashar : une capacité de salle d'un donjon dont son contrôleur est le propriétaire (309.4c).
      if (st.roomAbilities && event.type === "roomEntered" && event.cardId === source.instanceId && source.ownerId === doubler.controllerId) extra++;
      if (st.entering && event.type === "enters") {
        const entered = g.cards[event.cardId];
        const tl = entered ? currentTypeLine(g, entered).toLowerCase() : "";
        if ((!st.enteringTypes || st.enteringTypes.some((t) => new RegExp(`\\b${t}\\b`).test(tl))) && (!st.enteringYours || entered?.controllerId === doubler.controllerId)) extra++;
      }
      if (st.evenement && permanentOuParti && evenementDoubleur(g, st.evenement, event, doubler.controllerId)) extra++;
      if (st.entreOuPart && permanentOuParti && entreOuPart(g, st.entreOuPart, event, events, doubler)) extra++;
      if (st.source && permanentOuParti && st.source.some((f) => sourceCorrespond(g, f, source, event, doubler))) extra++;
      // Felix Five-Boots : l'événement est une créature de son contrôleur qui inflige des blessures de combat à un joueur.
      if (st.combatDamageToPlayer && ((event.type === "combatDamage" && event.controllerId === doubler.controllerId) || (event.type === "damageDealt" && event.combat && event.playerId !== undefined && event.controllerId === doubler.controllerId))) extra++;
      // Isshin (603.2d) : la déclaration d'une créature attaquante (de n'importe quel joueur) déclenche une capacité d'un permanent
      // de son contrôleur : « attacks », « you attack », « you attack a player ». Pas une capacité retardée, ni une carte hors du champ de bataille.
      if (st.attacking && (event.type === "attacks" || event.type === "attackDeclared" || event.type === "playerAttacked") && source.zone === "battlefield" && !source.ability) extra++;
      // Un déclencheur « dies » / « leaves » se lit sur le permanent tel qu'il était sur le champ de bataille (603.10a) : il est déjà au cimetière.
      const wasOnBattlefield = source.zone === "battlefield" || ((event.type === "dies" || event.type === "leaves") && event.cardId === source.instanceId);
      // Echoes of Eternity : un sort incolore (« When you cast this spell ») ou un autre permanent incolore (couleurs vues par les couches, 105.2c).
      if (st.colorlessSpellOrOther && !source.ability && (source.zone === "stack" || (wasOnBattlefield && doubler.instanceId !== source.instanceId)) && colorsOf(g, source).length === 0) extra++;
      // Roaming Throne : une autre créature de son contrôleur du type choisi, vue par les couches (205.3, changelin compris).
      if (st.chosenCreatureType && doubler.chosenType && wasOnBattlefield && doubler.instanceId !== source.instanceId && isCreature(g, source) && typeLineHasCreatureType(currentTypeLine(g, source), source.faceDown ? "" : (g.cardData[source.cardId]?.oracleText ?? ""), doubler.chosenType)) extra++;
      if (st.legendaryCreature && wasOnBattlefield && isCreature(g, source) && /\bLegendary\b/.test(currentTypeLine(g, source))) extra++;
      if (st.subtypes) {
        const data = g.cardData[dataId];
        const face = data?.faces?.[faceIndex];
        const has = (sub: string) => typeLineHasCreatureType(face?.typeLine ?? data?.typeLine ?? "", face?.oracleText ?? data?.oracleText ?? "", sub);
        // Une seule fois de plus, même si le permanent est à la fois Shaman et Wizard.
        if (st.subtypes.some((x) => has(x.subtype) && (!x.other || doubler.instanceId !== source.instanceId))) extra++;
      }
      if (st.subtype && doubler.instanceId !== source.instanceId) {
        const data = g.cardData[dataId];
        const face = data?.faces?.[faceIndex];
        if (typeLineHasCreatureType(face?.typeLine ?? data?.typeLine ?? "", face?.oracleText ?? data?.oracleText ?? "", st.subtype)) extra++;
      }
    }
  }
  return extra;
}


/**
 * Wayta (603.2d) : une capacité dont la condition parle de blessures infligées (« is dealt damage », « deals damage ») et qu'une créature blessée de son
 * contrôleur fait se déclencher. Les blessures simultanées regroupées en une capacité comptent si l'une d'elles touche une telle créature. La source, la
 * créature blessée et Wayta peuvent mourir de ces blessures : elles étaient là au moment de l'événement.
 */
function blesseExtraTriggers(g: GameState, permanents: CardInstance[], source: CardInstance, event: TriggerEvent, events: readonly TriggerEvent[], condition?: TriggerCondition): number {
  if ((event.type !== "damaged" && event.type !== "damageDealt") || source.ability || source.zone === "stack") return 0;
  const parti = (id: CardInstanceId) => events.find((e): e is Extract<TriggerEvent, { type: "leaves" }> => e.type === "leaves" && e.cardId === id);
  if (source.zone !== "battlefield" && !parti(source.instanceId)) return 0;
  const joueur = source.controllerId;
  const taCreature = (id: CardInstanceId | undefined): boolean => {
    const k = id ? g.cards[id] : undefined;
    if (k?.zone === "battlefield") return k.controllerId === joueur && isCreature(g, k);
    const depart = id ? parti(id) : undefined;
    return !!depart?.creature && depart.controllerId === joueur;
  };
  const cle = condition && (cleDuLot(condition, event) ?? damageBatchKey(condition, event));
  const memes = cle === undefined ? [event] : events.filter((e) => e === event || (e.type === event.type && (cleDuLot(condition!, e) ?? damageBatchKey(condition!, e)) === cle && conditionMatches(g, condition!, e, source)));
  if (!memes.some((e) => taCreature(e.type === "damaged" ? e.cardId : e.type === "damageDealt" ? e.targetId : undefined))) return 0;
  const double = (st: StaticAbility) => st.kind === "triggerDoubler" && !!st.taCreatureBlessee;
  let extra = 0;
  for (const d of permanents) if (d.controllerId === joueur) extra += staticsOf(g, d).filter(double).length;
  // Une Wayta partie après les blessures (dernière information connue).
  events.slice(events.indexOf(event) + 1).forEach((e) => {
    if (e.type !== "leaves" || e.controllerId !== joueur || g.cards[e.cardId]?.zone === "battlefield") return;
    const data = g.cardData[e.dataId];
    if (data) extra += staticsOfData(data, e.faceIndex).filter(double).length;
  });
  return extra;
}

/** Veyran, Krang, Dr. Beverly Crusher, Wulfgar : l'événement est-il celui que double le permanent de ce joueur ? */
function evenementDoubleur(g: GameState, quoi: NonNullable<Extract<StaticAbility, { kind: "triggerDoubler" }>["evenement"]>, event: TriggerEvent, joueur: PlayerId): boolean {
  switch (quoi) {
    case "ephemereOuRituel":
      return event.type === "cast" && event.playerId === joueur && /\b(?:Instant|Sorcery)\b/.test(event.typeLine);
    case "pioche":
      return event.type === "draw";
    case "gainDeVie":
      return event.type === "lifeGain" && event.playerId === joueur;
    case "retourne":
      return event.type === "turnedFaceUp";
    case "taCreatureAttaque":
      return (event.type === "attacks" && g.cards[event.cardId]?.controllerId === joueur) || (event.type === "attackDeclared" && event.playerId === joueur) || (event.type === "playerAttacked" && event.attackerId === joueur);
  }
}

/** Gandalf the White : un permanent légendaire ou un artefact arrive, ou quitte le champ de bataille (vu tel qu'il y était, 603.10a). */
function entreOuPart(g: GameState, filtres: PermFilter[], event: TriggerEvent, events: readonly TriggerEvent[], doubler: CardInstance): boolean {
  if (event.type !== "enters" && event.type !== "leaves" && event.type !== "dies" && !(event.type === "toGraveyard" && event.from === "battlefield")) return false;
  const objet = g.cards[event.cardId];
  if (event.type === "enters") return !!objet && filtres.some((f) => matchesFilter(g, objet, f, doubler));
  const depart = events.find((e) => e.type === "leaves" && e.cardId === event.cardId) as Extract<TriggerEvent, { type: "leaves" }> | undefined;
  const data = depart ? g.cardData[depart.dataId] : undefined;
  const ligne = data ? (data.faces?.[depart!.faceIndex]?.typeLine ?? data.typeLine) : objet ? currentTypeLine(g, objet) : "";
  const a = (t: string) => new RegExp(`\\b${t}\\b`, "i").test(ligne.split("—")[0]!);
  return filtres.some((f) => f.types.every(a) && (!f.legendary || a("Legendary")));
}

/** Delney, Splinter, Chief of the Wilds, Jabs : la source de la capacité est-elle l'un de ces permanents ? Morte, ses dernières valeurs (603.10a). */
function sourceCorrespond(g: GameState, f: PermFilter, source: CardInstance, event: TriggerEvent, doubler: CardInstance): boolean {
  if (source.zone === "battlefield") return matchesFilter(g, source, f, doubler);
  const stats = event.type === "dies" ? event.stats : undefined;
  if (f.stat) {
    const v = stats?.[f.stat.stat];
    if (v === undefined || (f.stat.cmp === "ge" ? v < f.stat.n : v > f.stat.n)) return false;
  }
  return matchesFilter(g, source, { ...f, stat: undefined }, doubler);
}


/**
 * Teysa Karlov (603.2d) : une capacité d'un permanent de son contrôleur que la mort d'une créature (700.4) fait se déclencher
 * se déclenche une fois de plus. « Dies » ou « is put into a graveyard from the battlefield », mais aussi un départ du champ
 * de bataille qui est une mort (« leaves the battlefield » vers le cimetière). Seulement les capacités d'un permanent : pas
 * un emblème, ni une carte qui agit depuis le cimetière, ni une capacité retardée ; la source qui vient de partir (elle-même
 * ou en même temps) regarde en arrière (603.10a). Teysa mourant en même temps que d'autres créatures voit aussi ces morts
 * (603.10a : ses valeurs telles qu'elles étaient sur le champ de bataille).
 */
function dyingExtraTriggers(g: GameState, permanents: CardInstance[], source: CardInstance, event: TriggerEvent, events: readonly TriggerEvent[]): number {
  const died =
    event.type === "dies" ||
    (event.type === "leaves" && event.to === "graveyard" && !!event.creature) ||
    (event.type === "toGraveyard" && event.from === "battlefield" && events.some((e) => e.type === "dies" && e.cardId === event.cardId));
  if (!died) return 0;
  if (source.zone === "command" && !source.ability && g.cardData[source.cardId]?.typeLine === "Emblem") {
    return permanents.reduce((n, d) => n + (d.controllerId === source.ownerId ? donnesParLesAttaches(g, d, doubleLesMorts) : 0), 0);
  }
  const isPermanent = source.zone === "battlefield" || events.some((e) => (e.type === "leaves" || e.type === "dies") && e.cardId === source.instanceId);
  if (!isPermanent || source.ability) return 0;
  const deadId = event.cardId;
  const batch = (events.find((e) => e.type === "leaves" && e.cardId === deadId) as Extract<TriggerEvent, { type: "leaves" }> | undefined)?.batch;
  let extra = 0;
  // The Masamune : la créature qui l'a reçue double ses propres capacités et celles des emblèmes de son contrôleur ; morte, ses valeurs d'avant (603.10a).
  if (source.zone === "battlefield") extra += donnesParLesAttaches(g, source, doubleLesMorts);
  else for (const e of events) if (e.type === "leaves" && e.cardId === source.instanceId) extra += e.granted?.filter(doubleLesMorts).length ?? 0;
  for (const d of permanents) {
    if (d.controllerId !== source.controllerId) continue;
    for (const st of staticsOf(g, d)) if (st.kind === "triggerDoubler" && st.dying && (!st.when || staticConditionHolds(g, st.when, d))) extra++;
  }
  for (const e of events) {
    if (e.type !== "leaves" || !e.dyingDoublers || batch === undefined || e.batch !== batch || e.controllerId !== source.controllerId || g.cards[e.cardId]?.zone === "battlefield") continue;
    extra += e.dyingDoublers;
  }
  return extra;
}


/** Deux capacités déclenchées ont la même identité quand elles ont même source, même capacité et mêmes effets choisis. */
export function triggerIdentity(card: CardInstance): string {
  const a = card.ability;
  // La carte à l'origine de l'événement ne compte que si le texte s'y réfère (« that creature », « it »…) :
  // deux Fynn déclenchés par deux créatures différentes font la même chose (« that player gets two poison counters »).
  const refersToEventCard = /\b(that (creature|permanent|card|spell|land|artifact|enchantment|token|planeswalker)|it|its|them|their)\b/i.test(
    (a?.text ?? "").replace(/\bthat player(?:'s)?\b/gi, ""),
  );
  return JSON.stringify([
    a?.sourceId, a?.text, refersToEventCard ? a?.eventCardId : undefined, a?.eventPlayerId, a?.eventAmount, refersToEventCard ? a?.batch : undefined, card.targets, card.modes,
  ]);
}


/** Nombre d'emplacements de cibles pour « any number of target » : autant que d'objets qui pourraient être visés. */
export function anyNumberSlots(g: GameState): number {
  // Les cartes de cimetière comptent aussi (Turn the Earth : « up to three target cards in graveyards », Kozilek's Command).
  return Object.values(g.cards).filter((c) => c.zone === "battlefield" || c.zone === "stack" || c.zone === "graveyard").length + g.turnOrder.length;
}


/**
 * Clé de regroupement des blessures infligées en même temps (603.2c) : « Whenever ~ deals damage » une fois par source,
 * « deals combat damage to a creature » une fois par créature blessée, « an opponent is dealt damage » une fois par adversaire,
 * « ~ is dealt damage » une fois par permanent blessé. `undefined` : pas de regroupement.
 */
/** Les Auras et Équipements attachés à un permanent, retenus avec l'événement de blessures (« enchanted creature deals damage »). */
export function attachmentsOf(g: GameState, card: CardInstance): { attachments?: Extract<TriggerEvent, { type: "damageDealt" }>["attachments"] } {
  const list = Object.values(g.cards)
    .filter((a) => a.zone === "battlefield" && a.attachedTo === card.instanceId && !a.faceDown)
    .map((a) => ({ cardId: a.instanceId, controllerId: a.controllerId, dataId: a.cardId, faceIndex: a.faceIndex }));
  return list.length > 0 ? { attachments: list } : {};
}


export function damageBatchKey(c: TriggerCondition, event: TriggerEvent): string | undefined {
  const cle = cleDeBlessures(c, event);
  // Deux blessures infligées l'une après l'autre par une même résolution (608.2c) sont deux événements.
  return cle === undefined ? undefined : `${cle}|${("lot" in event && event.lot) || 0}`;
}

function cleDeBlessures(c: TriggerCondition, event: TriggerEvent): string | undefined {
  if (c.on === "damaged" && event.type === "damaged") return event.cardId;
  // Darien : « Whenever you're dealt damage » : une fois par événement de blessures (603.2c), avec le total.
  if (c.on === "youDealt" && event.type === "playerDamaged") return `joueur:${event.playerId}`;
  if (c.on !== "dealsDamage" || event.type !== "damageDealt") return undefined;
  if (c.by === "any") return event.playerId ?? event.targetId;
  if (c.recipient) return `${event.cardId}>${event.playerId ?? event.targetId}`;
  if (c.to === "creature") return `${event.cardId}>${event.targetId}`;
  if (c.to === "opponent") return `${event.cardId}>${event.playerId}`;
  return event.cardId;
}
