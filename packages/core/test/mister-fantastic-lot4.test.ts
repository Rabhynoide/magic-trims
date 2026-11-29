import { describe, expect, it } from "vitest";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { abilityIndex, act, place, real, resolveAll, toMain } from "./mister-fantastic-helpers.js";

const addMana = (g: GameState, pool: string): GameState => {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, "p1", { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
};
const forest = () => fakeCard("Forest", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0, oracleText: "({T}: Add {G}.)" });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "" });
const waiting = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice || c.ability?.needsTargets || c.ability?.awaitingDecision);
/** Résout la pile en répondant aux décisions : paiement accepté, toutes les cibles possibles refusées sauf celles données. */
function settle(g: GameState, opts: { accept?: boolean; targets?: { kind: "card" | "player"; id: string }[] } = {}): GameState {
  for (let i = 0; i < 20 && g.stack.length > 0; i++) {
    g = resolveAll(g);
    const w = waiting(g);
    if (!w) break;
    if (w.cardChoice) throw new Error("choix de carte inattendu");
    if (w.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: w.instanceId, targets: opts.targets ?? [] });
    else g = act(g, "p1", { type: "decideOptional", cardId: w.instanceId, accept: opts.accept ?? true });
  }
  return g;
}

describe("Mister Fantastic, lot 4 : terrains, attaques, remplacements", () => {
  it("Fabled Passage : la terre est dégagée avec quatre terrains ou plus, sinon elle reste engagée", () => {
    for (const [others, tapped] of [[3, false], [2, true]] as const) {
      let g = toMain(newTestGame(2));
      let passage: string;
      [g, passage] = place(g, real("Fabled Passage"), "battlefield", "p1", 0);
      for (let i = 0; i < others; i++) [g] = place(g, forest(), "battlefield", "p1", 0);
      // Une Forêt en haut de la bibliothèque.
      const top = g.players.p1!.zones.library[0]!;
      g.cardData[g.cards[top]!.cardId] = { ...forest(), id: g.cards[top]!.cardId };
      g = act(g, "p1", { type: "activateAbility", cardId: passage, index: abilityIndex(g, passage, "Search") });
      g = resolveAll(g);
      const w = waiting(g)!;
      g = act(g, "p1", { type: "chooseCards", cardId: w.instanceId, cardIds: [top] });
      g = resolveAll(g);
      expect(g.cards[top]!.zone).toBe("battlefield");
      expect(g.cards[top]!.tapped).toBe(tapped);
    }
    expect(cardSupport(real("Fabled Passage")).level).toBe("full");
  });

  it("Namor : les autres attaquants du même joueur reçoivent +2/+0 si ce joueur a plus de vie", () => {
    for (const [life, bonus] of [[30, 2], [20, 0]] as const) {
      let g = toMain(newTestGame(2));
      let namor: string, ally: string;
      [g, namor] = place(g, real("Namor, Atlantean King"), "battlefield", "p1", 0);
      [g, ally] = place(g, bear("Allié"), "battlefield", "p1", 0);
      g.players.p2!.life = life;
      g.players.p1!.life = 25;
      g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
      g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: namor, defender: "p2" }, { cardId: ally, defender: "p2" }] });
      g = resolveAll(g);
      expect(creatureStats(g, g.cards[ally]!).power).toBe(2 + bonus);
    }
    expect(cardSupport(real("Namor, Atlantean King")).level).toBe("full");
  });

  it("Mithril Coat s'attache à une créature légendaire à son arrivée", () => {
    let g = toMain(newTestGame(2));
    let hero: string, coat: string;
    [g, hero] = place(g, fakeCard("Héros", { typeLine: "Legendary Creature — Human", power: "1", toughness: "1" }), "battlefield", "p1", 0);
    [g, coat] = place(g, real("Mithril Coat"), "hand", "p1", 0);
    g = addMana(g, "WWW");
    g = act(g, "p1", { type: "castSpell", cardId: coat });
    g = settle(g, { targets: [{ kind: "card", id: hero }] });
    expect(g.cards[coat]!.zone).toBe("battlefield");
    expect(g.cards[coat]!.attachedTo).toBe(hero);
  });

  it("Artist's Talent : écarter une carte fait piocher une carte", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g] = place(g, real("Artist's Talent"), "battlefield", "p1", 0);
    [g, spell] = place(g, fakeCard("Gratuit", { typeLine: "Instant", manaCost: "", oracleText: "You gain 1 life." }), "hand", "p1", 0);
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    const w = waiting(g)!;
    g = act(g, "p1", { type: "decideOptional", cardId: w.instanceId, accept: true });
    g = resolveAll(g);
    const w2 = waiting(g)!;
    const hand = g.players.p1!.zones.hand.length;
    const gy = g.players.p1!.zones.graveyard.length;
    g = act(g, "p1", { type: "chooseCards", cardId: w2.instanceId, cardIds: [g.players.p1!.zones.hand[0]!] });
    g = resolveAll(g);
    // Une carte écartée et le sort lui-même au cimetière ; une carte piochée en échange.
    expect(g.players.p1!.zones.graveyard.length).toBe(gy + 2);
    expect(g.players.p1!.zones.hand.length).toBe(hand);
    expect(cardSupport(real("Artist's Talent")).level).toBe("full");
  });

  it("Lockjaw : un marqueur, puis Lockjaw et une autre créature deviennent inblocables", () => {
    let g = toMain(newTestGame(2));
    let jaw: string, ally: string, spell: string;
    [g, jaw] = place(g, real("Lockjaw, Slobbering Teleporter"), "battlefield", "p1", 0);
    [g, ally] = place(g, bear("Allié"), "battlefield", "p1", 0);
    [g, spell] = place(g, fakeCard("Gratuit", { typeLine: "Instant", manaCost: "", oracleText: "You gain 1 life." }), "hand", "p1", 0);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = settle(g, { targets: [{ kind: "card", id: ally }] });
    expect(g.cards[jaw]!.counters["+1/+1"]).toBe(1);
    expect(hasKeyword(g, g.cards[jaw]!, "Can't be blocked" as never)).toBe(true);
    expect(hasKeyword(g, g.cards[ally]!, "Can't be blocked" as never)).toBe(true);
    expect(cardSupport(real("Lockjaw, Slobbering Teleporter")).level).toBe("full");
  });

  it("Black Bolt : cibler Black Bolt détruit un permanent non-terrain du contrôleur adverse", () => {
    let g = toMain(newTestGame(2));
    let bolt: string, victim: string, spell: string;
    [g, bolt] = place(g, real("Black Bolt, Inhuman King"), "battlefield", "p1", 0);
    [g, victim] = place(g, bear("Victime"), "battlefield", "p2", 0);
    g = endTurn(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    [g, spell] = place(g, fakeCard("Pichenette", { typeLine: "Instant", manaCost: "", oracleText: "Target creature gets -1/-1 until end of turn." }), "hand", "p2", 0);
    g = act(g, "p2", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: bolt }] });
    g = settle(g, { targets: [{ kind: "card", id: victim }] });
    expect(g.cards[victim]!.zone).toBe("graveyard");
    expect(g.cards[bolt]!.zone).toBe("battlefield");
    expect(cardSupport(real("Black Bolt, Inhuman King")).level).toBe("full");
  });

  it("Invisible Woman : en payant {R}{G}{W}{U}, la cible gagne +1/+0 par créature et devient inblocable", () => {
    let g = toMain(newTestGame(2));
    let woman: string, ally: string;
    [g, woman] = place(g, real("Invisible Woman"), "battlefield", "p1", 0);
    [g, ally] = place(g, bear("Allié"), "battlefield", "p1", 0);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = addMana(g, "RGWU");
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: woman, defender: "p2" }] });
    g = settle(g, { targets: [{ kind: "card", id: ally }] });
    expect(creatureStats(g, g.cards[ally]!).power).toBe(2 + 2);
    expect(hasKeyword(g, g.cards[ally]!, "Can't be blocked" as never)).toBe(true);
    expect(g.players.p1!.manaPool.R).toBe(0);
  });

  it("The Thing : capacité réflexe, les cibles (autant que voulu) sont choisies après le paiement", () => {
    let g = toMain(newTestGame(2));
    let thing: string, ally: string;
    [g, thing] = place(g, real("The Thing"), "battlefield", "p1", 0);
    [g, ally] = place(g, bear("Allié"), "battlefield", "p1", 0);
    g.cards[thing]!.counters["+1/+1"] = 3;
    g.cards[ally]!.counters["+1/+1"] = 1;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = addMana(g, "RGWU");
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: thing, defender: "p2" }] });
    g = resolveAll(g);
    // Au déclenchement : aucune cible n'est choisie, il faut d'abord payer (603.12).
    const trigger = waiting(g)!;
    expect(trigger.ability!.awaitingDecision).toBe(true);
    expect(trigger.ability!.needsTargets).toBeFalsy();
    g = act(g, "p1", { type: "decideOptional", cardId: trigger.instanceId, accept: true });
    g = resolveAll(g);
    // Après le paiement, la capacité réflexe est sur la pile et attend ses cibles.
    const reflex = waiting(g)!;
    expect(reflex.ability!.needsTargets).toBe(true);
    expect(g.players.p1!.manaPool.R).toBe(0);
    g = act(g, "p1", { type: "chooseTargets", cardId: reflex.instanceId, targets: [{ kind: "card", id: thing }, { kind: "card", id: ally }] });
    g = resolveAll(g);
    expect(g.cards[thing]!.counters["+1/+1"]).toBe(6);
    expect(g.cards[ally]!.counters["+1/+1"]).toBe(2);
  });

  it("The Thing : sans paiement, pas de capacité réflexe ni de cible", () => {
    let g = toMain(newTestGame(2));
    let thing: string;
    [g, thing] = place(g, real("The Thing"), "battlefield", "p1", 0);
    g.cards[thing]!.counters["+1/+1"] = 3;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: thing, defender: "p2" }] });
    g = resolveAll(g);
    const trigger = waiting(g)!;
    g = act(g, "p1", { type: "decideOptional", cardId: trigger.instanceId, accept: false });
    g = resolveAll(g);
    expect(g.stack.length).toBe(0);
    expect(g.cards[thing]!.counters["+1/+1"]).toBe(3);
  });

  it("Clever Concealment : « any number of target » choisis en lançant le sort (601.2c)", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, c: string, spell: string;
    [g, a] = place(g, bear("A"), "battlefield", "p1", 0);
    [g, b] = place(g, bear("B"), "battlefield", "p1", 0);
    [g, c] = place(g, bear("C"), "battlefield", "p1", 0);
    [g, spell] = place(g, real("Clever Concealment"), "hand", "p1", 0);
    g = addMana(g, "WWWW");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: a }, { kind: "card", id: c }] });
    g = resolveAll(g);
    expect(g.cards[a]!.zone).toBe("phasedOut");
    expect(g.cards[b]!.zone).toBe("battlefield");
    expect(g.cards[c]!.zone).toBe("phasedOut");
    expect(cardSupport(real("Clever Concealment")).level).toBe("full");
  });

  it("Clever Concealment : zéro cible est permis", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = place(g, real("Clever Concealment"), "hand", "p1", 0);
    g = addMana(g, "WWWW");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [] });
    g = resolveAll(g);
    expect(g.cards[spell]!.zone).not.toBe("stack");
  });
});
