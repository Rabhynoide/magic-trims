import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./azusa-simples-oracle.json" with { type: "json" };

// Deck Azusa, Lost but Seeking : les douze cartes « simples » (tuteurs, mana spécial, Landfall, retracer, harmonie…), Oracle exact.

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

function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: c.manaCost ?? "", ...(c.power ? { power: c.power, toughness: c.toughness } : {}) });
}

const island = () => fakeCard("Island", { typeLine: "Basic Land — Island", oracleText: "({T}: Add {U}.)", manaCost: "", manaValue: 0 });
const forest = (name = "Forest") => fakeCard(name, { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)", manaCost: "", manaValue: 0 });
const greenCreature = (name: string, mv: number, typeLine = "Creature — Elf") => fakeCard(name, { typeLine, power: "2", toughness: "2", manaCost: `{${mv}}`, manaValue: mv, colors: ["G"] });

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

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

/** Remplace la carte n de la bibliothèque. */
function inLibrary(g: GameState, playerId: string, card: CardData, n: number): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.library[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    const top = g.cards[g.stack.at(-1)!]!;
    if (top.cardChoice || top.ability?.awaitingDecision || g.pendingMana || g.stack.some((id) => g.cards[id]!.scry && !g.cards[id]!.scry!.done)) break;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const zoneOf = (g: GameState, id: string) => g.cards[id]!.zone;
/** Noms des cartes d'une zone d'un joueur (les cartes de la bibliothèque changent d'identifiant au mélange). */
const namesIn = (g: GameState, playerId: string, zone: "library" | "hand" | "battlefield" | "graveyard" | "exile") => g.players[playerId]!.zones[zone].map((id) => g.cardData[g.cards[id]!.cardId]!.name);
const names = ["Arid Archway", "Carpet of Flowers", "City of Traitors", "Gemstone Caverns", "Horizon of Progress", "Legolas's Quick Reflexes", "Mole Man, Moloid Master", "Nature's Rhythm", "Nissa, Resurgent Animist", "Shared Summons", "Six", "Woodland Bellower"];

describe("Azusa : cartes simples", () => {
  it("les douze cartes sont gérées entièrement", () => {
    for (const name of names) expect(cardSupport(real(name)), name).toMatchObject({ level: "full", unknown: [] });
  });

  it("Shared Summons : deux créatures de noms différents, jamais deux du même nom", () => {
    let g = toMain(newTestGame(2));
    let a1: string, a2: string, b: string, spell: string;
    [g, a1] = inLibrary(g, "p1", greenCreature("Elfe A", 2), 0);
    [g, a2] = inLibrary(g, "p1", greenCreature("Elfe A", 2), 1);
    [g, b] = inLibrary(g, "p1", greenCreature("Elfe B", 3), 2);
    [g, spell] = inHand(g, "p1", real("Shared Summons"));
    g = mana(g, "p1", "{G}{G}{G}{G}{G}");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    const choice = g.cards[spell]!;
    expect(choice.cardChoice?.max).toBe(2);
    expect(choice.cardChoice?.differentNames).toBe(true);
    expect(refuse(g, "p1", { type: "chooseCards", cardId: spell, cardIds: [a1, a2] })).toMatch(/noms différents/);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: spell, cardIds: [a1, b] }));
    expect(zoneOf(g, a1)).toBe("hand");
    expect(zoneOf(g, b)).toBe("hand");
    expect(namesIn(g, "p1", "library").filter((n) => n === "Elfe A")).toHaveLength(1);
  });

  it("Woodland Bellower : seulement une créature verte non légendaire de valeur de mana 3 ou moins, sur le champ de bataille", () => {
    let g = toMain(newTestGame(2));
    let ok: string, bellower: string;
    [g] = inLibrary(g, "p1", greenCreature("Elfe légendaire", 2, "Legendary Creature — Elf"), 0);
    [g] = inLibrary(g, "p1", greenCreature("Gros elfe", 5), 1);
    [g, ok] = inLibrary(g, "p1", greenCreature("Petit elfe", 3), 2);
    [g, bellower] = put(g, "p1", real("Woodland Bellower"));
    g = resolveAll(g);
    const trigger = Object.values(g.cards).find((c) => c.ability && g.stack.includes(c.instanceId))!;
    if (trigger.ability?.awaitingDecision) g = act(g, "p1", { type: "decideOptional", cardId: trigger.instanceId, accept: true });
    g = resolveAll(g);
    const choice = g.cards[trigger.instanceId]!;
    expect(choice.cardChoice?.options).toEqual([ok]);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: trigger.instanceId, cardIds: [ok] }));
    expect(zoneOf(g, ok)).toBe("battlefield");
    expect(namesIn(g, "p1", "library")).toEqual(expect.arrayContaining(["Elfe légendaire", "Gros elfe"]));
    expect(zoneOf(g, bellower)).toBe("battlefield");
  });

  it("Horizon of Progress : {T}, 1 PV pour un mana de ce que tes terrains pourraient produire", () => {
    let g = toMain(newTestGame(2));
    let horizon: string;
    [g] = put(g, "p1", island());
    [g, horizon] = put(g, "p1", real("Horizon of Progress"));
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "tapForMana", cardId: horizon });
    expect(g.players.p1!.life).toBe(life - 1);
    expect(g.players.p1!.manaPool.U).toBe(1);
    expect(g.cards[horizon]!.tapped).toBe(true);
  });

  it("Mole Man : un terrain qui arrive crée un jeton Moloid 1/1 qui peut mettre une carte au cimetière en attaquant", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Mole Man, Moloid Master"));
    [g] = put(g, "p1", forest(), 0);
    g = resolveAll(g);
    const moloid = Object.values(g.cards).find((c) => c.isToken && g.cardData[c.cardId]!.name === "Moloid");
    expect(moloid).toBeDefined();
    expect(g.cardData[moloid!.cardId]).toMatchObject({ typeLine: expect.stringContaining("Minion"), power: "1", toughness: "1" });
    expect(g.cardData[moloid!.cardId]!.oracleText).toContain("you may mill a card");
    // Le jeton attaque : on peut mettre la carte du dessus de sa bibliothèque au cimetière.
    g = structuredClone(g);
    delete g.cards[moloid!.instanceId]!.summoningSick;
    const top = g.players.p1!.zones.library[0]!;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: moloid!.instanceId, defender: "p2" }] });
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.sourceId === moloid!.instanceId);
    expect(trigger?.ability?.text).toBe("Whenever Moloid attacks, you may mill a card.");
    g = resolveAll(g);
    if (g.cards[trigger!.instanceId]?.ability?.awaitingDecision) g = act(g, "p1", { type: "decideOptional", cardId: trigger!.instanceId, accept: true });
    g = resolveAll(g);
    expect(zoneOf(g, top)).toBe("graveyard");
  });

  it("Nissa : à chaque terrain, un mana de la couleur choisie ; à la deuxième résolution du tour, elle prend un Elfe ou un Élémentaire", () => {
    let g = toMain(newTestGame(2));
    let elf: string;
    [g] = put(g, "p1", real("Nissa, Resurgent Animist"));
    [g] = inLibrary(g, "p1", fakeCard("Pierre", { typeLine: "Artifact" }), 0);
    [g, elf] = inLibrary(g, "p1", greenCreature("Elfe de la forêt", 1, "Creature — Elf Druid"), 1);
    const handBefore = g.players.p1!.zones.hand.length;
    // Première résolution : seulement le mana, de la couleur choisie.
    [g] = put(g, "p1", forest("Forêt A"));
    g = resolveAll(g);
    expect(g.pendingMana?.allowed).toEqual(["W", "U", "B", "R", "G"]);
    g = resolveAll(act(g, "p1", { type: "chooseMana", mana: ["R"] }));
    expect(g.players.p1!.manaPool.R).toBe(1);
    expect(g.players.p1!.zones.hand).toHaveLength(handBefore - 1);
    // Deuxième résolution : le mana, puis les cartes révélées jusqu'à un Elfe ; l'Elfe va en main, le reste dessous.
    [g] = put(g, "p1", forest("Forêt B"));
    g = resolveAll(g);
    g = resolveAll(act(g, "p1", { type: "chooseMana", mana: ["G"] }));
    expect(g.players.p1!.manaPool.G).toBe(1);
    expect(namesIn(g, "p1", "hand")).toContain("Elfe de la forêt");
    expect(namesIn(g, "p1", "library").at(-1)).toBe("Pierre");
    void elf;
  });

  it("Carpet of Flowers : au début de la phase principale, X mana d'une couleur, une seule fois par tour", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", real("Carpet of Flowers"));
    [g] = put(g, "p2", island(), 0);
    [g] = put(g, "p2", island(), 0);
    [g] = put(g, "p2", forest(), 0);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = resolveAll(g);
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (trigger) g = act(g, "p1", { type: "decideOptional", cardId: trigger.instanceId, accept: true });
    g = resolveAll(g);
    expect(g.pendingMana?.count).toBe(2);
    expect(g.pendingMana?.sameColor).toBe(true);
    g = resolveAll(act(g, "p1", { type: "chooseMana", mana: ["B", "B"] }));
    expect(g.players.p1!.manaPool.B).toBe(2);
    // Il a ajouté du mana : plus rien à la seconde phase principale.
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    g = resolveAll(g);
    expect(g.pendingMana).toBeUndefined();
    expect(g.stack.map((id) => g.cards[id]!).some((c) => c.ability)).toBe(false);
  });

  it("Carpet of Flowers : si on refuse au premier tour de phase, la seconde phase principale le propose encore", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", real("Carpet of Flowers"));
    [g] = put(g, "p2", island(), 0);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = resolveAll(g);
    const first = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    expect(first).toBeDefined();
    g = resolveAll(act(g, "p1", { type: "decideOptional", cardId: first!.instanceId, accept: false }));
    expect(g.players.p1!.manaPool.U + g.players.p1!.manaPool.W + g.players.p1!.manaPool.B + g.players.p1!.manaPool.R + g.players.p1!.manaPool.G).toBe(0);
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    g = resolveAll(g);
    expect(g.stack.map((id) => g.cards[id]!).some((c) => c.ability?.awaitingDecision)).toBe(true);
  });

  it("City of Traitors : jouer un autre terrain la fait sacrifier, la jouer elle-même non", () => {
    let g = toMain(newTestGame(2));
    let city: string, land: string;
    [g, city] = put(g, "p1", real("City of Traitors"), 0);
    [g, land] = inHand(g, "p1", forest(), 0);
    g = resolveAll(g);
    expect(zoneOf(g, city)).toBe("battlefield");
    g = resolveAll(act(g, "p1", { type: "playLand", cardId: land }));
    // Le terrain joué est resté ; City of Traitors est sacrifiée.
    expect(zoneOf(g, land)).toBe("battlefield");
    expect(zoneOf(g, city)).toBe("graveyard");
  });

  it("Arid Archway : renvoie un terrain ; un autre Désert renvoyé permet de regarder la carte du dessus", () => {
    const archway = (g: GameState): [GameState, string] => put(g, "p1", real("Arid Archway"));
    // Avec un Désert renvoyé : la capacité propose de surveiller 1.
    let g = toMain(newTestGame(2));
    let desert: string, arch: string;
    [g, desert] = put(g, "p1", fakeCard("Désert", { typeLine: "Land — Desert", oracleText: "{T}: Add {C}.", manaCost: "", manaValue: 0 }));
    [g, arch] = archway(g);
    g = resolveAll(g);
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    expect(trigger?.cardChoice?.options).toContain(desert);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: trigger!.instanceId, cardIds: [desert] }));
    expect(zoneOf(g, desert)).toBe("hand");
    expect(g.stack.some((id) => g.cards[id]!.scry && !g.cards[id]!.scry!.done)).toBe(true);
    void arch;
    // Sans autre Désert (un terrain ordinaire renvoyé) : pas de surveillance.
    let h = toMain(newTestGame(2));
    let f: string;
    [h, f] = put(h, "p1", forest());
    [h] = archway(h);
    h = resolveAll(h);
    const t2 = h.stack.map((id) => h.cards[id]!).find((c) => c.cardChoice);
    h = resolveAll(act(h, "p1", { type: "chooseCards", cardId: t2!.instanceId, cardIds: [f] }));
    expect(zoneOf(h, f)).toBe("hand");
    expect(h.stack.some((id) => h.cards[id]!.scry && !h.cards[id]!.scry!.done)).toBe(false);
  });

  it("Gemstone Caverns : proposée seulement à un joueur qui ne commence pas, avec un marqueur et une carte de la main exilée", () => {
    let g = newTestGame(2);
    g = structuredClone(g);
    for (const p of Object.values(g.players)) p.handKept = false;
    let caverns: string, caverns1: string;
    [g, caverns] = inHand(g, "p2", real("Gemstone Caverns"));
    [g, caverns1] = inHand(g, "p1", real("Gemstone Caverns"));
    const handSize = g.players.p2!.zones.hand.length;
    g = act(g, "p1", { type: "keepHand" });
    g = act(g, "p2", { type: "keepHand" });
    // Le premier joueur ne reçoit aucune proposition ; le second oui.
    expect(g.replacementChoice?.playerId).toBe("p2");
    g = act(g, "p2", { type: "chooseReplacement", optionId: "yes" });
    // Puis il choisit la carte de sa main à exiler.
    expect(g.replacementChoice?.playerId).toBe("p2");
    g = act(g, "p2", { type: "chooseReplacement", optionId: g.replacementChoice!.options.find((o) => o.id !== caverns)!.id });
    expect(zoneOf(g, caverns)).toBe("battlefield");
    expect(g.cards[caverns]!.counters.luck).toBe(1);
    expect(g.players.p2!.zones.hand).toHaveLength(handSize - 2);
    expect(g.players.p2!.zones.exile).toHaveLength(1);
    expect(zoneOf(g, caverns1)).toBe("hand");
  });

  it("Six : pendant ton tour, une carte de permanent non-terrain du cimetière se lance en défaussant un terrain (retracer)", () => {
    let g = toMain(newTestGame(2));
    let bear: string, land: string;
    [g] = put(g, "p1", real("Six"));
    [g, bear] = inHand(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}", manaValue: 1 }), 0);
    [g, land] = inHand(g, "p1", forest(), 1);
    g = act(g, "p1", { type: "moveCard", cardId: bear, to: "graveyard", force: true });
    g = mana(g, "p1", "{C}{C}");
    // Sans carte de terrain à défausser : refusé ; avec : lancée depuis le cimetière, la carte n'est pas exilée.
    expect(refuse(g, "p1", { type: "castSpell", cardId: bear, graveyardCast: "discard" })).toMatch(/défausser/);
    g = act(g, "p1", { type: "castSpell", cardId: bear, graveyardCast: "discard", discardCost: land });
    g = resolveAll(g);
    expect(zoneOf(g, bear)).toBe("battlefield");
    expect(zoneOf(g, land)).toBe("graveyard");
  });

  it("Six : pas de retracer pendant le tour d'un adversaire", () => {
    let g = toMain(newTestGame(2));
    let bear: string, land: string;
    [g] = put(g, "p1", real("Six"));
    [g, bear] = inHand(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}", manaValue: 1 }), 0);
    [g, land] = inHand(g, "p1", forest(), 1);
    g = act(g, "p1", { type: "moveCard", cardId: bear, to: "graveyard", force: true });
    g = endTurn(g, "p1");
    g = mana(g, "p1", "{C}{C}");
    expect(refuse(g, "p1", { type: "castSpell", cardId: bear, graveyardCast: "discard", discardCost: land })).toBeTruthy();
  });

  it("City of Traitors : la jouer ne la fait pas sacrifier", () => {
    let g = toMain(newTestGame(2));
    let city: string;
    [g, city] = inHand(g, "p1", real("City of Traitors"), 0);
    g = resolveAll(act(g, "p1", { type: "playLand", cardId: city }));
    expect(zoneOf(g, city)).toBe("battlefield");
  });

  it("Legolas's Quick Reflexes : donne portée, défense talismanique et une capacité qui blesse quand la créature s'engage", () => {
    let g = toMain(newTestGame(2));
    let bear: string, foe: string, spell: string;
    [g, bear] = put(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "3", toughness: "3", manaCost: "{2}", manaValue: 2 }), 0);
    [g, foe] = put(g, "p2", fakeCard("Cible", { typeLine: "Creature — Bear", power: "1", toughness: "4", manaCost: "{2}", manaValue: 2 }), 0);
    [g, spell] = inHand(g, "p1", real("Legolas's Quick Reflexes"));
    g = mana(g, "p1", "{G}");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: bear }] });
    g = resolveAll(g);
    expect(hasKeyword(g, g.cards[bear]!, "Reach")).toBe(true);
    expect(hasKeyword(g, g.cards[bear]!, "Hexproof")).toBe(true);
    // L'ours attaque donc s'engage : la capacité donnée inflige 3 blessures (sa force) à la créature visée.
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: bear, defender: "p2" }] });
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.sourceId === bear);
    expect(trigger?.ability?.text).toBe("Whenever this permanent becomes tapped, it deals damage equal to its power to up to one target creature.");
    g = act(g, "p1", { type: "chooseTargets", cardId: trigger!.instanceId, targets: [{ kind: "card", id: foe }] });
    g = resolveAll(g);
    expect(g.cards[foe]!.damage).toBe(3);
  });

  it("Nature's Rhythm : depuis le cimetière en harmonie, une créature engagée réduit le coût de sa force, puis la carte est exilée", () => {
    let g = toMain(newTestGame(2));
    let spell: string, ally: string;
    [g, ally] = put(g, "p1", fakeCard("Géant", { typeLine: "Creature — Giant", power: "3", toughness: "3", manaCost: "{3}", manaValue: 3 }), 0);
    [g] = inLibrary(g, "p1", greenCreature("Gros elfe", 4), 0);
    [g] = inLibrary(g, "p1", greenCreature("Petit elfe", 2), 1);
    [g, spell] = inHand(g, "p1", real("Nature's Rhythm"));
    g = act(g, "p1", { type: "moveCard", cardId: spell, to: "graveyard", force: true });
    // X = 2 : {2}{G}{G}{G}{G} ; la force 3 du Géant ne réduit que le mana générique ({2}) : il reste {G}{G}{G}{G} à payer.
    g = mana(g, "p1", "{G}{G}{G}");
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, graveyardCast: "harmonize", x: 2, tapCost: ally })).toMatch(/mana/);
    g = mana(g, "p1", "{G}");
    g = act(g, "p1", { type: "castSpell", cardId: spell, graveyardCast: "harmonize", x: 2, tapCost: ally });
    expect(g.cards[ally]!.tapped).toBe(true);
    g = resolveAll(g);
    const choice = g.cards[spell]!;
    expect(choice.cardChoice?.options).toHaveLength(1);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: spell, cardIds: choice.cardChoice!.options }));
    expect(namesIn(g, "p1", "battlefield")).toContain("Petit elfe");
    expect(zoneOf(g, spell)).toBe("exile");
  });

  it("Nature's Rhythm : l'harmonie sans créature engagée se paie plein tarif", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Nature's Rhythm"));
    g = act(g, "p1", { type: "moveCard", cardId: spell, to: "graveyard", force: true });
    g = mana(g, "p1", "{G}{G}{G}{G}{G}");
    expect(refuse(g, "p1", { type: "castSpell", cardId: spell, graveyardCast: "harmonize", x: 2 })).toMatch(/mana/);
    g = mana(g, "p1", "{G}");
    g = act(g, "p1", { type: "castSpell", cardId: spell, graveyardCast: "harmonize", x: 2 });
    expect(g.stack).toContain(spell);
  });
});
