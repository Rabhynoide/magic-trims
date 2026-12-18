import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { setRoomDoors } from "../src/reducer-sorts.js";
import { advanceUntil, fakeCard, newTestGame } from "./helpers.js";
import deck from "./baldin-simples-oracle.json" with { type: "json" };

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string };

/** Une carte du deck Baldin, avec son texte Oracle exact. */
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { ...("faces" in c ? { faces: (c as { faces: CardData["faces"] }).faces } : {}), typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: c.manaCost ?? "", ...(c.power ? { power: c.power, toughness: c.toughness } : {}) });
}

/** Met une carte de la main du joueur sur le champ de bataille (sans mal d'invocation). */
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  g.cards[id]!.tapped = false;
  return [g, id];
}

const creature = (name: string, p: string, t: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Test", power: p, toughness: t, manaCost: "", manaValue: 0, ...extra });

describe("Deck Baldin, cartes simples sont gérées", () => {
  for (const c of deck as OracleCard[]) {
    it(`${c.name} : full`, () => {
      expect(cardSupport(real(c.name)).level).toBe("full");
    });
  }
});

/** p1 attaque p2 avec ces créatures (les cibles éventuelles du déclencheur d'attaque) ; avance jusqu'après les blessures de combat. */
function attack(g: GameState, ids: string[], targets: string[] = []): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender: "p2" })) });
  const trigger = g.stack.at(-1);
  if (trigger && g.cards[trigger]!.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: trigger, targets: targets.map((id) => ({ kind: "card" as const, id })) });
  return advanceUntil(g, (s) => s.turn.step === "endCombat" || s.turn.step === "main2");
}

describe("Blessures de combat selon l'endurance (510.1a)", () => {
  it("Baldin : pendant ton tour, chaque créature assigne des blessures égales à son endurance", () => {
    let g = newTestGame(2);
    let baldin: string, wall: string;
    [g, baldin] = put(g, "p1", real("Baldin, Century Herdmaster"), 0);
    [g, wall] = put(g, "p1", creature("Mur", "0", "4"), 0);
    const before = g.players.p2!.life;
    g = attack(g, [wall, baldin]);
    expect(before - g.players.p2!.life).toBe(4 + 7);
  });

  it("Baldin : l'attaque donne +0/+X (X = cartes en main) aux créatures ciblées, puis elles assignent selon l'endurance", () => {
    let g = newTestGame(2);
    let baldin: string, wall: string;
    [g, baldin] = put(g, "p1", real("Baldin, Century Herdmaster"), 0);
    [g, wall] = put(g, "p1", creature("Mur", "0", "2"), 0);
    const x = g.players.p1!.zones.hand.length;
    const before = g.players.p2!.life;
    g = attack(g, [wall, baldin], [wall, baldin]);
    expect(before - g.players.p2!.life).toBe(2 + x + 7 + x);
  });

  it("Baldin : pas pendant le tour des adversaires", () => {
    let g = newTestGame(2);
    let wall: string;
    [g, ] = put(g, "p1", real("Baldin, Century Herdmaster"), 0);
    [g, wall] = put(g, "p2", creature("Mur", "1", "4"), 0);
    const st = g.cards[wall]!;
    g.turn.activePlayerId = "p2";
    expect(st).toBeTruthy();
    // Le statique ne vaut que pendant le tour du contrôleur de Baldin.
    g.turn.step = "main1";
    g.cards[wall]!.summoningSick = false;
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: wall, defender: "p1" }] });
    const before = g.players.p1!.life;
    g = advanceUntil(g, (s) => s.turn.step === "endCombat" || s.turn.step === "main2");
    expect(before - g.players.p1!.life).toBe(1);
  });

  it("Bark of Doran : seulement si l'endurance dépasse la force", () => {
    let g = newTestGame(2);
    let bark: string, big: string;
    [g, bark] = put(g, "p1", real("Bark of Doran"), 0);
    [g, big] = put(g, "p1", creature("Gardien", "1", "2"), 0);
    g = act(g, "p1", { type: "attach", cardId: bark, targetId: big });
    const before = g.players.p2!.life;
    g = attack(g, [big]);
    // +0/+1 : 1/3, l'endurance dépasse la force : 3 blessures.
    expect(before - g.players.p2!.life).toBe(3);
  });
});

const resolveAll = (g: GameState, max = 30): GameState => {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
};
const addMana = (g: GameState, pool: string, p = "p1"): GameState => {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, p, { type: "adjustMana", mana: m as "W", delta: 1 });
  return g;
};

describe("Bill the Pony : « Sacrifice a Food : jusqu'à la fin du tour, la créature ciblée assigne selon son endurance »", () => {
  it("la créature ciblée assigne des blessures égales à son endurance jusqu'à la fin du tour", () => {
    let g = newTestGame(2);
    let bill: string, food: string, wall: string;
    [g, bill] = put(g, "p1", real("Bill the Pony"), 0);
    [g, food] = put(g, "p1", fakeCard("Nourriture", { typeLine: "Artifact — Food" }), 0);
    [g, wall] = put(g, "p1", creature("Mur", "0", "5"), 0);
    g = act(g, "p1", { type: "activateAbility", cardId: bill, index: 0, targets: [{ kind: "card", id: wall }], sacrifice: food });
    g = resolveAll(g);
    expect(g.cards[food]!.zone).toBe("graveyard");
    const before = g.players.p2!.life;
    g = attack(g, [wall]);
    expect(before - g.players.p2!.life).toBe(5);
  });
});

describe("Herald of Eternal Dawn : tu ne peux pas perdre la partie (104.3b)", () => {
  it("à 0 PV, tu restes en jeu tant que le Héraut est là ; sans lui, tu perds", () => {
    let g = newTestGame(2);
    let herald: string;
    [g, herald] = put(g, "p1", real("Herald of Eternal Dawn"), 0);
    g = act(g, "p1", { type: "adjustLife", playerId: "p1", delta: -40 });
    g = act(g, "p1", { type: "nextStep" });
    expect(g.players.p1!.life).toBe(0);
    expect(g.players.p1!.hasConceded).toBeFalsy();
    expect(g.players.p1!.lostReason).toBeUndefined();
    // Le Héraut quitte le champ de bataille : la défaite s'applique (704.5a).
    g = act(g, "p1", { type: "moveCard", cardId: herald, to: "graveyard", force: true });
    expect(g.players.p1!.hasConceded || g.players.p1!.lostReason).toBeTruthy();
  });

  it("sans le Héraut, 0 PV fait perdre", () => {
    let g = newTestGame(2);
    g = act(g, "p1", { type: "adjustLife", playerId: "p1", delta: -40 });
    expect(g.players.p1!.hasConceded || g.players.p1!.lostReason).toBeTruthy();
  });
});

describe("Robe of Stars : « {1}{W} : la créature équipée est mise hors phase »", () => {
  it("la créature équipée (et l'équipement) sort de la phase", () => {
    let g = newTestGame(2);
    let robe: string, host: string;
    [g, robe] = put(g, "p1", real("Robe of Stars"), 0);
    [g, host] = put(g, "p1", creature("Hôte", "2", "2"), 0);
    g = act(g, "p1", { type: "attach", cardId: robe, targetId: host });
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = addMana(g, "WW");
    g = act(g, "p1", { type: "activateAbility", cardId: robe, index: 0 });
    g = resolveAll(g);
    expect(g.cards[host]!.zone).toBe("phasedOut");
  });
});

describe("Thancred Waters : « jusqu'à ce que tu ne contrôles plus ~ » (611.2b)", () => {
  it("la cible légendaire gagne l'indestructibilité tant que Thancred reste sous ton contrôle", () => {
    let g = newTestGame(2);
    let leg: string, thancred: string;
    [g, leg] = put(g, "p1", fakeCard("Légende", { typeLine: "Legendary Artifact" }), 0);
    // Thancred arrive : sa capacité d'arrivée cible la légende.
    g = structuredClone(g);
    const id = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = { ...real("Thancred Waters"), id: g.cards[id]!.cardId };
    g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
    thancred = id;
    const trigger = g.stack.at(-1)!;
    // Une seule cible légale : choisie d'office ; sinon le joueur la choisit.
    if (g.cards[trigger]!.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: trigger, targets: [{ kind: "card", id: leg }] });
    g = resolveAll(g);
    const hasIndestructible = (s: GameState) => (s.continuousEffects ?? []).some((e) => e.affected.includes(leg) && e.mod.kind === "keywords" && e.mod.keywords.includes("indestructible"));
    expect(hasIndestructible(g)).toBe(true);
    // Thancred quitte le champ de bataille : l'effet prend fin.
    g = act(g, "p1", { type: "moveCard", cardId: thancred, to: "graveyard", force: true });
    g = act(g, "p1", { type: "nextStep" });
    expect(hasIndestructible(g)).toBe(false);
  });
});

const handSize = (g: GameState, p: string) => g.players[p]!.zones.hand.length;
const treasures = (g: GameState, p = "p1") => g.players[p]!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === "Treasure");

/** Pose une carte de la main sur le champ de bataille comme si elle arrivait (ses capacités d'arrivée se déclenchent). */
function enter(g: GameState, playerId: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true }), id];
}

describe("Tataru Taru", () => {
  const withTataru = (): GameState => {
    let g = newTestGame(2);
    [g] = enter(g, "p1", real("Tataru Taru"));
    return g;
  };

  it("à l'arrivée : tu piches, et l'adversaire ciblé peut piocher (il accepte)", () => {
    let g = withTataru();
    const mine = handSize(g, "p1");
    const theirs = handSize(g, "p2");
    const trigger = g.stack.at(-1)!;
    if (g.cards[trigger]!.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: trigger, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(g.replacementChoice?.playerId).toBe("p2");
    g = act(g, "p2", { type: "chooseReplacement", optionId: "oui" });
    g = resolveAll(g);
    expect(handSize(g, "p1")).toBe(mine + 1);
    expect(handSize(g, "p2")).toBe(theirs + 1);
  });

  it("à l'arrivée : l'adversaire peut refuser de piocher", () => {
    let g = withTataru();
    const theirs = handSize(g, "p2");
    const trigger = g.stack.at(-1)!;
    if (g.cards[trigger]!.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: trigger, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    g = act(g, "p2", { type: "chooseReplacement", optionId: "non" });
    g = resolveAll(g);
    expect(handSize(g, "p2")).toBe(theirs);
  });

  it("un adversaire qui pioche hors de son tour te donne un Trésor engagé, une seule fois par tour", () => {
    let g = withTataru();
    const trigger = g.stack.at(-1)!;
    if (g.cards[trigger]!.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: trigger, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    g = act(g, "p2", { type: "chooseReplacement", optionId: "non" });
    g = resolveAll(g);
    expect(treasures(g)).toHaveLength(0);
    g = act(g, "p2", { type: "draw", count: 1 });
    g = resolveAll(g);
    expect(treasures(g)).toHaveLength(1);
    expect(g.cards[treasures(g)[0]!]!.tapped).toBe(true);
    g = act(g, "p2", { type: "draw", count: 1 });
    g = resolveAll(g);
    expect(treasures(g)).toHaveLength(1);
  });
});

describe("Cut a Deal", () => {
  it("chaque adversaire pioche, puis tu pioches une carte par adversaire qui a pioché", () => {
    let g = newTestGame(3);
    let deal: string;
    [g, deal] = put(g, "p1", real("Cut a Deal"), 0);
    // Le sort est lancé depuis la main : on le pose en main et on le lance avec du mana.
    g = structuredClone(g);
    g = act(g, "p1", { type: "moveCard", cardId: deal, to: "hand", force: true });
    g.cardData[g.cards[deal]!.cardId] = { ...real("Cut a Deal"), id: g.cards[deal]!.cardId, manaCost: "" };
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    const mine = handSize(g, "p1");
    const p2 = handSize(g, "p2");
    const p3 = handSize(g, "p3");
    g = act(g, "p1", { type: "castSpell", cardId: deal });
    g = resolveAll(g);
    expect(handSize(g, "p2")).toBe(p2 + 1);
    expect(handSize(g, "p3")).toBe(p3 + 1);
    // Le sort quitte la main (-1), puis +2 cartes piochées.
    expect(handSize(g, "p1")).toBe(mine - 1 + 2);
  });
});

describe("Conformer Shuriken", () => {
  it("à l'attaque : engage la créature ciblée et pose des marqueurs égaux à la différence de force", () => {
    let g = newTestGame(2);
    let shuriken: string, mine: string, theirs: string;
    [g, shuriken] = put(g, "p1", real("Conformer Shuriken"), 0);
    [g, mine] = put(g, "p1", creature("Petite", "1", "1"), 0);
    [g, theirs] = put(g, "p2", creature("Grosse", "4", "4"), 0);
    g = act(g, "p1", { type: "attach", cardId: shuriken, targetId: mine });
    g = attack(g, [mine], [theirs]);
    expect(g.cards[theirs]!.tapped).toBe(true);
    expect(g.cards[mine]!.counters["+1/+1"]).toBe(3);
  });

  it("aucun marqueur si la créature ciblée n'a pas une force supérieure", () => {
    let g = newTestGame(2);
    let shuriken: string, mine: string, theirs: string;
    [g, shuriken] = put(g, "p1", real("Conformer Shuriken"), 0);
    [g, mine] = put(g, "p1", creature("Grosse", "5", "5"), 0);
    [g, theirs] = put(g, "p2", creature("Petite", "2", "2"), 0);
    g = act(g, "p1", { type: "attach", cardId: shuriken, targetId: mine });
    g = attack(g, [mine], [theirs]);
    expect(g.cards[theirs]!.tapped).toBe(true);
    expect(g.cards[mine]!.counters["+1/+1"] ?? 0).toBe(0);
  });
});

describe("Brave the Elements", () => {
  it("les créatures blanches que tu contrôles gagnent la protection contre la couleur choisie jusqu'à la fin du tour", () => {
    let g = newTestGame(2);
    let spell: string, white: string, green: string;
    [g, white] = put(g, "p1", creature("Blanche", "2", "2", { colors: ["W"], manaCost: "{W}" }), 0);
    [g, green] = put(g, "p1", creature("Verte", "2", "2", { colors: ["G"], manaCost: "{G}" }), 0);
    g = structuredClone(g);
    const id = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = { ...real("Brave the Elements"), id: g.cards[id]!.cardId, manaCost: "" };
    spell = id;
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    g = act(g, "p1", { type: "chooseReplacement", optionId: "red" });
    g = resolveAll(g);
    const prot = (c: string) => (g.continuousEffects ?? []).some((e) => e.affected.includes(c) && e.mod.kind === "keywords" && e.mod.keywords.includes("protection from red"));
    expect(prot(white)).toBe(true);
    expect(prot(green)).toBe(false);
  });
});

describe("Grand Abolisher", () => {
  it("pendant ton tour, les adversaires ne peuvent pas lancer de sort ni activer les capacités d'un artefact, d'une créature ou d'un enchantement", () => {
    let g = newTestGame(2);
    let bell: string;
    [g] = put(g, "p1", real("Grand Abolisher"), 0);
    [g, bell] = put(g, "p2", fakeCard("Cloche", { typeLine: "Artifact", oracleText: "{T}: You gain 1 life." }), 0);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    expect(refuse(g, "p2", { type: "activateAbility", cardId: bell, index: 0 })).toMatch(/Grand Abolisher/);
    // Pendant son propre tour, l'adversaire active normalement.
    g = structuredClone(g);
    g.turn.activePlayerId = "p2";
    g = act(g, "p2", { type: "activateAbility", cardId: bell, index: 0 });
    expect(g.players.p2!.life).toBeGreaterThanOrEqual(40);
  });
});

const plains = (name: string) => fakeCard(name, { typeLine: "Basic Land — Plains", manaCost: "", manaValue: 0 });
const pendingChoice = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);

/** Les n premières cartes de la bibliothèque du joueur deviennent des Plaines. */
function plainsOnTop(g: GameState, playerId: string, n: number): [GameState, string[]] {
  g = structuredClone(g);
  const ids = g.players[playerId]!.zones.library.slice(0, n);
  ids.forEach((id, i) => (g.cardData[g.cards[id]!.cardId] = { ...plains(`Plaine ${i}`), id: g.cards[id]!.cardId }));
  return [g, ids];
}

/** Résout la pile : accepte les « may » (`accept`), répond aux choix de cartes avec la première carte proposée parmi `picks`. */
function drive(g: GameState, picks: string[] = [], accept = true, max = 30): GameState {
  for (let i = 0; i < max && g.stack.length > 0 && g.priority; i++) {
    const deciding = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    const choosing = pendingChoice(g);
    if (deciding) g = act(g, deciding.controllerId, { type: "decideOptional", cardId: deciding.instanceId, accept });
    else if (choosing) g = act(g, choosing.cardChoice!.playerId ?? choosing.controllerId, { type: "chooseCards", cardId: choosing.instanceId, cardIds: picks.length > 0 ? [picks.shift()!] : [] });
    else if (g.replacementChoice) break;
    else g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}

describe("Claim Jumper", () => {
  it("si un adversaire a plus de terrains, tu cherches une Plaine, puis une seconde tant que c'est encore vrai", () => {
    let g = newTestGame(2);
    let ids: string[];
    [g, ids] = plainsOnTop(g, "p1", 2);
    // p2 contrôle trois terrains, p1 aucun.
    for (let i = 0; i < 3; i++) [g] = put(g, "p2", fakeCard(`Terrain ${i}`, { typeLine: "Land" }), 0);
    [g] = enter(g, "p1", real("Claim Jumper"));
    g = drive(g, [...ids]);
    expect(ids.map((id) => g.cards[id]!.zone)).toEqual(["battlefield", "battlefield"]);
    expect(ids.every((id) => g.cards[id]!.tapped)).toBe(true);
  });

  it("la seconde recherche n'a pas lieu si la première a rétabli l'égalité de terrains", () => {
    let g = newTestGame(2);
    let ids: string[];
    [g, ids] = plainsOnTop(g, "p1", 2);
    [g] = put(g, "p2", fakeCard("Terrain", { typeLine: "Land" }), 0);
    [g] = enter(g, "p1", real("Claim Jumper"));
    g = drive(g, [ids[0]!]);
    expect(pendingChoice(g)).toBeUndefined();
    expect(g.cards[ids[0]!]!.zone).toBe("battlefield");
    // Le mélange renomme les cartes de la bibliothèque : on les retrouve par leur nom.
    expect(g.players.p1!.zones.library.filter((id) => /^Plaine/.test(g.cardData[g.cards[id]!.cardId]!.name))).toHaveLength(1);
  });

  it("rien ne se passe si aucun adversaire n'a plus de terrains", () => {
    let g = newTestGame(2);
    [g] = enter(g, "p1", real("Claim Jumper"));
    expect(g.stack).toHaveLength(0);
  });
});

describe("Archaeomancer's Map", () => {
  const setup = (): [GameState, string] => {
    let g = newTestGame(2);
    [g] = put(g, "p1", real("Archaeomancer's Map"), 0);
    g = structuredClone(g);
    const land = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[land]!.cardId] = { ...fakeCard("Plaine en main", { typeLine: "Basic Land — Plains", manaCost: "" }), id: g.cards[land]!.cardId };
    return [g, land];
  };

  it("un terrain adverse arrive et l'adversaire en contrôle plus que toi : tu peux mettre un terrain de ta main sur le champ de bataille", () => {
    let [g, land] = setup();
    [g] = enter(g, "p2", fakeCard("Terrain adverse", { typeLine: "Land", manaCost: "" }));
    g = drive(g, [land]);
    expect(g.cards[land]!.zone).toBe("battlefield");
  });

  it("aucun déclenchement si l'adversaire ne contrôle pas plus de terrains que toi", () => {
    let [g, land] = setup();
    [g] = put(g, "p1", fakeCard("Mon terrain", { typeLine: "Land", manaCost: "" }), 1);
    [g] = enter(g, "p2", fakeCard("Terrain adverse", { typeLine: "Land", manaCost: "" }));
    g = drive(g, [land]);
    expect(g.cards[land]!.zone).toBe("hand");
  });
});

describe("Dazzling Theater // Prop Room", () => {
  it("Prop Room : tes créatures se dégagent pendant l'étape de dégagement de chaque autre joueur", () => {
    let g = newTestGame(2);
    let creatureId: string;
    // Le Théâtre (face Prop Room) est un permanent : on lit directement son statique.
    let room: string;
    [g, room] = put(g, "p1", real("Dazzling Theater // Prop Room"), 0);
    // Seule la porte déverrouillée (Prop Room, la seconde) compte.
    setRoomDoors(g, g.cards[room]!, [false, true]);
    [g, creatureId] = put(g, "p1", creature("Fidèle", "1", "1"), 0);
    g.cards[creatureId]!.tapped = true;
    g = act(g, "p1", { type: "passTurn" });
    // Pendant l'étape de dégagement de p2, la créature de p1 se dégage.
    expect(g.cards[creatureId]!.tapped).toBe(false);
  });
});

describe("Assemble the Players", () => {
  const setup = (): [GameState, string] => {
    let g = newTestGame(2);
    [g] = put(g, "p1", real("Assemble the Players"), 0);
    g = structuredClone(g);
    const top = g.players.p1!.zones.library[0]!;
    return [g, top];
  };
  const asCreature = (g: GameState, id: string, power: string): GameState => {
    g.cardData[g.cards[id]!.cardId] = { ...creature("Petite bête", power, "2"), id: g.cards[id]!.cardId, manaCost: "" };
    return g;
  };

  it("tu peux lancer depuis le dessus de ta bibliothèque une créature de force 2 ou moins, une seule fois par tour", () => {
    let [g, top] = setup();
    g = asCreature(g, top, "2");
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = act(g, "p1", { type: "castSpell", cardId: top });
    g = resolveAll(g);
    expect(g.cards[top]!.zone).toBe("battlefield");
    // Une seconde créature du dessus : plus de permission ce tour-ci.
    const next = g.players.p1!.zones.library[0]!;
    g = asCreature(g, next, "1");
    expect(refuse(g, "p1", { type: "castSpell", cardId: next })).toBeTruthy();
  });

  it("refuse une créature de force 3 depuis le dessus de la bibliothèque", () => {
    let [g, top] = setup();
    g = asCreature(g, top, "3");
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    expect(refuse(g, "p1", { type: "castSpell", cardId: top })).toBeTruthy();
  });
});

describe("Couleur en tête de phrase (correction de lecture)", () => {
  it("« White creatures you control get +2/+0 » est lue comme une couleur, pas comme un sous-type « White »", () => {
    const parsed = parseSpellEffects("White creatures you control get +2/+0 until end of turn.", "Test");
    const effect = parsed.effects[0] as { type: string; filter: { colors?: string[]; subtype?: string } };
    expect(effect.type).toBe("grantAll");
    expect(effect.filter.colors).toEqual(["W"]);
    expect(effect.filter.subtype).toBeUndefined();
  });
});
