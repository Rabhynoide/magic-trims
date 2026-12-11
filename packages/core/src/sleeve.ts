/**
 * Sleeves : dos de carte choisi par chaque joueur, vu par les autres sur sa bibliothèque et sa main.
 * Valeur : l'identifiant d'un motif prédéfini (dessiné par l'interface), d'une image fournie par identité de
 * couleur (`couleurs-WU`, `couleurs-C`…), ou une petite image du joueur (data URL).
 * Pur affichage : sans effet sur les règles.
 */
import type { ResolvedDeck } from "./deck/resolve.js";

export const SLEEVE_PRESETS = ["brun", "bleu", "rouge", "vert", "noir", "or", "violet", "rayures", "losanges", "etoiles"] as const;

const WUBRG = "WUBRG";

/** Les 32 identités de couleur (ordre WUBRG, `C` = incolore), chacune avec son image de sleeve dans l'appli. */
export const SLEEVE_IDENTITIES: readonly string[] = (() => {
  const out: string[] = [];
  for (let mask = 1; mask < 32; mask++) out.push([...WUBRG].filter((_, i) => mask & (1 << i)).join(""));
  out.sort((a, b) => a.length - b.length || order(a) - order(b));
  return ["C", ...out];
})();

function order(id: string): number {
  return [...id].reduce((n, c) => n * 6 + WUBRG.indexOf(c) + 1, 0);
}

/** Identifiant du sleeve d'une identité de couleur (lettres dans n'importe quel ordre ; vide = incolore). */
export function identitySleeve(colors: Iterable<string>): string {
  const set = new Set([...colors].join("").toUpperCase());
  const id = [...WUBRG].filter((c) => set.has(c)).join("");
  return `couleurs-${id || "C"}`;
}

/** Sleeve par défaut d'un deck : celui de l'identité de couleur de son ou ses commandants. */
export function defaultSleeve(deck: Pick<ResolvedDeck, "commanders">): string {
  return identitySleeve(deck.commanders.flatMap((c) => c.colorIdentity ?? []));
}

/** Taille maximale d'une image de sleeve transmise aux autres joueurs (caractères de la data URL). */
export const SLEEVE_MAX_LENGTH = 60_000;

const IMAGE_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
const IDENTITY = /^couleurs-(C|W?U?B?R?G?)$/;

/** Valeur de sleeve valide, ou `undefined` (dos par défaut). Le serveur ne fait pas confiance au client. */
export function cleanSleeve(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if ((SLEEVE_PRESETS as readonly string[]).includes(value)) return value;
  if (IDENTITY.test(value) && value !== "couleurs-") return value;
  if (value.length <= SLEEVE_MAX_LENGTH && IMAGE_URL.test(value)) return value;
  return undefined;
}
