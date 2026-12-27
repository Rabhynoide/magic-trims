import { battlefieldCardWidth } from "@magic-trims/core";

type Rangee = { count: number; tapped: number };

const RATIO = 88 / 63;
const ECART = 6;
/** Séparateur entre deux rangées (trait et marge), en plus de l'écart. */
const SEPARATEUR = 7;
/** Sous cette largeur, mieux vaut des rangées sur plusieurs lignes. */
const LISIBLE = 40;
const MIN = 28;

/** Lignes prises par une rangée quand elle peut se replier (cartes engagées, plus larges, à la fin). */
function lignes(r: Rangee, w: number, largeur: number): number {
  let n = 1;
  let x = 0;
  for (let i = 0; i < r.count; i++) {
    const l = i < r.count - r.tapped ? w : w * RATIO;
    if (x > 0 && x + l > largeur) {
      n++;
      x = 0;
    }
    x += l + ECART;
  }
  return n;
}

/**
 * Largeur des cartes d'un adversaire. Comme pour soi, chaque rangée tient sur une ligne tant que les cartes restent
 * lisibles ; sinon (table à cinq, champ bien rempli), les rangées se replient et les cartes gardent la plus grande
 * taille qui évite de défiler.
 */
export function largeurCartesAdversaire(largeur: number, hauteur: number, rangees: Rangee[]): number {
  const uneLigne = battlefieldCardWidth(largeur, hauteur, rangees, { min: MIN, max: 130 });
  if (uneLigne >= LISIBLE) return uneLigne;
  const pleines = rangees.filter((r) => r.count > 0);
  for (let w = LISIBLE; w > uneLigne; w--) {
    const total = pleines.reduce((n, r) => n + lignes(r, w, largeur), 0);
    if (total * w * RATIO + (total - 1) * ECART + (pleines.length - 1) * SEPARATEUR <= hauteur) return w;
  }
  return uneLigne;
}
