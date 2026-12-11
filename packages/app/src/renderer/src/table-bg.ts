/**
 * Fond de table (propre à ce PC) : « Par défaut » (fond de l'appli) ou une image fournie
 * (`assets/fonds/<id>.webp`, 1920 × 1088) ou une image choisie par le joueur, réduite puis gardée localement (data URL). Un réglage ancien (feutrine, ardoise…) revient à « Par défaut ».
 */

export type BackgroundId = "defaut" | "stone" | "wood" | "perso";

export interface BackgroundPrefs {
  id: BackgroundId;
  /** Image perso (data URL), seulement pour `perso`. */
  image: string | null;
}

export const BACKGROUNDS: { id: BackgroundId; label: string }[] = [
  { id: "defaut", label: "Par défaut" },
  { id: "stone", label: "Donjon en pierre" },
  { id: "wood", label: "Taverne en bois" },
  { id: "perso", label: "Mon image…" },
];

const KEY = "magic-trims.tableBackground";
const IDS = BACKGROUNDS.map((b) => b.id) as string[];

/** Valeur CSS `background` du fond choisi, ou null pour le fond par défaut de l'appli. `images` : URL par identifiant (`table-bg-images.ts`). */
export function backgroundCss(prefs: BackgroundPrefs, images: Record<string, string>): string | null {
  if (prefs.id === "defaut") return null;
  if (prefs.id === "perso") return prefs.image && prefs.image.startsWith("data:image/") ? `url("${prefs.image}") center / cover no-repeat` : null;
  const url = images[prefs.id];
  return url ? `url("${url}") center / cover no-repeat` : null;
}

export function parseBackgroundPrefs(raw: string | null): BackgroundPrefs {
  try {
    const p = JSON.parse(raw ?? "null") as Partial<BackgroundPrefs> | null;
    if (p && typeof p.id === "string" && IDS.includes(p.id)) return { id: p.id as BackgroundId, image: typeof p.image === "string" ? p.image : null };
  } catch {
    // Réglage illisible : fond par défaut.
  }
  return { id: "defaut", image: null };
}

class BackgroundStore {
  prefs: BackgroundPrefs = (() => {
    try {
      return parseBackgroundPrefs(localStorage.getItem(KEY));
    } catch {
      return parseBackgroundPrefs(null);
    }
  })();
  private listeners = new Set<() => void>();
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  getPrefs = () => this.prefs;
  set(prefs: BackgroundPrefs) {
    this.prefs = prefs;
    try {
      localStorage.setItem(KEY, JSON.stringify(prefs));
    } catch {
      // Stockage indisponible : valable pour cette session.
    }
    for (const l of this.listeners) l();
  }
}

export const tableBackground = new BackgroundStore();

/** Lit une image choisie, la réduit (1600 px max) et la renvoie en JPEG data URL, ou null si ce n'est pas une image. */
export async function imageToDataUrl(file: File, maxSide = 1600): Promise<string | null> {
  if (!file.type.startsWith("image/")) return null;
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.8);
}
