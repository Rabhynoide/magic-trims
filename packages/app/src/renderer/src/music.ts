/**
 * Musique d'ambiance : morceaux CC0 intégrés (assets/musique/LICENCES.md) ou fichiers d'un dossier choisi par
 * le joueur. Joue en boucle (ordre mélangé) pendant la partie ; désactivée par défaut, volume séparé des effets.
 */
import grotte from "./assets/musique/grotte-de-cristal.mp3";
import { pisteSuivante } from "./music-liste";
import foret from "./assets/musique/foret-sombre.mp3";

export interface Piste {
  nom: string;
  /** Morceau intégré : son adresse ; sinon le nom du fichier dans le dossier du joueur. */
  url?: string;
  fichier?: string;
}

export const PISTES_INTEGREES: Piste[] = [
  { nom: "Grotte de cristal", url: grotte },
  { nom: "Forêt sombre", url: foret },
];

export type DossierMusique = { chemin: string; fichiers: string[] } | null;

export class LecteurMusique {
  private el: HTMLAudioElement | null = null;
  private courante: number | null = null;
  private blobUrl: string | null = null;
  private actif = false;
  private pistes: Piste[] = PISTES_INTEGREES;

  /** Démarre ou met à jour (liste de morceaux, volume) ; ne relance pas un morceau déjà en cours. */
  demarrer(pistes: Piste[], volume: number): void {
    const memesPistes = pistes.length === this.pistes.length && pistes.every((p, i) => p.url === this.pistes[i]!.url && p.fichier === this.pistes[i]!.fichier);
    this.pistes = pistes;
    this.actif = true;
    this.el ??= (() => {
      const a = new Audio();
      a.addEventListener("ended", () => void this.suivante());
      a.addEventListener("error", () => this.actif && setTimeout(() => void this.suivante(), 2000));
      return a;
    })();
    this.el.volume = Math.min(1, Math.max(0, volume));
    if (!memesPistes) {
      this.el.pause();
      this.courante = null;
    }
    if (this.el.paused) void this.suivante();
  }

  volume(v: number): void {
    if (this.el) this.el.volume = Math.min(1, Math.max(0, v));
  }

  arreter(): void {
    this.actif = false;
    this.el?.pause();
    if (this.blobUrl) {
      URL.revokeObjectURL(this.blobUrl);
      this.blobUrl = null;
    }
  }

  private async suivante(): Promise<void> {
    const el = this.el;
    if (!el || !this.actif || this.pistes.length === 0) return;
    const n = pisteSuivante(this.pistes.length, this.courante);
    const piste = this.pistes[n]!;
    let src = piste.url ?? null;
    if (!src && piste.fichier) {
      const octets = await (window.magic?.musique.lire(piste.fichier) ?? Promise.resolve(null)).catch(() => null);
      if (!this.actif) return;
      if (octets) {
        if (this.blobUrl) URL.revokeObjectURL(this.blobUrl);
        this.blobUrl = URL.createObjectURL(new Blob([octets]));
        src = this.blobUrl;
      }
    }
    this.courante = n;
    if (!src) {
      // Fichier illisible : on passe au suivant (sans boucle serrée s'il n'y en a qu'un).
      if (this.pistes.length > 1) setTimeout(() => void this.suivante(), 500);
      return;
    }
    el.src = src;
    void el.play().catch(() => undefined);
  }
}
