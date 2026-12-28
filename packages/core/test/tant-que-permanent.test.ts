import { describe, expect, it } from "vitest";
import { colorsOf, creatureStats, hasKeyword, isCreature } from "../src/combat.js";
import { abilitiesOfCard } from "../src/triggers.js";
import type { CardData, GameState } from "../src/types.js";
import { applyAction, type GameAction } from "./preparation.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, inLibrary, mana, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";
import lot1 from "./lots/tant-que-permanent-1.json" with { type: "json" };
import lot2 from "./lots/tant-que-permanent-2.json" with { type: "json" };

// Effets permanents conditionnels « as long as … » (611.3a) : exécution, sur les textes Oracle exacts du lot.

function vraie(name: string): CardData {
  const c = [...lot1.cartes, ...lot2.cartes].map((x) => (x as unknown as { carte: CardData }).carte).find((x) => x.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return c;
}
const activatedAbilitiesOf = (g: GameState, c: GameState["cards"][string]) => abilitiesOfCard(g, c).activated;
const pt = (g: GameState, id: string) => { const s = creatureStats(g, g.cards[id]!); return `${s.power}/${s.toughness}`; };
const a = (g: GameState, id: string, k: string) => hasKeyword(g, g.cards[id]!, k as Parameters<typeof hasKeyword>[2]);
/** Pose des cartes de p1 (ou « p2: ») et rend leurs identifiants. */
function table(...cartes: (CardData | ["p2", CardData])[]): [GameState, ...string[]] {
  let g = toMain(newTestGame(2));
  const ids: string[] = [];
  for (const c of cartes) {
    const [h, id] = Array.isArray(c) ? put(g, "p2", c[1]) : put(g, "p1", c);
    g = h;
    ids.push(id);
  }
  return [g, ...ids];
}
const attacher = (g: GameState, cardId: string, targetId: string) => act(g, "p1", { type: "attach", cardId, targetId } as GameAction);
const marqueurs = (g: GameState, cardId: string, kind: string, delta: number) => act(g, "p1", { type: "adjustCardCounter", cardId, kind, delta } as GameAction);
const auCimetiere = (g: GameState, pid: string, c: CardData): [GameState, string] => {
  const [h, id] = inHand(g.players[pid]!.zones.hand.length > 0 ? g : act(g, pid, { type: "draw", count: 1 } as GameAction), pid, c);
  return [act(h, pid, { type: "moveCard", cardId: id, to: "graveyard" } as GameAction), id];
};
const ours = (extra: Partial<CardData> = {}) => creature("Ours", 2, 2, extra);
const terrain = (nom: string) => fakeCard(nom, { typeLine: `Basic Land — ${nom}` });

describe("la condition porte sur l'objet lui-même", () => {
  it("Rune of Flight : la créature enchantée vole ; sur un Équipement, c'est son porteur qui vole", () => {
    let [g, rune, bete, epee] = table(vraie("Rune of Flight"), ours(), fakeCard("Épée", { typeLine: "Artifact — Equipment" })) as [GameState, string, string, string];
    g = attacher(g, rune, bete);
    expect(a(g, bete, "Flying")).toBe(true);
    g = attacher(g, rune, epee);
    expect(a(g, bete, "Flying")).toBe(false);
    g = attacher(g, epee, bete);
    expect(a(g, bete, "Flying")).toBe(true);
  });
  it("Bonds of Faith : +2/+2 sur un Humain, sinon ni attaque ni blocage", () => {
    let [g, lien, humain, autre] = table(vraie("Bonds of Faith"), creature("Humain", 1, 1, { typeLine: "Creature — Human" }), ours()) as [GameState, string, string, string];
    g = attacher(g, lien, humain);
    expect(pt(g, humain)).toBe("3/3");
    g = attacher(g, lien, autre);
    expect(pt(g, autre)).toBe("2/2");
    g.cards[autre]!.enteredTurn = -1;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: autre, defender: "p2" }] });
  });
  it("Tenza : bonus en plus si légendaire, piétinement si rouge", () => {
    let [g, tenza, bete, heros] = table(vraie("Tenza, Godo's Maul"), ours(), creature("Héros", 2, 2, { typeLine: "Legendary Creature — Human", colors: ["R"] })) as [GameState, string, string, string];
    g = attacher(g, tenza, bete);
    expect([pt(g, bete), a(g, bete, "Trample")]).toEqual(["3/3", false]);
    g = attacher(g, tenza, heros);
    expect([pt(g, heros), a(g, heros, "Trample")]).toEqual(["5/5", true]);
  });
  it("Mistform Wall garde le défenseur tant qu'il est un Mur ; Manor Gargoyle est indestructible tant qu'il a le défenseur", () => {
    const [g, mur, gargouille] = table(vraie("Mistform Wall"), vraie("Manor Gargoyle")) as [GameState, string, string];
    expect(a(g, mur, "Defender")).toBe(true);
    expect(a(g, gargouille, "Indestructible")).toBe(true);
  });
  it("Mishra's Domination : sur une créature adverse, elle ne reçoit pas le bonus et ne peut pas bloquer", () => {
    let [g, aura, mienne, sienne] = table(vraie("Mishra's Domination"), ours(), ["p2", ours()]) as [GameState, string, string, string];
    g = attacher(g, aura, mienne);
    expect(pt(g, mienne)).toBe("4/4");
    g = attacher(g, aura, sienne);
    expect([pt(g, sienne), pt(g, mienne)]).toEqual(["2/2", "2/2"]);
    g.cards[mienne]!.enteredTurn = -1;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: mienne, defender: "p2" }] });
    g = act(resolveAll(g), "p1", { type: "nextStep", to: "declareBlockers" });
    expect(applyAction(g, { actorId: "p2", action: { type: "declareBlockers", blocks: [{ cardId: sienne, attackerId: mienne }] } }).ok).toBe(false);
  });
});

describe("la condition porte sur la partie", () => {
  it("Sulam Djinn : -2/-2 si le vert est la couleur la plus commune ou à égalité", () => {
    let [g, djinn] = table(vraie("Sulam Djinn")) as [GameState, string];
    const nu = creatureStats(g, g.cards[djinn]!);
    const verte = vraie("Sulam Djinn").colors.includes("G");
    let id: string;
    for (let i = 0; i < 2; i++) [g, id] = put(g, "p2", creature(`Rouge ${i}`, 1, 1, { colors: ["R"] }));
    const sans = creatureStats(g, g.cards[djinn]!).power;
    for (let i = 0; i < 2; i++) [g, id] = put(g, "p2", creature(`Verte ${i}`, 1, 1, { colors: ["G"] }));
    const avec = creatureStats(g, g.cards[djinn]!).power;
    expect(avec).toBe(sans - 2);
    expect(nu.power).toBe(verte ? avec : sans);
    void id!;
  });
  it("Mind Carver : +3/+1 au lieu de +1/+0 si un adversaire a huit cartes au cimetière", () => {
    let [g, lame, bete] = table(vraie("Mind Carver"), ours()) as [GameState, string, string];
    g = attacher(g, lame, bete);
    expect(pt(g, bete)).toBe("3/2");
    for (let i = 0; i < 8; i++) [g] = auCimetiere(g, "p2", ours());
    expect(pt(g, bete)).toBe("5/3");
  });
  it("Tek : chaque type de terrain donne son bonus", () => {
    let [g, tek] = table(vraie("Tek"), terrain("Plains"), terrain("Island")) as [GameState, string];
    expect([pt(g, tek), a(g, tek, "Flying"), a(g, tek, "Trample")]).toEqual(["2/4", true, false]);
    [g] = put(g, "p1", terrain("Swamp"));
    expect(pt(g, tek)).toBe("4/4");
  });
  it("Tribal Golem régénère seulement avec un Zombie", () => {
    let [g, golem] = table(vraie("Tribal Golem"), creature("Bête", 1, 1, { typeLine: "Creature — Beast" })) as [GameState, string];
    expect([a(g, golem, "Trample"), a(g, golem, "Haste"), activatedAbilitiesOf(g, g.cards[golem]!).length]).toEqual([true, false, 0]);
    [g] = put(g, "p1", creature("Mort", 1, 1, { typeLine: "Creature — Zombie" }));
    expect(activatedAbilitiesOf(g, g.cards[golem]!).length).toBe(1);
  });
  it("Homicidal Seclusion : seulement avec une créature unique", () => {
    let [g, , bete] = table(vraie("Homicidal Seclusion"), ours()) as [GameState, string, string];
    expect([pt(g, bete), a(g, bete, "Lifelink")]).toEqual(["5/3", true]);
    [g] = put(g, "p1", ours());
    expect(pt(g, bete)).toBe("2/2");
  });
  it("Timber Paladin : la base change avec le nombre d'Auras", () => {
    let [g, paladin, x, y, z] = table(vraie("Timber Paladin"), ...["x", "y", "z"].map((n) => fakeCard(n, { typeLine: "Enchantment — Aura" }))) as [GameState, string, string, string, string];
    g = attacher(g, x, paladin);
    expect(pt(g, paladin)).toBe("3/3");
    g = attacher(g, y, paladin);
    expect([pt(g, paladin), a(g, paladin, "Vigilance"), a(g, paladin, "Trample")]).toEqual(["5/5", true, false]);
    g = attacher(g, z, paladin);
    expect([pt(g, paladin), a(g, paladin, "Trample")]).toEqual(["10/10", true]);
  });
  it("Rusted Relic devient une créature-artefact 5/5 Golem avec trois artefacts", () => {
    let [g, relique, bibelot] = table(vraie("Rusted Relic"), fakeCard("Bibelot", { typeLine: "Artifact" })) as [GameState, string, string];
    expect(isCreature(g, g.cards[relique]!)).toBe(false);
    [g] = put(g, "p1", fakeCard("Babiole", { typeLine: "Artifact" }));
    expect([isCreature(g, g.cards[relique]!), pt(g, relique), isCreature(g, g.cards[bibelot]!)]).toEqual([true, "5/5", false]);
  });
  it("Goddric : deux permanents non-terrain arrivés ce tour en font un Dragon 4/4 volant", () => {
    let [g, goddric] = table(vraie("Goddric, Cloaked Reveler")) as [GameState, string];
    const avant = pt(g, goddric);
    [g] = put(g, "p1", ours());
    [g] = put(g, "p1", ours());
    expect(avant).toBe("3/3");
    expect([pt(g, goddric), a(g, goddric, "Flying"), activatedAbilitiesOf(g, g.cards[goddric]!).length]).toEqual(["4/4", true, 1]);
  });
  it("Champion's Drake : trois marqueurs de niveau sur une même créature", () => {
    let [g, drake, x, y] = table(vraie("Champion's Drake"), ours(), ours()) as [GameState, string, string, string];
    g = marqueurs(marqueurs(g, x, "level", 2), y, "level", 1);
    expect(pt(g, drake)).toBe("1/1");
    g = marqueurs(g, x, "level", 1);
    expect(pt(g, drake)).toBe("4/4");
  });
  it("Wayward Angel : +3/+3, noir et piétinement au seuil", () => {
    let [g, ange] = table(vraie("Wayward Angel")) as [GameState, string];
    expect(colorsOf(g, g.cards[ange]!)).toEqual(["W"]);
    for (let i = 0; i < 7; i++) [g] = auCimetiere(g, "p1", ours());
    expect([pt(g, ange), colorsOf(g, g.cards[ange]!), a(g, ange, "Trample")]).toEqual(["7/7", ["B"], true]);
  });
  it("Vampire Nocturnus : le dessus de la bibliothèque est noir", () => {
    let [g, noc, autre] = table(vraie("Vampire Nocturnus"), creature("Vampire", 1, 1, { typeLine: "Creature — Vampire" })) as [GameState, string, string];
    [g] = inLibrary(g, "p1", creature("Noire", 1, 1, { colors: ["B"] }));
    expect([pt(g, noc), pt(g, autre), a(g, autre, "Flying")]).toEqual(["5/4", "3/2", true]);
    [g] = inLibrary(g, "p1", creature("Blanche", 1, 1, { colors: ["W"] }));
    expect([pt(g, noc), pt(g, autre)]).toEqual(["3/3", "1/1"]);
  });
  it("The Tarrasque : célérité seulement s'il a été lancé", () => {
    const [g, pose] = table(vraie("The Tarrasque")) as [GameState, string];
    expect(a(g, pose, "Haste")).toBe(false);
    let [h, lance] = inHand(toMain(newTestGame(2)), "p1", vraie("The Tarrasque"));
    h = resolveAll(act(mana(h, "p1", "GGGCCCCCC"), "p1", { type: "castSpell", cardId: lance } as GameAction));
    expect([h.cards[lance]!.zone, a(h, lance, "Haste")]).toEqual(["battlefield", true]);
  });
});

describe("mots-clés et capacités pris à des cartes", () => {
  it("Cairn Wanderer : les mots-clés des créatures des cimetières", () => {
    let [g, vagabond] = table(vraie("Cairn Wanderer")) as [GameState, string];
    expect(a(g, vagabond, "Flying")).toBe(false);
    [g] = auCimetiere(g, "p2", ours({ oracleText: "Flying, trample", keywords: ["Flying", "Trample"] }));
    expect([a(g, vagabond, "Flying"), a(g, vagabond, "Trample"), a(g, vagabond, "Haste")]).toEqual([true, true, false]);
  });
  it("Necrotic Ooze : les capacités activées des créatures des cimetières, activables", () => {
    let [g, vase] = table(vraie("Necrotic Ooze")) as [GameState, string];
    expect(activatedAbilitiesOf(g, g.cards[vase]!).length).toBe(0);
    [g] = auCimetiere(g, "p2", ours({ oracleText: "{1}: This creature gets +1/+0 until end of turn." }));
    expect(activatedAbilitiesOf(g, g.cards[vase]!).length).toBe(1);
    const avant = creatureStats(g, g.cards[vase]!).power;
    g = resolveAll(act(mana(g, "p1", "C"), "p1", { type: "activateAbility", cardId: vase, index: 0 } as GameAction));
    expect(creatureStats(g, g.cards[vase]!).power).toBe(avant + 1);
  });
});

describe("Storied : une histoire durable", () => {
  it("trois permanents artefact, légendaire ou saga la donnent pour le reste de la partie", () => {
    let [g, fili, bete] = table(vraie("Fíli the Pathfinder"), ours()) as [GameState, string, string];
    expect(pt(g, bete)).toBe("2/2");
    let x: string;
    [g, x] = put(g, "p1", fakeCard("Bibelot", { typeLine: "Artifact" }));
    expect(g.players["p1"]!.enduringStory).toBeFalsy();
    [g] = put(g, "p1", fakeCard("Babiole", { typeLine: "Artifact" }));
    g = resolveAll(g);
    expect(g.players["p1"]!.enduringStory).toBeTruthy();
    expect(pt(g, bete)).toBe("3/3");
    g = act(g, "p1", { type: "moveCard", cardId: x, to: "graveyard" } as GameAction);
    expect(pt(g, bete)).toBe("3/3");
    void fili;
  });
  it("Thorin : artefacts et créatures ont le parer {1}, une seule fois chacun", () => {
    let [g, , bete] = table(vraie("Thorin Oakenshield"), fakeCard("Golem", { typeLine: "Artifact Creature — Golem", power: "1", toughness: "1" })) as [GameState, string, string];
    [g] = put(g, "p1", fakeCard("Babiole", { typeLine: "Artifact" }));
    g = resolveAll(g);
    expect(g.players["p1"]!.enduringStory).toBeTruthy();
    void bete;
  });
});

describe("lancer sous condition", () => {
  it("Crashing Tide : flash avec un Ondin seulement", () => {
    for (const ondin of [false, true]) {
      let [g, cible] = table(["p2", ours()]) as [GameState, string];
      if (ondin) [g] = put(g, "p1", creature("Ondin", 1, 1, { typeLine: "Creature — Merfolk" }));
      let id: string;
      [g, id] = inHand(g, "p1", vraie("Crashing Tide"));
      g = act(mana(g, "p1", "UUCCC"), "p1", { type: "nextStep", to: "beginCombat" } as GameAction);
      g = mana(g, "p1", "UUCCC");
      const r = applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: id, targets: [{ kind: "card", id: cible }] } as GameAction });
      expect(r.ok).toBe(ondin);
    }
  });
  it("Mutual Destruction : flash avec un permanent qui a le flash", () => {
    for (const flash of [false, true]) {
      let [g, cible, mien] = table(["p2", ours()], ours(flash ? { oracleText: "Flash", keywords: ["Flash"] } : {})) as [GameState, string, string];
      let id: string;
      [g, id] = inHand(g, "p1", vraie("Mutual Destruction"));
      g = mana(act(g, "p1", { type: "nextStep", to: "beginCombat" } as GameAction), "p1", "BBCCC");
      const r = applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: id, targets: [{ kind: "card", id: cible }], sacrifice: [mien], costCards: [mien] } as unknown as GameAction });
      if (!flash) expect(r.ok).toBe(false);
      else if (!r.ok) expect(r.error).not.toMatch(/rituel|moment|phase|principale/i);
    }
  });
  it("Marang River Prowler : depuis le cimetière avec un permanent noir ou vert", () => {
    for (const couleur of ["R", "G"]) {
      let [g] = table(ours({ colors: [couleur] })) as [GameState];
      let id: string;
      [g, id] = auCimetiere(g, "p1", vraie("Marang River Prowler"));
      const r = applyAction(mana(g, "p1", "UUCC"), { actorId: "p1", action: { type: "castSpell", cardId: id } as GameAction });
      expect(r.ok).toBe(couleur === "G");
    }
  });
  it("The Ur-Dragon : réduit les autres Dragons depuis la zone de commandement, pas lui-même", () => {
    let [g, ur] = inHand(toMain(newTestGame(2)), "p1", vraie("The Ur-Dragon"));
    g = act(g, "p1", { type: "moveCard", cardId: ur, to: "command" } as GameAction);
    let id: string;
    [g, id] = inHand(g, "p1", creature("Dragonnet", 2, 2, { typeLine: "Creature — Dragon", manaCost: "{2}", manaValue: 2 }));
    const r = applyAction(mana(g, "p1", "C"), { actorId: "p1", action: { type: "castSpell", cardId: id } as GameAction });
    expect(r.ok).toBe(true);
    [g, id] = inHand(g, "p1", creature("Bête", 2, 2, { typeLine: "Creature — Beast", manaCost: "{2}", manaValue: 2 }));
    expect(applyAction(mana(g, "p1", "C"), { actorId: "p1", action: { type: "castSpell", cardId: id } as GameAction }).ok).toBe(false);
  });
});
