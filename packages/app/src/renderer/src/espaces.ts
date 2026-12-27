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

/** Pages hors partie. « depart » : choix du préconstruit de départ de la Campagne. */
export type Page = "accueil" | "decks" | "historique" | "collection" | "boutique" | "classement" | "depart";

const PAGES: Record<Espace, readonly Page[]> = {
  libre: ["accueil", "decks", "historique"],
  campagne: ["accueil", "decks", "collection", "boutique", "classement", "depart"],
};

/** En changeant de mode, on reste sur la même page si elle existe dans l'autre, sinon retour à l'accueil. */
export const pageDansEspace = (page: Page, espace: Espace): Page => (PAGES[espace].includes(page) ? page : "accueil");

/** Page ouverte : gardée pendant une partie (l'accueil est démonté), oubliée à la fermeture de l'appli. */
let pageOuverte: Page = "accueil";
export const pageMemorisee = () => pageOuverte;
export const memoriserPage = (page: Page) => {
  pageOuverte = page;
};
