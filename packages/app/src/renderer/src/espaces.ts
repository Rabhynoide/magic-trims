/**
 * Les deux espaces de l'appli : « Partie libre » (l'appli actuelle, hors ligne possible) et « Campagne »
 * (en ligne, decks et collection à part). Tant que la Campagne n'est pas jouable, son espace reste caché.
 */
export type Espace = "libre" | "campagne";

/**
 * INTERRUPTEUR UNIQUE : passer à `true` quand la Campagne est jouable, pour tous les joueurs.
 * Pour tester en local sans changer le code : `localStorage.setItem("magic-trims.campagne", "1")` puis relancer.
 */
export const CAMPAGNE_OUVERTE_A_TOUS = false;

const CLE_TEST = "magic-trims.campagne";
const CLE_ESPACE = "magic-trims.espace";

export function campagneVisible(): boolean {
  if (CAMPAGNE_OUVERTE_A_TOUS) return true;
  try {
    return localStorage.getItem(CLE_TEST) === "1";
  } catch {
    return false;
  }
}

/** Dernier espace ouvert ; toujours « libre » si la Campagne est cachée. */
export function espaceMemorise(): Espace {
  if (!campagneVisible()) return "libre";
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

/**
 * Activation discrète pour l'essai (sans outils de développement) : Ctrl + Maj + Alt + K montre ou cache la Campagne
 * sur ce PC, puis recharge l'appli. Sans effet une fois `CAMPAGNE_OUVERTE_A_TOUS` passé à `true`.
 */
export function installerRaccourciCampagne(): void {
  window.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey && e.shiftKey && e.altKey && e.code === "KeyK")) return;
    e.preventDefault();
    try {
      if (localStorage.getItem(CLE_TEST) === "1") localStorage.removeItem(CLE_TEST);
      else localStorage.setItem(CLE_TEST, "1");
    } catch {
      return;
    }
    location.reload();
  });
}
