import type { GameView, LobbyState, PlayerId } from "@magic-trims/core";

/**
 * Numéro de l'équipe d'un joueur (à partir de 1), le même qu'au salon : en partie, le moteur range les équipes
 * dans l'ordre du tour, tiré au hasard. Sans salon (replay), l'ordre de la partie.
 */
export function numeroEquipe(view: Pick<GameView, "teams">, playerId: PlayerId, salon: Pick<LobbyState, "players" | "config"> | null): number {
  const ordre = salon?.config.teams?.flat() ?? salon?.players.map((p) => p.id) ?? [];
  const rang = (equipe: PlayerId[]) => Math.min(...equipe.map((id) => (ordre.includes(id) ? ordre.indexOf(id) : Infinity)));
  const equipes = view.teams.map((equipe, i) => ({ equipe, i, rang: rang(equipe) })).sort((a, b) => (a.rang === b.rang ? a.i - b.i : a.rang - b.rang));
  return equipes.findIndex((e) => e.equipe.includes(playerId)) + 1;
}

/** Un autre joueur de mon équipe. */
export function estCoequipier(view: Pick<GameView, "teams" | "viewerId">, playerId: PlayerId): boolean {
  return playerId !== view.viewerId && view.teams.some((t) => t.includes(playerId) && t.includes(view.viewerId));
}
