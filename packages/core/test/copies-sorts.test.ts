import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { creatureStats } from "../src/combat.js";
import { fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import { abilityIndex, act, place, toMain } from "./mister-fantastic-helpers.js";

/** Passe la priorité jusqu'à une pile vide : accepte les choix facultatifs et répond aux questions avec `repondre` (sinon l'option recommandée). */
function finir(g: GameState, repondre: (question: string, joueur: string, options: string[]) => string | undefined = () => undefined, accepter = true): GameState {
  for (let i = 0; i < 200; i++) {
    g = keepTriggerOrder(g);
    if (g.replacementChoice) {
      const q = g.replacementChoice;
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: repondre(q.what, q.playerId, q.options.map((o) => o.id)) ?? q.recommended });
      continue;
    }
    const attente = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (attente) {
      g = act(g, attente.controllerId, { type: "decideOptional", cardId: attente.instanceId, accept: accepter });
      continue;
    }
    // La copie garde ses cibles.
    const copie = g.stack.map((id) => g.cards[id]!).find((c) => c.newTargets);
    if (copie) {
      g = act(g, copie.controllerId, { type: "chooseTargets", cardId: copie.instanceId, targets: copie.targets ?? [] });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  throw new Error("la pile ne se vide pas");
}
const sort = (nom: string, oracleText: string, typeLine = "Instant"): CardData => fakeCard(nom, { typeLine, manaCost: "", manaValue: 0, oracleText });
const eclair = sort("Éclair", "Éclair deals 1 damage to any target.");
const force = sort("Force", "Target creature gets +2/+2 until end of turn.");
const vie = sort("Vie", "You gain 1 life.");
const ours = (nom: string) => fakeCard(nom, { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "" });
const enJeu = (nom: string, oracleText: string, typeLine = "Creature — Human", plus: Partial<CardData> = {}): CardData => {
  const c = fakeCard(nom, { typeLine, power: "2", toughness: "4", oracleText, ...plus });
  expect(cardSupport(c).level, nom).toBe("full");
  return c;
};
const pt = (g: GameState, id: string) => { const s = creatureStats(g, g.cards[id]!); return `${s.power}/${s.toughness}`; };
/** Lance le sort `carte` de la main de `joueur`. */
function lancer(g: GameState, joueur: string, carte: CardData, cibles?: { kind: "card" | "player"; id: string }[]): [GameState, string] {
  let id: string;
  [g, id] = place(g, carte, "hand", joueur, 0);
  return [act(g, joueur, { type: "castSpell", cardId: id, ...(cibles ? { targets: cibles } : {}) }), id];
}

describe("Une copie par cible possible (707.10d)", () => {
  const zada = enJeu("Zada, Hedron Grinder", "Whenever you cast an instant or sorcery spell that targets only Zada, copy that spell for each other creature you control that the spell could target. Each copy targets a different one of those creatures.", "Legendary Creature — Goblin Ally");
  it("chaque autre créature du joueur reçoit une copie, sauf celle que le sort ne peut pas cibler", () => {
    let g = toMain(newTestGame(2));
    let z: string, a: string, b: string, voile: string, adverse: string;
    [g, z] = place(g, zada, "battlefield");
    [g, a] = place(g, ours("A"), "battlefield");
    [g, b] = place(g, ours("B"), "battlefield");
    [g, voile] = place(g, { ...ours("Voilé"), oracleText: "Shroud", keywords: ["Shroud"] }, "battlefield");
    [g, adverse] = place(g, ours("Adverse"), "battlefield", "p2");
    [g] = lancer(g, "p1", force, [{ kind: "card", id: z }]);
    g = finir(g);
    expect([z, a, b, voile, adverse].map((id) => pt(g, id))).toEqual(["4/6", "4/4", "4/4", "2/2", "2/2"]);
  });
  it("les copies existent même si le sort a été contrecarré avant la résolution (608.2h)", () => {
    let g = toMain(newTestGame(2));
    let z: string, a: string, s: string;
    [g, z] = place(g, zada, "battlefield");
    [g, a] = place(g, ours("A"), "battlefield");
    [g, s] = lancer(g, "p1", force, [{ kind: "card", id: z }]);
    g = act(g, "p1", { type: "passPriority" });
    [g] = lancer(g, "p2", sort("Contre", "Counter target spell."), [{ kind: "card", id: s }]);
    g = finir(g);
    expect(g.cards[s]!.zone).toBe("graveyard");
    expect([pt(g, z), pt(g, a)]).toEqual(["2/4", "4/4"]);
  });
  it("Precursor Golem : le lanceur du sort contrôle les copies", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g] = place(g, enJeu("Meneur", "Whenever a player casts an instant or sorcery spell that targets only a single Golem, that player copies that spell for each other Golem that spell could target. Each copy targets a different one of those Golems."), "battlefield");
    [g, a] = place(g, { ...ours("Golem A"), typeLine: "Artifact Creature — Golem" }, "battlefield");
    [g, b] = place(g, { ...ours("Golem B"), typeLine: "Artifact Creature — Golem" }, "battlefield", "p2");
    [g] = lancer(g, "p1", sort("Amorce", "Draw a card."));
    g = act(g, "p1", { type: "passPriority" });
    const vieP2 = g.players.p2!.life;
    [g] = lancer(g, "p2", sort("Force vive", "Target creature gets +2/+2 until end of turn. You gain 1 life."), [{ kind: "card", id: a }]);
    g = finir(g);
    expect([pt(g, a), pt(g, b)]).toEqual(["4/4", "4/4"]);
    expect(g.players.p2!.life).toBe(vieP2 + 2);
  });
  it("Zevlor : pour chaque autre adversaire, le joueur choisit lui ou un de ses permanents", () => {
    let g = toMain(newTestGame(3));
    let z: string, c3: string;
    [g, z] = place(g, enJeu("Zevlor", "{T}: When you next cast an instant or sorcery spell that targets only a single opponent or a single permanent an opponent controls this turn, for each other opponent, choose that player or a permanent they control, copy that spell, and the copy targets the chosen player or permanent."), "battlefield");
    [g, c3] = place(g, ours("Ours de p3"), "battlefield", "p3");
    g = finir(act(g, "p1", { type: "activateAbility", cardId: z, index: abilityIndex(g, z, "{T}") }));
    const vies = [g.players.p2!.life, g.players.p3!.life];
    [g] = lancer(g, "p1", sort("Brûlure", "Brûlure deals 2 damage to any target."), [{ kind: "player", id: "p2" }]);
    let options: string[] = [];
    g = finir(g, (_q, _j, o) => { options = o; return c3; });
    expect(options).toEqual(["p3", c3]);
    expect(g.players.p2!.life).toBe(vies[0]! - 2);
    expect(g.players.p3!.life).toBe(vies[1]!);
    expect(g.cards[c3]!.zone).toBe("graveyard");
  });
  it("Beamsplitter Mage : une seule copie, vers la créature choisie", () => {
    let g = toMain(newTestGame(2));
    let m: string, a: string, b: string;
    [g, m] = place(g, enJeu("Mage", "Whenever you cast an instant or sorcery spell that targets only this creature, if you control one or more other creatures that spell could target, choose one of those creatures. Copy that spell. The copy targets the chosen creature."), "battlefield");
    [g, a] = place(g, ours("A"), "battlefield");
    [g, b] = place(g, ours("B"), "battlefield");
    [g] = lancer(g, "p1", force, [{ kind: "card", id: m }]);
    g = finir(g, () => b);
    expect([pt(g, m), pt(g, a), pt(g, b)]).toEqual(["4/6", "2/2", "4/4"]);
  });
  it("Ivy : la copie du sort adverse cible la source", () => {
    let g = toMain(newTestGame(2));
    let i: string, a: string;
    [g, i] = place(g, enJeu("Ivy", "Whenever a player casts a spell that targets only a single creature other than Ivy, you may copy that spell. The copy targets Ivy."), "battlefield");
    [g, a] = place(g, ours("A"), "battlefield", "p2");
    [g] = lancer(g, "p1", sort("Amorce", "Draw a card."));
    g = act(g, "p1", { type: "passPriority" });
    [g] = lancer(g, "p2", force, [{ kind: "card", id: a }]);
    g = finir(g);
    expect([pt(g, i), pt(g, a)]).toEqual(["4/6", "4/4"]);
  });
  it("Frontline Heroism : la copie cible le jeton créé", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    [g] = place(g, enJeu("Héroïsme", "Whenever you cast a spell that targets only a single creature you control, create a 1/1 red Soldier creature token with haste, then copy that spell. The copy targets that token.", "Enchantment", { power: undefined, toughness: undefined }), "battlefield");
    [g, a] = place(g, ours("A"), "battlefield");
    [g] = lancer(g, "p1", force, [{ kind: "card", id: a }]);
    g = finir(g);
    const jeton = g.players.p1!.zones.battlefield.find((id) => g.cards[id]!.isToken)!;
    expect([pt(g, a), pt(g, jeton)]).toEqual(["4/4", "3/3"]);
  });
});

describe("Copier une capacité pour d'autres cibles", () => {
  it("Agrus Kos : la capacité qui ne cible que lui est copiée pour chaque autre créature du joueur", () => {
    let g = toMain(newTestGame(2));
    let k: string, a: string, o: string, adverse: string;
    [g, k] = place(g, enJeu("Agrus Kos", "Whenever Agrus Kos becomes the target of an ability that targets only it, you may pay {1}{R/W}. If you do, copy that ability for each other creature you control that ability could target. Each copy targets a different one of those creatures.", "Legendary Creature — Spirit Soldier"), "battlefield");
    [g, a] = place(g, ours("A"), "battlefield");
    [g, adverse] = place(g, ours("Adverse"), "battlefield", "p2");
    [g, o] = place(g, enJeu("Outil", "{0}: Target creature gets +1/+1 until end of turn.", "Artifact", { power: undefined, toughness: undefined }), "battlefield");
    for (let i = 0; i < 2; i++) g = act(g, "p1", { type: "adjustMana", mana: "R", delta: 1 });
    g = finir(act(g, "p1", { type: "activateAbility", cardId: o, index: 0, targets: [{ kind: "card", id: k }] }));
    expect([pt(g, k), pt(g, a), pt(g, adverse)]).toEqual(["3/5", "3/3", "2/2"]);
  });
});

describe("Qui copie (707.10)", () => {
  it("Hive Mind : chaque autre joueur contrôle sa copie", () => {
    let g = toMain(newTestGame(3));
    [g] = place(g, enJeu("Ruche", "Whenever a player casts an instant or sorcery spell, each other player copies that spell. Each of those players may choose new targets for their copy.", "Enchantment", { power: undefined, toughness: undefined }), "battlefield");
    const avant = ["p1", "p2", "p3"].map((p) => g.players[p]!.life);
    [g] = lancer(g, "p1", vie);
    g = finir(g);
    expect(["p1", "p2", "p3"].map((p, i) => g.players[p]!.life - avant[i]!)).toEqual([1, 1, 1]);
  });
  it("Curse of Echoes : chacun peut refuser", () => {
    let g = toMain(newTestGame(3));
    [g] = place(g, enJeu("Échos", "Whenever a player casts an instant or sorcery spell, each other player may copy that spell and may choose new targets for the copy they control.", "Enchantment", { power: undefined, toughness: undefined }), "battlefield");
    const avant = ["p1", "p2", "p3"].map((p) => g.players[p]!.life);
    [g] = lancer(g, "p1", vie);
    g = finir(g, (_q, joueur) => (joueur === "p2" ? "non" : "oui"));
    expect(["p1", "p2", "p3"].map((p, i) => g.players[p]!.life - avant[i]!)).toEqual([1, 0, 1]);
  });
  it("Bonus Round : le lanceur copie, jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    [g] = lancer(g, "p1", sort("Prime", "Until end of turn, whenever a player casts an instant or sorcery spell, that player copies it and may choose new targets for the copy.", "Sorcery"));
    g = finir(g);
    const avant = g.players.p1!.life;
    [g] = lancer(g, "p1", vie);
    g = finir(g);
    expect(g.players.p1!.life).toBe(avant + 2);
  });
});

describe("Combien de copies", () => {
  it("Thousand-Year Storm : seulement les sorts lancés avant celui-ci", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, enJeu("Tempête", "Whenever you cast an instant or sorcery spell, copy it for each other instant and sorcery spell you've cast before it this turn. You may choose new targets for the copies.", "Enchantment", { power: undefined, toughness: undefined }), "battlefield");
    const avant = g.players.p1!.life;
    // Trois sorts en réponse l'un à l'autre : 0, 1 puis 2 copies.
    for (let i = 0; i < 3; i++) [g] = lancer(g, "p1", vie);
    g = finir(g);
    expect(g.players.p1!.life).toBe(avant + 6);
  });
  it("Twinning Staff : une copie de plus, par effet qui copie", () => {
    let g = toMain(newTestGame(2));
    const baton = enJeu("Bâton", "If you would copy a spell one or more times, instead copy it that many times plus an additional time. You may choose new targets for the additional copy.", "Artifact", { power: undefined, toughness: undefined });
    [g] = place(g, baton, "battlefield");
    [g] = place(g, enJeu("Écho", "Whenever you cast an instant or sorcery spell, copy that spell twice."), "battlefield");
    // Le bâton d'un adversaire ne compte pas.
    [g] = place(g, baton, "battlefield", "p2");
    const avant = g.players.p1!.life;
    [g] = lancer(g, "p1", vie);
    g = finir(g);
    expect(g.players.p1!.life).toBe(avant + 4);
  });
  it("Storm King's Thunder : le X du sort est gardé par la capacité retardée", () => {
    let g = toMain(newTestGame(2));
    let s: string;
    [g, s] = place(g, fakeCard("Tonnerre", { typeLine: "Instant", manaCost: "{X}", manaValue: 0, oracleText: "When you next cast an instant or sorcery spell this turn, copy that spell X times. You may choose new targets for the copies." }), "hand");
    for (let i = 0; i < 3; i++) g = act(g, "p1", { type: "adjustMana", mana: "R", delta: 1 });
    g = finir(act(g, "p1", { type: "castSpell", cardId: s, x: 3 }));
    const avant = g.players.p1!.life;
    [g] = lancer(g, "p1", vie);
    g = finir(g);
    [g] = lancer(g, "p1", vie);
    g = finir(g);
    expect(g.players.p1!.life).toBe(avant + 5);
  });
  it("Choreographed Sparks : un sort qui ne peut pas être copié ne l'est pas", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, enJeu("Écho", "Whenever you cast an instant or sorcery spell, copy that spell."), "battlefield");
    const avant = g.players.p1!.life;
    [g] = lancer(g, "p1", sort("Unique", "This spell can't be copied.\nYou gain 1 life."));
    g = finir(g);
    expect(g.players.p1!.life).toBe(avant + 1);
  });
});

describe("Un coût, puis la copie (608.2d)", () => {
  const verrak = enJeu("Verrak", "Whenever you activate an ability that isn't a mana ability, if life was paid to activate it, you may pay that much life again. If you do, copy that ability. You may choose new targets for the copy.");
  const outil = enJeu("Outil", "Pay 3 life: Outil deals 1 damage to target opponent.\n{0}: Outil deals 1 damage to target opponent.", "Artifact", { power: undefined, toughness: undefined });
  const activer = (g: GameState, id: string, part: string) => act(g, "p1", { type: "activateAbility", cardId: id, index: abilityIndex(g, id, part), targets: [{ kind: "player", id: "p2" }] });
  it("Verrak : les mêmes PV sont payés une seconde fois, seulement si des PV ont été payés", () => {
    let g = toMain(newTestGame(2));
    let o: string;
    [g] = place(g, verrak, "battlefield");
    [g, o] = place(g, outil, "battlefield");
    const [v1, v2] = [g.players.p1!.life, g.players.p2!.life];
    g = finir(activer(g, o, "Pay 3 life"), (_q, _j, options) => options[0]);
    expect([g.players.p1!.life - v1, g.players.p2!.life - v2]).toEqual([-6, -2]);
    g = finir(activer(g, o, "{0}"));
    expect([g.players.p1!.life - v1, g.players.p2!.life - v2]).toEqual([-6, -3]);
  });
  it("Rowan Kenrith : « copy it » copie la capacité activée", () => {
    let g = toMain(newTestGame(2));
    let o: string;
    [g] = place(g, enJeu("Rowan", "Whenever you activate an ability that isn't a mana ability, copy it. You may choose new targets for the copy."), "battlefield");
    [g, o] = place(g, outil, "battlefield");
    const v2 = g.players.p2!.life;
    g = finir(activer(g, o, "{0}"));
    expect(g.players.p2!.life).toBe(v2 - 2);
  });
  it("Verazol : les marqueurs retirés paient la copie, sans marqueurs pas de copie", () => {
    let g = toMain(newTestGame(2));
    let v: string;
    [g, v] = place(g, enJeu("Verazol", "Whenever you cast an instant spell, you may remove two +1/+1 counters from Verazol. If you do, copy that spell. You may choose new targets for the copy."), "battlefield");
    g = act(g, "p1", { type: "adjustCardCounter", cardId: v, kind: "+1/+1", delta: 3 });
    const avant = g.players.p1!.life;
    [g] = lancer(g, "p1", vie);
    g = finir(g, (_q, _j, options) => options[0]);
    expect(g.cards[v]!.counters["+1/+1"]).toBe(1);
    [g] = lancer(g, "p1", vie);
    g = finir(g, (_q, _j, options) => options[0]);
    expect(g.players.p1!.life).toBe(avant + 3);
  });
});

describe("Conditions sur le sort", () => {
  it("Shiko and Narset : copie si le sort cible un permanent ou un joueur, sinon pioche", () => {
    const carte = enJeu("Shiko", "Whenever you cast an instant or sorcery spell, copy that spell if it targets a permanent or player, and you may choose new targets for the copy. If you don't copy a spell this way, draw a card.");
    let g = toMain(newTestGame(2));
    [g] = place(g, carte, "battlefield");
    const v2 = g.players.p2!.life;
    [g] = lancer(g, "p1", eclair, [{ kind: "player", id: "p2" }]);
    let main = g.players.p1!.zones.hand.length;
    g = finir(g);
    expect(g.players.p2!.life).toBe(v2 - 2);
    expect(g.players.p1!.zones.hand.length).toBe(main);
    [g] = lancer(g, "p1", vie);
    main = g.players.p1!.zones.hand.length;
    g = finir(g);
    expect(g.players.p1!.zones.hand.length).toBe(main + 1);
  });
  it("Kalamax : « Whenever you copy an instant spell » voit la copie, pas le lancer", () => {
    let g = toMain(newTestGame(2));
    let k: string;
    [g, k] = place(g, enJeu("Kalamax", "Whenever you copy an instant spell, put a +1/+1 counter on Kalamax."), "battlefield");
    [g] = lancer(g, "p1", vie);
    g = finir(g);
    expect(g.cards[k]!.counters["+1/+1"] ?? 0).toBe(0);
    [g] = place(g, enJeu("Écho", "Whenever you cast an instant or sorcery spell, copy that spell."), "battlefield");
    [g] = lancer(g, "p1", vie);
    g = finir(g);
    expect(g.cards[k]!.counters["+1/+1"]).toBe(1);
  });
  it("Zaffai : la valeur de mana d'une copie compte aussi (Magecraft)", () => {
    let g = toMain(newTestGame(2));
    [g] = place(g, enJeu("Zaffai", "Magecraft — Whenever you cast or copy an instant or sorcery spell, you gain 1 life. If that spell's mana value is 5 or greater, create a 4/4 blue and red Elemental creature token."), "battlefield");
    [g] = place(g, enJeu("Écho", "Whenever you cast an instant or sorcery spell, copy that spell."), "battlefield");
    let s: string;
    [g, s] = place(g, fakeCard("Cher", { typeLine: "Instant", manaCost: "{5}", manaValue: 5, oracleText: "You gain 1 life." }), "hand");
    for (let i = 0; i < 5; i++) g = act(g, "p1", { type: "adjustMana", mana: "R", delta: 1 });
    g = act(g, "p1", { type: "castSpell", cardId: s });
    g = finir(g);
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken)).toHaveLength(2);
  });
  it("Symmetry Sage : la force de base change, pas l'endurance", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    [g, a] = place(g, fakeCard("Mur", { typeLine: "Creature — Wall", power: "0", toughness: "7", oracleText: "" }), "battlefield");
    [g] = lancer(g, "p1", sort("Symétrie", "Target creature has base power 2 until end of turn."), [{ kind: "card", id: a }]);
    g = finir(g);
    expect(pt(g, a)).toBe("2/7");
  });
});
