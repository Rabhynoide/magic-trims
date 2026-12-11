/**
 * Réglage des animations de la table (propre à ce PC, comme le son de priorité).
 *  - « full » : tout (pioche, cartes qui volent, secousse) ;
 *  - « reduced » : seulement de brefs fondus et les chiffres de dégâts ;
 *  - « off » : aucune animation.
 * Par défaut « reduced » si le système demande de réduire les animations.
 */
export type AnimationLevel = "full" | "reduced" | "off";

const KEY = "magic-trims.animations";
const LEVELS: AnimationLevel[] = ["full", "reduced", "off"];

function load(): AnimationLevel {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw && (LEVELS as string[]).includes(raw)) return raw as AnimationLevel;
  } catch {
    // Stockage indisponible : réglage par défaut.
  }
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches ? "reduced" : "full";
}

class AnimationPrefs {
  level: AnimationLevel = load();
  private listeners = new Set<() => void>();

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  getLevel = () => this.level;

  setLevel(level: AnimationLevel): void {
    this.level = level;
    try {
      localStorage.setItem(KEY, level);
    } catch {
      // Valable pour cette session seulement.
    }
    for (const l of this.listeners) l();
  }
}

export const animationPrefs = new AnimationPrefs();
