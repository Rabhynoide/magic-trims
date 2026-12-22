/**
 * Archenemy (904) et Supervillain Rumble (904.12) : la pioche de machinations de chaque archenemy (zone `schemes`, cachée et ordonnée) et ses machinations face visible
 * dans la zone de commandement. Une machination ne quitte jamais la zone de commandement (314.2) : on la déplace sans passer par
 * `moveCardTo` (aucun départ, aucune arrivée, aucun remplacement).
 */
import { editCard } from "./etat-copie.js";
import { areTeammates } from "./modes.js";
import { askReplacementChoice } from "./replacement.js";
import { staticsOfData } from "./statics-acces.js";
import { cardName, log } from "./reducer-divers.js";
import { emit } from "./reducer-instances.js";
import type { CardInstance, CardInstanceId, GameState, PlayerId, PlayerState } from "./types.js";

/** Fait choisir un adversaire au joueur (aucune question s'il n'y en a qu'un). */
export function chooseOpponent(g: GameState, playerId: PlayerId, sourceName: string, foes: PlayerId[]): PlayerId {
  if (foes.length === 1) return foes[0]!;
  return askReplacementChoice(playerId, `${sourceName} : choisis un adversaire`, foes.map((id) => ({ id, label: g.players[id]!.name })), foes[0]!);
}

/** Une machination « Ongoing » reste face visible jusqu'à ce qu'on l'abandonne (904.11). */
export function isOngoingScheme(g: GameState, card: CardInstance): boolean {
  return /\bOngoing\b/.test(g.cardData[card.cardId]?.typeLine ?? "");
}

/** Les machinations face visible (zone de commandement) de tous les joueurs. */
export function faceUpSchemes(g: GameState): CardInstance[] {
  return g.turnOrder.flatMap((id) => g.players[id]!.zones.command).map((id) => g.cards[id]!).filter((c) => !!c && /\bScheme\b/.test(g.cardData[c.cardId]?.typeLine ?? ""));
}

/**
 * 701.32b : met en marche la machination du dessus de la pioche de `player` : elle est retournée face visible dans la zone de
 * commandement, et « When you set this scheme in motion » se déclenche (904.9). Rien si la pioche est vide.
 */
export function setSchemeInMotion(g: GameState, player: PlayerState): CardInstance | undefined {
  // Plots That Span Centuries (614.1a) : trois machinations à la place, une à la fois (701.32c). Rien n'est remplacé si aucune ne peut l'être.
  if (player.tripleSchemes && player.zones.schemes.length > 0 && g.schemesBlockedTurn !== g.turn.number) {
    if (player.tripleSchemes > 1) player.tripleSchemes--;
    else delete player.tripleSchemes;
    log(g, player.id, `${player.name} met trois machinations en marche au lieu d'une.`);
    let last: CardInstance | undefined;
    for (let i = 0; i < 3; i++) last = setSchemeInMotion(g, player) ?? last;
    return last;
  }
  const top = player.zones.schemes[0];
  if (top === undefined) return undefined;
  // All in Good Time : « Schemes can't be set in motion that turn. »
  if (g.schemesBlockedTurn === g.turn.number) {
    log(g, player.id, "Aucune machination ne peut être mise en marche pendant ce tour.");
    return undefined;
  }
  // Bow to My Command : « As you set this scheme in motion, choose an opponent » (choix fait avant, sans la pile).
  const foes = g.turnOrder.filter((id) => id !== player.id && !g.players[id]!.hasConceded && !areTeammates(g, id, player.id));
  const choose = staticsOfData(g.cardData[g.cards[top]!.cardId]).some((s) => s.kind === "choosePlayers" && s.onSet);
  const chosen = choose && foes.length > 0 ? chooseOpponent(g, player.id, cardName(g, g.cards[top]!), foes) : undefined;
  player.zones.schemes = player.zones.schemes.slice(1);
  player.zones.command = [...player.zones.command, top];
  const scheme = editCard(g, top);
  scheme.zone = "command";
  scheme.controllerId = scheme.ownerId;
  scheme.revealedTo = [...g.turnOrder];
  log(g, player.id, `${player.name} met en marche la machination ${cardName(g, scheme)}.`);
  delete scheme.chosenPlayers;
  if (chosen) {
    scheme.chosenPlayers = [chosen];
    log(g, player.id, `${player.name} choisit ${g.players[chosen]!.name}.`);
  }
  emit(g, { type: "schemeSetInMotion", playerId: player.id, cardId: top });
  return scheme;
}

/** My Laughter Echoes : « set that scheme in motion again » : la machination, encore face visible, est remise en marche sans changer de zone. */
export function setSchemeInMotionAgain(g: GameState, id: CardInstanceId): boolean {
  const scheme = g.cards[id];
  if (!scheme || scheme.zone !== "command" || g.schemesBlockedTurn === g.turn.number) return false;
  log(g, scheme.controllerId, `${g.players[scheme.controllerId]!.name} met de nouveau en marche la machination ${cardName(g, scheme)}.`);
  emit(g, { type: "schemeSetInMotion", playerId: scheme.controllerId, cardId: id });
  return true;
}

/** Retourne une machination face cachée sous la pioche de son propriétaire (701.33b, 904.10). */
export function schemeToBottom(g: GameState, id: CardInstanceId): void {
  const card = g.cards[id];
  if (!card || card.zone !== "command") return;
  const owner = g.players[card.ownerId]!;
  owner.zones.command = owner.zones.command.filter((x) => x !== id);
  owner.zones.schemes = [...owner.zones.schemes, id];
  const scheme = editCard(g, id);
  scheme.zone = "schemes";
  scheme.revealedTo = [];
  delete scheme.chosenPlayers;
  delete scheme.putWith;
}

/** 701.33 : abandonne une machination « Ongoing » face visible (seule une machination de ce genre peut être abandonnée, 701.33a). */
export function abandonScheme(g: GameState, id: CardInstanceId): boolean {
  const card = g.cards[id];
  if (!card || card.zone !== "command" || !isOngoingScheme(g, card)) return false;
  log(g, card.ownerId, `${g.players[card.ownerId]?.name ?? ""} abandonne la machination ${cardName(g, card)}.`);
  schemeToBottom(g, id);
  return true;
}

/**
 * Action d'état 704.6e (314.6, 904.10) : une machination non « Ongoing » face visible retourne sous la pioche de son propriétaire,
 * dès qu'aucune capacité déclenchée d'une machination n'est sur la pile ou en attente d'y être mise.
 */
export function returnFinishedSchemes(g: GameState): void {
  const schemes = faceUpSchemes(g);
  if (schemes.length === 0) return;
  const ids = new Set(schemes.map((c) => c.instanceId));
  // En attente : « When you set this scheme in motion » pas encore mis sur la pile (seul déclencheur d'une machination guetté ici).
  if ((g.events ?? []).some((e) => e.type === "schemeSetInMotion")) return;
  // 704.4 : un lancer proposé pendant une résolution (608.2g) : elle n'est pas finie, sa source reste en place.
  if (g.pendingCast) return;
  if (g.stack.some((id) => { const a = g.cards[id]?.ability; return !!a && ids.has(a.sourceId); })) return;
  for (const card of schemes) {
    if (isOngoingScheme(g, card)) continue;
    log(g, null, `La machination ${cardName(g, card)} retourne sous la pioche de machinations.`);
    schemeToBottom(g, card.instanceId);
  }
}
