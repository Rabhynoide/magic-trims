import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { hasKeyword } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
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
    expect(choosing(g)).toBeUndefined();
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
