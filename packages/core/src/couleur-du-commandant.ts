/**
 * « If ~ is your commander, choose a color before the game begins. ~ is the chosen color. » (Clara Oswald, The Prismatic Piper, Faceless One ; 903.4b, 607.2p) :
 * le choix vaut pour construire le deck et pendant toute la partie, dans toutes les zones, et compte dans l'identité de couleur du commandant.
 */
import type { CardData } from "./types.js";

const COULEURS = ["W", "U", "B", "R", "G"] as const;
const RE_COULEUR_AVANT_LA_PARTIE = /^(?:[^\n"—]+ — )?If [^\n"]+? is your commander, choose a color before the game begins\. [^\n"]+ is the chosen color\.$/m;

export const choisitSaCouleur = (carte: CardData | undefined): boolean => RE_COULEUR_AVANT_LA_PARTIE.test(carte?.oracleText ?? "") && carte!.colorIdentity.length === 0;

/**
 * La couleur choisie de chacun de ces commandants d'après le deck : celle dont le plus de cartes ont besoin. Absente si toutes les cartes tiennent déjà
 * dans l'identité des autres commandants (le joueur la choisit alors en début de partie).
 */
export function couleursChoisies(commandants: readonly CardData[], cartes: readonly { colorIdentity: string[]; quantity?: number }[]): Map<string, string> {
  const choisies = new Map<string, string>();
  const identite = new Set(commandants.flatMap((c) => c.colorIdentity));
  for (const c of commandants) {
    if (!choisitSaCouleur(c)) continue;
    const besoin = (k: string) => cartes.reduce((n, x) => n + (x.colorIdentity.includes(k) ? (x.quantity ?? 1) : 0), 0);
    const [couleur] = COULEURS.filter((k) => !identite.has(k) && besoin(k) > 0).sort((a, b) => besoin(b) - besoin(a));
    if (!couleur) continue;
    choisies.set(c.id, couleur);
    identite.add(couleur);
  }
  return choisies;
}

/** L'identité de couleur d'un deck, couleurs choisies comprises. */
export function identiteDuDeck(commandants: readonly CardData[], cartes: readonly { colorIdentity: string[]; quantity?: number }[]): Set<string> {
  return new Set([...commandants.flatMap((c) => c.colorIdentity), ...couleursChoisies(commandants, cartes).values()]);
}

/** Les données de ce commandant une fois sa couleur choisie (sa capacité caractéristique vaut dans toutes les zones, 604.3). */
export function avecCouleurChoisie(cardData: Record<string, CardData>, carte: CardData, couleur: string): string {
  const id = `${carte.id}#couleur:${couleur}`;
  cardData[id] ??= { ...carte, id, colors: [couleur], colorIdentity: [couleur] };
  return id;
}
