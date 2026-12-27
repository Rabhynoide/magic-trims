/** Questions posées avant de quitter ou d'abandonner : ce qui se passe vraiment, selon la table. */
export interface SituationSortie {
  /** Table du serveur du groupe (sinon : partie contre des bots sur ce PC). */
  enLigne: boolean;
  campagne: boolean;
  /** Partie finie (il y a un résultat) : plus rien à perdre. */
  finie?: boolean;
}

const RETOUR = "Ta place est gardée : tu la retrouves dans la liste des tables, avec « Reprendre ma place ».";

/** Question avant de quitter la partie ; `null` : rien à demander. */
export function questionQuitterPartie(s: SituationSortie): string | null {
  if (s.finie) return null;
  if (!s.enLigne) return "Quitter la partie ? Elle est sauvegardée : tu pourras la reprendre depuis l'accueil.";
  return `Quitter la table sans abandonner ? ${RETOUR} Les autres joueurs peuvent voter pour finir la partie sans toi${s.campagne ? " : ce serait un abandon (aucune pièce, défaite pour l'Elo)" : ""}.`;
}

/** Question avant de quitter le salon ; `null` : rien à demander. */
export function questionQuitterSalon(s: Pick<SituationSortie, "enLigne"> & { hote: boolean }): string | null {
  return s.hote && !s.enLigne ? "Quitter fermera ce salon. Continuer ?" : null;
}

export function questionAbandon(campagne: boolean): string {
  return campagne ? "Abandonner la partie ? Tu ne gagneras aucune pièce et elle comptera comme une défaite pour ton Elo." : "Abandonner la partie ?";
}
