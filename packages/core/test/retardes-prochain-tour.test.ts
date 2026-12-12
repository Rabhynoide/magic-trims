import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { cantAttackPlayer, creatureStats, hasKeyword } from "../src/combat.js";
import { characteristics } from "../src/layers.js";
import { attackTaxPerCreature, combatDuties, grantedTo } from "../src/statics.js";
import { ATTACKS_EACH_COMBAT, CANT_BLOCK } from "../src/text.js";
import { fakeCard, endTurn, newTestGame, nextStepNoBlocks } from "./helpers.js";
import { act, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";
import type { CardData, GameState } from "../src/types.js";

// « Until your next turn, … » (611.2a) : effets statiques portés par un emblème temporaire, retiré au début du prochain tour du lanceur.
// Textes Oracle exacts de Scryfall (chapitres de saga repris tels quels dans un rituel pour isoler la phrase).

const ESCAPE = fakeCard("Chronomantic Escape", {
  typeLine: "Sorcery",
  manaCost: "{4}{W}{W}",
  colors: ["W"],
  oracleText: "Until your next turn, creatures can't attack you. Exile Chronomantic Escape with three time counters on it.\nSuspend 3—{2}{W} (Rather than cast this card from your hand, you may pay {2}{W} and exile it with three time counters on it. At the beginning of your upkeep, remove a time counter. When the last is removed, you may cast it without paying its mana cost.)",
});
const sorcery = (name: string, text: string): CardData => fakeCard(name, { typeLine: "Sorcery", manaCost: "{W}", colors: ["W"], oracleText: text });
const AKROAN = sorcery("Akroan II", "Until your next turn, creatures your opponents control attack each combat if able.");
const YOJIMBO = sorcery("Yojimbo II", "Until your next turn, creatures can't attack you unless their controller pays {2} for each of those creatures.");
const SONG = sorcery("Song I", 'Until your next turn, creatures you control gain "{T}: Add one mana of any color."');
const TAUNT = fakeCard("Taunt from the Rampart", { typeLine: "Sorcery", manaCost: "{3}{R}{W}", colors: ["R", "W"], oracleText: "Goad all creatures your opponents control. Until your next turn, those creatures can't block. (Until your next turn, those creatures attack each combat if able and attack a player other than you if able.)" });
const SLY = fakeCard("Sly Instigator", { typeLine: "Creature — Human Wizard", manaCost: "{3}{U}", power: "2", toughness: "3", colors: ["U"], oracleText: "{U}, {T}: Until your next turn, target creature an opponent controls can't be blocked. Goad that creature. (Until your next turn, that creature attacks each combat if able and attacks a player other than you if able.)" });
const DIMINISH = fakeCard("Mass Diminish", { typeLine: "Sorcery", manaCost: "{1}{U}", colors: ["U"], oracleText: "Until your next turn, creatures target player controls have base power and toughness 1/1.\nFlashback {3}{U} (You may cast this card from your graveyard for its flashback cost. Then exile it.)" });
const WILL = fakeCard("Will Kenrith", { typeLine: "Legendary Planeswalker — Will", manaCost: "{4}{U}{U}", loyalty: "4", colors: ["U"], oracleText: "+2: Until your next turn, up to two target creatures each have base power and toughness 0/3 and lose all abilities.\n−2: Target player draws two cards. Until your next turn, instant, sorcery, and planeswalker spells that player casts cost {2} less to cast.\n−8: Target player gets an emblem with \"Whenever you cast an instant or sorcery spell, copy it. You may choose new targets for the copy.\"\nPartner with Rowan Kenrith\nWill Kenrith can be your commander." });
const FLYER = fakeCard("Wind Drake", { typeLine: "Creature — Drake", power: "2", toughness: "2", manaCost: "{2}{U}", colors: ["U"], oracleText: "Flying" });
const BEAR = fakeCard("Grizzly Bears", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", colors: ["G"], oracleText: "" });

function cast(g: GameState, card: CardData, pool = "W"): GameState {
  let id: string;
  [g, id] = inHand(g, "p1", card);
  g = mana(g, "p1", pool);
  return resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
}
/** Les emblèmes temporaires du lanceur. */
const effects = (g: GameState) => g.players.p1!.zones.command.filter((id) => g.cardData[g.cards[id]!.cardId]?.typeLine === "Emblem").length;

describe("Jusqu'à ton prochain tour : statiques d'un emblème temporaire", () => {
  it("les phrases sont lues", () => {
    expect(cardSupport(ESCAPE)).toEqual({ level: "full", unknown: [] });
    for (const c of [AKROAN, YOJIMBO, SONG]) expect(cardSupport(c), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("Chronomantic Escape : les créatures ne peuvent pas attaquer le lanceur jusqu'à son prochain tour", () => {
    let g = toMain(newTestGame(3));
    let bear: string;
    [g, bear] = put(g, "p2", BEAR);
    g = cast(g, ESCAPE, "WWWWWW");
    expect(cantAttackPlayer(g, g.cards[bear]!, "p1")).toMatch(/ne peuvent pas attaquer/);
    expect(cantAttackPlayer(g, g.cards[bear]!, "p3")).toBeNull();
    g = resolveAll(endTurn(g, "p1"));
    expect(cantAttackPlayer(g, g.cards[bear]!, "p1")).not.toBeNull();
    g = resolveAll(endTurn(g, "p2"));
    g = resolveAll(endTurn(g, "p3"));
    expect(g.turn.activePlayerId).toBe("p1");
    expect(effects(g)).toBe(0);
    expect(cantAttackPlayer(g, g.cards[bear]!, "p1")).toBeNull();
  });

  it("The Akroan War II : les créatures des adversaires attaquent à chaque combat si possible, pas les siennes", () => {
    let g = toMain(newTestGame(2));
    let theirs: string, ours: string;
    [g, theirs] = put(g, "p2", BEAR);
    [g, ours] = put(g, "p1", BEAR, 1);
    g = cast(g, AKROAN);
    expect(combatDuties(g, g.cards[theirs]!).has(ATTACKS_EACH_COMBAT)).toBe(true);
    expect(combatDuties(g, g.cards[ours]!).has(ATTACKS_EACH_COMBAT)).toBe(false);
    g = resolveAll(endTurn(g, "p1"));
    // Au tour de p2, l'ours doit attaquer : la déclaration s'arrête sur lui.
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: theirs, defender: "p1" }] });
    g = resolveAll(endTurn(nextStepNoBlocks(nextStepNoBlocks(g)), "p2"));
    expect(g.turn.activePlayerId).toBe("p1");
    expect(combatDuties(g, g.cards[theirs]!).has(ATTACKS_EACH_COMBAT)).toBe(false);
  });

  it("Summon: Yojimbo II, III : taxe de {2} par créature qui attaque le lanceur", () => {
    let g = toMain(newTestGame(2));
    expect(attackTaxPerCreature(g, "p1")).toBe(0);
    g = cast(g, YOJIMBO);
    expect(attackTaxPerCreature(g, "p1")).toBe(2);
    expect(attackTaxPerCreature(g, "p2")).toBe(0);
    g = resolveAll(endTurn(g, "p1"));
    expect(attackTaxPerCreature(g, "p1")).toBe(2);
    g = resolveAll(endTurn(g, "p2"));
    expect(attackTaxPerCreature(g, "p1")).toBe(0);
  });

  it("Song of Freyalise I, II : les créatures du lanceur ont « {T}: Add one mana of any color. »", () => {
    let g = toMain(newTestGame(2));
    let ours: string, theirs: string;
    [g, ours] = put(g, "p1", BEAR);
    [g, theirs] = put(g, "p2", BEAR, 1);
    g = cast(g, SONG);
    expect(characteristics(g, g.cards[ours]!).abilities).toContain("{T}: Add one mana of any color.");
    expect(characteristics(g, g.cards[theirs]!).abilities).not.toContain("{T}: Add one mana of any color.");
    g = resolveAll(endTurn(g, "p1"));
    g = resolveAll(endTurn(g, "p2"));
    expect(characteristics(g, g.cards[ours]!).abilities).not.toContain("{T}: Add one mana of any color.");
  });

  it("Taunt from the Rampart : les créatures incitées ne peuvent pas bloquer jusqu'au prochain tour du lanceur", () => {
    let g = toMain(newTestGame(3));
    let theirs: string, ours: string;
    [g, theirs] = put(g, "p2", BEAR);
    [g, ours] = put(g, "p1", BEAR, 1);
    expect(cardSupport(TAUNT)).toEqual({ level: "full", unknown: [] });
    g = cast(g, TAUNT, "RRRWW");
    expect(grantedTo(g, g.cards[theirs]!).keywords).toContain(CANT_BLOCK);
    expect(grantedTo(g, g.cards[ours]!).keywords).not.toContain(CANT_BLOCK);
    g = resolveAll(endTurn(g, "p1"));
    expect(g.turn.activePlayerId).toBe("p2");
    expect(grantedTo(g, g.cards[theirs]!).keywords).toContain(CANT_BLOCK);
  });

  it("Sly Instigator : la créature ciblée ne peut pas être bloquée jusqu'au prochain tour", () => {
    let g = toMain(newTestGame(3));
    let sly: string, theirs: string;
    [g, sly] = put(g, "p1", SLY);
    [g, theirs] = put(g, "p2", BEAR, 1);
    expect(cardSupport(SLY)).toEqual({ level: "full", unknown: [] });
    g = mana(g, "p1", "U");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: sly, index: 0, targets: [{ kind: "card", id: theirs }] }));
    g = resolveAll(endTurn(g, "p1"));
    expect(grantedTo(g, g.cards[theirs]!).keywords).toContain("can't be blocked");
  });

  it("Mass Diminish : les créatures du joueur ciblé sont 1/1 jusqu'au prochain tour du lanceur", () => {
    let g = toMain(newTestGame(2));
    let theirs: string, ours: string;
    [g, theirs] = put(g, "p2", BEAR);
    [g, ours] = put(g, "p1", BEAR, 1);
    expect(cardSupport(DIMINISH)).toEqual({ level: "full", unknown: [] });
    let id: string;
    [g, id] = inHand(g, "p1", DIMINISH);
    g = mana(g, "p1", "UU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "player", id: "p2" }] }));
    expect(creatureStats(g, g.cards[theirs]!)).toMatchObject({ power: 1, toughness: 1 });
    expect(creatureStats(g, g.cards[ours]!)).toMatchObject({ power: 2, toughness: 2 });
    g = resolveAll(endTurn(g, "p1"));
    expect(creatureStats(g, g.cards[theirs]!)).toMatchObject({ power: 1, toughness: 1 });
    g = resolveAll(endTurn(g, "p2"));
    expect(g.turn.activePlayerId).toBe("p1");
    expect(creatureStats(g, g.cards[theirs]!)).toMatchObject({ power: 2, toughness: 2 });
  });

  it("Will Kenrith +2 : jusqu'à deux créatures 0/3 sans capacités jusqu'au prochain tour", () => {
    let g = toMain(newTestGame(2));
    let will: string, drake: string;
    // Sans « Partner with » : son déclencheur d'arrivée (ciblé) n'est pas l'objet du test.
    [g, will] = put(g, "p1", { ...WILL, oracleText: WILL.oracleText.replace("Partner with Rowan Kenrith\n", "") });
    [g, drake] = put(g, "p2", FLYER, 1);
    expect(cardSupport(WILL).unknown).not.toContain("+2: Until your next turn, up to two target creatures each have base power and toughness 0/3 and lose all abilities.");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: will, index: 0, targets: [{ kind: "card", id: drake }] }));
    expect(creatureStats(g, g.cards[drake]!)).toMatchObject({ power: 0, toughness: 3 });
    expect(hasKeyword(g, g.cards[drake]!, "Flying")).toBe(false);
    g = resolveAll(endTurn(g, "p1"));
    expect(hasKeyword(g, g.cards[drake]!, "Flying")).toBe(false);
    g = resolveAll(endTurn(g, "p2"));
    expect(creatureStats(g, g.cards[drake]!)).toMatchObject({ power: 2, toughness: 2 });
    expect(hasKeyword(g, g.cards[drake]!, "Flying")).toBe(true);
  });
});
