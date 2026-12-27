import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";
import { currentTypeLine } from "../src/reducer.js";
import { abilitiesOfCard } from "../src/triggers.js";
import { coupNuisible } from "../src/ia/bot-test.js";
import deck from "./belakor-oracle.json" with { type: "json" };

// Deck Be'lakor, the Dark Master : les 11 cartes du Prompt moteur (Oracle exact de Scryfall), lecture et comportement.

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string; faces?: unknown };

/** Valeur de mana d'un coût (« {X} » vaut 0). */
const mv = (cost: string) => [...cost.matchAll(/\{([^}]+)\}/g)].reduce((n, m) => n + (/^\d+$/.test(m[1]!) ? parseInt(m[1]!, 10) : m[1] === "X" ? 0 : 1), 0);

function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name || d.name.split(" // ")[0] === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    manaValue: mv((c.manaCost ?? "").split(" // ").join("")),
    colors: [...new Set((c.manaCost ?? "").match(/[WUBRG]/g) ?? [])],
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...(c.loyalty ? { loyalty: c.loyalty } : {}),
    ...(c.faces ? { faces: (c.faces as NonNullable<CardData["faces"]>).map((f, i) => ({ ...f, manaCost: (c.manaCost ?? "").split(" // ")[i] ?? "" })) } : {}),
  });
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice && !g.pendingCast && !g.stack.some((id) => g.cards[id]?.cardChoice); i++) {
    if (g.triggerOrder?.length) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
    else g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
function settle(g: GameState, max = 60, pick?: (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice || g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.newTargets || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.stack.some((id) => g.cards[id]?.modes && !g.cards[id]!.modes!.chosen)) return g;
    if (g.triggerOrder?.length) {
      const ids = [...g.triggerOrder[0]!.ids];
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids });
      continue;
    }
    const scry = g.stack.map((id) => g.cards[id]!).find((c) => c.scry && !c.scry.done);
    if (scry) {
      const shown = g.players[scry.controllerId]!.zones.library.slice(0, scry.scry!.count);
      g = act(g, scry.controllerId, { type: "scry", cardId: scry.instanceId, top: shown, bottom: [] });
      continue;
    }
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (waiting) {
      g = act(g, waiting.controllerId, { type: "chooseTargets", cardId: waiting.instanceId, targets: pick?.(waiting) ?? [] });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const card = (id: string) => ({ kind: "card" as const, id });
const player = (id: string) => ({ kind: "player" as const, id });
const bear = (name = "Ours", subtype = "Bear") => fakeCard(name, { typeLine: `Creature — ${subtype}`, power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2, colors: ["G"] });
const blue = (name = "Esprit bleu") => fakeCard(name, { typeLine: "Creature — Spirit", power: "1", toughness: "1", manaCost: "{U}", manaValue: 1, colors: ["U"] });
const land = (name = "Montagne") => fakeCard(name, { typeLine: "Basic Land — Mountain", oracleText: "{T}: Add {R}." });
const eclair = fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "~ deals 2 damage to any target." });
const cout = (data: CardData) => data.manaCost.replace(/\{(\d+)\}/g, (_, n) => "C".repeat(parseInt(n, 10))).replace(/\{X\}/g, "");
const cast = (g: GameState, playerId: string, data: CardData, extra: Partial<Extract<GameAction, { type: "castSpell" }>> = {}, n = 0, plus = ""): [GameState, string] => {
  let id: string;
  [g, id] = inHand(g, playerId, data, n);
  g = mana(g, playerId, cout(data) + plus);
  return [act(g, playerId, { type: "castSpell", cardId: id, ...extra } as GameAction), id];
};
/** Répond à la question posée pendant une résolution, par l'identifiant ou le libellé de l'option. */
const reply = (g: GameState, playerId: string, option: string | RegExp) => {
  const q = g.replacementChoice!;
  expect(q?.playerId).toBe(playerId);
  const o = q.options.find((x) => (typeof option === "string" ? x.id === option : option.test(x.label)))!;
  expect(o).toBeTruthy();
  return settle(act(g, playerId, { type: "chooseReplacement", optionId: o.id }));
};
const accept = (g: GameState, yes = true) => {
  const d = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision)!;
  expect(d).toBeTruthy();
  return settle(act(g, d.controllerId, { type: "decideOptional", cardId: d.instanceId, accept: yes }));
};
const field = (g: GameState, playerId: string, name: string) => g.players[playerId]!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => g.cardData[c.cardId]!.name === name);
const zone = (g: GameState, id: string) => g.cards[id]?.zone;
const abilityIndex = (g: GameState, id: string, re: RegExp) => abilitiesOfCard(g, g.cards[id]!).activated.findIndex((a) => re.test(a.text));
const attackWith = (g: GameState, playerId: string, ids: string[], defender: string) => {
  g = act(g, playerId, { type: "nextStep", to: "declareAttackers" });
  return act(g, playerId, { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender })) });
};
const names = (g: GameState, ids: string[]) => ids.map((id) => g.cardData[g.cards[id]!.cardId]!.name);

/** Coche des modes d'une capacité modale déclenchée. */
const modes = (g: GameState, ...m: number[]) => {
  const c = g.stack.map((id) => g.cards[id]!).find((x) => x.modes && !x.modes.chosen)!;
  expect(c).toBeTruthy();
  return { type: "chooseModes", cardId: c.instanceId, modes: m } as GameAction;
};
/** Met une carte de la main dans une autre zone de son propriétaire. */
const envoyer = (g: GameState, playerId: string, data: CardData, to: "graveyard" | "library", n = 0): [GameState, string] => {
  let id: string;
  [g, id] = inHand(g, playerId, data, n);
  return [act(g, playerId, { type: "moveCard", cardId: id, to, force: true } as GameAction), id];
};
const demon = (name = "Démon") => fakeCard(name, { typeLine: "Creature — Demon", power: "5", toughness: "5", manaCost: "{4}{B}", manaValue: 5, colors: ["B"] });
const mort = fakeCard("Mort", { typeLine: "Instant", manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText: "Destroy target permanent." });
const taille = (g: GameState, id: string) => { const s = creatureStats(g, g.cards[id]!)!; return [s.power, s.toughness]; };

describe("Be'lakor : support", () => {
  it("les 11 cartes du prompt sont entièrement gérées", () => {
    const notFull = (deck as OracleCard[]).filter((c) => cardSupport(real(c.name)).level !== "full").map((c) => `${c.name} : ${cardSupport(real(c.name)).unknown?.join(" | ")}`);
    expect(notFull).toEqual([]);
    expect((deck as OracleCard[]).length).toBe(11);
  });
});

describe("Balor : chaque mode vise un joueur différent", () => {
  it("deux adversaires : deux modes au plus, et jamais le même joueur deux fois", () => {
    let g = toMain(newTestGame(3));
    let b: string;
    [g, b] = put(g, "p1", real("Balor"));
    [g] = put(g, "p3", fakeCard("Relique"));
    g = settle(attackWith(g, "p1", [b], "p2"));
    expect(refuse(g, "p1", modes(g, 0, 1, 2))).toMatch(/joueur différent/);
    g = act(g, "p1", modes(g, 1, 2));
    const cap = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets)!;
    expect(refuse(g, "p1", { type: "chooseTargets", cardId: cap.instanceId, targets: [player("p3"), player("p3")] })).toMatch(/deux fois|différent/);
    const [vie, main] = [g.players.p2!.life, g.players.p2!.zones.hand.length];
    g = settle(act(g, "p1", { type: "chooseTargets", cardId: cap.instanceId, targets: [player("p3"), player("p2")] }));
    expect(field(g, "p3", "Relique")).toHaveLength(0);
    expect(g.players.p2!.life).toBe(vie - main);
  });
  it("un seul adversaire : un seul mode ; il pioche trois cartes puis en défausse trois au hasard", () => {
    let g = toMain(newTestGame(2));
    let b: string;
    [g, b] = put(g, "p1", real("Balor"));
    g = settle(attackWith(g, "p1", [b], "p2"));
    expect(refuse(g, "p1", modes(g, 0, 2))).toMatch(/joueur différent/);
    const [main, cim] = [g.players.p2!.zones.hand.length, g.players.p2!.zones.graveyard.length];
    g = settle(act(g, "p1", modes(g, 0)), 60, () => [player("p2")]);
    expect(g.players.p2!.zones.hand).toHaveLength(main);
    expect(g.players.p2!.zones.graveyard).toHaveLength(cim + 3);
  });
});

describe("Lord Xander, the Collector", () => {
  it("à l'arrivée, l'adversaire visé défausse la moitié de sa main, arrondie en dessous", () => {
    let g = toMain(newTestGame(2));
    const n = g.players.p2!.zones.hand.length;
    expect(n % 2).toBe(1);
    [g] = put(g, "p1", real("Lord Xander, the Collector"));
    g = settle(g, 60, () => [player("p2")]);
    for (let i = 0; i < 9 && g.replacementChoice; i++) g = settle(act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: g.replacementChoice.options[0]!.id }));
    for (let i = 0; i < 9 && g.stack.some((id) => g.cards[id]?.cardChoice); i++) {
      const c = g.stack.map((id) => g.cards[id]!).find((x) => x.cardChoice)!;
      expect(c.cardChoice!.playerId).toBe("p2");
      expect(c.cardChoice!.min).toBe(Math.floor(n / 2));
      g = settle(act(g, "p2", { type: "chooseCards", cardId: c.instanceId, cardIds: g.players.p2!.zones.hand.slice(0, Math.floor(n / 2)) }));
    }
    expect(g.players.p2!.zones.hand).toHaveLength(n - Math.floor(n / 2));
  });
  it("à l'attaque, le joueur attaqué meule la moitié de sa bibliothèque, pas les autres", () => {
    let g = toMain(newTestGame(3));
    let x: string;
    [g, x] = put(g, "p1", real("Lord Xander, the Collector"));
    g.stack = [];
    const [a, b] = [g.players.p2!.zones.library.length, g.players.p3!.zones.library.length];
    g = settle(attackWith(g, "p1", [x], "p3"));
    expect(g.players.p2!.zones.library).toHaveLength(a);
    expect(g.players.p3!.zones.library).toHaveLength(Math.ceil(b / 2));
  });
});

describe("Patriarch's Bidding", () => {
  it("chacun choisit un type ; tous les types choisis reviennent, pour tous les joueurs", () => {
    let g = toMain(newTestGame(3));
    let d1: string, o1: string, e2: string, d2: string, s3: string;
    [g, d1] = envoyer(g, "p1", demon(), "graveyard");
    [g, o1] = envoyer(g, "p1", bear(), "graveyard");
    [g, e2] = envoyer(g, "p2", blue(), "graveyard");
    [g, d2] = envoyer(g, "p2", demon("Démon B"), "graveyard");
    [g, s3] = envoyer(g, "p3", bear("Elfe", "Elf"), "graveyard");
    [g] = cast(g, "p1", real("Patriarch's Bidding"));
    g = settle(g);
    g = reply(g, "p1", "Demon");
    g = reply(g, "p2", "Spirit");
    g = reply(g, "p3", "Demon");
    expect([d1, e2, d2].map((id) => zone(g, id))).toEqual(["battlefield", "battlefield", "battlefield"]);
    expect(g.cards[d2]!.controllerId).toBe("p2");
    expect([o1, s3].map((id) => zone(g, id))).toEqual(["graveyard", "graveyard"]);
  });
});

describe("Gyruda, Doom of Depths", () => {
  it("chacun meule quatre cartes ; une créature de valeur paire de n'importe qui arrive sous mon contrôle", () => {
    let g = toMain(newTestGame(2));
    g = structuredClone(g);
    const lib = (p: string, n: number, data: CardData) => {
      const id = g.players[p]!.zones.library[n]!;
      g.cardData[g.cards[id]!.cardId] = { ...data, id: g.cards[id]!.cardId };
      return id;
    };
    const pair = lib("p2", 1, bear("Ours pair"));
    const pair2 = lib("p1", 0, bear("Ours pair B"));
    const impair = lib("p2", 2, demon());
    const [a, b] = [g.players.p1!.zones.library.length, g.players.p2!.zones.library.length];
    [g] = put(g, "p1", real("Gyruda, Doom of Depths"));
    g = settle(g);
    // La carte de valeur impaire n'est pas proposée, et « Put a creature card » n'est pas facultatif.
    expect(g.replacementChoice!.options.map((o) => o.id).sort()).toEqual([pair, pair2].sort());
    g = reply(g, "p1", pair);
    expect([g.players.p1!.zones.library.length, g.players.p2!.zones.library.length]).toEqual([a - 4, b - 4]);
    expect(zone(g, pair)).toBe("battlefield");
    expect(g.cards[pair]!.controllerId).toBe("p1");
    expect([pair2, impair].map((id) => zone(g, id))).toEqual(["graveyard", "graveyard"]);
  });
});

describe("Demonic Counsel", () => {
  const chercher = (delire: boolean) => {
    let g = toMain(newTestGame(2));
    [g] = envoyer(g, "p1", demon(), "library");
    [g] = envoyer(g, "p1", fakeCard("Relique"), "library");
    if (delire) for (const t of ["Artifact", "Enchantment", "Instant", "Basic Land — Swamp"]) [g] = envoyer(g, "p1", fakeCard(`Cim ${t}`, { typeLine: t }), "graveyard");
    [g] = cast(g, "p1", real("Demonic Counsel"));
    g = settle(g);
    const c = g.stack.map((id) => g.cards[id]!).find((x) => x.cardChoice)!;
    // Une carte mise en bibliothèque change d'identifiant : on la retrouve par son nom.
    const id = (nom: string) => g.players.p1!.zones.library.find((x) => g.cardData[g.cards[x]!.cardId]!.name === nom)!;
    return { g, d: id("Démon"), r: id("Relique"), c };
  };
  it("sans délire : seulement une carte de Démon", () => {
    const { g, d, r, c } = chercher(false);
    expect(refuse(g, "p1", { type: "chooseCards", cardId: c.instanceId, cardIds: [r] })).toBeTruthy();
    const fin = settle(act(g, "p1", { type: "chooseCards", cardId: c.instanceId, cardIds: [d] }));
    expect(zone(fin, d)).toBe("hand");
    expect(fin.stack).toHaveLength(0);
  });
  it("avec quatre types de cartes au cimetière : n'importe quelle carte, à la place (une seule recherche)", () => {
    const { g, r, c } = chercher(true);
    const fin = settle(act(g, "p1", { type: "chooseCards", cardId: c.instanceId, cardIds: [r] }));
    expect(zone(fin, r)).toBe("hand");
    expect(fin.stack).toHaveLength(0);
  });
});

describe("Magnus the Red", () => {
  it("blesse un joueur : un jeton Spawn 3/3, qui réduit les éphémères et rituels de {1}, pas les créatures", () => {
    let g = toMain(newTestGame(2));
    let m: string, id: string;
    [g, m] = put(g, "p1", real("Magnus the Red"));
    g = settle(attackWith(g, "p1", [m], "p2"));
    g = settle(advanceUntil(g, (s) => s.turn.step === "main2" || s.stack.length > 0));
    const jeton = g.players.p1!.zones.battlefield.map((x) => g.cards[x]!).find((c) => c.isToken)!;
    expect(currentTypeLine(g, jeton)).toMatch(/Spawn/);
    expect(taille(g, jeton.instanceId)).toEqual([3, 3]);
    g = settle(advanceUntil(g, (s) => s.turn.step === "main2"));
    const rituel = fakeCard("Rituel", { typeLine: "Sorcery", manaCost: "{1}{R}", manaValue: 2, colors: ["R"], oracleText: "You gain 1 life." });
    [g, id] = inHand(g, "p1", rituel);
    g = mana(g, "p1", "R");
    g = settle(act(g, "p1", { type: "castSpell", cardId: id }));
    expect(zone(g, id)).toBe("graveyard");
    [g, id] = inHand(g, "p1", bear());
    g = mana(g, "p1", "G");
    expect(refuse(g, "p1", { type: "castSpell", cardId: id })).toMatch(/mana/i);
  });
});

describe("Hall of Echoes", () => {
  it("copie une légendaire sans règle des légendes ce tour, puis redevient un terrain", () => {
    let g = toMain(newTestGame(2));
    let h: string, l: string;
    const legende = { ...demon("Seigneur"), typeLine: "Legendary Creature — Demon" };
    [g, h] = put(g, "p1", real("Hall of Echoes"));
    [g, l] = put(g, "p1", legende);
    g = mana(g, "p1", "CCCCC");
    g = settle(act(g, "p1", { type: "activateAbility", cardId: h, index: abilityIndex(g, h, /becomes a copy/), targets: [card(l)] }));
    expect(field(g, "p1", "Seigneur")).toHaveLength(2);
    expect(g.legendChoices ?? []).toHaveLength(0);
    expect(taille(g, h)).toEqual([5, 5]);
    expect(currentTypeLine(g, g.cards[h]!)).not.toMatch(/Land/);
    g = endTurn(g, "p1");
    expect([zone(g, h), zone(g, l)]).toEqual(["battlefield", "battlefield"]);
    expect(currentTypeLine(g, g.cards[h]!)).toMatch(/Land/);
    expect(g.sansRegleLegendesTour).toBeUndefined();
  });
});

describe("Prince of Thralls", () => {
  const detruire = (vie?: number) => {
    let g = toMain(newTestGame(3));
    let x: string;
    [g] = put(g, "p1", real("Prince of Thralls"));
    [g, x] = put(g, "p2", fakeCard("Relique"));
    if (vie !== undefined) g.players.p2!.life = vie;
    [g] = cast(g, "p1", mort, { targets: [card(x)] }, 1);
    return { g: settle(g), x };
  };
  it("l'adversaire qui le contrôlait paie 3 PV, ou la carte arrive sous mon contrôle", () => {
    const { g, x } = detruire();
    const cap = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision)!;
    expect(cap.ability!.decider).toBe("p2");
    const repondre = (accept: boolean) => settle(act(g, "p2", { type: "decideOptional", cardId: cap.instanceId, accept }));
    const paye = repondre(true);
    expect(paye.players.p2!.life).toBe(g.players.p2!.life - 3);
    expect(zone(paye, x)).toBe("graveyard");
    const refus = repondre(false);
    expect(refus.players.p2!.life).toBe(g.players.p2!.life);
    expect(zone(refus, x)).toBe("battlefield");
    expect([refus.cards[x]!.controllerId, refus.cards[x]!.ownerId]).toEqual(["p1", "p2"]);
  });
  it("avec moins de 3 PV, l'adversaire ne peut pas payer (119.4)", () => {
    const { g } = detruire(2);
    const cap = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision)!;
    expect(refuse(g, "p2", { type: "decideOptional", cardId: cap.instanceId, accept: true })).toBeTruthy();
  });
  it("mes propres permanents ne déclenchent rien", () => {
    let g = toMain(newTestGame(2));
    let x: string;
    [g] = put(g, "p1", real("Prince of Thralls"));
    [g, x] = put(g, "p1", fakeCard("Relique"));
    [g] = cast(g, "p1", mort, { targets: [card(x)] }, 1);
    g = settle(g);
    expect(zone(g, x)).toBe("graveyard");
    expect(g.stack).toHaveLength(0);
  });
});

describe("Madame Null, Power Broker", () => {
  const arriver = () => {
    let g = toMain(newTestGame(2));
    let x: string;
    [g] = put(g, "p1", real("Madame Null, Power Broker"));
    [g, x] = put(g, "p1", demon());
    return { g: settle(g), x };
  };
  it("payer des PV égaux à la force : autant de marqueurs +1/+1 sur la créature arrivée", () => {
    let { g, x } = arriver();
    const vie = g.players.p1!.life;
    expect(g.replacementChoice!.what).toMatch(/5 PV/);
    g = reply(g, "p1", "yes");
    expect(g.players.p1!.life).toBe(vie - 5);
    expect(taille(g, x)).toEqual([10, 10]);
  });
  it("refuser : ni perte ni marqueur", () => {
    let { g, x } = arriver();
    const vie = g.players.p1!.life;
    g = reply(g, "p1", "no");
    expect(g.players.p1!.life).toBe(vie);
    expect(taille(g, x)).toEqual([5, 5]);
  });
});

describe("Sanctum of Eternity", () => {
  it("renvoie en main un commandant que je possède, pendant mon tour seulement ; pas une autre créature", () => {
    let g = toMain(newTestGame(2));
    let s: string, o: string;
    [g, s] = put(g, "p1", real("Sanctum of Eternity"));
    [g, o] = put(g, "p1", bear());
    const c = g.players.p1!.zones.command[0]!;
    g = act(g, "p1", { type: "moveCard", cardId: c, to: "battlefield", force: true } as GameAction);
    const index = abilityIndex(g, s, /Return target commander/);
    g = mana(g, "p1", "CC");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: s, index, targets: [card(o)] })).toBeTruthy();
    // 903.9b : son propriétaire peut le mettre en zone de commandement à la place.
    const apres = reply(settle(act(g, "p1", { type: "activateAbility", cardId: s, index, targets: [card(c)] })), "p1", "stay");
    expect(zone(apres, c)).toBe("hand");
    g = act(endTurn(g, "p1"), "p2", { type: "nextStep", to: "main1" });
    g = mana(g, "p1", "CC");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: s, index, targets: [card(c)] })).toBeTruthy();
  });
});
