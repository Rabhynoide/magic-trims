/**
 * Sleeves : dos de carte (propre à chaque joueur, vu par les autres). Les motifs sont dessinés en CSS : aucune
 * ressource officielle de Magic. Un sleeve « perso » est une petite image du joueur (60 Ko au plus, transmise aux autres).
 */
import { cleanSleeve, SLEEVE_MAX_LENGTH, SLEEVE_PRESETS } from "@magic-trims/core";

export const SLEEVE_LABELS: Record<(typeof SLEEVE_PRESETS)[number], string> = {
  brun: "Brun (par défaut)",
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
  return CSS[v as keyof typeof CSS] ?? null;
}

const KEY = "magic-trims.sleeve";

class SleeveStore {
  value: string | null = (() => {
    try {
      return cleanSleeve(localStorage.getItem(KEY)) ?? null;
    } catch {
      return null;
    }
  })();
  private listeners = new Set<() => void>();
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  get = () => this.value;
  set(value: string | null): void {
    this.value = value;
    try {
      if (value) localStorage.setItem(KEY, value);
      else localStorage.removeItem(KEY);
    } catch {
      // Valable pour cette session seulement.
    }
    for (const l of this.listeners) l();
  }
}

export const sleeveStore = new SleeveStore();

/** Réduit une image (140 × 200, JPEG) jusqu'à tenir dans la taille permise ; null si ce n'est pas une image. */
export async function imageToSleeve(file: File): Promise<string | null> {
  if (!file.type.startsWith("image/")) return null;
  const bmp = await createImageBitmap(file);
  for (const [w, h, q] of [[140, 200, 0.85], [140, 200, 0.6], [100, 143, 0.5]] as const) {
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
