import { NUMBER_WORDS } from "./text.js";
import type { ManaOrigin } from "./mana.js";
import type { AdditionalCost } from "./effects-types-sorts.js";
import type { CardData, CardInstance, GameState, PlayerId } from "./types.js";
import { arriveEnsemble } from "./lot-simultane.js";
import { type KickerInfo } from "./statics-mots-cles.js";
import { battlefield, commandObjectsOf, emblems, staticsOf, staticsOfKind, staticsOfData, staticsOfOrEmblem } from "./statics-acces.js";
import { type PermFilter, type StaticAbility, filterHooks, parsePermanentFilter } from "./statics-types.js";
import { cardTypeLine, countValue, matchesFilter } from "./statics-comptage.js";
import { areTeammates } from "./modes.js";
import { staticConditionHolds } from "./statics-conditions.js";
import { typeLineHasCreatureType } from "./statics-couts.js";
import { handTypeLine } from "./statics-restrictions.js";
import { RE_EPHEMERE_RITUEL, RE_TYPE_PERMANENT } from "./motifs-types.js";

/**
 * La condition de kicker d'une capacité ou d'un effet est-elle remplie (702.33d) ? « if it was kicked », « … with its {W} kicker »
 * (702.33b : ce coût-là a été payé), « … twice » (au moins deux paiements).
 */
export function kickConditionHolds(card: Pick<CardInstance, "kicked" | "kickCount" | "kickedWith"> | undefined, c: { ifKicked?: boolean; ifKickedWith?: string; ifKickedTimes?: number }): boolean {
  if (!c.ifKicked && !c.ifKickedWith) return true;
  if (!card?.kicked) return false;
  if (c.ifKickedWith && !(card.kickedWith ?? []).some((k) => k.toUpperCase() === c.ifKickedWith!.toUpperCase())) return false;
  if (c.ifKickedTimes && (card.kickCount ?? 1) < c.ifKickedTimes) return false;
  return true;
}


/** Les coûts d'un rachat qui n'est pas du mana (702.27a), ou `null` si l'un d'eux n'est pas lu. */
function buybackCosts(text: string): AdditionalCost[] | null {
  const out: AdditionalCost[] = [];
  for (const part of text.split(/,\s*/)) {
    let m: RegExpExecArray | null;
    if ((m = /^discard (a|two|three) cards?( at random)?$/i.exec(part))) out.push({ kind: "discard", count: NUMBER_WORDS[m[1]!.toLowerCase()]!, ...(m[2] ? { random: true } : {}) });
    else if ((m = /^pay (\d+) life$/i.exec(part))) out.push({ kind: "payLife", amount: parseInt(m[1]!, 10) });
    else if ((m = /^sacrifice (two|three|four) (.+)$/i.exec(part))) {
      const filter = parsePermanentFilter(m[2]!.replace(/s$/, ""));
      if (!filter) return null;
      out.push({ kind: "sacrificeMany", count: NUMBER_WORDS[m[1]!.toLowerCase()]!, filter });
    } else if ((m = /^sacrifice an? (.+)$/i.exec(part))) {
      const filter = parsePermanentFilter(m[1]!);
      if (!filter) return null;
      out.push({ kind: "sacrificeMany", count: 1, filter: { ...filter, controller: "you" } });
    } else if ((m = /^return an? (.+?) you control to its owner's hand$/i.exec(part))) {
      const filter = parsePermanentFilter(m[1]!);
      if (!filter) return null;
      out.push({ kind: "bounce", filter: { ...filter, controller: "you" } });
    } else return null;
  }
  return out;
}

/** « if {B}{B} was spent to cast it » : le mana dépensé contient au moins ces symboles (601.2h). */
export function manaSpentHolds(spent: string | undefined, needed: string): boolean {
  const left = (spent ?? "").split("");
  for (const s of needed) {
    const i = left.indexOf(s);
    if (i < 0) return false;
    left.splice(i, 1);
  }
  return true;
}

/** Condition sur le mana dépensé pour lancer le sort (Adamant, Opus, « if {W} was spent to cast ~ », 601.2h). */
export function manaSpentCondHolds(spent: string | undefined, snow: string | undefined, c: { symbols?: string; color?: string; sameColor?: true; colors?: number; min?: number; none?: true; snow?: true; from?: ManaOrigin; not?: true }, origin?: Partial<Record<ManaOrigin, number>>): boolean {
  const s = spent ?? "";
  let ok: boolean;
  if (c.from) ok = (origin?.[c.from] ?? 0) >= (c.min ?? 1);
  else if (c.none) ok = s.length === 0;
  else if (c.snow) ok = (snow ?? "").length >= (c.min ?? 1);
  else if (c.symbols) ok = manaSpentHolds(s, c.symbols);
  else if (c.colors) ok = new Set([...s].filter((x) => /^[WUBRG]$/.test(x))).size >= c.colors;
  else {
    const count = c.color ? [...s].filter((x) => x === c.color).length : c.sameColor ? Math.max(0, ...["W", "U", "B", "R", "G"].map((k) => [...s].filter((x) => x === k).length)) : s.length;
    ok = count >= (c.min ?? 1);
  }
  return ok !== !!c.not;
}

export function kickerInfo(data: CardData | undefined, faceIndex = 0): KickerInfo | null {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  let m: RegExpExecArray | null;
  if ((m = /^Multikicker ((?:\{[^}]+\})+)(?:\s*\(|$)/m.exec(text))) return { mana: m[1]!, multi: true };
  if ((m = /^Kicker ((?:\{[^}]+\})+) and\/or ((?:\{[^}]+\})+)(?:\s*\(|$)/m.exec(text))) return { options: [m[1]!, m[2]!] };
  if ((m = /^Kicker ((?:\{[^}]+\})+)(\. X can't be 0\.)?(?:\s*\(|$)/m.exec(text))) return { mana: m[1]!, ...(m[2] && /\{X\}/.test(m[1]!) ? { minX: 1 } : {}) };
  if ((m = /^Kicker\s*[—–-]\s*Sacrifice (?:a|an) ([^.(]+?)\.?(?:\s*\(|$)/m.exec(text))) return { sacrifice: m[1]! };
  if ((m = /^Kicker\s*[—–-]\s*Tap an untapped ([^.(]+?)\.?(?:\s*\(|$)/m.exec(text))) return { tap: m[1]! };
  // Kicker à coût composé ou autre (« Kicker—{2}{R}, Sacrifice a land. », « Sacrifice two lands », « Pay 3 life », « Return a land you control
  // to its owner's hand ») : le mana et les coûts supplémentaires lus comme ceux de « As an additional cost to cast this spell » (702.33a, 601.2b).
  if ((m = /^Kicker\s*[—–-]\s*([^\n(]+?)\.?(?:\s*\(|$)/m.exec(text))) {
    const parts = m[1]!.split(/,\s*/);
    const mana = parts.filter((part) => /^(?:\{[^}]+\})+$/.test(part)).join("");
    const extra = buybackCosts(parts.filter((part) => !/^(?:\{[^}]+\})+$/.test(part)).join(", "));
    return extra ? { ...(mana ? { mana } : {}), extra } : null;
  }
  if ((m = /^Buyback ((?:\{[^}]+\})+)(?:\s*\(|$)/m.exec(text))) return { mana: m[1]!, buyback: true };
  // Constant Mists : « Buyback—Sacrifice a land. » (702.27a : un coût supplémentaire qui n'est pas du mana).
  if ((m = /^Buyback\s*[—–-]\s*Sacrifice (?:a|an) ([^.(]+?)\.?(?:\s*\(|$)/m.exec(text))) return { sacrifice: m[1]!, buyback: true };
  // Forbid, Slaughter, Walk the Aeons, Flowstone Flood : « Buyback—Discard two cards. », « Pay 4 life », « Sacrifice three Islands ».
  if ((m = /^Buyback\s*[—–-]\s*([^.(]+?)\.?(?:\s*\(|$)/m.exec(text))) {
    const extra = buybackCosts(m[1]!);
    if (extra) return { buyback: true, extra, extraText: m[1]! };
  }
  if ((m = /^Replicate ((?:\{[^}]+\})+)(?:\s*\(|$)/m.exec(text))) return { mana: m[1]!, multi: true, replicate: true };
  const squad = squadCost(text);
  if (squad) return squad;
  const offspring = offspringCost(text);
  if (offspring) return offspring;
  // Exterminate! : « Replicate—Tap an untapped Dalek you control » (un permanent différent par paiement).
  if ((m = /^Replicate\s*[—–-]\s*Tap an untapped ([^.(]+?)\.?(?:\s*\(|$)/m.exec(text))) return { tap: m[1]!, multi: true, replicate: true };
  return null;
}


/** Le kicker (ou réplique, rejeton) donné au sort par un permanent : Threefold Signal, Ian Chesterton (au coût du sort), Zinnia. */
export function kickerDonne(dons: string[], coutDuSort: string): KickerInfo | null {
  for (const don of dons) {
    const m = /^(Replicate|Offspring) ((?:\{[^}]+\})+)$/.exec(don);
    if (m) return m[1] === "Offspring" ? { mana: m[2]!, offspring: true } : { mana: m[2]!, multi: true, replicate: true };
  }
  return dons.includes("Replicate") && coutDuSort ? { mana: coutDuSort, multi: true, replicate: true } : null;
}

/** Rejeton (702.175a) : « Offspring {2}{B} » : le coût supplémentaire facultatif (payé au plus une fois), ou `null`. */
export function offspringCost(text: string): KickerInfo | null {
  const m = /^Offspring ((?:\{[^}]+\})+)(?:\s*\(|$)/m.exec(text);
  return m ? { mana: m[1]!, offspring: true } : null;
}

/**
 * Escouade (702.157a) : « Squad {2} », « Squad—{1}, Discard a card. », « Squad—Exile four cards from your graveyard. » :
 * le coût d'un paiement (mana, cartes à défausser, cartes du cimetière à exiler), ou `null` si la ligne n'est pas lue.
 */
export function squadCost(text: string): KickerInfo | null {
  const m = /^Squad(?: ((?:\{[^}]+\})+)|\s*[—–-]\s*([^\n(]+?))\.?(?:\s*\(|$)/m.exec(text);
  if (!m) return null;
  if (m[1]) return { mana: m[1], multi: true, squad: true };
  const info: KickerInfo = { multi: true, squad: true };
  for (const part of m[2]!.split(/,\s*/)) {
    let p: RegExpExecArray | null;
    if (/^(?:\{[^}]+\})+$/.test(part)) info.mana = (info.mana ?? "") + part;
    else if ((p = /^discard (a|an|one|two|three|\d+) cards?$/i.exec(part))) info.discard = wordCount(p[1]!);
    else if ((p = /^exile (a|an|one|two|three|four|five|six|\d+) cards? from your graveyard$/i.exec(part))) info.exileGraveyard = wordCount(p[1]!);
    else return null;
  }
  return info;
}


function wordCount(w: string): number {
  const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
  return words[w.toLowerCase()] ?? parseInt(w, 10);
}


/** « Flashback {2}{R} » (702.34) : le coût pour lancer la carte depuis le cimetière, ou `null`. */
export function flashbackCost(data: CardData | undefined, faceIndex = 0): string | null {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  const simple = /^Flashback ((?:\{[^}]+\})+)/m.exec(text)?.[1];
  return simple ?? flashbackCompose(text)?.mana ?? null;
}

/**
 * « Flashback—{R}{R}, Discard X cards. » (Conflagrate), « Flashback—Sacrifice three creatures. » (Dread Return), « Flashback—{1}{U}, Pay 3 life. » (Deep Analysis) :
 * le mana (« {0} » s'il n'y en a pas) et les autres coûts, payés avec le mana (702.34a, 601.2h) ; `null` si l'un d'eux n'est pas lu.
 */
export function flashbackCompose(text: string): { mana: string; extra: AdditionalCost[] } | null {
  const m = /^Flashback\s*[—–-]\s*([^\n(]+?)\.?\s*(?:\(|$)/m.exec(text);
  if (!m) return null;
  let mana = "";
  const extra: AdditionalCost[] = [];
  for (const part of m[1]!.split(/,\s*/)) {
    if (/^(?:\{[^}]+\})+$/.test(part)) {
      mana += part;
      continue;
    }
    const cost: AdditionalCost | null = /^discard a card$/i.test(part) ? { kind: "discard", count: 1 } : (filterHooks.parseExtraCost?.(part.charAt(0).toLowerCase() + part.slice(1)) ?? null);
    if (!cost || cost.orMana) return null;
    extra.push(cost);
  }
  return extra.length > 0 ? { mana: mana || "{0}", extra } : null;
}


/** « Harmonize {X}{G}{G}{G}{G} » (702.180) : le coût pour lancer la carte depuis le cimetière, ou `null`. */
export function harmonizeCost(data: CardData | undefined, faceIndex = 0): string | null {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  return /^Harmonize ((?:\{[^}]+\})+)/m.exec(text)?.[1] ?? null;
}


/** « Disturb {2}{U} » (702.146) : le coût pour lancer la face arrière depuis le cimetière, ou `null`. */
export function disturbCost(data: CardData | undefined): string | null {
  const text = data?.faces?.[0]?.oracleText ?? data?.oracleText ?? "";
  return data?.faces && data.faces.length > 1 ? (/^Disturb ((?:\{[^}]+\})+)/m.exec(text)?.[1] ?? null) : null;
}


/** Underworld Breach : « Each nonland card in your graveyard has escape. The escape cost is … plus exile three other cards » : le nombre de cartes à exiler, ou `null`. */
/** Échappée imprimée (702.138) : « Escape—{R}{R}, Exile eight other cards from your graveyard. » */
export function escapeCost(data: CardData | undefined, faceIndex = 0): { mana: string; n: number; /** Lunar Hatchling : « Exile a land you control ». */ extra?: AdditionalCost[] } | null {
  const text = data?.faces?.[faceIndex]?.oracleText ?? data?.oracleText ?? "";
  const m = /^Escape\s*[—–-]\s*((?:\{[^}]+\})+)(?:, ([^,\n]+))?, [Ee]xile (\w+) other cards from your graveyard\.?(?: *\(.*\))?$/m.exec(text);
  const n = m ? (NUMBER_WORDS[m[3]!.toLowerCase()] ?? parseInt(m[3]!, 10)) : NaN;
  if (!m || !(n > 0)) return null;
  const extra = m[2] ? filterHooks.parseExtraCost?.(m[2].charAt(0).toLowerCase() + m[2].slice(1)) : undefined;
  if (m[2] && (!extra || extra.orMana)) return null;
  return { mana: m[1]!, n, ...(extra ? { extra: [extra] } : {}) };
}


export function escapeGranted(g: GameState, playerId: PlayerId, typeLine: string): number | null {
  for (const id of g.players[playerId]?.zones.battlefield ?? []) {
    const c = g.cards[id]!;
    for (const st of staticsOf(g, c)) {
      if (st.kind !== "grantEscape") continue;
      const ok =
        st.type === "nonland" ? !/\bLand\b/.test(typeLine)
        : st.type === "permanent" ? RE_TYPE_PERMANENT.test(typeLine)
        : st.type === "instant and sorcery" ? RE_EPHEMERE_RITUEL.test(typeLine)
        : new RegExp(`\\b${st.type}\\b`, "i").test(typeLine);
      if (ok) return st.count;
    }
  }
  return null;
}


export function entersInstead(data: CardData | undefined, faceIndex: number): Extract<StaticAbility, { kind: "entersInstead" }> | undefined {
  return staticsOfData(data, faceIndex).find((s): s is Extract<StaticAbility, { kind: "entersInstead" }> => s.kind === "entersInstead");
}


export function entersTapped(data: CardData | undefined, faceIndex: number): boolean {
  return staticsOfData(data, faceIndex).some((s) => s.kind === "entersTapped" || (s.kind === "entersWithCounters" && s.tapped) || (s.kind === "doesntUntap" && s.entersTapped));
}


/** 722.3a : « This creature enters prepared. » */
export function entersPrepared(data: CardData | undefined, faceIndex: number): boolean {
  return staticsOfData(data, faceIndex).some((s) => s.kind === "entersPrepared");
}

/** « doesn't untap during your untap step » : le permanent lui-même, ou une aura / un équipement attaché à lui. */
/** Les permanents que ce joueur dégage pendant l'étape de dégagement des autres (Drumbellower). */
export function untapDuringOthers(g: GameState, playerId: PlayerId): CardInstance[] {
  const out = new Set<CardInstance>();
  // Machination face visible (904.8) : ses statiques jouent depuis la zone de commandement.
  for (const src of [...g.players[playerId]!.zones.battlefield.map((id) => g.cards[id]!), ...commandObjectsOf(g, playerId)]) {
    for (const st of src.zone === "command" ? staticsOfOrEmblem(g, src) : staticsOf(g, src)) {
      if (st.kind !== "untapEachOtherTurn" || (st.when && !staticConditionHolds(g, st.when, src))) continue;
      if (st.opponentsOnly && areTeammates(g, playerId, g.turn.activePlayerId)) continue;
      for (const cid of g.players[playerId]!.zones.battlefield) {
        const c = g.cards[cid]!;
        if (c.tapped && matchesFilter(g, c, st.filter, src)) out.add(c);
      }
    }
  }
  return [...out];
}


export function doesntUntap(g: GameState, card: CardInstance): boolean {
  if (staticsOfKind(g, card, "doesntUntap").some((s) => s.kind === "doesntUntap" && !s.attached && (!s.when || staticConditionHolds(g, s.when, card)))) return true;
  // Les machinations face visible agissent depuis la zone de commandement (904.8).
  for (const other of [...battlefield(g), ...emblems(g)]) {
    for (const s of other.zone === "command" ? staticsOfOrEmblem(g, other) : staticsOfKind(g, other, "noUntapGroup")) {
      if (s.kind !== "noUntapGroup" || (s.chosenPlayer && !other.chosenPlayers?.includes(card.controllerId))) continue;
      if (matchesFilter(g, card, s.filter, other)) return true;
    }
  }
  return battlefield(g).some(
    (other) =>
      (other.attachedTo === card.instanceId && staticsOfKind(g, other, "doesntUntap").some((s) => s.kind === "doesntUntap" && s.attached && !(s.unlessControllerMonarch && g.monarch === card.controllerId) && (!s.when || staticConditionHolds(g, s.when, other)))),
  );
}


/** Les limites de l'étape de dégagement de ce joueur (502.3) : Winter Orb, Static Orb, Smoke, Mungha Wurm… Chaque permanent qui en pose une compte à part. */
export function limitesDeDegagement(g: GameState, playerId: PlayerId): { source: CardInstance; filter: PermFilter; max: number }[] {
  const out: { source: CardInstance; filter: PermFilter; max: number }[] = [];
  for (const other of battlefield(g)) {
    for (const s of staticsOfKind(g, other, "untapOnlyOne")) {
      if (s.kind !== "untapOnlyOne" || (s.sourceUntapped && other.tapped) || (s.you && other.controllerId !== playerId)) continue;
      out.push({ source: other, filter: s.filter, max: s.max });
    }
  }
  return out;
}


/** 702.54a : un adversaire de ce joueur a été blessé ce tour. */
const adversaireBlesse = (g: GameState, playerId: PlayerId): boolean => g.turnOrder.some((id) => id !== playerId && !areTeammates(g, id, playerId) && g.players[id]!.damagedTurn === g.turn.number);

/** Un permanent qui arrive : un effet statique d'un autre permanent le fait-il arriver engagé (Spider-Woman) ? */
/** Marqueurs en plus donnés par les autres permanents à un permanent qui arrive (Oath of Gideon). */
export function extraEnterCounters(g: GameState, card: CardInstance, from?: string): { counter: string; count: number }[] {
  const data = g.cardData[card.cardId];
  const convient = (a: { minValeur?: number; maxValeur?: number; aventure?: true; pasDeTaMain?: true } | undefined): boolean => {
    if (!a) return true;
    // 202.3b : la valeur de mana d'un permanent face cachée est 0.
    const valeur = card.faceDown ? 0 : (data?.manaValue ?? 0);
    if (valeur < (a.minValeur ?? 0) || valeur > (a.maxValeur ?? Infinity)) return false;
    if (a.aventure && (card.faceDown || !data?.faces?.some((f) => /\bAdventure\b/.test(f.typeLine)))) return false;
    return !(a.pasDeTaMain && from === "stack" && card.castFromHand);
  };
  const out: { counter: string; count: number }[] = [];
  for (const other of [...battlefield(g), ...emblems(g)]) {
    if (other.instanceId === card.instanceId || arriveEnsemble(g, other.instanceId)) continue;
    for (const s of staticsOfOrEmblem(g, other)) if (s.kind === "othersEnterWithCounters" && !s.duCimetiere && convient(s.arrivant) && (!s.soifDeSang || adversaireBlesse(g, card.controllerId)) && !(s.sauf && matchesFilter(g, card, s.sauf, other)) && (!s.when || staticConditionHolds(g, s.when, other)) && matchesFilter(g, card, s.filter, other)) out.push({ counter: s.counter, count: s.originSpent ? s.count * (card.originSpentCast?.[s.originSpent] ?? 0) : s.per ? s.count * countValue(g, s.per, other) : s.count });
  }
  // Dearly Departed : la source est dans le cimetière de son propriétaire.
  for (const id of g.players[card.controllerId]?.zones.graveyard ?? []) {
    const other = g.cards[id]!;
    if (other.instanceId === card.instanceId) continue;
    for (const s of staticsOfData(g.cardData[other.cardId], other.faceIndex)) if (s.kind === "othersEnterWithCounters" && s.duCimetiere && matchesFilter(g, card, s.filter, { ...other, controllerId: other.ownerId })) out.push({ counter: s.counter, count: s.count });
  }
  return out;
}


/** Horizon Explorer, Gond Gate : « Lands you control enter untapped ». */
export function entersUntappedByOthers(g: GameState, card: CardInstance): boolean {
  if (card.faceDown) return false;
  const sources = battlefield(g).filter((o) => !arriveEnsemble(g, o.instanceId));
  if (!sources.some((o) => o.instanceId === card.instanceId)) sources.push(card);
  return sources.some((other) => staticsOfKind(g, other, "othersEnterUntapped").some((s) => s.kind === "othersEnterUntapped" && (!s.when || staticConditionHolds(g, s.when, other)) && matchesFilter(g, card, s.filter, other)));
}


/** Displaced Dinosaurs : ce que devient un permanent qui arrive (« As a historic permanent you control enters, it becomes a 7/7 Dinosaur creature »). */
export function enterAsByOthers(g: GameState, card: CardInstance): { power?: number; toughness?: number; subtypes: string[] }[] {
  const out: { power?: number; toughness?: number; subtypes: string[] }[] = [];
  for (const other of battlefield(g)) {
    if (other.instanceId === card.instanceId || arriveEnsemble(g, other.instanceId)) continue;
    for (const s of staticsOf(g, other)) if (s.kind === "othersEnterAs" && matchesFilter(g, card, s.filter, other)) out.push({ power: s.power, toughness: s.toughness, subtypes: s.subtypes });
  }
  return out;
}


export function entersTappedByOthers(g: GameState, card: CardInstance): boolean {
  // Cone of Cold : « Until your next turn, creatures your opponents control enter tapped » (effet d'un sort, porté par le joueur).
  if (Object.values(g.players).some((p) => p.untilNextTurn?.opponentsCreaturesEnterTapped && p.id !== card.controllerId && !areTeammates(g, p.id, card.controllerId) && /\bCreature\b/.test(cardTypeLine(g, card)))) return true;
  const sources = battlefield(g).filter((o) => !arriveEnsemble(g, o.instanceId));
  // Orb of Dreams : « Permanents enter tapped » s'applique aussi à elle-même (614.12), même si elle n'est pas encore sur le champ de bataille.
  if (!sources.some((o) => o.instanceId === card.instanceId)) sources.push(card);
  // Due Respect : la règle d'un sort pour ce tour.
  sources.push(...emblems(g));
  return sources.some((other) => staticsOfOrEmblem(g, other).some((s) => s.kind === "othersEnterTapped" && (!s.when || staticConditionHolds(g, s.when, other)) && s.filters.some((f) => matchesFilter(g, card, f, other))));
}


export type EntersTappedStatic = Extract<StaticAbility, { kind: "entersTapped" }>;


/** La condition « arrive engagé sauf si… » de la carte, ou undefined. */
export function entersTappedStatic(data: CardData | undefined, faceIndex: number): EntersTappedStatic | undefined {
  return staticsOfData(data, faceIndex).find((s): s is EntersTappedStatic => s.kind === "entersTapped");
}


/** Mariposa Military Base : le nombre de marqueurs de radiation reçus si le joueur choisit de faire arriver le terrain engagé, ou `undefined`. */
export function entersTappedForRad(data: CardData | undefined, faceIndex: number): number | undefined {
  const s = staticsOfData(data, faceIndex).find((x) => x.kind === "entersTappedForRad");
  return s?.kind === "entersTappedForRad" ? s.count : undefined;
}


/** Le choix proposé au joueur pour que le terrain arrive dégagé (révéler une carte, payer des PV), ou null. */
export function entersUntappedChoice(g: GameState, playerId: PlayerId, card: CardInstance, faceIndex: number): { reveal?: string; life?: number; possible: boolean } | null {
  const s = entersTappedStatic(g.cardData[card.cardId], faceIndex);
  if (!s) return null;
  if (s.unlessReveal) {
    const subtype = s.unlessReveal;
    const possible = g.players[playerId]!.zones.hand.some((id) => id !== card.instanceId && typeLineHasCreatureType(handTypeLine(g, id), g.cardData[g.cards[id]!.cardId]?.oracleText ?? "", subtype));
    return { reveal: subtype, possible };
  }
  if (s.unlessRevealLand) {
    const types = s.unlessRevealLand;
    const possible = g.players[playerId]!.zones.hand.some((id) => id !== card.instanceId && types.some((t) => new RegExp(`\\b${t}\\b`).test(handTypeLine(g, id))));
    return { reveal: types.join(" ou "), possible };
  }
  if (s.unlessLife) return { life: s.unlessLife, possible: g.players[playerId]!.life >= s.unlessLife };
  return null;
}
