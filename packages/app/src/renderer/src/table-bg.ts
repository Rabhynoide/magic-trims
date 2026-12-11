/**
 * Fond de table (propre à ce PC). Les fonds sont générés en CSS : aucune ressource officielle de Magic.
 * Un fond « perso » est une image choisie par le joueur, réduite puis gardée localement (data URL).
 */

export type BackgroundId = "defaut" | "feutre-vert" | "feutre-bleu" | "feutre-rouge" | "bois" | "ardoise" | "nuit" | "commandant" | "perso";

export interface BackgroundPrefs {
  id: BackgroundId;
  /** Image perso (data URL), seulement pour `perso`. */
  image: string | null;
}

export const BACKGROUNDS: { id: BackgroundId; label: string }[] = [
  { id: "defaut", label: "Par défaut" },
  { id: "feutre-vert", label: "Feutrine verte" },
  { id: "feutre-bleu", label: "Feutrine bleue" },
  { id: "feutre-rouge", label: "Feutrine rouge" },
  { id: "bois", label: "Bois" },
  { id: "ardoise", label: "Ardoise" },
  { id: "nuit", label: "Nuit étoilée" },
  { id: "commandant", label: "Couleurs de mon commandant" },
  { id: "perso", label: "Mon image…" },
];

const KEY = "magic-trims.tableBackground";
const IDS = BACKGROUNDS.map((b) => b.id) as string[];

/** Légère trame de feutrine : deux voiles de points fins par-dessus un dégradé. */
const GRAIN = "radial-gradient(rgba(255,255,255,0.045) 1px, transparent 1px) 0 0 / 3px 3px, radial-gradient(rgba(0,0,0,0.12) 1px, transparent 1px) 1px 1px / 3px 3px";
const felt = (a: string, b: string) => `${GRAIN}, radial-gradient(ellipse at 50% 40%, ${a} 0%, ${b} 100%)`;

/** Couleur Magic → teinte douce et sombre (le texte et les cartes doivent rester lisibles). */
const MANA_TINT: Record<string, string> = { W: "#8d866a", U: "#27508a", B: "#3b3446", R: "#8a3426", G: "#2f6a3c" };

/** Dégradé aux couleurs (identité) du commandant ; gris neutre si aucune. */
export function commanderGradient(identity: string[]): string {
  const tints = [...new Set(identity)].map((c) => MANA_TINT[c]).filter(Boolean) as string[];
  if (tints.length === 0) return felt("#3a3d45", "#1b1d22");
  if (tints.length === 1) return felt(tints[0]!, "#14161c");
  const stops = tints.map((t, i) => `${t} ${Math.round((i / (tints.length - 1)) * 100)}%`).join(", ");
  return `linear-gradient(135deg, ${stops}), #14161c`;
}

const FIXED: Partial<Record<BackgroundId, string>> = {
  "feutre-vert": felt("#2f7a45", "#123a20"),
  "feutre-bleu": felt("#2d5a94", "#0f2342"),
  "feutre-rouge": felt("#8e3030", "#3a1010"),
  bois: "repeating-linear-gradient(92deg, rgba(0,0,0,0.10) 0 2px, transparent 2px 9px), repeating-linear-gradient(88deg, rgba(255,255,255,0.04) 0 1px, transparent 1px 23px), linear-gradient(180deg, #6b4a2c, #4a3019)",
  ardoise: "radial-gradient(ellipse at 30% 20%, #4a505c 0%, #23262d 100%)",
  nuit: "radial-gradient(1.5px 1.5px at 20% 30%, #fff9, transparent), radial-gradient(1px 1px at 70% 20%, #fff8, transparent), radial-gradient(1.5px 1.5px at 45% 75%, #fff9, transparent), radial-gradient(1px 1px at 85% 65%, #fff7, transparent), radial-gradient(ellipse at 50% 0%, #1d2a55 0%, #080b18 100%)",
};

/** Valeur CSS `background` du fond choisi, ou null pour le fond par défaut de l'appli. */
export function backgroundCss(prefs: BackgroundPrefs, commanderIdentity: string[] = []): string | null {
  if (prefs.id === "commandant") return commanderGradient(commanderIdentity);
  if (prefs.id === "perso") return prefs.image && prefs.image.startsWith("data:image/") ? `url("${prefs.image}") center / cover no-repeat` : null;
  return FIXED[prefs.id] ?? null;
}

export function parseBackgroundPrefs(raw: string | null): BackgroundPrefs {
  try {
    const p = JSON.parse(raw ?? "null") as Partial<BackgroundPrefs> | null;
    if (p && typeof p.id === "string" && IDS.includes(p.id)) {
      return { id: p.id as BackgroundId, image: typeof p.image === "string" ? p.image : null };
    }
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
  set(prefs: BackgroundPrefs): boolean {
    this.prefs = prefs;
    let ok = true;
    try {
      localStorage.setItem(KEY, JSON.stringify(prefs));
    } catch {
      ok = false; // Trop gros ou stockage indisponible : valable pour cette session.
    }
    for (const l of this.listeners) l();
    return ok;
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
