import { DEFAULT_BOT_LEVEL, evaluateOutcome, type BotLevel, type GameState, type IssueCampagne, type PlayerId, type VariationElo } from "@magic-trims/core";

/**
 * Parties Campagne : ce que l'hôte déclare au serveur à la fin d'une partie (docs/progression-parties.md).
 * Ce fichier ne sait rien des pièces : le serveur central calcule et verse les gains.
 */

/** Un humain assis à la table, avec son compte de membre (les tables du serveur en ligne en ont toujours un). */
export interface JoueurCampagne {
  playerId: PlayerId;
  /** Identifiant du membre sur le serveur en ligne. */
  account: string;
  issue: IssueCampagne;
}

/** Résultat déclaré au serveur. `id` = identifiant de la partie : un gain n'est jamais versé deux fois pour (partie, joueur). */
export interface ResultatCampagne {
  id: string;
  joueurs: JoueurCampagne[];
  /** Niveaux des bots de la table (le tarif contre bot dépend du plus fort). */
  bots: BotLevel[];
  /** Niveaux des bots qui ont gagné (Elo : un bot vainqueur a battu les humains). */
  botsVainqueurs?: BotLevel[];
}

/** Ce que le serveur a versé à un joueur. */
export interface PaiementCampagne {
  account: string;
  pieces: number;
  elo?: VariationElo;
}

/** Ce que le serveur fournit à une table Campagne. */
export interface OptionsCampagne {
  /**
   * Cartes du deck absentes de la collection du compte (terrains de base exceptés) ; `null` : ce compte n'a pas
   * commencé la Campagne (pas de préconstruit de départ). Le serveur central fait cette vérification, pas le client.
   */
  cartesManquantes: (account: string, noms: string[]) => string[] | null;
  /** Déclare le résultat et verse les gains. Idempotent ; peut lever une erreur (base momentanément indisponible) : l'hôte réessaie. */
  declarer: (resultat: ResultatCampagne) => PaiementCampagne[];
}

interface JoueurTable {
  id: PlayerId;
  account?: string;
  isBot?: boolean;
  botLevel?: BotLevel;
}

/**
 * Issue de chaque humain.
 * - Abandon (concession demandée par le joueur, ou absent quand la table arrête la partie par vote) : 0 pièce, quoi qu'il arrive ensuite.
 * - Partie finie avec vainqueurs : victoire pour eux (équipiers compris), défaite pour les autres.
 * - Partie finie sans vainqueur (tous éliminés ensemble) : défaite pour tous ceux qui n'ont pas abandonné.
 * - Partie arrêtée par vote (`vainqueurs` nul) : s'il ne reste qu'un humain encore en jeu (ni parti, ni éliminé), il gagne ; sinon défaite pour tous.
 */
export function resultatCampagne(
  id: string,
  game: GameState,
  players: JoueurTable[],
  vainqueurs: PlayerId[] | null,
  absents: ReadonlySet<PlayerId> = new Set(),
  conceders: ReadonlySet<PlayerId> = new Set(),
): ResultatCampagne {
  const humains = players.filter((p) => !p.isBot && p.account);
  // `hasConceded` est aussi posé par le moteur à tout joueur éliminé (points de vie, bibliothèque vide…) : seule une
  // concession demandée par le joueur (`conceders`, relevée par l'hôte) est un abandon ; un joueur battu a perdu.
  const abandon = (p: JoueurTable) => absents.has(p.id) || conceders.has(p.id);
  // Partie arrêtée par vote : le seul humain encore en jeu (ni parti ni éliminé) gagne.
  const eliminated = evaluateOutcome(game).eliminated;
  const enJeu = humains.filter((p) => !abandon(p) && !(p.id in eliminated));
  const joueurs = humains.map<JoueurCampagne>((p) => {
    let issue: IssueCampagne;
    if (abandon(p)) issue = "abandon";
    else if (vainqueurs) issue = vainqueurs.includes(p.id) ? "victoire" : "defaite";
    else issue = enJeu.length === 1 && enJeu[0] === p ? "victoire" : "defaite";
    return { playerId: p.id, account: p.account!, issue };
  });
  const niveau = (p: JoueurTable) => p.botLevel ?? DEFAULT_BOT_LEVEL;
  return {
    id,
    joueurs,
    bots: players.filter((p) => p.isBot).map(niveau),
    botsVainqueurs: players.filter((p) => p.isBot && vainqueurs?.includes(p.id)).map(niveau),
  };
}
