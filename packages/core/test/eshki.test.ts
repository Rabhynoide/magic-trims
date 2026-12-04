import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { abilityIndex } from "./mister-fantastic-helpers.js";
import deck from "./eshki-oracle.json" with { type: "json" };

// Deck Eshki Dragonclaw (issue 348) : cartes que le moteur ne gérait pas entièrement, avec leur texte Oracle exact.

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; faces?: unknown };

function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name || d.name.split(" // ")[0] === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    // Le fichier Oracle ne donne pas le coût de chaque face : celui de la carte pour la face avant, aucun pour la face arrière.
    ...(c.faces ? { faces: (c.faces as NonNullable<CardData["faces"]>).map((f, i) => ({ ...f, manaCost: i === 0 ? (c.manaCost ?? "") : "" })) } : {}),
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
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const card = (g: GameState, id: string) => ({ kind: "card" as const, id });
const tokens = (g: GameState, playerId: string, subtype: string) =>
  g.players[playerId]!.zones.battlefield.filter((id) => g.cards[id]!.isToken && (g.cardData[g.cards[id]!.cardId]?.typeLine ?? "").includes(subtype));

describe("Deck Eshki Dragonclaw : niveau de support", () => {
  it("toutes les cartes du deck sont entièrement gérées", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(real(c.name)), c.name).toMatchObject({ level: "full", unknown: [] });
  });
});

describe("Cadeau (gift, 702.174)", () => {
  it("Wear Down sans cadeau : une seule cible, détruite ; personne ne pioche", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, spell: string;
    [g, a] = put(g, "p2", fakeCard("Bouclier", { typeLine: "Artifact" }), 0);
    [g, b] = put(g, "p2", fakeCard("Aura", { typeLine: "Enchantment" }), 0);
    [g, spell] = inHand(g, "p1", real("Wear Down"));
    g = mana(g, "p1", "GG");
    const hand2 = g.players.p2!.zones.hand.length;
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, targets: [card(g, a), card(g, b)] })).toMatch(/cible/i);
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(g, a)] });
    g = resolveAll(g);
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[b]!.zone).toBe("battlefield");
    expect(g.players.p2!.zones.hand.length).toBe(hand2);
  });

  it("Wear Down avec cadeau : l'adversaire pioche d'abord, puis deux cibles sont détruites", () => {
    let g = toMain(newTestGame(3));
    let a: string, b: string, spell: string;
    [g, a] = put(g, "p2", fakeCard("Bouclier", { typeLine: "Artifact" }), 0);
    [g, b] = put(g, "p3", fakeCard("Aura", { typeLine: "Enchantment" }), 0);
    [g, spell] = inHand(g, "p1", real("Wear Down"));
    g = mana(g, "p1", "GG");
    const hand3 = g.players.p3!.zones.hand.length;
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, targets: [card(g, a), card(g, b)], gift: "p1" })).toMatch(/adversaire/);
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, targets: [card(g, a)], gift: "p3" })).toMatch(/cible/i);
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(g, a), card(g, b)], gift: "p3" });
    g = resolveAll(g);
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[b]!.zone).toBe("graveyard");
    expect(g.players.p3!.zones.hand.length).toBe(hand3 + 1);
  });

  it("Into the Flood Maw : sans cadeau, une créature ; avec cadeau, un Poisson engagé puis n'importe quel permanent non-terrain", () => {
    let g = toMain(newTestGame(2));
    let bear: string, rock: string, spell: string;
    [g, bear] = put(g, "p2", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }), 0);
    [g, rock] = put(g, "p2", fakeCard("Caillou", { typeLine: "Artifact" }), 0);
    [g, spell] = inHand(g, "p1", real("Into the Flood Maw"));
    g = mana(g, "p1", "U");
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, targets: [card(g, rock)] })).toMatch(/cible/i);
    let g2 = act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(g, bear)] });
    g2 = resolveAll(g2);
    expect(g2.cards[bear]!.zone).toBe("hand");
    expect(tokens(g2, "p2", "Fish")).toHaveLength(0);

    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(g, rock)], gift: "p2" });
    g = resolveAll(g);
    expect(g.cards[rock]!.zone).toBe("hand");
    expect(g.cards[bear]!.zone).toBe("battlefield");
    const fish = tokens(g, "p2", "Fish");
    expect(fish).toHaveLength(1);
    expect(g.cards[fish[0]!]!.tapped).toBe(true);
  });
});

describe("Terrains filtres (Fire-Lit Thicket, Flooded Grove)", () => {
  it("{R/G}, {T} : deux manas au choix parmi {R}{R}, {R}{G}, {G}{G}", () => {
    let g = toMain(newTestGame(2));
    let land: string;
    [g, land] = put(g, "p1", real("Fire-Lit Thicket"));
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "activateAbility", cardId: land, index: abilityIndex(g, land, "{R}{G}") });
    expect(g.pendingMana).toMatchObject({ playerId: "p1", count: 2, allowed: ["R", "G"] });
    expect(refuse(g, "p1", { type: "chooseMana", mana: ["R", "U"] })).toMatch(/Couleurs permises/);
    g = act(g, "p1", { type: "chooseMana", mana: ["R", "G"] });
    expect(g.players.p1!.manaPool).toMatchObject({ R: 1, G: 1 });
    expect(g.cards[land]!.tapped).toBe(true);
  });
});

const creature = (name: string, power = "2", extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power, toughness: power, ...extra });
/** Résout la pile en acceptant chaque « you may ». */
function resolveAccepting(g: GameState, max = 50): GameState {
  for (let i = 0; i < max && g.stack.length > 0; i++) {
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (waiting) g = act(g, waiting.controllerId, { type: "decideOptional", cardId: waiting.instanceId, accept: true });
    else g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

describe("Marqueurs +1/+1 posés par un déclencheur", () => {
  it("Hydra's Growth : un marqueur en arrivant, puis le double à l'entretien", () => {
    let g = toMain(newTestGame(2));
    let bear: string, aura: string;
    [g, bear] = put(g, "p1", creature("Ours"));
    [g, aura] = inHand(g, "p1", real("Hydra's Growth"));
    g = mana(g, "p1", "GGG");
    g = act(g, "p1", { type: "castSpell", cardId: aura, targets: [card(g, bear)] });
    g = resolveAll(g);
    expect(g.cards[aura]!.attachedTo).toBe(bear);
    expect(g.cards[bear]!.counters["+1/+1"]).toBe(1);
    g.cards[bear]!.counters["+1/+1"] = 3;
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = resolveAll(g);
    expect(g.turn.activePlayerId).toBe("p1");
    expect(g.cards[bear]!.counters["+1/+1"]).toBe(6);
  });

  it("Eshki Dragonclaw : pioche et deux marqueurs seulement après un sort de créature et un sort non-créature", () => {
    let g = toMain(newTestGame(2));
    let eshki: string;
    [g, eshki] = put(g, "p1", real("Eshki Dragonclaw"));
    const hand = g.players.p1!.zones.hand.length;
    const record = (typeLine: string) => ({ cardId: "x", typeLine, colors: [], manaValue: 1, fromHand: true, hasX: false });
    g.players.p1!.castHistory = { turn: g.turn.number, spells: [record("Creature — Bear")] };
    let g1 = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g1 = resolveAll(g1);
    expect(g1.cards[eshki]!.counters["+1/+1"] ?? 0).toBe(0);
    g.players.p1!.castHistory = { turn: g.turn.number, spells: [record("Creature — Bear"), record("Instant")] };
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = resolveAll(g);
    expect(g.cards[eshki]!.counters["+1/+1"]).toBe(2);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });

  it("Halana and Alena : X marqueurs sur une autre créature (X = sa force), qui gagne la célérité", () => {
    let g = toMain(newTestGame(2));
    let bear: string;
    [g] = put(g, "p1", real("Halana and Alena, Partners"));
    [g, bear] = put(g, "p1", creature("Ours"));
    g.cards[bear]!.summoningSick = true;
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability);
    expect(trigger).toBeDefined();
    if (!trigger!.targets?.length) g = act(g, "p1", { type: "chooseTargets", cardId: trigger!.instanceId, targets: [card(g, bear)] } as GameAction);
    g = resolveAll(g);
    expect(g.cards[bear]!.counters["+1/+1"]).toBe(2);
    expect(hasKeyword(g, g.cards[bear]!, "Haste")).toBe(true);
  });

  it("Terrasymbiosis : piocher autant que de marqueurs, une seule fois par tour", () => {
    let g = toMain(newTestGame(2));
    let bear: string;
    [g] = put(g, "p1", real("Terrasymbiosis"));
    [g, bear] = put(g, "p1", creature("Ours"));
    let s1: string, s2: string;
    [g, s1] = inHand(g, "p1", fakeCard("Croissance", { typeLine: "Instant", oracleText: "Put two +1/+1 counters on target creature.", manaCost: "" }), 0);
    [g, s2] = inHand(g, "p1", fakeCard("Pousse", { typeLine: "Instant", oracleText: "Put a +1/+1 counter on target creature.", manaCost: "" }), 1);
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "castSpell", cardId: s1, targets: [card(g, bear)] });
    g = resolveAccepting(g);
    expect(g.cards[bear]!.counters["+1/+1"]).toBe(2);
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1 + 2);
    g = act(g, "p1", { type: "castSpell", cardId: s2, targets: [card(g, bear)] });
    g = resolveAccepting(g);
    expect(g.players.p1!.zones.hand.length).toBe(hand - 2 + 2);
  });
});

describe("Autres cartes du deck", () => {
  it("Rhythm of the Wild : les sorts de créature de son contrôleur ne peuvent pas être contrecarrés (et Rhythm lui-même, si)", () => {
    let g = toMain(newTestGame(2));
    let bear: string, counter: string;
    [g] = put(g, "p1", real("Rhythm of the Wild"));
    [g, bear] = inHand(g, "p1", creature("Ours", "2", { manaCost: "" }));
    [g, counter] = inHand(g, "p2", fakeCard("Contre", { typeLine: "Instant", oracleText: "Counter target spell.", manaCost: "" }));
    g = act(g, "p1", { type: "castSpell", cardId: bear });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: counter, targets: [card(g, bear)] });
    g = resolveAll(g);
    expect(g.cards[bear]!.zone).toBe("battlefield");
  });

  it("Entish Restoration : la recherche de trois terrains remplace celle de deux avec une créature de force 4 ou plus", () => {
    const e = parseSpellEffects(real("Entish Restoration").oracleText, "Entish Restoration").effects.filter((x) => x.type === "search");
    expect(e).toHaveLength(2);
    expect(e[0]).toMatchObject({ count: 2, ifControls: { atLeast: 1, not: true, filter: { minPower: 4 } } });
    expect(e[1]).toMatchObject({ count: 3, ifControls: { atLeast: 1, filter: { minPower: 4 } } });
    expect(e[1]!.ifControls!.not).toBeUndefined();
  });

  it("Bonecrusher Giant : visé par un sort, il inflige 2 blessures au contrôleur de ce sort", () => {
    let g = toMain(newTestGame(2));
    let giant: string, spell: string;
    [g, giant] = put(g, "p1", real("Bonecrusher Giant"));
    [g, spell] = inHand(g, "p2", fakeCard("Coup", { typeLine: "Instant", oracleText: "Target creature gets -1/-1 until end of turn.", manaCost: "" }));
    const life = g.players.p2!.life;
    g = act(g, "p2", { type: "castSpell", cardId: spell, targets: [card(g, giant)] });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(life - 2);
  });

  it("Combat Research : +1/+1 et la garde seulement si la créature enchantée est légendaire", () => {
    let g = toMain(newTestGame(2));
    let hero: string, bear: string, a1: string, a2: string;
    [g, hero] = put(g, "p1", creature("Héros", "2", { typeLine: "Legendary Creature — Human" }));
    [g, bear] = put(g, "p1", creature("Ours"));
    [g, a1] = put(g, "p1", real("Combat Research"));
    [g, a2] = put(g, "p1", real("Combat Research"));
    g.cards[a1]!.attachedTo = hero;
    g.cards[a2]!.attachedTo = bear;
    expect(creatureStats(g, g.cards[hero]!).power).toBe(3);
    expect(creatureStats(g, g.cards[bear]!).power).toBe(2);
  });
});

describe("Effets uniques du deck", () => {
  it("Forgotten Ancient : à l'entretien, ses marqueurs sont déplacés un par un sur d'autres créatures", () => {
    let g = toMain(newTestGame(2));
    let ancient: string, bear: string;
    [g, ancient] = put(g, "p1", real("Forgotten Ancient"));
    [g, bear] = put(g, "p1", creature("Ours"));
    g.cards[ancient]!.counters["+1/+1"] = 3;
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    for (let i = 0; i < 20 && g.stack.length > 0; i++) {
      const top = g.cards[g.stack.at(-1)!]!;
      if (top.ability?.awaitingDecision) g = act(g, "p1", { type: "decideOptional", cardId: top.instanceId, accept: true });
      else if (top.cardChoice) {
        const picks = (top.cardChoice.label.match(/^Déplacer un marqueur \+1\/\+1 \((\d)/)?.[1] ?? "9") <= "2" ? [bear] : [];
        g = act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: picks });
      } else g = act(g, g.priority!.playerId, { type: "passPriority" });
    }
    expect(g.cards[bear]!.counters["+1/+1"]).toBe(2);
    expect(g.cards[ancient]!.counters["+1/+1"]).toBe(1);
  });

  it("Bohn : les cartes non-terrain de la main ont le présage, pour leur coût moins {2}", () => {
    let g = toMain(newTestGame(2));
    let spell: string, land: string;
    [g] = put(g, "p1", real("Bohn, Beguiling Balladeer"));
    [g, spell] = inHand(g, "p1", fakeCard("Brasier", { typeLine: "Sorcery", oracleText: "Draw a card.", manaCost: "{3}{R}" }), 0);
    [g, land] = inHand(g, "p1", fakeCard("Montagne", { typeLine: "Basic Land — Mountain", oracleText: "", manaCost: "" }), 1);
    g = mana(g, "p1", "CC");
    expect(refuse(g, "p1", { type: "foretell", cardId: land })).toMatch(/présage/);
    g = act(g, "p1", { type: "foretell", cardId: spell });
    expect(g.cards[spell]!.zone).toBe("exile");
    expect(g.cards[spell]!.castPermission?.foretell).toBe("{1}{R}");
  });

  it("Ojer Pakpatiq : un éphémère lancé de la main gagne le rebond", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g] = put(g, "p1", real("Ojer Pakpatiq, Deepest Epoch"));
    [g, spell] = inHand(g, "p1", fakeCard("Idée", { typeLine: "Instant", oracleText: "Draw a card.", manaCost: "" }));
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    expect(g.cards[spell]!.zone).toBe("exile");
    expect(g.cards[spell]!.rebound).toBe("p1");
  });

  it("Ojer Pakpatiq : en mourant, il revient engagé, transformé, avec trois marqueurs temps ; le Temple ne se retransforme qu'une fois vide", () => {
    let g = toMain(newTestGame(2));
    let ojer: string, kill: string;
    [g, ojer] = put(g, "p1", real("Ojer Pakpatiq, Deepest Epoch"));
    [g, kill] = inHand(g, "p1", fakeCard("Meurtre", { typeLine: "Instant", oracleText: "Destroy target creature.", manaCost: "" }), 1);
    g = act(g, "p1", { type: "castSpell", cardId: kill, targets: [card(g, ojer)] });
    g = resolveAll(g);
    const temple = g.cards[ojer]!;
    expect(temple.zone).toBe("battlefield");
    expect(temple.faceIndex).toBe(1);
    expect(temple.tapped).toBe(true);
    expect(temple.counters.time).toBe(3);
    g.cards[ojer]!.tapped = false;
    g = mana(g, "p1", "UCC");
    const index = abilityIndex(g, ojer, "Transform");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: ojer, index })).toBeTruthy();
    delete g.cards[ojer]!.counters.time;
    g = act(g, "p1", { type: "activateAbility", cardId: ojer, index });
    g = resolveAll(g);
    expect(g.cards[ojer]!.faceIndex).toBe(0);
  });
});

describe("Ragavan, Nimble Pilferer : exiler le dessus de la bibliothèque du joueur blessé", () => {
  const attackWithRagavan = (spellOnTop: boolean) => {
    let g = toMain(newTestGame(2));
    let ragavan: string;
    [g, ragavan] = put(g, "p1", real("Ragavan, Nimble Pilferer"));
    const top = spellOnTop
      ? fakeCard("Éclair", { typeLine: "Instant", oracleText: "Deal 3 damage to any target.", manaCost: "{R}" })
      : fakeCard("Plaine", { typeLine: "Basic Land — Plains", oracleText: "", manaCost: "" });
    let id: string;
    [g, id] = inHand(g, "p2", top);
    g = act(g, "p2", { type: "moveCard", cardId: id, to: "library", position: "top" } as GameAction);
    id = g.players.p2!.zones.library[0]!;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ragavan, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    g = resolveAll(g);
    return { g, id };
  };

  it("crée un Trésor, exile la carte du dessus de la bibliothèque du joueur blessé et permet de la lancer ce tour", () => {
    const { g, id } = attackWithRagavan(true);
    expect(tokens(g, "p1", "Treasure")).toHaveLength(1);
    expect(g.cards[id]!.zone).toBe("exile");
    expect(g.cards[id]!.castPermission?.caster).toBe("p1");
    expect(g.cards[id]!.castPermission?.turn).toBe(g.turn.number);
    expect(g.cards[id]!.castPermission?.lands).toBeUndefined();
  });

  it("un terrain exilé ne peut pas être joué : « cast » ne vaut pas « play »", () => {
    const { g, id } = attackWithRagavan(false);
    expect(g.cards[id]!.zone).toBe("exile");
    expect(g.cards[id]!.castPermission?.lands).toBeUndefined();
    expect(refuse(g, "p1", { type: "playLand", cardId: id })).toBeTruthy();
  });
});
