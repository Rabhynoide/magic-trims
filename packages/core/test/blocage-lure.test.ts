import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { chooseBotAction } from "../src/bot.js";
import { blockRestriction, playerProtectedFrom, protectedFromObject } from "../src/combat.js";
import { cardSupport, isLegalTarget, parsePermanentFilterText, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import { modifyDamage } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
const ok = (g: GameState, blocks: { cardId: string; attackerId: string }[]) => applyAction(g, { actorId: "p2", action: { type: "declareBlockers", blocks } }).ok;

function put(g: GameState, playerId: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
const bear = (name: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", ...extra });

const LURE = "Enchant creature\nAll creatures able to block enchanted creature do so.";

/** Les attaquants de p1 attaquent p2 ; `aura` : une aura de p1 posée sur l'attaquant d'indice 0. */
function setup(attackers: CardData[], blockers: CardData[], aura?: CardData) {
  let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
  const a: string[] = [];
  const b: string[] = [];
  for (const c of attackers) {
    let id: string;
    [g, id] = put(g, "p1", c);
    a.push(id);
  }
  for (const c of blockers) {
    let id: string;
    [g, id] = put(g, "p2", c);
    b.push(id);
  }
  if (aura) {
    let id: string;
    [g, id] = put(g, "p1", aura);
    g.cards[id]!.attachedTo = a[0]!;
  }
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: a.map((cardId) => ({ cardId, defender: "p2" })) });
  g = act(g, "p1", { type: "nextStep", to: "main2" });
  expect(g.turn.step).toBe("declareBlockers");
  return { g, a, b };
}
const blk = (cardId: string, attackerId: string) => ({ cardId, attackerId });

describe("Lure : « All creatures able to block … do so » (509.1c)", () => {
  it("Taunting Elf : toutes les créatures qui peuvent le bloquer le font", () => {
    const elf = bear("Taunting Elf", { typeLine: "Creature — Elf", oracleText: "All creatures able to block Taunting Elf do so." });
    const { g, a, b } = setup([elf], [bear("C1"), bear("C2")]);
    expect(ok(g, [])).toBe(false);
    expect(ok(g, [blk(b[0]!, a[0]!)])).toBe(false);
    expect(ok(g, [blk(b[0]!, a[0]!), blk(b[1]!, a[0]!)])).toBe(true);
  });

  it("Lure (aura) : l'attaquant enchanté doit être bloqué par tous", () => {
    const lure = fakeCard("Lure", { typeLine: "Enchantment — Aura", oracleText: LURE });
    const { g, a, b } = setup([bear("A"), bear("B")], [bear("C1"), bear("C2")], lure);
    // C1 et C2 doivent bloquer A ; B n'est pas concerné.
    expect(ok(g, [])).toBe(false);
    expect(ok(g, [blk(b[0]!, a[1]!), blk(b[1]!, a[1]!)])).toBe(false);
    expect(ok(g, [blk(b[0]!, a[0]!)])).toBe(false);
    expect(ok(g, [blk(b[0]!, a[0]!), blk(b[1]!, a[0]!)])).toBe(true);
  });

  it("une créature qui ne peut pas bloquer l'attaquant (vol) n'y est pas tenue", () => {
    const lure = fakeCard("Lure", { typeLine: "Enchantment — Aura", oracleText: LURE });
    const flyer = bear("Voleur", { oracleText: "Flying", keywords: ["Flying"] });
    const { g, a, b } = setup([flyer], [bear("C1"), bear("C2", { oracleText: "Reach", keywords: ["Reach"] })], lure);
    // C1 ne peut pas bloquer un volant : seule C2 doit bloquer.
    expect(ok(g, [blk(b[1]!, a[0]!)])).toBe(true);
    expect(ok(g, [])).toBe(false);
  });

  it("avec la menace : tous bloquent, sinon la menace serait enfreinte ; un seul bloqueur possible = aucune exigence respectable seule", () => {
    const lure = fakeCard("Lure", { typeLine: "Enchantment — Aura", oracleText: LURE });
    const menace = bear("Menaçant", { oracleText: "Menace", keywords: ["Menace"] });
    const { g, a, b } = setup([menace], [bear("C1"), bear("C2")], lure);
    expect(ok(g, [blk(b[0]!, a[0]!)])).toBe(false);
    expect(ok(g, [blk(b[0]!, a[0]!), blk(b[1]!, a[0]!)])).toBe(true);
  });
});

describe("« must be blocked if able » et « blocks each combat if able » (509.1c)", () => {
  const must = (name: string) => bear(name, { oracleText: `${name} must be blocked if able.` });

  it("au moins une créature qui peut le bloquer le bloque", () => {
    const { g, a, b } = setup([must("Proie")], [bear("C1"), bear("C2")]);
    expect(ok(g, [])).toBe(false);
    expect(ok(g, [blk(b[0]!, a[0]!)])).toBe(true);
    expect(ok(g, [blk(b[1]!, a[0]!)])).toBe(true);
  });

  it("si aucune créature ne peut le bloquer, pas d'exigence", () => {
    const flyer = bear("Proie volante", { oracleText: "Flying\nProie volante must be blocked if able.", keywords: ["Flying"] });
    let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    let a: string;
    let c: string;
    [g, a] = put(g, "p1", flyer);
    [g, c] = put(g, "p2", bear("C1"));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    // Aucun bloqueur possible : pas d'exigence, la déclaration vide est légale (ou l'étape est sautée).
    expect(g.turn.step === "declareBlockers" ? ok(g, []) : true).toBe(true);
    expect(c).toBeTruthy();
  });

  it("avec la menace : deux bloqueurs (une exigence respectée), pas un seul", () => {
    const menace = bear("Proie menaçante", { oracleText: "Menace\nProie menaçante must be blocked if able.", keywords: ["Menace"] });
    const { g, a, b } = setup([menace], [bear("C1"), bear("C2")]);
    expect(ok(g, [])).toBe(false);
    expect(ok(g, [blk(b[0]!, a[0]!)])).toBe(false);
    expect(ok(g, [blk(b[0]!, a[0]!), blk(b[1]!, a[0]!)])).toBe(true);
  });

  it("une créature qui bloque à chaque combat bloque l'un des attaquants", () => {
    const wall = bear("Mur", { oracleText: "Mur blocks each combat if able." });
    const { g, a, b } = setup([bear("A"), bear("B")], [wall]);
    expect(ok(g, [])).toBe(false);
    expect(ok(g, [blk(b[0]!, a[1]!)])).toBe(true);
  });

  it("le bot respecte l'exigence de Lure", () => {
    const lure = fakeCard("Lure", { typeLine: "Enchantment — Aura", oracleText: LURE });
    const { g, a, b } = setup([bear("A"), bear("B")], [bear("C1"), bear("C2")], lure);
    const action = chooseBotAction(g, "p2");
    expect(action).toMatchObject({ type: "declareBlockers" });
    const blocks = (action as { blocks: { cardId: string; attackerId: string }[] }).blocks;
    expect(blocks).toHaveLength(2);
    expect(blocks.every((x) => x.attackerId === a[0])).toBe(true);
    expect(blocks.map((x) => x.cardId).sort()).toEqual([...b].sort());
    expect(ok(g, blocks)).toBe(true);
  });
});

describe("lecture des effets de blocage", () => {
  it("Irresistible Prey : la cible doit être bloquée ce tour-ci", () => {
    const r = parseSpellEffects("Target creature must be blocked this turn if able.\nDraw a card.", "Irresistible Prey");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "pumpTarget", keywords: ["must be blocked if able"] });
  });

  it("Lure et Taunting Elf sont gérés", () => {
    expect(cardSupport({ name: "Lure", typeLine: "Enchantment — Aura", oracleText: LURE }).level).toBe("full");
    expect(cardSupport({ name: "Taunting Elf", typeLine: "Creature — Elf", oracleText: "All creatures able to block Taunting Elf do so." }).level).toBe("full");
  });
});

describe("702.16 : protection contre un joueur", () => {
  it("un joueur protégé contre chaque adversaire : ni ciblé ni blessé par eux, mais par lui-même", () => {
    let g = newTestGame(3);
    g = structuredClone(g);
    g.players.p2!.untilNextTurn = { protectionFromOpponents: true };
    expect(playerProtectedFrom(g, "p2", "p1")).toBe(true);
    expect(playerProtectedFrom(g, "p2", "p2")).toBe(false);
    const spec = { label: "joueur", player: true } as never;
    expect(isLegalTarget(g, spec, { kind: "player", id: "p2" }, "p1")).toBe(false);
    expect(isLegalTarget(g, spec, { kind: "player", id: "p2" }, "p2")).toBe(true);
    expect(isLegalTarget(g, spec, { kind: "player", id: "p3" }, "p1")).toBe(true);
    const src = (controllerId: string) => ({ controllerId, spell: true, combat: false });
    expect(modifyDamage(g, src("p1"), { player: "p2" }, 3)).toBe(0);
    expect(modifyDamage(g, src("p2"), { player: "p2" }, 3)).toBe(3);
  });

  it("Teferi's Protection : le texte « protection from each opponent » est lu comme « everything »", () => {
    const r = parseSpellEffects("Until your next turn, you gain protection from each opponent.", "Test");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "playerUntilNextTurn", protection: false, protectionFromOpponents: true });
  });

  it("un permanent protégé contre chaque adversaire : pas bloqué, pas ciblé, pas blessé par ce qu'ils contrôlent", () => {
    const hero = bear("Héros", { oracleText: "Protection from each opponent" });
    let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    let h: string;
    let enemy: string;
    [g, h] = put(g, "p1", hero);
    [g, enemy] = put(g, "p2", bear("Ennemi"));
    const hc = g.cards[h]!;
    const ec = g.cards[enemy]!;
    expect(protectedFromObject(g, hc, ec)).toBe(true);
    expect(blockRestriction(g, ec, hc)).toMatch(/protection/);
    const spec = { label: "créature", permanent: parsePermanentFilterText("creature")! };
    expect(isLegalTarget(g, spec, { kind: "card", id: h }, "p2", enemy)).toBe(false);
    expect(isLegalTarget(g, spec, { kind: "card", id: h }, "p1", h)).toBe(true); // sa propre capacité peut le cibler (115.5 ne vise que l'objet sur la pile)
    expect(modifyDamage(g, { controllerId: "p2", spell: false, combat: false, creature: ec }, { card: hc }, 2)).toBe(0);
    expect(modifyDamage(g, { controllerId: "p1", spell: false, combat: false }, { card: hc }, 2)).toBe(2);
  });
});
