import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport, targetSetError } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { abilitiesOf, abilitiesOfCard } from "../src/triggers.js";
import { cardTypeLine, selfCostReduction } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./mutant-menace-simples-oracle.json" with { type: "json" };

// Deck Mutant Menace (commandant The Wise Mothman) : cartes « simples » du Prompt moteur, avec leur texte Oracle exact.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée");
  return r.error;
}
type OracleCard = { name: string; typeLine: string; oracleText: string; manaCost: string; manaValue: number; faces?: CardData["faces"]; power?: string | null; toughness?: string | null };
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost, manaValue: c.manaValue, ...(c.faces ? { faces: c.faces } : {}), ...(c.power ? { power: c.power, toughness: c.toughness! } : {}) });
}
const shock = () => fakeCard("Shock", { typeLine: "Instant", oracleText: "Shock deals 2 damage to any target.", manaCost: "{R}", manaValue: 1 });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
function resolveAll(g: GameState, max = 100, pick?: (c: GameState["cards"][string]) => { kind: "player" | "card"; id: string }[]): GameState {
  for (let i = 0; i < max; i++) {
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    const deciding = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (deciding) {
      g = act(g, deciding.ability!.decider ?? deciding.controllerId, { type: "decideOptional", cardId: deciding.instanceId, accept: false });
      continue;
    }
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (waiting) {
      g = act(g, waiting.controllerId, { type: "chooseTargets", cardId: waiting.instanceId, targets: pick?.(waiting) ?? [{ kind: "player", id: "p2" }] });
      continue;
    }
    if (!g.priority || g.stack.length === 0 || g.replacementChoice || g.pendingCast) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
function abilityIndex(g: GameState, cardId: string, part: string): number {
  const i = abilitiesOf(g.cardData[g.cards[cardId]!.cardId], g.cards[cardId]!.faceIndex).activated.findIndex((a) => a.text.includes(part));
  if (i < 0) throw new Error(`Capacité introuvable : ${part}`);
  return i;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const name = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;


describe("Mutant Menace : support", () => {
  it("toutes les cartes sont entièrement gérées", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(real(c.name)), c.name).toEqual({ level: "full", unknown: [] });
  });
});

/** Remplit le dessus de la bibliothèque de `playerId` avec des cartes de types connus (la première est meulée en premier). */
function stack(g: GameState, playerId: string, types: string[]): GameState {
  g = structuredClone(g);
  const lib = g.players[playerId]!.zones.library;
  types.forEach((t, i) => {
    const cardId = g.cards[lib[i]!]!.cardId;
    g.cardData[cardId] = { ...fakeCard(`Carte ${i}`, { typeLine: t, manaValue: 0 }), id: cardId };
  });
  return g;
}
const millSpell = () => fakeCard("Mill", { typeLine: "Sorcery", oracleText: "Target player mills three cards.", manaCost: "{U}", manaValue: 1 });
function castMill(g: GameState, target = "p2"): GameState {
  let spell: string;
  g = resolveAll(g);
  [g, spell] = inHand(g, "p1", millSpell(), 1);
  g = mana(g, "p1", "U");
  g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: target }] });
  return resolveAll(g);
}

describe("Cartes meulées (événement « milled »)", () => {
  it("Glowing One : 1 PV par carte non-terrain meulée, par n'importe quel joueur", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Glowing One"));
    g = stack(g, "p2", ["Creature — Bear", "Land", "Instant"]);
    const before = g.players.p1!.life;
    g = castMill(g);
    expect(g.players.p1!.life).toBe(before + 2);
    expect(milledIds(g, "p2")).toHaveLength(3);
  });

  it("Mirelurk Queen : pioche et marqueur, une seule fois par tour", () => {
    let g = toMain(newTestGame(2));
    let q: string;
    [g, q] = put(g, "p1", real("Mirelurk Queen"));
    g = stack(g, "p2", ["Creature — Bear", "Creature — Bear", "Land"]);
    const hand = g.players.p1!.zones.hand.length;
    g = castMill(g);
    expect(g.cards[q]!.counters["+1/+1"]).toBe(1);
    // Le sort quitte la main (−1) puis une carte est piochée (+1).
    expect(g.players.p1!.zones.hand.length).toBe(hand);
    g = stack(g, "p2", ["Creature — Bear", "Creature — Bear", "Land"]);
    g = castMill(g);
    expect(g.cards[q]!.counters["+1/+1"]).toBe(1);
  });

  it("Mirelurk Queen : un mill de terrains seulement ne déclenche rien", () => {
    let g = toMain(newTestGame(2));
    let q: string;
    [g, q] = put(g, "p1", real("Mirelurk Queen"));
    g = stack(g, "p2", ["Land", "Land", "Land"]);
    g = castMill(g);
    expect(g.cards[q]!.counters["+1/+1"] ?? 0).toBe(0);
  });
});

/** p1 attaque p2 avec la créature `id` et on va jusqu'après les blessures de combat. */
function attackAndHit(g: GameState, id: string): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: id, defender: "p2" }] });
  return resolveAll(advanceUntil(g, (s) => s.turn.step === "combatDamage" || s.turn.step === "endCombat"));
}
const rad = (g: GameState, p: string) => g.players[p]!.counters.rad ?? 0;

describe("Radiation", () => {
  it("Infesting Radroach : autant de marqueurs rad que de blessures de combat", () => {
    let g = toMain(newTestGame(2));
    let r: string;
    [g, r] = put(g, "p1", real("Infesting Radroach"));
    g = attackAndHit(g, r);
    expect(rad(g, "p2")).toBe(g.cardData[g.cards[r]!.cardId]!.power === "2" ? 2 : Number(g.cardData[g.cards[r]!.cardId]!.power));
  });

  it("Vexing Radgull : deux marqueurs sans radiation, sinon prolifération", () => {
    let g = toMain(newTestGame(2));
    let r: string;
    [g, r] = put(g, "p1", real("Vexing Radgull"));
    const first = attackAndHit(g, r);
    expect(rad(first, "p2")).toBe(2);
    // Avec déjà de la radiation : prolifération (le choix est demandé), pas deux marqueurs de plus.
    g.players.p2!.counters.rad = 1;
    // La prolifération demande un choix (pas de marqueur de plus automatique).
    expect(() => attackAndHit(g, r)).toThrow(/choisir/);
  });

  it("Nightkin Ambusher : impossible à bloquer si le défenseur a un marqueur rad", () => {
    let g = toMain(newTestGame(2));
    let a: string, blocker: string;
    [g, a] = put(g, "p1", real("Nightkin Ambusher"));
    g = resolveAll(g);
    [g, blocker] = put(g, "p2", bear("Bloqueur"));
    g.players.p2!.counters.rad = 1;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    g = resolveAll(g);
    g = advanceUntil(g, (s) => s.turn.step === "declareBlockers");
    expect(refuse(g, "p2", { type: "declareBlockers", blocks: [{ blockerId: blocker, attackerId: a }] })).toMatch(/bloqu/i);
  });

  it("Contaminated Drink : pioche X cartes puis reçoit la moitié de X (arrondie au-dessus) en marqueurs rad", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Contaminated Drink"), 1);
    g = mana(g, "p1", "UUUUUUUBBBBBBB");
    g = act(g, "p1", { type: "castSpell", cardId: spell, x: 5 });
    g = resolveAll(g);
    expect(rad(g, "p1")).toBe(3);
  });

  it("Strong : la radiation fait gagner des PV au lieu d'en faire perdre", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Strong, the Brutish Thespian"));
    g = resolveAll(g);
    g.players.p1!.counters.rad = 2;
    g = stack(g, "p1", ["Creature — Bear", "Creature — Bear", "Creature — Bear"]);
    const before = g.players.p1!.life;
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = resolveAll(advanceUntil(g, (s) => s.turn.activePlayerId === "p1" && s.turn.step === "main1" && s.stack.length > 0));
    expect(g.players.p1!.life).toBeGreaterThan(before);
  });

  it("Mariposa Military Base : jouée engagée, elle donne deux marqueurs rad ; sinon dégagée sans radiation", () => {
    for (const tapped of [false, true]) {
      let g = toMain(newTestGame(2));
      let land: string;
      [g, land] = inHand(g, "p1", real("Mariposa Military Base"), 0);
      g = act(g, "p1", { type: "playLand", cardId: land, ...(tapped ? { untap: true } : {}) });
      expect(g.cards[land]!.tapped).toBe(tapped);
      expect(rad(g, "p1")).toBe(tapped ? 2 : 0);
    }
  });
});

/** Les cartes du cimetière de `p` meulées ce tour (celles que Tato Farmer et Raul voient). */
const milledIds = (g: GameState, p: string) => g.players[p]!.zones.graveyard.filter((id) => g.cards[id]!.graveyardCause?.kind === "mill" && g.cards[id]!.graveyardCause!.turn === g.turn.number);
const cnt = (g: GameState, id: string, kind = "+1/+1") => g.cards[id]!.counters[kind] ?? 0;
function setCounters(g: GameState, id: string, kind: string, n: number): GameState {
  g = structuredClone(g);
  g.cards[id]!.counters[kind] = n;
  return g;
}

describe("Marqueurs +1/+1 et filtres Mutant / Zombie", () => {
  it("The Wise Mothman : un marqueur sur chacune de X créatures ciblées, X = cartes non-terrain meulées", () => {
    let g = toMain(newTestGame(2));
    let m: string, a: string, b: string, c: string;
    [g, m] = put(g, "p1", real("The Wise Mothman"));
    [g, a] = put(g, "p1", bear("A"));
    [g, b] = put(g, "p1", bear("B"));
    [g, c] = put(g, "p1", bear("C"));
    g = stack(resolveAll(g), "p2", ["Creature — Bear", "Land", "Instant"]);
    let spell: string;
    [g, spell] = inHand(g, "p1", millSpell(), 1);
    g = mana(g, "p1", "U");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] });
    // Deux cartes non-terrain meulées : au plus deux cibles (trois seraient refusées).
    g = resolveAll(g, 100, (w) => [a, b, c].slice(0, w.ability?.eventAmount ?? 0).map((id) => ({ kind: "card" as const, id })));
    expect(m).toBeDefined();
    // Deux cartes non-terrain meulées : deux créatures reçoivent un marqueur, pas la troisième.
    expect([a, b, c].map((id) => cnt(g, id))).toEqual([1, 1, 0]);
  });

  it("Find // Finality : le joueur choisit la créature qui reçoit deux marqueurs", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, spell: string;
    [g, a] = put(g, "p1", bear("A"));
    [g, b] = put(g, "p1", fakeCard("Grosse", { typeLine: "Creature — Bear", power: "6", toughness: "6", manaCost: "{4}{G}{G}", manaValue: 6 }));
    [g, spell] = inHand(g, "p1", real("Find // Finality"), 1);
    g = mana(g, "p1", "BBBBBBGGGG");
    g = act(g, "p1", { type: "castSpell", cardId: spell, face: 1 });
    g = resolveAll(g);
    expect(g.replacementChoice?.options.map((o) => o.id)).toEqual(expect.arrayContaining([a, b]));
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: b }));
    // Deux marqueurs sur la grosse créature (qui survit à −4/−4), l'autre meurt.
    expect(cnt(g, b)).toBe(2);
    expect(g.cards[a]!.zone).toBe("graveyard");
  });

  it("Hancock : les autres Zombies et Mutants gagnent +X/+X (X = marqueurs sur Hancock)", () => {
    let g = toMain(newTestGame(2));
    let h: string, z: string, o: string;
    [g, h] = put(g, "p1", real("Hancock, Ghoulish Mayor"));
    [g, z] = put(g, "p1", fakeCard("Zombie", { typeLine: "Creature — Zombie", power: "1", toughness: "1" }));
    [g, o] = put(g, "p1", bear("Ours"));
    g = setCounters(g, h, "+1/+1", 2);
    expect(creatureStats(g, g.cards[z]!).power).toBe(3);
    expect(creatureStats(g, g.cards[o]!).power).toBe(2);
  });

  it("Marcus : pioche si la créature a un marqueur, sinon lui en met un", () => {
    for (const has of [false, true]) {
      let g = toMain(newTestGame(2));
      let marcus: string, att: string;
      [g, marcus] = put(g, "p1", real("Marcus, Mutant Mayor"));
      [g, att] = put(g, "p1", bear("Attaquant"));
      expect(marcus).toBeDefined();
      if (has) g = setCounters(g, att, "+1/+1", 1);
      const hand = g.players.p1!.zones.hand.length;
      g = attackAndHit(g, att);
      expect(cnt(g, att)).toBe(1);
      expect(g.players.p1!.zones.hand.length).toBe(has ? hand + 1 : hand);
    }
  });

  it("Lily Bowen : double ses marqueurs (force ≤ 16), sinon n'en garde qu'un et gagne des PV", () => {
    let g = toMain(newTestGame(2));
    let lily: string;
    [g, lily] = put(g, "p1", real("Lily Bowen, Raging Grandma"));
    g = setCounters(resolveAll(g), lily, "+1/+1", 3);
    const upkeep = (s: GameState) => resolveAll(advanceUntil(endTurn(endTurn(s, "p1"), "p2"), (x) => x.turn.activePlayerId === "p1" && x.turn.step === "upkeep" && x.stack.length > 0));
    const doubled = upkeep(g);
    expect(cnt(doubled, lily)).toBe(6);
    const big = setCounters(g, lily, "+1/+1", 20);
    const life = big.players.p1!.life;
    const reduced = upkeep(big);
    expect(cnt(reduced, lily)).toBe(1);
    expect(reduced.players.p1!.life).toBe(life + 19);
  });

  it("Horrigan : indestructible seulement s'il a attaqué ce tour", () => {
    let g = toMain(newTestGame(2));
    let h: string;
    [g, h] = put(g, "p1", real("Agent Frank Horrigan"));
    g = resolveAll(g);
    expect(hasKeyword(g, g.cards[h]!, "Indestructible")).toBe(false);
    g = attackAndHit(g, h);
    expect(hasKeyword(g, g.cards[h]!, "Indestructible")).toBe(true);
  });

  it("Jason Bright : pioche quand un Zombie ou Mutant meurt avec une force différente de sa force de base", () => {
    let g = toMain(newTestGame(2));
    let z: string;
    [g] = put(g, "p1", real("Jason Bright, Glowing Prophet"));
    [g, z] = put(g, "p1", fakeCard("Mutant X", { typeLine: "Creature — Mutant", power: "1", toughness: "1" }));
    g = resolveAll(setCounters(g, z, "+1/+1", 1));
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "moveCard", cardId: z, to: "graveyard", force: true });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });
});

describe("Autres cartes simples", () => {
  it("Fraying Sanity : à chaque étape de fin, le joueur enchanté meule autant de cartes qu'il en a mis au cimetière ce tour", () => {
    let g = toMain(newTestGame(2));
    let curse: string;
    [g, curse] = put(g, "p1", real("Fraying Sanity"));
    g = structuredClone(g);
    g.cards[curse]!.attachedPlayer = "p2";
    // p2 a déjà mis 2 cartes au cimetière ce tour.
    g.players.p2!.toGraveyardThisTurn = { turn: g.turn.number, count: 2 };
    const before = g.players.p2!.zones.graveyard.length;
    g = resolveAll(advanceUntil(g, (s) => s.turn.step === "end" && s.stack.length > 0));
    expect(g.players.p2!.zones.graveyard.length - before).toBe(2);
  });

  it("Tato Farmer : met sur le champ de bataille un terrain meulé ce tour, pas un terrain qui y était avant", () => {
    let g = toMain(newTestGame(2));
    let tato: string;
    [g, tato] = put(g, "p1", real("Tato Farmer"));
    g = resolveAll(g);
    delete g.cards[tato]!.summoningSick;
    g = stack(g, "p2", ["Land", "Creature — Bear", "Land"]);
    g = castMill(g);
    const milledLand = milledIds(g, "p2").find((id) => /Land/.test(g.cardData[g.cards[id]!.cardId]!.typeLine))!;
    const ability = abilityIndex(g, tato, "milled this turn");
    g = act(g, "p1", { type: "activateAbility", cardId: tato, index: ability, targets: [{ kind: "card", id: milledLand }] });
    g = resolveAll(g);
    expect(g.cards[milledLand]!.zone).toBe("battlefield");
    expect(g.cards[milledLand]!.tapped).toBe(true);
    expect(g.cards[milledLand]!.controllerId).toBe("p1");
  });

  it("Raul : lance un sort meulé ce tour depuis son cimetière, une seule fois par tour", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Raul, Trouble Shooter"));
    g = resolveAll(g);
    g = stack(g, "p1", ["Instant", "Instant", "Land"]);
    g = castMill(g, "p1");
    const milled = milledIds(g, "p1");
    const [first, second] = milled.filter((id) => /Instant/.test(g.cardData[g.cards[id]!.cardId]!.typeLine));
    // Une carte qui n'a pas été meulée ce tour ne peut pas être lancée de cette façon.
    let old: string;
    [g, old] = inHand(g, "p1", fakeCard("Ancien", { typeLine: "Instant", manaCost: "", manaValue: 0 }), 0);
    g = act(g, "p1", { type: "moveCard", cardId: old, to: "graveyard", force: true });
    expect(refuse(g, "p1", { type: "castSpell", cardId: old })).toBeTruthy();
    g = structuredClone(g);
    g.cardData[g.cards[first!]!.cardId] = { ...g.cardData[g.cards[first!]!.cardId]!, manaCost: "", manaValue: 0 };
    g = act(g, "p1", { type: "castSpell", cardId: first! });
    expect(g.stack).toContain(first);
    expect(refuse(g, "p1", { type: "castSpell", cardId: second! })).toBeTruthy();
  });

  it("Rampaging Yao Guai : la valeur de mana totale des cibles ne peut pas dépasser X", () => {
    const g0 = toMain(newTestGame(2));
    let [g, y] = put(g0, "p1", real("Rampaging Yao Guai"));
    let a: string, b: string;
    [g, a] = put(g, "p2", fakeCard("Gros artefact", { typeLine: "Artifact", manaCost: "{3}", manaValue: 3 }));
    [g, b] = put(g, "p2", fakeCard("Enchantement", { typeLine: "Enchantment", manaCost: "{2}", manaValue: 2 }));
    expect(y).toBeDefined();
    const specs = [{ label: "x", permanent: { types: ["artifact", "enchantment"], notTypes: [] }, anyNumber: true, totalMvAtMostX: true }] as never;
    expect(targetSetError(g, specs, [{ kind: "card", id: a }, { kind: "card", id: b }], 4)).toMatch(/dépasse X/);
    expect(targetSetError(g, specs, [{ kind: "card", id: a }, { kind: "card", id: b }], 5)).toBeNull();
  });

  it("Nesting Grounds : déplace un marqueur d'un permanent sur un autre", () => {
    let g = toMain(newTestGame(2));
    let land: string, a: string, b: string;
    [g, land] = put(g, "p1", real("Nesting Grounds"));
    [g, a] = put(g, "p1", bear("A"));
    [g, b] = put(g, "p1", bear("B"));
    g = setCounters(resolveAll(g), a, "+1/+1", 2);
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "activateAbility", cardId: land, index: abilityIndex(g, land, "Move a counter"), targets: [{ kind: "card", id: a }, { kind: "card", id: b }] });
    g = resolveAll(g);
    expect([cnt(g, a), cnt(g, b)]).toEqual([1, 1]);
  });

  it("Young Deathclaws : les créatures du cimetière ont la récupération au coût de mana de la carte", () => {
    let g = toMain(newTestGame(2));
    let y: string, dead: string;
    [g, y] = put(g, "p1", real("Young Deathclaws"));
    [g, dead] = put(g, "p1", fakeCard("Grosse", { typeLine: "Creature — Bear", power: "5", toughness: "5", manaCost: "{3}{G}", manaValue: 4 }));
    g = act(g, "p1", { type: "moveCard", cardId: dead, to: "graveyard", force: true });
    expect(y).toBeDefined();
    expect(abilitiesOfCard(g, g.cards[dead]!).activated.some((a) => /Exile this card from your graveyard/.test(a.text) && a.zone === "graveyard")).toBe(true);
  });

  it("Lumbering Megasloth : coûte {1} de moins par marqueur sur les joueurs et les permanents", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    [g, a] = put(g, "p1", bear("A"));
    g = setCounters(g, a, "+1/+1", 3);
    g.players.p2!.counters.rad = 2;
    const card = g.cards[g.players.p1!.zones.hand[0]!]!;
    g.cardData[card.cardId] = { ...real("Lumbering Megasloth"), id: card.cardId };
    expect(selfCostReduction(g, "p1", card, 0)).toBe(5);
  });

  it("Alpha Deathclaw : détruit un permanent en arrivant (et en devenant monstrueux)", () => {
    expect(abilitiesOf(real("Alpha Deathclaw"), 0).triggers.map((t) => t.condition.on).sort()).toEqual(["enters", "monstrous"]);
  });

  it("Harold and Bob : en mourant, revient comme Aura sur une Forêt qui produit trois mana et deux marqueurs rad", () => {
    let g = toMain(newTestGame(2));
    let hb: string, forest: string;
    [g, forest] = put(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" }));
    [g, hb] = put(g, "p1", real("Harold and Bob, First Numens"));
    g = resolveAll(g);
    g = act(g, "p1", { type: "moveCard", cardId: hb, to: "graveyard", force: true });
    g = resolveAll(g);
    expect(g.cards[hb]!.zone).toBe("battlefield");
    expect(g.cards[hb]!.attachedTo).toBe(forest);
    expect(cardTypeLine(g, g.cards[hb]!)).toMatch(/Aura/);
    expect(cardTypeLine(g, g.cards[hb]!)).not.toMatch(/Creature/);
  });

  it("Nuka-Nuke Launcher : l'adversaire reçoit deux marqueurs rad à chaque sort lancé jusqu'à la fin de son prochain tour", () => {
    let g = toMain(newTestGame(2));
    let eq: string, c: string;
    [g, eq] = put(g, "p1", real("Nuka-Nuke Launcher"));
    [g, c] = put(g, "p1", bear("Porteur"));
    g = resolveAll(g);
    g = structuredClone(g);
    g.cards[eq]!.attachedTo = c;
    g = attackAndHit(g, c);
    expect(g.delayedTriggers?.some((d) => d.untilTurnOf?.playerId === "p2")).toBe(true);
    // Tour de p2 : il lance un sort et reçoit deux marqueurs.
    g = endTurn(g, "p1");
    let spell: string;
    [g, spell] = inHand(g, "p2", fakeCard("Idée", { typeLine: "Instant", oracleText: "Draw a card.", manaCost: "{U}", manaValue: 1 }), 0);
    g = mana(g, "p2", "U");
    g = act(g, "p2", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    expect(rad(g, "p2")).toBe(2);
    // Après la fin de son tour, la capacité disparaît.
    g = structuredClone(g);
    g.players.p2!.zones.hand = g.players.p2!.zones.hand.slice(0, 5);
    g = endTurn(g, "p2");
    g = advanceUntil(g, (s) => s.turn.number > 3);
    expect(g.delayedTriggers?.some((d) => d.untilTurnOf) ?? false).toBe(false);
  });
});
