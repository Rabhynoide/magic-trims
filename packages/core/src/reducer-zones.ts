import { enArrivant } from "./en-arrivant.js";
import { perimerLiensDExil } from "./liens-d-exil.js";
import type { Effect } from "./effects.js";
import type { MoveRecord } from "./spell-exec/context.js";
import { formeTiree, lancerPourArriver } from "./arrivee-des-pieces.js";
import { executerRemplacement, statiquesActifs } from "./remplacements-actifs.js";
import { editCard, editCardOf } from "./etat-copie.js";
import { isClassText, TERRAINS_DE_BASE_FR } from "./text.js";
import { areTeammates } from "./modes.js";
import { matchesPermanent } from "./effects.js";
import { thresholdValue, withThresholdBounds } from "./effects-match.js";
import { sagaChapters } from "./triggers.js";
import { manaSpentCondHolds } from "./statics-couts-alternatifs.js";
import { type GraveyardReplace, matchesFilter, goadersOf, handGrantedAbilities, cantEnterFrom, isModified, enterAsCopyOf, devourCount, devourQualite, marqueursDevores, marqueursDArrivee, marqueursDonnesAuSort, sharesCreatureType, playsTopRevealed, countersForbiddenOn, entersTapped, entersTappedForRad, entersPrepared, entersTappedByOthers, entersUntappedByOthers, extraEnterCounters, enterAsByOthers, entersInstead, entersWithCounters, kickConditionHolds, looksAtTop, staticsOf, staticsOfData, staticsOfKind, chooseTypeOf, choosePlayersOf, chooseOptionsOf, madnessCostFor, controls, mostCommonCreatureType, countValue, staticConditionHolds, typesDeCreature, typeChoisiEnCout } from "./statics.js";
import { addContinuousEffect, characteristics, grantedAbilityTexts, forgetEffectsOn, nextTimestamp } from "./layers.js";
import { askReplacementChoice, resolveReplacements, type Replacement } from "./replacement.js";
import { colorsOf, COMBAT_KEYWORDS, creatureStats, forceHorsJeu, hasKeyword, isCreature, motsClesDeBlessures, objectInfo } from "./combat.js";
import { type StaticAbility } from "./statics-types.js";
import { type GenreDeNom, nomsProposes } from "./statics-noms.js";
import { sansLaSource } from "./statics-decomptes.js";
import { HIDDEN_ORDERED_ZONES, PUBLIC_ZONES, type CardData, type CardInstance, type CardInstanceId, type FaceDownAs, type GameState, type PlayerId, type PlayerState, type Zone } from "./types.js";
import { ActionError } from "./reducer-types.js";
import { askOrderByChoice, cardName, dayNightBound, log, noteDeath, plural, prepare, setDayNight, setMonarch, unprepare, zoneTo } from "./reducer-divers.js";
import { noteFait } from "./statics-conditions-tour.js";
import { addRevealed, announceReveal, descriptionFait, emit, emitEnters, emitUnattached, entryEffects, entryReplacement, newInstance, renameInstance, shuffleLibrary } from "./reducer-instances.js";
import { currentTypeLine } from "./reducer-mana.js";
import { entersUntapped, playerCounterCount, releasePhased, sacrificePermanent, tokenShielded } from "./reducer-permanents.js";
import { V } from "./reducer-variables.js";
import { addCounters, copiable, emettreMarqueursArrivee, marqueursArrivee, copyDataWith, enterCopyData, setClassLevel } from "./reducer-marqueurs.js";
import { counterKey, counterLabel } from "./counters.js";
import { isManaType, MANA_LABELS, type ManaType } from "./mana.js";
import { changeLife, opponentsOf } from "./reducer-degats.js";
import { commanderColors, controlsCommander, grantAbilityText, grantKeywords, roomBase, setRoomDoors, splitMerged, unbestow } from "./reducer-sorts.js";
import { zoneBatchOf } from "./reducer-effets.js";
import { arriveEnsemble, noterDepart, partisEnsemble } from "./lot-simultane.js";
import { removeAttacker } from "./reducer-combat.js";
import { RE_EPHEMERE_RITUEL, RE_RECYCLAGE, RE_TYPE_PERMANENT } from "./motifs-types.js";
import { choixDArrivee } from "./choix-d-arrivee.js";

// ---------------------------------------------------------------------------
// Outils internes, exportés pour la mise en place de partie et les tests.

export function getPlayer(g: GameState, id: PlayerId): PlayerState {
  const player = g.players[id];
  if (!player) throw new ActionError("Joueur inconnu.");
  return player;
}


export function getCard(g: GameState, id: CardInstanceId): CardInstance {
  const card = g.cards[id];
  if (!card) throw new ActionError("Carte introuvable.");
  return card;
}


/** Comme `getCard`, mais la carte est modifiable (`editCard` : copiée d'abord si elle est partagée avec d'autres états). */
export function getCardToEdit(g: GameState, id: CardInstanceId): CardInstance {
  getCard(g, id);
  return editCard(g, id);
}


/** Liste (modifiable) des cartes d'une zone. */
export function zoneList(g: GameState, card: Pick<CardInstance, "zone" | "ownerId" | "controllerId">): CardInstanceId[] {
  if (card.zone === "stack" || card.zone === "planarDeck" || card.zone === "plane") return g[card.zone];
  const holder = card.zone === "battlefield" || card.zone === "phasedOut" ? card.controllerId : card.ownerId;
  return g.players[holder]!.zones[card.zone];
}


export function canSee(g: GameState, card: CardInstance, viewerId: PlayerId): boolean {
  if (card.revealedTo.includes(viewerId)) return true;
  // Realmwalker, Bolas's Citadel : son propriétaire peut regarder à tout moment la carte du dessus de sa bibliothèque.
  if (card.zone === "library" && card.ownerId === viewerId && g.players[viewerId]?.zones.library[0] === card.instanceId && looksAtTop(g, viewerId)) return true;
  // Oracle of Mul Daya : « Play with the top card of your library revealed » : visible de tous.
  if (card.zone === "library" && g.players[card.ownerId]?.zones.library[0] === card.instanceId && playsTopRevealed(g, card.ownerId)) return true;
  if (HIDDEN_ORDERED_ZONES.has(card.zone)) return false;
  if (card.zone === "hand") {
    return card.ownerId === viewerId || statiquesActifs(g, undefined, "mainsRevelees").some((a) => !a.s.adversaires || (a.controllerId !== card.ownerId && !areTeammates(g, a.controllerId, card.ownerId))) || (g.settings.teammatesSeeHands && areTeammates(g, card.ownerId, viewerId));
  }
  // 406.3 : une carte exilée face cachée depuis la bibliothèque d'un autre joueur (Siphon Insight, Gonti) n'est vue que de ceux à qui elle est montrée.
  if (card.faceDown && card.zone === "exile" && card.revealedTo.length > 0) return false;
  if (card.faceDown) return card.controllerId === viewerId;
  return true;
}


export function isVisibleToAll(card: CardInstance): boolean {
  return PUBLIC_ZONES.has(card.zone) && !card.faceDown;
}


/**
 * Un joueur peut manipuler ses propres cartes, et toute carte visible par tous
 * (pratique pour détruire ou voler un permanent adverse : le journal garde la
 * trace de qui a fait quoi).
 */
export function assertCanHandle(actor: PlayerState, card: CardInstance): void {
  if (card.ownerId === actor.id || card.controllerId === actor.id) return;
  if (PUBLIC_ZONES.has(card.zone)) return;
  throw new ActionError("Tu ne peux pas toucher aux cartes cachées d'un autre joueur.");
}


export function removeFromZone(g: GameState, card: CardInstance): void {
  const list = zoneList(g, card);
  const index = list.indexOf(card.instanceId);
  if (index >= 0) list.splice(index, 1);
}


export function insertAt(list: CardInstanceId[], id: CardInstanceId, zone: Zone, position: "top" | "bottom" | number): void {
  if (typeof position === "number") {
    list.splice(Math.max(0, Math.min(position, list.length)), 0, id);
  } else if (position === "bottom") {
    list.push(id);
  } else if (HIDDEN_ORDERED_ZONES.has(zone)) {
    // Bibliothèque et autres pioches : l'index 0 est le dessus.
    list.unshift(id);
  } else {
    // Autres zones : la carte la plus récente est à la fin (dessus du cimetière, haut de la pile).
    list.push(id);
  }
}


/**
 * Déplace une carte en appliquant les règles de changement de zone :
 * - une carte qui quitte le champ de bataille perd ses marqueurs, se dégage,
 *   revient à son propriétaire et se détache ;
 * - un jeton qui quitte le champ de bataille cesse d'exister ;
 * - une carte qui entre dans une bibliothèque devient un nouvel objet inconnu ;
 * - lancer son commandant depuis la zone de commandement augmente la taxe.
 *
 * Retourne la carte déplacée (son identifiant peut avoir changé).
 */
/** Le marqueur de finalité (Shuri's Fabricator). */
export const FINALITY = "finality";


/**
 * Note la défausse dans le journal de la résolution en cours (« discarded this way »). Partie vers une zone cachée sans être
 * révélée, la carte n'a plus de caractéristiques (701.9c).
 */
function noteDiscarded(cardId: CardInstanceId, hidden = false): void {
  const move = [...(V.moveJournal ?? [])].reverse().find((m) => m.cardId === cardId && m.from === "hand");
  if (!move) return;
  move.discarded = true;
  if (hidden) move.typeLine = "";
}


/** Une carte sur le point d'être défaussée pour un coût, telle qu'elle est en main : « the discarded card » de la résolution (608.2h). */
export function defausseDeCout(g: GameState, card: CardInstance): MoveRecord {
  const info = objectInfo(g, card);
  return { cardId: card.instanceId, from: "hand", to: "graveyard", typeLine: currentTypeLine(g, card), controllerId: card.ownerId, discarded: true, colors: colorsOf(g, card), info };
}


/**
 * Défausse une carte de la main (701.9) : elle va au cimetière de son propriétaire, puis l'événement « discarded » est émis.
 * `cost` : défausse payée en coût (ou imposée par la taille maximale de main), qui n'est pas « causée par un effet » (Library of Leng).
 */
export function discardCard(g: GameState, cardId: CardInstanceId, opts: { cost?: boolean; /** Défaussée pour payer son propre coût de recyclage (702.29a). */ recyclee?: boolean } = {}): CardInstanceId | undefined {
  const c = getCard(g, cardId);
  const playerId = c.ownerId;
  const madness = c.zone === "hand" && !!madnessCostFor(g, c);
  // « a spell or ability an opponent controls causes you to discard … » : l'effet en cours de résolution ; un coût ou la taille de main n'ont pas de cause.
  const cause = !opts.cost && V.countersActor ? { cause: V.countersActor } : {};
  // Library of Leng (614.1a) : « discard it, but you may put it on top of your library instead » ; avec la folie, le joueur choisit le remplacement appliqué (616.1).
  const leng = c.zone === "hand" && !opts.cost && controls(g, playerId, "discardToLibraryTop");
  // Loxodon Smiter, Nephalia Academy : seulement si un sort ou une capacité d'un adversaire en est la cause.
  const parAdversaire = c.zone === "hand" && !!cause.cause && cause.cause !== playerId && !areTeammates(g, cause.cause, playerId);
  const arrive = parAdversaire ? staticsOfData(g.cardData[c.cardId], c.faceIndex).find((x) => x.kind === "defausseeArrive") : undefined;
  const academie = parAdversaire && controls(g, playerId, "defausseeSurBibliotheque");
  let where = (arrive ? "battlefield" : madness ? "madness" : "graveyard") as "graveyard" | "library" | "madness" | "battlefield" | "revelee";
  // Plusieurs remplacements possibles : le propriétaire de la carte choisit lequel s'applique (616.1) ; refuser le dessus de la bibliothèque n'est possible que si aucun autre n'est obligatoire.
  if (leng || academie || (arrive && madness)) {
    const options = [
      ...(arrive ? [{ id: "battlefield", label: "Champ de bataille" }] : []),
      ...(madness ? [{ id: "madness", label: "Exil (folie)" }] : []),
      ...(arrive || madness && !leng ? [] : [{ id: "graveyard", label: "Cimetière" }]),
      ...(leng ? [{ id: "library", label: "Dessus de la bibliothèque" }] : []),
      ...(academie ? [{ id: "revelee", label: "Dessus de la bibliothèque, révélée" }] : []),
    ];
    where = askReplacementChoice(playerId, `${cardName(g, c)} est défaussée : où la mettre ?`, options, arrive ? "battlefield" : madness ? "madness" : leng ? "library" : "revelee") as typeof where;
  }
  // Remplacement (614.6) : la carte est défaussée (701.9), mais ne passe jamais par le cimetière.
  if (where === "battlefield") {
    const entree = moveCardTo(g, cardId, "battlefield", "top", { controllerId: playerId });
    if (entree.zone === "battlefield") {
      const m = arrive!.kind === "defausseeArrive" ? arrive!.marqueurs : undefined;
      if (m) {
        // Les marqueurs d'une arrivée sont mis par le contrôleur du permanent, pas par l'adversaire dont l'effet se résout (122.6a).
        const acteur = V.countersActor;
        V.countersActor = playerId;
        addCounters(g, editCardOf(g, entree), m.genre, m.nombre);
        V.countersActor = acteur;
      }
      noteDiscarded(cardId);
      log(g, null, `${cardName(g, entree)} est défaussée et arrive sur le champ de bataille${m ? ` avec ${m.nombre} marqueurs ${m.genre}` : ""} sous le contrôle de ${g.players[playerId]!.name}.`);
      emit(g, { type: "discarded", playerId, cardId, ...cause });
      return;
    }
  }
  // Folie (702.35a) : défaussée en exil plutôt qu'au cimetière (remplacement), puis une capacité déclenchée permet de la lancer.
  if (where === "madness") {
    const exiled = moveCardTo(g, cardId, "exile", "top");
    if (exiled.zone === "exile") {
      noteDiscarded(cardId);
      log(g, null, `${cardName(g, exiled)} est défaussée en exil (folie).`);
      emit(g, { type: "discarded", playerId, cardId, ...cause });
      emit(g, { type: "madnessExiled", cardId });
      return;
    }
  }
  if (where === "library" || where === "revelee") {
    const name = cardName(g, c);
    const moved = moveCardTo(g, cardId, "library", "top");
    if (moved.zone === "library") {
      noteDiscarded(cardId, where === "library");
      log(g, null, `${name} est ${where === "revelee" ? "révélée et " : ""}défaussée sur le dessus de la bibliothèque de ${g.players[playerId]!.name}.`);
      emit(g, { type: "discarded", playerId, cardId, ...cause });
      return moved.instanceId;
    }
  }
  const moved = moveCardTo(g, cardId, "graveyard", "top", opts.recyclee ? { recyclee: true } : {});
  noteDiscarded(cardId);
  // 701.9c : une carte que Rest in Peace ou Abandoned Sarcophagus exile à la place est défaussée quand même.
  if (moved.zone === "graveyard") editCardOf(g, moved).graveyardCause = { turn: g.turn.number, kind: "discard" };
  emit(g, { type: "discarded", playerId, cardId, ...cause });
}


/**
 * Défausse plusieurs cartes d'un même joueur par un effet. Celles mises sur la bibliothèque à la place (Library of Leng) y vont
 * ensemble : leur propriétaire choisit leur ordre (401.4).
 */
export function discardCards(g: GameState, cardIds: CardInstanceId[]): void {
  const onTop = cardIds.map((id) => discardCard(g, id)).filter((id) => id !== undefined);
  if (onTop.length < 2) return;
  const owner = g.players[g.cards[onTop[0]!]!.ownerId]!;
  const library = owner.zones.library;
  const order = askOrderByChoice(g, owner.id, onTop.filter((id) => library.includes(id)), "Cartes défaussées sur ta bibliothèque");
  for (const id of order) library.splice(library.indexOf(id), 1);
  library.unshift(...order);
}


/** Cette carte a-t-elle une capacité de recyclage là où elle est (702.29, recyclages de type compris) ? Un permanent qui l'a perdue, ou face cachée, n'en a pas. */
function aLeRecyclage(g: GameState, card: CardInstance): boolean {
  const data = g.cardData[card.cardId];
  const imprime = RE_RECYCLAGE.test(data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "");
  if (card.zone !== "battlefield") return imprime || handGrantedAbilities(g, card).some((t) => RE_RECYCLAGE.test(t));
  const etat = characteristics(g, card);
  return (imprime && !card.faceDown && !etat.noPrinted) || etat.abilities.some((t) => RE_RECYCLAGE.test(t));
}


/** Meuler (701.17a) : la carte du dessus de la bibliothèque va au cimetière, notée « milled this turn » (The Master, Transcendent). */
export function millTop(g: GameState, player: PlayerState): CardInstance | undefined {
  const id = player.zones.library[0];
  if (!id) return undefined;
  const moved = moveCardTo(g, id, "graveyard", "top");
  if (moved.zone === "graveyard") editCardOf(g, moved).graveyardCause = { turn: g.turn.number, kind: "mill" };
  return g.cards[id];
}


/**
 * « If this would enter, you may discard a land card instead » / « sacrifice a Swamp instead » : le joueur paie (il choisit la carte, ou refuse quand c'est facultatif).
 * Retourne vrai si le coût est payé : la carte arrive alors sur le champ de bataille. Sans coût payé, elle va au cimetière de son propriétaire.
 */
function paidEntersInstead(g: GameState, card: CardInstance, instead: NonNullable<ReturnType<typeof entersInstead>>, playerId: PlayerId): boolean {
  const player = g.players[playerId]!;
  const name = cardName(g, card);
  const discard = "discard" in instead.pay ? instead.pay.discard : undefined;
  const sac = "sacrifice" in instead.pay ? instead.pay : undefined;
  const count = sac?.count ?? 1;
  const candidates = discard
    ? player.zones.hand.filter((id) => id !== card.instanceId && new RegExp(`\\b${discard}\\b`, "i").test(currentTypeLine(g, g.cards[id]!)))
    : player.zones.battlefield.filter((id) => id !== card.instanceId && new RegExp(`\\b${sac!.sacrifice}\\b`).test(currentTypeLine(g, g.cards[id]!)) && (!sac!.untapped || !g.cards[id]!.tapped));
  const what = discard ? "défausser de terrain" : `sacrifier ${count > 1 ? `${count} ` : ""}${sac!.untapped ? "terrain(s) dégagé(s)" : sac!.sacrifice}`;
  // 614.12 / 117.3 : sans assez de permanents pour payer, la carte va au cimetière.
  if (candidates.length < count) {
    log(g, null, `${player.name} ne peut pas ${what} : ${name} va au cimetière.`);
    return false;
  }
  const NONE = "non";
  const chosen: string[] = [];
  for (let i = 0; i < count; i++) {
    const left = candidates.filter((id) => !chosen.includes(id));
    const options = left.map((id) => ({ id, label: `${discard ? "Défausser" : "Sacrifier"} ${cardName(g, g.cards[id]!)}${count > 1 ? ` (${i + 1}/${count})` : ""}` }));
    if (instead.optional && i === 0) options.push({ id: NONE, label: `Ne pas payer : ${name} va au cimetière` });
    // Une seule carte possible et paiement obligatoire (Lake of the Dead avec un seul Marais) : pas de question.
    const answer = options.length === 1 && !instead.optional ? options[0]!.id : askReplacementChoice(playerId, `${name} arrive sur le champ de bataille`, options, instead.optional && i === 0 ? NONE : left[0]!);
    if (answer === NONE) {
      log(g, null, `${player.name} ne paie pas : ${name} va au cimetière.`);
      return false;
    }
    chosen.push(answer);
  }
  const names = chosen.map((id) => cardName(g, g.cards[id]!)).join(", ");
  for (const id of chosen) {
    if (discard) discardCard(g, id);
    else sacrificePermanent(g, g.cards[id]!);
  }
  log(g, null, `${player.name} ${discard ? "défausse" : "sacrifie"} ${names} à la place : ${name} arrive sur le champ de bataille.`);
  return true;
}


/**
 * The Mimeoplasm : son contrôleur choisit pendant l'arrivée s'il exile deux cartes de créature des cimetières, laquelle il copie, puis l'autre ;
 * renvoie les données de la copie (les marqueurs +1/+1, force de l'autre carte lue avec ses caractéristiques définies 604.3, sont notés sur la carte).
 */
function graveyardPairEntry(g: GameState, card: CardInstance): string | undefined {
  const data = g.cardData[card.cardId];
  const st = staticsOfData(data, card.faceIndex).find((x) => x.kind === "enterAsCopy");
  if (!st || st.kind !== "enterAsCopy" || !st.graveyardPair) return undefined;
  const name = cardName(g, card);
  const controllerId = card.controllerId;
  const pool = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.graveyard).filter((cid) => cid !== card.instanceId && /\bCreature\b/.test(currentTypeLine(g, g.cards[cid]!)));
  if (pool.length < 2) return undefined;
  const label = (cid: string) => `${cardName(g, g.cards[cid]!)} (cimetière de ${g.players[g.cards[cid]!.ownerId]!.name})`;
  // 604.3 : une force « * » se lit avec la caractéristique définie de la carte, dans le cimetière.
  const powerOf = (cid: string) => Math.max(0, forceHorsJeu(g, g.cards[cid]!));
  if (askReplacementChoice(controllerId, `${name} : exiler deux cartes de créature des cimetières pour arriver en copie de l'une d'elles ?`, [{ id: "yes", label: "Exiler deux cartes" }, { id: "no", label: "Arriver sans copier" }], "yes") !== "yes") return undefined;
  const best = [...pool].sort((a, b) => (g.cardData[g.cards[b]!.cardId]?.manaValue ?? 0) - (g.cardData[g.cards[a]!.cardId]?.manaValue ?? 0))[0]!;
  const copiedId = askReplacementChoice(controllerId, `${name} : quelle carte copier ?`, pool.map((cid) => ({ id: cid, cardId: cid, label: label(cid) })), best);
  const rest = pool.filter((cid) => cid !== copiedId);
  const strongest = [...rest].sort((a, b) => powerOf(b) - powerOf(a))[0]!;
  const otherId = askReplacementChoice(controllerId, `${name} : quelle autre carte exiler (sa force donne les marqueurs +1/+1) ?`, rest.map((cid) => ({ id: cid, cardId: cid, label: `${label(cid)}, force ${powerOf(cid)}` })), strongest);
  const copied = g.cards[copiedId]!;
  // La force est lue avant l'exil (614.12 : le remplacement regarde la carte telle qu'elle est dans le cimetière).
  const counters = powerOf(otherId);
  const copyDataId = enterCopyData(g, card.cardId, copied.cardId, 0, false);
  const copiedName = cardName(g, copied);
  const otherName = cardName(g, g.cards[otherId]!);
  moveCardTo(g, copiedId, "exile", "top");
  moveCardTo(g, otherId, "exile", "top");
  if (counters > 0) card.enterExtraCounters = [...(card.enterExtraCounters ?? []), { kind: "+1/+1", n: counters }];
  log(g, null, `${name} exile ${copiedName} et ${otherName} des cimetières : elle arrive en copie de ${copiedName} avec ${counters} marqueur${counters > 1 ? "s" : ""} +1/+1 de plus.`);
  return copyDataId;
}

type EnterAsCopy = Extract<StaticAbility, { kind: "enterAsCopy" }>;

/**
 * Ce que « You may have ~ enter as a copy of … » peut copier (Clone, Spark Double, The Master) : les permanents qui
 * correspondent (ou les cartes exilées avec le marqueur voulu), vus par le joueur sous le contrôle duquel l'objet arrive.
 */
export function enterAsCopyOptions(g: GameState, card: CardInstance, asCopy: EnterAsCopy, controllerId: PlayerId): CardInstanceId[] {
  // Protean Raider : « Raid — If you attacked this turn, you may have ~ enter as a copy … » : sans la condition, pas de choix.
  if (asCopy.when && !staticConditionHolds(g, asCopy.when, { ...card, controllerId })) return [];
  if (asCopy.exileCounter) {
    return Object.values(g.cards)
      .filter((c) => c.zone === "exile" && !c.faceDown && (c.counters[asCopy.exileCounter!] ?? 0) > 0 && /\bCreature\b/.test(g.cardData[c.cardId]?.faces?.[c.faceIndex]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? ""))
      .map((c) => c.instanceId);
  }
  if (asCopy.cimetiere) {
    const { type, own, mortCeTour, deBibliotheque } = asCopy.cimetiere;
    return Object.values(g.cards)
      .filter((c) => c.zone === "graveyard" && c.instanceId !== card.instanceId && !c.isToken && new RegExp(`\\b${type}\\b`).test(g.cardData[c.cardId]?.faces?.[0]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? "") && (!deBibliotheque || (c.graveyardCause?.turn === g.turn.number && (c.graveyardCause.kind === "library" || c.graveyardCause.kind === "mill"))) && (!own || c.ownerId === controllerId) && (!mortCeTour || (c.graveyardCause?.turn === g.turn.number && c.graveyardCause.kind === "battlefield")))
      .map((c) => c.instanceId);
  }
  const filtre = asCopy.filter?.threshold ? withThresholdBounds(asCopy.filter, thresholdValue(g, asCopy.filter.threshold.amount, controllerId, card.instanceId)) : asCopy.filter;
  return Object.values(g.cards)
    .filter((c) => c.zone === "battlefield" && c.instanceId !== card.instanceId && (filtre ? matchesPermanent(g, c, filtre, controllerId) : isCreature(g, c)) && (!asCopy.yours || c.controllerId === controllerId) && (!asCopy.opponents || !areTeammates(g, c.controllerId, controllerId)))
    .map((c) => c.instanceId);
}

/** Les données de l'objet qui arrive en copie de `copied` (707.9), et les marqueurs en plus de Spark Double ; rien si `copied` n'est plus là. */
export function enterAsCopyData(g: GameState, card: CardInstance, asCopy: EnterAsCopy, copied: CardInstance | undefined): string | undefined {
  if (!copied || !(copied.zone === "battlefield" || (asCopy.exileCounter && copied.zone === "exile") || (asCopy.cimetiere && copied.zone === "graveyard"))) return undefined;
  // Une carte en exil : ses valeurs imprimées (707.2).
  const values = copied.zone === "battlefield" ? copiable(g, copied) : { dataId: copied.cardId, faceIndex: copied.faceIndex };
  let copyDataId = enterCopyData(g, card.cardId, values.dataId, values.faceIndex, asCopy.keepOthers, asCopy.vehicleCrew);
  if (asCopy.except || asCopy.extra?.ptDeSoi || asCopy.extra?.couleurDeSoi) {
    // Hulking Metamorph : sa force et son endurance imprimées sont celles de la copie (707.9b).
    const propre = g.cardData[card.cardId];
    copyDataId = copyDataWith(g, copyDataId, 0, { ...(asCopy.except ?? {}), ...(asCopy.extra?.ptDeSoi && propre?.power !== undefined ? { power: String(propre.power), toughness: String(propre.toughness ?? 0) } : {}), ...(asCopy.extra?.couleurDeSoi ? { setColors: [...(propre?.colors ?? [])] } : {}) });
  }
  // Vizier of Many Faces (702.128a) : le jeton d'embaumement (sans coût de mana) reste blanc, Zombie et sans coût une fois devenu la copie.
  if (asCopy.extra?.embaume && card.isToken && !g.cardData[card.cardId]?.manaCost) copyDataId = copyDataWith(g, copyDataId, 0, { noManaCost: true, setColors: ["W"], subtypes: ["Zombie"] });
  // Undercover Operative : un marqueur de bouclier si le joueur contrôle la créature copiée ; Dominion Saboteur : les mêmes marqueurs que le permanent copié.
  if (asCopy.extra?.shieldIfControl && copied.controllerId === card.controllerId) card.enterExtraCounters = [...(card.enterExtraCounters ?? []), { kind: "shield", n: 1 }];
  if (asCopy.extra?.copyCounters && copied.zone === "battlefield") {
    for (const [kind, n] of Object.entries(copied.counters)) if (n > 0) card.enterExtraCounters = [...(card.enterExtraCounters ?? []), { kind, n }];
  }
  // Wall of Stolen Identity : « When you do, … » (603.12) : se déclenche une fois la créature arrivée (`choixDArrivee`).
  if (asCopy.extra?.gelerCopie && copied.zone === "battlefield") card.copieAGeler = { id: copied.instanceId, moves: copied.moves ?? 0 };
  // The Fourteenth Doctor : la célérité est donnée une fois la copie arrivée (`choixDArrivee`).
  if (asCopy.extra?.celerite) card.celeriteEnCopie = true;
  // Spark Double : un marqueur en plus selon ce qu'est la copie (+1/+1 pour une créature, loyauté pour un planeswalker).
  if (asCopy.except?.extraX && (card.xValue ?? 0) > 0) card.enterExtraCounters = [...(card.enterExtraCounters ?? []), { kind: asCopy.except.extraX, n: card.xValue! }];
  // Moritte of the Frost : « if it's a creature, it enters with two additional +1/+1 counters on it ».
  if (asCopy.except?.ifCreature?.counters) card.enterExtraCounters = [...(card.enterExtraCounters ?? []), { kind: "+1/+1", n: asCopy.except.ifCreature.counters, ifType: "Creature" }];
  if (asCopy.except?.extraCounters) card.enterExtraCounters = [...(card.enterExtraCounters ?? []), { kind: "+1/+1", n: 1, ifType: "Creature" }, { kind: "loyalty", n: 1, ifType: "Planeswalker" }];
  log(g, null, `${cardName(g, card)} ${card.zone === "battlefield" && asCopy.jusquaFaceCachee && card.retourneFaceVisible?.turn === g.turn.number ? "devient une" : "arrive en"} copie de ${cardName(g, copied)}.`);
  // Superior Spider-Man : « When you do, exile that card » (la carte du cimetière qui vient d'être copiée).
  if (asCopy.exileCopied && copied.zone === "graveyard") moveCardTo(g, copied.instanceId, "exile", "top");
  return copyDataId;
}

/**
 * « You may have ~ enter as a copy of … » quand l'objet arrive sans être lancé (mis en jeu par The Prismatic Bridge, réanimé, clignoté…) :
 * c'est un effet de remplacement de son arrivée (614.1c, 707.9), choisi par le joueur sous le contrôle duquel il arrive, quelle que soit
 * la façon dont il arrive. Le sort de permanent qui se résout pose la même question dans `resolveTop` (choix `COPY_CHOICE`).
 * 616.1c : avec Essence of the Wild, il arrive de toute façon en copie d'Essence (appliquée en dernier, elle l'emporte) : pas de question.
 */
export function selfCopyEntry(g: GameState, card: CardInstance, controllerId: PlayerId, /** Vesuvan Shapeshifter, déjà sur le champ de bataille, qui se retourne face visible. */ seRetourne = false): { copyDataId: string; asCopy: EnterAsCopy } | undefined {
  const asCopy = enterAsCopyOf(g.cardData[card.cardId], card.faceIndex);
  if (!asCopy || asCopy.graveyardPair) return undefined;
  const start = { controllerId, dataId: card.cardId, faceIndex: card.faceIndex };
  if (!seRetourne && entryEffects(g, card).some((r) => r.tier === "copy" && r.applies(start))) return undefined;
  const options = enterAsCopyOptions(g, card, asCopy, controllerId);
  if (options.length === 0) return undefined;
  const name = cardName(g, card);
  const value = (cid: CardInstanceId) => g.cardData[g.cards[cid]!.cardId]?.manaValue ?? 0;
  // Le bot (et le chrono) copie le permanent de plus grande valeur de mana.
  const best = [...options].sort((a, b) => value(b) - value(a))[0]!;
  const NONE = "aucune";
  const answer = askReplacementChoice(
    controllerId,
    `${name} : ${seRetourne ? "devenir une" : "arriver en"} copie de quel${asCopy.exileCounter ? "le carte exilée" : asCopy.cimetiere ? "le carte d'un cimetière" : " permanent"} ?`,
    [...options.map((cid) => ({ id: cid, cardId: cid, label: `${cardName(g, g.cards[cid]!)} (${g.players[g.cards[cid]!.controllerId]?.name ?? "?"})` })), { id: NONE, label: seRetourne ? "Ne pas copier" : "Arriver sans copier" }],
    best,
  );
  if (answer === NONE) return undefined;
  const copyDataId = enterAsCopyData(g, card, asCopy, g.cards[answer]);
  return copyDataId ? { copyDataId, asCopy } : undefined;
}

/**
 * Un objet qui n'est pas une carte (copie de sort, 707.10a ; jeton, 111.7) cesse d'exister. Les capacités déclenchées retardées
 * qu'il a créées existent indépendamment de lui (603.7) : elles gardent de quoi se déclencher (nom, données, contrôleur).
 */
function ceaseToExist(g: GameState, card: CardInstance): void {
  // Tableau recopié : l'état précédent peut partager ces entrées (copie à l'écriture).
  if (g.delayedTriggers?.some((d) => d.sourceId === card.instanceId && !d.lostSource)) {
    const lostSource = { cardId: card.cardId, faceIndex: card.faceIndex, ownerId: card.ownerId, controllerId: card.controllerId, isToken: card.isToken };
    g.delayedTriggers = g.delayedTriggers.map((d) => (d.sourceId === card.instanceId && !d.lostSource ? { ...d, lostSource } : d));
  }
  delete g.cards[card.instanceId];
}


function noterExil(g: GameState, mv: number): void {
  for (const id of g.turnOrder.flatMap((p) => g.players[p]!.zones.battlefield)) {
    const porteur = g.cards[id]!;
    if (staticsOfKind(g, porteur, "noteExiledMv").length === 0) continue;
    const note = porteur.notedMv;
    editCardOf(g, porteur).notedMv = { turn: g.turn.number, max: Math.max(mv, note?.turn === g.turn.number ? note.max : 0) };
  }
}

/** Zack Fair : les permanents attachés à celui qui part (dernière information connue). */
function attachesDe(g: GameState, card: CardInstance): { attaches?: CardInstanceId[] } {
  const liste = (g.players[card.controllerId]?.zones.battlefield ?? []).filter((id) => g.cards[id]?.attachedTo === card.instanceId);
  return liste.length > 0 ? { attaches: liste } : {};
}

/** 708.2a : les données d'un permanent face cachée tel qu'il était (ni nom, ni coût, ni texte), pour les capacités qui regardent en arrière (603.10a). */
function donneesFaceCachee(g: GameState, card: CardInstance): string {
  const typeLine = currentTypeLine(g, card);
  const { power, toughness } = card.faceDownAs ?? {};
  const id = `cachee:${typeLine}:${power ?? 2}/${toughness ?? 2}`;
  g.cardData[id] ??= { id, oracleId: id, commanderLegality: "legal", set: "", collectorNumber: "", name: "Permanent face cachée", manaCost: "", manaValue: 0, colors: [], colorIdentity: [], typeLine, oracleText: "", keywords: [], power: String(power ?? 2), toughness: String(toughness ?? 2) };
  return id;
}

/** « Counters remain on ~ as it moves to any zone other than a player's hand or library » : la capacité vaut depuis toutes les zones (113.6). */
function gardeSesMarqueurs(g: GameState, card: CardInstance): boolean {
  if (card.faceDown || !Object.values(card.counters).some((n) => n > 0)) return false;
  const statiques = card.zone === "battlefield" ? staticsOf(g, card) : staticsOfData(g.cardData[card.cardId], card.faceIndex);
  return statiques.some((s) => s.kind === "gardeSesMarqueurs");
}

export function moveCardTo(
  g: GameState,
  cardId: CardInstanceId,
  to: Zone,
  position: "top" | "bottom" | number,
  options: { /** Recyclée (702.29a) : le remplacement d'Abandoned Sarcophagus ne s'applique pas. */ recyclee?: true; /** Desertion : le sort contrecarré arrive sans avoir été lancé avec succès (608.3, 400.7). */ contrecarre?: true; controllerId?: PlayerId | undefined; tapped?: boolean | undefined; faceDown?: boolean | undefined; /** « They're 2/2 Cyberman artifact creatures » : ses caractéristiques face cachée (708.2a). */ faceDownAs?: FaceDownAs | undefined; untapChoice?: boolean | undefined; copyDataId?: string | undefined; /** Capacités déclenchées données en arrivant (évocation) : couche 6, 613.1f. */ grantAbilities?: string[] | undefined } = {},
): CardInstance {
  // 712.21c, 730.3c : l'effet qui a fait partir un permanent fusionné retrouve toutes ses cartes : elles font le même déplacement.
  const scission = V.scissions?.get(cardId);
  if (scission && g.cards[cardId]?.zone === scission.zone && to !== scission.zone) {
    V.scissions!.delete(cardId);
    const premiere = moveCardTo(g, cardId, to, position, options);
    for (const id of scission.autres) {
      if (g.cards[id]?.zone !== scission.zone) continue;
      const autre = moveCardTo(g, id, to, position, { controllerId: options.controllerId, tapped: options.tapped });
      if (autre.zone === to) log(g, null, `${cardName(g, autre)}, l'autre carte du permanent fusionné, va aussi ${zoneTo(to)}.`);
    }
    return g.cards[premiere.instanceId] ?? premiere;
  }
  const card = getCardToEdit(g, cardId);
  const from = card.zone;
  // 400.4a : une carte d'éphémère ou de rituel qui arriverait sur le champ de bataille depuis une autre zone que la pile reste où elle est.
  // Sauf face cachée (manifester, manifester la terreur, masquer…) : elle entre comme une créature 2/2 (701.40a, 701.58a, 708.2a) ;
  // seule la retourner face visible est impossible (701.40g, 701.58g).
  if (to === "battlefield" && from !== "stack" && from !== "battlefield" && !card.isToken && !card.faceDown && !options.faceDown && !card.originalCardId && !card.ability) {
    const data = g.cardData[card.cardId];
    const lines = data ? (data.faces?.length ? data.faces.map((f) => f.typeLine) : [data.typeLine]) : [];
    if (lines.length > 0 && lines.every((t) => RE_EPHEMERE_RITUEL.test(t ?? "") && !RE_TYPE_PERMANENT.test(t ?? ""))) {
      log(g, null, `${cardName(g, card)} n'est pas une carte de permanent : elle reste dans sa zone (400.4a).`);
      return card;
    }
  }
  // Grafdigger's Cage, Weathered Runestone, Soulless Jailer : la carte reste dans son cimetière ou sa bibliothèque.
  if (to === "battlefield" && (from === "graveyard" || from === "library") && !card.isToken && cantEnterFrom(g, card, from)) {
    log(g, null, `${cardName(g, card)} ne peut pas arriver sur le champ de bataille depuis ${from === "graveyard" ? "le cimetière" : "la bibliothèque"} : elle reste où elle est.`);
    return card;
  }
  // The Mimeoplasm (614.1c, 614.12) : « As ~ enters, you may exile two creature cards from graveyards… », quelle que soit la façon dont il arrive.
  if (to === "battlefield" && from !== "battlefield" && !card.faceDown && !options.faceDown && !options.copyDataId) {
    const copyId = graveyardPairEntry(g, card);
    if (copyId) options = { ...options, copyDataId: copyId };
  }
  // The Master, Multiplied : une capacité déclenchée de son contrôleur ne peut pas exiler un de ses jetons de créature.
  if (from === "battlefield" && to === "exile" && tokenShielded(g, card)) return card;
  // Don't Blink : « Until end of turn, if one or more creatures would enter from exile or after being cast from exile, their owners shuffle
  // them into their libraries instead » (remplacement, 614.1a).
  if (to === "battlefield" && g.enterFromExileShuffle === g.turn.number && (from === "exile" || (from === "stack" && card.castFromExile)) && !card.isToken) {
    const data = g.cardData[card.cardId];
    const typeLine = from === "stack" ? currentTypeLine(g, card) : (data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "");
    if (/\bCreature\b/.test(typeLine)) {
      const owner = g.players[card.ownerId]!;
      const name = cardName(g, card);
      const moved = moveCardTo(g, cardId, "library", "top");
      shuffleLibrary(g, owner);
      log(g, null, `${name} n'arrive pas sur le champ de bataille : ${owner.name} la mélange dans sa bibliothèque.`);
      return moved;
    }
  }
  // Containment Priest, Hallowed Moonlight, Primeval Spawn : « would enter and it wasn't cast, exile it instead » (614.1a, 614.12 : ce qu'il serait une fois arrivé).
  if (to === "battlefield" && from !== "battlefield" && !card.ability) {
    const lance = from === "stack" && !card.spellCopy;
    const data = g.cardData[options.copyDataId ?? card.cardId];
    const typeLine = from === "stack" ? currentTypeLine(g, card) : (data?.faces?.[options.copyDataId ? 0 : card.faceIndex]?.typeLine ?? data?.typeLine ?? "");
    const soi = !card.faceDown && !options.faceDown && staticsOfData(g.cardData[card.cardId], card.faceIndex).some((s) => s.kind === "arriveeExilee" && s.soi) && (!lance || (card.manaSpentCast ?? "").length === 0);
    const banni = lance || !(card.faceDown || options.faceDown || /\bCreature\b/.test(typeLine)) ? undefined : statiquesActifs(g, undefined, "arriveeExilee").find((a) => !a.s.soi && !arriveEnsemble(g, a.source.instanceId) && (a.s.jetons || !card.isToken));
    if (soi || banni) {
      const nom = cardName(g, card);
      const exilee = moveCardTo(g, cardId, "exile", "top");
      log(g, null, `${nom} est exilé(e) au lieu d'arriver sur le champ de bataille${banni ? ` (${banni.nom})` : ""}.`);
      return exilee;
    }
  }
  // 107.3m : le X choisi pour le sort, que ses capacités d'arrivée reprennent (celui du permanent vaut 0).
  const castFromHand = from === "stack" && !!card.castFromHand;
  const deBibliotheque = from === "library" || (from === "stack" && !!card.castFromLibrary);
  const spellX = from === "stack" ? card.xValue : undefined;
  // « … this way » : les déplacements de l'effet en cours de résolution (zone voulue, type juste avant).
  if (V.moveJournal && from !== to) V.moveJournal.push({ cardId, from, to, controllerId: card.controllerId, ...(card.isToken ? { token: true } : {}), typeLine: card.faceDown ? "" : currentTypeLine(g, card), colors: colorsOf(g, card), info: objectInfo(g, card) });
  // 608.2h : « copy that spell » a lieu même si le sort a quitté la pile entre-temps : les capacités qui en parlent gardent ce qu'il était.
  if (from === "stack" && to !== "stack" && !card.ability) {
    for (const id of g.stack) {
      const ab = g.cards[id]?.ability;
      if (ab && !ab.sortParti && (ab.eventCardId === cardId || ab.sourceId === cardId) && /\bcop(?:y|ies)\b|^(?:Storm|Casualty|Conspire|Replicate|Demonstrate)$/i.test(ab.grantedText ?? ab.text)) editCard(g, id).ability = { ...ab, sortParti: structuredClone(card) };
    }
  }
  // 608.2h : la capacité réflexe qui parle de l'Armée amassée garde ce qu'elle était en quittant le champ de bataille (Grishnákh, Foray of Orcs).
  if (from === "battlefield" && to !== "battlefield") {
    for (const id of g.stack) {
      const ab = g.cards[id]?.ability;
      if (ab?.reprise?.amassed === cardId && !ab.reprise.armee) editCard(g, id).ability = { ...ab, reprise: { ...ab.reprise, armee: objectInfo(g, card) } };
    }
  }
  // Prototype (702.160c), raccord : hors de la pile et du champ de bataille, la carte retrouve ses caractéristiques normales.
  if (card.originalCardId && (from === "stack" || from === "battlefield") && to !== "battlefield") {
    card.cardId = card.originalCardId;
    delete card.originalCardId;
    delete card.bestowed;
  }
  // Rétrospective, perturbation (702.34a, 702.146a) : un sort lancé depuis le cimetière qui quitterait la pile est exilé à la place.
  // The Eighth Doctor : « If this permanent would leave the battlefield… » ne vaut que pour le permanent que devient le sort.
  if (from === "stack" && to !== "battlefield") { delete card.exileIfLeavesBattlefield; delete card.graveyardGift; }
  if (from === "stack" && card.exileIfLeaves && to === "graveyard") {
    log(g, null, `${cardName(g, card)} est exilé(e) à la place.`);
    to = "exile";
  }
  // Unearth (702.84a) : un permanent revenu ainsi qui quitterait le champ de bataille est exilé à la place.
  if (from === "battlefield" && (card.exileIfLeavesBattlefield || card.exilSiPartAuTour === g.turn.number) && to !== "exile" && to !== "battlefield") {
    log(g, null, `${cardName(g, card)} est exilé(e) à la place.`);
    to = "exile";
  }
  // Remplacements d'une mise au cimetière (614.1a, 614.6), dans la file 616.1 (le contrôleur de l'objet, ou son propriétaire, choisit l'ordre) :
  // Benevolent Geist, marqueur de finalité, statiques `graveyardReplace` (Possessed Skaab, Vren, Rest in Peace, Darksteel Colossus, Kumano)
  // et effets « this turn » (Malicious Eclipse).
  let shuffleAfter = false;
  const exileCounters: string[] = [];
  /** 607.2a : la carte exilée par le remplacement d'un permanent est liée à lui (« cards exiled with ~ » : The Darkness Crystal, Valgavoth). */
  let exileLinkTo: CardInstanceId | undefined;
  const suites: { source: CardInstance; effets: Effect[]; /** 608.2h : « equal to that creature's power », telle qu'elle était. */ stats?: { power: number; toughness: number } }[] = [];
  if (to === "graveyard" && !card.ability && !card.spellCopy) {
    type GyEvent = { to: Zone; position: "top" | "bottom" | number; shuffle?: boolean };
    const reps: Replacement<GyEvent>[] = [];
    const destLabel: Record<GraveyardReplace["to"], string> = { exile: "exilé(e) à la place", libraryTop: "mis(e) sur la bibliothèque de son propriétaire à la place", libraryBottom: "mis(e) sous la bibliothèque de son propriétaire à la place", libraryShuffle: "mélangé(e) dans la bibliothèque de son propriétaire à la place", hand: "renvoyé(e) dans la main de son propriétaire à la place" };
    const destEvent = (t: GraveyardReplace["to"]): GyEvent => (t === "exile" || t === "hand" ? { to: t, position: "top" } : { to: "library", position: t === "libraryBottom" ? "bottom" : "top", ...(t === "libraryShuffle" ? { shuffle: true } : {}) });
    const push = (id: string, label: string, t: GraveyardReplace["to"], self: boolean, counter?: string, holder?: CardInstance, gainLife?: number, then?: Effect[]) =>
      reps.push({ id, label, ...(self ? { self: true } : {}), applies: (e) => e.to === "graveyard", apply: () => destEvent(t), commit: () => {
        log(g, null, `${cardName(g, card)} est ${destLabel[t]}${counter ? ` avec un marqueur ${counterLabel(counter)}` : ""}.`);
        // Dauthi Voidwalker : « instead exile it with a void counter on it » (le marqueur est posé sur la carte une fois en exil).
        if (counter) exileCounters.push(counter);
        if (holder && t === "exile") exileLinkTo = holder.instanceId;
        // The Darkness Crystal : « instead exile it and you gain 2 life ».
        if (holder && gainLife) changeLife(g, holder.controllerId, gainLife);
        // Kalitas, Ravenous Slime, Ugin's Nexus : le reste du remplacement, une fois la carte déplacée.
        if (holder && then) suites.push({ source: { ...holder }, effets: then, ...(from === "battlefield" && isCreature(g, card) ? { stats: creatureStats(g, card) } : {}) });
      } });
    const own = from === "battlefield" ? staticsOf(g, card) : staticsOfData(g.cardData[card.cardId], card.faceIndex);
    if (from === "stack" && card.dessousSiCimetiere) push("dessous-à-la-place", `${cardName(g, card)} : sous la bibliothèque de son propriétaire à la place`, "libraryBottom", false);
    if (!card.isToken && own.some((s) => s.kind === "exileInsteadOfGraveyard")) push("exil-à-la-place", `${cardName(g, card)} : exilé(e) à la place`, "exile", true);
    // « If that creature would die this turn, exile it instead » (Puncturing Blow, Anger of the Gods : 614.1a, dans la file 616.1).
    if (from === "battlefield" && card.exileIfDiesTurn === g.turn.number && !card.faceDown && isCreature(g, card)) push("exil-si-meurt", `${cardName(g, card)} : exilé(e) s'il meurt ce tour`, "exile", false);
    if (from === "battlefield" && (card.counters[FINALITY] ?? 0) > 0) {
      reps.push({ id: "finalité", label: "Marqueur de finalité", self: true, applies: (e) => e.to === "graveyard", apply: () => ({ to: "exile", position: "top" }), commit: () => log(g, null, `${cardName(g, card)} est exilé à la place (marqueur de finalité).`) });
    }
    const typeLine = from === "battlefield" ? currentTypeLine(g, card) : (g.cardData[card.cardId]?.faces?.[card.faceIndex]?.typeLine ?? g.cardData[card.cardId]?.typeLine ?? "");
    const fits = (rep: GraveyardReplace, ctrl: PlayerId, holder: CardInstance | undefined): boolean => correspond(rep, ctrl, holder) || (!!rep.ou && correspond(rep.ou, ctrl, holder));
    const correspond = (rep: GraveyardReplace, ctrl: PlayerId, holder: CardInstance | undefined): boolean => {
      if (rep.horsChamp && from === "battlefield") return false;
      if (rep.damagedBy === "tesSources" && !card.blesseePar?.includes(ctrl)) return false;
      if (!rep.anywhere && from !== "battlefield") return false;
      if (rep.dies && (from !== "battlefield" || card.faceDown || !isCreature(g, card))) return false;
      if (rep.self) return !!holder && holder.instanceId === card.instanceId;
      if (rep.groupe && !(from === "battlefield" && holder && matchesFilter(g, card, rep.groupe, holder))) return false;
      if (rep.filter && (from !== "battlefield" || !matchesPermanent(g, card, rep.filter, ctrl))) return false;
      if (rep.cards) {
        if (card.isToken && !rep.cards.tokens) return false;
        if (rep.cards.nonRecyclee && (options.recyclee || !aLeRecyclage(g, card))) return false;
        if (rep.cards.types && !rep.cards.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(typeLine))) return false;
        if (rep.cards.owner === "you" && card.ownerId !== ctrl) return false;
        if (rep.cards.owner === "enchanted" && holder?.attachedPlayer !== card.ownerId) return false;
        if (rep.cards.owner === "opponents" && (card.ownerId === ctrl || areTeammates(g, card.ownerId, ctrl))) return false;
        // Valgavoth : un permanent ou un sort que contrôlait le contrôleur de l'effet n'est pas concerné (les autres zones n'ont pas de contrôleur).
        if (rep.cards.notControlled && (from === "battlefield" || from === "stack") && card.controllerId === ctrl) return false;
      }
      if (rep.damagedBy === "self" && (!holder || !card.damagedBy?.includes(holder.instanceId))) return false;
      if (rep.damagedBy === "attached" && (!holder?.attachedTo || !card.damagedBy?.includes(holder.attachedTo))) return false;
      return true;
    };
    /** « you may put it … instead » : le contrôleur de la carte décide (614.1a). */
    const veutRemplacer = (rep: GraveyardReplace): boolean =>
      askReplacementChoice(card.controllerId, `${cardName(g, card)} : ${destLabel[rep.to]} du cimetière ?`, [{ id: "yes", label: "Oui" }, { id: "no", label: "Non, au cimetière" }], card.isToken ? "no" : "yes") === "yes";
    // Remplacement de soi-même (616.1a), imprimé sur la carte qui bouge (de n'importe quelle zone avec « from anywhere »).
    own.forEach((s, i) => {
      if (s.kind === "graveyardReplace" && s.rep.self && fits(s.rep, card.controllerId, card) && (!s.rep.facultatif || veutRemplacer(s.rep))) push(`soi:${i}`, `${cardName(g, card)} : ${destLabel[s.rep.to]}`, s.rep.to, true, undefined, s.rep.then ? card : undefined, undefined, s.rep.then);
    });
    // 614.6, 603.10a : un permanent parti dans le même événement (balayage, blessures simultanées) remplace encore le départ des autres.
    const porteurs = g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield.map((cid) => g.cards[cid]!)).map((carte) => ({ carte, statiques: staticsOf(g, carte) }));
    for (const { carte: holder, statiques } of from === "battlefield" ? [...porteurs, ...partisEnsemble(g)] : porteurs) {
      statiques.forEach((s, i) => {
        if (s.kind === "graveyardReplace" && !s.rep.self && fits(s.rep, holder.controllerId, holder) && (!s.rep.facultatif || veutRemplacer(s.rep))) {
          push(`${holder.instanceId}:${i}`, `${cardName(g, holder)} : ${destLabel[s.rep.to]}${s.rep.counter ? ` avec un marqueur ${counterLabel(s.rep.counter)}` : ""}${s.rep.gainLife ? ` et ${g.players[holder.controllerId]?.name ?? "son contrôleur"} gagne ${s.rep.gainLife} PV` : ""}`, s.rep.to, false, s.rep.counter, holder, s.rep.gainLife, s.rep.then);
          // Valentin : « When you do, … » (603.12) : la capacité réflexe de ce permanent, si ce remplacement s'applique.
          if (s.rep.to === "exile") {
            const last = reps.at(-1)!;
            const commit = last.commit;
            last.commit = (before) => {
              commit?.call(last, before);
              emit(g, { type: "replacedExile", sourceId: holder.instanceId, cardId: card.instanceId });
            };
          }
        }
      });
    }
    (g.graveyardReplaces ?? []).forEach((r, i) => {
      if (fits(r.rep, r.controllerId, undefined)) push(`tour:${i}`, `${r.sourceName} : ${destLabel[r.rep.to]}`, r.rep.to, false);
    });
    if (reps.length > 0) {
      const chooserId = from === "battlefield" ? card.controllerId : card.ownerId;
      const out = resolveReplacements<GyEvent>({ to, position }, reps, { chooser: { playerId: chooserId, what: `${cardName(g, card)} irait au cimetière` } }).event;
      to = out.to;
      position = out.position;
      shuffleAfter = !!out.shuffle;
    }
  }
  // « You may have ~ enter as a copy of … » (614.1c, 707.9) pour une arrivée sans lancer ; le sort qui se résout a déjà posé la question.
  let selfCopy: EnterAsCopy | undefined;
  if (to === "battlefield" && from !== "battlefield" && from !== "stack" && !card.ability && !card.faceDown && !options.faceDown && !options.copyDataId) {
    const r = selfCopyEntry(g, card, options.controllerId ?? card.controllerId);
    if (r) {
      options = { ...options, copyDataId: r.copyDataId, ...(r.asCopy.tapped ? { tapped: true } : {}) };
      selfCopy = r.asCopy;
    }
  }
  // Dévorer (702.82a) pour une arrivée sans lancer (réanimé, clignoté) : le joueur choisit, créature par créature, celles qu'il sacrifie ;
  // le sort qui se résout a déjà posé la question (`DEVOUR_CHOICE`).
  if (to === "battlefield" && from !== "battlefield" && from !== "stack" && !card.ability && !card.faceDown && !options.faceDown) {
    const devour = devourCount(g.cardData[options.copyDataId ?? card.cardId], options.copyDataId ? 0 : card.faceIndex);
    const who = options.controllerId ?? card.controllerId;
    if (devour !== 0) {
      const qualite = devourQualite(g.cardData[options.copyDataId ?? card.cardId], options.copyDataId ? 0 : card.faceIndex);
      const mange = new RegExp(`\\b${qualite}\\b`, "i");
      const fodder = Object.values(g.cards).filter((c) => c.zone === "battlefield" && c.controllerId === who && c.instanceId !== card.instanceId && (qualite === "Creature" ? isCreature(g, c) : mange.test(currentTypeLine(g, c))));
      const chosen = fodder.filter((c) => askReplacementChoice(who, `${cardName(g, card)} (dévorer) : sacrifier ${cardName(g, c)} en arrivant ?`, [{ id: "yes", label: "Sacrifier", cardId: c.instanceId }, { id: "no", label: "Garder" }], "no") === "yes");
      let eaten = 0;
      delete card.devoured;
      for (const c of chosen) {
        const line = currentTypeLine(g, c);
        sacrificePermanent(g, c);
        if (g.cards[c.instanceId]?.zone === "battlefield") continue;
        eaten++;
        (card.devoured ??= []).push(line);
      }
      if (eaten > 0) card.enterExtraCounters = [...(card.enterExtraCounters ?? []), { kind: "+1/+1", n: marqueursDevores(devour, eaten) }];
    }
  }
  // 616.1b, c : contrôleur et copie d'abord (Gather Specimens, Essence of the Wild) ; les autres remplacements d'arrivée sont lus
  // ensuite sur l'objet tel qu'il arrive (614.12 : une créature qui arrive en copie d'Essence of the Wild n'arrive pas engagée).
  if (to === "battlefield" && from !== "battlefield" && !card.ability && !options.faceDown) {
    const startData = options.copyDataId ?? card.cardId;
    const e = entryReplacement(g, card, options.controllerId ?? card.controllerId, startData, options.copyDataId ? 0 : card.faceIndex);
    if (e.controllerId !== (options.controllerId ?? card.controllerId) || e.dataId !== startData) options = { ...options, controllerId: e.controllerId, copyDataId: e.dataId === card.cardId ? undefined : e.dataId };
  }
  // Amplification, tribut : des choix faits pendant l'arrivée (614.12), que la créature soit lancée ou non.
  if (to === "battlefield" && from !== "battlefield" && !card.ability && !card.faceDown && !options.faceDown) {
    delete card.tributPaye;
    const donnees = g.cardData[options.copyDataId ?? card.cardId];
    const face = options.copyDataId ? 0 : card.faceIndex;
    const who = options.controllerId ?? card.controllerId;
    // 702.38a : révéler de sa main autant de cartes voulues qui partagent un type de créature avec elle.
    const amplification = marqueursDArrivee(donnees, face, "Amplify");
    if (amplification > 0) {
      const decrit = (d: CardData | undefined, i: number) => ({ typeLine: d?.faces?.[i]?.typeLine ?? d?.typeLine ?? "", oracleText: d?.faces?.[i]?.oracleText ?? d?.oracleText ?? "" });
      const elle = decrit(donnees, face);
      const candidates = g.players[who]!.zones.hand.map((id) => g.cards[id]!).filter((c) => c.instanceId !== card.instanceId && sharesCreatureType(elle, decrit(g.cardData[c.cardId], 0)));
      const revelees = candidates.filter((c) => askReplacementChoice(who, `${cardName(g, card)} (amplification) : révéler ${cardName(g, c)} ?`, [{ id: "yes", label: "Révéler", cardId: c.instanceId }, { id: "no", label: "Garder cachée" }], "yes", true) === "yes");
      if (revelees.length > 0) {
        announceReveal(g, who, revelees.map((c) => c.instanceId), g.turnOrder, cardName(g, card));
        log(g, who, `${g.players[who]!.name} révèle ${revelees.map((c) => cardName(g, c)).join(", ")} (${cardName(g, card)}, amplification).`);
        card.enterExtraCounters = [...(card.enterExtraCounters ?? []), { kind: "+1/+1", n: amplification * revelees.length }];
      }
    }
    // 702.104a : un adversaire choisi peut mettre N marqueurs +1/+1 de plus sur elle.
    const tribut = marqueursDArrivee(donnees, face, "Tribute");
    const adversaires = tribut > 0 ? opponentsOf(g, who) : [];
    if (adversaires.length > 0) {
      const choisi = adversaires.length === 1 ? adversaires[0]!.id : askReplacementChoice(who, `${cardName(g, card)} (tribut) : quel adversaire choisit ?`, adversaires.map((p) => ({ id: p.id, label: p.name })), adversaires[0]!.id);
      const paie = askReplacementChoice(choisi, `${cardName(g, card)} (tribut) : la faire arriver avec ${plural(tribut, "marqueur")} +1/+1 de plus ? Sinon, sa capacité se déclenche.`, [{ id: "yes", label: "Payer le tribut" }, { id: "no", label: "Ne pas payer" }], "no") === "yes";
      log(g, choisi, `${g.players[choisi]!.name} ${paie ? "paie" : "ne paie pas"} le tribut de ${cardName(g, card)}.`);
      if (paie) {
        card.tributPaye = true;
        card.enterExtraCounters = [...(card.enterExtraCounters ?? []), { kind: "+1/+1", n: tribut }];
      }
    }
  }
  // « As ~ enters, … » (614.12) : ces choix et ces actions précèdent l'arrivée.
  const formesArrivee: ((arrive: CardInstance) => void)[] = [];
  if (to === "battlefield" && from !== "battlefield" && !card.ability && !card.faceDown && !options.faceDown && !g.players[options.controllerId ?? card.controllerId]?.hasConceded) {
    for (const s of staticsOfData(g.cardData[options.copyDataId ?? card.cardId], options.copyDataId ? 0 : card.faceIndex)) {
      if (s.kind !== "enArrivant") continue;
      const suite = enArrivant(g, card, s.action, options.controllerId ?? card.controllerId, from);
      if (suite) formesArrivee.push(suite);
    }
  }
  // 800.4b : un objet qui serait mis sur le champ de bataille ou sur la pile sous le contrôle d'un joueur qui a quitté la partie
  // reste dans sa zone.
  if ((to === "battlefield" || to === "stack") && from !== to && !card.ability && g.players[options.controllerId ?? card.controllerId]?.hasConceded) {
    log(g, null, `${cardName(g, card)} reste ${zoneTo(from)} : ${g.players[options.controllerId ?? card.controllerId]!.name} a quitté la partie (800.4b).`);
    return card;
  }
  // Mox Diamond, Lake of the Dead (614.12) : « If this would enter, … instead » : le coût remplace l'arrivée, sinon la carte va au cimetière.
  if (to === "battlefield" && from !== "battlefield" && !card.ability) {
    const instead = entersInstead(g.cardData[options.copyDataId ?? card.cardId], options.copyDataId ? 0 : card.faceIndex);
    if (instead && !paidEntersInstead(g, card, instead, options.controllerId ?? card.controllerId)) to = "graveyard";
  }
  // Règle 903.9b : un commandant qui irait en main ou en bibliothèque (de n'importe où) peut aller en zone de commandement à la place.
  // C'est un remplacement : le propriétaire choisit avant le déplacement, la carte n'arrive jamais en main (pas de déclencheur d'arrivée en main).
  // Command Beacon le prend en main depuis la zone de commandement : y rester annulerait seulement l'effet qu'il a choisi, la question n'est pas posée.
  // 903.9c : pour un permanent fusionné, seule la carte qui est le commandant y va, les autres suivent le déplacement prévu (`splitMerged`).
  const destination = { to, position };
  if (card.isCommander && (!card.merged || card.merged.some((m) => m.self && m.isCommander)) && !card.ability && !card.isToken && from !== to && !(from === "command" && to === "hand") && (to === "hand" || to === "library") && !g.players[card.ownerId]!.hasConceded) {
    const answer = askReplacementChoice(
      card.ownerId,
      `${cardName(g, card)} irait ${zoneTo(to)} : zone de commandement à la place ?`,
      [
        { id: "command", label: "Zone de commandement" },
        { id: "stay", label: to === "hand" ? "En main" : "En bibliothèque" },
      ],
      "command",
    );
    if (answer === "command") {
      log(g, card.ownerId, `${g.players[card.ownerId]!.name} met ${cardName(g, card)} dans la zone de commandement à la place.`);
      to = "command";
      position = "top";
    }
  }
  if (from === "battlefield" && to !== "battlefield" && !card.ability) noterDepart(g, card, staticsOf(g, card).filter((s) => s.kind === "graveyardReplace" && !s.rep.self));
  if (from === "battlefield" && to !== "battlefield" && !card.isToken) perimerLiensDExil(g, card.instanceId);
  // Ses valeurs copiables au moment où il part (une copie reste une copie : Ratadrabik).
  const lastDataId = card.cardId;
  /** Sa ligne de type au départ (« noncreature permanents are returned to hand », 603.10a). */
  const typeAvant = from === "battlefield" && to === "hand" ? currentTypeLine(g, card) : "";
  // Les capacités déclenchées qu'il avait gagnées, vues avant que les effets ne le quittent (dernière information connue).
  const grantedTexts = from === "battlefield" ? grantedAbilityTexts(g, card) : [];
  // 608.2h / 113.7a : ses caractéristiques au moment où il part, pour les capacités dont il est la source et qui restent sur la pile.
  if (from === "battlefield" && to !== "battlefield" && !card.ability) {
    const motsCles = motsClesDeBlessures(g, card);
    card.lastKnown = { moves: card.moves ?? 0, typeLine: currentTypeLine(g, card), colors: colorsOf(g, card), counters: { ...card.counters }, controllerId: card.controllerId, tapped: card.tapped, ...(card.damage ? { blessures: card.damage } : {}), ...(card.blessuresRecues?.turn === g.turn.number ? { blessuresRecues: card.blessuresRecues.par } : {}), ...(motsCles.length > 0 ? { motsCles } : {}), ...(card.attachedTo ? { attachedTo: card.attachedTo } : {}), ...(card.timesMutated ? { mutations: card.timesMutated } : {}), ...attachesDe(g, card), ...(!card.faceDown && (card.copyBaseId || card.faceIndex) ? { copie: { ...copiable(g, card) } } : {}), ...(isCreature(g, card) ? { stats: creatureStats(g, card), typesCreature: typesDeCreature(g, card) } : {}) };
  }
  // 608.2i / 702.171c : une créature qui a sellé une monture ce tour reste connue d'elle après son départ (Calamity, Galloping Inferno).
  if (from === "battlefield" && to !== "battlefield") {
    for (const id of g.players[card.controllerId]?.zones.battlefield ?? []) {
      if (!g.cards[id]?.saddledBy?.includes(card.instanceId)) continue;
      const mount = editCard(g, id);
      mount.saddledBy = mount.saddledBy!.filter((x) => x !== card.instanceId);
      const values = copiable(g, card);
      mount.saddledGone = [...(mount.saddledGone ?? []), { id: `parti:${card.instanceId}:${card.moves ?? 0}`, ...values, name: cardName(g, card), typeLine: card.lastKnown?.typeLine ?? currentTypeLine(g, card) }];
    }
  }
  if (from !== to && !card.ability) card.moves = (card.moves ?? 0) + 1;
  // Une copie (Clone, Sakashima) redevient elle-même hors du champ de bataille.
  if (card.copyBaseId) {
    card.cardId = card.copyBaseId;
    delete card.copyBaseId;
  }
  // 709.5c : hors du champ de bataille, une Salle retrouve ses deux moitiés et perd ses désignations.
  if (to !== "battlefield") {
    const salle = g.cardData[card.cardId]?.salle;
    if (salle) card.cardId = salle;
    delete card.unlocked;
  }
  // Skullbriar (122.2) : la carte garde tous ses marqueurs si elle a cette capacité dans la zone qu'elle quitte ; ils ne sont pas « mis » de nouveau.
  const marqueursGardes = to !== "hand" && to !== "library" && !card.ability && gardeSesMarqueurs(g, card) ? { ...card.counters } : undefined;
  // Une ancienne copie de Skullbriar n'a plus cette capacité au cimetière : ses marqueurs disparaissent quand elle en part.
  if (!marqueursGardes && (from === "graveyard" || from === "command") && to !== from && !card.isToken) card.counters = {};
  const wasPublic = isVisibleToAll(card);
  removeFromZone(g, card);
  if (from === "exile") {
    delete card.exiledUntilMonarch;
    delete card.exiledUntilLeaves;
    delete card.exiledUntilLeavesFrom;
  }
  // Une capacité qui quitte la pile (résolue, contrée, retirée) disparaît.
  if (card.ability) {
    delete g.cards[card.instanceId];
    return card;
  }
  // Une copie de sort qui quitte la pile sans arriver sur le champ de bataille cesse d'exister (règle 707.10a).
  if (card.spellCopy && from === "stack") {
    delete card.spellCopy;
    delete card.newTargets;
    delete card.retargetSaufNom;
    if (to !== "battlefield") {
      ceaseToExist(g, card);
      return card;
    }
  }
  // Un permanent hors phase reste sur le champ de bataille (702.26d) ; s'il en part quand même (son propriétaire quitte la
  // partie, 800.4a), il devient un objet neuf (400.7) : plus d'attachement, et ce qui lui était attaché s'en détache (#504).
  // Ce qui était hors phase avec lui sans être à son propriétaire reviendra seul à la prochaine mise en phase (502.1).
  if (from === "phasedOut" && to !== "battlefield" && to !== "phasedOut") {
    delete card.attachedTo;
    delete card.attachedPlayer;
    delete card.phasedOutIndirectly;
    delete card.phasedUntil;
    card.tapped = false;
    card.counters = {};
    for (let other of Object.values(g.cards)) {
      if (other.attachedTo !== card.instanceId) continue;
      other = editCardOf(g, other);
      delete other.attachedTo;
      delete other.phasedOutIndirectly;
    }
    // Un jeton qui quitte le champ de bataille cesse d'exister (111.7).
    if (card.isToken) {
      ceaseToExist(g, card);
      return card;
    }
  }
  const enCombat = { attaque: from === "battlefield" && g.combat?.attackers?.[card.instanceId] !== undefined, bloque: from === "battlefield" && g.combat?.blockers?.[card.instanceId] !== undefined };
  // « Meurt » : une créature va du champ de bataille au cimetière (règle 700.4).
  const dies =
    from === "battlefield" && to === "graveyard" && isCreature(g, card)
      ? ({
          type: "dies",
          cardId: card.instanceId,
          controllerId: card.controllerId,
          ...(card.faceDown ? { faceDown: true as const } : {}),
          // 708.2a : face cachée, elle n'avait ni nom, ni sous-type, ni capacité imprimée.
          dataId: card.faceDown ? donneesFaceCachee(g, card) : lastDataId,
          faceIndex: card.faceIndex,
          isToken: card.isToken,
          ...(g.combat?.attackers?.[card.instanceId] !== undefined ? { attacking: true } : {}),
          ...(g.combat?.blockers?.[card.instanceId] !== undefined ? { blocking: true } : {}),
          ...(goadersOf(g, card).length > 0 ? { provoquee: true as const } : {}),
          ...(seulAuCombat(g, card.instanceId) ? { seulAuCombat: true as const } : {}),
          ...(V.sacrifie === card.instanceId ? { sacrifie: true } : {}),
          ...(isModified(g, card) ? { modified: true } : {}),
          ...(grantedTexts.length > 0 ? { granted: grantedTexts } : {}),
          ...(card.damagedBy?.length ? { damagedBy: [...card.damagedBy] } : {}),
          ...(card.sourcesDeBlessures?.length ? { sourcesDeBlessures: [...card.sourcesDeBlessures] } : {}),
          ...(Object.values(card.counters).some((n) => n > 0) ? { counters: { ...card.counters } } : {}),
          ...auraControllersOf(g, card),
          stats: { ...creatureStats(g, card), typesCreature: typesDeCreature(g, card) },
          keywords: COMBAT_KEYWORDS.filter((k) => hasKeyword(g, card, k)).map((k) => k.toLowerCase()),
          subtypes: (currentTypeLine(g, card).split("—")[1] ?? "").trim().split(/\s+/).filter(Boolean),
        } as const)
      : null;
  // Sous-types de la créature qui meurt (dernière information connue) : « Zubera that died this turn ».
  const diedSubtypes = dies ? (currentTypeLine(g, card).split("—")[1] ?? "").trim().split(/\s+/).filter(Boolean) : [];
  // Dernière information connue d'une créature qui quitte le champ de bataille (Captain Marvel : « gain life equal to its power »).
  const leavingStats = from === "battlefield" && isCreature(g, card) ? { ...creatureStats(g, card), typesCreature: typesDeCreature(g, card) } : undefined;
  const motsClesEnPartant = dies ? dies.keywords : leavingStats ? COMBAT_KEYWORDS.filter((k) => hasKeyword(g, card, k)).map((k) => k.toLowerCase()) : undefined;
  const modifieeEnPartant = dies ? !!dies.modified : !!leavingStats && isModified(g, card);
  // Teysa Karlov qui part en même temps que d'autres créatures voit encore ces morts (603.10a) : ses statiques tels qu'ils étaient.
  const dyingDoublers = from === "battlefield" && !card.faceDown ? staticsOf(g, card).filter((st) => st.kind === "triggerDoubler" && st.dying).length : 0;
  const empecheLesMorts = from === "battlefield" && !card.faceDown && staticsOf(g, card).some((st) => st.kind === "declencheursMuets" && !!st.morts);
  const splitting = from === "battlefield" && to !== "battlefield" && to !== "phasedOut" && card.merged ? card.merged.length : 0;
  if (splitting) {
    const self = card.merged!.find((m) => m.self);
    if (self && /^(mut|meld):/.test(card.cardId)) {
      card.cardId = self.cardId;
      card.faceIndex = self.faceIndex;
    }
  }

  // 122.2 : les marqueurs (fetch, glace…) disparaissent quand la carte quitte l'exil, avant ceux qu'elle reçoit en arrivant.
  if (from === "exile" && to !== "exile") {
    const time = card.counters["time"];
    card.counters = marqueursGardes ?? (time === undefined ? {} : { time });
  }

  if (to === "battlefield" && from !== "battlefield") {
    // Face cachée dès l'arrivée (708.2, 701.40a) : une carte manifestée n'a aucun texte, donc aucun « enters with … counters »
    // (Arixmethes manifesté par Zimone n'a pas de marqueur sommeil), et une carte d'exil face cachée qui arrive face visible les reçoit.
    card.faceDown = options.faceDown ?? false;
    if (options.copyDataId && g.cardData[options.copyDataId]) {
      card.copyBaseId = card.cardId;
      card.cardId = options.copyDataId;
      card.faceIndex = 0;
      // Cursed Mirror : la copie dure jusqu'à la fin du tour (redevient elle-même au nettoyage).
      if (selfCopy?.untilEndOfTurn) card.tempCopyRevert ??= card.copyBaseId;
      if (selfCopy?.jusquaFaceCachee) card.copieJusquaFaceCachee = { copie: card.cardId, revert: card.copyBaseId };
    }
    card.summoningSick = true;
    card.enteredTurn = g.turn.number;
    card.enteredUnder = card.controllerId;
    const enteringData = g.cardData[card.cardId];
    const enteringPlayer = g.players[card.controllerId];
    if (enteringPlayer && !card.faceDown && /\bLand\b/.test(enteringData?.typeLine ?? "")) {
      const n = enteringPlayer.landsEnteredThisTurn?.turn === g.turn.number ? enteringPlayer.landsEnteredThisTurn.count : 0;
      enteringPlayer.landsEnteredThisTurn = { turn: g.turn.number, count: n + 1 };
    }
    if (enteringPlayer && (card.faceDown || /\bCreature\b/.test(enteringData?.typeLine ?? ""))) {
      const n = enteringPlayer.creaturesEnteredThisTurn?.turn === g.turn.number ? enteringPlayer.creaturesEnteredThisTurn.count : 0;
      enteringPlayer.creaturesEnteredThisTurn = { turn: g.turn.number, count: n + 1 };
    }
    card.echoDue = true;
    delete card.powerUpUsed;
    for (const text of options.grantAbilities ?? []) addContinuousEffect(g, { layer: 6, duration: { type: "endOfTurn" }, affected: [card.instanceId], mod: { kind: "ability", text } });
    // Jour et nuit (702.145) : un permanent « daybound » fait commencer le jour ; la nuit, il arrive transformé.
    if (!card.faceDown && card.faceIndex === 0 && dayNightBound(g, card) === "day") {
      if (!g.dayNight) setDayNight(g, "day");
      else if (g.dayNight === "night" && (g.cardData[card.cardId]?.faces?.length ?? 0) === 2) card.faceIndex = 1;
    }
    // Un planeswalker arrive avec ses marqueurs de loyauté.
    const data = g.cardData[card.cardId];
    const loyalty = card.startingLoyalty ?? parseInt(data?.faces?.[card.faceIndex]?.loyalty ?? data?.loyalty ?? "", 10);
    delete card.startingLoyalty;
    if (!card.faceDown && Number.isFinite(loyalty) && /\bPlaneswalker\b/.test(currentTypeLine(g, card))) {
      // 122.6 / 614.1c : les marqueurs de l'arrivée sont mis par son contrôleur (Doubling Season, Vorinclex, Monstrous Raider).
      if (loyalty > 0 && !countersForbiddenOn(g, card)) {
        delete card.counters["loyalty"];
        marqueursArrivee(g, card, "loyalty", loyalty);
      } else card.counters["loyalty"] = loyalty;
      card.hasLoyalty = true;
    }
    // 614.1c : marqueurs en plus à l'arrivée, donnés par l'effet qui fait arriver la carte (Semester's End, Spark Double) ou par un statique (Oath of Gideon).
    const extra = [...(card.enterExtraCounters ?? []).filter((e) => !e.ifType || new RegExp(`\\b${e.ifType}\\b`, "i").test(currentTypeLine(g, card))).map((e) => ({ counter: e.kind, count: e.n })), ...extraEnterCounters(g, card, from)];
    for (const e of extra) {
      if (e.counter === "loyalty" && !card.hasLoyalty) continue;
      marqueursArrivee(g, card, e.counter, e.count);
    }
    delete card.enterExtraCounters;
    // Displaced Dinosaurs (614.12) : le permanent arrive déjà créature 7/7 Dinosaure, en plus de ses autres types, sans fin d'effet.
    if (!card.faceDown)
      for (const b of enterAsByOthers(g, card)) {
        // Master Biomancer : seulement un type de créature en plus.
        if (b.power === undefined || b.toughness === undefined) {
          addContinuousEffect(g, { layer: 4, duration: { type: "forever" }, affected: [card.instanceId], mod: { kind: "addSubtypes", subtypes: b.subtypes } });
          continue;
        }
        card.animated = { ...card.animated, power: b.power, toughness: b.toughness, types: ["Creature"], subtypes: b.subtypes, timestamp: nextTimestamp(g), forever: true };
        log(g, null, `${cardName(g, card)} arrive en tant que créature ${b.power}/${b.toughness}${b.subtypes.length ? ` ${b.subtypes.join(" ")}` : ""} en plus de ses autres types.`);
      }
    // Arena of Glory : le mana dépensé pour ce sort de créature lui donne la célérité jusqu'à la fin du tour.
    if (card.enterHaste) {
      addContinuousEffect(g, { layer: 6, duration: { type: "endOfTurn" }, affected: [card.instanceId], mod: { kind: "keywords", keywords: ["haste"] } });
      delete card.enterHaste;
    }
    // Une bataille arrive avec ses marqueurs de défense ; son contrôleur lui donne pour protecteur l'adversaire suivant dans l'ordre du tour.
    const defense = parseInt(data?.faces?.[card.faceIndex]?.defense ?? data?.defense ?? "", 10);
    if (!card.faceDown && Number.isFinite(defense) && /\bBattle\b/.test(currentTypeLine(g, card))) {
      marqueursArrivee(g, card, "défense", defense);
      card.hasDefense = true;
      // Le protecteur choisi en lançant la bataille ; sans choix (posée par un effet), l'adversaire suivant dans l'ordre du tour.
      const first = Math.max(0, g.turnOrder.indexOf(card.controllerId));
      const foes = [...g.turnOrder.slice(first + 1), ...g.turnOrder.slice(0, first)].filter((id) => !areTeammates(g, id, card.controllerId) && !g.players[id]!.hasConceded);
      const protector = card.protectorId && foes.includes(card.protectorId) ? card.protectorId : foes[0];
      if (protector) {
        card.protectorId = protector;
        log(g, null, `${g.players[protector]!.name} protège ${cardName(g, card)}.`);
      } else delete card.protectorId;
    }
    // Une saga arrive avec un marqueur de savoir (ou au chapitre choisi avec la lecture anticipée).
    if (!card.faceDown && sagaChapters(data, card.faceIndex) > 0) {
      const start = card.chapter ?? 1;
      const mis = marqueursArrivee(g, card, "lore", start);
      // 714.2b : chaque chapitre franchi se déclenche ; 702.155b : avec la lecture anticipée, seul celui du nombre exact de marqueurs.
      if (mis > 0) emit(g, { type: "lore", cardId: card.instanceId, from: card.chapter ? mis - 1 : 0, to: mis });
    }
    delete card.chapter;
    // Une Classe arrive au niveau 1 : seules les capacités de ce niveau comptent.
    if (!card.faceDown && isClassText(data?.oracleText ?? "")) setClassLevel(g, card, 1);
    if (!card.faceDown) formeTiree(g, card);
    for (const suite of formesArrivee) suite(card);
    // « This Vehicle enters with X +1/+1 counters on it » : X est la valeur payée en le lançant (0 sinon).
    if (!card.faceDown) {
      for (const { counter: printed, count, des, per, condition, kickedWith, keywords, abilities, each, when, manaSpent, ouPasLance, ifCastAlt, xAuMoins } of [...entersWithCounters(data, card.faceIndex), ...(from === "stack" ? marqueursDonnesAuSort(card) : [])]) {
        // Sunburst (702.44a) : +1/+1 s'il arrive en tant que créature, charge sinon.
        const counter = printed === "sunburst" ? (/\bCreature\b/.test(currentTypeLine(g, card)) ? "+1/+1" : "charge") : printed;
        if (when && !staticConditionHolds(g, when, card)) continue;
        if (manaSpent && !(ouPasLance && from !== "stack") && !(from === "stack" && manaSpentCondHolds(card.manaSpentCast, card.snowSpentCast, manaSpent, card.originSpentCast))) continue;
        if (condition === "kicked" && !(from === "stack" && kickConditionHolds(card, { ifKicked: true, ...(kickedWith ? { ifKickedWith: kickedWith } : {}) }))) continue;
        if (condition === "extraPaid" && !(from === "stack" && card.extraPaid)) continue;
        if (ifCastAlt && !(from === "stack" && card.castAlt === ifCastAlt)) continue;
        if (condition === "revolt" && g.players[card.controllerId]?.leftBattlefieldTurn !== g.turn.number) continue;
        if (condition === "escaped" && !(from === "stack" && card.escaped)) continue;
        if (condition === "castFromHand" && !(from === "stack" && card.castFromHand)) continue;
        // « You » : celui sous le contrôle de qui il arrive l'a lancé, de sa main (sa propre carte).
        if (condition === "pasDeLaMain" && from === "stack" && card.castFromHand) continue;
        if (condition === "pasEchappe" && from === "stack" && card.escaped) continue;
        if (condition === "lanceDuCimetiere" && !(from === "stack" && card.castFromGraveyard)) continue;
        if (xAuMoins && !(from === "stack" && (card.xValue ?? 0) >= xAuMoins)) continue;
        if (condition === "bloodthirst" && !opponentsOf(g, card.controllerId).some((p) => p.damagedTurn === g.turn.number)) continue;
        // Déchaîner, émeute (702.98a, 702.136a) : le choix fait à la résolution du sort (`enterWithCounter`) ; arrivé autrement
        // (réanimé, clignoté, mis en jeu par un effet), son contrôleur choisit au moment où il arrive (614.1c).
        if (condition === "chosen" || condition === "riot") {
          const yes = "counter";
          const chosen = from === "stack" && card.enterWithCounter !== undefined
            ? card.enterWithCounter === true
            : askReplacementChoice(card.controllerId, `${cardName(g, card)} arrive-t-elle avec un marqueur +1/+1 ?`, [{ id: yes, label: "Avec un marqueur +1/+1" }, { id: "none", label: condition === "riot" ? "Avec la célérité" : "Sans marqueur" }], yes) === yes;
          delete card.enterWithCounter;
          if (!chosen) {
            if (condition === "riot") {
              grantKeywords(g, card, ["haste"]);
              log(g, null, `${cardName(g, card)} arrive sans marqueur et gagne la célérité (émeute).`);
            }
            continue;
          }
        }
        let n = count === "returnedMv" ? (from === "stack" ? (card.sacrificedStats?.manaValue ?? 0) : 0) : count === "X" ? (from === "stack" ? (card.xValue ?? 0) * (each ?? 1) : 0) : count === "fouillees" ? (from === "stack" ? (card.fouillees ?? []).filter((id) => /\b(?:Instant|Sorcery)\b/.test(currentTypeLine(g, g.cards[id]!))).length : 0) : count === "convoques" ? (from === "stack" ? (card.convokedBy?.length ?? 0) * (each ?? 1) : 0) : count === "kicks" ? (from === "stack" ? (card.kickCount ?? 0) * (each ?? 1) : 0) : count === "colorsSpent" ? (from === "stack" ? (card.colorsSpent ?? 0) * (each ?? 1) : 0) : count;
        // Volvers : « … and with flying / "Pay 3 life: Regenerate this creature." » : il arrive avec ces capacités (614.1c), tant qu'il reste là.
        if (keywords?.length) addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [card.instanceId], mod: { kind: "keywords", keywords } });
        for (const text of abilities ?? []) addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [card.instanceId], mod: { kind: "ability", text } });
        if (des) n = lancerPourArriver(g, card, des, n);
        // 614.1c : le décompte est lu avant que le permanent n'arrive, il ne se compte donc pas lui-même.
        if (per) n *= Math.max(0, countValue(g, sansLaSource(per), card));
        if (n > 0) marqueursArrivee(g, card, counter, n);
      }
    }
    // Suspension : une créature lancée ainsi a la célérité tant que son contrôleur la contrôle (702.62a).
    if (from === "stack" && card.suspendCast && !card.faceDown && /\bCreature\b/.test(currentTypeLine(g, card))) {
      grantKeywords(g, card, ["haste"]);
    }
  }
  // 607.2q : les cartes exilées par la fouille sont « exiled with » le permanent que devient le sort (Ethereal Forager).
  if (from === "stack" && to === "battlefield") for (const id of card.fouillees ?? []) if (g.cards[id]?.zone === "exile") editCard(g, id).exiledWith = card.instanceId;
  // Zinnia : le permanent garde la capacité de rejeton du sort (400.7a).
  if (from === "stack" && to === "battlefield" && card.rejetonDonne) addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [card.instanceId], mod: { kind: "ability", text: `Offspring ${card.rejetonDonne}` } });
  if (from === "stack") delete card.rejetonDonne;
  // Soulflayer : les cartes que sa fouille a exilées, telles qu'elles étaient, même si elles quittent l'exil ensuite.
  if (from === "stack" && to === "battlefield" && card.fouillees?.length) card.fouilleesCartes = card.fouillees.flatMap((id) => g.cards[id]?.cardId ?? []);
  if (from === "stack" && to !== "stack") {
    delete card.colorsSpent;
    delete card.fouillees;
    delete card.targets;
    delete card.xValue;
  }
  if (from === "battlefield" && to !== "battlefield") {
    // Révolte : un permanent de ce joueur a quitté le champ de bataille ce tour.
    const leaver = g.players[card.controllerId];
    if (leaver) leaver.leftBattlefieldTurn = g.turn.number;
    const marqueurs = Object.entries(card.counters).filter(([, n]) => (n ?? 0) > 0).map(([k]) => k.toLowerCase());
    noteFait(g, { k: "part", p: card.controllerId, prop: card.ownerId, ...descriptionFait(g, card), vers: to, ...(marqueurs.length > 0 ? { marqueurs } : {}), ...(modifieeEnPartant ? { modifie: true as const } : {}) });
    // Fight for the Throne : la créature meurt ce tour-là, le joueur devient le monarque (s'il contrôle son commandant).
    if (to === "graveyard" && card.monarchOnDeath?.turn === g.turn.number && (!card.monarchOnDeath.ifCommander || controlsCommander(g, card.monarchOnDeath.playerId))) {
      setMonarch(g, card.monarchOnDeath.playerId);
    }
    delete card.monarchOnDeath;
    delete card.suspected;
    // 722.3c : la copie du sort préparé cesse d'exister quand le permanent quitte le champ de bataille.
    if (card.prepared) unprepare(g, card);
    delete card.exileIfLeavesBattlefield;
    delete card.exilSiPartAuTour;
    delete card.exileIfDiesTurn;
    // Mysterious Limousine : les cartes exilées « jusqu'à ce que ~ quitte le champ de bataille » reviennent.
    for (const other of Object.values(g.cards)) {
      if (other.zone !== "exile" || other.exiledUntilLeaves !== card.instanceId) continue;
      // 610.3 : l'objet retourne dans sa zone précédente (Valki : la main de son propriétaire).
      if (other.exiledUntilLeavesFrom === "hand") {
        const back = moveCardTo(g, other.instanceId, "hand", "top");
        log(g, null, `${cardName(g, back)} retourne dans la main de ${g.players[back.ownerId]!.name}.`);
        continue;
      }
      const back = moveCardTo(g, other.instanceId, "battlefield", "top", { controllerId: other.ownerId });
      log(g, null, `${cardName(g, back)} revient sur le champ de bataille.`);
    }
    {
      const auras = Object.values(g.cards)
        .filter((o) => o.attachedTo === card.instanceId && o.zone === "battlefield" && !o.faceDown)
        .map((o) => ({ cardId: o.instanceId, controllerId: o.controllerId, dataId: o.cardId, faceIndex: o.faceIndex }));
      emit(g, {
        type: "leaves",
        cardId: card.instanceId,
        controllerId: card.controllerId,
        dataId: card.faceDown ? donneesFaceCachee(g, card) : lastDataId,
        faceIndex: card.faceIndex,
        to,
        ...(enCombat.attaque ? { attacking: true } : {}),
        ...(enCombat.bloque ? { blocking: true } : {}),
        ...(V.sacrifie === card.instanceId ? { sacrifie: true } : {}),
        ...(Object.values(card.counters).some((n) => n > 0) ? { counters: { ...card.counters } } : {}),
        ...(grantedTexts.length > 0 ? { granted: grantedTexts } : {}),
        ...(card.exileLink ? { exileLink: card.exileLink } : {}),
        ...(auras.length > 0 ? { auras } : {}),
        ...(leavingStats ? { creature: true, stats: leavingStats } : {}),
        ...(motsClesEnPartant ? { keywords: motsClesEnPartant } : {}),
        ...(modifieeEnPartant ? { modified: true } : {}),
        ...(dyingDoublers > 0 ? { dyingDoublers } : {}),
        ...(empecheLesMorts ? { empecheLesMorts } : {}),
        ...(card.ownerId !== card.controllerId ? { ownerId: card.ownerId } : {}),
        batch: zoneBatchOf(g),
      });
    }
    delete card.summoningSick;
    delete card.hasLoyalty;
    delete card.hasDefense;
    delete card.defeatTriggered;
    delete card.regeneree;
    delete card.regenerationSuite;
    delete card.protectorId;
    delete card.damage;
    delete card.deathtouched;
    delete card.damagedBy;
    delete card.blesseePar;
    delete card.sourcesDeBlessures;
    delete card.blockRequirements;
    { delete card.ptBoost; delete card.ptBoostFrom; }
    delete card.ptSwitches;
    delete card.crewed;
    delete card.crewedBy;
    delete card.saddled;
    delete card.saddledBy;
    delete card.saddledGone;
    delete card.tempCopyRevert;
    delete card.copyUntilTurnOf;
    delete card.copieJusquaFaceCachee;
    delete card.copyWhileTapped;
    delete card.copieLiee;
    delete card.copieChoisie;
    delete card.animated;
    delete card.usedAbilities;
    delete card.activationsDuTour;
    delete card.monstrous;
    delete card.harnessed;
    delete card.solved;
    delete card.modesChosen;
    if (g.combat) {
      removeAttacker(g.combat, card.instanceId);
      delete g.combat.blockers[card.instanceId];
    }
    card.tapped = false;
    card.counters = marqueursGardes ?? {};
    // 603.10a : « becomes unattached » regarde en arrière quand l'Équipement lui-même quitte le champ de bataille.
    const leftHost = card.attachedTo;
    delete card.attachedTo;
    if (leftHost) emit(g, { type: "unattached", cardId: card.instanceId, hostId: leftHost, controllerId: card.controllerId, dataId: card.cardId, faceIndex: card.faceIndex });
    delete card.attachedPlayer;
    delete card.chosenType;
    delete card.chosenTypes;
    for (let other of Object.values(g.cards)) {
      if (other.attachedTo !== card.instanceId) continue;
      other = editCardOf(g, other);
      delete other.attachedTo;
      emitUnattached(g, other, card.instanceId);
      // Grâce (702.103f) : l'Aura n'est plus attachée et redevient une créature.
      if (other.bestowed && other.zone === "battlefield") {
        unbestow(g, other);
        continue;
      }
      // Une aura sans hôte va au cimetière (règle 704.5m), sauf si la capacité en cours doit encore la déplacer (704.4).
      if (g.auraTenue === other.instanceId) continue;
      if (other.zone === "battlefield" && /\bAura\b/.test(currentTypeLine(g, other))) {
        moveCardTo(g, other.instanceId, "graveyard", "top");
        log(g, null, `${cardName(g, other)} n'est plus attachée et va au cimetière.`);
      }
    }
    if (card.isToken) {
      if (dies) {
        noteDeath(g, dies.controllerId, diedSubtypes, dies.stats.power, card.ownerId, card.isToken);
        emit(g, dies);
      }
      ceaseToExist(g, card);
      return card;
    }
  }

  if (card.isCommander && from === "command" && to === "stack") {
    const owner = g.players[card.ownerId]!;
    owner.commanderCasts[card.instanceId] = (owner.commanderCasts[card.instanceId] ?? 0) + 1;
  }

  if (from === "stack") {
    if (to !== "battlefield") delete card.chapter;
    delete card.cardChoice;
    delete card.choices;
    delete card.pause;
    delete card.scry;
    delete card.resolveAnnounced;
    delete card.modes;
    delete card.castWithCommander;
    delete card.condLancement;
    delete card.nombreAuLancement;
    delete card.revelee;
    delete card.dessousSiCimetiere;
    delete card.alternative;
    delete card.castFromHand;
    delete card.castFromLibrary;
    if (to !== "battlefield") delete card.castFromGraveyard;
    delete card.bargained;
    delete card.gainsRebound;
    delete card.foretold;
    delete card.suspendCast;
    delete card.unearthGrant;
    if (to !== "battlefield") {
      delete card.evoked;
      delete card.castAlt;
      delete card.castAltTurn;
      delete card.sneakAttack;
      delete card.escaped;
      delete card.kicked;
      delete card.kickCount;
      delete card.kickedWith;
      delete card.giftTo;
      delete card.extraPaid;
      delete card.manaSpentCast;
      delete card.snowSpentCast;
      delete card.originSpentCast;
    }
  }
  if (from === "battlefield" && to !== "battlefield") {
    delete card.castFromGraveyard;
    delete card.imprinted;
    delete card.chosenPlayers;
    delete card.protectionJoueursTour;
    delete card.sortesJouees;
    delete card.fouilleesCartes;
    delete card.directionChoisie;
    delete card.couleursChoisies;
    delete card.uneFois;
    delete card.goadedBy;
    delete card.bondedTo;
    delete card.manifested;
    delete card.goadedWhile;
    delete card.goadedForever;
    delete card.secteur;
    delete card.goadedWhileSource;
    delete card.secretPlayer;
    delete card.secretRevealed;
    for (let other of Object.values(g.cards)) {
      if (other.goadedWhileSource?.some((r) => r.source === card.instanceId)) {
        other = editCardOf(g, other);
        other.goadedWhileSource = other.goadedWhileSource!.filter((r) => r.source !== card.instanceId);
        if (other.goadedWhileSource.length === 0) delete other.goadedWhileSource;
      }
    }
    delete card.chosenNumbers;
    delete card.viePayeeEnArrivant;
    delete card.choixDesJoueurs;
    delete card.attaquesAuCombat;
    delete card.poseePar;
    delete card.prochainCombat;
    delete card.activeeCeTour;
    delete card.renowned;
    // L'Anneau : un porteur qui quitte le champ de bataille n'est plus porteur (701.54c).
    for (const p of Object.values(g.players)) if (p.ring?.bearer === card.instanceId) delete p.ring.bearer;
    delete card.castAlt;
    delete card.castAltTurn;
    delete card.sneakAttack;
    delete card.escaped;
    delete card.kicked;
    delete card.kickCount;
    delete card.kickedWith;
    delete card.giftTo;
      delete card.extraPaid;
    delete card.manaSpentCast;
    delete card.snowSpentCast;
    delete card.originSpentCast;
    delete card.attackedTurn;
    delete card.bloqueTour;
    delete card.bloqueeTour;
  }
  // Un sort contrecarré ne garde pas les marqueurs avec lesquels il serait arrivé (400.7).
  if (from === "stack" && to !== "battlefield" && to !== "stack") delete card.enterExtraCounters;
  if (from === "stack" && to !== "stack") (delete card.exileOnResolveWith, delete card.exileOnResolveRetour, delete card.exileOnResolvePuis);
  if ((from === "exile" || from === "graveyard") && to !== from) {
    delete card.castPermission;
    delete card.exiledWith;
    delete card.faconne;
    delete card.exiledWithMoves;
    delete card.lienPerime;
    delete card.jetonsLies;
    delete card.hante;
    delete card.exiledBy;
    delete card.rebound;
    delete card.suspended;
    delete card.gainsSuspend;
    delete card.counters["time"];
  }
  card.controllerId = to === "battlefield" || to === "stack" ? (options.controllerId ?? card.controllerId) : card.ownerId;
  if (from === "battlefield" && to !== "battlefield") {
    delete card.stayTapped;
    delete card.sacrificedStats;
    delete card.timesMutated;
    if (to === "stack" || to === "hand" || to === "library") delete card.devoured;
  }
  // Âme liée (702.95b) : l'appariement cesse quand l'une des deux quitte le champ de bataille.
  if (from === "battlefield" && to !== "battlefield" && card.pairedWith) {
    const other = g.cards[card.pairedWith];
    if (other?.pairedWith === card.instanceId) delete editCardOf(g, other).pairedWith;
    delete card.pairedWith;
  }
  if (from === "battlefield" && to !== "battlefield") {
    card.controllerId = card.ownerId;
    // Un nouvel objet (400.7) : les effets continus qui le touchaient ne lui sont plus liés.
    delete card.baseControllerId;
    forgetEffectsOn(g, card.instanceId);
  }
  if (from === "battlefield") delete card.notedMv;
  // « Target spell becomes red » : l'effet suit le sort devenu permanent (400.7a), pas la carte qui part ailleurs.
  if (from === "stack" && to !== "battlefield" && to !== "stack") forgetEffectsOn(g, card.instanceId);
  card.zone = to;
  // Out of Time, The Moment : les permanents hors phase « jusqu'à ce que ~ quitte le champ de bataille » reviennent.
  if (from === "battlefield" && to !== "battlefield") releasePhased(g, card);
  if (to === "graveyard" && from !== "graveyard") {
    card.graveyardTurn = g.turn.number;
    if (from === "library") card.graveyardCause = { turn: g.turn.number, kind: "library" };
    else if (from === "battlefield") card.graveyardCause = { turn: g.turn.number, kind: "battlefield" };
    else delete card.graveyardCause;
  }
  if (to === "exile" && from !== "exile") card.exileTurn = g.turn.number;
  if (to === "battlefield" && from !== "battlefield") {
    card.timestamp = nextTimestamp(g);
    card.baseControllerId = card.controllerId;
  }
  card.faceDown = (to === "battlefield" || to === "exile") && (options.faceDown ?? false);
  // Bell Borca : chaque carte mise en exil est notée par les permanents qui notent (une carte face cachée n'a pas de valeur de mana, un jeton n'est pas une carte).
  if (to === "exile" && from !== "exile" && !card.faceDown && !card.isToken) noterExil(g, g.cardData[card.cardId]?.manaValue ?? 0);
  if (card.faceDown && options.faceDownAs) card.faceDownAs = options.faceDownAs;
  else delete card.faceDownAs;
  // Salles (709.5d) : la moitié lancée arrive déverrouillée ; sinon aucune porte ne l'est.
  if (to === "battlefield" && from !== "battlefield" && !card.faceDown && roomBase(g, card)) {
    // Arrivée en copie d'une Salle (Copy Enchantment) : ce n'est pas une moitié de Salle qui a été lancée.
    const cast = from === "stack" && !card.ability && !card.copyBaseId ? card.faceIndex : -1;
    setRoomDoors(g, card, [cast === 0, cast === 1]);
    // 709.5h : la porte donnée en arrivant déclenche aussi « When you unlock this door ».
    if (cast === 0 || cast === 1) emit(g, { type: "doorUnlocked", playerId: card.controllerId, cardId: card.instanceId, door: cast, full: false });
  }
  if (to !== "battlefield") card.faceIndex = 0;
  if (to === "battlefield") card.tapped = options.tapped ?? false;
  // « This land enters tapped », éventuellement « unless … ».
  if (to === "battlefield" && from !== "battlefield" && !card.faceDown && entersTapped(g.cardData[card.cardId], card.faceIndex)) {
    card.tapped = !entersUntapped(g, card, options.untapChoice ?? false);
  }
  // Mariposa Military Base : « You may have this land enter tapped. If you do, you get two rad counters. »
  const radForTapped = to === "battlefield" && from !== "battlefield" && !card.faceDown && options.untapChoice ? entersTappedForRad(g.cardData[card.cardId], card.faceIndex) : undefined;
  if (radForTapped) {
    card.tapped = true;
    const owner = g.players[card.controllerId]!;
    // Winding Constrictor et consorts : le nombre de marqueurs reçus peut être remplacé (614.1a).
    const got = playerCounterCount(g, owner, "rad", radForTapped);
    owner.counters.rad = (owner.counters.rad ?? 0) + got;
    log(g, owner.id, `${owner.name} choisit de jouer ${cardName(g, card)} engagé et reçoit ${got} marqueurs de radiation.`);
  }
  // Spider-Woman : « Artifacts and creatures your opponents control enter tapped. »
  if (to === "battlefield" && from !== "battlefield" && !card.faceDown && entersTappedByOthers(g, card)) card.tapped = true;
  // Jorn (Kaldring) : « If you do, it enters tapped ».
  if (card.entersTappedOnce && to !== "stack") {
    if (to === "battlefield") card.tapped = true;
    delete card.entersTappedOnce;
  }
  // « Lands you control enter untapped » : le contrôleur choisit l'ordre des remplacements (616.1e) : dégagé en dernier.
  if (to === "battlefield" && from !== "battlefield" && card.tapped && entersUntappedByOthers(g, card)) card.tapped = false;

  if (card.faceDown) {
    card.revealedTo = [card.controllerId];
  } else if (HIDDEN_ORDERED_ZONES.has(to)) {
    card.revealedTo = wasPublic ? [...g.turnOrder] : [];
  } else if (wasPublic) {
    card.revealedTo = [...g.turnOrder];
  }

  let id = card.instanceId;
  if (HIDDEN_ORDERED_ZONES.has(to) && from !== to) {
    id = renameInstance(g, id);
  }
  insertAt(zoneList(g, card), id, to, position);
  if (splitting) splitMerged(g, card, to === "command" ? destination.to : to, to === "command" ? destination.position : position);
  if (to === "graveyard" && from !== "graveyard") noterAuCimetiere(g, card, from);
  // Une carte quitte un cimetière (Desecrated Tomb) : ses types au cimetière (603.10a).
  if (from === "graveyard" && to !== "graveyard") {
    const data = g.cardData[card.cardId];
    emit(g, { type: "leftGraveyard", playerId: card.ownerId, cardId: id, typeLine: data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "" });
  }
  if (dies) {
    noteDeath(g, dies.controllerId, diedSubtypes, dies.stats.power, card.ownerId, card.isToken);
    emit(g, dies);
  }
  // The War Doctor : « one or more other cards are put into exile from anywhere ».
  if ((to === "hand" && from === "battlefield") || (to === "library" && from !== "library")) emit(g, { type: "mouvement", cardId: id, de: from, vers: to, controllerId: card.controllerId, typeLine: typeAvant, isToken: !!card.isToken });
  if (to === "exile" && from !== "exile") emit(g, { type: "putIntoExile", cardId: id, from, ownerId: card.ownerId, ...(V.countersActor ? { par: V.countersActor } : {}) });
  // Myth Unbound : « your commander is put into the command zone from anywhere ».
  if (to === "command" && from !== "command" && card.isCommander) emit(g, { type: "action", action: "commandantRentre", playerId: card.ownerId, cardId: id });
  if (to === "battlefield" && from !== "battlefield") {
    // « As ~ enters, choose a creature type » : sans choix (posée à la main, copie), le type le plus courant.
    const entered = g.cards[id]!;
    const what = !entered.faceDown && !typeChoisiEnCout(g.cardData[entered.cardId], entered.faceIndex) && chooseTypeOf(g.cardData[entered.cardId], entered.faceIndex);
    if (what && !entered.chosenType) entered.chosenType = what === "card" ? "creature" : what === "color" ? couleurParDefaut(g, entered, chooseOptionsOf(g.cardData[entered.cardId], entered.faceIndex)) : what === "option" ? (chooseOptionsOf(g.cardData[entered.cardId], entered.faceIndex)?.[0] ?? "") : what === "name" ? nomALArrivee(g, entered) : mostCommonCreatureType(g, entered.controllerId);
    // Flycatcher Giraffid : « enters with your choice of a reach counter or a vigilance counter » : l'option choisie est le marqueur posé.
    if (what === "option" && entered.chosenType && staticsOfData(g.cardData[entered.cardId], entered.faceIndex).some((st) => st.kind === "chooseType" && st.counterOption)) {
      marqueursArrivee(g, entered, counterKey(entered.chosenType), 1);
    }
    // Sower of Discord : « As ~ enters, choose two players » (614.12 : fait avant l'arrivée, sans pile).
    const nPlayers = !entered.faceDown ? choosePlayersOf(g.cardData[entered.cardId], entered.faceIndex) : 0;
    if (nPlayers > 0 && !entered.chosenPlayers) {
      const alive = g.turnOrder.filter((pid) => !g.players[pid]!.hasConceded);
      const picked: string[] = [];
      while (picked.length < Math.min(nPlayers, alive.length)) {
        const left = alive.filter((pid) => !picked.includes(pid));
        const remaining = Math.min(nPlayers, alive.length) - picked.length;
        picked.push(
          left.length === remaining
            ? left[0]!
            : askReplacementChoice(entered.controllerId, `${cardName(g, entered)} : choisis un joueur (${picked.length + 1}/${nPlayers})`, left.map((pid) => ({ id: pid, label: g.players[pid]!.name })), left.find((pid) => pid !== entered.controllerId) ?? left[0]!),
        );
      }
      entered.chosenPlayers = picked;
      log(g, null, `${cardName(g, entered)} : joueurs choisis : ${picked.map((pid) => g.players[pid]!.name).join(", ")}.`);
    }
    choixDArrivee(g, entered);
    if (what) log(g, null, `${cardName(g, entered)} : ${what === "color" ? "couleur choisie" : what === "name" ? "nom choisi" : "type choisi"} « ${what === "color" && isManaType(entered.chosenType) ? MANA_LABELS[entered.chosenType] : (TERRAINS_DE_BASE_FR[entered.chosenType ?? ""] ?? entered.chosenType)} ».`);
    // Tibalt, Cosmic Impostor : « As ~ enters, you get an emblem with "…" » (614.1c) : l'emblème parle de cet objet (`exileLink`).
    if (!entered.faceDown) {
      for (const st of staticsOfData(g.cardData[entered.cardId], entered.faceIndex)) {
        if (st.kind !== "enterEmblem") continue;
        giveEmblem(g, entered, st.text, true);
      }
    }
    // 722.3a, 722.3c : « This creature enters prepared » : la désignation et la copie du sort préparé en exil.
    if (!entered.faceDown && entersPrepared(g.cardData[entered.cardId], entered.faceIndex)) prepare(g, entered);
    // Serra Paragon : « it gains "When this permanent is put into a graveyard from the battlefield, exile it and you gain 2 life." »
    if (entered.graveyardGift) {
      grantAbilityText(g, entered, entered.graveyardGift, { type: "forever" });
      delete editCardOf(g, entered).graveyardGift;
    }
    // Sigarda's Splendor : « As this enchantment enters, note your life total. »
    if (!entered.faceDown && staticsOfData(g.cardData[entered.cardId], entered.faceIndex).some((st) => st.kind === "noteLifeOnEnter")) editCardOf(g, entered).notedLife = g.players[entered.controllerId]!.life;
    if (deBibliotheque) editCardOf(g, entered).deBibliotheque = entered.moves ?? 0;
    emettreMarqueursArrivee(g, entered);
    emitEnters(g, entered, from === "stack" && !options.contrecarre, spellX, true, from, castFromHand);
  }
  if (exileLinkTo && g.cards[id]?.zone === "exile" && !g.cards[id]!.isToken) editCard(g, id).exiledWith = exileLinkTo;
  if (exileCounters.length > 0 && g.cards[id]?.zone === "exile") {
    const exiled = editCard(g, id);
    for (const k of exileCounters) exiled.counters[k] = (exiled.counters[k] ?? 0) + 1;
  }
  const result = g.cards[id]!;
  if (from !== to) delete result.commanderDeclined;
  for (const x of suites) executerRemplacement(g, x.source, x.source.controllerId, x.effets, { cardId: result.instanceId, ...(x.stats ? { stats: x.stats } : {}) });
  // Darksteel Colossus : « shuffle it into its owner's library » (le mélange change les identifiants : l'objet renvoyé reste le même).
  if (shuffleAfter && result.zone === "library") shuffleLibrary(g, g.players[result.ownerId]!);
  return result;
}


/** Une carte arrive dans un cimetière : l'événement, puis les décomptes du tour (« descended », cartes et cartes de créature mises au cimetière). */
export function noterAuCimetiere(g: GameState, card: CardInstance, from: Zone): void {
  // Une carte (pas un jeton) est mise dans un cimetière, de n'importe où (Bloodchief Ascension).
  emit(g, { type: "toGraveyard", playerId: card.ownerId, cardId: card.instanceId, from });
  // « Descended » (700.11) : une carte de permanent (pas un jeton) arrive dans le cimetière de son propriétaire, d'où que ce soit.
  if (!card.isToken && RE_TYPE_PERMANENT.test(g.cardData[card.cardId]?.faces?.[card.faceIndex]?.typeLine ?? g.cardData[card.cardId]?.typeLine ?? "")) {
    const owner = g.players[card.ownerId];
    if (owner) {
      const n = owner.descendedThisTurn?.turn === g.turn.number ? owner.descendedThisTurn.count : 0;
      owner.descendedThisTurn = { turn: g.turn.number, count: n + 1 };
    }
  }
  if (!card.isToken) {
    const owner = g.players[card.ownerId];
    if (owner) owner.cardsToGraveyardThisTurn = { turn: g.turn.number, count: (owner.cardsToGraveyardThisTurn?.turn === g.turn.number ? owner.cardsToGraveyardThisTurn.count : 0) + 1 };
  }
  if (!card.isToken && /\bCreature\b/.test(g.cardData[card.cardId]?.faces?.[card.faceIndex]?.typeLine ?? g.cardData[card.cardId]?.typeLine ?? "")) {
    const owner = g.players[card.ownerId];
    if (owner) {
      const n = owner.creatureCardsToGraveyardThisTurn?.turn === g.turn.number ? owner.creatureCardsToGraveyardThisTurn.count : 0;
      owner.creatureCardsToGraveyardThisTurn = { turn: g.turn.number, count: n + 1 };
    }
  }
}


/** Hateful Eidolon : les contrôleurs des Auras attachées à une créature qui meurt (dernière information connue, 603.10a). */
function auraControllersOf(g: GameState, card: CardInstance): { auraControllers?: PlayerId[]; attachedIds?: CardInstanceId[] } {
  const ids = Object.values(g.cards)
    .filter((o) => o.attachedTo === card.instanceId && o.zone === "battlefield" && !o.faceDown && /\bAura\b/.test(currentTypeLine(g, o)))
    .map((o) => o.controllerId);
  const attached = Object.values(g.cards).filter((o) => o.attachedTo === card.instanceId && o.zone === "battlefield" && !o.faceDown).map((o) => o.instanceId);
  return { ...(ids.length > 0 ? { auraControllers: ids } : {}), ...(attached.length > 0 ? { attachedIds: attached } : {}) };
}

/** Le propriétaire du commandant doit choisir : zone de commandement ou non (règles 903.9a et 903.9b). */
export function askCommanderZone(g: GameState, card: CardInstance): void {
  g.commanderChoices ??= [];
  if (g.commanderChoices.some((c) => c.cardId === card.instanceId)) return;
  g.commanderChoices.push({ cardId: card.instanceId, zone: card.zone, ownerId: card.ownerId });
}


/**
 * La couleur proposée quand personne n'a choisi (« As ~ enters, choose a color ») : contre les adversaires (protection, « can't », blessures
 * de cette couleur), la plus présente chez eux ; sinon la plus demandée par les coûts de mana du joueur, dans l'identité de son commandant.
 */
function couleurParDefaut(g: GameState, entered: CardInstance, permises: string[] | null): string {
  const joueur = entered.controllerId;
  const libres = (["W", "U", "B", "R", "G"] as const).filter((c) => !permises || permises.includes(c));
  const plusForte = (choix: readonly ManaType[], poids: Record<string, number>): ManaType | undefined =>
    [...choix].sort((a, b) => (poids[b] ?? 0) - (poids[a] ?? 0)).find((c) => (poids[c] ?? 0) > 0);
  const data = g.cardData[entered.cardId];
  const texte = data?.faces?.[entered.faceIndex]?.oracleText ?? data?.oracleText ?? "";
  if (/(?:from the chosen color|of the chosen color[^.\n]*(?:can't|would deal|damage)|can't[^.\n]*of the chosen color)/i.test(texte)) {
    const vues: Record<string, number> = {};
    for (const o of opponentsOf(g, joueur)) for (const id of o.zones.battlefield) for (const c of colorsOf(g, g.cards[id]!)) vues[c] = (vues[c] ?? 0) + 1;
    const adverse = plusForte(libres, vues);
    if (adverse) return adverse;
  }
  const demande: Record<string, number> = {};
  for (const c of Object.values(g.cards)) {
    if (c.ownerId !== joueur || c.ability || c.isToken) continue;
    const d = g.cardData[c.cardId];
    for (const symbole of (d?.manaCost || d?.faces?.[0]?.manaCost || "").match(/\{[^}]+\}/g) ?? []) {
      for (const lettre of symbole.match(/[WUBRG]/g) ?? []) demande[lettre] = (demande[lettre] ?? 0) + 1;
    }
  }
  const identite = libres.filter((c) => commanderColors(g, joueur).includes(c));
  return plusForte(identite, demande) ?? identite[0] ?? plusForte(libres, demande) ?? (libres.includes("G") ? "G" : libres[0]!);
}

/** « As ~ enters, choose a card name » (614.12) : choisi au moment de l'arrivée, parmi les noms des cartes de la partie. */
function nomALArrivee(g: GameState, entered: CardInstance): string {
  const st = staticsOfData(g.cardData[entered.cardId], entered.faceIndex).find((s) => s.kind === "chooseType" && s.what === "name");
  const genre: GenreDeNom = (st?.kind === "chooseType" && st.genre) || "nonland";
  const moi = entered.controllerId;
  const adversaires = g.turnOrder.filter((p) => p !== moi && !g.players[p]!.hasConceded && !areTeammates(g, p, moi));
  // Sorcerous Spyglass : la main d'un adversaire est regardée avant le choix, par ce joueur seul ; Alhammarret : les mains sont révélées à tous.
  if (st?.kind === "chooseType" && st.regarde && adversaires.length > 0) {
    const vu = adversaires.length === 1 ? adversaires[0]! : askReplacementChoice(moi, `${cardName(g, entered)} : la main de quel adversaire regarder ?`, adversaires.map((id) => ({ id, label: g.players[id]!.name })), adversaires[0]!);
    for (const id of g.players[vu]!.zones.hand) addRevealed(g, g.cards[id]!, [moi]);
    log(g, null, `${g.players[moi]!.name} regarde la main de ${g.players[vu]!.name} (${cardName(g, entered)}).`);
  }
  if (genre === "mains") {
    for (const p of adversaires) for (const id of g.players[p]!.zones.hand) addRevealed(g, g.cards[id]!, g.turnOrder);
    if (adversaires.length > 0) log(g, null, `${adversaires.map((p) => g.players[p]!.name).join(", ")} : main révélée (${cardName(g, entered)}).`);
  }
  const noms = nomsProposes(g, genre, moi);
  if (noms.length === 0) return "";
  const conseil = nomParDefaut(g, moi);
  return askReplacementChoice(moi, `${cardName(g, entered)} : choisis un nom de carte`, noms.map((n) => ({ id: n, label: n })), noms.includes(conseil) ? conseil : noms[0]!);
}

/**
 * Nevermore, Phyrexian Revoker : « choose a nonland card name » sans choix (bot, copie, jeu depuis une zone) : le nom, public, d'un commandant adverse, sinon d'un
 * permanent non-terrain d'un adversaire.
 */
export function nomParDefaut(g: GameState, controllerId: PlayerId): string {
  const foes = g.turnOrder.filter((p) => p !== controllerId && !areTeammates(g, p, controllerId));
  const nonLand = (c: CardInstance) => !/\bLand\b/.test(g.cardData[c.cardId]?.typeLine ?? "");
  const commanders = foes.flatMap((p) => Object.values(g.cards).filter((c) => c.ownerId === p && c.isCommander && nonLand(c)));
  const onBattlefield = foes.flatMap((p) => g.players[p]!.zones.battlefield.map((id) => g.cards[id]!).filter(nonLand));
  const pick = commanders[0] ?? onBattlefield[0];
  return pick ? (g.cardData[pick.cardId]?.name ?? "") : "";
}

/**
 * « As ~ enters / transforms into ~, you get an emblem with "…" » (614.1c) : le contrôleur de `source` obtient un emblème (zone de commandement).
 * `link` : l'emblème parle de cet objet (`exileLink`, Tibalt, Cosmic Impostor).
 */
export function giveEmblem(g: GameState, source: CardInstance, rawText: string, link: boolean): void {
  const owner = g.players[source.controllerId]!;
  const sourceName = cardName(g, source);
  const text = rawText.replace(/~/g, sourceName);
  const dataId = `emblem-${sourceName}-${rawText.length}`;
  g.cardData[dataId] ??= { id: dataId, oracleId: dataId, name: `Emblème de ${sourceName}`, manaCost: "", manaValue: 0, typeLine: "Emblem", oracleText: text, colors: [], colorIdentity: [], keywords: [], commanderLegality: "legal", set: "emb", collectorNumber: "0" } as unknown as CardData;
  const emblem = newInstance(g, dataId, owner.id, "command");
  owner.zones.command.push(emblem.instanceId);
  emblem.revealedTo = [...g.turnOrder];
  if (link) emblem.exileLink = source.instanceId;
  log(g, null, `${owner.name} obtient un emblème : « ${text} »`);
}

/**
 * Thijarian Witness : « if it was attacking or blocking alone » : la seule créature attaquante (506.5), ou la seule qui bloque, au moment où elle
 * meurt. Les créatures parties en même temps qu'elle comptent encore (603.10a) : leurs événements sont dans le même paquet.
 */
function seulAuCombat(g: GameState, id: CardInstanceId): boolean {
  const combat = g.combat;
  if (!combat) return false;
  const partis = (role: "attacking" | "blocking") => (g.events ?? []).some((e) => (e.type === "dies" || e.type === "leaves") && e.cardId !== id && !!(e as { attacking?: boolean; blocking?: boolean })[role]);
  const enJeu = (ids: string[]) => ids.filter((x) => g.cards[x]?.zone === "battlefield");
  if (combat.attackers[id] !== undefined) return enJeu(Object.keys(combat.attackers)).every((x) => x === id) && !partis("attacking");
  if (combat.blockers[id] !== undefined) return enJeu(Object.keys(combat.blockers)).every((x) => x === id) && !partis("blocking");
  return false;
}
