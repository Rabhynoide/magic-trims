import precons from "../../app/src/renderer/src/data/precons.json";

/**
 * Cartes des decks préconstruits officiels, telles que livrées avec cette version du serveur : le fichier
 * est inclus dans l'image (construction par esbuild), donc la liste « envoyée au déploiement » suit la
 * version du serveur. Une ligne = une carte (« 1 Sol Ring (c21) 263 »).
 */
export interface PreconALire {
  id: string;
  lines: string[];
}

export interface ListePrecons {
  /** Date de génération du fichier : change quand la liste change (le serveur refait alors son passage). */
  signature: string;
  decks: PreconALire[];
}

export function preconsLivres(): ListePrecons {
  const file = precons as { generatedAt: string; decks: { id: string; commanders: string[]; cards: string[] }[] };
  return {
    signature: file.generatedAt,
    decks: file.decks.map((d) => ({ id: d.id, lines: [...d.commanders, ...d.cards] })),
  };
}
