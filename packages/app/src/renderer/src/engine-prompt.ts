import { enginePrompt, issueLink, type ResolvedDeck, type SupportCardData } from "@magic-trims/core";
import { session } from "./session";

async function buildPrompt(name: string, commanders: string, entries: { card: SupportCardData; quantity: number }[]): Promise<string> {
  const info = await window.magic?.appInfo().catch(() => undefined);
  return enginePrompt({ name, commanders, entries, ...(info ? { engine: { version: info.version, ...(info.commit ? { commit: info.commit } : {}), ...(info.engine !== undefined ? { engineVersion: info.engine } : {}) } } : {}) });
}

/** Copie dans le presse-papiers le « Prompt moteur » d'un deck (cartes que le moteur ne gère pas, à coller à Claude). */
export async function copyEnginePrompt(
  name: string,
  commanders: string,
  entries: { card: SupportCardData; quantity: number }[],
): Promise<void> {
  const text = await buildPrompt(name, commanders, entries);
  try {
    await navigator.clipboard.writeText(text);
    session.toast("Prompt moteur copié : colle-le à Claude.");
  } catch {
    session.toast("Copie impossible dans le presse-papiers.");
  }
}

/**
 * Ouvre dans le navigateur la page « nouvelle issue » du dépôt, titre et prompt déjà remplis (aucun jeton GitHub dans l'appli :
 * l'utilisateur valide avec son compte). Prompt trop long pour l'adresse : copié dans le presse-papiers, à coller.
 */
export async function openEnginePromptIssue(
  name: string,
  commanders: string,
  entries: { card: SupportCardData; quantity: number }[],
): Promise<void> {
  if (!window.magic) return;
  const text = await buildPrompt(name, commanders, entries);
  const link = issueLink(`Prompt moteur : ${name}`, text);
  if (link.needsClipboard) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      session.toast("Copie impossible dans le presse-papiers : utilise plutôt le bouton de copie du prompt.");
      return;
    }
  }
  try {
    await window.magic.openIssuePage(link.url);
    session.toast(
      link.needsClipboard
        ? "Prompt trop long pour l'adresse : il est copié, colle-le (Ctrl+V) dans l'issue ouverte dans ton navigateur."
        : "Issue préremplie ouverte dans ton navigateur : il ne reste qu'à la valider.",
    );
  } catch {
    session.toast("Ouverture du navigateur impossible.");
  }
}

/** Cartes d'un deck résolu (commandants compris). */
export function deckEntries(deck: ResolvedDeck): { card: SupportCardData; quantity: number }[] {
  return [...deck.commanders.map((card) => ({ card, quantity: 1 })), ...deck.cards];
}
