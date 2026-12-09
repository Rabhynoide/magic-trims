import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { act, creature, inHand, mana, put, refuse, toMain } from "./argentum-helpers.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { abilitiesOf } from "../src/triggers.js";
import { advanceUntil, endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import deck from "./hail-caesar-oracle.json" with { type: "json" };

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string };

/** Une carte du deck Hail, Caesar, avec son texte Oracle exact (coût et force passés par `extra` : absents des préconstruits). */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...extra,
  });
}

/** Résout la pile en gardant l'ordre proposé des déclencheurs simultanés. */
function resolveAll(g: GameState): GameState {
  for (let i = 0; i < 100; i++) {
    g = keepTriggerOrder(g);
    if (!g.priority || g.stack.length === 0 || g.replacementChoice) break;
    if (g.stack.some((id) => g.cards[id]!.cardChoice || g.cards[id]!.ability?.needsTargets || g.cards[id]!.ability?.awaitingDecision)) break;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}

const named = (g: GameState, p: string, name: string) => g.players[p]!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === name);

describe("Deck Hail, Caesar : escouade (702.157)", () => {
  it("les quatre cartes à escouade sont lues entièrement", () => {
    for (const n of ["Gary Clone", "Powder Ganger", "Securitron Squadron", "Wasteland Raider", "Thrill-Kill Disciple", "Ruthless Radrat"]) {
      expect(cardSupport(real(n)).unknown, n).toEqual(cardSupport(real(n)).unknown.filter((u) => !/^Squad/.test(u)));
    }
    expect(cardSupport(real("Powder Ganger")).level).toBe("full");
    expect(cardSupport(real("Securitron Squadron")).level).toBe("full");
    expect(cardSupport(real("Wasteland Raider")).level).toBe("full");
  });

  it("Squad {3} payé deux fois : deux jetons copies en arrivant, pas de nouvelle copie pour les jetons", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", real("Securitron Squadron", { manaCost: "{5}{W}", manaValue: 6, power: "4", toughness: "4", colors: ["W"] }));
    g = mana(g, "p1", "WCCCCCCCCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: id, kickCount: 2 });
    g = resolveAll(g);
    const squad = named(g, "p1", "Securitron Squadron");
    expect(squad.length).toBe(3);
    expect(squad.filter((s) => g.cards[s]!.isToken).length).toBe(2);
    // « Whenever a creature token you control enters, put a +1/+1 counter on it » : les deux jetons arrivent ensemble et
    // les trois Securitron Squadron voient chacun les deux arrivées (603.6a, 603.10a) : trois marqueurs par jeton.
    for (const t of squad.filter((s) => g.cards[s]!.isToken)) expect(g.cards[t]!.counters["+1/+1"]).toBe(3);
    expect(g.log.some((l) => /escouade \{3\} × 2/.test(l.message))).toBe(true);
  });

  it("Squad—{1}, Discard a card : une carte défaussée par paiement", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", real("Thrill-Kill Disciple", { manaCost: "{B}", manaValue: 1, power: "1", toughness: "1", colors: ["B"] }));
    const others = g.players.p1!.zones.hand.filter((h) => h !== id).slice(0, 2);
    g = mana(g, "p1", "BCC");
    expect(refuse(g, "p1", { type: "castSpell", cardId: id, kickCount: 2, squadCards: [others[0]!] })).toMatch(/Escouade/);
    g = act(g, "p1", { type: "castSpell", cardId: id, kickCount: 2, squadCards: others });
    expect(others.every((o) => g.cards[o]!.zone === "graveyard")).toBe(true);
    g = resolveAll(g);
    expect(named(g, "p1", "Thrill-Kill Disciple").length).toBe(3);
  });

  it("Squad—Exile four cards from your graveyard : quatre cartes exilées par paiement", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", real("Ruthless Radrat", { manaCost: "{B}{B}", manaValue: 2, power: "2", toughness: "2", colors: ["B"] }));
    g = structuredClone(g);
    const lib = g.players.p1!.zones.library.splice(0, 4);
    for (const l of lib) { g.cards[l]!.zone = "graveyard"; g.players.p1!.zones.graveyard.push(l); }
    g = mana(g, "p1", "BB");
    g = act(g, "p1", { type: "castSpell", cardId: id, kickCount: 1, squadCards: lib });
    expect(lib.every((o) => g.cards[o]!.zone === "exile")).toBe(true);
    g = resolveAll(g);
    expect(named(g, "p1", "Ruthless Radrat").length).toBe(2);
  });

  it("sans paiement d'escouade, pas de jeton (condition « if its squad cost was paid »)", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", real("Wasteland Raider", { manaCost: "{2}{B}{B}", manaValue: 4, power: "4", toughness: "3", colors: ["B"] }));
    g = mana(g, "p1", "BBCC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
    expect(named(g, "p1", "Wasteland Raider").length).toBeLessThanOrEqual(1);
    expect(g.stack.length).toBe(0);
  });
});

const atk = (g: GameState, p: string, ids: string[], defender = "p2", extra: Record<string, { enlist?: string }> = {}) =>
  act(act(g, p, { type: "nextStep", to: "declareAttackers" }), p, { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender, ...(extra[cardId] ?? {}) })) });

describe("Deck Hail, Caesar : attaque", () => {
  it("les cartes de la famille « attaque » sont lues entièrement", () => {
    for (const n of ["Gary Clone", "Aradesh, the Founder", "Butch DeLoria, Tunnel Snake", "MacCready, Lamplight Mayor", "ED-E, Lonesome Eyebot", "Rose, Cutthroat Raider", "Windbrisk Heights", "Paladin Elizabeth Taggerdy", "Craig Boone, Novac Guard"]) {
      const u = cardSupport(real(n)).unknown.filter((l) => !/^\{1\}\{B\}: Put a menace counter/.test(l));
      expect(u, n).toEqual([]);
    }
  });

  it("Gary Clone : chaque Gary Clone que l'on contrôle gagne +1/+0 quand l'un d'eux attaque", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g, a] = put(g, "p1", real("Gary Clone", { power: "1", toughness: "1" }));
    [g, b] = put(g, "p1", real("Gary Clone", { power: "1", toughness: "1" }));
    g = resolveAll(atk(g, "p1", [a]));
    expect(creatureStats(g, g.cards[a]!).power).toBe(2);
    expect(creatureStats(g, g.cards[b]!).power).toBe(2);
  });

  it("Butch DeLoria : +1/+1 pour chaque autre Rogue et/ou Snake", () => {
    let g = toMain(newTestGame(2));
    let butch: string;
    [g, butch] = put(g, "p1", real("Butch DeLoria, Tunnel Snake", { power: "2", toughness: "3" }));
    [g] = put(g, "p1", creature("Voleur", 1, 1, { typeLine: "Creature — Human Rogue" }));
    [g] = put(g, "p1", creature("Serpent", 1, 1, { typeLine: "Creature — Snake" }));
    [g] = put(g, "p1", creature("Ours", 2, 2));
    g = resolveAll(atk(g, "p1", [butch]));
    expect(creatureStats(g, g.cards[butch]!)).toMatchObject({ power: 4, toughness: 5 });
  });

  it("MacCready : une créature de force 4 ou plus qui l'attaque fait perdre 2 PV à son contrôleur", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("MacCready, Lamplight Mayor", { power: "2", toughness: "3" }));
    g = endTurn(g, "p1");
    g = toMain(g);
    let big: string, small: string;
    [g, big] = put(g, "p2", creature("Géant", 4, 4));
    [g, small] = put(g, "p2", creature("Ours", 3, 3));
    g = resolveAll(atk(g, "p2", [big, small], "p1"));
    expect(g.players.p2!.life).toBe(38);
    expect(g.players.p1!.life).toBe(42);
  });

  it("ED-E : un marqueur de quête si plus d'attaquants que de marqueurs", () => {
    let g = toMain(newTestGame(2));
    let ede: string, b: string;
    [g, ede] = put(g, "p1", real("ED-E, Lonesome Eyebot", { power: "1", toughness: "1" }));
    [g, b] = put(g, "p1", creature("Ours", 2, 2));
    g = resolveAll(atk(g, "p1", [ede, b]));
    expect(g.cards[ede]!.counters.quest).toBe(1);
  });

  it("Rose : un Junk par adversaire attaqué, en fin de combat", () => {
    let g = toMain(newTestGame(3));
    let rose: string, b: string;
    [g, rose] = put(g, "p1", real("Rose, Cutthroat Raider", { power: "2", toughness: "2" }));
    [g, b] = put(g, "p1", creature("Ours", 2, 2));
    g = act(act(g, "p1", { type: "nextStep", to: "declareAttackers" }), "p1", { type: "declareAttackers", attackers: [{ cardId: rose, defender: "p2" }, { cardId: b, defender: "p3" }] });
    g = advanceUntil(g, (x) => named(x, "p1", "Junk").length > 0 || x.turn.step === "main2");
    expect(named(g, "p1", "Junk").length).toBe(2);
  });

  it("Enlist et Aradesh : l'attaquant gagne la force de la créature enrôlée, puis la double initiative et une carte", () => {
    let g = toMain(newTestGame(2));
    let ara: string, helper: string;
    [g, ara] = put(g, "p1", real("Aradesh, the Founder", { power: "2", toughness: "2" }));
    [g, helper] = put(g, "p1", creature("Ours", 3, 3));
    const hand = g.players.p1!.zones.hand.length;
    expect(refuse(act(g, "p1", { type: "nextStep", to: "declareAttackers" }), "p1", { type: "declareAttackers", attackers: [{ cardId: ara, defender: "p2", enlist: ara }] })).toMatch(/elle-même/);
    g = resolveAll(atk(g, "p1", [ara], "p2", { [ara]: { enlist: helper } }));
    expect(g.cards[helper]!.tapped).toBe(true);
    expect(creatureStats(g, g.cards[ara]!).power).toBe(5);
    expect(hasKeyword(g, g.cards[ara]!, "Double strike")).toBe(true);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });

  it("Paladin Elizabeth Taggerdy : bataillon, pioche puis une créature de valeur de mana ≤ sa force, engagée et attaquante", () => {
    let g = toMain(newTestGame(2));
    let pal: string, a: string, b: string, small: string, big: string;
    [g, pal] = put(g, "p1", real("Paladin Elizabeth Taggerdy", { power: "3", toughness: "3" }));
    [g, a] = put(g, "p1", creature("Ours", 2, 2));
    [g, b] = put(g, "p1", creature("Loup", 2, 2));
    [g, small] = inHand(g, "p1", creature("Petit", 1, 1, { manaValue: 3 }), 0);
    [g, big] = inHand(g, "p1", creature("Gros", 5, 5, { manaValue: 5 }), 1);
    g = resolveAll(atk(g, "p1", [pal, a, b]));
    const top = g.stack.find((id) => g.cards[id]!.cardChoice)!;
    const choice = g.cards[top]!.cardChoice!;
    expect(choice.options).toContain(small);
    expect(choice.options).not.toContain(big);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: top, cardIds: [small] }));
    expect(g.cards[small]!.zone).toBe("battlefield");
    expect(g.cards[small]!.tapped).toBe(true);
    expect(g.combat!.attackers[small]).toBe("p2");
  });

  it("Craig Boone : deux marqueurs de quête, puis le contrôleur de la créature visée choisit qui subit les blessures", () => {
    let g = toMain(newTestGame(2));
    let boone: string, b: string, foe: string;
    [g, boone] = put(g, "p1", real("Craig Boone, Novac Guard", { power: "3", toughness: "3" }));
    [g, b] = put(g, "p1", creature("Ours", 2, 2));
    g = endTurn(g, "p1");
    [g, foe] = put(g, "p2", creature("Géant", 4, 4));
    g = endTurn(g, "p2");
    g = toMain(g);
    g = resolveAll(atk(g, "p1", [boone, b]));
    expect(g.cards[boone]!.counters.quest).toBe(2);
    const reflex = g.stack.find((id) => g.cards[id]!.ability?.needsTargets);
    g = act(g, "p1", { type: "chooseTargets", cardId: reflex!, targets: [{ kind: "card", id: foe }] });
    g = resolveAll(g);
    expect(g.replacementChoice?.playerId).toBe("p2");
    g = resolveAll(act(g, "p2", { type: "chooseReplacement", optionId: "player" }));
    expect(g.players.p2!.life).toBe(38);
    expect(g.cards[foe]!.damage ?? 0).toBe(0);
  });
});

function toGraveyard(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard" });
  return [g, id];
}
const abilityIndex = (g: GameState, id: string, part: string) => abilitiesOf(g.cardData[g.cards[id]!.cardId]!, 0).activated.findIndex((a) => a.text.includes(part));

describe("Deck Hail, Caesar : cimetière, sacrifices et marqueurs", () => {
  it("les cartes de la famille sont lues entièrement", () => {
    for (const n of ["Colonel Autumn", "Elder Arthur Maxson", "General's Enforcer", "Legate Lanius, Caesar's Ace", "Overseer of Vault 76", "White Glove Gourmand", "Entrapment Maneuver", "Survivor's Med Kit", "Battle of Hoover Dam", "Marshal's Anthem", "Wild Wasteland", "Butch DeLoria, Tunnel Snake"]) {
      expect(cardSupport(real(n)).level, n).toBe("full");
    }
  });

  it("General's Enforcer : un Soldat seulement si la carte exilée était une créature", () => {
    let g = toMain(newTestGame(2));
    let enf: string, crea: string, sort: string;
    [g, enf] = put(g, "p1", real("General's Enforcer", { power: "2", toughness: "3" }));
    [g, crea] = toGraveyard(g, "p2", creature("Ours", 2, 2));
    [g, sort] = toGraveyard(g, "p2", fakeCard("Choc", { typeLine: "Instant", oracleText: "Choc deals 2 damage to any target." }));
    const idx = abilityIndex(g, enf, "Exile target card");
    g = mana(g, "p1", "WBCC");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: enf, index: idx, targets: [{ kind: "card", id: sort }] }));
    expect(g.cards[sort]!.zone).toBe("exile");
    expect(named(g, "p1", "Human Soldier").length).toBe(0);
    g = mana(g, "p1", "WBCC");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: enf, index: idx, targets: [{ kind: "card", id: crea }] }));
    expect(g.cards[crea]!.zone).toBe("exile");
    expect(named(g, "p1", "Human Soldier").length).toBe(1);
  });

  it("Entrapment Maneuver : le joueur sacrifie un attaquant, X Soldats où X est l'endurance de la créature sacrifiée", () => {
    let g = toMain(newTestGame(2));
    g = endTurn(g, "p1");
    g = toMain(g);
    let foe: string, id: string;
    [g, foe] = put(g, "p2", creature("Mur vivant", 1, 4));
    [g, id] = inHand(g, "p1", real("Entrapment Maneuver", { manaCost: "{3}{W}", manaValue: 4 }));
    g = atk(g, "p2", [foe], "p1");
    g = mana(g, "p1", "WCCC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "player", id: "p2" }] }));
    if (g.replacementChoice) g = resolveAll(act(g, "p2", { type: "chooseReplacement", optionId: g.replacementChoice.options[0]!.id }));
    const top = g.stack.find((s) => g.cards[s]!.cardChoice);
    if (top) g = resolveAll(act(g, "p2", { type: "chooseCards", cardId: top, cardIds: [foe] }));
    expect(g.cards[foe]!.zone).toBe("graveyard");
    expect(named(g, "p1", "Soldier").length).toBe(4);
  });

  it("Legate Lanius : chaque adversaire sacrifie un dixième de ses créatures (arrondi au supérieur), Lanius grandit", () => {
    let g = toMain(newTestGame(2));
    for (let i = 0; i < 3; i++) [g] = put(g, "p2", creature(`Ours ${i}`, 2, 2), i);
    let id: string;
    [g, id] = inHand(g, "p1", real("Legate Lanius, Caesar's Ace", { manaCost: "{1}{W}{B}", manaValue: 3, power: "3", toughness: "2" }));
    g = mana(g, "p1", "WBC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
    for (let i = 0; i < 5 && (g.replacementChoice || g.stack.some((s) => g.cards[s]!.cardChoice)); i++) {
      const top = g.stack.find((s) => g.cards[s]!.cardChoice);
      if (top) {
        const ch = g.cards[top]!.cardChoice!;
        g = resolveAll(act(g, ch.playerId ?? "p2", { type: "chooseCards", cardId: top, cardIds: ch.options.slice(0, ch.max ?? 2) }));
      } else g = resolveAll(act(g, g.replacementChoice!.playerId, { type: "chooseReplacement", optionId: g.replacementChoice!.options[0]!.id }));
    }
    expect(g.players.p2!.zones.battlefield.length).toBe(2);
    expect(g.cards[id]!.counters["+1/+1"]).toBe(1);
  });

  it("White Glove Gourmand : un Food en fin de tour si un autre Humain est mort sous notre contrôle", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("White Glove Gourmand", { power: "2", toughness: "2" }));
    let h: string;
    [g, h] = put(g, "p1", creature("Paysan", 1, 1, { typeLine: "Creature — Human Peasant" }));
    g = act(g, "p1", { type: "moveCard", cardId: h, to: "graveyard" });
    g = advanceUntil(g, (x) => named(x, "p1", "Food").length > 0 || x.turn.activePlayerId !== "p1", 12);
    expect(named(g, "p1", "Food").length).toBe(1);
  });

  it("Marshal's Anthem : kické deux fois, jusqu'à deux cartes de créature reviennent du cimetière", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, c: string, id: string;
    [g, a] = toGraveyard(g, "p1", creature("Ours", 2, 2));
    [g, b] = toGraveyard(g, "p1", creature("Loup", 2, 2));
    [g, c] = toGraveyard(g, "p1", creature("Lion", 3, 3));
    [g, id] = inHand(g, "p1", real("Marshal's Anthem", { manaCost: "{2}{W}{W}", manaValue: 4 }));
    g = mana(g, "p1", "WWCCWWCC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, kickCount: 2 }));
    const trig = g.stack.find((s) => g.cards[s]!.ability?.needsTargets)!;
    expect(refuse(g, "p1", { type: "chooseTargets", cardId: trig, targets: [a, b, c].map((x) => ({ kind: "card" as const, id: x })) })).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "chooseTargets", cardId: trig, targets: [{ kind: "card", id: a }, { kind: "card", id: c }] }));
    expect(g.cards[a]!.zone).toBe("battlefield");
    expect(g.cards[c]!.zone).toBe("battlefield");
    expect(g.cards[b]!.zone).toBe("graveyard");
    expect(creatureStats(g, g.cards[c]!).power).toBe(4);
  });

  it("Survivor's Med Kit : RadAway retire tous les marqueurs de radiation, puis l'artefact est sacrifié", () => {
    let g = toMain(newTestGame(2));
    let kit: string;
    [g, kit] = put(g, "p1", real("Survivor's Med Kit", { manaCost: "{1}", manaValue: 1 }));
    g = structuredClone(g);
    g.players.p1!.counters.rad = 3;
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "activateAbility", cardId: kit, index: 0 });
    g = act(g, g.priority!.playerId, { type: "passPriority" });
    g = act(g, g.priority!.playerId, { type: "passPriority" });
    const ab = g.stack.map((s) => g.cards[s]!).find((x) => x.modes && !x.modes.chosen)!;
    g = act(g, "p1", { type: "chooseModes", cardId: ab.instanceId, modes: [2] });
    if (g.stack.some((s) => g.cards[s]!.ability?.needsTargets)) g = act(g, "p1", { type: "chooseTargets", cardId: ab.instanceId, targets: [{ kind: "player", id: "p1" }] });
    g = resolveAll(g);
    expect(g.players.p1!.counters.rad ?? 0).toBe(0);
    expect(g.cards[kit]!.zone).toBe("graveyard");
  });

  it("Overseer of Vault 76 : retirer trois marqueurs de quête donne un +1/+1 et la vigilance à chaque créature", () => {
    let g = toMain(newTestGame(2));
    let ov: string, b: string;
    [g, ov] = put(g, "p1", real("Overseer of Vault 76", { power: "2", toughness: "2" }));
    [g, b] = put(g, "p1", creature("Ours", 2, 2));
    g = resolveAll(g);
    // « First Contact » : Overseer (force 2) et l'Ours (force 2) entrent : deux marqueurs de quête ; on en ajoute un troisième.
    expect(g.cards[ov]!.counters.quest).toBe(2);
    g = structuredClone(g);
    g.cards[ov]!.counters.quest = 3;
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = resolveAll(g);
    for (let i = 0; i < 4 && g.replacementChoice; i++) {
      const yes = g.replacementChoice.options.find((o) => !/^(no|non|0|decline)$/i.test(o.id) && !/ne pas|non/i.test(o.label)) ?? g.replacementChoice.options[0]!;
      g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: yes.id }));
    }
    expect(g.cards[ov]!.counters.quest ?? 0).toBe(0);
    expect(g.cards[b]!.counters["+1/+1"]).toBe(1);
    expect(hasKeyword(g, g.cards[b]!, "Vigilance")).toBe(true);
  });
});
