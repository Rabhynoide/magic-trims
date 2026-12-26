import { nextRandom } from "../rng.js";
import { CHANCE_EXCLUSIVE_PRECON, ESSAIS_EQUILIBRE_COULEURS, POIDS_EXCLUSIVE_PAR_RARETE } from "./reglages.js";
import type { IndexBoosters } from "./donnees.js";
import type { BoosterTire, CarteTiree, EditionBooster, FeuilleBooster, Rarete } from "./types.js";

/**
 * Tirage d'un booster réel d'une édition, déterministe : même graine, même booster.
 * Le serveur choisit la graine (jamais le client) et la garde avec le booster ouvert.
 *
 * Le booster suit la fiche du produit de l'édition (voir `EditionBooster.produit`) : variantes pondérées,
 * feuilles de cartes pondérées par carte, sans doublon dans une feuille. Pas de finition foil : une feuille
 * foil donne la carte, sans la finition. Les cartes bannies ou illégales en Commander sont tirées comme les autres.
 */
export interface OptionsTirage {
  /** Chance d'une carte exclusive de préconstruit (valeur de départ : `CHANCE_EXCLUSIVE_PRECON`). */
  chanceExclusive?: number;
}

class Alea {
  private etat: number;
  constructor(graine: number) {
    // La graine passe par un brassage : deux graines voisines (1, 2, 3…) ne donnent pas des tirages voisins.
    let e = (graine | 0) ^ 0x9e3779b9;
    for (let i = 0; i < 4; i++) e = nextRandom(e).state;
    this.etat = e;
  }
  suivant(): number {
    const r = nextRandom(this.etat);
    this.etat = r.state;
    return r.value;
  }
  entier(max: number): number {
    return Math.floor(this.suivant() * max);
  }
}

function indexPondere(poids: number[], alea: Alea): number {
  let total = 0;
  for (const p of poids) total += p;
  let x = alea.suivant() * total;
  for (let i = 0; i < poids.length; i++) {
    x -= poids[i]!;
    if (x < 0) return i;
  }
  return poids.length - 1;
}

const TOUTES_COULEURS = 31;

/** Tire `n` cartes d'une feuille (indices de carte de l'édition). */
function tirerDansFeuille(ed: EditionBooster, f: FeuilleBooster, n: number, alea: Alea): number[] {
  const nb = f.p.length / 2;
  const essais = f.e && n >= 5 ? ESSAIS_EQUILIBRE_COULEURS : 1;
  // Couleurs présentes dans la feuille : on n'exige que celles-là.
  let presentes = 0;
  if (essais > 1) for (let i = 0; i < nb; i++) presentes |= couleursDe(ed, f.p[2 * i]!);
  presentes &= TOUTES_COULEURS;
  let dernier: number[] = [];
  for (let essai = 0; essai < essais; essai++) {
    const origine: number[] = [];
    for (let i = 0; i < nb; i++) origine.push(f.p[2 * i + 1]!);
    let poids = origine.slice();
    const tires: number[] = [];
    let couleurs = 0;
    for (let k = 0; k < n; k++) {
      const i = indexPondere(poids, alea);
      tires.push(f.p[2 * i]!);
      couleurs |= couleursDe(ed, f.p[2 * i]!);
      if (!f.d) {
        poids[i] = 0;
        // Feuille épuisée (moins de cartes que demandé) : on remet toutes les cartes.
        if (poids.every((p) => p === 0)) poids = origine.slice();
      }
    }
    dernier = tires;
    if ((couleurs & presentes) === presentes) break;
  }
  return dernier;
}

function couleursDe(ed: EditionBooster, indexCarte: number): number {
  const v = "0123456789abcdefghijklmnopqrstuv".indexOf(ed.k[indexCarte] ?? "0");
  return v < 0 ? 0 : v;
}

export function tirerBooster(index: IndexBoosters, codeEdition: string, graine: number, options: OptionsTirage = {}): BoosterTire {
  const ed = index.edition(codeEdition);
  if (!ed) throw new Error(`Édition inconnue : ${codeEdition}`);
  const noms = index.donnees.noms;
  const alea = new Alea(graine);
  const variante = ed.variantes[indexPondere(ed.variantes.map((v) => v[0]), alea)]!;
  const cartes: CarteTiree[] = [];
  // Ordre des feuilles stable (celui du fichier) pour que la graine donne toujours le même booster.
  for (const [nomFeuille, nombre] of Object.entries(variante[1])) {
    const f = ed.feuilles[nomFeuille];
    if (!f) continue;
    for (const i of tirerDansFeuille(ed, f, nombre, alea)) {
      cartes.push({ nom: noms[ed.n[i]!] ?? "", rarete: (ed.r[i] ?? "s") as Rarete, edition: ed.code, numero: ed.c[i] ?? "" });
    }
  }
  // Carte exclusive d'un préconstruit : remplace une carte du booster.
  const exclusives = index.exclusivesDe(ed.code);
  const chance = options.chanceExclusive ?? CHANCE_EXCLUSIVE_PRECON;
  if (exclusives.length > 0 && chance > 0) {
    // Les deux tirages sont toujours faits, pour que le reste du booster ne change pas avec la chance réglée.
    const x = alea.suivant();
    const choix = indexPondere(exclusives.map((e) => POIDS_EXCLUSIVE_PAR_RARETE[e.rarete] ?? 1), alea);
    const exclusive = exclusives[choix]!;
    if (x < chance) {
      const memeRarete = cartes.map((c, i) => (c.rarete === exclusive.rarete ? i : -1)).filter((i) => i >= 0);
      const autres = cartes.map((c, i) => (c.rarete !== "b" ? i : -1)).filter((i) => i >= 0);
      const candidats = memeRarete.length > 0 ? memeRarete : autres;
      if (candidats.length > 0) {
        const pos = candidats[alea.entier(candidats.length)]!;
        cartes[pos] = { nom: exclusive.nom, rarete: exclusive.rarete, edition: exclusive.precon, numero: exclusive.numero, exclusivePrecon: true };
      }
    }
  }
  return { edition: ed.code, cartes };
}
