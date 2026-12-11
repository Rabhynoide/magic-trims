/**
 * Sleeves : dos de carte choisi par chaque joueur, vu par les autres sur sa bibliothèque et sa main.
 * Valeur : l'identifiant d'un motif prédéfini (dessiné par l'interface) ou une petite image (data URL).
 * Pur affichage : sans effet sur les règles.
 */

export const SLEEVE_PRESETS = ["brun", "bleu", "rouge", "vert", "noir", "or", "violet", "rayures", "losanges", "etoiles"] as const;

/** Taille maximale d'une image de sleeve transmise aux autres joueurs (caractères de la data URL). */
export const SLEEVE_MAX_LENGTH = 60_000;

const IMAGE_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;

/** Valeur de sleeve valide, ou `undefined` (dos par défaut). Le serveur ne fait pas confiance au client. */
export function cleanSleeve(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if ((SLEEVE_PRESETS as readonly string[]).includes(value)) return value;
  if (value.length <= SLEEVE_MAX_LENGTH && IMAGE_URL.test(value)) return value;
  return undefined;
}
