/**
 * Effets sonores et volumes (propres à ce PC).
 *
 * Les sons sont synthétisés (Web Audio) : aucun fichier embarqué, aucune ressource officielle de
 * Magic. Volumes séparés pour les effets et la musique ; le son de priorité garde son réglage
 * (`sound.ts`).
 */
import type { SfxName } from "./sfx-map";

const KEY = "magic-trims.audio";

export interface AudioPrefs {
  effects: boolean;
  /** 0 à 1. */
  effectsVolume: number;
  music: boolean;
  /** 0 à 1. */
  musicVolume: number;
  /** Morceaux intégrés (CC0) ou fichiers du dossier choisi par le joueur. */
  musicSource: "integree" | "dossier";
}

const DEFAULTS: AudioPrefs = { effects: true, effectsVolume: 0.5, music: false, musicVolume: 0.3, musicSource: "integree" };

const clamp = (n: unknown, d: number) => (typeof n === "number" && isFinite(n) ? Math.min(1, Math.max(0, n)) : d);

function load(): AudioPrefs {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<AudioPrefs> | null;
    if (!p) return DEFAULTS;
    return {
      effects: typeof p.effects === "boolean" ? p.effects : DEFAULTS.effects,
      effectsVolume: clamp(p.effectsVolume, DEFAULTS.effectsVolume),
      music: typeof p.music === "boolean" ? p.music : DEFAULTS.music,
      musicVolume: clamp(p.musicVolume, DEFAULTS.musicVolume),
      musicSource: p.musicSource === "dossier" ? "dossier" : "integree",
    };
  } catch {
    return DEFAULTS;
  }
}

/** Une note : fréquence, début (s), durée (s), forme d'onde, gain relatif, glissando éventuel vers une autre fréquence. */
type Note = [freq: number, at: number, dur: number, type: OscillatorType, gain: number, to?: number];

const NOTES: Record<SfxName, Note[]> = {
  draw: [[1400, 0, 0.07, "triangle", 0.25, 700]],
  play: [[180, 0, 0.12, "sine", 0.5, 90], [520, 0, 0.06, "triangle", 0.2]],
  cast: [[392, 0, 0.12, "sine", 0.3], [587, 0.07, 0.12, "sine", 0.3], [784, 0.14, 0.22, "sine", 0.3]],
  damage: [[220, 0, 0.18, "sawtooth", 0.3, 70]],
  heal: [[523, 0, 0.12, "sine", 0.3], [784, 0.1, 0.25, "sine", 0.3]],
  death: [[300, 0, 0.35, "square", 0.18, 60]],
  exile: [[900, 0, 0.45, "sine", 0.25, 200], [905, 0, 0.45, "sine", 0.2, 210]],
  tap: [[260, 0, 0.05, "triangle", 0.3, 180]],
  victory: [[523, 0, 0.15, "triangle", 0.35], [659, 0.15, 0.15, "triangle", 0.35], [784, 0.3, 0.15, "triangle", 0.35], [1047, 0.45, 0.5, "triangle", 0.35]],
  defeat: [[392, 0, 0.25, "triangle", 0.3], [330, 0.25, 0.25, "triangle", 0.3], [262, 0.5, 0.6, "triangle", 0.3]],
};

class Audio {
  prefs: AudioPrefs = load();
  private listeners = new Set<() => void>();
  private ctx: AudioContext | null = null;
  private last = new Map<SfxName, number>();

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  getPrefs = () => this.prefs;

  setPrefs(patch: Partial<AudioPrefs>): void {
    this.prefs = { ...this.prefs, ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.prefs));
    } catch {
      // Valable pour cette session seulement.
    }
    for (const l of this.listeners) l();
  }

  context(): AudioContext {
    this.ctx ??= new AudioContext();
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  /** Joue un effet, sauf s'ils sont coupés ou si le même vient d'être joué (60 ms). */
  play(name: SfxName, force = false, now = Date.now()): void {
    if (!force && (!this.prefs.effects || this.prefs.effectsVolume <= 0)) return;
    if (now - (this.last.get(name) ?? 0) < 60) return;
    this.last.set(name, now);
    try {
      const ctx = this.context();
      const t0 = ctx.currentTime + 0.01;
      for (const [freq, at, dur, type, g, to] of NOTES[name]) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        const t = t0 + at;
        osc.frequency.setValueAtTime(freq, t);
        if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, g * this.prefs.effectsVolume), t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + dur + 0.05);
      }
    } catch {
      // Pas d'audio disponible : silence.
    }
  }
}

export const audio = new Audio();
