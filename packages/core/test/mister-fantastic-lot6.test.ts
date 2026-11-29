import { describe, expect, it } from "vitest";
import { creatureStats } from "../src/combat.js";
import { cardSupport, isLegalTarget } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deckOracle from "./mister-fantastic-oracle.json" with { type: "json" };
import { cantBeCountered } from "../src/statics.js";
import { abilityIndex, act, place, real, resolveAll, toMain } from "./mister-fantastic-helpers.js";

const mana = (g: GameState, pool: string): GameState => {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, "p1", { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
};
const bear = (name = "Ours", extra = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "", ...extra });
const free = () => fakeCard("Gratuit", { typeLine: "Instant", manaCost: "", oracleText: "You gain 1 life.", colors: [] });
const named = (g: GameState, name: string, player = "p1") =>
  g.players[player]!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === name);

describe("Mister Fantastic, lot 6 : copies et légendes", () => {
  it("Quantum Misalignment : un jeton copie non légendaire d'une créature ciblée", () => {
    let g = toMain(newTestGame(2));
    let legend: string, spell: string;
    [g, legend] = place(g, bear("Légende", { typeLine: "Legendary Creature — Human" }), "battlefield", "p1", 0);
    [g, spell] = place(g, real("Quantum Misalignment"), "hand", "p1", 0);
    g = mana(g, "UUUUUU");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: legend }] });
    g = resolveAll(g);
    const copies = named(g, "Légende");
    expect(copies.length).toBe(2);
    const token = copies.find((id) => g.cards[id]!.isToken)!;
    expect(g.cardData[g.cards[token]!.cardId]!.typeLine).not.toMatch(/Legendary/);
    // La légende d'origine reste légendaire et les deux ne déclenchent pas la règle des légendes.
    expect(g.cards[legend]!.zone).toBe("battlefield");
    expect(cardSupport(real("Quantum Misalignment")).level).toBe("full");
  });

  it("Council of Reeds : pas de règle des légendes pour mes créatures, copie au début du combat après un sort non-créature", () => {
    let g = toMain(newTestGame(2));
    let council: string, id: string;
    [g, council] = place(g, real("Council of Reeds"), "battlefield");
    [g, id] = place(g, free(), "hand", "p1", 0);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "beginCombat" }));
    // Le jeton est une copie légendaire de même nom : les deux restent en jeu.
    expect(named(g, "Council of Reeds").length).toBe(2);
    expect(g.legendChoices).toBeUndefined();
    expect(g.cards[council]!.zone).toBe("battlefield");
    expect(cardSupport(real("Council of Reeds")).level).toBe("full");
  });

  it("la règle des légendes s'applique toujours aux autres permanents légendaires de mon côté (Council ne protège que les créatures)", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, real("Council of Reeds"), "battlefield");
    [g] = place(g, fakeCard("Relique", { typeLine: "Legendary Artifact" }), "battlefield", "p1", 0);
    [g] = place(g, fakeCard("Relique", { typeLine: "Legendary Artifact" }), "battlefield", "p1", 0);
    expect(g.legendChoices?.length ?? 0).toBeGreaterThan(0);
  });

  it("Annie Joins Up : la capacité déclenchée d'une créature légendaire se déclenche une fois de plus", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, real("Annie Joins Up"), "battlefield");
    const before = g.players.p1!.life;
    [g] = place(g, bear("Légende", { typeLine: "Legendary Creature — Human", oracleText: "When this creature enters, you gain 1 life." }), "battlefield", "p1", 0);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(before + 2);
    // Une créature non légendaire ne double pas.
    [g] = place(g, bear("Ordinaire", { oracleText: "When this creature enters, you gain 1 life." }), "battlefield", "p1", 0);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(before + 3);
    expect(cardSupport(real("Annie Joins Up")).level).toBe("full");
  });

  it("Tragic Arrogance : une créature-artefact peut être choisie à la fois comme artefact et comme créature", () => {
    let g = toMain(newTestGame(2));
    let both: string, other: string, spell: string;
    [g, both] = place(g, bear("Golem", { typeLine: "Artifact Creature — Golem" }), "battlefield", "p1", 0);
    [g, other] = place(g, bear("Autre"), "battlefield", "p1", 0);
    [g, spell] = place(g, real("Tragic Arrogance"), "hand", "p1", 0);
    g = mana(g, "WWWWW");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    // L'artefact est d'office le Golem ; pour la créature, le choix porte sur le Golem ou l'autre ours : on prend le Golem.
    let w = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    expect(w?.cardChoice?.options).toContain(both);
    g = act(g, "p1", { type: "chooseCards", cardId: w!.instanceId, cardIds: [both] });
    g = resolveAll(g);
    expect(g.cards[both]!.zone).toBe("battlefield");
    expect(g.cards[other]!.zone).not.toBe("battlefield");
  });

  it("Shark Typhoon : recyclage avec X, le requin a la taille du X payé ; le déclencheur à l'incantation lit la valeur de mana du sort", () => {
    let g = toMain(newTestGame(2));
    let shark: string;
    [g, shark] = place(g, real("Shark Typhoon"), "hand", "p1", 0);
    g = mana(g, "UUUU");
    const index = g.cards[shark]!.zone === "hand" ? 0 : 0;
    g = act(g, "p1", { type: "activateAbility", cardId: shark, index: abilityIndex(g, shark, /^Cycling/), x: 2 } as never);
    g = resolveAll(g);
    expect(g.cards[shark]!.zone).toBe("graveyard");
    const sharks = named(g, "Shark");
    expect(sharks.length).toBe(1);
    const stats = g.cardData[g.cards[sharks[0]!]!.cardId]!;
    expect(stats.power).toBe("2");
    expect(stats.toughness).toBe("2");
    expect(index).toBe(0);
    expect(cardSupport(real("Shark Typhoon")).level).toBe("full");
  });

  it("Shark Typhoon sur le champ de bataille : un requin X/X pour chaque sort non-créature lancé, X = sa valeur de mana", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, real("Shark Typhoon"), "battlefield");
    let spell: string;
    [g, spell] = place(g, fakeCard("Sort à 3", { typeLine: "Instant", manaCost: "{2}{R}", manaValue: 3, oracleText: "You gain 1 life.", colors: ["R"] }), "hand", "p1", 0);
    g = mana(g, "RRR");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    const sharks = named(g, "Shark");
    expect(sharks.length).toBe(1);
    expect(g.cardData[g.cards[sharks[0]!]!.cardId]!.power).toBe("3");
    expect(g.cardData[g.cards[sharks[0]!]!.cardId]!.keywords).toEqual(["Flying"]);
  });

  it("Collective Effort : l'escalade engage une créature dégagée par mode au-delà du premier", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, big: string, ench: string, spell: string;
    [g, a] = place(g, bear("Ours A"), "battlefield", "p1", 0);
    [g, b] = place(g, bear("Ours B"), "battlefield", "p1", 0);
    [g, big] = place(g, bear("Géant", { power: "5", toughness: "5" }), "battlefield", "p2", 0);
    [g, ench] = place(g, fakeCard("Aura", { typeLine: "Enchantment" }), "battlefield", "p2", 0);
    [g, spell] = place(g, real("Collective Effort"), "hand", "p1", 0);
    g = mana(g, "WWW");
    const targets = [{ kind: "card", id: big }, { kind: "card", id: ench }] as never;
    // Deux modes sans engager de créature : refusé.
    expect(() => act(g, "p1", { type: "castSpell", cardId: spell, modes: [0, 1], targets })).toThrow(/Escalade/);
    // Une créature engagée pour le second mode.
    g = act(g, "p1", { type: "castSpell", cardId: spell, modes: [0, 1], targets, escalateTap: [a] });
    g = resolveAll(g);
    expect(g.cards[a]!.tapped).toBe(true);
    expect(g.cards[b]!.tapped).toBeFalsy();
    expect(g.cards[big]!.zone).not.toBe("battlefield");
    expect(g.cards[ench]!.zone).not.toBe("battlefield");
    expect(cardSupport(real("Collective Effort")).level).toBe("full");
  });

  it("Collective Effort : un seul mode, aucune créature engagée", () => {
    let g = toMain(newTestGame(2));
    let a: string, big: string, spell: string;
    [g, a] = place(g, bear("Ours A"), "battlefield", "p1", 0);
    [g, big] = place(g, bear("Géant", { power: "5", toughness: "5" }), "battlefield", "p2", 0);
    [g, spell] = place(g, real("Collective Effort"), "hand", "p1", 0);
    g = mana(g, "WWW");
    g = act(g, "p1", { type: "castSpell", cardId: spell, modes: [0], targets: [{ kind: "card", id: big }] });
    g = resolveAll(g);
    expect(g.cards[a]!.tapped).toBeFalsy();
    expect(g.cards[big]!.zone).not.toBe("battlefield");
  });

  const manaFor = (g: GameState, player: string, pool: string): GameState => {
    for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, player, { type: "adjustMana", mana: m as "B", delta: 1 });
    return g;
  };
  /** p1 lance un sort non-créature ; p2 (avec le Hermit) y répond en sacrifiant le Hermit. */
  const hermitCounters = (): { g: GameState; spell: string; hermit: string } => {
    let g = toMain(newTestGame(2));
    let hermit: string, spell: string;
    [g, hermit] = place(g, real("Malevolent Hermit // Benevolent Geist"), "battlefield", "p2", 0);
    [g, spell] = place(g, fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", oracleText: "You gain 1 life.", colors: ["R"] }), "hand", "p1", 0);
    g = manaFor(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = act(g, "p1", { type: "passPriority" });
    g = manaFor(g, "p2", "U");
    const index = abilityIndex(g, hermit, /Counter target noncreature spell/);
    g = act(g, "p2", { type: "activateAbility", cardId: hermit, index, targets: [{ kind: "card", id: spell }] });
    return { g, spell, hermit };
  };

  it("Malevolent Hermit : le sort est contré si son contrôleur ne paie pas {3}", () => {
    let { g, spell, hermit } = hermitCounters();
    expect(g.cards[hermit]!.zone).not.toBe("battlefield");
    g = resolveAll(g);
    const w = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    expect(w?.cardChoice?.playerId).toBe("p1");
    g = act(g, "p1", { type: "chooseCards", cardId: w!.instanceId, cardIds: [] });
    g = resolveAll(g);
    expect(g.cards[spell]!.zone).toBe("graveyard");
    expect(g.players.p1!.life).toBe(40);
  });

  it("Malevolent Hermit : si son contrôleur paie {3}, le sort se résout ; sans le mana, le paiement est refusé", () => {
    let { g, spell } = hermitCounters();
    g = resolveAll(g);
    const w = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
    expect(() => act(g, "p1", { type: "chooseCards", cardId: w.instanceId, cardIds: [w.instanceId] })).toThrow();
    g = manaFor(g, "p1", "RRR");
    g = act(g, "p1", { type: "chooseCards", cardId: w.instanceId, cardIds: [w.instanceId] });
    g = resolveAll(g);
    expect(g.cards[spell]!.zone).toBe("graveyard");
    // Le sort s'est résolu (il a fait gagner 1 PV) : il n'a pas été contré.
    expect(g.players.p1!.life).toBe(41);
  });

  it("Benevolent Geist : les sorts non-créature de son contrôleur ne peuvent pas être contrés, et il est exilé au lieu d'aller au cimetière", () => {
    let g = toMain(newTestGame(2));
    let geist: string;
    [g, geist] = place(g, real("Malevolent Hermit // Benevolent Geist"), "hand", "p1", 0);
    g.cards[geist]!.faceIndex = 1;
    g = act(g, "p1", { type: "moveCard", cardId: geist, to: "battlefield", force: true });
    g.cards[geist]!.faceIndex = 1;
    let spell: string;
    [g, spell] = place(g, fakeCard("Sort", { typeLine: "Instant", manaCost: "", oracleText: "You gain 1 life." }), "hand", "p1", 0);
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    expect(cantBeCountered(g, g.cards[spell]!)).toBe(true);
    g = resolveAll(g);
    g = act(g, "p1", { type: "moveCard", cardId: geist, to: "graveyard", force: true });
    expect(g.cards[geist]!.zone).toBe("exile");
    expect(cardSupport(real("Malevolent Hermit // Benevolent Geist")).level).toBe("full");
  });

  it("Dragon Man : sa force est la plus grande valeur de mana parmi mes permanents non-créature et les cartes non-créature de mon cimetière", () => {
    let g = toMain(newTestGame(2));
    let dragon: string, gy: string;
    [g, dragon] = place(g, real("Dragon Man, Reformed Robot"), "battlefield");
    expect(creatureStats(g, g.cards[dragon]!).power).toBe(0);
    [g] = place(g, fakeCard("Relique", { typeLine: "Artifact", manaCost: "{4}", manaValue: 4 }), "battlefield", "p1", 0);
    expect(creatureStats(g, g.cards[dragon]!).power).toBe(4);
    [g, gy] = place(g, fakeCard("Grand rituel", { typeLine: "Sorcery", manaCost: "{5}{R}", manaValue: 6 }), "hand", "p1", 0);
    g = act(g, "p1", { type: "moveCard", cardId: gy, to: "graveyard", force: true });
    expect(creatureStats(g, g.cards[dragon]!).power).toBe(6);
    // Une créature (cimetière ou champ de bataille) ne compte pas ; l'endurance reste 5.
    [g] = place(g, bear("Gros", { manaCost: "{9}", manaValue: 9 }), "battlefield", "p1", 0);
    expect(creatureStats(g, g.cards[dragon]!).power).toBe(6);
    expect(creatureStats(g, g.cards[dragon]!).toughness).toBe(5);
  });

  it("Dragon Man : se lance depuis le cimetière en défaussant une carte, en plus du coût de mana", () => {
    let g = toMain(newTestGame(2));
    let dragon: string, fodder: string;
    [g, dragon] = place(g, real("Dragon Man, Reformed Robot"), "hand", "p1", 0);
    g = act(g, "p1", { type: "moveCard", cardId: dragon, to: "graveyard", force: true });
    [g, fodder] = place(g, free(), "hand", "p1", 0);
    g = mana(g, "WWUU");
    // Sans carte à défausser : refusé.
    expect(() => act(g, "p1", { type: "castSpell", cardId: dragon, graveyardCast: "discard" })).toThrow(/défausser/);
    g = act(g, "p1", { type: "castSpell", cardId: dragon, graveyardCast: "discard", discardCost: fodder });
    g = resolveAll(g);
    expect(g.cards[dragon]!.zone).toBe("battlefield");
    expect(g.cards[fodder]!.zone).toBe("graveyard");
    expect(cardSupport(real("Dragon Man, Reformed Robot")).level).toBe("full");
  });

  it("Immortus, Power-up : coût réduit de son coût de mana s'il vient d'arriver, une seule fois, chaque joueur mélange main et cimetière puis pioche sept cartes", () => {
    let g = toMain(newTestGame(2));
    let immortus: string, junk: string;
    [g, immortus] = place(g, real("Immortus, Master of Eternity"), "battlefield");
    g.cards[immortus]!.enteredTurn = g.turn.number;
    [g, junk] = place(g, free(), "hand", "p2", 0);
    g = act(g, "p2", { type: "moveCard", cardId: junk, to: "graveyard", force: true });
    const gyBefore = g.players.p2!.zones.graveyard.length;
    expect(gyBefore).toBe(1);
    const index = abilityIndex(g, immortus, /^Power-up/);
    // {5}{U}{U} moins {2}{U}{U} = {3} : deux mana ne suffisent pas.
    g = mana(g, "UU");
    expect(() => act(g, "p1", { type: "activateAbility", cardId: immortus, index })).toThrow();
    g = mana(g, "U");
    g = act(g, "p1", { type: "activateAbility", cardId: immortus, index });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(7);
    expect(g.players.p2!.zones.hand.length).toBe(7);
    expect(g.players.p2!.zones.graveyard.length).toBe(0);
    expect(g.cards[immortus]!.counters["+1/+1"]).toBe(1);
    // Une seule fois.
    g = mana(g, "UUUUUUU");
    expect(() => act(g, "p1", { type: "activateAbility", cardId: immortus, index })).toThrow(/qu'une seule fois/);
  });

  it("Immortus, Power-up : plein tarif {5}{U}{U} s'il n'est pas arrivé ce tour", () => {
    let g = toMain(newTestGame(2));
    let immortus: string;
    [g, immortus] = place(g, real("Immortus, Master of Eternity"), "battlefield");
    g.cards[immortus]!.enteredTurn = g.turn.number - 1;
    const index = abilityIndex(g, immortus, /^Power-up/);
    g = mana(g, "UUUUUU");
    expect(() => act(g, "p1", { type: "activateAbility", cardId: immortus, index })).toThrow();
    g = mana(g, "U");
    g = act(g, "p1", { type: "activateAbility", cardId: immortus, index });
    expect(g.stack.length).toBe(1);
  });

  it("Veil of Summer : pioche si un adversaire a lancé un sort bleu ou noir, sorts incontrables, défense talismanique contre le bleu et le noir", () => {
    let g = toMain(newTestGame(2));
    let veil: string;
    [g, veil] = place(g, real("Veil of Summer"), "hand", "p1", 0);
    // Sans sort bleu ou noir adverse : pas de carte piochée.
    const gNone = (() => {
      let h = g;
      h = mana(h, "G");
      h = act(h, "p1", { type: "castSpell", cardId: veil });
      h = resolveAll(h);
      return h;
    })();
    expect(gNone.players.p1!.zones.hand.length).toBe(g.players.p1!.zones.hand.length - 1);
    expect(gNone.players.p1!.uncounterableTurn).toBe(gNone.turn.number);
    // Avec un sort bleu adverse lancé ce tour : une carte piochée.
    g = JSON.parse(JSON.stringify(g));
    g.players.p2!.castHistory = { turn: g.turn.number, spells: [{ cardId: "x", typeLine: "Instant", colors: ["U"], manaValue: 2, fromHand: true, hasX: false }] };
    g = mana(g, "G");
    g = act(g, "p1", { type: "castSpell", cardId: veil });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(gNone.players.p1!.zones.hand.length + 1);
  });

  it("Veil of Summer : un permanent et le joueur ne peuvent plus être ciblés par du bleu ou du noir adverse, mais bien par du rouge", () => {
    let g = toMain(newTestGame(2));
    let veil: string, mine: string, spell: string;
    [g, mine] = place(g, bear("Ours"), "battlefield", "p1", 0);
    [g, veil] = place(g, real("Veil of Summer"), "hand", "p1", 0);
    g = mana(g, "G");
    g = act(g, "p1", { type: "castSpell", cardId: veil });
    g = resolveAll(g);
    // Le tour de p1 : p2 a besoin de la priorité ; on teste la légalité des cibles directement.
    const blue = fakeCard("Éclair bleu", { typeLine: "Instant", colors: ["U"], manaCost: "" });
    const red = fakeCard("Éclair rouge", { typeLine: "Instant", colors: ["R"], manaCost: "" });
    [g, spell] = place(g, blue, "hand", "p2", 0);
    const blueId = spell;
    [g, spell] = place(g, red, "hand", "p2", 1);
    const redId = spell;
    const spec = { label: "créature", permanent: { types: ["creature"], notTypes: [] } };
    const pspec = { label: "joueur", player: true };
    expect(isLegalTarget(g, spec, { kind: "card", id: mine }, "p2", blueId)).toBe(false);
    expect(isLegalTarget(g, spec, { kind: "card", id: mine }, "p2", redId)).toBe(true);
    expect(isLegalTarget(g, pspec, { kind: "player", id: "p1" }, "p2", blueId)).toBe(false);
    expect(isLegalTarget(g, pspec, { kind: "player", id: "p1" }, "p2", redId)).toBe(true);
    expect(cardSupport(real("Veil of Summer")).level).toBe("full");
  });

  it("Human Torch : en payant {R}{G}{W}{U} à l'attaque, ses blessures de combat à un adversaire sont infligées aussi à chaque autre adversaire", () => {
    let g = toMain(newTestGame(3));
    let torch: string;
    [g, torch] = place(g, real("Human Torch"), "battlefield", "p1", 0);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = mana(g, "RGWU");
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: torch, defender: "p2" }] });
    g = resolveAll(g);
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision)!;
    g = act(g, "p1", { type: "decideOptional", cardId: trigger.instanceId, accept: true });
    g = resolveAll(g);
    const before = { p2: g.players.p2!.life, p3: g.players.p3!.life };
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    g = resolveAll(g);
    // 3 blessures de combat à p2 ; la capacité en inflige 3 à p3 (pas une seconde fois à p2).
    expect(g.players.p2!.life).toBe(before.p2 - 3);
    expect(g.players.p3!.life).toBe(before.p3 - 3);
    expect(g.players.p1!.life).toBe(40);
    expect(cardSupport(real("Human Torch")).level).toBe("full");
  });

  it("Human Torch : sans paiement, seul le joueur attaqué subit les blessures", () => {
    let g = toMain(newTestGame(3));
    let torch: string;
    [g, torch] = place(g, real("Human Torch"), "battlefield", "p1", 0);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: torch, defender: "p2" }] });
    g = resolveAll(g);
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (trigger) g = act(g, "p1", { type: "decideOptional", cardId: trigger.instanceId, accept: false });
    g = resolveAll(g);
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(37);
    expect(g.players.p3!.life).toBe(40);
  });

  it("Power Pack : exile au hasard un éphémère ou rituel du cimetière, à lancer gratuitement au prochain entretien, exilé s'il quitte la pile", () => {
    let g = toMain(newTestGame(2));
    let pack: string, a: string, b: string, creature: string;
    [g, pack] = place(g, real("Power Pack"), "battlefield", "p1", 0);
    [g, a] = place(g, fakeCard("Soin A", { typeLine: "Instant", manaCost: "", oracleText: "You gain 1 life." }), "hand", "p1", 0);
    g = act(g, "p1", { type: "moveCard", cardId: a, to: "graveyard", force: true });
    [g, b] = place(g, fakeCard("Soin B", { typeLine: "Sorcery", manaCost: "", oracleText: "You gain 1 life." }), "hand", "p1", 0);
    g = act(g, "p1", { type: "moveCard", cardId: b, to: "graveyard", force: true });
    [g, creature] = place(g, bear("Tricheur", { typeLine: "Creature — Bear" }), "graveyard" as never, "p1", 0);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: pack, defender: "p2" }] });
    g = resolveAll(g);
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    g = resolveAll(g);
    // Un seul des deux est exilé (au hasard) ; la créature du cimetière n'est pas concernée.
    const exiled = [a, b].filter((id) => g.cards[id]!.zone === "exile");
    expect(exiled.length).toBe(1);
    expect(g.delayedTriggers?.length).toBe(1);
    const card = exiled[0]!;
    // Au prochain entretien de p1 : la capacité retardée propose de lancer la carte.
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = resolveAll(g);
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    expect(trigger).toBeTruthy();
    g = act(g, "p1", { type: "decideOptional", cardId: trigger!.instanceId, accept: true });
    g = resolveAll(g);
    expect(g.pendingCast?.cardId).toBe(card);
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "castSpell", cardId: card });
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 1);
    // Une fois résolu(e), un sort lancé ainsi qui va au cimetière est exilé à la place.
    expect(g.cards[card]!.zone).toBe("exile");
    expect(cardSupport(real("Power Pack")).level).toBe("full");
  });

  it("Hurkyl : à la fin du tour, une carte de chaque type de sort non-créature lancé peut aller en main, le reste dessous", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, real("Hurkyl, Master Wizard"), "battlefield");
    // Les cinq cartes du dessus de la bibliothèque : éphémère, rituel, artefact, deux autres éphémères.
    const top = g.players.p1!.zones.library.slice(0, 5);
    const kinds: [string, string][] = [["Instant", "Éclair"], ["Sorcery", "Rituel"], ["Artifact", "Relique"], ["Instant", "Contresort"], ["Land", "Forêt"]];
    top.forEach((id, i) => {
      g.cardData[g.cards[id]!.cardId] = { ...g.cardData[g.cards[id]!.cardId]!, typeLine: kinds[i]![0], name: kinds[i]![1], manaCost: "", manaValue: 0 };
    });
    // Un éphémère et un artefact lancés ce tour (pas de rituel).
    let a: string, b: string;
    [g, a] = place(g, free(), "hand", "p1", 0);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: a }));
    [g, b] = place(g, fakeCard("Bibelot", { typeLine: "Artifact", manaCost: "" }), "hand", "p1", 0);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: b }));
    const handBefore = g.players.p1!.zones.hand.length;
    const lib = g.players.p1!.zones.library.length;
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = resolveAll(g);
    // Premier choix : un éphémère (deux possibles), second : un artefact.
    let w = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    expect(w?.cardChoice?.options.length).toBe(2);
    g = act(g, "p1", { type: "chooseCards", cardId: w!.instanceId, cardIds: [top[3]!] });
    g = resolveAll(g);
    w = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    expect(w?.cardChoice?.options).toEqual([top[2]]);
    g = act(g, "p1", { type: "chooseCards", cardId: w!.instanceId, cardIds: [top[2]!] });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.length).toBe(handBefore + 2);
    expect(g.cards[top[3]!]!.zone).toBe("hand");
    expect(g.cards[top[2]!]!.zone).toBe("hand");
    // Les trois autres sont au fond de la bibliothèque.
    expect(g.players.p1!.zones.library.length).toBe(lib - 2);
    expect(cardSupport(real("Hurkyl, Master Wizard")).level).toBe("full");
  });

  it("Hurkyl : rien sans sort non-créature lancé ce tour", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, real("Hurkyl, Master Wizard"), "battlefield");
    const lib = g.players.p1!.zones.library.length;
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = resolveAll(g);
    expect(g.players.p1!.zones.library.length).toBe(lib);
    expect(g.stack.length).toBe(0);
  });

  it("Improvisation Capstone : exile jusqu'à une valeur de mana de 4, lance gratuitement les sorts voulus, puis est exilé en paradigme et revient à chaque tour", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    const top = g.players.p1!.zones.library.slice(0, 3);
    const kinds: [string, number, string][] = [["Land", 0, "Forêt"], ["Sorcery", 1, "Petit rituel"], ["Instant", 3, "Grand éphémère"]];
    top.forEach((id, i) => {
      g.cardData[g.cards[id]!.cardId] = { ...g.cardData[g.cards[id]!.cardId]!, typeLine: kinds[i]![0], name: kinds[i]![2], manaCost: "", manaValue: kinds[i]![1], oracleText: kinds[i]![0] === "Land" ? "" : "You gain 1 life." };
    });
    [g, spell] = place(g, real("Improvisation Capstone"), "hand", "p1", 0);
    g = mana(g, "RRRRRRR");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    // Les trois cartes (valeur totale 4) sont exilées ; le terrain ne se lance pas ; on lance le rituel, puis on refuse l'éphémère.
    for (const id of top) expect(g.cards[id]!.zone).toBe("exile");
    expect(g.pendingCast?.cardId).toBe(top[1]);
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "castSpell", cardId: top[1]! });
    expect(g.pendingCast?.cardId).toBe(top[2]);
    g = act(g, "p1", { type: "declineCast", cardId: top[2]! });
    expect(g.pendingCast).toBeUndefined();
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 1);
    expect(g.cards[top[2]!]!.zone).toBe("exile");
    // Le rituel d'origine est exilé (paradigme), pas au cimetière.
    expect(g.cards[spell]!.zone).toBe("exile");
    expect(g.players.p1!.paradigms).toContain("Improvisation Capstone");
    expect(g.delayedTriggers?.length).toBe(1);
    // Au début de la première phase principale suivante de p1 : une copie peut être lancée.
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = resolveAll(g);
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    expect(trigger).toBeTruthy();
    g = act(g, "p1", { type: "decideOptional", cardId: trigger!.instanceId, accept: true });
    g = resolveAll(g);
    // La copie s'est résolue : de nouvelles cartes sont exilées, la carte d'origine reste en exil, la capacité reste en place.
    expect(g.cards[spell]!.zone).toBe("exile");
    expect(g.delayedTriggers?.length).toBe(1);
    expect(cardSupport(real("Improvisation Capstone")).level).toBe("full");
  });

  it("le deck Mister Fantastic est entièrement géré : toutes les cartes du fichier Oracle sont « full »", () => {
    const names = (deckOracle as { name: string }[]).map((c) => c.name);
    expect(names.length).toBeGreaterThan(40);
    for (const name of names) expect(cardSupport(real(name)).level, name).toBe("full");
  });
});
