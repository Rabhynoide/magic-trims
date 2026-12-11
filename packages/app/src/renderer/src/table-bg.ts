/**
 * Fond de table (propre à ce PC) : « Par défaut » (fond de l'appli) ou une image fournie
 * (`assets/fonds/<id>.webp`, 1920 × 1088). Un réglage ancien (feutrine, ardoise, image perso…) revient à « Par défaut ».
 */

export type BackgroundId = "defaut" | "stone" | "wood";

export interface BackgroundPrefs {
  id: BackgroundId;
}

export const BACKGROUNDS: { id: BackgroundId; label: string }[] = [
  { id: "defaut", label: "Par défaut" },
  { id: "stone", label: "Donjon en pierre" },
  { id: "wood", label: "Taverne en bois" },
];

const KEY = "magic-trims.tableBackground";
const IDS = BACKGROUNDS.map((b) => b.id) as string[];

/** Valeur CSS `background` du fond choisi, ou null pour le fond par défaut de l'appli. `images` : URL par identifiant (`table-bg-images.ts`). */
export function backgroundCss(prefs: BackgroundPrefs, images: Record<string, string>): string | null {
  if (prefs.id === "defaut") return null;
  const url = images[prefs.id];
  return url ? `url("${url}") center / cover no-repeat` : null;
}

export function parseBackgroundPrefs(raw: string | null): BackgroundPrefs {
  try {
    const p = JSON.parse(raw ?? "null") as Partial<BackgroundPrefs> | null;
    if (p && typeof p.id === "string" && IDS.includes(p.id)) return { id: p.id as BackgroundId };
  } catch {
    // Réglage illisible : fond par défaut.
  }
  return { id: "defaut" };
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
