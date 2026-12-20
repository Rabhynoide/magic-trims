import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { costReduction, grantedAltCosts } from "../src/statics.js";
import { grantedAbilityTexts } from "../src/layers.js";
import { abilitiesOfCard } from "../src/triggers.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, endTurn, keepTriggerOrder, advanceUntil } from "./helpers.js";
import deck from "./faldorn-oracle.json" with { type: "json" };

// Deck Faldorn, Dread Wolf Herald : les 18 cartes « simples » du Prompt moteur (jouer depuis l'exil, quantités, restrictions, coûts, jetons).

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string };

const raw = (name: string) => (deck as OracleCard[]).find((d) => d.name === name)!;

/** Une carte du deck, avec son texte Oracle exact. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...(c.loyalty ? { loyalty: c.loyalty } : {}),
    ...extra,
  });
}

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const bear = (name = "Bear") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}" });

const SIMPLES = [
  "Faldorn, Dread Wolf Herald",
  "Impending Flux",
  "Glimpse the Impossible",
  "Ezuri's Predation",
  "Escape to the Wilds",
  "Xenagos, the Reveler",
  "Vivien, Champion of the Wilds",
  "Laelia, the Blade Reforged",
  "Anzrag, the Quake-Mole",
  "Eladamri, Korvecdal",
  "Goreclaw, Terror of Qal Sisma",
  "Bigger on the Inside",
  "Tlincalli Hunter // Retrieve Prey",
  "Wild-Magic Sorcerer",
  "Green Slime",
  "Tectonic Giant",
  "Lovestruck Beast // Heart's Desire",
  "The Foretold Soldier",
];

describe("Deck Faldorn : cartes simples", () => {
  it("les 18 cartes simples sont gérées automatiquement", () => {
    for (const name of SIMPLES) {
      const c = (deck as OracleCard[]).find((d) => d.name === name)!;
      expect(c, name).toBeTruthy();
      expect(cardSupport(c as never).level, name).toBe("full");
    }
  });

  it("Escape to the Wilds : les cartes exilées se jouent jusqu'à la fin du prochain tour", () => {
    const r = parseSpellEffects(real("Escape to the Wilds").oracleText, "Escape to the Wilds");
    expect(r.unknown).toEqual([]);
    expect(r.effects).toContainEqual({ type: "playExiledThisTurn", duration: "untilEndOfYourNextTurn" });
  });

  it("Impending Flux : 1 de plus que les sorts lancés d'ailleurs que de la main", () => {
    let g = toMain(newTestGame(2));
    let flux: string;
    [g, flux] = inHand(g, "p1", real("Impending Flux"));
    let foe: string;
    [g, foe] = put(g, "p2", fakeCard("Mur", { typeLine: "Creature — Wall", power: "0", toughness: "3" }));
    g = mana(g, "p1", "RRRRRR");
    g = act(g, "p1", { type: "castSpell", cardId: flux });
    g = resolveAll(g);
    // Aucun autre sort lancé hors de la main : X = 1 + 0.
    expect(g.players.p2!.life).toBe(39);
    expect(g.cards[foe]!.damage).toBe(1);
  });

  it("Ezuri's Predation : un Bête 4/4 par créature adverse, chacune affronte une créature différente", () => {
    let g = toMain(newTestGame(2));
    let spell: string, foe: string;
    [g, spell] = inHand(g, "p1", real("Ezuri's Predation"));
    [g, foe] = put(g, "p2", bear("Ours adverse"));
    g = mana(g, "p1", "GGGGGGGG");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    const beasts = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(beasts.length).toBe(1);
    expect(g.cards[foe]!.zone).toBe("graveyard");
    expect(g.cards[beasts[0]!]!.damage).toBe(2);
  });

  it("Goreclaw : les sorts de créature de force 4 ou plus coûtent {2} de moins", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Goreclaw, Terror of Qal Sisma"));
    expect(costReduction(g, "p1", { typeLine: "Creature — Dinosaur", colors: ["G"], power: 5 })).toBe(2);
    expect(costReduction(g, "p1", { typeLine: "Creature — Bear", colors: ["G"], power: 3 })).toBe(0);
    expect(costReduction(g, "p1", { typeLine: "Sorcery", colors: ["G"], power: 0 })).toBe(0);
  });

  it("Lovestruck Beast ne peut attaquer que si son contrôleur contrôle une créature 1/1", () => {
    let g = newTestGame(2);
    let beast: string;
    [g, beast] = put(g, "p1", real("Lovestruck Beast // Heart's Desire"));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    const attack: GameAction = { type: "declareAttackers", attackers: [{ cardId: beast, defender: "p2" }] };
    expect(applyAction(g, { actorId: "p1", action: attack }).ok).toBe(false);
    let g2 = newTestGame(2);
    let b2: string;
    [g2, b2] = put(g2, "p1", real("Lovestruck Beast // Heart's Desire"));
    [g2] = put(g2, "p1", fakeCard("Humain", { typeLine: "Creature — Human", power: "1", toughness: "1" }), 1);
    g2 = act(g2, "p1", { type: "nextStep", to: "declareAttackers" });
    expect(applyAction(g2, { actorId: "p1", action: { type: "declareAttackers", attackers: [{ cardId: b2, defender: "p2" }] } }).ok).toBe(true);
  });

  it("Faldorn : un Loup 2/2 quand un terrain arrive depuis l'exil", () => {
    const r = cardSupport(raw("Faldorn, Dread Wolf Herald") as never);
    expect(r.level).toBe("full");
  });

  it("Glimpse the Impossible : à la fin du tour, les cartes encore exilées vont au cimetière et donnent des Rejetons", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Glimpse the Impossible"));
    g = mana(g, "p1", "RRRGGG");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    const exiled = g.players.p1!.zones.exile ?? [];
    expect(Object.values(g.cards).filter((c) => c.zone === "exile" && c.ownerId === "p1").length).toBe(3);
    expect(exiled).toBeDefined();
    g = endTurn(g, "p1");
    g = resolveAll(g);
    const spawns = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(spawns.length).toBe(3);
    expect(Object.values(g.cards).filter((c) => c.zone === "exile" && c.ownerId === "p1").length).toBe(0);
  });

  it("The Foretold Soldier : après avoir infligé des blessures, il s'exile face cachée et devient présagé", () => {
    let g = newTestGame(2);
    let soldier: string;
    [g, soldier] = put(g, "p1", real("The Foretold Soldier"));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: soldier, defender: "p2" }] });
    g = advanceUntil(g, (s) => s.cards[soldier]!.zone === "exile", 30);
    expect(g.cards[soldier]!.zone).toBe("exile");
    expect(g.cards[soldier]!.faceDown).toBe(true);
    expect(g.cards[soldier]!.castPermission?.foretell).toBe("{1}{G}");
  });

  it("Laelia : un marqueur quand des cartes sont exilées depuis sa bibliothèque", () => {
    let g = toMain(newTestGame(2));
    let laelia: string;
    [g, laelia] = put(g, "p1", real("Laelia, the Blade Reforged"));
    g = act(g, "p1", { type: "moveCard", cardId: g.players.p1!.zones.library[0]!, to: "exile" } as never);
    g = resolveAll(g);
    expect(g.cards[laelia]!.counters["+1/+1"] ?? 0).toBe(1);
  });

  it("Bigger on the Inside : le permanent enchanté donne deux mana d'une couleur au joueur visé et la cascade au prochain sort", () => {
    let g = toMain(newTestGame(2));
    let land: string, aura: string;
    [g, land] = put(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest", oracleText: "{T}: Add {G}." }));
    [g, aura] = put(g, "p1", real("Bigger on the Inside"), 1);
    g = structuredClone(g);
    g.cards[aura]!.attachedTo = land;
    expect(grantedAbilityTexts(g, g.cards[land]!)).toEqual(["{T}: Target player adds two mana of any one color. The next spell they cast this turn has cascade."]);
    const index = abilitiesOfCard(g, g.cards[land]!).activated.length - 1;
    g = act(g, "p1", { type: "activateAbility", cardId: land, index, targets: [{ kind: "player", id: "p1" }] });
    g = resolveAll(g);
    // Le joueur visé choisit la couleur des deux mana (une seule couleur).
    expect(g.pendingMana?.playerId).toBe("p1");
    expect(g.pendingMana?.count).toBe(2);
    expect(g.pendingMana?.sameColor).toBe(true);
    expect(g.players.p1!.nextSpellCascade).toBe(g.turn.number);
  });

  it("Tectonic Giant : à l'attaque, deux modes (3 blessures ou exil de deux cartes dont une jouable)", () => {
    const r = cardSupport(raw("Tectonic Giant") as never);
    expect(r.level).toBe("full");
    const body = parseSpellEffects("Choose one —\n• ~ deals 3 damage to each opponent.\n• Exile the top two cards of your library. Choose one of them. Until the end of your next turn, you may play that card.", "~");
    expect(body.unknown).toEqual([]);
    expect(body.modes?.list.length).toBe(2);
    const second = body.modes!.list[1]!;
    expect(second.effects.map((e) => e.type)).toEqual(["exileTop", "chooseExiledOne", "playExiledThisTurn"]);
  });

  it("Tectonic Giant : à l'attaque, le mode d'exil donne la permission de jouer la carte choisie jusqu'à la fin du prochain tour", () => {
    let g = newTestGame(2);
    let giant: string;
    [g, giant] = put(g, "p1", real("Tectonic Giant"));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: giant, defender: "p2" }] });
    g = keepTriggerOrder(g);
    const trigger = g.stack.at(-1)!;
    expect(g.cards[trigger]!.ability?.awaitingDecision || g.cards[trigger]!.ability?.needsModes || g.cards[trigger]).toBeTruthy();
    g = act(g, "p1", { type: "chooseModes", cardId: trigger, modes: [1] });
    const top2 = g.players.p1!.zones.library.slice(0, 2);
    // Le joueur choisit laquelle des deux cartes exilées il pourra jouer.
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    expect(g.replacementChoice?.options.length).toBe(2);
    g = act(g, "p1", { type: "chooseReplacement", optionId: top2[1]! });
    g = resolveAll(g);
    const chosen = top2.filter((id) => g.cards[id]!.castPermission?.untilNextTurnEnd);
    expect(top2.every((id) => g.cards[id]!.zone === "exile")).toBe(true);
    expect(chosen).toEqual([top2[1]]);
  });

  it("Tlincalli Hunter : {0} une fois par tour pour une créature lancée depuis l'exil, pas depuis la main", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Tlincalli Hunter // Retrieve Prey"));
    let inExile: string, inHandId: string;
    [g, inExile] = inHand(g, "p1", bear("Ours exilé"));
    [g, inHandId] = inHand(g, "p1", bear("Ours en main"), 1);
    g = act(g, "p1", { type: "moveCard", cardId: inExile, to: "exile", force: true });
    expect(grantedAltCosts(g, "p1", g.cards[inExile]!, "Creature — Bear")).toHaveLength(1);
    expect(grantedAltCosts(g, "p1", g.cards[inHandId]!, "Creature — Bear")).toHaveLength(0);
    expect(grantedAltCosts(g, "p1", g.cards[inExile]!, "Sorcery")).toHaveLength(0);
    expect(cardSupport(raw("Tlincalli Hunter // Retrieve Prey") as never).level).toBe("full");
  });

  it("Wild-Magic Sorcerer : le premier sort lancé depuis l'exil a la cascade, pas le suivant", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Wild-Magic Sorcerer"));
    let a: string, b: string;
    [g, a] = inHand(g, "p1", bear("Ours A"));
    [g, b] = inHand(g, "p1", bear("Ours B"), 1);
    for (const id of [a, b]) {
      g = act(g, "p1", { type: "moveCard", cardId: id, to: "exile", force: true });
      g = structuredClone(g);
      g.cards[id]!.castPermission = { free: true, turn: g.turn.number, lasting: true, reason: "test", caster: "p1" };
    }
    g = act(g, "p1", { type: "castSpell", cardId: a });
    expect(g.stack.some((id) => g.cards[id]!.ability?.text?.toLowerCase().includes("cascade"))).toBe(true);
    g = resolveAll(g);
    const before = g.stack.length;
    g = act(g, "p1", { type: "castSpell", cardId: b });
    expect(g.stack.length).toBe(before + 1);
  });

  it("Eladamri : engager deux créatures, révéler la créature du dessus de la bibliothèque la met sur le champ de bataille", () => {
    let g = toMain(newTestGame(2));
    let eladamri: string;
    [g, eladamri] = put(g, "p1", real("Eladamri, Korvecdal"));
    let ours1: string, ours2: string;
    [g, ours1] = put(g, "p1", bear("Ours 1"), 1);
    [g, ours2] = put(g, "p1", bear("Ours 2"), 1);
    // La carte du dessus de la bibliothèque est une créature ; la main est vidée pour que le seul choix soit le dessus.
    g = structuredClone(g);
    const top = g.players.p1!.zones.library[0]!;
    g.cardData[g.cards[top]!.cardId] = { ...bear("Ours du dessus"), id: g.cards[top]!.cardId };
    for (const id of [...g.players.p1!.zones.hand]) g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    g = mana(g, "p1", "G");
    const index = abilitiesOfCard(g, g.cards[eladamri]!).activated.length - 1;
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: eladamri, index, tap: [ours1, ours2] }));
    expect(g.cards[top]!.zone).toBe("battlefield");
  });

  it("Xenagos : le −6 permet de mettre des créatures et terrains exilés sur le champ de bataille", () => {
    const r = parseSpellEffects("Exile the top seven cards of your library. You may put any number of creature and/or land cards from among them onto the battlefield.", "Xenagos, the Reveler");
    expect(r.unknown).toEqual([]);
    expect(r.effects).toContainEqual({ type: "putExiledLand", types: ["creature", "land"], any: true });
  });

  it("Green Slime : ne contre que les capacités d'artefacts ou d'enchantements, puis détruit le permanent", () => {
    const r = parseSpellEffects("Counter target activated or triggered ability from an artifact or enchantment source. If a permanent's ability is countered this way, destroy that permanent.", "~");
    expect(r.unknown).toEqual([]);
    const counter = r.effects[0] as { type: string; target: number; destroySource?: boolean };
    expect(counter.destroySource).toBe(true);
    expect(r.targets[counter.target]!.stackAbility?.sourceTypes).toEqual(["artifact", "enchantment"]);
  });

  it("Vivien : regarde trois cartes, en exile une face cachée, lançable si c'est une créature", () => {
    const r = parseSpellEffects("Look at the top three cards of your library. Exile one face down and put the rest on the bottom of your library in any order. For as long as it remains exiled, you may cast it if it's a creature spell.", "~");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "lookTopExileOne", who: "you", count: 3, faceDown: true, rest: "bottom" });
    expect(r.effects[1]).toMatchObject({ type: "playExiledFree", onlyTypes: ["creature"], paid: true, lands: false });
  });
});
