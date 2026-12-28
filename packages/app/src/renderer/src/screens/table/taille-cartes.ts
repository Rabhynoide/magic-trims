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
/** Largeur prise par le bloc des terrains en plus de ses cartes (trait et marge, comme dans table.css). */
const SEPARATION = 12;

/**
 * La rangée du bas : lignes nécessaires et, quand les deux blocs doivent passer à la ligne, nombre de colonnes
 * du bloc de gauche (celui qui répartit la largeur sur le moins de lignes).
 */
function blocsDuBas(largeur: number, w: number, [autres, terrains]: [number, number]): { lignes: number; colonnesAutres?: number } {
  const colonnes = (l: number) => Math.max(1, Math.floor((l + ECART) / (w + ECART)));
  if (autres === 0 || terrains === 0) {
    const n = autres + terrains;
    return { lignes: n === 0 ? 0 : Math.ceil(n / colonnes(largeur - (terrains ? SEPARATION : 0))) };
  }
  const total = Math.max(2, colonnes(largeur - SEPARATION));
  if (autres + terrains <= total) return { lignes: 1 };
  let meilleur = { lignes: Infinity, colonnesAutres: 1 };
  for (let c = 1; c < total; c++) {
    const lignes = Math.max(Math.ceil(autres / c), Math.ceil(terrains / (total - c)));
    if (lignes < meilleur.lignes) meilleur = { lignes, colonnesAutres: c };
  }
  return meilleur;
}

/** Taille minimale des créatures du joueur quand son champ de bataille est plus étroit que PETIT_CHAMP (choix du user). */
const PLANCHER: Taille = { w: 56, h: 64 };
const PETIT_CHAMP = 700;

export function tailleVignettes(largeur: number, hauteur: number, creatures: number, bas: [autres: number, terrains: number], max = 170, plancher = false): { creature: Taille; bas: Taille; colonnesAutres?: number } {
  const essai = (w: number) => {
    const bw = Math.min(w, BAS_MAX);
    const lignes = (n: number, l: number) => (n === 0 ? 0 : Math.ceil(n / Math.max(1, Math.floor((largeur + ECART) / (l + ECART)))));
    const lc = lignes(creatures, w);
    const { lignes: lb, colonnesAutres } = blocsDuBas(largeur, bw, bas);
    const bh = Math.max(Math.round(bw * BAS), BAS_HAUT);
    const interLignes = Math.max(0, lc + lb - 1) * ECART;
    const tient = lc * w * CREATURE_MIN + lb * bh + interLignes <= hauteur;
    // La hauteur restante va aux créatures.
    const voulue = Math.max(w * CREATURE, CREATURE_HAUT);
    const hc = lc === 0 ? Math.round(voulue) : Math.round(Math.min(voulue, (hauteur - lb * bh - interLignes) / lc));
    return { tient, uneLigne: lc <= 1 && lb <= 1, colonnesAutres, creature: { w, h: Math.max(hc, Math.round(w * CREATURE_MIN)) }, bas: { w: bw, h: bh } };
  };
  const resultat = (t: ReturnType<typeof essai>) => {
    // Petite fenêtre, sur son propre champ de bataille : les créatures ne descendent pas sous le plancher, quitte à faire défiler.
    const petite = plancher && creatures > 0 && largeur < PETIT_CHAMP && t.creature.h < PLANCHER.h;
    const creature = petite ? { w: Math.max(PLANCHER.w, t.creature.w), h: Math.max(PLANCHER.h, t.creature.h) } : t.creature;
    return { creature, bas: t.bas, ...(t.colonnesAutres ? { colonnesAutres: t.colonnesAutres } : {}) };
  };
  for (let w = max; w >= LISIBLE; w--) {
    const t = essai(w);
    if (t.tient && t.uneLigne) return resultat(t);
  }
  for (let w = max; w > MIN; w--) {
    const t = essai(w);
    if (t.tient) return resultat(t);
  }
  return resultat(essai(MIN));
}
