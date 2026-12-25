/**
 * Quel mana de la réserve est dépensé (601.2h, 602.2b) : quand la réserve contient plus de mana que le coût, c'est au joueur de dire
 * lequel part et lequel reste. La question n'est posée que si les réponses diffèrent vraiment (couleur, mana neige, mana qui porte un effet).
 */
import { formatMana, manaRestrictionLabel, MANA_TYPES, MANA_ORIGINS, type ManaOrigin, emptyPool, payFromPool, type CostSymbol, type ManaPool, type ManaType } from "./mana.js";
import { askReplacementChoice } from "./replacement.js";
import type { PlayerState } from "./types.js";

type Reserve = NonNullable<PlayerState["restrictedMana"]>[number];
type Porteur = NonNullable<PlayerState["manaRiders"]>[number];
/** Un mana de la réserve, avec ce qui le distingue des autres de la même couleur. */
interface Unite { mana: ManaType; reserve?: Reserve; porteur?: Porteur; neige: boolean }
/** Les mana interchangeables. */
interface Sorte { id: string; label: string; unites: Unite[]; mana: ManaType; reserve?: Reserve; porteur?: Porteur; neige: boolean }

export interface Paiement { cost: CostSymbol[]; x: number; extraGeneric: number; snowAnyColor: boolean }
export interface Depense { spent: ManaType[]; life: number; snowSpent: ManaType[]; riders: Porteur[]; /** Mana dépensé par sorte de source (Trésor, artefact…). */ origin: Partial<Record<ManaOrigin, number>> }

/** Nombre maximal de répartitions examinées (garde-fou : au-delà, la proposition automatique est gardée). */
const LIMITE = 1000;
/** Au-delà de ce nombre de réponses, on demande d'abord combien de mana de chaque sorte dépenser. */
const MAX_OPTIONS = 6;

function unitesDe(actor: PlayerState, reserves: Reserve[]): Unite[] {
  const out: Unite[] = reserves.map((r) => ({ mana: r.mana, reserve: r, neige: false }));
  for (const m of MANA_TYPES) {
    const n = actor.manaPool[m];
    const porteurs = (actor.manaRiders ?? []).filter((r) => r.mana === m);
    const neige = Math.min(actor.snowMana?.[m] ?? 0, n);
    for (let i = 0; i < n; i++) out.push({ mana: m, neige: i >= n - neige, ...(porteurs[i] ? { porteur: porteurs[i]! } : {}) });
  }
  return out;
}

function sortesDe(unites: Unite[]): Sorte[] {
  const sortes = new Map<string, Sorte>();
  for (const u of unites) {
    const id = [u.mana, u.neige ? "neige" : "", u.porteur ? `${u.porteur.rider}/${u.porteur.sourceId}` : "", u.reserve ? JSON.stringify(u.reserve) : ""].join("|");
    const notes = [u.neige ? "neige" : "", u.porteur?.sourceName ?? "", u.reserve ? `réservé : ${manaRestrictionLabel(u.reserve)}` : ""].filter(Boolean);
    const sorte = sortes.get(id) ?? { ...u, id, label: `${formatMana([u.mana])}${notes.length > 0 ? ` (${notes.join(", ")})` : ""}`, unites: [] };
    sorte.unites.push(u);
    sortes.set(id, sorte);
  }
  return [...sortes.values()];
}

const cle = (v: number[]): string => v.join(",");

/** Dépenser `b` plutôt que `a` laisse toujours une meilleure réserve : la question serait sans intérêt. */
function mieuxDepenser(b: Sorte, a: Sorte, neigeCompte: boolean): boolean {
  if (a.mana !== b.mana || a.porteur?.rider !== b.porteur?.rider || a.porteur?.sourceId !== b.porteur?.sourceId) return false;
  if (!a.reserve && b.reserve) return b.reserve.persistTurn === undefined && (!a.neige || !neigeCompte);
  return a.reserve === b.reserve && a.neige && !b.neige && !neigeCompte;
}

/** Paie exactement avec ces mana (tous dépensés), ou `null`. */
function payerAvec(sortes: Sorte[], v: number[], p: Paiement, life: number): Extract<ReturnType<typeof payFromPool>, { ok: true }> | null {
  const pool: ManaPool = emptyPool();
  const neige: ManaPool = emptyPool();
  sortes.forEach((s, i) => {
    pool[s.mana] += v[i]!;
    if (s.neige) neige[s.mana] += v[i]!;
  });
  const r = payFromPool(pool, p.cost, p.x, p.extraGeneric, neige, p.snowAnyColor);
  return r.ok && r.life === life && MANA_TYPES.every((m) => r.pool[m] === 0) ? r : null;
}

/** Toutes les façons de prendre `total` mana parmi ces sortes ; `null` s'il y en a trop. */
function repartitions(sortes: Sorte[], total: number): number[][] | null {
  let faites: number[][] = [[]];
  let reste = sortes.reduce((n, s) => n + s.unites.length, 0);
  for (const s of sortes) {
    reste -= s.unites.length;
    const suite: number[][] = [];
    for (const v of faites) {
      const pris = v.reduce((a, b) => a + b, 0);
      for (let n = Math.max(0, total - pris - reste); n <= Math.min(s.unites.length, total - pris); n++) suite.push([...v, n]);
    }
    if (suite.length > LIMITE) return null;
    faites = suite;
  }
  return faites;
}

/** Réponses déjà calculées : la même réserve et le même coût reviennent à chaque rejeu de l'action et à chaque essai d'un bot. */
const dejaVues = new Map<string, number[][]>();

/** Les répartitions légales qui méritent d'être proposées (sans celles qu'une autre rend sans intérêt). */
function reponses(sortes: Sorte[], total: number, paiement: Paiement, life: number, neigeCompte: boolean): number[][] {
  const memo = JSON.stringify([sortes.map((s) => [s.id, s.unites.length]), total, paiement, life, neigeCompte]);
  const connue = dejaVues.get(memo);
  if (connue) return connue;
  const legales = (repartitions(sortes, total) ?? []).filter((v) => payerAvec(sortes, v, paiement, life));
  const cles = new Set(legales.map(cle));
  const options = legales.filter(
    (v) => !sortes.some((a, i) => v[i]! > 0 && sortes.some((b, j) => {
      if (i === j || v[j]! >= b.unites.length || !mieuxDepenser(b, a, neigeCompte)) return false;
      return cles.has(cle(v.map((n, k) => (k === i ? n - 1 : k === j ? n + 1 : n))));
    })),
  );
  if (dejaVues.size >= 50) dejaVues.clear();
  dejaVues.set(memo, options);
  return options;
}

/**
 * Dépense le mana du coût dans la réserve du joueur. `propose` est le paiement automatique (déjà vérifié), `utile` dit si l'effet porté
 * par un mana sert à ce sort (Opal Palace : le commandant ; Arena of Glory : une créature). `neigeCompte` : le sort regarde le mana {S} dépensé.
 */
export function depenserMana(
  actor: PlayerState,
  reserves: Reserve[],
  paiement: Paiement,
  propose: { spent: ManaType[]; life: number; snowSpent: ManaType[] },
  what: string,
  utile: (r: Porteur) => boolean,
  neigeCompte: boolean,
  /** Essai de légalité (la réponse n'y change rien) ou bot : pas de question. */
  sansQuestion = false,
): Depense {
  const sortes = sortesDe(unitesDe(actor, reserves));
  const total = propose.spent.length;
  // La proposition : le mana réservé d'abord, puis celui dont l'effet sert ; le mana neige et les effets inutiles à ce sort restent.
  const rang = (s: Sorte) => (s.reserve ? 0 : s.porteur ? (utile(s.porteur) ? 1 : 3) : 2) + (s.neige ? 4 : 0);
  const auto = sortes.map(() => 0);
  const prendre = (liste: ManaType[], neige: boolean | null) => {
    for (const m of liste) {
      const i = sortes
        .map((s, k) => ({ s, k }))
        .filter(({ s, k }) => s.mana === m && auto[k]! < s.unites.length && (neige === null || s.neige === neige))
        .sort((a, b) => rang(a.s) - rang(b.s))[0]?.k;
      if (i !== undefined) auto[i]!++;
    }
  };
  const horsNeige = [...propose.spent];
  for (const m of propose.snowSpent) horsNeige.splice(horsNeige.indexOf(m), 1);
  prendre(propose.snowSpent, true);
  prendre(horsNeige, null);

  let choisi = auto;
  const enTout = sortes.reduce((n, s) => n + s.unites.length, 0);
  if (!sansQuestion && total > 0 && total < enTout && sortes.length > 1) {
    let options = reponses(sortes, total, paiement, propose.life, neigeCompte);
    if (options.length > 0) choisi = options.find((v) => cle(v) === cle(auto)) ?? options[0]!;
    // Beaucoup de réponses possibles : une sorte de mana après l'autre.
    for (let i = 0; i < sortes.length && options.length > MAX_OPTIONS; i++) {
      const nombres = [...new Set(options.map((v) => v[i]!))].sort((a, b) => a - b);
      if (nombres.length < 2) continue;
      const n = Number(askReplacementChoice(actor.id, `Combien de ${sortes[i]!.label} dépenser pour ${what} ?`, nombres.map((k) => ({ id: String(k), label: String(k) })), String(choisi[i])));
      options = options.filter((v) => v[i] === n);
      choisi = options.find((v) => cle(v) === cle(choisi)) ?? options[0]!;
    }
    if (options.length > 1) {
      const texte = (v: number[]) => sortes.flatMap((s, i) => (v[i]! > 0 ? [`${v[i]! > 1 ? `${v[i]} × ` : ""}${s.label}`] : [])).join(" + ");
      const garde = (v: number[]) => sortes.map((s, i) => s.unites.length - v[i]!);
      const id = askReplacementChoice(actor.id, `Quel mana dépenser pour ${what} ?`, options.map((v) => ({ id: cle(v), label: `${texte(v)}, garder ${texte(garde(v))}` })), cle(choisi));
      choisi = options.find((v) => cle(v) === id)!;
    }
  }

  const paye = cle(choisi) === cle(auto) ? propose : payerAvec(sortes, choisi, paiement, propose.life)!;
  const partis = sortes.flatMap((s, i) => s.unites.slice(0, choisi[i]!));
  const pool = { ...actor.manaPool };
  const snow = actor.snowMana ? { ...actor.snowMana } : undefined;
  for (const u of partis) {
    if (!u.reserve) pool[u.mana] -= 1;
    if (u.neige && snow) snow[u.mana] = Math.max(0, snow[u.mana] - 1);
  }
  // Mana d'un Trésor, d'un artefact, d'une créature, d'un Désert, d'une Caverne : le joueur dépense en priorité celui qui compte (approximation, `ecarts.md`).
  const origin: Partial<Record<ManaOrigin, number>> = {};
  if (actor.originMana) {
    for (const o of MANA_ORIGINS) {
      const reserve = actor.originMana[o];
      if (!reserve) continue;
      for (const m of MANA_TYPES) {
        const pris = Math.min(reserve[m], partis.filter((u) => !u.reserve && u.mana === m).length);
        if (pris > 0) origin[o] = (origin[o] ?? 0) + pris;
        reserve[m] = Math.min(reserve[m] - pris, pool[m]);
      }
    }
  }
  actor.manaPool = pool;
  if (snow) actor.snowMana = snow;
  if (reserves.length > 0) actor.restrictedMana = actor.restrictedMana!.filter((r) => !partis.some((u) => u.reserve === r));
  if (actor.manaRiders) {
    actor.manaRiders = actor.manaRiders.filter((r) => !partis.some((u) => u.porteur === r));
    if (actor.manaRiders.length === 0) delete actor.manaRiders;
  }
  return { spent: paye.spent, life: paye.life, snowSpent: paye.snowSpent, riders: partis.flatMap((u) => (u.porteur && utile(u.porteur) ? [u.porteur] : [])), origin };
}
