import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { hasKeyword } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import { abilitiesOf } from "../src/triggers.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./elven-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée.");
  return r.error;
}

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; manaValue?: number; power?: string; toughness?: string; colors?: string[]; keywords?: string[] };

/** Une carte du deck Elven Empire, avec son texte Oracle exact. */
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    manaValue: c.manaValue ?? 0,
    colors: c.colors ?? [],
    keywords: c.keywords ?? [],
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
  });
}

function setData(g: GameState, id: string, card: CardData): void {
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
}

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  setData(g, id, card);
  return [g, id];
}

/** Les cartes du dessus de la bibliothèque du joueur reçoivent ces données (la 1re est dessus). */
function stackLibrary(g: GameState, playerId: string, cards: CardData[]): string[] {
  const lib = g.players[playerId]!.zones.library;
  cards.forEach((c, i) => setData(g, lib[i]!, c));
  return lib.slice(0, cards.length);
}

const choosing = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
const waiting = (g: GameState) => g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice);

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !waiting(g); i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "W", delta: 1 });
  return g;
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const nameOf = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]?.name;
const creature = (name: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, power: "2", toughness: "2", ...extra });
const artifact = (name: string) => fakeCard(name, { typeLine: "Artifact", manaCost: "{2}", manaValue: 2 });
const land = (name: string) => fakeCard(name, { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0, oracleText: "({T}: Add {G}.)" });
const instant = (name: string) => fakeCard(name, { typeLine: "Instant", manaCost: "{G}", manaValue: 1 });
/** Met une carte de la main du joueur sur le champ de bataille (sans mal d'invocation). */
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  setData(g, id, card);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

const zoneOf = (g: GameState, id: string) => g.cards[id]!.zone;
const elf = (name: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Elf Warrior", manaCost: "{G}", manaValue: 1, power: "1", toughness: "1", colors: ["G"], ...extra });

describe("Elven Empire : dessus de la bibliothèque", () => {
  it("Harald, Sylvan Messenger et Bounty of Skemfar sont gérés en entier", () => {
    for (const name of ["Harald, King of Skemfar", "Sylvan Messenger", "Bounty of Skemfar"]) expect(cardSupport(real(name)), name).toMatchObject({ level: "full" });
  });

  it("Harald : un Elfe, Guerrier ou Tyvar parmi les cinq du dessus en main, le reste dessous", () => {
    let g = toMain(newTestGame(2));
    const top = stackLibrary(g, "p1", [creature("Ours"), elf("Elfe"), land("Forêt"), fakeCard("Guerrier", { typeLine: "Creature — Human Warrior" }), creature("Cinquième"), creature("Sixième")]);
    let harald: string;
    [g, harald] = inHand(g, "p1", real("Harald, King of Skemfar"));
    g = mana(g, "p1", "1BGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: harald }));
    const choice = choosing(g)!;
    expect(choice.cardChoice).toMatchObject({ options: [top[1], top[3]], min: 0, max: 1 });
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [top[1]!] }));
    expect(g.cards[top[1]!]!.zone).toBe("hand");
    const lib = g.players.p1!.zones.library;
    expect(nameOf(g, lib[0]!)).toBe("Sixième");
    expect(lib.slice(-4).map((id) => nameOf(g, id)).sort()).toEqual(["Cinquième", "Forêt", "Guerrier", "Ours"]);
  });

  it("Sylvan Messenger : tous les Elfes des quatre du dessus en main, sans choix, le reste dessous", () => {
    let g = toMain(newTestGame(2));
    const top = stackLibrary(g, "p1", [elf("Elfe 1"), creature("Ours"), elf("Elfe 2"), land("Forêt"), creature("Cinquième")]);
    let messenger: string;
    [g, messenger] = inHand(g, "p1", real("Sylvan Messenger"));
    g = mana(g, "p1", "CCCCGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: messenger }));
    // Aucun choix d'Elfe ; seul l'ordre des deux autres cartes au-dessous est demandé (401.4).
    const order = choosing(g)!;
    expect(order.cardChoice).toMatchObject({ kind: "order", options: [top[1], top[3]] });
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: order.instanceId, cardIds: [top[3]!, top[1]!] }));
    expect(choosing(g)).toBeUndefined();
    expect(g.players.p1!.zones.library.slice(-2)).toEqual([top[3], top[1]]);
    expect(g.cards[top[0]!]!.zone).toBe("hand");
    expect(g.cards[top[2]!]!.zone).toBe("hand");
    expect(g.cards[top[1]!]!.zone).toBe("library");
    expect(nameOf(g, g.players.p1!.zones.library[0]!)).toBe("Cinquième");
  });

  it("Bounty of Skemfar : un terrain engagé sur le champ de bataille et un Elfe en main, deux choix facultatifs", () => {
    let g = toMain(newTestGame(2));
    const top = stackLibrary(g, "p1", [creature("Ours"), land("Forêt"), elf("Elfe"), land("Marais"), elf("Elfe 2"), creature("Sixième"), creature("Septième")]);
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Bounty of Skemfar"));
    g = mana(g, "p1", "CCCCGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    let choice = choosing(g)!;
    expect(choice.cardChoice).toMatchObject({ options: [top[1], top[3]], min: 0, max: 1 });
    g = act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [top[3]!] });
    choice = choosing(g)!;
    expect(choice.cardChoice).toMatchObject({ options: [top[2], top[4]], min: 0, max: 1 });
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [top[4]!] }));
    expect(g.cards[top[3]!]!.zone).toBe("battlefield");
    expect(g.cards[top[3]!]!.tapped).toBe(true);
    expect(g.cards[top[4]!]!.zone).toBe("hand");
    expect(nameOf(g, g.players.p1!.zones.library[0]!)).toBe("Septième");
  });
});

describe("Elven Empire : sacrifices imposés et régénération", () => {
  it("Tergrid's Shadow, Ruthless Winnower et Rhys sont gérés en entier", () => {
    for (const name of ["Tergrid's Shadow", "Ruthless Winnower"]) expect(cardSupport(real(name)), name).toMatchObject({ level: "full" });
    // Rhys : la régénération est lue ; son déclencheur d'attaque (« pour chaque Elfe ») est une autre famille.
    expect(JSON.stringify(cardSupport(real("Rhys the Exiled")))).not.toMatch(/Regenerate/);
  });

  it("Tergrid's Shadow : chaque joueur choisit deux créatures à sacrifier, un joueur qui en a deux ou moins les perd toutes", () => {
    let g = toMain(newTestGame(3));
    const mine: string[] = [];
    for (const n of ["Un", "Deux", "Trois"]) {
      let id: string;
      [g, id] = put(g, "p1", creature(n), 0);
      mine.push(id);
    }
    let theirs: string;
    [g, theirs] = put(g, "p2", creature("Seule"), 0);
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Tergrid's Shadow"), 0);
    g = mana(g, "p1", "CCCBB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    // p1 choisit en premier (joueur actif) ; p2 n'a qu'une créature : elle part sans choix ; p3 n'en a pas.
    const choice = choosing(g)!;
    expect(choice.cardChoice).toMatchObject({ options: mine, min: 2, max: 2, playerId: "p1" });
    expect(refuse(g, "p2", { type: "chooseCards", cardId: choice.instanceId, cardIds: [mine[0]!, mine[1]!] })).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [mine[0]!, mine[2]!] }));
    expect(zoneOf(g, mine[0]!)).toBe("graveyard");
    expect(zoneOf(g, mine[2]!)).toBe("graveyard");
    expect(zoneOf(g, mine[1]!)).toBe("battlefield");
    expect(zoneOf(g, theirs)).toBe("graveyard");
  });

  it("Ruthless Winnower : à l'entretien de chaque joueur, il sacrifie une créature qui n'est pas un Elfe", () => {
    let g = newTestGame(2);
    let winnower: string;
    [g, winnower] = put(g, "p1", real("Ruthless Winnower"));
    const [g2, bear] = put(g, "p2", creature("Ours"), 0);
    const [g3, elfId] = put(g2, "p2", elf("Elfe"), 1);
    g = g3;
    expect(g.cards[winnower]!.zone).toBe("battlefield");
    g = endTurn(g, "p1");
    // C'est maintenant l'entretien de p2 : p2 sacrifie son Ours (l'Elfe n'est pas un choix valable).
    g = resolveAll(g);
    expect(zoneOf(g, bear)).toBe("graveyard");
    expect(zoneOf(g, elfId)).toBe("battlefield");
  });

  it("Rhys the Exiled : sacrifier un Elfe et payer {B} régénère Rhys, qui survit à une destruction", () => {
    let g = toMain(newTestGame(2));
    let rhys: string;
    [g, rhys] = put(g, "p1", real("Rhys the Exiled"));
    let fodder: string;
    [g, fodder] = put(g, "p1", elf("Elfe"), 0);
    const abilities = abilitiesOf(g.cardData[g.cards[rhys]!.cardId]!, 0).activated;
    const index = abilities.findIndex((a) => /Regenerate/.test(a.text));
    expect(index).toBeGreaterThanOrEqual(0);
    g = mana(g, "p1", "B");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: rhys, index, sacrifice: fodder }));
    expect(zoneOf(g, fodder)).toBe("graveyard");
    expect(g.cards[rhys]!.regenerationShield).toBe(true);
    // Une blessure mortelle : Rhys se régénère (engagé, sans blessures) au lieu de mourir.
    g.cards[rhys]!.damage = 5;
    g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 1 });
    expect(zoneOf(g, rhys)).toBe("battlefield");
    expect(g.cards[rhys]!.tapped).toBe(true);
    expect(g.cards[rhys]!.damage).toBeUndefined();
    expect(g.cards[rhys]!.regenerationShield).toBeUndefined();
  });
});

/** Complète la main du joueur avec `n` cartes de plus tirées de sa bibliothèque (sans pioche). */
function bigHand(g: GameState, playerId: string, n: number): GameState {
  g = structuredClone(g);
  const p = g.players[playerId]!;
  for (const id of p.zones.library.splice(0, n)) {
    g.cards[id]!.zone = "hand";
    p.zones.hand.push(id);
  }
  return g;
}

function abilityIndex(g: GameState, id: string, re: RegExp): number {
  const index = abilitiesOf(g.cardData[g.cards[id]!.cardId]!, 0).activated.findIndex((a) => re.test(a.text));
  expect(index, String(re)).toBeGreaterThanOrEqual(0);
  return index;
}

describe("Elven Empire : coûts « engager N créatures » et défausse d'un Elfe", () => {
  it("Nullmage Shepherd, Voice of the Woods, Jaspera Sentinel et Lathril : les coûts sont lus", () => {
    for (const name of ["Nullmage Shepherd", "Voice of the Woods"]) expect(cardSupport(real(name)), name).toMatchObject({ level: "full" });
    expect(JSON.stringify(cardSupport(real("Jaspera Sentinel")))).not.toMatch(/Tap an untapped/);
    expect(JSON.stringify(cardSupport(real("Lathril, Blade of the Elves")))).not.toMatch(/Tap ten/);
  });

  it("Nullmage Shepherd : engage quatre créatures dégagées pour détruire un artefact", () => {
    let g = toMain(newTestGame(2));
    let shepherd: string;
    [g, shepherd] = put(g, "p1", real("Nullmage Shepherd"));
    const crew: string[] = [];
    for (const n of ["A", "B", "C"]) {
      let id: string;
      [g, id] = put(g, "p1", creature(n), 0);
      crew.push(id);
    }
    let rock: string;
    [g, rock] = put(g, "p2", artifact("Rocher"), 0);
    const index = abilityIndex(g, shepherd, /Destroy target artifact/);
    const target = [{ kind: "card" as const, id: rock }];
    // Trois créatures ne suffisent pas ; la quatrième peut être Nullmage lui-même (pas de {T} dans le coût).
    expect(refuse(g, "p1", { type: "activateAbility", cardId: shepherd, index, targets: target, tap: crew })).toBeTruthy();
    expect(refuse(g, "p1", { type: "activateAbility", cardId: shepherd, index, targets: target, tap: [...crew, rock] })).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: shepherd, index, targets: target, tap: [...crew, shepherd] }));
    for (const id of [...crew, shepherd]) expect(g.cards[id]!.tapped).toBe(true);
    expect(zoneOf(g, rock)).toBe("graveyard");
    // Engagées, elles ne peuvent plus servir une deuxième fois.
    expect(refuse(g, "p1", { type: "activateAbility", cardId: shepherd, index, targets: target, tap: [...crew, shepherd] })).toBeTruthy();
  });

  it("Druidesse de l'héritage : elle peut s'engager elle-même, même avec le mal d'invocation (302.6, pas de {T})", () => {
    let g = toMain(newTestGame(2));
    let druid: string;
    [g, druid] = put(g, "p1", fakeCard("Heritage Druid", { typeLine: "Creature — Elf Druid Shaman", oracleText: "Tap three untapped Elves you control: Add {G}{G}{G}.", manaCost: "{G}", manaValue: 1, colors: ["G"], power: "1", toughness: "1" }), 0);
    g.cards[druid]!.summoningSick = true;
    const others: string[] = [];
    for (let i = 0; i < 2; i++) {
      let id: string;
      [g, id] = put(g, "p1", elf(`Elfe ${i}`), 0);
      others.push(id);
    }
    const index = abilityIndex(g, druid, /Add/);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: druid, index, tap: [...others, druid] }));
    for (const id of [...others, druid]) expect(g.cards[id]!.tapped).toBe(true);
  });

  it("Voice of the Woods : cinq Elfes engagés créent un Élémentaire 7/7 train", () => {
    let g = toMain(newTestGame(2));
    let voice: string;
    [g, voice] = put(g, "p1", real("Voice of the Woods"));
    const elves: string[] = [];
    for (let i = 0; i < 5; i++) {
      let id: string;
      [g, id] = put(g, "p1", elf(`Elfe ${i}`), 0);
      g.cards[id]!.summoningSick = true; // le mal d'invocation n'empêche pas de les engager pour un coût
      elves.push(id);
    }
    let bear: string;
    [g, bear] = put(g, "p1", creature("Ours"), 0);
    const index = abilityIndex(g, voice, /Create a 7\/7/);
    // Un Ours n'est pas un Elfe.
    expect(refuse(g, "p1", { type: "activateAbility", cardId: voice, index, tap: [...elves.slice(0, 4), bear] })).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: voice, index, tap: elves }));
    const token = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).find((c) => c.isToken);
    expect(token).toBeDefined();
    const d = g.cardData[token!.cardId]!;
    expect(d.power).toBe("7");
    expect(d.typeLine).toMatch(/Elemental/);
  });

  it("Jaspera Sentinel : s'engage et engage une créature dégagée pour une mana de la couleur choisie", () => {
    let g = toMain(newTestGame(2));
    let jaspera: string;
    [g, jaspera] = put(g, "p1", real("Jaspera Sentinel"));
    let bear: string;
    [g, bear] = put(g, "p1", creature("Ours"), 0);
    const index = abilityIndex(g, jaspera, /Add one mana of any color/);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: jaspera, index, color: "R" })).toBeTruthy();
    // Jaspera ne peut pas être la créature engagée : elle s'engage déjà pour {T}.
    expect(refuse(g, "p1", { type: "activateAbility", cardId: jaspera, index, color: "R", tap: [jaspera] })).toBeTruthy();
    g = act(g, "p1", { type: "activateAbility", cardId: jaspera, index, color: "R", tap: [bear] });
    expect(g.cards[jaspera]!.tapped).toBe(true);
    expect(g.cards[bear]!.tapped).toBe(true);
    expect(g.players.p1!.manaPool.R).toBe(1);
  });

  it("Lathril : engage dix Elfes pour que chaque adversaire perde 10 PV et que son contrôleur en gagne 10", () => {
    let g = toMain(newTestGame(2));
    let lathril: string;
    [g, lathril] = put(g, "p1", real("Lathril, Blade of the Elves"));
    g = bigHand(g, "p1", 5);
    const elves: string[] = [];
    for (let i = 0; i < 10; i++) {
      let id: string;
      [g, id] = put(g, "p1", elf(`Elfe ${i}`), 0);
      elves.push(id);
    }
    const index = abilityIndex(g, lathril, /loses 10 life/);
    const life = { p1: g.players.p1!.life, p2: g.players.p2!.life };
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: lathril, index, tap: elves }));
    expect(g.players.p2!.life).toBe(life.p2 - 10);
    expect(g.players.p1!.life).toBe(life.p1 + 10);
    expect(g.cards[lathril]!.tapped).toBe(true);
    for (const id of elves) expect(g.cards[id]!.tapped).toBe(true);
  });

  it("Lys Alana Scarblade : le coût « défausser une carte Elfe » est lu, seule une carte Elfe de la main convient", () => {
    let g = toMain(newTestGame(2));
    let lys: string;
    [g, lys] = put(g, "p1", real("Lys Alana Scarblade"));
    let victim: string;
    [g, victim] = put(g, "p2", creature("Ours", { power: "2", toughness: "2" }), 0);
    let discardElf: string;
    [g, discardElf] = inHand(g, "p1", elf("Elfe en main"), 0);
    let discardBear: string;
    [g, discardBear] = inHand(g, "p1", creature("Ours en main"), 1);
    const index = abilityIndex(g, lys, /Discard an Elf card/);
    const ability = abilitiesOf(g.cardData[g.cards[lys]!.cardId]!, 0).activated[index]!;
    expect(ability.cost).toMatchObject({ tap: true, discardCards: 1, discardSubtype: "Elf" });
    const target = [{ kind: "card" as const, id: victim }];
    const attempt = (discard: string[]) => applyAction(g, { actorId: "p1", action: { type: "activateAbility", cardId: lys, index, targets: target, discard } });
    const bad = attempt([discardBear]);
    expect(bad.ok ? "" : bad.error).toMatch(/Elf/);
    // Le coût est valable avec un Elfe : le refus éventuel ne vient plus de la défausse.
    const good = attempt([discardElf]);
    if (!good.ok) expect(good.error).not.toMatch(/défausser une carte Elf/);
    else expect(zoneOf(good.state, discardElf)).toBe("graveyard");
  });
});

const basic = (name: string, type: string) => fakeCard(name, { typeLine: `Basic Land — ${type}`, manaCost: "", manaValue: 0, oracleText: `({T}: Add {${type === "Forest" ? "G" : type === "Swamp" ? "B" : "C"}}.)` });

describe("Elven Empire : tuteurs", () => {
  it("Springbloom Druid et Myriad Landscape sont gérés en entier", () => {
    for (const name of ["Springbloom Druid", "Myriad Landscape"]) expect(cardSupport(real(name)), name).toMatchObject({ level: "full" });
  });

  it("Springbloom Druid : sacrifie un terrain pour chercher deux terrains de base engagés, puis mélange", () => {
    let g = toMain(newTestGame(2));
    let forest: string;
    [g, forest] = put(g, "p1", land("Forêt"), 0);
    const [forest1, swamp, forest2] = stackLibrary(g, "p1", [basic("Forêt A", "Forest"), basic("Marais", "Swamp"), basic("Forêt B", "Forest"), creature("Ours")]);
    let druid: string;
    [g, druid] = inHand(g, "p1", real("Springbloom Druid"), 0);
    g = mana(g, "p1", "CCG");
    g = act(g, "p1", { type: "castSpell", cardId: druid });
    g = resolveAll(g);
    const trigger = g.stack.at(-1)!;
    expect(g.cards[trigger]!.ability?.awaitingDecision).toBe(true);
    expect(refuse(g, "p1", { type: "decideOptional", cardId: trigger, accept: true })).toMatch(/sacrifier/);
    g = act(g, "p1", { type: "decideOptional", cardId: trigger, accept: true, choice: forest });
    g = resolveAll(g);
    const choice = choosing(g)!;
    expect(choice.cardChoice).toMatchObject({ options: expect.arrayContaining([forest1!, swamp!, forest2!]), min: 0, max: 2 });
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [forest1!, swamp!] }));
    for (const id of [forest1!, swamp!]) {
      expect(zoneOf(g, id)).toBe("battlefield");
      expect(g.cards[id]!.tapped).toBe(true);
    }
    expect(zoneOf(g, forest)).toBe("graveyard");
    expect(g.players.p1!.zones.library.map((id) => nameOf(g, id))).toContain("Forêt B");
  });

  it("Springbloom Druid : sans sacrifice, rien n'est cherché", () => {
    let g = toMain(newTestGame(2));
    const [forest1] = stackLibrary(g, "p1", [basic("Forêt A", "Forest")]);
    let druid: string;
    [g, druid] = inHand(g, "p1", real("Springbloom Druid"), 0);
    g = mana(g, "p1", "CCG");
    g = act(g, "p1", { type: "castSpell", cardId: druid });
    g = resolveAll(g);
    g = resolveAll(act(g, "p1", { type: "decideOptional", cardId: g.stack.at(-1)!, accept: false }));
    expect(choosing(g)).toBeUndefined();
    expect(zoneOf(g, forest1!)).toBe("library");
  });

  it("Myriad Landscape : engage, se sacrifie, et cherche deux terrains de base qui partagent un type", () => {
    let g = toMain(newTestGame(2));
    let landscape: string;
    [g, landscape] = put(g, "p1", real("Myriad Landscape"));
    g.cards[landscape]!.tapped = false; // il arrive engagé
    const [forest1, swamp, forest2] = stackLibrary(g, "p1", [basic("Forêt A", "Forest"), basic("Marais", "Swamp"), basic("Forêt B", "Forest")]);
    const index = abilityIndex(g, landscape, /Search your library/);
    g = mana(g, "p1", "CC");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: landscape, index }));
    expect(zoneOf(g, landscape)).toBe("graveyard");
    const choice = choosing(g)!;
    expect(choice.cardChoice).toMatchObject({ min: 0, max: 2, sameLandType: true });
    expect(refuse(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [forest1!, swamp!] })).toMatch(/partager/);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [forest1!, forest2!] }));
    for (const id of [forest1!, forest2!]) {
      expect(zoneOf(g, id)).toBe("battlefield");
      expect(g.cards[id]!.tapped).toBe(true);
    }
    expect(g.players.p1!.zones.library.map((id) => nameOf(g, id))).toContain("Marais");
  });
});

describe("Elven Empire : retour du cimetière (Roots of Wisdom)", () => {
  it("est gérée en entier", () => {
    expect(cardSupport(real("Roots of Wisdom"))).toMatchObject({ level: "full" });
  });

  function cast(top: CardData[], graveyard: CardData[] = []): { g: GameState; ids: string[]; yard: string[] } {
    let g = toMain(newTestGame(2));
    const ids = stackLibrary(g, "p1", top);
    const yard: string[] = [];
    for (const c of graveyard) {
      const id = g.players.p1!.zones.library.splice(5, 1)[0]!;
      setData(g, id, c);
      g.cards[id]!.zone = "graveyard";
      g.players.p1!.zones.graveyard.push(id);
      yard.push(id);
    }
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Roots of Wisdom"), 0);
    g = mana(g, "p1", "CCG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    return { g, ids, yard };
  }

  it("meule trois cartes puis reprend un terrain ou un Elfe parmi elles et le cimetière", () => {
    const { g: g0, ids, yard } = cast([creature("Ours"), land("Forêt"), elf("Elfe")], [elf("Ancien Elfe")]);
    let g = g0;
    const choice = choosing(g)!;
    expect(choice.cardChoice).toMatchObject({ options: expect.arrayContaining([ids[1]!, ids[2]!, yard[0]!]), min: 1, max: 1 });
    expect(choice.cardChoice!.options).toHaveLength(3);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [ids[2]!] }));
    expect(zoneOf(g, ids[2]!)).toBe("hand");
    expect(zoneOf(g, ids[0]!)).toBe("graveyard");
    expect(zoneOf(g, ids[1]!)).toBe("graveyard");
  });

  it("sans terrain ni Elfe, pioche une carte à la place", () => {
    const { g: g0 } = cast([creature("A"), creature("B"), creature("C")]);
    expect(choosing(g0)).toBeUndefined();
    let g = resolveAll(g0);
    // 7 cartes de départ, Roots lancée (−1), une carte piochée.
    expect(g.players.p1!.zones.hand).toHaveLength(7);
    expect(g.players.p1!.zones.graveyard.length).toBe(4);
  });
});

describe("Elven Empire : choix de type (Pact of the Serpent)", () => {
  it("est gérée en entier", () => {
    expect(cardSupport(real("Pact of the Serpent"))).toMatchObject({ level: "full" });
  });

  it("le joueur ciblé pioche et perd autant que de créatures du type choisi qu'il contrôle", () => {
    let g = toMain(newTestGame(2));
    for (const e of [elf("Elfe 1"), elf("Elfe 2"), elf("Elfe 3"), creature("Ours")]) [g] = put(g, "p2", e, 0);
    let pact: string;
    [g, pact] = inHand(g, "p1", real("Pact of the Serpent"), 0);
    g = mana(g, "p1", "CCBB");
    const hand = g.players.p2!.zones.hand.length;
    const life = g.players.p2!.life;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: pact, chosenType: "Elf", targets: [{ kind: "player", id: "p2" }] }));
    expect(g.players.p2!.zones.hand).toHaveLength(hand + 3);
    expect(g.players.p2!.life).toBe(life - 3);
  });
});

describe("Elven Empire : présage (Poison the Cup)", () => {
  it("est gérée en entier", () => {
    expect(cardSupport(real("Poison the Cup"))).toMatchObject({ level: "full" });
  });

  it("lancé normalement : détruit la créature, sans regard", () => {
    let g = toMain(newTestGame(2));
    let bear: string;
    [g, bear] = put(g, "p2", creature("Ours"), 0);
    let cup: string;
    [g, cup] = inHand(g, "p1", real("Poison the Cup"), 0);
    g = mana(g, "p1", "CCBB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: cup, targets: [{ kind: "card", id: bear }] }));
    expect(zoneOf(g, bear)).toBe("graveyard");
    expect(g.stack.some((id) => g.cards[id]!.scry)).toBe(false);
  });

  it("présagé : détruit la créature et permet de regarder 2 cartes (scry 2)", () => {
    let g = toMain(newTestGame(2));
    let bear: string;
    [g, bear] = put(g, "p2", creature("Ours"), 0);
    let cup: string;
    [g, cup] = inHand(g, "p1", real("Poison the Cup"), 0);
    g = act(mana(g, "p1", "CC"), "p1", { type: "foretell", cardId: cup });
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = toMain(g);
    g = act(mana(g, "p1", "CB"), "p1", { type: "castSpell", cardId: cup, targets: [{ kind: "card", id: bear }] });
    for (let i = 0; i < 4 && !g.stack.some((id) => g.cards[id]!.scry); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    const scrying = g.stack.map((id) => g.cards[id]!).find((c) => c.scry);
    expect(scrying?.scry).toMatchObject({ count: 2 });
    const top = g.players.p1!.zones.library.slice(0, 2);
    g = resolveAll(act(g, "p1", { type: "scry", cardId: scrying!.instanceId, top: [top[1]!], bottom: [top[0]!] }), 10);
    expect(zoneOf(g, bear)).toBe("graveyard");
    expect(g.players.p1!.zones.library[0]).toBe(top[1]);
  });
});

describe("Elven Empire : exil et jeu depuis l'exil (Serpent's Soul-Jar)", () => {
  it("est gérée en entier", () => {
    expect(cardSupport(real("Serpent's Soul-Jar"))).toMatchObject({ level: "full" });
  });

  it("exile les Elfes qui meurent, puis permet de les lancer ce tour pour 2 PV", () => {
    let g = toMain(newTestGame(2));
    let jar: string;
    [g, jar] = put(g, "p1", real("Serpent's Soul-Jar"));
    let doomed: string, bear: string;
    [g, doomed] = put(g, "p1", elf("Elfe condamné"), 0);
    [g, bear] = put(g, "p1", creature("Ours condamné"), 0);
    g.cards[doomed]!.damage = 5;
    g.cards[bear]!.damage = 5;
    g = resolveAll(act(g, "p1", { type: "adjustMana", mana: "C", delta: 1 }));
    // L'Elfe est exilé avec la Jarre ; l'Ours (pas un Elfe) va au cimetière.
    expect(zoneOf(g, doomed)).toBe("exile");
    expect(g.cards[doomed]!.exiledWith).toBe(jar);
    expect(zoneOf(g, bear)).toBe("graveyard");
    // Sans la capacité, l'Elfe exilé ne se lance pas.
    g = mana(g, "p1", "G");
    expect(refuse(g, "p1", { type: "castSpell", cardId: doomed })).toBeTruthy();
    const index = abilityIndex(g, jar, /cast a creature spell/);
    const life = g.players.p1!.life;
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: jar, index }));
    expect(g.players.p1!.life).toBe(life - 2);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: doomed }));
    expect(zoneOf(g, doomed)).toBe("battlefield");
  });
});

describe("Elven Empire : Lys Alana Scarblade et Numa", () => {
  it("Lys Alana Scarblade et Numa sont gérés en entier", () => {
    for (const name of ["Lys Alana Scarblade", "Numa, Joraga Chieftain", "Rhys the Exiled"]) expect(cardSupport(real(name)), name).toMatchObject({ level: "full" });
  });

  it("Lys Alana Scarblade : la cible gagne -X/-X, X étant le nombre d'Elfes que tu contrôles", () => {
    let g = toMain(newTestGame(2));
    let lys: string;
    [g, lys] = put(g, "p1", real("Lys Alana Scarblade"));
    let victim: string;
    [g, victim] = put(g, "p2", creature("Ours", { power: "5", toughness: "5" }), 0);
    [g] = put(g, "p1", elf("Elfe A"), 0);
    [g] = put(g, "p1", elf("Elfe B"), 0);
    let discardElf: string;
    [g, discardElf] = inHand(g, "p1", elf("Elfe en main"), 0);
    const index = abilityIndex(g, lys, /Discard an Elf card/);
    g = act(g, "p1", { type: "activateAbility", cardId: lys, index, targets: [{ kind: "card", id: victim }], discard: [discardElf] });
    g = resolveAll(g);
    // Lys Alana et deux Elfes : X = 3.
    expect(g.cards[victim]!.ptBoost).toEqual({ power: -3, toughness: -3 });
  });

  it("Numa : au début du combat, payer {X}{X} répartit X marqueurs +1/+1 entre les Elfes choisis", () => {
    let g = toMain(newTestGame(2));
    let numa: string;
    [g, numa] = put(g, "p1", real("Numa, Joraga Chieftain"));
    let elfA: string;
    let elfB: string;
    [g, elfA] = put(g, "p1", elf("Elfe A"), 0);
    [g, elfB] = put(g, "p1", elf("Elfe B"), 0);
    let bear: string;
    [g, bear] = put(g, "p1", creature("Ours"), 0);
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "beginCombat" }));
    g = mana(g, "p1", "GGGGGG");
    const trigger = g.stack.at(-1)!;
    expect(g.cards[trigger]!.ability?.awaitingDecision).toBe(true);
    expect(refuse(g, "p1", { type: "decideOptional", cardId: trigger, accept: true, x: 4 })).toMatch(/mana/);
    g = act(g, "p1", { type: "decideOptional", cardId: trigger, accept: true, x: 3 });
    expect(g.players.p1!.manaPool.G).toBe(0);
    // Trois Elfes (Numa compris) : on en choisit deux pour partager 3 marqueurs (2 + 1).
    expect(choosing(g)?.cardChoice?.options).toEqual(expect.arrayContaining([numa, elfA, elfB]));
    expect(choosing(g)?.cardChoice?.options).not.toContain(bear);
    g = act(g, "p1", { type: "chooseCards", cardId: choosing(g)!.instanceId, cardIds: [elfA, elfB] });
    // Chaque cible reçoit au moins un marqueur ; le joueur attribue le marqueur en trop (601.2d).
    expect(choosing(g)?.cardChoice?.options).toEqual([elfA, elfB]);
    g = act(g, "p1", { type: "chooseCards", cardId: choosing(g)!.instanceId, cardIds: [elfA] });
    g = resolveAll(g);
    expect(g.cards[elfA]!.counters["+1/+1"]).toBe(2);
    expect(g.cards[elfB]!.counters["+1/+1"]).toBe(1);
    expect(g.cards[bear]!.counters["+1/+1"] ?? 0).toBe(0);
  });

  it("Numa : le joueur peut donner tous les marqueurs en trop à la même cible", () => {
    let g = toMain(newTestGame(2));
    let elfA: string;
    let elfB: string;
    [g] = put(g, "p1", real("Numa, Joraga Chieftain"));
    [g, elfA] = put(g, "p1", elf("Elfe A"), 0);
    [g, elfB] = put(g, "p1", elf("Elfe B"), 0);
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "beginCombat" }));
    g = mana(g, "p1", "GGGGGGGG");
    g = act(g, "p1", { type: "decideOptional", cardId: g.stack.at(-1)!, accept: true, x: 4 });
    g = act(g, "p1", { type: "chooseCards", cardId: choosing(g)!.instanceId, cardIds: [elfA, elfB] });
    g = act(g, "p1", { type: "chooseCards", cardId: choosing(g)!.instanceId, cardIds: [elfB] });
    g = act(g, "p1", { type: "chooseCards", cardId: choosing(g)!.instanceId, cardIds: [elfB] });
    g = resolveAll(g);
    expect(g.cards[elfA]!.counters["+1/+1"]).toBe(1);
    expect(g.cards[elfB]!.counters["+1/+1"]).toBe(3);
  });

  it("Numa : refuser de payer ne change rien", () => {
    let g = toMain(newTestGame(2));
    let elfA: string;
    [g] = put(g, "p1", real("Numa, Joraga Chieftain"));
    [g, elfA] = put(g, "p1", elf("Elfe A"), 0);
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "beginCombat" }));
    g = resolveAll(act(g, "p1", { type: "decideOptional", cardId: g.stack.at(-1)!, accept: false }));
    expect(g.cards[elfA]!.counters["+1/+1"] ?? 0).toBe(0);
  });

  const rotFarm = () => fakeCard("Golgari Rot Farm", { typeLine: "Land", oracleText: "This land enters tapped.\nWhen this land enters, return a land you control to its owner's hand.\n{T}: Add {B}{G}." });

  it("Golgari Rot Farm (karoo) : est gérée en entier et renvoie un terrain en main en arrivant", () => {
    expect(cardSupport(rotFarm())).toMatchObject({ level: "full" });
    let g = toMain(newTestGame(2));
    let forest: string;
    [g, forest] = put(g, "p1", land("Forêt"), 0);
    let farm: string;
    [g, farm] = inHand(g, "p1", rotFarm(), 0);
    g = act(g, "p1", { type: "playLand", cardId: farm });
    g = resolveAll(g);
    // Deux terrains : on choisit lequel retourne en main (ici la Forêt).
    g = act(g, "p1", { type: "chooseCards", cardId: choosing(g)!.instanceId, cardIds: [forest] });
    g = resolveAll(g);
    expect(zoneOf(g, forest)).toBe("hand");
    expect(zoneOf(g, farm)).toBe("battlefield");
    expect(g.cards[farm]!.tapped).toBe(true);
  });

  it("Golgari Rot Farm : seule sur le champ de bataille, elle se renvoie elle-même", () => {
    let g = toMain(newTestGame(2));
    let farm: string;
    [g, farm] = inHand(g, "p1", rotFarm(), 0);
    g = resolveAll(act(g, "p1", { type: "playLand", cardId: farm }));
    expect(zoneOf(g, farm)).toBe("hand");
  });
});
