import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame, nextStepNoBlocks } from "./helpers.js";
import { currentTypeLine } from "../src/reducer.js";
import { characteristics } from "../src/layers.js";
import { restrictionFits } from "../src/reducer-mana.js";
import { abilitiesOfCard } from "../src/triggers.js";
import deck from "./atraxa-planeswalker-oracle.json" with { type: "json" };

// Deck Atraxa, Planeswalker : les neuf cartes ajoutées (Oracle exact de Scryfall).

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
let firstTrigger: RegExp | undefined;
/** Fait avancer la partie : ordre des déclencheurs, cibles « up to » laissées vides, regards gardés dessus, priorité. */
function settle(g: GameState, max = 60, pick?: (c: GameState["cards"][string]) => { kind: "card" | "player"; id: string }[] | undefined): GameState {
  for (let i = 0; i < max; i++) {
    if (g.replacementChoice || g.pendingCast || g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.ability?.awaitingDecision)) return g;
    if (g.triggerOrder?.length) {
      const ids = [...g.triggerOrder[0]!.ids];
      // Ordre choisi (603.3b) : les capacités dont le texte correspond à `firstTrigger` se résolvent d'abord.
      if (firstTrigger) ids.sort((a, b) => Number(firstTrigger!.test(g.cards[b]!.ability?.text ?? "")) - Number(firstTrigger!.test(g.cards[a]!.ability?.text ?? "")));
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
/** Jusqu'à la phase principale du prochain tour de p1 (chapitres de saga, entretien). */
function nextMainP1(g: GameState, pick?: Parameters<typeof settle>[2]): GameState {
  g = endTurn(settle(g), "p1");
  for (let i = 0; i < 30 && !(g.turn.activePlayerId === "p1" && g.turn.step === "main1" && g.stack.length === 0); i++) {
    g = settle(g, 60, pick);
    if (g.turn.activePlayerId !== "p1") g = endTurn(g, g.turn.activePlayerId);
    else if (g.stack.length === 0 && g.turn.step !== "main1") g = act(g, "p1", { type: "nextStep" });
  }
  return settle(g, 60, pick);
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const card = (_g: GameState, id: string) => ({ kind: "card" as const, id });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });
const creaturePower = (g: GameState, id: string) => creatureStats(g, g.cards[id]!).power;
const pending = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;

const castFree = (g: GameState, playerId: string, data: CardData, extra: Partial<Extract<GameAction, { type: "castSpell" }>> = {}): [GameState, string] => {
  let id: string;
  [g, id] = inHand(g, playerId, data);
  g = mana(g, playerId, data.manaCost.replace(/\{(\d+)\}/g, (_, n) => "C".repeat(parseInt(n, 10))).replace(/\{X\}/g, ""));
  g = act(g, playerId, { type: "castSpell", cardId: id, ...extra } as GameAction);
  return [g, id];
};
const answer = (g: GameState, option: 1 | 2) => {
  const p = pending(g);
  return act(g, p.cardChoice!.playerId ?? p.controllerId, { type: "chooseCards", cardId: p.instanceId, cardIds: [`choix:Option ${option}`] });
};
/** Jusqu'au début du combat de p1 (déclencheurs « at the beginning of combat on your turn »). */
function toCombat(g: GameState): GameState {
  for (let i = 0; i < 5 && g.turn.step !== "beginCombat"; i++) g = act(g, "p1", { type: "nextStep" });
  return settle(g);
}


function attackWith(g: GameState, playerId: string, ids: string[], defender: string): GameState {
  g = act(g, playerId, { type: "nextStep", to: "declareAttackers" });
  return act(g, playerId, { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender })) });
}
const choose = (g: GameState, ids: string[]) => {
  const p = pending(g);
  return act(g, p.cardChoice!.playerId ?? p.controllerId, { type: "chooseCards", cardId: p.instanceId, cardIds: ids });
};

/** Répond « oui » (ou « non ») à la capacité facultative en attente. */
const accept = (g: GameState, yes = true) => {
  const d = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision)!;
  return act(g, d.controllerId, { type: "decideOptional", cardId: d.instanceId, accept: yes });
};
const loyalty = (g: GameState, id: string) => g.cards[id]!.counters.loyalty ?? 0;
const counters = (g: GameState, id: string, kind: string) => g.cards[id]!.counters[kind] ?? 0;
const pw = (name = "Marcheur", loy = "3") => fakeCard(name, { typeLine: "Legendary Planeswalker — Testeur", loyalty: loy, manaCost: "{3}", manaValue: 3, oracleText: "+1: You gain 1 life.\n−1: Draw a card." });

const withLoyalty = (g: GameState, id: string, n: number) => {
  g = structuredClone(g);
  g.cards[id]!.counters.loyalty = n;
  return g;
};
const land = (name = "Montagne") => fakeCard(name, { typeLine: "Basic Land — Mountain", oracleText: "{T}: Add {R}." });
const instant = (name = "Éclair", cost = "{R}", text = "~ deals 2 damage to any target.") => fakeCard(name, { typeLine: "Instant", manaCost: cost, manaValue: mv(cost), oracleText: text });


/** Remplace la carte du dessus de la bibliothèque du joueur par la carte donnée. */
function withLibraryCard(g: GameState, playerId: string, data: CardData): GameState {
  g = structuredClone(g);
  const top = g.players[playerId]!.zones.library[0]!;
  g.cardData[g.cards[top]!.cardId] = { ...data, id: g.cards[top]!.cardId };
  return g;
}

/** Carth arrive : « look at the top seven … » : on ne garde rien. */
const declineCarth = (g: GameState) => {
  g = settle(g);
  for (let i = 0; i < 4 && g.stack.some((id) => g.cards[id]?.cardChoice); i++) g = settle(choose(g, []));
  return g;
};
const typesOf = (g: GameState, id: string) => characteristics(g, g.cards[id]!).types;
const abilityIndex = (g: GameState, id: string, re: RegExp) => abilitiesOfCard(g, g.cards[id]!).activated.findIndex((a) => re.test(a.text));
const activate = (g: GameState, id: string, re: RegExp, targets?: { kind: "card" | "player"; id: string }[]) => {
  const index = abilityIndex(g, id, re);
  expect(index).toBeGreaterThanOrEqual(0);
  return settle(act(g, "p1", { type: "activateAbility", cardId: id, index, ...(targets ? { targets } : {}) }));
};

describe("Atraxa, Planeswalker : support", () => {
  it("les neuf cartes ajoutées sont entièrement gérées", () => {
    const notFull = (deck as OracleCard[]).filter((c) => cardSupport(real(c.name)).level !== "full").map((c) => `${c.name} : ${cardSupport(real(c.name)).unknown?.join(" | ")}`);
    expect(notFull).toEqual([]);
    expect((deck as OracleCard[]).length).toBe(9);
  });
});

describe("Compléaté (702.150) : symboles phyrexians payés en PV", () => {
  it("deux PV payés pour {G/U/P} : le planeswalker arrive avec deux marqueurs de moins", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", real("Tamiyo, Compleated Sage"));
    g = mana(g, "p1", "CCGU");
    const life = g.players.p1!.life;
    g = settle(act(g, "p1", { type: "castSpell", cardId: id }));
    expect(g.players.p1!.life).toBe(life - 2);
    expect(g.cards[id]!.zone).toBe("battlefield");
    expect(loyalty(g, id)).toBe(3);
  });
  it("payé en mana : la loyauté imprimée", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", real("Tamiyo, Compleated Sage"));
    g = mana(g, "p1", "CCGGU");
    const life = g.players.p1!.life;
    g = settle(act(g, "p1", { type: "castSpell", cardId: id }));
    expect(g.players.p1!.life).toBe(life);
    expect(loyalty(g, id)).toBe(5);
  });
  it("deux symboles payés en PV : quatre marqueurs de moins (Nissa)", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", real("Nissa, Ascended Animist"));
    g = mana(g, "p1", "CCCGG");
    const life = g.players.p1!.life;
    g = settle(act(g, "p1", { type: "castSpell", cardId: id }));
    expect(g.players.p1!.life).toBe(life - 4);
    expect(loyalty(g, id)).toBe(3);
  });
});

describe("Nissa, Ascended Animist", () => {
  it("+1 : un Horreur X/X où X est sa loyauté", () => {
    let g = toMain(newTestGame(2));
    let nissa: string;
    [g, nissa] = put(g, "p1", real("Nissa, Ascended Animist"));
    g = withLoyalty(g, nissa, 7);
    g = activate(g, nissa, /^\+1:/);
    const horror = g.players.p1!.zones.battlefield.map((i) => g.cards[i]!).find((c) => c.isToken && /Horror/.test(currentTypeLine(g, c)))!;
    expect(horror).toBeDefined();
    expect(creatureStats(g, horror).power).toBe(8);
    expect(creatureStats(g, horror).toughness).toBe(8);
  });
  it("−7 : +1/+1 par Forêt et piétinement jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let nissa: string, b: string;
    [g, nissa] = put(g, "p1", real("Nissa, Ascended Animist"));
    [g, b] = put(g, "p1", bear(), 1);
    for (const n of ["F1", "F2", "F3"]) [g] = put(g, "p1", fakeCard(n, { typeLine: "Basic Land — Forest", oracleText: "{T}: Add {G}." }), 2);
    g = withLoyalty(g, nissa, 7);
    g = activate(g, nissa, /^−7:/);
    expect(creaturePower(g, b)).toBe(2 + 3);
    expect(hasKeyword(g, g.cards[b]!, "Trample")).toBe(true);
  });
});

describe("Vraska, Betrayal's Sting", () => {
  it("−2 : la créature devient un artefact Trésor, perd ses autres types et capacités, et donne du mana", () => {
    let g = toMain(newTestGame(2));
    let vraska: string, victim: string;
    [g, vraska] = put(g, "p1", real("Vraska, Betrayal's Sting"));
    [g, victim] = put(g, "p2", fakeCard("Dragon", { typeLine: "Creature — Dragon", power: "4", toughness: "4", oracleText: "Flying", manaCost: "{4}{R}", manaValue: 5 }));
    g = withLoyalty(g, vraska, 6);
    g = activate(g, vraska, /^−2:/, [card(g, victim)]);
    expect(typesOf(g, victim)).toEqual(["Artifact"]);
    expect(currentTypeLine(g, g.cards[victim]!)).toMatch(/Treasure/);
    expect(hasKeyword(g, g.cards[victim]!, "Flying")).toBe(false);
    // Le Trésor est à l'adversaire : il s'engage et se sacrifie pour du mana de n'importe quelle couleur.
    const treasure = abilitiesOfCard(g, g.cards[victim]!).activated;
    expect(treasure.some((a) => /Add one mana of any color/i.test(a.text))).toBe(true);
  });
  it("−9 : complète à neuf marqueurs poison", () => {
    let g = toMain(newTestGame(2));
    let vraska: string;
    [g, vraska] = put(g, "p1", real("Vraska, Betrayal's Sting"));
    g = act(g, "p1", { type: "adjustPoison", playerId: "p2", delta: 3 });
    g = withLoyalty(g, vraska, 9);
    g = activate(g, vraska, /^−9:/, [{ kind: "player", id: "p2" }]);
    expect(g.players.p2!.poison).toBe(9);
  });
  it("−9 : aucun marqueur de plus si le joueur en a déjà neuf", () => {
    let g = toMain(newTestGame(2));
    let vraska: string;
    [g, vraska] = put(g, "p1", real("Vraska, Betrayal's Sting"));
    g = act(g, "p1", { type: "adjustPoison", playerId: "p2", delta: 9 });
    g = withLoyalty(g, vraska, 9);
    g = activate(g, vraska, /^−9:/, [{ kind: "player", id: "p2" }]);
    expect(g.players.p2!.poison).toBe(9);
  });
});

describe("Tamiyo, Compleated Sage −7", () => {
  it("crée le Carnet de Tamiyo (Livre artefact légendaire) : les sorts coûtent {2} de moins, {T} : piocher", () => {
    let g = toMain(newTestGame(2));
    let tamiyo: string;
    [g, tamiyo] = put(g, "p1", real("Tamiyo, Compleated Sage"));
    g = withLoyalty(g, tamiyo, 7);
    g = activate(g, tamiyo, /^−7:/);
    const book = g.players.p1!.zones.battlefield.map((i) => g.cards[i]!).find((c) => c.isToken && /Book/.test(currentTypeLine(g, c)))!;
    expect(book).toBeDefined();
    expect(currentTypeLine(g, book)).toMatch(/Legendary/);
    expect(g.cardData[book.cardId]!.name).toBe("Tamiyo's Notebook");
    // Un sort à {3} se lance avec {1} seulement.
    let spell: string;
    [g, spell] = inHand(g, "p1", instant("Éclair géant", "{3}", "You gain 1 life."));
    g = mana(g, "p1", "C");
    g = settle(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(g.cards[spell]!.zone).toBe("graveyard");
    // Le Carnet fait piocher.
    const hand = g.players.p1!.zones.hand.length;
    const notebook = abilityIndex(g, book.instanceId, /Draw a card/i);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: book.instanceId, index: notebook }));
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });
});

describe("Kasmina, Enigma Sage", () => {
  it("les autres planeswalkers du joueur ont les capacités de loyauté de Kasmina", () => {
    let g = toMain(newTestGame(2));
    let kasmina: string, other: string, theirs: string;
    [g, kasmina] = put(g, "p1", real("Kasmina, Enigma Sage"));
    [g, other] = put(g, "p1", pw(), 1);
    [g, theirs] = put(g, "p2", pw("Autre"));
    const own = abilitiesOfCard(g, g.cards[other]!).activated.map((a) => a.text);
    expect(own.some((t) => /^\+2: Scry 1/.test(t))).toBe(true);
    expect(own.some((t) => /^−X: Create a 0\/0/.test(t))).toBe(true);
    expect(abilitiesOfCard(g, g.cards[theirs]!).activated.some((a) => /Scry 1/.test(a.text))).toBe(false);
    expect(abilitiesOfCard(g, g.cards[kasmina]!).activated.length).toBeGreaterThan(0);
  });
  it("−8 : cherche un éphémère ou rituel qui partage une couleur, l'exile et peut le lancer gratuitement", () => {
    let g = toMain(newTestGame(2));
    let kasmina: string;
    [g, kasmina] = put(g, "p1", real("Kasmina, Enigma Sage"));
    g = withLoyalty(g, kasmina, 8);
    const lib = g.players.p1!.zones.library;
    const [blue, red] = [lib[0]!, lib[1]!];
    g = structuredClone(g);
    g.cardData[g.cards[blue]!.cardId] = { ...instant("Bleu", "{U}", "You gain 3 life."), id: g.cards[blue]!.cardId, colors: ["U"] };
    g.cardData[g.cards[red]!.cardId] = { ...instant("Rouge", "{R}", "You gain 5 life."), id: g.cards[red]!.cardId, colors: ["R"] };
    const life = g.players.p1!.life;
    g = settle(act(g, "p1", { type: "activateAbility", cardId: kasmina, index: abilityIndex(g, kasmina, /^−8:/) }));
    // Seul l'éphémère bleu (Kasmina est bleue et verte) est proposé.
    expect(g.replacementChoice).toBeTruthy();
    const options = g.replacementChoice!.options.map((o: { id: string }) => o.id);
    expect(options).toContain(blue);
    expect(options).not.toContain(red);
    g = act(g, g.replacementChoice!.playerId, { type: "chooseReplacement", optionId: blue });
    g = settle(g);
    // « You may cast that card without paying its mana cost » : la carte exilée est proposée au lancer.
    expect(g.pendingCast).toBeTruthy();
    g = settle(act(g, "p1", { type: "castSpell", cardId: g.pendingCast!.cardId }));
    expect(g.players.p1!.life).toBe(life + 3);
  });
});

describe("Ashiok, Dream Render", () => {
  const tutor = (name: string) => fakeCard(name, { typeLine: "Sorcery", manaCost: "{1}", manaValue: 1, oracleText: "Search your library for a card, put it into your hand, then shuffle." });
  const searching = (g: GameState) => !!g.replacementChoice || g.stack.some((id) => g.cards[id]?.cardChoice);
  it("sans Ashiok, le tuteur adverse fait chercher son contrôleur (témoin)", () => {
    let g = toMain(newTestGame(2));
    g = endTurn(settle(g), "p1");
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    let t2: string;
    [g, t2] = inHand(g, "p2", tutor("Tuteur adverse"));
    g = mana(g, "p2", "C");
    g = settle(act(g, "p2", { type: "castSpell", cardId: t2 }));
    expect(searching(g)).toBe(true);
  });
  it("un sort adverse ne peut pas faire chercher son contrôleur", () => {
    let g = toMain(newTestGame(2));
    let ashiok: string;
    [g, ashiok] = put(g, "p1", real("Ashiok, Dream Render"));
    g = endTurn(settle(g), "p1");
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    let t2: string;
    [g, t2] = inHand(g, "p2", tutor("Tuteur adverse"));
    g = mana(g, "p2", "C");
    const hand = g.players.p2!.zones.hand.length;
    g = settle(act(g, "p2", { type: "castSpell", cardId: t2 }));
    expect(searching(g)).toBe(false);
    expect(g.players.p2!.zones.hand.length).toBe(hand - 1);
    expect(g.cards[ashiok]!.zone).toBe("battlefield");
  });
  it("le sort du contrôleur d'Ashiok fait toujours chercher", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Ashiok, Dream Render"));
    let t1: string;
    [g, t1] = inHand(g, "p1", tutor("Mon tuteur"));
    g = mana(g, "p1", "C");
    g = settle(act(g, "p1", { type: "castSpell", cardId: t1 }));
    expect(searching(g)).toBe(true);
  });
});

describe("Urza's Sylex", () => {
  it("{2}{W}{W}, {T}, exil : chacun garde six terrains, tout le reste est détruit", () => {
    let g = toMain(newTestGame(2));
    let sylex: string;
    [g, sylex] = put(g, "p1", real("Urza's Sylex"));
    g = act(g, "p1", { type: "draw", count: 3 });
    const lands: string[] = [];
    for (let i = 0; i < 8; i++) {
      let l: string;
      [g, l] = put(g, "p1", land(`T${i}`), 0);
      lands.push(l);
    }
    let b: string;
    [g, b] = put(g, "p1", bear(), 0);
    let theirs: string;
    [g, theirs] = put(g, "p2", bear("Leur ours"));
    g = mana(g, "p1", "CCWW");
    g = act(g, "p1", { type: "activateAbility", cardId: sylex, index: 0 });
    g = settle(g);
    // Le joueur 1 choisit six de ses huit terrains ; le joueur 2 n'a aucun terrain à choisir.
    // Le Sylex est exilé : « you may pay {2} » (refusé ici) ; puis le choix des six terrains.
    for (let i = 0; i < 6 && g.stack.length > 0; i++) {
      if (g.stack.some((id) => g.cards[id]?.ability?.awaitingDecision)) g = settle(accept(g, false));
      else if (g.stack.some((id) => g.cards[id]?.cardChoice)) g = settle(choose(g, lands.slice(0, 6)));
      else g = settle(g);
    }
    expect(lands.slice(0, 6).every((l) => g.cards[l]!.zone === "battlefield")).toBe(true);
    expect(lands.slice(6).every((l) => g.cards[l]!.zone === "graveyard")).toBe(true);
    expect(g.cards[b]!.zone).toBe("graveyard");
    expect(g.cards[theirs]!.zone).toBe("graveyard");
    expect(g.cards[sylex]!.zone).toBe("exile");
  });
  it("mis en exil depuis le champ de bataille : {2} pour chercher un planeswalker", () => {
    let g = toMain(newTestGame(2));
    let sylex: string;
    [g, sylex] = put(g, "p1", real("Urza's Sylex"));
    g = withLibraryCard(g, "p1", real("Kasmina, Enigma Sage"));
    g = mana(g, "p1", "CCCCWW");
    g = act(g, "p1", { type: "activateAbility", cardId: sylex, index: 0 });
    g = settle(g);
    const ask = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    expect(ask).toBeDefined();
    g = settle(accept(g, true));
    for (let i = 0; i < 4 && g.stack.some((id) => g.cards[id]?.cardChoice); i++) g = settle(choose(g, g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!.cardChoice!.options.slice(0, 1)));
    for (let i = 0; i < 4 && g.stack.some((id) => g.cards[id]?.cardChoice); i++) g = settle(choose(g, []));
    expect(g.players.p1!.zones.hand.some((id) => g.cardData[g.cards[id]!.cardId]!.name === "Kasmina, Enigma Sage")).toBe(true);
  });
});

describe("Carth the Lion", () => {
  it("les capacités de loyauté de ses planeswalkers coûtent un marqueur de plus à activer", () => {
    let g = toMain(newTestGame(2));
    let walker: string;
    [g] = put(g, "p1", real("Carth the Lion"));
    g = declineCarth(g);
    [g, walker] = put(g, "p1", pw("Marcheur", "3"), 0);
    g = withLoyalty(g, walker, 3);
    g = activate(g, walker, /^\+1:/);
    expect(loyalty(g, walker)).toBe(5);
  });
  it("une capacité négative : −1 devient 0 net", () => {
    let g = toMain(newTestGame(2));
    let walker: string;
    [g] = put(g, "p1", real("Carth the Lion"));
    g = declineCarth(g);
    [g, walker] = put(g, "p1", pw("Marcheur", "3"), 0);
    g = withLoyalty(g, walker, 3);
    g = activate(g, walker, /^−1:/);
    expect(loyalty(g, walker)).toBe(3);
  });
});

describe("Narset Transcendent −2", () => {
  it("le prochain éphémère lancé depuis la main ce tour gagne le rebond", () => {
    let g = toMain(newTestGame(2));
    let narset: string;
    [g, narset] = put(g, "p1", real("Narset Transcendent"));
    g = withLoyalty(g, narset, 6);
    g = activate(g, narset, /^−2:/);
    let bolt: string;
    [g, bolt] = inHand(g, "p1", instant("Éclair", "{R}", "You gain 1 life."));
    g = mana(g, "p1", "R");
    g = settle(act(g, "p1", { type: "castSpell", cardId: bolt }));
    // Rebond : exilé, non au cimetière.
    expect(g.cards[bolt]!.zone).toBe("exile");
    // Le second éphémère ne l'a pas.
    let bolt2: string;
    [g, bolt2] = inHand(g, "p1", instant("Éclair 2", "{R}", "You gain 1 life."), 1);
    g = mana(g, "p1", "R");
    g = settle(act(g, "p1", { type: "castSpell", cardId: bolt2 }));
    expect(g.cards[bolt2]!.zone).toBe("graveyard");
  });
});

describe("Kaya the Inexorable +1", () => {
  it("la créature visée reçoit un marqueur fantôme et revient en main quand elle meurt, avec un Esprit", () => {
    let g = toMain(newTestGame(2));
    let kaya: string, victim: string;
    [g, kaya] = put(g, "p1", real("Kaya the Inexorable"));
    [g, victim] = put(g, "p1", bear(), 1);
    g = withLoyalty(g, kaya, 5);
    g = activate(g, kaya, /^\+1:/, [card(g, victim)]);
    expect(counters(g, victim, "ghostform")).toBe(1);
    // Elle meurt (Mise à mort par un sort de destruction).
    let kill: string;
    [g, kill] = inHand(g, "p1", fakeCard("Mort", { typeLine: "Instant", manaCost: "{1}", manaValue: 1, oracleText: "Destroy target creature." }));
    g = mana(g, "p1", "C");
    g = settle(act(g, "p1", { type: "castSpell", cardId: kill, targets: [card(g, victim)] }));
    expect(g.cards[victim]!.zone).toBe("hand");
    const spirits = g.players.p1!.zones.battlefield.map((i) => g.cards[i]!).filter((c) => c.isToken && /Spirit/.test(currentTypeLine(g, c)));
    expect(spirits).toHaveLength(1);
  });
});
