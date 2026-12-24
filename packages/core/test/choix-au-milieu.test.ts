import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { cardName } from "../src/reducer.js";
import { viewFor } from "../src/view.js";
import type { CardData, GameState } from "../src/types.js";
import type { Target } from "../src/effects.js";
import { fakeCard, newTestGame } from "./helpers.js";
import oracle from "./choix-au-milieu-oracle.json" with { type: "json" };

// 608.2c, 608.2g : un choix au milieu du texte se fait après les effets qui le précèdent ; 603.3 et 704.3 : les capacités
// déclenchées et les actions d'état attendent la fin de la résolution (#231).

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function real(name: string): CardData {
  const c = (oracle as Partial<CardData>[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, c);
}
function donnees(g: GameState, playerId: string, card: CardData, n: number): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = donnees(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
/** Les cartes du dessus de la bibliothèque (les autres deviennent des rituels sans effet, introuvables pour une recherche de terrain). */
function library(g: GameState, playerId: string, cards: CardData[]): [GameState, string[]] {
  g = structuredClone(g);
  const ids = [...g.players[playerId]!.zones.library];
  ids.forEach((id, i) => (g.cardData[g.cards[id]!.cardId] = { ...(cards[i] ?? fakeCard("Rituel", { typeLine: "Sorcery" })), id: g.cards[id]!.cardId }));
  return [g, ids.slice(0, cards.length)];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}
const enPause = (g: GameState) => g.stack.find((id) => g.cards[id]!.cardChoice || (g.cards[id]!.scry && !g.cards[id]!.scry!.done));
/** Passe la priorité jusqu'à un choix, une cible à donner, un lancer ou une pile vide. */
function resolve(g: GameState): GameState {
  for (let i = 0; i < 60 && g.priority && g.stack.length > 0; i++) {
    if (enPause(g) || g.pendingCast || g.stack.some((id) => g.cards[id]!.ability?.needsTargets)) break;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
function cast(g: GameState, playerId: string, card: CardData, pool: string, targets: Target[] = [], n = 0): [GameState, string] {
  let id: string;
  [g, id] = donnees(g, playerId, card, n);
  g = act(mana(g, playerId, pool), playerId, { type: "castSpell", cardId: id, targets });
  return [resolve(g), id];
}
const choisir = (g: GameState, cardIds: string[]) => {
  const id = enPause(g)!;
  return resolve(act(g, g.cards[id]!.cardChoice!.playerId ?? g.cards[id]!.controllerId, { type: "chooseCards", cardId: id, cardIds }));
};
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const bete = (name: string, stats: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", ...stats });
const foret = fakeCard("Forest", { typeLine: "Basic Land — Forest" });

describe("Choix au milieu d'une résolution (608.2c)", () => {
  it("les cartes sont entièrement lues", () => {
    for (const c of oracle) expect(cardSupport(real(c.name)).level, c.name).toBe("full");
  });

  it("Rishkar's Expertise et Niv-Mizzet : les capacités de pioche attendent la fin de la résolution, au-dessus du sort lancé", () => {
    let g = toMain(newTestGame(2));
    let sort: string;
    [g] = put(g, "p1", real("Niv-Mizzet, Parun"));
    [g, sort] = donnees(g, "p1", fakeCard("Petit", { typeLine: "Creature — Bear", power: "1", toughness: "1", manaCost: "{1}", manaValue: 1 }), 1);
    [g] = cast(g, "p1", real("Rishkar's Expertise"), "GGGGGG");
    // Niv-Mizzet a fait piocher au lancement (un sort), sa capacité cible d'abord.
    for (let i = 0; i < 10 && !enPause(g); i++) {
      const attend = g.stack.find((id) => g.cards[id]!.ability?.needsTargets);
      g = attend ? resolve(act(g, "p1", { type: "chooseTargets", cardId: attend, targets: [{ kind: "player", id: "p2" }] })) : resolve(g);
    }
    const main = g.players.p1!.zones.hand.length;
    expect(g.stack.filter((id) => g.cards[id]!.ability)).toHaveLength(0);
    g = choisir(g, [sort]);
    g = act(g, "p1", { type: "castSpell", cardId: sort });
    expect(g.stack[0]).toBe(sort);
    expect(g.stack.slice(1).every((id) => !!g.cards[id]!.ability)).toBe(true);
    // Cinq cartes piochées (force de Niv-Mizzet) : cinq capacités.
    expect(g.stack).toHaveLength(6);
    expect(g.players.p1!.zones.hand).toHaveLength(main - 1);
    expect(g.declencheursEnAttente).toBeUndefined();
  });

  it("Field of Ruin : le terrain est détruit avant les recherches, qui ont lieu même ensuite sans cible", () => {
    let g = toMain(newTestGame(2));
    let ruine: string, vise: string, mien: string[], sien: string[];
    [g, ruine] = put(g, "p1", real("Field of Ruin"));
    [g, vise] = put(g, "p2", fakeCard("Tour", { typeLine: "Land" }));
    [g, mien] = library(g, "p1", [foret]);
    [g, sien] = library(g, "p2", [foret]);
    g = mana(g, "p1", "CC");
    g = resolve(act(g, "p1", { type: "activateAbility", cardId: ruine, index: 0, targets: [{ kind: "card", id: vise }] }));
    expect(g.cards[enPause(g)!]!.cardChoice!.options.length).toBeGreaterThan(0);
    expect(g.cards[vise]!.zone).toBe("graveyard");
    for (let i = 0; i < 2; i++) g = choisir(g, [g.cards[enPause(g)!]!.cardChoice!.playerId === "p2" ? sien[0]! : mien[0]!]);
    expect(g.stack).toHaveLength(0);
    for (const p of ["p1", "p2"]) expect(g.players[p]!.zones.battlefield.map((id) => cardName(g, g.cards[id]!))).toEqual(["Forest"]);
  });

  it("Ugin −10 : les points de vie puis les sept cartes viennent avant le choix des permanents, pris aussi parmi les cartes piochées", () => {
    let g = toMain(newTestGame(2));
    let ugin: string, dessus: string[];
    [g, ugin] = put(g, "p1", real("Ugin, the Spirit Dragon"));
    g.cards[ugin]!.counters.loyalty = 10;
    [g, dessus] = library(g, "p1", Array.from({ length: 7 }, (_, i) => bete(`Pioche ${i}`)));
    const pv = g.players.p1!.life;
    g = resolve(act(g, "p1", { type: "activateAbility", cardId: ugin, index: 2 }));
    expect(g.players.p1!.life).toBe(pv + 7);
    const options = g.cards[enPause(g)!]!.cardChoice!.options;
    const piochees = g.players.p1!.zones.hand.filter((id) => cardName(g, g.cards[id]!).startsWith("Pioche"));
    expect(piochees).toHaveLength(dessus.length);
    for (const id of piochees) expect(options).toContain(id);
    g = choisir(g, piochees);
    expect(g.players.p1!.life).toBe(pv + 7);
    for (const id of piochees) expect(g.cards[id]!.zone).toBe("battlefield");
  });

  it("Magma Jet : la créature blessée est encore là pendant le regard, et meurt une fois la résolution finie (704.3)", () => {
    let g = toMain(newTestGame(2));
    let ours: string, jet: string;
    [g, ours] = put(g, "p2", bete("Ours"));
    [g, jet] = cast(g, "p1", real("Magma Jet"), "CR", [{ kind: "card", id: ours }]);
    expect(g.cards[jet]!.scry).toBeTruthy();
    expect(g.cards[ours]).toMatchObject({ zone: "battlefield", damage: 2 });
    const [a, b] = g.players.p1!.zones.library;
    g = act(g, "p1", { type: "scry", cardId: jet, top: [b!], bottom: [a!] });
    expect(g.cards[ours]!.zone).toBe("graveyard");
    expect(g.cards[jet]!.zone).toBe("graveyard");
  });

  it("un regard au milieu du texte se fait à sa place : après la destruction, avant la pioche", () => {
    let g = toMain(newTestGame(2));
    let ours: string, sort: string;
    [g, ours] = put(g, "p2", bete("Ours"));
    const main = g.players.p1!.zones.hand.length;
    [g, sort] = cast(g, "p1", fakeCard("Essai", { typeLine: "Sorcery", manaCost: "{B}", manaValue: 1, oracleText: "Destroy target creature. Surveil 2. Draw a card." }), "B", [{ kind: "card", id: ours }]);
    expect(g.cards[ours]!.zone).toBe("graveyard");
    expect(g.players.p1!.zones.hand).toHaveLength(main - 1);
    const [a, b] = g.players.p1!.zones.library;
    // Ce que la résolution a retenu ne part pas dans la vue des joueurs.
    expect(JSON.stringify(viewFor(g, "p2"))).not.toContain('"pause"');
    g = act(g, "p1", { type: "scry", cardId: sort, top: [b!], bottom: [a!] });
    // La carte gardée dessus est celle qu'on pioche ; l'autre est au cimetière, et rien n'a eu lieu deux fois.
    expect(g.players.p1!.zones.hand).toHaveLength(main);
    expect(g.players.p1!.zones.graveyard).toHaveLength(2);
    expect(g.stack).toHaveLength(0);
  });

  it("Path to Exile sur une créature volée : c'est son contrôleur qui cherche, pas son propriétaire (608.2h)", () => {
    let g = toMain(newTestGame(3));
    let volee: string, terre: string[];
    [g, volee] = put(g, "p3", bete("Volée"));
    [g] = cast(g, "p2", fakeCard("Emprise", { typeLine: "Instant", manaCost: "{U}", manaValue: 1, oracleText: "Gain control of target creature." }), "U", [{ kind: "card", id: volee }]);
    [g, terre] = library(g, "p2", [foret]);
    expect(g.cards[volee]).toMatchObject({ controllerId: "p2", ownerId: "p3" });
    [g] = cast(g, "p1", real("Path to Exile"), "W", [{ kind: "card", id: volee }]);
    expect(g.cards[volee]!.zone).toBe("exile");
    expect(g.cards[enPause(g)!]!.cardChoice!.playerId).toBe("p2");
    g = choisir(g, [terre[0]!]);
    expect(g.players.p2!.zones.battlefield.map((id) => cardName(g, g.cards[id]!))).toEqual(["Forest"]);
  });
});

describe("Copies et retours", () => {
  it("Calamity : une créature qui l'a sellée puis est partie peut encore être choisie (608.2i)", () => {
    let g = toMain(newTestGame(2));
    let mount: string, rider: string;
    [g, mount] = put(g, "p1", real("Calamity, Galloping Inferno"));
    [g, rider] = put(g, "p1", bete("Cavalier"));
    g = resolve(act(g, "p1", { type: "activateAbility", cardId: mount, index: 0, crew: [rider] }));
    g = act(g, "p1", { type: "moveCard", cardId: rider, to: "graveyard", force: true });
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = resolve(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: mount, defender: "p2" }] }));
    const jetons = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(jetons.map((id) => cardName(g, g.cards[id]!))).toEqual(["Cavalier", "Cavalier"]);
  });

  it("Radiant Performer : un sort qui vise deux fois le même joueur compte comme une seule cible (707.10d)", () => {
    let g = toMain(newTestGame(2));
    let sort: string, artiste: string;
    [g, sort] = donnees(g, "p2", fakeCard("Double", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, oracleText: "Double deals 1 damage to target player.\nDouble deals 2 damage to target player." }), 0);
    [g, artiste] = donnees(g, "p1", real("Radiant Performer"), 0);
    g = act(mana(g, "p2", "R"), "p2", { type: "castSpell", cardId: sort, targets: [{ kind: "player", id: "p1" }, { kind: "player", id: "p1" }] });
    g = act(g, "p2", { type: "passPriority" });
    g = resolve(act(mana(g, "p1", "CCCRR"), "p1", { type: "castSpell", cardId: artiste }));
    const attend = g.stack.find((id) => g.cards[id]!.ability?.needsTargets);
    if (attend) g = act(g, "p1", { type: "chooseTargets", cardId: attend, targets: [{ kind: "card", id: sort }] });
    g = resolve(g);
    expect(g.stack).toHaveLength(0);
    // L'original touche p1, sa seule copie touche p2.
    expect(g.players.p1!.life).toBe(37);
    expect(g.players.p2!.life).toBe(37);
  });
});
