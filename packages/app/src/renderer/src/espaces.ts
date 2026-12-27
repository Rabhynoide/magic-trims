/**
 * Les deux espaces de l'appli : « Partie libre » (hors ligne possible) et « Campagne » (en ligne, decks et
 * collection à part).
 */
export type Espace = "libre" | "campagne";

const CLE_ESPACE = "magic-trims.espace";

const CLE_SECTION = "magic-trims.campagne.section";

/** Dernière section ouverte de la Campagne (gardée en changeant d'espace et après une partie), si elle existe encore. */
export function sectionMemorisee<T extends string>(sections: readonly T[], repli: T): T {
  try {
    const s = localStorage.getItem(CLE_SECTION);
    return sections.find((x) => x === s) ?? repli;
  } catch {
    return repli;
  }
}

export function memoriserSection(section: string): void {
  try {
    localStorage.setItem(CLE_SECTION, section);
  } catch {
    // Stockage indisponible : on continue sans mémoriser.
  }
}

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
