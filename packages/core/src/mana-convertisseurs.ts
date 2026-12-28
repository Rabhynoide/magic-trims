/**
 * Capacités de mana qui coûtent elles-mêmes du mana : Signets (« {1}, {T}: Add {U}{B}. »), terrains filtres (« {U/B}, {T}: Add {U}{U},
 * {U}{B}, or {B}{B}. »), Prophetic Prism. Elles s'activent pendant le paiement d'un coût (601.2g, 602.2b, 605.3a), payées avec le mana
 * des autres sources (#1143). Le paiement automatique ne s'en sert que si les sources ordinaires ne suffisent pas.
 */
import type { ManaSource } from "./actions.js";
import type { ActivatedAbility } from "./activated.js";
import { MANA_TYPES, parseManaCost, payFromPool, type CostSymbol, type ManaPool, type ManaType } from "./mana.js";
import type { CoutPaye } from "./mana-regle.js";
import { activationRestriction, activationsRestreintes, grantedTo, lostPrintedAbilities } from "./statics.js";
import { CANT_ACTIVATE, CANT_ACTIVATE_NONMANA, DETAINED } from "./text.js";
import { objetInterdit } from "./interdits-objet.js";
import { textBoxOf, withLayerScope } from "./layers.js";
import { abilitiesOf } from "./triggers.js";
import { lifeLocked } from "./reducer-permanents.js";
import { faceTypeLine, findManaSource, manaDirect, manaTapSick, type SourceDirecte } from "./reducer-mana.js";
import type { CardData, CardInstance, CardInstanceId, GameState, PlayerState } from "./types.js";

export interface Convertisseur {
  /** Rang de la capacité activée. */
  ability: number;
  /** Son coût de mana (en plus de {T}). */
  cout: string;
  symboles: CostSymbol[];
  /** Ce qu'elle peut ajouter : une possibilité par choix de couleurs. */
  produits: ManaType[][];
  /** « one mana of any color » : la couleur se choisit en l'activant. */
  couleur: boolean;
}

const COULEURS: ManaType[] = ["W", "U", "B", "R", "G"];
/** Au-delà (« five mana in any combination of colors »), la capacité reste à activer à la main. */
const MAX_PRODUITS = 15;
/** Garde-fou de la recherche : positions examinées au plus par paiement. */
const MAX_POSITIONS = 1500;

function combinaisons(permis: ManaType[], n: number, debut = 0): ManaType[][] {
  if (n === 0) return [[]];
  return permis.slice(debut).flatMap((m, i) => combinaisons(permis, n - 1, debut + i).map((suite) => [m, ...suite]));
}

/** La capacité ne coûte-t-elle que du mana et {T}, sans condition ni autre effet que du mana ? */
function lire(a: ActivatedAbility, rang: number): Convertisseur | null {
  if (!a.mana || !a.cost.tap || !a.cost.mana || a.zone !== "battlefield") return null;
  const vide = (v: unknown) => !v || (Array.isArray(v) && v.length === 0);
  const simples = new Set(["text", "costText", "cost", "effects", "zone", "mana"]);
  if (!Object.entries(a).every(([k, v]) => simples.has(k) || vide(v))) return null;
  if (!Object.entries(a.cost).every(([k, v]) => k === "mana" || k === "tap" || vide(v))) return null;
  if (!Object.entries(a.effects).every(([k, v]) => k === "effects" || vide(v)) || a.effects.effects.length !== 1) return null;
  const symboles = parseManaCost(a.cost.mana);
  if (!symboles.every((s) => s.kind === "generic" || s.kind === "color" || s.kind === "hybrid")) return null;
  const e = a.effects.effects[0]!;
  const seulement = (...cles: string[]) => Object.entries(e).every(([k, v]) => k === "type" || cles.includes(k) || vide(v));
  let produits: ManaType[][] = [];
  if (e.type === "mana" && seulement("mana")) produits = [e.mana as ManaType[]];
  else if (e.type === "manaAny" && typeof e.count === "number" && seulement("count")) produits = COULEURS.map((c) => Array<ManaType>(e.count as number).fill(c));
  else if (e.type === "manaCombo" && typeof e.count === "number" && seulement("count", "allowed")) produits = combinaisons(e.allowed as ManaType[], e.count);
  if (produits.length === 0 || produits.length > MAX_PRODUITS) return null;
  return { ability: rang, cout: a.cost.mana, symboles, produits, couleur: e.type === "manaAny" };
}

const lus = new WeakMap<CardData, Convertisseur[][]>();

function imprimes(data: CardData | undefined, faceIndex: number): Convertisseur[] {
  if (!data) return [];
  let faces = lus.get(data);
  if (!faces) lus.set(data, (faces = []));
  return (faces[faceIndex] ??= abilitiesOf(data, faceIndex).activated.flatMap((a, i) => lire(a, i) ?? []));
}

/** Les capacités de mana payantes que ce permanent peut activer maintenant (vide s'il est engagé, malade, ou empêché). */
export function convertisseursDe(g: GameState, card: CardInstance): Convertisseur[] {
  if (card.tapped || card.faceDown || card.zone !== "battlefield") return [];
  const out = imprimes(g.cardData[card.cardId], card.faceIndex);
  if (out.length === 0 || manaTapSick(g, card) || lostPrintedAbilities(g, card) || textBoxOf(g, card)) return [];
  const muet = grantedTo(g, card).keywords;
  if (muet.includes(CANT_ACTIVATE) || muet.includes(CANT_ACTIVATE_NONMANA) || muet.includes(DETAINED) || objetInterdit(muet, "activerEngager")) return [];
  if (activationsRestreintes(g) && activationRestriction(g, card.controllerId, card, { mana: true, loyaute: false })) return [];
  return out;
}

export interface APayer {
  cost: CostSymbol[];
  x: number;
  extraGeneric: number;
  spell: CoutPaye | undefined;
  xCost: boolean;
}

interface Source {
  card: CardInstance;
  directs: SourceDirecte[];
  payants: Convertisseur[];
  /** Deux permanents de même clé sont interchangeables : un seul est essayé à chaque étape. */
  cle: string;
}

interface Position {
  libre: ManaPool;
  /** Mana réservé (106.6), utilisable pour ce coût mais pas pour activer une capacité payante. */
  reserve: ManaPool;
  prises: ReadonlySet<CardInstanceId>;
  /** Capacités payantes commencées, à payer (la dernière d'abord). */
  enCours: { source: Source; conv: Convertisseur; produit: ManaType[] }[];
  etapes: ManaSource[];
}

const plus = (pool: ManaPool, mana: readonly ManaType[]): ManaPool => {
  const out = { ...pool };
  for (const m of mana) out[m] += 1;
  return out;
};
const somme = (a: ManaPool, b: ManaPool): ManaPool => plus(a, MANA_TYPES.flatMap((m) => Array<ManaType>(b[m]).fill(m)));

/**
 * Les sources à engager, dans l'ordre, quand il faut une capacité de mana payante pour payer ce coût ; `null` si les sources ordinaires
 * suffisent, ou si aucun paiement n'est trouvé. L'état n'est pas modifié.
 */
export function planAvecConvertisseurs(g: GameState, actor: PlayerState, p: APayer, libre: ManaPool, reserve: ManaPool, exclude: CardInstanceId): ManaSource[] | null {
  // Le mana neige se suit source par source : ces coûts restent à payer avec les sources ordinaires.
  if (p.spell?.snowAnyColor || p.cost.some((s) => s.kind === "snow")) return null;
  const aMoi = actor.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.controllerId === actor.id && c.instanceId !== exclude && !c.tapped);
  if (!aMoi.some((c) => imprimes(g.cardData[c.cardId], c.faceIndex).length > 0)) return null;
  return withLayerScope(g, () => {
    const sources: Source[] = [];
    for (const card of aMoi) {
      const payants = convertisseursDe(g, card);
      const directs = manaDirect(g, actor, card, p.spell, p.xCost).filter((d) => !d.life || (!lifeLocked(g, actor.id) && d.life < actor.life));
      if (payants.length + directs.length === 0) continue;
      const terrain = /\bLand\b/.test(faceTypeLine(g, card, card.faceIndex));
      sources.push({ card, directs, payants, cle: JSON.stringify([terrain, directs, payants]) });
    }
    if (!sources.some((s) => s.payants.length > 0)) return null;
    if (ordinairesSuffisent(g, actor, p, libre, reserve, exclude, sources)) return null;
    return chercher(p, { libre, reserve, prises: new Set(), enCours: [], etapes: [] }, sources);
  });
}

/** Le paiement ordinaire (`payMana`, une source à la fois) irait-il au bout ? */
function ordinairesSuffisent(g: GameState, actor: PlayerState, p: APayer, libre: ManaPool, reserve: ManaPool, exclude: CardInstanceId, sources: Source[]): boolean {
  const prises = new Set<CardInstanceId>();
  let pool = somme(libre, reserve);
  for (;;) {
    const r = payFromPool(pool, p.cost, p.x, p.extraGeneric);
    if (r.ok) return true;
    const s = findManaSource(g, actor, r.need, exclude, p.spell, p.xCost, { pool, cost: p.cost, x: p.x, extraGeneric: p.extraGeneric }, prises);
    if (!s) return false;
    prises.add(s.card.instanceId);
    const d = sources.find((o) => o.card.instanceId === s.card.instanceId)?.directs.find((o) => o.choice === s.choice);
    if (!d) return false;
    pool = plus(plus(pool, d.mana), d.enPlus);
  }
}

/** Recherche en profondeur : à chaque étape, ce qui répond au mana qui manque (sources ordinaires d'abord, puis capacités payantes). */
function chercher(p: APayer, depart: Position, sources: Source[]): ManaSource[] | null {
  const vues = new Set<string>();
  let restantes = MAX_POSITIONS;
  const visiter = (pos: Position): ManaSource[] | null => {
    if (restantes-- <= 0) return null;
    const cle = JSON.stringify([pos.libre, pos.reserve, [...pos.prises].sort(), pos.enCours.map((e) => [e.source.card.instanceId, e.conv.ability, e.produit])]);
    if (vues.has(cle)) return null;
    vues.add(cle);

    const active = pos.enCours.at(-1);
    const r = active ? payFromPool(pos.libre, active.conv.symboles) : payFromPool(somme(pos.libre, pos.reserve), p.cost, p.x, p.extraGeneric);
    if (r.ok && !active) return pos.etapes;
    if (r.ok && active) {
      const { source, conv, produit } = active;
      const fini = visiter({
        ...pos,
        libre: plus(r.pool, produit),
        enCours: pos.enCours.slice(0, -1),
        etapes: [...pos.etapes, { cardId: source.card.instanceId, ability: conv.ability, mana: produit }],
      });
      if (fini) return fini;
    }
    // La capacité pourrait être payée par la réserve, mais avec un mana utile ailleurs : une autre source paie à sa place.
    const besoin = r.ok ? ({ kind: "any" } as const) : r.need;
    if (besoin.kind === "snow") return null;
    const convient = (mana: readonly ManaType[]) => besoin.kind === "any" || mana.some((m) => besoin.options.includes(m));
    const suites: { score: number; pos: Position }[] = [];
    const essayees = new Set<string>();
    for (const s of sources) {
      if (pos.prises.has(s.card.instanceId) || essayees.has(s.cle)) continue;
      essayees.add(s.cle);
      const prises = new Set(pos.prises).add(s.card.instanceId);
      for (const d of s.directs) {
        // Pour activer une capacité payante, le mana réservé ne compte pas.
        if (active && d.reserve) continue;
        if (!convient(d.mana) && !convient(d.enPlus)) continue;
        const incolore = besoin.kind === "any" && d.mana.every((m) => m === "C");
        suites.push({
          score: s.directs.length * 10 + d.rang + (incolore ? 0 : 1),
          pos: {
            ...pos,
            prises,
            libre: plus(d.reserve ? pos.libre : plus(pos.libre, d.mana), d.enPlus),
            reserve: d.reserve ? plus(pos.reserve, d.mana) : pos.reserve,
            etapes: [...pos.etapes, { cardId: s.card.instanceId, choice: d.choice }],
          },
        });
      }
      if (r.ok || pos.enCours.length >= 3) continue;
      for (const conv of s.payants) for (const produit of conv.produits) {
        if (convient(produit)) suites.push({ score: 1000 + conv.produits.length, pos: { ...pos, prises, enCours: [...pos.enCours, { source: s, conv, produit }] } });
      }
    }
    suites.sort((a, b) => a.score - b.score);
    for (const s of suites) {
      const fini = visiter(s.pos);
      if (fini) return fini;
    }
    return null;
  };
  return visiter(depart);
}

/** Majorant du mana qu'apporte ce permanent par une capacité payante (`manaSurelyShort`) : le gain net, et les couleurs possibles. */
export function apportMaximal(g: GameState, card: CardInstance): { net: number; brut: number; couleurs: Set<ManaType> } {
  const couleurs = new Set<ManaType>();
  let net = 0;
  let brut = 0;
  for (const c of convertisseursDe(g, card)) {
    const cout = c.symboles.reduce((n, s) => n + (s.kind === "generic" ? s.amount : 1), 0);
    for (const produit of c.produits) {
      net = Math.max(net, produit.length - cout);
      brut = Math.max(brut, produit.length);
      for (const m of produit) couleurs.add(m);
    }
  }
  return { net, brut, couleurs };
}
