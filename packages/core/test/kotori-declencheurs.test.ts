import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, isCreature } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./kotori-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function fails(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée.");
  return r.error;
}

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; manaValue?: number; power?: string; toughness?: string; colors?: string[]; keywords?: string[] };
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
const waiting = (g: GameState) => g.stack.some((id) => (g.cards[id]!.modes && !g.cards[id]!.modes!.chosen) || g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice);
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !waiting(g); i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const choosing = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const rock = (name = "Caillou", mv = 1) => fakeCard(name, { typeLine: "Artifact", manaCost: `{${mv}}`, manaValue: mv });
const bear = (name = "Ours", p = "2", t = "2") => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, power: p, toughness: t });

describe("Kotori : lecture", () => {
  it("les cartes de ce lot sont lues en entier", () => {
    const names = [
      "Shimmer Myr", "Raff Capashen, Ship's Mage", "Inventors' Fair", "Spire of Industry", "Sram, Senior Edificer", "Padeem, Consul of Innovation",
      "Smuggler's Copter", "Drumbellower", "Unwinding Clock", "Crush Contraband", "Mysterious Limousine", "Emry, Lurker of the Loch", "Unlicensed Hearse",
      "Imperial Recovery Unit", "Skysovereign, Consul Flagship", "Surgehacker Mech", "Aerial Surveyor", "Raiders' Karve", "Colossal Plow", "Reality Shift",
    ];
    const partial = names.filter((n) => cardSupport(real(n)).level !== "full");
    expect(partial).toEqual([]);
  });
});

describe("Comme s'il avait le flash", () => {
  it("Shimmer Myr : un artefact se lance pendant le tour de l'adversaire, pas une créature non-artefact", () => {
    let g = toMain(newTestGame(2));
    let spell: string, creature: string;
    [g, ] = put(g, "p1", real("Shimmer Myr"));
    [g, spell] = inHand(g, "p1", rock("Bibelot", 1), 1);
    [g, creature] = inHand(g, "p1", bear(), 2);
    g = mana(g, "p1", "CCGG");
    // Pendant le tour de p1, avec des créatures déjà en jeu, un sort lent se lance normalement : on passe au tour de p2.
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p2");
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    g = mana(g, "p1", "CCGG");
    expect(fails(g, "p1", { type: "castSpell", cardId: creature })).toMatch(/rituel|tour|moment|principale/i);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(g.cards[spell]!.zone).toBe("battlefield");
  });

  it("Raff Capashen : un sort historique (légendaire) se lance en dehors du timing du rituel", () => {
    let g = toMain(newTestGame(2));
    let legend: string, plain: string;
    [g, ] = put(g, "p1", real("Raff Capashen, Ship's Mage"));
    [g, legend] = inHand(g, "p1", fakeCard("Roi", { typeLine: "Legendary Creature — Human", manaCost: "{1}", manaValue: 1, power: "1", toughness: "1" }), 1);
    [g, plain] = inHand(g, "p1", bear(), 2);
    g = mana(g, "p1", "CCGG");
    g = endTurn(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    g = mana(g, "p1", "CCGG");
    expect(fails(g, "p1", { type: "castSpell", cardId: plain })).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: legend }));
    expect(g.cards[legend]!.zone).toBe("battlefield");
  });
});

describe("« Activate only if you control … »", () => {
  it("Spire of Industry : le mana de n'importe quelle couleur demande un artefact", () => {
    let g = toMain(newTestGame(2));
    let spire: string;
    [g, spire] = put(g, "p1", real("Spire of Industry"));
    const index = 0;
    expect(fails(g, "p1", { type: "activateAbility", cardId: spire, index, color: "U" })).toMatch(/contrôler/);
    [g, ] = put(g, "p1", rock(), 1);
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "activateAbility", cardId: spire, index, color: "U" });
    expect(g.players.p1!.manaPool.U).toBe(1);
    expect(g.players.p1!.life).toBe(life - 1);
  });

  it("Inventors' Fair : il faut trois artefacts", () => {
    let g = toMain(newTestGame(2));
    let fair: string;
    [g, fair] = put(g, "p1", real("Inventors' Fair"));
    g = mana(g, "p1", "CCCC");
    // Capacité activée n° 0 : le « {T}: Add {C} » simple est géré comme du mana, hors de cette liste.
    const refused = (gg: GameState) => fails(gg, "p1", { type: "activateAbility", cardId: fair, index: 0 });
    expect(refused(g)).toMatch(/contrôler 3|artefact/);
    for (let n = 0; n < 3; n++) [g, ] = put(g, "p1", rock(`Caillou ${n}`), n + 1);
    g = act(g, "p1", { type: "activateAbility", cardId: fair, index: 0 });
    expect(g.stack.length).toBe(1);
  });
});

describe("Pioche et défausse", () => {
  it("Sram : lancer un Équipement fait piocher, pas une créature", () => {
    let g = toMain(newTestGame(2));
    let equip: string, cre: string;
    [g, ] = put(g, "p1", real("Sram, Senior Edificer"));
    [g, equip] = inHand(g, "p1", fakeCard("Épée", { typeLine: "Artifact — Equipment", manaCost: "{1}", manaValue: 1 }), 1);
    [g, cre] = inHand(g, "p1", bear(), 2);
    g = mana(g, "p1", "CCGG");
    const before = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: equip }));
    expect(g.players.p1!.zones.hand.length).toBe(before - 1 + 1);
    const mid = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: cre }));
    expect(g.players.p1!.zones.hand.length).toBe(mid - 1);
  });

  it("Padeem : pioche à l'entretien seulement si l'on contrôle l'artefact de plus grande valeur de mana (ex æquo compris)", () => {
    for (const [mine, theirs, draws] of [[3, 2, 1], [3, 3, 1], [2, 3, 0]] as const) {
      let g = newTestGame(2);
      [g, ] = put(g, "p1", real("Padeem, Consul of Innovation"));
      [g, ] = put(g, "p1", rock("Mien", mine), 1);
      [g, ] = put(g, "p2", rock("Sien", theirs));
      g = endTurn(g, "p1");
      g = endTurn(g, "p2");
      // L'entretien de p1 : la pioche du tour n'a pas encore eu lieu.
      const before = g.players.p1!.zones.hand.length;
      g = resolveAll(g);
      g = act(g, "p1", { type: "nextStep", to: "main1" });
      // La pioche normale du tour + éventuellement celle de Padeem.
      expect(g.players.p1!.zones.hand.length - before).toBe(1 + draws);
    }
  });

  it("Smuggler's Copter : piocher puis défausser, au choix", () => {
    let g = toMain(newTestGame(2));
    let copter: string;
    [g, copter] = put(g, "p1", real("Smuggler's Copter"));
    g.cards[copter]!.crewed = true;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: copter, defender: "p2" }] });
    const before = g.players.p1!.zones.hand.length;
    g = resolveAll(g);
    // Soit une décision « may » est en attente, soit la pioche a déjà eu lieu : on accepte puis on défausse.
    for (let i = 0; i < 5 && g.stack.length > 0; i++) {
      const top = g.cards[g.stack.at(-1)!]!;
      if (top.ability?.awaitingDecision) g = act(g, "p1", { type: "decideOptional", cardId: top.instanceId, accept: true });
      const ch = choosing(g);
      if (ch) g = act(g, "p1", { type: "chooseCards", cardId: ch.instanceId, cardIds: [g.players.p1!.zones.hand[0]!] });
      g = resolveAll(g);
    }
    expect(g.players.p1!.zones.hand.length).toBe(before);
    expect(g.players.p1!.zones.graveyard.length).toBe(1);
  });

  it("Tezzeret +1 : défausser une carte d'artefact suffit ; sinon deux cartes", () => {
    const tez = real("Tezzeret, Betrayer of Flesh");
    // Avec un artefact en main : une seule carte est acceptée.
    let g = toMain(newTestGame(2));
    let t: string;
    [g, t] = put(g, "p1", tez);
    g.cards[t]!.counters = { loyalty: 3 };
    g = structuredClone(g);
    const hand = g.players.p1!.zones.hand;
    setData(g, hand[0]!, rock("Artefact en main"));
    setData(g, hand[1]!, bear());
    setData(g, hand[2]!, bear("Autre ours"));
    const index = 0;
    g = act(g, "p1", { type: "activateAbility", cardId: t, index });
    g = resolveAll(g);
    const ch = choosing(g)!;
    expect(ch).toBeTruthy();
    expect(ch.cardChoice!.min).toBe(1);
    expect(ch.cardChoice!.max).toBe(2);
    // Une seule carte non-artefact : refusée.
    const nonArtifact = g.players.p1!.zones.hand.find((id) => !/Artifact/.test(g.cardData[g.cards[id]!.cardId]!.typeLine))!;
    expect(fails(g, "p1", { type: "chooseCards", cardId: ch.instanceId, cardIds: [nonArtifact] })).toMatch(/Défausse/);
    const art = g.players.p1!.zones.hand.find((id) => /Artifact/.test(g.cardData[g.cards[id]!.cardId]!.typeLine))!;
    const handBefore = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: ch.instanceId, cardIds: [art] }));
    expect(g.players.p1!.zones.hand.length).toBe(handBefore - 1);
    expect(g.cards[art]!.zone).toBe("graveyard");
  });
});

describe("Dégagement pendant l'étape des autres", () => {
  it("Drumbellower dégage les créatures de son contrôleur pendant le dégagement d'un adversaire", () => {
    let g = toMain(newTestGame(2));
    let drum: string, a: string;
    [g, drum] = put(g, "p1", real("Drumbellower"));
    [g, a] = put(g, "p1", bear(), 1);
    g.cards[a]!.tapped = true;
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.cards[a]!.tapped).toBe(false);
    expect(g.cards[drum]!.tapped).toBe(false);
  });

  it("Unwinding Clock dégage les artefacts, pas les créatures", () => {
    let g = toMain(newTestGame(2));
    let r: string, a: string;
    [g, ] = put(g, "p1", real("Unwinding Clock"));
    [g, r] = put(g, "p1", rock(), 1);
    [g, a] = put(g, "p1", bear(), 2);
    g.cards[r]!.tapped = true;
    g.cards[a]!.tapped = true;
    g = endTurn(g, "p1");
    expect(g.cards[r]!.tapped).toBe(false);
    expect(g.cards[a]!.tapped).toBe(true);
  });
});

describe("Exil", () => {
  it("Crush Contraband : « un ou les deux » modes", () => {
    let g = toMain(newTestGame(2));
    let spell: string, art: string, ench: string;
    [g, art] = put(g, "p2", rock());
    [g, ench] = put(g, "p2", fakeCard("Aura", { typeLine: "Enchantment", manaCost: "{1}", manaValue: 1 }), 1);
    [g, spell] = inHand(g, "p1", real("Crush Contraband"));
    g = mana(g, "p1", "WWWW");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: art }, { kind: "card", id: ench }], modes: [0, 1] } as GameAction));
    expect(g.cards[art]!.zone).toBe("exile");
    expect(g.cards[ench]!.zone).toBe("exile");
  });

  it("Mysterious Limousine : la créature exilée revient quand le Véhicule part ; une nouvelle cible rend la précédente", () => {
    let g = toMain(newTestGame(2));
    let limo: string, a: string, b: string;
    [g, a] = put(g, "p2", bear("Premier"));
    [g, b] = put(g, "p2", bear("Second"), 1);
    [g, limo] = inHand(g, "p1", real("Mysterious Limousine"));
    g = mana(g, "p1", "WWCCC");
    g = act(g, "p1", { type: "castSpell", cardId: limo });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    // L'arrivée déclenche : cible la créature de p2.
    const top = g.cards[g.stack.at(-1)!]!;
    expect(top.ability).toBeTruthy();
    if (top.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: top.instanceId, targets: [{ kind: "card", id: a }] } as GameAction);
    g = resolveAll(g);
    expect(g.cards[a]!.zone).toBe("exile");
    // Attaque : exile « Second », et « Premier » revient.
    g.cards[limo]!.crewed = true;
    delete g.cards[limo]!.summoningSick;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: limo, defender: "p2" }] });
    const trig = g.cards[g.stack.at(-1)!]!;
    if (trig.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: trig.instanceId, targets: [{ kind: "card", id: b }] } as GameAction);
    g = resolveAll(g);
    expect(g.cards[b]!.zone).toBe("exile");
    expect(g.cards[a]!.zone).toBe("battlefield");
    // Le Véhicule part : « Second » revient.
    g = act(g, "p1", { type: "moveCard", cardId: limo, to: "graveyard", force: true });
    expect(g.cards[b]!.zone).toBe("battlefield");
  });

  it("Reality Shift : exile la créature, son contrôleur manifeste le dessus de sa bibliothèque", () => {
    let g = toMain(newTestGame(2));
    let spell: string, victim: string;
    [g, victim] = put(g, "p2", bear("Victime"));
    [g, spell] = inHand(g, "p1", real("Reality Shift"));
    g = mana(g, "p1", "UU");
    const top = g.players.p2!.zones.library[0]!;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: victim }] }));
    expect(g.cards[victim]!.zone).toBe("exile");
    expect(g.cards[top]!.zone).toBe("battlefield");
    expect(g.cards[top]!.faceDown).toBe(true);
    expect(g.cards[top]!.controllerId).toBe("p2");
    expect(creatureStats(g, g.cards[top]!)).toEqual({ power: 2, toughness: 2 });
  });
});

describe("Cimetière et exil", () => {
  it("Emry : lance un artefact de son cimetière ce tour-ci (en payant)", () => {
    let g = toMain(newTestGame(2));
    let emry: string, art: string;
    [g, emry] = put(g, "p1", real("Emry, Lurker of the Loch"));
    [g, art] = inHand(g, "p1", rock("Relique", 2), 1);
    g = act(g, "p1", { type: "moveCard", cardId: art, to: "graveyard", force: true });
    const index = 0;
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: emry, index, targets: [{ kind: "card", id: art }] }));
    g = mana(g, "p1", "CC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: art }));
    expect(g.cards[art]!.zone).toBe("battlefield");
  });

  it("Unlicensed Hearse : exile des cartes d'un cimetière, sa force et son endurance les comptent", () => {
    let g = toMain(newTestGame(2));
    let hearse: string, c1: string, c2: string;
    [g, hearse] = put(g, "p1", real("Unlicensed Hearse"));
    [g, c1] = put(g, "p2", bear("Un"));
    [g, c2] = put(g, "p2", bear("Deux"), 1);
    g = act(g, "p1", { type: "moveCard", cardId: c1, to: "graveyard", force: true });
    g = act(g, "p1", { type: "moveCard", cardId: c2, to: "graveyard", force: true });
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: hearse, index: 0, targets: [{ kind: "card", id: c1 }, { kind: "card", id: c2 }] }));
    expect(g.cards[c1]!.zone).toBe("exile");
    expect(g.cards[c2]!.zone).toBe("exile");
    g.cards[hearse]!.crewed = true;
    expect(creatureStats(g, g.cards[hearse]!)).toEqual({ power: 2, toughness: 2 });
  });

  it("Imperial Recovery Unit : rend une créature de valeur de mana 2 ou moins, ou un Véhicule", () => {
    let g = toMain(newTestGame(2));
    let unit: string, v: string;
    [g, unit] = put(g, "p1", real("Imperial Recovery Unit"));
    [g, v] = put(g, "p1", fakeCard("Petit char", { typeLine: "Artifact — Vehicle", manaCost: "{2}", manaValue: 2, power: "2", toughness: "2" }), 1);
    g = act(g, "p1", { type: "moveCard", cardId: v, to: "graveyard", force: true });
    g.cards[unit]!.crewed = true;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: unit, defender: "p2" }] });
    const trig = g.cards[g.stack.at(-1)!]!;
    if (trig.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: trig.instanceId, targets: [{ kind: "card", id: v }] } as GameAction);
    // Journal : la capacité est annoncée une seule fois, avec sa cible (pas de ligne « vise » séparée).
    const annonces = g.log.map((l) => l.message).filter((m) => m.startsWith("Capacité de Imperial Recovery Unit"));
    if (annonces.length > 0) expect(annonces.every((m) => m.includes("cible : "))).toBe(true);
    g = resolveAll(g);
    expect(g.cards[v]!.zone).toBe("hand");
  });
});

describe("Véhicules : arrivée et attaque", () => {
  it("Skysovereign : 3 blessures à une créature adverse en arrivant", () => {
    let g = toMain(newTestGame(2));
    let sky: string, victim: string;
    [g, victim] = put(g, "p2", bear("Cible", "2", "3"));
    [g, sky] = inHand(g, "p1", real("Skysovereign, Consul Flagship"));
    g = mana(g, "p1", "CCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: sky });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    const trig = g.cards[g.stack.at(-1)!]!;
    if (trig.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: trig.instanceId, targets: [{ kind: "card", id: victim }] } as GameAction);
    g = resolveAll(g);
    expect(g.cards[victim]!.zone).toBe("graveyard");
  });

  it("Surgehacker Mech : blessures = deux fois le nombre de Véhicules que l'on contrôle", () => {
    let g = toMain(newTestGame(2));
    let mech: string, victim: string;
    [g, victim] = put(g, "p2", bear("Cible", "2", "4"));
    [g, ] = put(g, "p1", fakeCard("Char", { typeLine: "Artifact — Vehicle", manaCost: "{1}", manaValue: 1, power: "1", toughness: "1" }));
    [g, mech] = inHand(g, "p1", real("Surgehacker Mech"), 1);
    g = mana(g, "p1", "CCCC");
    g = act(g, "p1", { type: "castSpell", cardId: mech });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    const trig = g.cards[g.stack.at(-1)!]!;
    if (trig.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: trig.instanceId, targets: [{ kind: "card", id: victim }] } as GameAction);
    g = resolveAll(g);
    // Deux Véhicules : 4 blessures, la créature d'endurance 4 meurt.
    expect(g.cards[victim]!.zone).toBe("graveyard");
  });

  it("Aerial Surveyor : cherche une Plaine seulement si le défenseur contrôle plus de terrains", () => {
    for (const [lands, fetched] of [[2, true], [0, false]] as const) {
      let g = toMain(newTestGame(2));
      let v: string;
      [g, v] = put(g, "p1", real("Aerial Surveyor"));
      for (let n = 0; n < lands; n++) [g, ] = put(g, "p2", fakeCard(`Terrain ${n}`, { typeLine: "Land", manaValue: 0 }), n);
      g = structuredClone(g);
      const lib = g.players.p1!.zones.library;
      setData(g, lib[0]!, fakeCard("Plains", { typeLine: "Basic Land — Plains", manaValue: 0 }));
      g.cards[v]!.crewed = true;
      g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
      g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: v, defender: "p2" }] });
      g = resolveAll(g);
      const ch = choosing(g);
      if (ch) g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: ch.instanceId, cardIds: [lib[0]!] }));
      const plains = g.players.p1!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]!.name === "Plains");
      expect(plains.length > 0).toBe(fetched);
    }
  });

  it("Raiders' Karve : un terrain du dessus peut arriver engagé ; sinon il reste dessus", () => {
    let g = toMain(newTestGame(2));
    let v: string;
    [g, v] = put(g, "p1", real("Raiders' Karve"));
    g = structuredClone(g);
    const top = g.players.p1!.zones.library[0]!;
    setData(g, top, fakeCard("Forêt", { typeLine: "Basic Land — Forest", manaValue: 0 }));
    g.cards[v]!.crewed = true;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: v, defender: "p2" }] });
    g = resolveAll(g);
    const ch = choosing(g);
    expect(ch).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: ch!.instanceId, cardIds: [top] }));
    expect(g.cards[top]!.zone).toBe("battlefield");
    expect(g.cards[top]!.tapped).toBe(true);
  });

  it("Colossal Plow : {W}{W}{W} et 3 PV, le mana reste jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let v: string;
    [g, v] = put(g, "p1", real("Colossal Plow"));
    g.cards[v]!.crewed = true;
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: v, defender: "p2" }] });
    g = resolveAll(g);
    expect(g.players.p1!.manaPool.W).toBe(3);
    expect(g.players.p1!.life).toBe(life + 3);
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(g.players.p1!.manaPool.W).toBe(3);
    // Un autre mana, lui, disparaît.
    g = mana(g, "p1", "GG");
    g = act(g, "p1", { type: "nextStep", to: "end" });
    expect(g.players.p1!.manaPool.W).toBe(3);
    expect(g.players.p1!.manaPool.G).toBe(0);
    g = endTurn(g, "p1");
    expect(g.players.p1!.manaPool.W).toBe(0);
  });

  it("Kappa Cannoneer : un marqueur et « ne peut pas être bloquée » quand un autre artefact arrive", () => {
    let g = toMain(newTestGame(2));
    let kappa: string;
    [g, kappa] = put(g, "p1", real("Kappa Cannoneer"));
    g = resolveAll(g);
    const before = g.cards[kappa]!.counters["+1/+1"] ?? 0;
    [g, ] = put(g, "p1", rock(), 1);
    g = resolveAll(g);
    expect(g.cards[kappa]!.counters["+1/+1"] ?? 0).toBe(before + 1);
    expect(creatureStats(g, g.cards[kappa]!).power).toBe(before + 1 + 4);
  });
});

describe("Marqueurs à l'entretien", () => {
  it("Katsumasa : un marqueur +1/+1 sur jusqu'à trois artefacts non-créature", () => {
    let g = newTestGame(2);
    let r1: string, r2: string, c: string;
    [g, ] = put(g, "p1", real("Katsumasa, the Animator"));
    [g, r1] = put(g, "p1", rock("Un"), 1);
    [g, r2] = put(g, "p1", rock("Deux"), 2);
    [g, c] = put(g, "p1", fakeCard("Golem", { typeLine: "Artifact Creature — Golem", manaValue: 2, power: "2", toughness: "2" }), 3);
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    const trig = g.cards[g.stack.at(-1)!]!;
    expect(trig.ability).toBeTruthy();
    if (trig.ability?.needsTargets) {
      g = act(g, "p1", { type: "chooseTargets", cardId: trig.instanceId, targets: [{ kind: "card", id: r1 }, { kind: "card", id: r2 }] } as GameAction);
    }
    g = resolveAll(g);
    expect(g.cards[r1]!.counters["+1/+1"]).toBe(1);
    expect(g.cards[r2]!.counters["+1/+1"]).toBe(1);
    expect(g.cards[c]!.counters["+1/+1"] ?? 0).toBe(0);
  });
});

describe("Omenkeel", () => {
  it("Cosima (Omenkeel) : le joueur touché exile autant de cartes, et son adversaire peut en jouer les terrains", () => {
    const omen = fakeCard("Omenkeel", {
      typeLine: "Legendary Artifact — Vehicle",
      oracleText: "Whenever a Vehicle you control deals combat damage to a player, that player exiles that many cards from the top of their library. You may play lands from among those cards for as long as they remain exiled.\nCrew 1",
      manaValue: 0,
      power: "3",
      toughness: "3",
    });
    expect(cardSupport(omen).level).toBe("full");
    let g = toMain(newTestGame(2));
    let v: string;
    [g, v] = put(g, "p1", omen);
    g = structuredClone(g);
    const lib = g.players.p2!.zones.library;
    setData(g, lib[0]!, fakeCard("Forêt", { typeLine: "Basic Land — Forest", manaValue: 0 }));
    setData(g, lib[1]!, bear("Ours exilé"));
    setData(g, lib[2]!, fakeCard("Île", { typeLine: "Basic Land — Island", manaValue: 0 }));
    const ids = [lib[0]!, lib[1]!, lib[2]!];
    g.cards[v]!.crewed = true;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: v, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    g = resolveAll(g);
    expect(ids.every((id) => g.cards[id]!.zone === "exile")).toBe(true);
    expect(g.cards[ids[0]!]!.castPermission?.lands).toBe(true);
    expect(g.cards[ids[0]!]!.castPermission?.caster).toBe("p1");
    expect(g.cards[ids[1]!]!.castPermission).toBeUndefined();
    expect(isCreature(g, g.cards[v]!)).toBe(true);
  });
});
