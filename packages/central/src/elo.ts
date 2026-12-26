import type { BotLevel } from "@magic-trims/core";
import { ELO } from "./progression-reglages.js";

/**
 * Calcul de l'Elo d'une partie Campagne (docs/progression-elo.md). Fonctions pures.
 *
 * Chaque participant classé est comparé aux autres : un vainqueur a battu chaque perdant, un perdant (défaite ou
 * abandon) a perdu contre chaque vainqueur ; deux vainqueurs (équipiers) ou deux perdants ne se comparent pas.
 * La variation est la somme (résultat − attendu) sur ces duels, multipliée par K et divisée par le nombre
 * d'adversaires de la table : à deux joueurs c'est l'Elo classique, à quatre une partie ne pèse pas trois fois plus.
 */

export interface ParticipantElo {
  /** Compte Discord (humain) ou `bot:<niveau>:<n>` (bot : Elo fixe, jamais modifié). */
  id: string;
  elo: number;
  parties: number;
  gagnant: boolean;
  bot: boolean;
}

export const estProvisoire = (parties: number) => parties < ELO.partiesProvisoires;

export function attendu(eloA: number, eloB: number): number {
  return 1 / (1 + 10 ** ((eloB - eloA) / 400));
}

/** Nouvel Elo de chaque humain (clé = `id`). Sans gagnant ou sans perdant, rien ne change. */
export function calculerElo(participants: ParticipantElo[]): Map<string, number> {
  const nouveaux = new Map<string, number>();
  const adversaires = participants.length - 1;
  for (const p of participants) {
    if (p.bot) continue;
    const duels = participants.filter((q) => q !== p && q.gagnant !== p.gagnant);
    if (adversaires <= 0 || duels.length === 0) {
      nouveaux.set(p.id, p.elo);
      continue;
    }
    const somme = duels.reduce((s, q) => s + ((p.gagnant ? 1 : 0) - attendu(p.elo, q.elo)), 0);
    const k = estProvisoire(p.parties) ? ELO.kProvisoire : ELO.k;
    nouveaux.set(p.id, Math.max(ELO.plancher, Math.round(p.elo + (k * somme) / adversaires)));
  }
  return nouveaux;
}

/**
 * Écart d'Elo d'un vainqueur pour le bonus de victoire : moyenne des Elo (d'avant la partie) des **adversaires
 * humains battus** moins son propre Elo. Les bots et les équipiers ne comptent pas ; sans adversaire humain classé : 0.
 */
export function ecartElo(vainqueur: ParticipantElo, participants: ParticipantElo[]): number {
  const battus = participants.filter((q) => !q.bot && !q.gagnant);
  if (battus.length === 0) return 0;
  return battus.reduce((s, q) => s + q.elo, 0) / battus.length - vainqueur.elo;
}

export function eloDuBot(niveau: BotLevel): number {
  return ELO.niveauxBot[niveau];
}
