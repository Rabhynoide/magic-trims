/**
 * Taille des vignettes du champ de bataille : deux rangées (créatures ; terrains et autres permanents), chacune sur une
 * ligne tant que les vignettes restent lisibles. La hauteur d'une vignette est libre (l'illustration se recadre).
 */
export interface Taille {
  w: number;
  h: number;
}

/** Écart entre deux vignettes (penchées quand elles sont engagées) et entre les rangées. */
export const ECART = 10;
/** Sous cette largeur, mieux vaut des rangées sur plusieurs lignes. */
const LISIBLE = 42;
const MIN = 34;
/** Hauteur sur largeur : souhaitée et minimale pour les créatures, fixe pour le reste. */
const CREATURE = 1.2;
const CREATURE_MIN = 0.78;
const BAS = 0.72;
const BAS_MAX = 120;
/** Hauteurs qu'une vignette étroite garde tant qu'il reste de la place : l'illustration reste reconnaissable. */
const CREATURE_HAUT = 84;
const BAS_HAUT = 46;

export function tailleVignettes(largeur: number, hauteur: number, creatures: number, bas: number, max = 170): { creature: Taille; bas: Taille } {
  const essai = (w: number) => {
    const bw = Math.min(w, BAS_MAX);
    const lignes = (n: number, l: number) => (n === 0 ? 0 : Math.ceil(n / Math.max(1, Math.floor((largeur + ECART) / (l + ECART)))));
    const lc = lignes(creatures, w);
    const lb = lignes(bas, bw);
    const bh = Math.max(Math.round(bw * BAS), BAS_HAUT);
    const interLignes = Math.max(0, lc + lb - 1) * ECART;
    const tient = lc * w * CREATURE_MIN + lb * bh + interLignes <= hauteur;
    // La hauteur restante va aux créatures.
    const voulue = Math.max(w * CREATURE, CREATURE_HAUT);
    const hc = lc === 0 ? Math.round(voulue) : Math.round(Math.min(voulue, (hauteur - lb * bh - interLignes) / lc));
    return { tient, uneLigne: lc <= 1 && lb <= 1, creature: { w, h: Math.max(hc, Math.round(w * CREATURE_MIN)) }, bas: { w: bw, h: bh } };
  };
  for (let w = max; w >= LISIBLE; w--) {
    const t = essai(w);
    if (t.tient && t.uneLigne) return { creature: t.creature, bas: t.bas };
  }
  for (let w = max; w > MIN; w--) {
    const t = essai(w);
    if (t.tient) return { creature: t.creature, bas: t.bas };
  }
  const t = essai(MIN);
  return { creature: t.creature, bas: t.bas };
}
