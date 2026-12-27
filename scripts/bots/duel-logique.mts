// Logique pure (sans Node) du duel ancien bot contre nouveau (scripts/bots/duel.mts). Testée dans packages/core/test/duel.test.ts.
import { planDecks } from "./classement-logique.mjs";

/**
 * Une paire : les mêmes decks et le même tirage (graine) joués deux fois, les deux bots échangeant leurs places.
 * `nouveau[i]` dit si la place `i` est tenue par le nouveau bot ; à la première partie une place sur deux à partir de
 * la première, à la seconde l'inverse : chaque deck est joué une fois par chaque bot.
 */
export const placesNouveau = (joueurs: number, partie: 0 | 1): boolean[] => Array.from({ length: joueurs }, (_, i) => i % 2 === partie);

/**
 * Les decks (indices) et la graine de chacune des `paires` paires. Reproductible, et un nombre plus grand prolonge le même plan.
 * `miroir` : tous les joueurs d'une table ont le même deck (tous les decks passent avant qu'un deck revienne) ; entre deux decks de
 * force inégale, c'est le deck qui gagne les deux parties et la paire n'apprend rien sur les bots.
 */
export function planPaires(nbDecks: number, joueurs: number, paires: number, graine: number, miroir = false): { ordre: number[]; graine: number }[] {
  if (miroir) {
    return planDecks(nbDecks, 1, Math.ceil(paires / nbDecks), graine)
      .slice(0, paires)
      .map((p, k) => ({ ordre: Array.from({ length: joueurs }, () => p.ordre[0]!), graine: (graine * 7 + k * 13 + 1) >>> 0 }));
  }
  const tables = Math.ceil(nbDecks / joueurs);
  return planDecks(nbDecks, joueurs, Math.ceil(paires / tables), graine)
    .slice(0, paires)
    .map((p, k) => ({ ordre: p.ordre, graine: (graine * 7 + k * 13 + 1) >>> 0 }));
}

/** La part d'une partie qui revient au nouveau bot : 1 s'il gagne, 0 sinon ; sans vainqueur, sa part des places. */
export function partNouveau(vainqueurs: number[], nouveau: boolean[]): number {
  if (!vainqueurs.length) return nouveau.filter(Boolean).length / nouveau.length;
  return vainqueurs.filter((i) => nouveau[i]).length / vainqueurs.length;
}

/** Bornes du test séquentiel pour 5 % de risque d'erreur de chaque côté : ln(0,95 / 0,05). */
export const BORNE = Math.log(19);
/** Paires au moins avant de conclure : en dessous, la dispersion des résultats est trop mal connue. */
export const PAIRES_MIN = 40;

export type Verdict = "meilleur" | "pas-de-gain" | "indecis";

export interface Bilan {
  paires: number;
  /** Part des victoires du nouveau bot (0,5 = à égalité) et son intervalle à 95 %. */
  score: number;
  bas: number;
  haut: number;
  /** Logarithme du rapport de vraisemblance « gagne `gain` de plus » contre « à égalité ». */
  llr: number;
  verdict: Verdict;
}

/**
 * Test séquentiel (SPRT généralisé, approximation normale) sur les scores des paires (part du nouveau bot, de 0 à 1) :
 * « le nouveau bot n'est pas meilleur » (50 %) contre « il atteint 50 % + `gain` ». On compte une demi-paire perdue et une
 * demi-paire gagnée fictives : des paires toutes identiques ne donnent pas une dispersion nulle.
 */
export function bilan(scores: number[], gain: number): Bilan {
  const n = scores.length;
  const moyenne = (scores.reduce((s, x) => s + x, 0) + 0.5) / (n + 1);
  const variance = (scores.reduce((s, x) => s + (x - moyenne) ** 2, 0) + 0.5 * (moyenne ** 2 + (1 - moyenne) ** 2)) / (n + 1);
  const score = n ? scores.reduce((s, x) => s + x, 0) / n : 0.5;
  const marge = 1.96 * Math.sqrt(variance / Math.max(1, n));
  const llr = ((n + 1) * gain * (2 * moyenne - 1 - gain)) / (2 * variance);
  const verdict: Verdict = n < PAIRES_MIN ? "indecis" : llr >= BORNE ? "meilleur" : llr <= -BORNE ? "pas-de-gain" : "indecis";
  return { paires: n, score, bas: Math.max(0, score - marge), haut: Math.min(1, score + marge), llr, verdict };
}

/**
 * Le bilan au premier point d'arrêt, les paires prises dans l'ordre du plan (et non dans l'ordre où elles finissent : les
 * parties courtes finiraient d'abord et fausseraient le test) ; `undefined` marque une paire pas encore finie, on s'arrête là.
 */
export function arret(scores: (number | undefined)[], gain: number): Bilan {
  const faits: number[] = [];
  for (const s of scores) {
    if (s === undefined) break;
    faits.push(s);
    if (faits.length >= PAIRES_MIN) {
      const b = bilan(faits, gain);
      if (b.verdict !== "indecis") return b;
    }
  }
  return bilan(faits, gain);
}

/** Écart d'Elo correspondant à un score (borné pour les scores de 0 ou 1). */
export const elo = (score: number): number => Math.round(400 * Math.log10(Math.max(0.001, Math.min(0.999, score)) / (1 - Math.max(0.001, Math.min(0.999, score)))));
