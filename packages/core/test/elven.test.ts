import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import deck from "./elven-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; manaValue?: number; power?: string | null; toughness?: string | null; colors?: string[]; keywords?: string[] };
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    manaValue: c.manaValue ?? 0,
    colors: c.colors ?? [],
    keywords: c.keywords ?? [],
    ...(c.power ? { power: c.power, toughness: c.toughness ?? undefined } : {}),
  });
}
function setData(g: GameState, id: string, card: CardData): void {
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  setData(g, id, card);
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
const waiting = (g: GameState) =>
  g.stack.some((id) => (g.cards[id]!.modes && !g.cards[id]!.modes!.chosen) || g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice || g.cards[id]!.scry);
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !waiting(g); i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const elf = (name: string, extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Elf Warrior", manaCost: "{G}", colors: ["G"], power: "1", toughness: "1", ...extra });
const bear = (name: string, extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", colors: ["G"], power: "2", toughness: "2", ...extra });
/** p1 déclare ses attaquants contre p2 (sans résoudre les déclencheurs). */
function declare(g: GameState, attackers: string[], defender = "p2"): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  return act(g, "p1", { type: "declareAttackers", attackers: attackers.map((cardId) => ({ cardId, defender })) });
}
const life = (g: GameState, p: string) => g.players[p]!.life;
const hand = (g: GameState, p: string) => g.players[p]!.zones.hand.length;
const bf = (g: GameState, p: string) => g.players[p]!.zones.battlefield;
void hasKeyword; void creatureStats; void toMain; void bear; void elf; void declare; void life; void hand; void bf; void resolveAll; void mana; void put; void inHand; void cardSupport; void describe; void expect; void it;

describe("Elven Empire : lecture", () => {
  it("les cartes de ce lot sont gérées en entier", () => {
    const names = [
      "Dwynen, Gilt-Leaf Daen", "Skemfar Shadowsage", "Voice of Many", "Harvest Season", "Elvish Archdruid", "Marwyn, the Nurturer", "Wirewood Channeler",
      "Return Upon the Tide", "Prowess of the Fair", "Abomination of Llanowar", "Jagged-Scar Archers", "Wolverine Riders", "Elderfang Venom",
      "Twinblade Assassins", "Eyeblight Massacre", "Miara, Thorn of the Glade", "Cultivator of Blades",
    ];
    expect(names.filter((n) => cardSupport(real(n)).level !== "full")).toEqual([]);
  });
});

describe("Quantités « pour chaque » et « égal à »", () => {
  it("Dwynen : gagne 1 PV par Elfe attaquant, pas par Elfe resté au repos", () => {
    let g = newTestGame(2);
    let dwynen: string, a: string;
    [g, dwynen] = put(g, "p1", real("Dwynen, Gilt-Leaf Daen"));
    [g, a] = put(g, "p1", elf("Elfe A"));
    [g] = put(g, "p1", elf("Elfe au repos"));
    [g] = put(g, "p1", bear("Ours"));
    const before = life(g, "p1");
    g = resolveAll(declare(g, [dwynen, a]));
    expect(life(g, "p1")).toBe(before + 2);
  });

  it("Rhys : gagne 1 PV par Elfe que vous contrôlez", () => {
    let g = newTestGame(2);
    let rhys: string;
    [g, rhys] = put(g, "p1", real("Rhys the Exiled"));
    [g] = put(g, "p1", elf("Elfe A"));
    [g] = put(g, "p1", bear("Ours"));
    const before = life(g, "p1");
    g = resolveAll(declare(g, [rhys]));
    expect(life(g, "p1")).toBe(before + 2);
  });

  it("Wolverine Riders : un autre Elfe arrive, gagne des PV égaux à son endurance", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", real("Wolverine Riders"));
    const before = life(g, "p1");
    [g] = put(g, "p1", elf("Elfe costaud", { power: "1", toughness: "4" }), 1);
    g = resolveAll(g);
    expect(life(g, "p1")).toBe(before + 4);
    // Un non-Elfe ne déclenche rien.
    [g] = put(g, "p1", bear("Ours", { toughness: "5" }), 2);
    g = resolveAll(g);
    expect(life(g, "p1")).toBe(before + 4);
  });

  it("Voice of Many : une carte par adversaire qui contrôle moins de créatures que vous", () => {
    let g = newTestGame(3);
    [g] = put(g, "p1", elf("Elfe A"));
    [g] = put(g, "p2", bear("Ours de p2"));
    // p2 : 1 créature, p3 : aucune ; avec Voice of Many, p1 en a 2 : p2 et p3 en ont moins.
    const before = hand(g, "p1");
    [g] = put(g, "p1", real("Voice of Many"), 1);
    g = resolveAll(g);
    expect(hand(g, "p1")).toBe(before - 1 + 2);
    // Si l'adversaire en a autant, il ne compte plus.
    let h = newTestGame(2);
    [h] = put(h, "p2", bear("Ours de p2"));
    const hb = hand(h, "p1");
    [h] = put(h, "p1", real("Voice of Many"));
    h = resolveAll(h);
    expect(hand(h, "p1")).toBe(hb - 1);
  });

  it("Skemfar Shadowsage : X = le plus grand nombre de créatures qui partagent un type", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", elf("Elfe A"));
    [g] = put(g, "p1", elf("Elfe B"));
    [g] = put(g, "p1", bear("Ours"));
    let sage: string;
    [g, sage] = put(g, "p1", real("Skemfar Shadowsage"), 1);
    g = resolveAll(g);
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.sourceId === sage)!;
    g = act(g, "p1", { type: "chooseModes", cardId: trigger.instanceId, modes: [0] } as GameAction);
    g = resolveAll(g);
    // Elfes : A, B et Skemfar (Elf Cleric) = 3.
    expect(life(g, "p2")).toBe(40 - 3);
    expect(life(g, "p1")).toBe(40);
  });

  it("Abomination of Llanowar : Elfes sur le champ de bataille + cartes d'Elfe au cimetière", () => {
    let g = newTestGame(2);
    let abo: string, dead: string;
    [g, abo] = put(g, "p1", real("Abomination of Llanowar"));
    expect(creatureStats(g, g.cards[abo]!)).toMatchObject({ power: 1, toughness: 1 });
    [g] = put(g, "p1", elf("Elfe A"), 1);
    [g, dead] = put(g, "p1", elf("Elfe mort"), 2);
    g = act(g, "p1", { type: "moveCard", cardId: dead, to: "graveyard" });
    expect(creatureStats(g, g.cards[abo]!)).toMatchObject({ power: 3, toughness: 3 });
    expect(hasKeyword(g, g.cards[abo]!, "Vigilance")).toBe(true);
    expect(hasKeyword(g, g.cards[abo]!, "Menace")).toBe(true);
  });

  it("Jagged-Scar Archers : sa force = Elfes ; blesse une créature volante, pas les autres", () => {
    let g = newTestGame(2);
    let archers: string, flyer: string, walker: string;
    [g, archers] = put(g, "p1", real("Jagged-Scar Archers"));
    [g] = put(g, "p1", elf("Elfe A"), 1);
    [g, flyer] = put(g, "p2", bear("Oiseau", { keywords: ["Flying"], oracleText: "Flying", power: "1", toughness: "2" }));
    [g, walker] = put(g, "p2", bear("Ours", { toughness: "2" }), 1);
    expect(creatureStats(g, g.cards[archers]!)).toMatchObject({ power: 2, toughness: 2 });
    expect(() => act(g, "p1", { type: "activateAbility", cardId: archers, index: 0, targets: [{ kind: "card", id: walker }] })).toThrow();
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: archers, index: 0, targets: [{ kind: "card", id: flyer }] }));
    expect(g.cards[flyer]!.zone).toBe("graveyard");
  });
});

describe("Capacités de mana spéciales", () => {
  it("Elvish Archdruid : {G} par Elfe que vous contrôlez", () => {
    let g = newTestGame(2);
    let druid: string;
    [g, druid] = put(g, "p1", real("Elvish Archdruid"));
    [g] = put(g, "p1", elf("Elfe A"), 1);
    [g] = put(g, "p1", bear("Ours"), 2);
    g = act(g, "p1", { type: "activateAbility", cardId: druid, index: 0 });
    // Archdruid et Elfe A : 2 Elfes.
    expect(g.players.p1!.manaPool.G).toBe(2);
    expect(g.cards[druid]!.tapped).toBe(true);
  });

  it("Marwyn : autant de {G} que sa force (marqueurs compris)", () => {
    let g = newTestGame(2);
    let marwyn: string;
    [g, marwyn] = put(g, "p1", real("Marwyn, the Nurturer"));
    g = act(g, "p1", { type: "activateAbility", cardId: marwyn, index: 0 });
    expect(g.players.p1!.manaPool.G).toBe(1);
    // Un autre Elfe arrive : un marqueur +1/+1 sur Marwyn.
    let h = newTestGame(2);
    [h, marwyn] = put(h, "p1", real("Marwyn, the Nurturer"));
    [h] = put(h, "p1", elf("Elfe A"), 1);
    h = resolveAll(h);
    h = act(h, "p1", { type: "activateAbility", cardId: marwyn, index: 0 });
    expect(h.players.p1!.manaPool.G).toBe(2);
  });

  it("Wirewood Channeler : X mana d'une couleur, X = Elfes sur le champ de bataille (aussi chez l'adversaire)", () => {
    let g = newTestGame(2);
    let channeler: string;
    [g, channeler] = put(g, "p1", real("Wirewood Channeler"));
    [g] = put(g, "p2", elf("Elfe adverse"));
    [g] = put(g, "p2", bear("Ours"), 1);
    expect(() => act(g, "p1", { type: "activateAbility", cardId: channeler, index: 0 })).toThrow();
    g = act(g, "p1", { type: "activateAbility", cardId: channeler, index: 0, color: "U" });
    // Le Channeler lui-même est un Elfe, l'adversaire en a un autre.
    expect(g.players.p1!.manaPool.U).toBe(2);
  });
});

describe("Jetons, bonus et déclencheurs", () => {
  it("Return Upon the Tide : deux jetons Elfe seulement si la créature revenue est un Elfe", () => {
    for (const [card, tokens] of [[elf("Elfe mort"), 2], [bear("Ours mort"), 0]] as const) {
      let g = toMain(newTestGame(2));
      let dead: string, spell: string;
      [g, dead] = inHand(g, "p1", card, 1);
      g = act(g, "p1", { type: "moveCard", cardId: dead, to: "graveyard" });
      [g, spell] = inHand(g, "p1", real("Return Upon the Tide"));
      g = mana(g, "p1", "CCCCB");
      g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: dead }] } as GameAction));
      expect(g.cards[dead]!.zone).toBe("battlefield");
      expect(bf(g, "p1").filter((id) => g.cards[id]!.isToken)).toHaveLength(tokens);
    }
  });

  it("Prowess of the Fair : un jeton quand un autre Elfe non-jeton va au cimetière", () => {
    let g = newTestGame(2);
    let victim: string, token: string;
    [g] = put(g, "p1", real("Prowess of the Fair"));
    [g, victim] = put(g, "p1", elf("Elfe"), 1);
    g = act(g, "p1", { type: "moveCard", cardId: victim, to: "graveyard" });
    g = resolveAll(g);
    const pending = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (pending) g = resolveAll(act(g, "p1", { type: "decideOptional", cardId: pending.instanceId, accept: true }));
    expect(bf(g, "p1").filter((id) => g.cards[id]!.isToken)).toHaveLength(1);
    // Le jeton qui meurt ne redéclenche pas.
    token = bf(g, "p1").find((id) => g.cards[id]!.isToken)!;
    g = resolveAll(act(g, "p1", { type: "moveCard", cardId: token, to: "graveyard" }));
    expect(g.stack.filter((id) => g.cards[id]!.ability)).toHaveLength(0);
  });

  it("Elderfang Venom : les Elfes attaquants ont la déviation ; un Elfe qui meurt draine 1", () => {
    let g = newTestGame(2);
    let a: string, idle: string;
    [g] = put(g, "p1", real("Elderfang Venom"));
    [g, a] = put(g, "p1", elf("Elfe attaquant"), 1);
    [g, idle] = put(g, "p1", elf("Elfe au repos"), 2);
    g = declare(g, [a]);
    expect(hasKeyword(g, g.cards[a]!, "Deathtouch")).toBe(true);
    expect(hasKeyword(g, g.cards[idle]!, "Deathtouch")).toBe(false);
    const l1 = life(g, "p1"), l2 = life(g, "p2");
    g = resolveAll(act(g, "p1", { type: "moveCard", cardId: idle, to: "graveyard" }));
    expect(life(g, "p1")).toBe(l1 + 1);
    expect(life(g, "p2")).toBe(l2 - 1);
  });

  it("Eyeblight Massacre : -2/-2 aux créatures qui ne sont pas des Elfes, de tous les joueurs", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string, spell: string, theirElf: string;
    [g, mine] = put(g, "p1", bear("Ours à moi", { toughness: "3" }), 1);
    [g, theirs] = put(g, "p2", bear("Ours adverse"));
    [g, theirElf] = put(g, "p2", elf("Elfe adverse", { toughness: "2" }), 1);
    [g, spell] = inHand(g, "p1", real("Eyeblight Massacre"));
    g = mana(g, "p1", "CCBB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(creatureStats(g, g.cards[mine]!)).toMatchObject({ power: 0, toughness: 1 });
    expect(g.cards[theirs]!.zone).toBe("graveyard");
    expect(g.cards[theirElf]!.zone).toBe("battlefield");
  });

  it("Twinblade Assassins : pioche en fin de tour seulement si une créature est morte ce tour-là", () => {
    for (const died of [true, false]) {
      let g = newTestGame(2);
      let victim: string;
      [g] = put(g, "p1", real("Twinblade Assassins"));
      [g, victim] = put(g, "p2", bear("Ours"));
      if (died) g = act(g, "p2", { type: "moveCard", cardId: victim, to: "graveyard" });
      const before = hand(g, "p1");
      g = act(g, "p1", { type: "nextStep", to: "end" });
      g = resolveAll(g);
      expect(hand(g, "p1")).toBe(before + (died ? 1 : 0));
    }
  });

  it("Miara : paie {1} et 1 PV quand un Elfe meurt pour piocher", () => {
    let g = newTestGame(2);
    let victim: string, miara: string;
    [g, miara] = put(g, "p1", real("Miara, Thorn of the Glade"));
    [g, victim] = put(g, "p1", elf("Elfe"), 1);
    g = mana(g, "p1", "C");
    const before = hand(g, "p1"), l = life(g, "p1");
    g = resolveAll(act(g, "p1", { type: "moveCard", cardId: victim, to: "graveyard" }));
    const pending = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision)!;
    g = resolveAll(act(g, "p1", { type: "decideOptional", cardId: pending.instanceId, accept: true }));
    expect(hand(g, "p1")).toBe(before + 1);
    expect(life(g, "p1")).toBe(l - 1);
    expect(g.players.p1!.manaPool.C).toBe(0);
    void miara;
  });
});

describe("Cultivator of Blades", () => {
  const enter = (accept: boolean) => {
    let g = newTestGame(2);
    let c: string;
    [g, c] = put(g, "p1", real("Cultivator of Blades"));
    const pending = g.stack.map((id) => g.cards[id]!).find((x) => x.ability?.awaitingDecision) ?? (g = resolveAll(g), g.stack.map((id) => g.cards[id]!).find((x) => x.ability?.awaitingDecision))!;
    g = resolveAll(act(g, "p1", { type: "decideOptional", cardId: pending!.instanceId, accept }));
    return { g, c };
  };
  it("Fabricate 2 : deux marqueurs si on accepte", () => {
    const { g, c } = enter(true);
    expect(g.cards[c]!.counters["+1/+1"]).toBe(2);
    expect(creatureStats(g, g.cards[c]!)).toMatchObject({ power: 3, toughness: 3 });
  });
  it("Fabricate 2 : deux jetons Servo si on refuse", () => {
    const { g, c } = enter(false);
    expect(g.cards[c]!.counters["+1/+1"] ?? 0).toBe(0);
    const servos = bf(g, "p1").filter((id) => g.cards[id]!.isToken);
    expect(servos).toHaveLength(2);
    expect(g.cardData[g.cards[servos[0]!]!.cardId]!.typeLine).toContain("Artifact Creature");
  });
  it("à l'attaque : les autres attaquants gagnent +X/+X, X = sa force", () => {
    let { g, c } = enter(true);
    let a: string, idle: string;
    delete g.cards[c]!.summoningSick;
    [g, a] = put(g, "p1", bear("Ours"), 1);
    [g, idle] = put(g, "p1", bear("Ours au repos"), 2);
    g = declare(g, [c, a]);
    const trigger = g.stack.map((id) => g.cards[id]!).find((x) => x.ability?.sourceId === c)!;
    g = resolveAll(g);
    const pending = g.stack.map((id) => g.cards[id]!).find((x) => x.ability?.awaitingDecision);
    if (pending) g = resolveAll(act(g, "p1", { type: "decideOptional", cardId: pending.instanceId, accept: true }));
    void trigger;
    expect(creatureStats(g, g.cards[a]!)).toMatchObject({ power: 5, toughness: 5 });
    expect(creatureStats(g, g.cards[idle]!)).toMatchObject({ power: 2, toughness: 2 });
    expect(creatureStats(g, g.cards[c]!)).toMatchObject({ power: 3, toughness: 3 });
  });
});

describe("Harvest Season", () => {
  it("cherche jusqu'à X terrains de base, X = créatures engagées", () => {
    let g = toMain(newTestGame(2));
    let spell: string, a: string, b: string;
    [g, a] = put(g, "p1", elf("Elfe A"), 1);
    [g, b] = put(g, "p1", elf("Elfe B"), 2);
    [g] = put(g, "p1", elf("Elfe dégagé"), 3);
    g = act(g, "p1", { type: "setTapped", cardIds: [a, b], tapped: true } as GameAction);
    g = structuredClone(g);
    for (const id of g.players.p1!.zones.library.slice(0, 5)) setData(g, id, fakeCard("Forêt", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0 }));
    [g, spell] = inHand(g, "p1", real("Harvest Season"));
    g = mana(g, "p1", "CCG");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    const choice = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
    expect(choice.cardChoice!.max).toBe(2);
    const lands = bf(g, "p1").length;
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: choice.cardChoice!.options.slice(0, 2) }));
    expect(bf(g, "p1").length).toBe(lands + 2);
    expect(bf(g, "p1").slice(-2).every((id) => g.cards[id]!.tapped)).toBe(true);
  });
});
