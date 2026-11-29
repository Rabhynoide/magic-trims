import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { canAttack, creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport, matchesPermanent, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import { hasCreatureType } from "../src/statics.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./fynn-cimetiere-oracle.json" with { type: "json" };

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; manaValue?: number; power?: string; toughness?: string; colors?: string[] };

/** Une carte du deck Fynn, avec son texte Oracle exact. */
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    manaValue: c.manaValue ?? 0,
    colors: c.colors ?? [],
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
  });
}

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

function toGraveyard(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard" });
  return [g, id];
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

/** Passe la priorité jusqu'à ce qu'une capacité facultative attende la réponse de son contrôleur. */
function untilDecision(g: GameState): { g: GameState; id: string } {
  for (let i = 0; i < 20; i++) {
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (waiting) return { g, id: waiting.instanceId };
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  throw new Error("Aucune capacité n'attend de réponse");
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", colors: ["G"] });

describe("Fynn : niveau de support", () => {
  it("les cartes du lot sont entièrement gérées", () => {
    for (const name of ["Wilt", "Untamed Kavu", "Deathmist Raptor", "Search for Tomorrow", "Raven Wings", "Wild Growth", "Wasteland Viper", "Instill Energy", "Regenesis", "Narnam Renegade"]) {
      expect(cardSupport(real(name)), name).toMatchObject({ level: "full", unknown: [] });
    }
    // Planewide Celebration : seule la prolifération (autre lot) reste à lire.
    expect(cardSupport(real("Planewide Celebration")).unknown.filter((u) => u !== "Proliferate.")).toEqual([]);
  });
});

describe("Cyclage d'un éphémère", () => {
  it("Wilt : se cycle depuis la main pour {2}", () => {
    let g = toMain(newTestGame(2));
    let wilt: string;
    [g, wilt] = inHand(g, "p1", real("Wilt"));
    const handBefore = g.players.p1!.zones.hand.length;
    g = mana(g, "p1", "GG");
    g = act(g, "p1", { type: "activateAbility", cardId: wilt, index: 0 });
    g = resolveAll(g);
    expect(g.cards[wilt]!.zone).toBe("graveyard");
    expect(g.players.p1!.zones.hand.length).toBe(handBefore); // une carte défaussée, une piochée
    expect(g.players.p1!.manaPool.G).toBe(0);
  });
});

describe("Bloodrush", () => {
  it("Wasteland Viper : se défausse pour donner +1/+2 et le contact mortel à un attaquant", () => {
    let g = toMain(newTestGame(2));
    let attacker: string, viper: string;
    [g, attacker] = put(g, "p1", bear("Attaquant"), 0);
    [g, viper] = inHand(g, "p1", real("Wasteland Viper"), 0);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: attacker, defender: "p2" }] });
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "activateAbility", cardId: viper, index: 0, targets: [{ kind: "card", id: attacker }] });
    g = resolveAll(g);
    expect(g.cards[viper]!.zone).toBe("graveyard");
    expect(creatureStats(g, g.cards[attacker]!)).toEqual({ power: 3, toughness: 4 });
    expect(hasKeyword(g, g.cards[attacker]!, "Deathtouch")).toBe(true);
  });

  it("Wasteland Viper : la cible doit être une créature attaquante", () => {
    let g = toMain(newTestGame(2));
    let blank: string, viper: string;
    [g, blank] = put(g, "p1", bear("Spectateur"), 0);
    [g, viper] = inHand(g, "p1", real("Wasteland Viper"), 0);
    g = mana(g, "p1", "G");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: viper, index: 0, targets: [{ kind: "card", id: blank }] })).toMatch(/Cible invalide/);
  });
});

describe("Wild Growth", () => {
  it("le terrain enchanté produit un {G} de plus, pour son contrôleur", () => {
    let g = toMain(newTestGame(2));
    let forest: string, growth: string;
    [g, forest] = put(g, "p1", fakeCard("Forest", { typeLine: "Basic Land — Forest", manaCost: "", oracleText: "({T}: Add {G}.)", manaValue: 0 }), 0);
    [g, growth] = inHand(g, "p1", real("Wild Growth"), 0);
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "castSpell", cardId: growth, targets: [{ kind: "card", id: forest }] });
    g = resolveAll(g);
    expect(g.cards[growth]!.attachedTo).toBe(forest);
    g = act(g, "p1", { type: "tapForMana", cardId: forest });
    expect(g.players.p1!.manaPool.G).toBe(2);
  });
});

describe("Raven Wings", () => {
  it("la créature équipée gagne +1/+0, le vol et le type Oiseau (couche 4)", () => {
    let g = toMain(newTestGame(2));
    let c: string, wings: string;
    [g, c] = put(g, "p1", bear(), 0);
    [g, wings] = put(g, "p1", real("Raven Wings"), 0);
    expect(hasCreatureType(g, g.cards[c]!, "Bird")).toBe(false);
    g = mana(g, "p1", "GG");
    g = act(g, "p1", { type: "activateAbility", cardId: wings, index: 0, targets: [{ kind: "card", id: c }] });
    g = resolveAll(g);
    expect(g.cards[wings]!.attachedTo).toBe(c);
    expect(creatureStats(g, g.cards[c]!)).toEqual({ power: 3, toughness: 2 });
    expect(hasKeyword(g, g.cards[c]!, "Flying")).toBe(true);
    expect(hasCreatureType(g, g.cards[c]!, "Bird")).toBe(true);
    // Les filtres « Bird » du moteur le voient aussi.
    const filter = { types: ["creature"], notTypes: [], controller: "you" as const, subtype: "Bird" };
    expect(matchesPermanent(g, g.cards[c]!, filter, "p1")).toBe(true);
    // Son type d'origine reste.
    expect(hasCreatureType(g, g.cards[c]!, "Bear")).toBe(true);
  });
});

describe("Instill Energy", () => {
  it("la créature enchantée peut attaquer dès son arrivée, sans avoir la célérité", () => {
    let g = toMain(newTestGame(2));
    let c: string, aura: string;
    [g, c] = put(g, "p1", bear(), 0);
    g.cards[c]!.summoningSick = true;
    expect(canAttack(g, g.cards[c]!)).toBe(false);
    [g, aura] = inHand(g, "p1", real("Instill Energy"), 0);
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "castSpell", cardId: aura, targets: [{ kind: "card", id: c }] });
    g = resolveAll(g);
    expect(g.cards[aura]!.attachedTo).toBe(c);
    expect(canAttack(g, g.cards[c]!)).toBe(true);
    expect(hasKeyword(g, g.cards[c]!, "Haste")).toBe(false);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: c, defender: "p2" }] });
    expect(g.combat!.attackers[c]).toBeDefined();
  });

  it("{0} : dégage la créature enchantée, une fois par tour et pendant son tour", () => {
    let g = toMain(newTestGame(2));
    let c: string, aura: string;
    [g, c] = put(g, "p1", bear(), 0);
    [g, aura] = put(g, "p1", real("Instill Energy"), 0);
    g.cards[aura]!.attachedTo = c;
    g.cards[c]!.tapped = true;
    g = act(g, "p1", { type: "activateAbility", cardId: aura, index: 0 });
    g = resolveAll(g);
    expect(g.cards[c]!.tapped).toBe(false);
    g.cards[c]!.tapped = true;
    expect(refuse(g, "p1", { type: "activateAbility", cardId: aura, index: 0 })).toMatch(/une seule fois/);
  });
});

describe("Kicker", () => {
  it("Untamed Kavu : sans kicker, pas de marqueurs ; avec kicker {3}, trois marqueurs +1/+1", () => {
    let g = toMain(newTestGame(2));
    let kavu: string;
    [g, kavu] = inHand(g, "p1", real("Untamed Kavu"), 0);
    g = mana(g, "p1", "GGGGG");
    g = act(g, "p1", { type: "castSpell", cardId: kavu, kicked: true });
    expect(g.players.p1!.manaPool.G).toBe(0);
    g = resolveAll(g);
    expect(g.cards[kavu]!.counters["+1/+1"]).toBe(3);
    expect(creatureStats(g, g.cards[kavu]!)).toEqual({ power: 5, toughness: 5 });

    let h = toMain(newTestGame(2));
    let kavu2: string;
    [h, kavu2] = inHand(h, "p1", real("Untamed Kavu"), 0);
    h = mana(h, "p1", "GG");
    h = act(h, "p1", { type: "castSpell", cardId: kavu2 });
    h = resolveAll(h);
    expect(h.cards[kavu2]!.counters["+1/+1"] ?? 0).toBe(0);
    expect(creatureStats(h, h.cards[kavu2]!)).toEqual({ power: 2, toughness: 2 });
  });

  it("le kicker se paie en plus, et une carte sans kicker le refuse", () => {
    let g = toMain(newTestGame(2));
    let kavu: string, b: string;
    [g, kavu] = inHand(g, "p1", real("Untamed Kavu"), 0);
    g = mana(g, "p1", "GG");
    expect(refuse(g, "p1", { type: "castSpell", cardId: kavu, kicked: true })).toMatch(/mana/i);
    [g, b] = inHand(g, "p1", bear(), 1);
    expect(refuse(g, "p1", { type: "castSpell", cardId: b, kicked: true })).toMatch(/kicker/);
  });
});

describe("Révolte", () => {
  it("Narnam Renegade : un marqueur +1/+1 seulement si un permanent est parti ce tour", () => {
    let g = toMain(newTestGame(2));
    let victim: string, narnam: string;
    [g, narnam] = inHand(g, "p1", real("Narnam Renegade"), 0);
    g = mana(g, "p1", "GG");
    g = act(g, "p1", { type: "castSpell", cardId: narnam });
    g = resolveAll(g);
    expect(g.cards[narnam]!.counters["+1/+1"] ?? 0).toBe(0);

    let h = toMain(newTestGame(2));
    let narnam2: string;
    [h, victim] = put(h, "p1", bear(), 0);
    [h, narnam2] = inHand(h, "p1", real("Narnam Renegade"), 0);
    h = act(h, "p1", { type: "moveCard", cardId: victim, to: "graveyard" });
    h = mana(h, "p1", "G");
    h = act(h, "p1", { type: "castSpell", cardId: narnam2 });
    h = resolveAll(h);
    expect(h.cards[narnam2]!.counters["+1/+1"]).toBe(1);
  });

  it("un permanent d'un adversaire qui part ne compte pas, ni celui d'un tour précédent", () => {
    let g = toMain(newTestGame(2));
    let foe: string, own: string;
    [g, foe] = put(g, "p2", bear(), 0);
    g = act(g, "p2", { type: "moveCard", cardId: foe, to: "graveyard" });
    expect(g.players.p1!.leftBattlefieldTurn).toBeUndefined();
    [g, own] = put(g, "p1", bear(), 0);
    g = act(g, "p1", { type: "moveCard", cardId: own, to: "graveyard" });
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    let narnam: string;
    [g, narnam] = inHand(g, "p1", real("Narnam Renegade"), 0);
    g = toMain(g);
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "castSpell", cardId: narnam });
    g = resolveAll(g);
    expect(g.cards[narnam]!.counters["+1/+1"] ?? 0).toBe(0);
  });
});

describe("Regenesis", () => {
  it("retourne jusqu'à deux cartes de permanent du cimetière dans la main, toutes différentes", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, spell: string, regen: string;
    [g, a] = toGraveyard(g, "p1", bear("Ours A"), 0);
    [g, b] = toGraveyard(g, "p1", bear("Ours B"), 0);
    [g, spell] = toGraveyard(g, "p1", fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", colors: ["R"] }), 0);
    [g, regen] = inHand(g, "p1", real("Regenesis"), 0);
    g = mana(g, "p1", "GGGGG");
    const targets = [{ kind: "card" as const, id: a }, { kind: "card" as const, id: a }];
    expect(refuse(g, "p1", { type: "castSpell", cardId: regen, targets })).toMatch(/deux fois/);
    expect(refuse(g, "p1", { type: "castSpell", cardId: regen, targets: [{ kind: "card", id: spell }] })).toMatch(/Cible invalide/);
    g = act(g, "p1", { type: "castSpell", cardId: regen, targets: [{ kind: "card", id: a }, { kind: "card", id: b }] });
    g = resolveAll(g);
    expect(g.cards[a]!.zone).toBe("hand");
    expect(g.cards[b]!.zone).toBe("hand");
    expect(g.cards[spell]!.zone).toBe("graveyard");
  });

  it("« jusqu'à deux » : une seule cible, ou aucune, est permise", () => {
    let g = toMain(newTestGame(2));
    let a: string, regen: string;
    [g, a] = toGraveyard(g, "p1", bear("Ours A"), 0);
    [g, regen] = inHand(g, "p1", real("Regenesis"), 0);
    g = mana(g, "p1", "GGGGG");
    g = act(g, "p1", { type: "castSpell", cardId: regen, targets: [{ kind: "card", id: a }] });
    g = resolveAll(g);
    expect(g.cards[a]!.zone).toBe("hand");
  });
});

describe("Planewide Celebration", () => {
  it("lit « Choose four » avec le même mode plusieurs fois, un jeton de toutes les couleurs", () => {
    const parsed = parseSpellEffects(real("Planewide Celebration").oracleText, "Planewide Celebration");
    expect(parsed.modes).toMatchObject({ min: 4, max: 4, repeat: true });
    expect(parsed.modes!.list).toHaveLength(4);
    expect(parsed.modes!.list[0]!.effects[0]).toMatchObject({ type: "token", token: { power: "2", toughness: "2", allColors: true } });
  });

  it("jeton ×2, gain de vie ×2 : le même mode est joué deux fois", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Planewide Celebration"), 0);
    g = mana(g, "p1", "GGGGGGG");
    const life = g.players.p1!.life;
    const tokens = g.players.p1!.zones.battlefield.length;
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, modes: [0, 0, 3] })).toMatch(/modes/);
    g = act(g, "p1", { type: "castSpell", cardId: spell, modes: [0, 0, 3, 3] });
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 8);
    const made = g.players.p1!.zones.battlefield.slice(tokens).map((id) => g.cards[id]!);
    expect(made).toHaveLength(2);
    expect(made.every((c) => c.isToken)).toBe(true);
  });

  it("le mode « retourner une carte » avec deux exemplaires demande deux cibles", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, spell: string;
    [g, a] = toGraveyard(g, "p1", bear("Ours A"), 0);
    [g, b] = toGraveyard(g, "p1", bear("Ours B"), 0);
    [g, spell] = inHand(g, "p1", real("Planewide Celebration"), 0);
    g = mana(g, "p1", "GGGGGGG");
    g = act(g, "p1", {
      type: "castSpell",
      cardId: spell,
      modes: [1, 1, 3, 3],
      targets: [{ kind: "card", id: a }, { kind: "card", id: b }],
    });
    g = resolveAll(g);
    expect(g.cards[a]!.zone).toBe("hand");
    expect(g.cards[b]!.zone).toBe("hand");
  });
});

describe("Suspension", () => {
  it("Search for Tomorrow : suspendue pour {G} avec deux marqueurs, lancée gratuitement au 2e entretien", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Search for Tomorrow"), 0);
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "suspend", cardId: spell });
    expect(g.cards[spell]!.zone).toBe("exile");
    expect(g.cards[spell]!.counters["time"]).toBe(2);
    expect(g.players.p1!.manaPool.G).toBe(0);
    // Pas encore lançable depuis l'exil.
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell })).toBeTruthy();
    // Premier entretien : la capacité déclenchée est sur la pile, puis un marqueur de moins.
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    expect(g.stack.length).toBe(1);
    expect(g.cards[spell]!.counters["time"]).toBe(2);
    g = resolveAll(g);
    expect(g.cards[spell]!.counters["time"]).toBe(1);
    expect(g.cards[spell]!.zone).toBe("exile");
    expect(g.cards[spell]!.castPermission).toBeUndefined();
    // Second entretien : le dernier marqueur est retiré, une seconde capacité se déclenche et donne le lancer gratuit.
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = resolveAll(g);
    expect(g.cards[spell]!.counters["time"] ?? 0).toBe(0);
    expect(g.cards[spell]!.castPermission).toMatchObject({ free: true, suspend: true, step: "upkeep" });
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    expect(g.cards[spell]!.zone).toBe("graveyard");
    expect(g.players.p1!.manaPool).toMatchObject({ G: 0 });
  });

  it("si on ne la lance pas pendant l'entretien, elle reste exilée pour toujours", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Search for Tomorrow"), 0);
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "suspend", cardId: spell });
    for (let i = 0; i < 2; i++) {
      g = endTurn(g, "p1");
      g = endTurn(g, "p2");
      g = resolveAll(g);
    }
    // Le dernier marqueur retiré : la carte se lance pendant la résolution (702.62a), ou jamais.
    expect(g.pendingCast?.cardId).toBe(spell);
    g = act(g, "p1", { type: "declineCast", cardId: spell });
    g = resolveAll(g);
    g = toMain(g);
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell })).toBeTruthy();
    expect(g.cards[spell]!.zone).toBe("exile");
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = resolveAll(g);
    expect(g.cards[spell]!.counters["time"] ?? 0).toBe(0);
    expect(g.cards[spell]!.zone).toBe("exile");
  });

  it("la suspension demande le bon moment et le bon coût", () => {
    let g = toMain(newTestGame(2));
    let spell: string, b: string;
    [g, spell] = inHand(g, "p1", real("Search for Tomorrow"), 0);
    expect(refuse(g, "p1", { type: "suspend", cardId: spell })).toMatch(/mana/i);
    [g, b] = inHand(g, "p1", bear(), 1);
    g = mana(g, "p1", "G");
    expect(refuse(g, "p1", { type: "suspend", cardId: b })).toMatch(/suspension/i);
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    expect(refuse(g, "p1", { type: "suspend", cardId: spell })).toBeTruthy();
  });

  it("une créature lancée par suspension a la célérité", () => {
    let g = toMain(newTestGame(2));
    let c: string;
    const rhox = fakeCard("Rift Bolt Guy", { typeLine: "Creature — Elemental", power: "3", toughness: "3", manaCost: "{2}{R}", colors: ["R"], oracleText: "Suspend 1—{R}" });
    [g, c] = inHand(g, "p1", rhox, 0);
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "suspend", cardId: c });
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = resolveAll(g);
    g = act(g, "p1", { type: "castSpell", cardId: c });
    g = resolveAll(g);
    expect(g.cards[c]!.zone).toBe("battlefield");
    expect(hasKeyword(g, g.cards[c]!, "Haste")).toBe(true);
    expect(canAttack(g, g.cards[c]!)).toBe(true);
  });
});

describe("Morph à coût simple autre que du mana", () => {
  const cutthroat = fakeCard("Zombie Cutthroat", { typeLine: "Creature — Zombie", power: "2", toughness: "2", manaCost: "{3}{B}", colors: ["B"], oracleText: "Morph—Pay 5 life (You may cast this card face down as a 2/2 creature for {3}. Turn it face up any time for its morph cost.)\nWhen ~ is turned face up, draw a card." });
  const raider = fakeCard("Gathan Raider", { typeLine: "Creature — Human Wizard", power: "3", toughness: "3", manaCost: "{3}{R}", colors: ["R"], oracleText: "Hellbent — ~ gets +2/+2 as long as you have no cards in hand.\nMorph—Discard a card (You may cast this card face down as a 2/2 creature for {3}. Turn it face up any time for its morph cost.)" });

  it("Morph—Pay 5 life : paie les PV, pas de marqueur sans mégamorphe", () => {
    let g = toMain(newTestGame(2));
    let c: string;
    [g, c] = inHand(g, "p1", cutthroat, 0);
    g = mana(g, "p1", "BBB");
    g = act(g, "p1", { type: "castMorph", cardId: c });
    g = resolveAll(g);
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "turnFaceUp", cardId: c });
    expect(g.players.p1!.life).toBe(life - 5);
    expect(g.cards[c]!.faceDown).toBe(false);
    expect(g.cards[c]!.counters["+1/+1"] ?? 0).toBe(0);
  });

  it("Morph—Discard a card : demande la carte à défausser", () => {
    let g = toMain(newTestGame(2));
    let c: string, other: string;
    [g, c] = inHand(g, "p1", raider, 0);
    g = mana(g, "p1", "BBB");
    g = act(g, "p1", { type: "castMorph", cardId: c });
    g = resolveAll(g);
    other = g.players.p1!.zones.hand[0]!;
    expect(refuse(g, "p1", { type: "turnFaceUp", cardId: c })).toMatch(/défausser/);
    g = act(g, "p1", { type: "turnFaceUp", cardId: c, choice: other });
    expect(g.cards[other]!.zone).toBe("graveyard");
    expect(g.cards[c]!.faceDown).toBe(false);
  });
});

describe("Mégamorphe et Deathmist Raptor", () => {
  it("se lance face cachée pour {3}, est une 2/2 sans nom, et se retourne pour {4}{G} avec un marqueur", () => {
    let g = toMain(newTestGame(2));
    let raptor: string;
    [g, raptor] = inHand(g, "p1", real("Deathmist Raptor"), 0);
    g = mana(g, "p1", "GGG");
    g = act(g, "p1", { type: "castMorph", cardId: raptor });
    expect(g.cards[raptor]!.faceDown).toBe(true);
    g = resolveAll(g);
    const c = g.cards[raptor]!;
    expect(c.zone).toBe("battlefield");
    expect(c.faceDown).toBe(true);
    expect(creatureStats(g, c)).toEqual({ power: 2, toughness: 2 });
    expect(hasKeyword(g, c, "Deathtouch")).toBe(false);
    // L'adversaire ne voit pas la carte.
    expect(refuse(g, "p2", { type: "turnFaceUp", cardId: raptor })).toBeTruthy();
    g = mana(g, "p1", "GGGGG");
    g = act(g, "p1", { type: "turnFaceUp", cardId: raptor });
    expect(g.cards[raptor]!.faceDown).toBe(false);
    expect(g.cards[raptor]!.counters["+1/+1"]).toBe(1);
    expect(creatureStats(g, g.cards[raptor]!)).toEqual({ power: 4, toughness: 4 });
    expect(hasKeyword(g, g.cards[raptor]!, "Deathtouch")).toBe(true);
  });

  it("retourner une créature face visible coûte son coût de morph", () => {
    let g = toMain(newTestGame(2));
    let raptor: string;
    [g, raptor] = inHand(g, "p1", real("Deathmist Raptor"), 0);
    g = mana(g, "p1", "GGG");
    g = act(g, "p1", { type: "castMorph", cardId: raptor });
    g = resolveAll(g);
    g = mana(g, "p1", "GG");
    expect(refuse(g, "p1", { type: "turnFaceUp", cardId: raptor })).toMatch(/mana/i);
  });

  it("Deathmist Raptor revient du cimetière quand un permanent est retourné face visible, face visible ou cachée", () => {
    for (const faceDown of [false, true]) {
      let g = toMain(newTestGame(2));
      let morph: string, raptor: string, dead: string;
      [g, morph] = inHand(g, "p1", real("Deathmist Raptor"), 0);
      g = mana(g, "p1", "GGG");
      g = act(g, "p1", { type: "castMorph", cardId: morph });
      g = resolveAll(g);
      [g, raptor] = toGraveyard(g, "p1", real("Deathmist Raptor"), 0);
      // Deux exemplaires distincts : le second est dans le cimetière.
      [g, dead] = [g, raptor];
      g = mana(g, "p1", "GGGGG");
      g = act(g, "p1", { type: "turnFaceUp", cardId: morph });
      expect(g.stack.length).toBe(1);
      // Le joueur choisit : la capacité attend sa réponse.
      const waiting = untilDecision(g);
      g = waiting.g;
      g = act(g, "p1", { type: "decideOptional", cardId: waiting.id, accept: true, faceDown });
      g = resolveAll(g);
      expect(g.cards[dead]!.zone).toBe("battlefield");
      expect(g.cards[dead]!.faceDown).toBe(faceDown);
    }
  });

  it("Deathmist Raptor ne revient pas si on refuse", () => {
    let g = toMain(newTestGame(2));
    let morph: string, raptor: string;
    [g, morph] = inHand(g, "p1", real("Deathmist Raptor"), 0);
    g = mana(g, "p1", "GGG");
    g = act(g, "p1", { type: "castMorph", cardId: morph });
    g = resolveAll(g);
    [g, raptor] = toGraveyard(g, "p1", real("Deathmist Raptor"), 0);
    g = mana(g, "p1", "GGGGG");
    g = act(g, "p1", { type: "turnFaceUp", cardId: morph });
    const waiting = untilDecision(g);
    g = waiting.g;
    g = act(g, "p1", { type: "decideOptional", cardId: waiting.id, accept: false });
    g = resolveAll(g);
    expect(g.cards[raptor]!.zone).toBe("graveyard");
  });
});
