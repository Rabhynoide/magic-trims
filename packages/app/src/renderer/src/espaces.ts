/**
 * Les deux espaces de l'appli : « Partie libre » (hors ligne possible) et « Campagne » (en ligne, decks et
 * collection à part).
 */
export type Espace = "libre" | "campagne";

const CLE_ESPACE = "magic-trims.espace";

/** Dernier espace ouvert ; « libre » au premier lancement. */
export function espaceMemorise(): Espace {
  try {
    return localStorage.getItem(CLE_ESPACE) === "campagne" ? "campagne" : "libre";
  } catch {
    return "libre";
  }
}

export function memoriserEspace(e: Espace): void {
  try {
    localStorage.setItem(CLE_ESPACE, e);
  } catch {
    // Stockage indisponible : on continue sans mémoriser.
  }
}
