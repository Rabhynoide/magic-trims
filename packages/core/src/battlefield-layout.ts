/**
 * Taille des cartes sur le champ de bataille de l'interface : la plus grande
 * largeur qui laisse chaque rangée (créatures, autres, terrains) tenir sur une
 * ligne dans la place disponible. Les cartes rapetissent au fur et à mesure que
 * le champ de bataille se remplit. Pure (pas de DOM) pour être testée ici.
 */

/** Format d'une carte : 63 × 88 mm. */
export const CARD_RATIO = 88 / 63;

export interface BattlefieldRowCount {
  /** Nombre de cartes de la rangée. */
  count: number;
  /** Dont engagées (tournées : plus larges à cause de leur marge). */
  tapped: number;
}

export interface BattlefieldLayoutOptions {
  /** Écart entre deux cartes et entre deux rangées (px). */
  gap?: number;
  /** Marge horizontale de chaque côté d'une carte engagée (px). */
  tappedMargin?: number;
  /** Hauteur prise par le séparateur entre deux rangées, en plus de l'écart (px). */
  rowSeparator?: number;
  /** Largeur minimale et maximale d'une carte (px). */
  min?: number;
  max?: number;
}

/** Largeur des cartes (px, entier) pour une zone de `width` × `height` px. */
export function battlefieldCardWidth(
  width: number,
  height: number,
  rows: BattlefieldRowCount[],
  options: BattlefieldLayoutOptions = {},
): number {
  const { gap = 6, tappedMargin = 14, rowSeparator = 7, min = 40, max = 160 } = options;
  const filled = rows.filter((r) => r.count > 0);
  if (filled.length === 0 || width <= 0 || height <= 0) return max;
  const fits = (w: number): boolean => {
    const h = w * CARD_RATIO;
    const rowsHeight = filled.length * h + (filled.length - 1) * (gap + rowSeparator);
    if (rowsHeight > height) return false;
    return filled.every((r) => r.count * w + r.tapped * 2 * tappedMargin + (r.count - 1) * gap <= width);
  };
  for (let w = max; w > min; w--) if (fits(w)) return w;
  return min;
}
