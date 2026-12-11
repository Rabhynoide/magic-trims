/**
 * Sleeves : dos de carte (propre à chaque joueur, vu par les autres). Images fournies par identité de couleur
 * (`assets/sleeves/<WUBRG>.webp`, réduites à 368 × 512), motifs dessinés en CSS, ou image du joueur (60 Ko au plus,
 * transmise aux autres). Le choix se fait par deck, dans le salon ; sans choix : l'identité du commandant.
 */
import { cleanSleeve, SLEEVE_IDENTITIES, SLEEVE_MAX_LENGTH, SLEEVE_PRESETS } from "@magic-trims/core";

const IMAGES = import.meta.glob<string>("./assets/sleeves/*.webp", { eager: true, query: "?url", import: "default" });

/** URL de l'image fournie pour une identité (`WU`, `C`…). */
export function identityImage(id: string): string | undefined {
  return IMAGES[`./assets/sleeves/${id}.webp`];
}

const NOMS: Record<string, string> = { W: "blanc", U: "bleu", B: "noir", R: "rouge", G: "vert" };

/** « Blanc-bleu (WU) », « Incolore », « Cinq couleurs (WUBRG) ». */
export function identityLabel(id: string): string {
  if (id === "C") return "Incolore";
  if (id.length === 5) return "Cinq couleurs (WUBRG)";
  const nom = [...id].map((c) => NOMS[c]).join("-");
  return `${nom[0]!.toUpperCase()}${nom.slice(1)} (${id})`;
}

export { SLEEVE_IDENTITIES };
export const SLEEVE_LABELS: Record<(typeof SLEEVE_PRESETS)[number], string> = {
  brun: "Brun",
  bleu: "Bleu",
  rouge: "Rouge",
  vert: "Vert",
  noir: "Noir",
  or: "Or",
  violet: "Violet",
  rayures: "Rayures",
  losanges: "Losanges",
  etoiles: "Étoiles",
};

const solid = (a: string, b: string) => `radial-gradient(circle at 50% 50%, ${a} 0 18%, transparent 19%), linear-gradient(135deg, ${b}, #0d0d12)`;

const CSS: Record<(typeof SLEEVE_PRESETS)[number], string> = {
  brun: solid("#8a5a2b", "#3b2a1a"),
  bleu: solid("#6fa0e0", "#1e3d78"),
  rouge: solid("#e07a6f", "#7a1e1e"),
  vert: solid("#7fcf8c", "#1e5a2c"),
  noir: solid("#a8a8b8", "#26262e"),
  or: solid("#f2d36b", "#7a5a14"),
  violet: solid("#c49be0", "#47226e"),
  rayures: "repeating-linear-gradient(45deg, #1f3a6b 0 8px, #e8d9a0 8px 11px, #1f3a6b 11px 19px)",
  losanges: "linear-gradient(45deg, #2b1a3d 25%, transparent 25% 75%, #2b1a3d 75%), linear-gradient(45deg, #2b1a3d 25%, #5a3a80 25% 75%, #2b1a3d 75%) 6px 6px / 12px 12px",
  etoiles: "radial-gradient(1.5px 1.5px at 25% 30%, #fff, transparent), radial-gradient(1px 1px at 70% 25%, #fff, transparent), radial-gradient(1.5px 1.5px at 40% 70%, #fff, transparent), radial-gradient(1px 1px at 80% 75%, #fff, transparent), linear-gradient(160deg, #1d2a55, #080b18)",
};

/** Valeur CSS `background` d'un sleeve valide, ou null (dos par défaut). Entrée non fiable : re-validée. */
export function sleeveCss(value: string | undefined | null): string | null {
  const v = cleanSleeve(value);
  if (!v) return null;
  if (v.startsWith("data:")) return `url("${v}") center / cover no-repeat`;
  if (v.startsWith("couleurs-")) {
    const url = identityImage(v.slice("couleurs-".length));
    return url ? `url("${url}") center / cover no-repeat` : null;
  }
  return CSS[v as keyof typeof CSS] ?? null;
}

const KEY = "magic-trims.sleeves-decks";

/** Sleeve choisi pour chaque deck (identifiant du deck → valeur) ; absent : celui de l'identité du commandant. */
function readChoices(): Record<string, string> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown;
    return raw && typeof raw === "object" ? (raw as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function deckSleeve(deckId: string): string | null {
  return cleanSleeve(readChoices()[deckId]) ?? null;
}

export function setDeckSleeve(deckId: string, value: string | null): void {
  const choices = readChoices();
  if (value) choices[deckId] = value;
  else delete choices[deckId];
  try {
    localStorage.setItem(KEY, JSON.stringify(choices));
  } catch {
    // Stockage plein : valable pour cette session seulement.
  }
}

/** Réduit une image (200 × 280 au plus, JPEG) jusqu'à tenir dans la taille permise ; null si ce n'est pas une image. */
export async function imageToSleeve(file: File): Promise<string | null> {
  if (!file.type.startsWith("image/")) return null;
  const bmp = await createImageBitmap(file);
  for (const [w, h, q] of [[200, 280, 0.85], [200, 280, 0.7], [160, 224, 0.6], [140, 196, 0.5]] as const) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    // « cover » : l'image remplit le dos sans être déformée.
    const k = Math.max(w / bmp.width, h / bmp.height);
    const dw = bmp.width * k;
    const dh = bmp.height * k;
    c.getContext("2d")!.drawImage(bmp, (w - dw) / 2, (h - dh) / 2, dw, dh);
    const url = c.toDataURL("image/jpeg", q);
    if (url.length <= SLEEVE_MAX_LENGTH) return url;
  }
  return null;
}
