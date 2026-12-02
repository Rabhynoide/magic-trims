/** Création d'une issue GitHub à partir du « Prompt moteur » d'un deck, sans jeton : on ouvre la page « nouvelle issue » préremplie. */

export const ISSUE_REPO = "Rabhynoide/magic-trims";
export const ISSUE_NEW_URL = `https://github.com/${ISSUE_REPO}/issues/new`;
/** Au-delà, l'adresse risque d'être refusée par GitHub (limite d'environ 8 000 caractères). */
export const ISSUE_MAX_URL = 8000;

export interface IssueLink {
  url: string;
  /** Le prompt est trop long pour l'adresse : il faut le copier dans le presse-papiers, l'utilisateur le colle. */
  needsClipboard: boolean;
}

/** Adresse de la page « nouvelle issue » (titre et corps encodés), avec un corps court si le prompt complet ne tient pas. */
export function issueLink(title: string, body: string, maxUrl: number = ISSUE_MAX_URL): IssueLink {
  const build = (b: string) => `${ISSUE_NEW_URL}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(b)}`;
  const full = build(body);
  if (full.length <= maxUrl) return { url: full, needsClipboard: false };
  return {
    url: build("Colle ici le prompt moteur (déjà copié dans le presse-papiers : Ctrl+V)."),
    needsClipboard: true,
  };
}

/** Seules les pages « nouvelle issue » du dépôt du projet peuvent être ouvertes par l'appli. */
export function isIssueUrl(url: string): boolean {
  return url === ISSUE_NEW_URL || url.startsWith(`${ISSUE_NEW_URL}?`);
}
