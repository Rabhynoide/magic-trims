import type { CardData } from "@magic-trims/core";
import { localizer } from "../localization";
import type { SavedDeck } from "../storage";

/** Illustration seule (art_crop Scryfall) d'une carte, sinon `null`. */
export function illustration(card: CardData | undefined): string | null {
  if (!card) return null;
  const images = card.image ?? card.faces?.[0]?.image;
  if (!images) return null;
  return images.artCrop ?? images.normal.replace("/normal/", "/art_crop/");
}

export const illustrationDeck = (deck: SavedDeck | undefined) => illustration(deck?.deck.commanders[0]);

/** Identité de couleur des commandants, dans l'ordre WUBRG (« C » : incolore). */
export function couleurs(deck: SavedDeck): string[] {
  const ids = new Set(deck.deck.commanders.flatMap((c) => c.colorIdentity));
  const ordre = ["W", "U", "B", "R", "G"].filter((c) => ids.has(c));
  return ordre.length > 0 ? ordre : ["C"];
}

/** Noms des commandants, dans la langue des cartes si elle est connue. */
export const commandants = (deck: SavedDeck) =>
  deck.deck.commanders.map((c) => localizer.card(c).localized?.name ?? c.name).join(" & ");
