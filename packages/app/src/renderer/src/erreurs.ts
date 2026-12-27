/** Panne de réseau, quel que soit le mot employé par Node ou Chromium. */
const RESEAU = /fetch failed|failed to fetch|network|ENOTFOUND|EAI_AGAIN|ECONN|ENETUNREACH|ETIMEDOUT/i;

/**
 * Texte d'une erreur, lisible par le joueur : sans l'enveloppe qu'Electron ajoute aux erreurs du processus principal
 * (« Error invoking remote method… »), et en français pour une panne de réseau.
 */
export function texteErreur(err: unknown): string {
  const brut = err instanceof Error ? err.message : String(err);
  const texte = brut.replace(/^Error invoking remote method '[^']*': /, "").replace(/^\w*Error: /, "");
  return RESEAU.test(texte) ? "pas de réponse, vérifie ta connexion à Internet." : texte;
}
