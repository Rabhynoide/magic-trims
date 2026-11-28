import { enginePrompt, type ResolvedDeck, type SupportCardData } from "@magic-trims/core";
import { session } from "./session";

/** Copie dans le presse-papiers le « Prompt moteur » d'un deck (cartes que le moteur ne gère pas, à coller à Claude). */
export async function copyEnginePrompt(
  name: string,
  commanders: string,
  entries: { card: SupportCardData; quantity: number }[],
): Promise<void> {
  const text = enginePrompt({ name, commanders, entries });
  try {
    await navigator.clipboard.writeText(text);
    session.toast("Prompt moteur copié : colle-le à Claude.");
  } catch {
    session.toast("Copie impossible dans le presse-papiers.");
  }
}

/** Cartes d'un deck résolu (commandants compris). */
export function deckEntries(deck: ResolvedDeck): { card: SupportCardData; quantity: number }[] {
  return [...deck.commanders.map((card) => ({ card, quantity: 1 })), ...deck.cards];
}
