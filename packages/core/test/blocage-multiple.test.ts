import { describe, expect, it } from "vitest";
import { applyAction, type GameAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { chooseBotAction } from "../src/bot.js";
import { timeoutAction } from "../src/clock.js";
import { blockLimit } from "../src/combat.js";
import { viewFor } from "../src/view.js";
import { fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";

/** Blocage de plusieurs attaquants (509.1a, 509.3a-e, 510.1d, 702.19b). Textes Oracle exacts. */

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
const crea = (name: string, power: number, toughness: number, extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Soldier", power: String(power), toughness: String(toughness), oracleText: "", ...extra });
const EXTRA = "This creature can block an additional creature each combat.";
const ANY = "This creature can block any number of creatures.";

/** p1 attaque p2 avec `attaquants` ; p2 a `defenseurs` (permanents quelconques) ; étape de déclaration des bloqueurs. */
function combat(attaquants: CardData[], defenseurs: CardData[]) {
  let g = newTestGame(2);
  const poser = (joueur: string, carte: CardData) => {
    const id = g.players[joueur]!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = { ...carte, id: g.cards[id]!.cardId };
    g = act(g, joueur, { type: "moveCard", cardId: id, to: "battlefield", force: true });
    delete g.cards[id]!.summoningSick;
    return id;
  };
  const a = attaquants.map((c) => poser("p1", c));
  const d = defenseurs.map((c) => poser("p2", c));
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: a.map((cardId) => ({ cardId, defender: "p2" })) });
  g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
  return { g, a, d };
}
const bloquer = (b: string, ...a: string[]): GameAction => ({ type: "declareBlockers", blocks: a.map((attackerId) => ({ cardId: b, attackerId })) });
const passer = (g: GameState): GameState => {
  while (g.stack.length > 0) g = act(g, g.priority!.playerId, { type: "passPriority" });
  return g;
};

describe("Déclaration", () => {
  it("un seul attaquant sans effet ; « an additional creature » : deux, pas trois, pas deux fois le même", () => {
    const trois = [crea("A", 1, 1), crea("B", 1, 1), crea("C", 1, 1)];
    const simple = combat(trois, [crea("Garde", 2, 4)]);
    expect(refuse(simple.g, "p2", bloquer(simple.d[0]!, simple.a[0]!, simple.a[1]!))).toMatch(/qu'une créature/);
    const { g, a, d } = combat(trois, [crea("Night Market Guard", 3, 1, { oracleText: EXTRA })]);
    expect(refuse(g, "p2", bloquer(d[0]!, ...a))).toMatch(/que 2 créatures/);
    expect(refuse(g, "p2", bloquer(d[0]!, a[0]!, a[0]!))).toMatch(/déjà/);
    const ok = act(g, "p2", bloquer(d[0]!, a[0]!, a[1]!));
    expect(ok.combat!.blockers).toEqual({ [d[0]!]: [a[0], a[1]] });
    expect(ok.combat!.blocked).toEqual([a[0], a[1]]);
  });

  it("High Ground deux fois : trois attaquants ; Palace Guard : tous ; Kemba's Legion : selon ses Équipements", () => {
    const hg = fakeCard("High Ground", { typeLine: "Enchantment", oracleText: "Each creature you control can block an additional creature each combat." });
    const { g, d } = combat([crea("A", 1, 1)], [crea("Garde", 1, 1), hg, hg, crea("Palace Guard", 1, 4, { oracleText: ANY }), crea("Kemba's Legion", 4, 6, { oracleText: "Vigilance\nThis creature can block an additional creature each combat for each Equipment attached to this creature." }), fakeCard("Bâton", { typeLine: "Artifact — Equipment", oracleText: "Equip {1}" })]);
    expect(blockLimit(g, g.cards[d[0]!]!)).toBe(3);
    expect(blockLimit(g, g.cards[d[3]!]!)).toBe(Infinity);
    expect(blockLimit(g, g.cards[d[4]!]!)).toBe(3);
    const equipe = act(g, "p2", { type: "attach", cardId: d[5]!, targetId: d[4]! });
    expect(blockLimit(equipe, equipe.cards[d[4]!]!)).toBe(4);
  });

  it("la vue annonce la limite, bornée au nombre d'attaquants (lisible en JSON)", () => {
    const { g, d } = combat([crea("A", 1, 1), crea("B", 1, 1)], [crea("Palace Guard", 1, 4, { oracleText: ANY }), crea("Garde", 1, 1)]);
    const vue = JSON.parse(JSON.stringify(viewFor(g, "p2"))) as ReturnType<typeof viewFor>;
    const carte = (id: string) => vue.players.p2!.zones.battlefield.find((c) => c.instanceId === id) as { blockLimit?: number };
    expect(carte(d[0]!).blockLimit).toBe(2);
    expect(carte(d[1]!).blockLimit).toBeUndefined();
  });

  it("509.1c : deux Lure, la créature qui peut bloquer les deux doit bloquer les deux", () => {
    const lure = { oracleText: "All creatures able to block this creature do so." };
    const { g, a, d } = combat([crea("Lure 1", 1, 1, lure), crea("Lure 2", 1, 1, lure)], [crea("Palace Guard", 1, 4, { oracleText: ANY })]);
    expect(refuse(g, "p2", bloquer(d[0]!, a[0]!))).toMatch(/doit bloquer/);
    expect(act(g, "p2", bloquer(d[0]!, a[0]!, a[1]!)).combat!.blocked).toHaveLength(2);
    // Une créature ordinaire n'en bloque qu'un : aucune exigence de plus n'est possible.
    const simple = combat([crea("Lure 1", 1, 1, lure), crea("Lure 2", 1, 1, lure)], [crea("Garde", 1, 4)]);
    expect(act(simple.g, "p2", bloquer(simple.d[0]!, simple.a[1]!)).combat!.blocked).toEqual([simple.a[1]]);
  });
});

describe("Déclencheurs (509.3)", () => {
  it("« blocks » une fois ; « blocks a creature » une fois par attaquant ; « blocks two or more creatures » ; « for each creature it's blocking »", () => {
    const gardien = crea("Guardian of the Gateless", 3, 3, { oracleText: "Flying\nThis creature can block any number of creatures.\nWhenever this creature blocks, it gets +1/+1 until end of turn for each creature it's blocking." });
    let { g, a, d } = combat([crea("A", 1, 1), crea("B", 1, 1)], [gardien]);
    g = act(g, "p2", bloquer(d[0]!, ...a));
    expect(g.stack).toHaveLength(1);
    g = passer(g);
    expect(g.cards[d[0]!]!.ptBoost).toEqual({ power: 2, toughness: 2 });

    const geant = crea("Lairwatch Giant", 5, 3, { oracleText: `${EXTRA}\nWhenever this creature blocks two or more creatures, it gains first strike until end of turn.` });
    const l = combat([crea("A", 1, 1), crea("B", 1, 1)], [geant]);
    expect(act(l.g, "p2", bloquer(l.d[0]!, l.a[0]!)).stack).toHaveLength(0);
    expect(act(l.g, "p2", bloquer(l.d[0]!, ...l.a)).stack).toHaveLength(1);
  });

  it("Wall of Frost et « any number » : chaque attaquant bloqué reste engagé, pas seulement le premier", () => {
    const mur = crea("Wall of Frost", 0, 7, { oracleText: `${ANY}\nWhenever this creature blocks a creature, that creature doesn't untap during its controller's next untap step.` });
    let { g, a, d } = combat([crea("A", 1, 1), crea("B", 1, 1)], [mur]);
    g = act(g, "p2", bloquer(d[0]!, ...a));
    g = passer(keepTriggerOrder(g));
    const marques = a.map((id) => Object.keys(g.cards[id]!).filter((k) => /untap/i.test(k)));
    expect(marques[0]!.length).toBeGreaterThan(0);
    expect(marques[1]).toEqual(marques[0]);
  });
});

describe("Blessures (510.1d)", () => {
  function auxBlessures(att: CardData[], garde: CardData) {
    let { g, a, d } = combat(att, [garde]);
    g = act(g, "p2", bloquer(d[0]!, ...a));
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    return { g, a, d };
  }

  it("le contrôleur du bloqueur répartit librement entre les attaquants bloqués", () => {
    let { g, a, d } = auxBlessures([crea("A", 1, 3), crea("B", 1, 3)], crea("Two-Headed Giant", 4, 4, { oracleText: EXTRA }));
    const b = d[0]!;
    expect(g.combat!.damagePending).toEqual([b]);
    expect(g.combat!.damageSplit![b]).toEqual({ blockers: { [a[0]!]: 3, [a[1]!]: 1 }, defender: 0 });
    expect(refuse(g, "p1", { type: "nextStep", to: "main2" })).toMatch(/répartition/);
    expect(refuse(g, "p1", { type: "assignCombatDamage", attackerId: b, blockers: { [a[0]!]: 4 } })).toMatch(/contrôleur de ce bloqueur/);
    expect(refuse(g, "p2", { type: "assignCombatDamage", attackerId: b, blockers: { [a[0]!]: 1 } })).toMatch(/exactement 4/);
    expect(refuse(g, "p2", { type: "assignCombatDamage", attackerId: b, blockers: { [a[0]!]: 2 }, defender: 2 })).toMatch(/bloque/);
    g = act(g, "p2", { type: "assignCombatDamage", attackerId: b, blockers: { [a[0]!]: 1, [a[1]!]: 3 } });
    expect(g.cards[a[0]!]!.damage).toBe(1);
    expect(g.cards[a[1]!]!.zone).toBe("graveyard");
    // Les deux attaquants l'ont blessée, aucun n'a blessé le joueur.
    expect(g.cards[b]!.damage).toBe(2);
    expect(g.players.p2!.life).toBe(40);
  });

  it("702.19b : le piétinement compte les blessures assignées par l'autre attaquant au même bloqueur (exemple officiel)", () => {
    // Un 2/2 bloque un 1/1 et un 3/3 avec le piétinement : 1 et 1 au bloqueur, 2 au joueur.
    let { g, a, d } = auxBlessures([crea("A", 1, 1), crea("B", 3, 3, { keywords: ["Trample"], oracleText: "Trample" })], crea("Garde", 2, 2, { oracleText: EXTRA }));
    expect(g.combat!.damagePending).toEqual([a[1]]);
    expect(g.combat!.damageSplit![a[1]!]).toEqual({ blockers: { [d[0]!]: 1 }, defender: 2 });
    g = act(g, "p1", { type: "assignCombatDamage", attackerId: a[1]!, blockers: { [d[0]!]: 1 }, defender: 2 });
    // Puis le défenseur répartit celles de son bloqueur (510.1 : le joueur actif d'abord).
    expect(g.combat!.damagePending).toEqual([d[0]]);
    g = act(g, "p2", { type: "assignCombatDamage", attackerId: d[0]!, blockers: { [a[0]!]: 1, [a[1]!]: 1 } });
    expect(g.players.p2!.life).toBe(38);
    expect(g.cards[d[0]!]!.zone).toBe("graveyard");
    expect(g.cards[a[0]!]!.zone).toBe("graveyard");
  });

  it("deux piétineurs contre le même bloqueur : la seconde répartition compte la première", () => {
    const t = { keywords: ["Trample"], oracleText: "Trample" };
    let { g, a, d } = auxBlessures([crea("A", 3, 3, t), crea("B", 3, 3, t)], crea("Garde", 0, 2, { oracleText: EXTRA }));
    expect(g.combat!.damagePending).toEqual(a);
    g = act(g, "p1", { type: "assignCombatDamage", attackerId: a[0]!, blockers: { [d[0]!]: 2 }, defender: 1 });
    expect(g.combat!.damageSplit![a[1]!]).toEqual({ blockers: { [d[0]!]: 0 }, defender: 3 });
    g = act(g, "p1", { type: "assignCombatDamage", attackerId: a[1]!, blockers: { [d[0]!]: 0 }, defender: 3 });
    expect(g.players.p2!.life).toBe(36);
  });

  it("initiative : l'attaquant tué au premier passage ne reçoit ni n'inflige plus rien", () => {
    let { g, a, d } = auxBlessures([crea("A", 5, 1), crea("B", 1, 9)], crea("Garde", 2, 4, { oracleText: EXTRA, keywords: ["Double strike"] }));
    g = act(g, "p2", { type: "assignCombatDamage", attackerId: d[0]!, blockers: { [a[0]!]: 1, [a[1]!]: 1 } });
    expect(g.cards[a[0]!]!.zone).toBe("graveyard");
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(g.cards[d[0]!]!.damage).toBe(1);
    expect(g.cards[a[1]!]!.damage).toBe(3);
  });

  it("chrono et bot : la répartition proposée est validée pour le défenseur, l'attaquant attend", () => {
    const { g, d } = auxBlessures([crea("A", 1, 3), crea("B", 1, 3)], crea("Two-Headed Giant", 4, 4, { oracleText: EXTRA }));
    expect(timeoutAction(g, "p1")).toBeNull();
    expect(timeoutAction(g, "p2")).toMatchObject({ type: "assignCombatDamage", attackerId: d[0] });
    expect(chooseBotAction(g, "p1")).toBeNull();
    const coup = chooseBotAction(g, "p2")!;
    expect(coup).toMatchObject({ type: "assignCombatDamage", attackerId: d[0] });
    expect(act(g, "p2", coup).combat!.damagePending).toBeUndefined();
  });
});

describe("Bot", () => {
  it("bloque deux attaquants avec la même créature quand elle survit aux deux", () => {
    const { g, a, d } = combat([crea("A", 1, 1), crea("B", 1, 1), crea("C", 1, 1)], [crea("Two-Headed Giant", 4, 4, { oracleText: EXTRA })]);
    const coup = chooseBotAction(g, "p2")!;
    expect(coup).toEqual(bloquer(d[0]!, a[0]!, a[1]!));
    act(g, "p2", coup);
  });
});
