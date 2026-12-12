/** Choix du morceau suivant de la musique d'ambiance (logique pure). */

/** Indice du morceau suivant : au hasard, mais jamais le même deux fois de suite quand il y en a plusieurs. */
export function pisteSuivante(total: number, courante: number | null, random = Math.random): number {
  if (total <= 1) return 0;
  let n = Math.floor(random() * total);
  if (n === courante) n = (n + 1) % total;
  return n;
}
