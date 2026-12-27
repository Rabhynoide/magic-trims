import { describe, expect, it } from "vitest";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { stateOf } from "../src/statics.js";
import type { Target } from "../src/effects-types.js";
import type { CardData, GameState } from "../src/types.js";
import { act, attackWith, mana, put, settle, toMain } from "./ahoy-aide.js";
import { advanceUntil, fakeCard, newTestGame } from "./helpers.js";
import lot from "./lots/blocage-1.json" with { type: "json" };

// « Blocks / becomes blocked » : bloqueurs de la source, l'autre créature d'un déclencheur, fin du combat, « becomes blocked » (509.1h, 509.3).

/** La carte du lot, Oracle exact. */
const vraie = (name: string): CardData => {
  const c = (lot as unknown as { cartes: { carte: CardData }[] }).cartes.find((x) => x.carte.name === name)?.carte;
  if (!c) throw new Error(`Carte absente du lot : ${name}`);
  return c;
};
const creature = (name: string, power = 2, toughness = 2, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: String(power), toughness: String(toughness), ...extra });
const zone = (g: GameState, id: string) => g.cards[id]!.zone;

/** p1 attaque p2 avec `attaquants`, p2 bloque le premier avec tous ses `bloqueurs` ; `autres` : permanents de p1 mis en jeu avant. */
function combat(attaquants: CardData[], bloqueurs: CardData[], options: { autres?: [string, CardData][]; attacher?: [number, number][]; mains?: [string, CardData][] } = {}) {
  let g = toMain(newTestGame(2));
  const mettre = (joueur: string, cartes: CardData[]) => cartes.map((c) => {
    let id: string;
    [g, id] = put(g, joueur, c);
    return id;
  });
  const a = mettre("p1", attaquants);
  const b = mettre("p2", bloqueurs);
  const autres = (options.autres ?? []).map(([joueur, c]) => mettre(joueur, [c])[0]!);
  g = settle(g);
  for (const [quoi, sur] of options.attacher ?? []) g = act(g, "p1", { type: "attach", cardId: autres[quoi]!, targetId: [...a, ...b][sur]! });
  const mains = (options.mains ?? []).map(([joueur, c]) => {
    const id = g.players[joueur]!.zones.hand.at(-1)!;
    g = structuredClone(g);
    g.cardData[g.cards[id]!.cardId] = { ...c, id: g.cards[id]!.cardId };
    return id;
  });
  g = attackWith(g, "p1", a, "p2");
  g = settle(g);
  g = act(g, "p1", { type: "nextStep", to: "main2" });
  expect(g.turn.step).toBe("declareBlockers");
  g = act(g, "p2", { type: "declareBlockers", blocks: b.map((cardId) => ({ cardId, attackerId: a[0]! })) });
  return { g, a, b, autres, mains };
}
const jusqua = (g: GameState, step: string) => settle(advanceUntil(g, (s) => s.turn.step === step, 40));
const viser = (id: string): Target[] => [{ kind: "card", id }];

describe("les bloqueurs de la créature", () => {
  it("Battle-Scarred Goblin : 1 blessure à chacun de ses bloqueurs, pas aux autres créatures", () => {
    const c = combat([vraie("Battle-Scarred Goblin")], [creature("B1", 1, 1), creature("B2", 2, 3)], { autres: [["p2", creature("Témoin", 1, 1)]] });
    const g = settle(c.g);
    expect(zone(g, c.b[0]!)).toBe("graveyard");
    expect(g.cards[c.b[1]!]!.damage).toBe(1);
    expect(zone(g, c.autres[0]!)).toBe("battlefield");
  });

  it("Abu Ja'far : à sa mort, la créature qu'il bloquait est détruite (608.2h)", () => {
    const c = combat([creature("Attaquant", 3, 9)], [vraie("Abu Ja'far")]);
    const g = settle(advanceUntil(settle(c.g), (s) => zone(s, c.b[0]!) === "graveyard"));
    expect(zone(g, c.a[0]!)).toBe("graveyard");
  });

  it("Tinder Wall : sacrifié en coût, il vise encore la créature qu'il bloquait", () => {
    const c = combat([creature("Attaquant", 2, 2)], [vraie("Tinder Wall")]);
    let g = mana(settle(c.g), "p2", "R");
    while (g.priority && g.priority.playerId !== "p2") g = act(g, g.priority.playerId, { type: "passPriority" });
    const index = 1;
    g = settle(act(g, "p2", { type: "activateAbility", cardId: c.b[0]!, index, targets: viser(c.a[0]!) }));
    expect(zone(g, c.b[0]!)).toBe("graveyard");
    expect(zone(g, c.a[0]!)).toBe("graveyard");
  });

  it("Trial : les bloqueurs de la créature ciblée retournent en main", () => {
    const c = combat([creature("Attaquant", 2, 2)], [creature("B1"), creature("B2")], { mains: [["p1", { ...vraie("Trial // Error") }]] });
    let g = mana(settle(c.g), "p1", "WU");
    g = settle(act(g, "p1", { type: "castSpell", cardId: c.mains[0]!, face: 0, targets: viser(c.a[0]!) }));
    expect(c.b.map((id) => zone(g, id))).toEqual(["hand", "hand"]);
    expect(zone(g, c.a[0]!)).toBe("battlefield");
  });
});

describe("l'autre créature de l'événement", () => {
  it("Dead-Iron Sledge : la créature équipée et l'autre créature sont détruites, pas l'équipement", () => {
    const c = combat([creature("Porteur", 2, 9)], [creature("B", 2, 9)], { autres: [["p1", vraie("Dead-Iron Sledge")]], attacher: [[0, 0]] });
    const g = settle(c.g);
    expect([zone(g, c.a[0]!), zone(g, c.b[0]!), zone(g, c.autres[0]!)]).toEqual(["graveyard", "graveyard", "battlefield"]);
  });

  it("Barrow-Blade : l'autre créature perd ses capacités, pas le porteur", () => {
    const vol = { oracleText: "First strike", keywords: ["First strike"] };
    const c = combat([creature("Porteur", 2, 9, vol)], [creature("B", 2, 9, vol)], { autres: [["p1", vraie("Barrow-Blade")]], attacher: [[0, 0]] });
    const g = settle(c.g);
    expect(hasKeyword(g, g.cards[c.a[0]!]!, "First strike")).toBe(true);
    expect(hasKeyword(g, g.cards[c.b[0]!]!, "First strike")).toBe(false);
  });

  it("Aisling Leprechaun : la créature devient verte pour toujours", () => {
    const c = combat([vraie("Aisling Leprechaun")], [creature("B", 0, 3, { colors: ["W"] })]);
    const g = jusqua(settle(c.g), "main2");
    expect(stateOf(g, g.cards[c.b[0]!]!).colors).toEqual(["G"]);
  });

  it("Grasping Giant : la créature revient quand le géant quitte le champ de bataille", () => {
    const c = combat([vraie("Grasping Giant")], [creature("B")]);
    let g = settle(c.g);
    expect(zone(g, c.b[0]!)).toBe("exile");
    g = settle(act(g, "p1", { type: "moveCard", cardId: c.a[0]!, to: "graveyard", force: true }));
    expect(g.players.p2!.zones.battlefield.some((id) => g.cardData[g.cards[id]!.cardId]!.name === "B")).toBe(true);
  });
});

describe("à la fin du combat", () => {
  it("Tolarian Entrancer : prend le contrôle du bloqueur à la fin du combat, même s'il est mort", () => {
    const c = combat([vraie("Tolarian Entrancer")], [creature("B")]);
    let g = settle(c.g);
    expect(g.cards[c.b[0]!]!.controllerId).toBe("p2");
    g = jusqua(g, "main2");
    expect(zone(g, c.a[0]!)).toBe("graveyard");
    expect(g.cards[c.b[0]!]!.controllerId).toBe("p1");
  });

  it("Sawtooth Ogre : 1 blessure au bloqueur à la fin du combat", () => {
    const c = combat([vraie("Sawtooth Ogre")], [creature("B", 0, 4)]);
    expect(zone(jusqua(settle(c.g), "main2"), c.b[0]!)).toBe("graveyard");
  });

  it("Corrosive Ooze : l'équipement de la créature est détruit à la fin du combat", () => {
    const c = combat([creature("Porteur", 1, 9)], [vraie("Corrosive Ooze")], { autres: [["p1", fakeCard("Épée", { typeLine: "Artifact — Equipment", oracleText: "Equip {1}" })]], attacher: [[0, 0]] });
    let g = settle(c.g);
    expect(zone(g, c.autres[0]!)).toBe("battlefield");
    g = jusqua(g, "main2");
    expect(zone(g, c.autres[0]!)).toBe("graveyard");
    expect(zone(g, c.a[0]!)).toBe("battlefield");
  });

  it("Wall of Nets : exile l'attaquant bloqué, qui revient quand le mur part", () => {
    const c = combat([creature("Attaquant")], [vraie("Wall of Nets")]);
    let g = jusqua(settle(c.g), "main2");
    expect(zone(g, c.a[0]!)).toBe("exile");
    g = settle(act(g, "p2", { type: "moveCard", cardId: c.b[0]!, to: "graveyard", force: true }));
    expect(g.players.p1!.zones.battlefield.some((id) => g.cardData[g.cards[id]!.cardId]!.name === "Attaquant")).toBe(true);
  });

  it("The Wretched : contrôle des bloqueurs tant qu'on contrôle le démon", () => {
    const c = combat([vraie("The Wretched")], [creature("B", 1, 9)]);
    let g = jusqua(settle(c.g), "main2");
    expect(g.cards[c.b[0]!]!.controllerId).toBe("p1");
    g = settle(act(g, "p1", { type: "moveCard", cardId: c.a[0]!, to: "graveyard", force: true }));
    expect(g.cards[c.b[0]!]!.controllerId).toBe("p2");
  });

  it("Heat Stroke : détruit les créatures qui ont bloqué ou ont été bloquées, pas l'attaquant non bloqué", () => {
    const c = combat([creature("A1", 0, 9), creature("A2", 0, 9)], [creature("B", 0, 9)], { autres: [["p1", vraie("Heat Stroke")]] });
    const g = jusqua(settle(c.g), "main2");
    expect([c.a[0]!, c.a[1]!, c.b[0]!].map((id) => zone(g, id))).toEqual(["graveyard", "battlefield", "graveyard"]);
  });
});

describe("devient bloquée (509.1h)", () => {
  it("Curtain of Light : la créature non bloquée ne blesse plus le joueur et déclenche « becomes blocked »", () => {
    const c = combat([creature("A1", 1, 9), creature("A2", 3, 3, { oracleText: "Whenever this creature becomes blocked, you gain 3 life." })], [creature("B", 0, 9)], { mains: [["p2", vraie("Curtain of Light")]] });
    let g = mana(settle(c.g), "p2", "WW");
    const vie = g.players.p2!.life;
    const vieAttaquant = g.players.p1!.life;
    while (g.priority && g.priority.playerId !== "p2") g = act(g, g.priority.playerId, { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: c.mains[0]!, targets: viser(c.a[1]!) });
    g = jusqua(settle(g), "main2");
    expect(g.players.p2!.life).toBe(vie);
    expect(g.players.p1!.life).toBe(vieAttaquant + 3);
  });
});

describe("la source", () => {
  it("Duskworker : bouclier de régénération sur lui, pas sur le bloqueur", () => {
    const c = combat([vraie("Duskworker")], [creature("B", 5, 9)]);
    const g = settle(c.g);
    expect(!!g.cards[c.a[0]!]!.regenerationShield).toBe(true);
    expect(!!g.cards[c.b[0]!]!.regenerationShield).toBe(false);
  });

  it("Elder Land Wurm : perd défenseur pour toujours", () => {
    const c = combat([creature("A", 0, 9)], [vraie("Elder Land Wurm")]);
    const g = jusqua(settle(c.g), "main2");
    expect(hasKeyword(g, g.cards[c.b[0]!]!, "Defender")).toBe(false);
    expect(hasKeyword(g, g.cards[c.b[0]!]!, "Trample")).toBe(true);
  });

  it("Shield Sphere : un marqueur -0/-1 par blocage", () => {
    const c = combat([creature("A", 0, 9)], [vraie("Shield Sphere")]);
    const g = settle(c.g);
    expect(creatureStats(g, g.cards[c.b[0]!]!)).toMatchObject({ power: 0, toughness: 5 });
  });

  it("Fyndhorn Druid : gagne 4 points de vie seulement s'il a été bloqué", () => {
    const bloque = combat([vraie("Fyndhorn Druid")], [creature("B", 5, 9)]);
    let g = settle(bloque.g);
    const vie = g.players.p1!.life;
    g = jusqua(g, "main2");
    expect(g.players.p1!.life).toBe(vie + 4);
    let [h, id] = put(toMain(newTestGame(2)), "p1", vraie("Fyndhorn Druid"));
    h = settle(act(h, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true }));
    expect(h.players.p1!.life).toBe(newTestGame(2).players.p1!.life);
  });

  it("Guildsworn Prowler : pioche s'il meurt en attaquant, pas s'il meurt en bloquant", () => {
    const attaque = combat([vraie("Guildsworn Prowler")], [creature("B", 5, 1)]);
    let g = settle(attaque.g);
    const main1 = g.players.p1!.zones.hand.length;
    g = jusqua(g, "main2");
    expect(g.players.p1!.zones.hand.length).toBe(main1 + 1);
    const defense = combat([creature("A", 5, 1)], [vraie("Guildsworn Prowler")]);
    g = settle(defense.g);
    const main2 = g.players.p2!.zones.hand.length;
    g = jusqua(g, "main2");
    expect(zone(g, defense.b[0]!)).toBe("graveyard");
    expect(g.players.p2!.zones.hand.length).toBe(main2);
  });
});

describe("la créature de l'événement, pas la source", () => {
  const angelique = fakeCard("Angelic Exaltation", { typeLine: "Enchantment", oracleText: "Whenever a creature you control attacks alone, it gets +X/+X until end of turn, where X is the number of creatures you control." });
  it("Angelic Exaltation : le bonus va à la créature qui attaque seule", () => {
    const c = combat([creature("A", 2, 2)], [creature("B", 0, 9)], { autres: [["p1", angelique], ["p1", creature("Autre")]] });
    expect(creatureStats(c.g, c.g.cards[c.a[0]!]!)).toMatchObject({ power: 4, toughness: 4 });
  });

  it("Berserk Murlodont : la bête bloquée grandit selon ses propres bloqueurs", () => {
    const murlodont = fakeCard("Berserk Murlodont", { typeLine: "Creature — Beast", power: "3", toughness: "3", oracleText: "Whenever a Beast becomes blocked, it gets +1/+1 until end of turn for each creature blocking it." });
    const c = combat([creature("Bête", 2, 2, { typeLine: "Creature — Beast" })], [creature("B1"), creature("B2")], { autres: [["p1", murlodont]] });
    const g = settle(c.g);
    expect(creatureStats(g, g.cards[c.a[0]!]!)).toMatchObject({ power: 4, toughness: 4 });
    expect(creatureStats(g, g.cards[c.autres[0]!]!)).toMatchObject({ power: 3, toughness: 3 });
  });

  it("Righteous Indignation : seul le bloqueur d'une créature noire ou rouge grandit", () => {
    const c = combat([creature("Rouge", 1, 9, { colors: ["R"] })], [creature("B")], { autres: [["p2", vraie("Righteous Indignation")]] });
    let g = settle(c.g);
    expect(creatureStats(g, g.cards[c.b[0]!]!)).toMatchObject({ power: 3, toughness: 3 });
    const v = combat([creature("Vert", 1, 9, { colors: ["G"] })], [creature("B")], { autres: [["p2", vraie("Righteous Indignation")]] });
    g = settle(v.g);
    expect(creatureStats(g, g.cards[v.b[0]!]!)).toMatchObject({ power: 2, toughness: 2 });
  });
});
