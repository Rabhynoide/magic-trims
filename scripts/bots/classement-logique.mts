// Logique pure (sans Node) du classement des decks et des niveaux de bot (scripts/bots/classement.mts).
// Testée dans packages/core/test/classement.test.ts.

export const mulberry = (a: number) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** Intervalle de Wilson à 95 % d'une proportion (w réussites sur n essais), en proportion. */
export function wilson(w: number, n: number, z = 1.96): { bas: number; haut: number } {
  if (n <= 0) return { bas: 0, haut: 1 };
  const p = w / n, z2 = z * z, d = 1 + z2 / n;
  const c = (p + z2 / (2 * n)) / d, m = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / d;
  return { bas: Math.max(0, c - m), haut: Math.min(1, c + m) };
}

// --- Mode « decks » ------------------------------------------------------------------------------------
export interface PartieDecks { cle: string; ordre: number[] }

/** Plan des parties : à chaque ronde, les decks sont mélangés puis répartis en tables de `joueurs` (la dernière est complétée par des decks tirés au hasard). Reproductible : même graine, même plan. */
export function planDecks(nbDecks: number, joueurs: number, rondes: number, graine: number): PartieDecks[] {
  const plan: PartieDecks[] = [];
  for (let r = 0; r < rondes; r++) {
    const rnd = mulberry(graine * 31 + r * 7919 + 17);
    const melange = Array.from({ length: nbDecks }, (_, i) => i);
    for (let i = melange.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [melange[i], melange[j]] = [melange[j]!, melange[i]!]; }
    for (let t = 0; t * joueurs < nbDecks; t++) {
      const table = melange.slice(t * joueurs, (t + 1) * joueurs);
      while (table.length < joueurs) { const c = Math.floor(rnd() * nbDecks); if (!table.includes(c)) table.push(c); }
      for (let i = table.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [table[i], table[j]] = [table[j]!, table[i]!]; }
      plan.push({ cle: `r${r}t${t}`, ordre: table });
    }
  }
  return plan;
}

export interface ResultatDecks { decks: string[]; vainqueurs: string[]; fin: string }
export interface ForceDeck { deck: string; parties: number; victoires: number; sansVainqueur: number; taux: number; bas: number; haut: number }

/** Taux de victoire de chaque deck sur toutes ses places (une partie sans vainqueur compte comme une non-victoire pour tous). */
export function forceDecks(resultats: ResultatDecks[], noms: string[]): ForceDeck[] {
  const acc = new Map(noms.map((n) => [n, { parties: 0, victoires: 0, sansVainqueur: 0 }]));
  for (const r of resultats) {
    for (const d of r.decks) {
      const a = acc.get(d);
      if (!a) continue;
      a.parties++;
      if (r.vainqueurs.includes(d)) a.victoires++;
      else if (!r.vainqueurs.length) a.sansVainqueur++;
    }
  }
  return noms.map((deck) => {
    const a = acc.get(deck)!;
    const { bas, haut } = wilson(a.victoires, a.parties);
    return { deck, ...a, taux: a.parties ? a.victoires / a.parties : 0, bas, haut };
  }).sort((x, y) => y.taux - x.taux || x.deck.localeCompare(y.deck));
}

/** Écart maximal au taux médian (en proportion) pour un deck de départ. */
const ECART_MAX = 0.06;

export interface Candidat extends ForceDeck { identite: string[] }

/**
 * Decks de départ : de 5 à 10 decks de niveau proche (à 6 points au plus de la médiane et dont l'intervalle touche celui du deck médian), de couleurs variées
 * (on ajoute d'abord ce qui apporte une couleur ou une identité encore absente, puis le plus proche du niveau médian).
 */
export function proposerDepart(forces: Candidat[], min = 5, max = 10): { choisis: Candidat[]; mediane: number } {
  const avecParties = forces.filter((f) => f.parties > 0);
  if (!avecParties.length) return { choisis: [], mediane: 0 };
  const tries = [...avecParties].sort((a, b) => a.taux - b.taux);
  const mediane = tries[Math.floor(tries.length / 2)]!.taux;
  const pivot = tries[Math.floor(tries.length / 2)]!;
  // Niveau proche : à 6 points de la médiane au plus (les intervalles seuls sont trop larges : ils laissaient passer des decks à 17 % ou 32 % pour une médiane à 23 %).
  let proches = avecParties.filter((f) => Math.abs(f.taux - mediane) <= ECART_MAX && f.haut >= pivot.bas && f.bas <= pivot.haut);
  if (proches.length < min) proches = [...avecParties].sort((a, b) => Math.abs(a.taux - mediane) - Math.abs(b.taux - mediane)).slice(0, min + 3);
  const couleurs = new Set<string>(), identites = new Set<string>();
  const choisis: Candidat[] = [];
  const reste = [...proches];
  while (choisis.length < max && reste.length) {
    const score = (c: Candidat) => c.identite.filter((x) => !couleurs.has(x)).length * 10 + (identites.has(c.identite.join("")) ? 0 : 3);
    reste.sort((a, b) => score(b) - score(a) || Math.abs(a.taux - mediane) - Math.abs(b.taux - mediane) || a.deck.localeCompare(b.deck));
    const c = reste.shift()!;
    if (choisis.length >= min && score(c) === 0) break;
    choisis.push(c);
    c.identite.forEach((x) => couleurs.add(x));
    identites.add(c.identite.join(""));
  }
  return { choisis, mediane };
}

// --- Mode « niveaux » : Elo des niveaux de bot -----------------------------------------------------------
export interface ResultatNiveaux { niveaux: string[]; vainqueurs: string[]; fin: string }

/**
 * Elo par maximum de vraisemblance (Bradley-Terry, algorithme MM) : le vainqueur d'une partie à plusieurs « bat » chacun des autres joueurs.
 * Les parties sans vainqueur sont ignorées. Échelle d'Elo (400 / ln 10), ancrée : le niveau d'ancrage vaut `ancre` points.
 */
export function eloNiveaux(resultats: ResultatNiveaux[], niveaux: string[], ancrage: string, ancre = 1000): Record<string, number> {
  const idx = new Map(niveaux.map((n, i) => [n, i]));
  const n = niveaux.length;
  const victoires = Array<number>(n).fill(0);
  const duels = Array.from({ length: n }, () => Array<number>(n).fill(0));
  for (const r of resultats) {
    const v = r.vainqueurs.length === 1 ? idx.get(r.vainqueurs[0]!) : undefined;
    if (v === undefined) continue;
    for (const nom of r.niveaux) {
      const j = idx.get(nom)!;
      if (j === v) continue;
      victoires[v]!++;
      duels[v]![j]!++;
      duels[j]![v]!++;
    }
  }
  let force = Array<number>(n).fill(1);
  for (let it = 0; it < 500; it++) {
    const suivante = force.map((fi, i) => {
      let den = 0;
      for (let j = 0; j < n; j++) if (j !== i && duels[i]![j]) den += duels[i]![j]! / (fi + force[j]!);
      return den > 0 ? Math.max(victoires[i]!, 0.5) / den : fi; // 0,5 : un niveau sans victoire garde une force finie
    });
    const g = Math.exp(suivante.reduce((s, x) => s + Math.log(x), 0) / n);
    force = suivante.map((x) => x / g);
  }
  const k = 400 / Math.LN10, a = Math.log(force[idx.get(ancrage) ?? 0]!);
  return Object.fromEntries(niveaux.map((nom, i) => [nom, Math.round(ancre + k * (Math.log(force[i]!) - a))]));
}

/** Elo et intervalle à 95 % par rééchantillonnage des parties (bootstrap). */
export function eloAvecMarge(resultats: ResultatNiveaux[], niveaux: string[], ancrage: string, tirages = 200, graine = 1): Record<string, { elo: number; bas: number; haut: number }> {
  const base = eloNiveaux(resultats, niveaux, ancrage);
  const rnd = mulberry(graine);
  const echantillons: Record<string, number[]> = Object.fromEntries(niveaux.map((n) => [n, []]));
  for (let t = 0; t < tirages && resultats.length; t++) {
    const tire = Array.from({ length: resultats.length }, () => resultats[Math.floor(rnd() * resultats.length)]!);
    const e = eloNiveaux(tire, niveaux, ancrage);
    for (const n of niveaux) echantillons[n]!.push(e[n]!);
  }
  return Object.fromEntries(niveaux.map((n) => {
    const s = echantillons[n]!.sort((a, b) => a - b);
    return [n, { elo: base[n]!, bas: s.length ? s[Math.floor(s.length * 0.025)]! : base[n]!, haut: s.length ? s[Math.min(s.length - 1, Math.floor(s.length * 0.975))]! : base[n]! }];
  }));
}
