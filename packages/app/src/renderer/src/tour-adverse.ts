/**
 * Suivi des tours adverses (logique pure, sans React ni DOM) : ce que chaque vue ajoute au résumé
 * « depuis ton dernier tour », et les sorts adverses qui arrivent sur la pile.
 *
 * Tout vient de la vue filtrée du joueur : aucune carte cachée, et rien sur sa main ni sur ce que les
 * adversaires pourraient répondre.
 */
import type { CardData, CardView, GameView, PlayerId, TurnStep, VisibleCardView } from "@magic-trims/core";

/** Une carte telle qu'elle a été vue : ses données sont gardées, elle peut ne plus être dans la vue ensuite. */
export interface CarteVue {
  id: string;
  card: CardView;
  data: CardData | undefined;
  controllerId: PlayerId;
}

export interface SortVu {
  carte: CarteVue;
  cibles: ({ joueur: PlayerId } | { carte: CarteVue })[];
  /** Le sort te vise : toi, un de tes permanents ou un de tes sorts. */
  meVise: boolean;
}

interface Releve {
  seq: number;
  pv: Record<PlayerId, number>;
  /** Permanents sur le champ de bataille. */
  table: Map<string, CarteVue>;
}

export type Destination = "cimetiere" | "exil" | "main" | "commandement" | "parti" | { prisPar: PlayerId };

export type LigneToi =
  | { genre: "blessures" | "perte" | "poison"; source: string; montant: number }
  | { genre: "permanent"; carte: CarteVue; vers: Destination };

export interface LigneAdverse {
  joueur: PlayerId;
  lances: CarteVue[];
  arrives: CarteVue[];
  perdus: { carte: CarteVue; vers: Destination }[];
  pvAvant: number;
  pvApres: number;
}

export interface Resume {
  /** Tour (le tien) au début duquel le résumé est dressé. */
  tour: number;
  pvAvant: number;
  pvApres: number;
  toi: LigneToi[];
  adversaires: LigneAdverse[];
  /** Permanents adverses arrivés depuis, à étiqueter « nouveau » sur la table. */
  nouveaux: string[];
}

export interface Suivi {
  cle: string;
  /** Dernière vue pendant ton tour (ou le début de la partie) : le point de comparaison. */
  base: Releve | null;
  horsTour: boolean;
  lances: CarteVue[];
  resume: Resume | null;
  /** Fermé par le joueur, ou parce qu'il a commencé à jouer : le bouton « Résumé » le rouvre. */
  ferme: boolean;
  pile: ReadonlySet<string>;
  seq: number;
}

const DEBUT_DE_TOUR: ReadonlySet<TurnStep> = new Set<TurnStep>(["untap", "upkeep", "draw", "main1"]);

const memeCamp = (view: GameView, a: PlayerId, b: PlayerId): boolean => a === b || (view.settings.sharedTurns && view.teams.some((t) => t.includes(a) && t.includes(b)));
/** Toi ou un coéquipier : ses sorts et ses cartes ne sont pas « adverses ». */
const allie = (view: GameView, id: PlayerId): boolean => id === view.viewerId || view.teams.some((t) => t.includes(id) && t.includes(view.viewerId));

function carteVue(view: GameView, card: CardView): CarteVue | null {
  if (!card.instanceId) return null;
  return { id: card.instanceId, card, data: card.hidden ? undefined : view.cardData[card.cardId], controllerId: card.controllerId };
}

function permanents(view: GameView): Map<string, CarteVue> {
  const table = new Map<string, CarteVue>();
  for (const p of Object.values(view.players)) {
    for (const c of p.zones.battlefield) {
      const vue = carteVue(view, c);
      if (vue) table.set(vue.id, vue);
    }
  }
  return table;
}

function releve(view: GameView): Releve {
  return {
    seq: view.log.at(-1)?.seq ?? 0,
    pv: Object.fromEntries(Object.values(view.players).map((p) => [p.id, p.life])),
    table: permanents(view),
  };
}

function destination(view: GameView, id: string): Destination {
  for (const p of Object.values(view.players)) {
    for (const [zone, vers] of [["graveyard", "cimetiere"], ["exile", "exil"], ["hand", "main"], ["command", "commandement"]] as const) {
      if (p.zones[zone]?.some((c) => c.instanceId === id)) return vers;
    }
  }
  return "parti";
}

/** Blessures et pertes de points de vie écrites au journal pour ce joueur, cumulées par source. */
function coupsRecus(view: GameView, depuis: number): LigneToi[] {
  const nom = view.players[view.viewerId]?.name ?? "";
  const vise = (cibles: string) => cibles.split(/, | et /).includes(nom);
  const total = new Map<string, { genre: "blessures" | "perte" | "poison"; source: string; montant: number }>();
  const ajoute = (genre: "blessures" | "perte" | "poison", source: string, montant: number) => {
    const cle = `${genre} ${source}`;
    total.set(cle, { genre, source, montant: (total.get(cle)?.montant ?? 0) + montant });
  };
  for (const e of view.log) {
    if (e.seq <= depuis) continue;
    let m = /^(.+?) inflige (\d+) (blessures?|marqueurs? poison) à (.+?)(?: \(-?\d+ PV\))?\.$/.exec(e.message);
    if (m && vise(m[4]!)) ajoute(m[3]!.startsWith("blessure") ? "blessures" : "poison", m[1]!, Number(m[2]));
    m = /^(.+?) perd (\d+) PV \((.+)\)\.$/.exec(e.message);
    if (m && vise(m[1]!)) ajoute("perte", m[3]!, Number(m[2]));
  }
  return [...total.values()];
}

function dresser(view: GameView, base: Releve, lances: CarteVue[]): Resume | null {
  const moi = view.viewerId;
  const table = permanents(view);
  const partis = [...base.table.values()].flatMap((avant): { avant: CarteVue; vers: Destination }[] => {
    const apres = table.get(avant.id);
    if (!apres) return [{ avant, vers: destination(view, avant.id) }];
    return apres.controllerId === avant.controllerId ? [] : [{ avant, vers: { prisPar: apres.controllerId } }];
  });
  const toi: LigneToi[] = [...coupsRecus(view, base.seq), ...partis.filter((p) => p.avant.controllerId === moi).map((p): LigneToi => ({ genre: "permanent", carte: p.avant, vers: p.vers }))];
  const nouveaux: string[] = [];
  const adversaires: LigneAdverse[] = [];
  const depart = view.turnOrder.indexOf(moi);
  for (const id of [...view.turnOrder.slice(depart + 1), ...view.turnOrder.slice(0, depart)]) {
    if (allie(view, id)) continue;
    const siens = lances.filter((c) => c.controllerId === id);
    const dejaDits = new Set(siens.map((c) => c.id));
    const arrives = [...table.values()].filter((c) => c.controllerId === id && !base.table.has(c.id));
    nouveaux.push(...arrives.map((c) => c.id));
    const ligne: LigneAdverse = {
      joueur: id,
      lances: siens,
      arrives: arrives.filter((c) => !dejaDits.has(c.id)),
      perdus: partis.filter((p) => p.avant.controllerId === id).map((p) => ({ carte: p.avant, vers: p.vers })),
      pvAvant: base.pv[id] ?? 0,
      pvApres: view.players[id]?.life ?? 0,
    };
    if (ligne.lances.length || ligne.arrives.length || ligne.perdus.length || ligne.pvAvant !== ligne.pvApres) adversaires.push(ligne);
  }
  const pvAvant = base.pv[moi] ?? 0;
  const pvApres = view.players[moi]?.life ?? 0;
  if (!toi.length && !adversaires.length && pvAvant === pvApres) return null;
  return { tour: view.turn.number, pvAvant, pvApres, toi, adversaires, nouveaux };
}

/** Sorts (pas les capacités) arrivés sur la pile depuis la vue précédente. */
function arrivesSurLaPile(view: GameView, avant: ReadonlySet<string>): CardView[] {
  return view.stack.filter((c) => c.instanceId && !avant.has(c.instanceId) && (c.hidden || !c.ability));
}

function sortVu(view: GameView, card: CardView): SortVu {
  const table = permanents(view);
  const carteDe = (id: string): CarteVue | null => {
    const sur = table.get(id);
    if (sur) return sur;
    const autre = view.stack.find((c) => c.instanceId === id) ?? Object.values(view.players).flatMap((p) => Object.values(p.zones).flat()).find((c) => c.instanceId === id);
    return autre ? carteVue(view, autre) : null;
  };
  const cibles: SortVu["cibles"] = [];
  let meVise = false;
  for (const t of card.hidden ? [] : ((card as VisibleCardView).targets ?? [])) {
    if (t.kind === "player") {
      cibles.push({ joueur: t.id });
      meVise ||= memeCamp(view, t.id, view.viewerId);
    } else {
      const carte = carteDe(t.id);
      if (!carte) continue;
      cibles.push({ carte });
      meVise ||= carte.controllerId === view.viewerId;
    }
  }
  return { carte: carteVue(view, card)!, cibles, meVise };
}

/** Fait avancer le suivi avec une nouvelle vue ; `sorts` : les sorts adverses qui viennent d'arriver. */
export function suivre(avant: Suivi | null, view: GameView): { suivi: Suivi; sorts: SortVu[] } {
  const moi = view.viewerId;
  const cle = `${view.id} ${moi}`;
  const pile = new Set(view.stack.flatMap((c) => (c.instanceId ? [c.instanceId] : [])));
  const seq = view.log.at(-1)?.seq ?? 0;
  const aMoi = memeCamp(view, view.turn.activePlayerId, moi);
  // Première vue (ou autre partie) : rien à raconter. Au premier tour, elle sert de point de départ.
  if (!avant || avant.cle !== cle) {
    const base = view.turn.number === 1 || aMoi ? releve(view) : null;
    return { suivi: { cle, base, horsTour: !aMoi, lances: [], resume: null, ferme: false, pile, seq }, sorts: [] };
  }
  const arrives = arrivesSurLaPile(view, avant.pile);
  const sorts = arrives.filter((c) => !allie(view, c.controllerId)).map((c) => sortVu(view, c));
  const lances = [...avant.lances, ...arrives.flatMap((c) => carteVue(view, c) ?? [])];
  if (!aMoi) return { suivi: { ...avant, horsTour: true, lances, resume: null, ferme: false, pile, seq }, sorts };

  let { resume, ferme } = avant;
  if (avant.horsTour) {
    resume = avant.base ? dresser(view, avant.base, lances) : null;
    ferme = false;
  } else if (resume && !ferme) {
    // Tu as commencé à jouer (terrain ou sort), ou le tour a dépassé la première phase principale : le résumé se range.
    const joue = view.log.some((e) => e.seq > avant.seq && e.actorId === moi && /^.+? (joue|lance) (?!le dé|un dé|une pièce)/.test(e.message));
    ferme = joue || !DEBUT_DE_TOUR.has(view.turn.step);
  }
  return { suivi: { cle, base: releve(view), horsTour: false, lances: [], resume, ferme, pile, seq }, sorts };
}
