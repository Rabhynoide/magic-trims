import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { exilePermissionHolds } from "../src/reducer-sorts.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Lancer gratuitement, lot 2 : « play » (terrains compris, 305.3), permissions durables d'une carte exilée (`permissionExil`), copies lancées (`castCopies`, 707.12).

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, ...extra });
}
function setData(g: GameState, id: string, card: CardData): GameState {
  g = structuredClone(g);
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return g;
}
function addMana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool) g = act(g, playerId, { type: "adjustMana", mana: m as "R", delta: 1 });
  return g;
}
function resolve(g: GameState, max = 30): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice && !g.pendingCast; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const terrain = (name: string) => fakeCard(name, { typeLine: "Land", manaCost: "", manaValue: 0 });
const rituel = (name: string, mv: number, oracleText = "You gain 1 life.") => fakeCard(name, { typeLine: "Sorcery", manaCost: `{${mv}}`, manaValue: mv, oracleText });

/** Phase principale de p1 ; sa main et les cartes du dessus sont des terrains, sauf celles que le test change. */
function debut(): GameState {
  let g = newTestGame(2);
  g = act(g, "p1", { type: "nextStep", to: "main1" });
  for (const id of [...g.players.p1!.zones.hand, ...g.players.p1!.zones.library.slice(0, 5)]) g = setData(g, id, terrain(`Terrain ${id}`));
  return g;
}
/** La première carte de la main de p1 devient ce permanent, sur le champ de bataille et prêt à servir. */
function poser(g: GameState, card: CardData): { g: GameState; id: string } {
  const id = g.players.p1!.zones.hand[0]!;
  g = setData(g, id, card);
  g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
  g = structuredClone(g);
  g.cards[id]!.summoningSick = false;
  return { g: resolve(g), id };
}
/** Une carte de la main d'un joueur mise dans son cimetière avec ces données. */
function auCimetiere(g: GameState, playerId: string, card: CardData): { g: GameState; id: string } {
  const id = g.players[playerId]!.zones.hand.at(-1)!;
  g = setData(g, id, card);
  return { g: act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard", force: true }), id };
}

describe("« You may play that card without paying its mana cost » (Djinn of Wishes)", () => {
  function voeu(dessus: CardData) {
    let { g, id: djinn } = poser(debut(), real("Djinn of Wishes", { power: "4", toughness: "4" }));
    const top = g.players.p1!.zones.library[0]!;
    g = setData(g, top, dessus);
    g = addMana(g, "p1", "UUCC");
    g = act(g, "p1", { type: "activateAbility", cardId: djinn, index: 0 });
    return { g: resolve(g), top };
  }

  it("un terrain révélé peut être joué pendant la résolution et use le jeu de terrain du tour (305.3)", () => {
    let { g, top } = voeu(terrain("Île au trésor"));
    expect(g.replacementChoice).toMatchObject({ playerId: "p1" });
    g = act(g, "p1", { type: "chooseReplacement", optionId: "yes" });
    expect(g.cards[top]!.zone).toBe("battlefield");
    expect(g.players.p1!.landsPlayed).toBe(1);
  });

  it("un terrain refusé est exilé", () => {
    let { g, top } = voeu(terrain("Île au trésor"));
    g = act(g, "p1", { type: "chooseReplacement", optionId: "no" });
    expect(g.cards[top]!.zone).toBe("exile");
    expect(g.players.p1!.landsPlayed).toBe(0);
  });

  it("un sort révélé est proposé ; refusé, il est exilé", () => {
    let { g, top } = voeu(rituel("Rituel cher", 7));
    expect(g.pendingCast).toMatchObject({ cardId: top, playerId: "p1" });
    const lance = resolve(act(g, "p1", { type: "castSpell", cardId: top }));
    expect(lance.cards[top]!.zone).toBe("graveyard");
    g = act(g, "p1", { type: "declineCast", cardId: top });
    expect(g.cards[top]!.zone).toBe("exile");
    expect(g.cards[top]!.castPermission).toBeUndefined();
  });
});

describe("Copies de cartes lancées (707.12)", () => {
  function forger(sort: CardData) {
    let g = debut();
    const vise = auCimetiere(g, "p2", sort);
    g = vise.g;
    const forgery = g.players.p1!.zones.hand[0]!;
    g = setData(g, forgery, real("Flawless Forgery", { manaCost: "{1}", manaValue: 1 }));
    g = addMana(g, "p1", "C");
    g = resolve(act(g, "p1", { type: "castSpell", cardId: forgery, targets: [{ kind: "card", id: vise.id }] }));
    return { g, original: vise.id };
  }

  it("Flawless Forgery : la carte est exilée, sa copie se lance sans payer puis cesse d'exister", () => {
    let { g, original } = forger(rituel("Bénédiction", 4, "You gain 5 life."));
    expect(g.cards[original]!.zone).toBe("exile");
    const copie = g.pendingCast!.cardId;
    expect(copie).not.toBe(original);
    const life = g.players.p1!.life;
    g = resolve(act(g, "p1", { type: "castSpell", cardId: copie }));
    expect(g.players.p1!.life).toBe(life + 5);
    // 704.5e : une copie hors de la pile cesse d'exister ; l'original reste exilé.
    expect(g.cards[copie]).toBeUndefined();
    expect(g.cards[original]!.zone).toBe("exile");
  });

  it("la copie refusée cesse d'exister, l'original reste exilé", () => {
    let { g, original } = forger(rituel("Bénédiction", 4));
    const copie = g.pendingCast!.cardId;
    g = act(g, "p1", { type: "declineCast", cardId: copie });
    expect(g.pendingCast).toBeUndefined();
    expect(g.players.p1!.zones.exile).not.toContain(copie);
    expect(g.cards[original]!.zone).toBe("exile");
  });

  it("la copie choisit ses propres cibles", () => {
    let { g } = forger(rituel("Éclair", 1, "Éclair deals 3 damage to any target."));
    const copie = g.pendingCast!.cardId;
    const life = g.players.p2!.life;
    g = resolve(act(g, "p1", { type: "castSpell", cardId: copie, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.players.p2!.life).toBe(life - 3);
  });

  it("Arcane Bombardment : une carte au hasard du cimetière est exilée, puis chaque carte exilée ainsi est copiée", () => {
    let { g, id: bomb } = poser(debut(), real("Arcane Bombardment"));
    const vieux = auCimetiere(g, "p1", rituel("Vieux rituel", 3));
    g = vieux.g;
    const terrainMort = auCimetiere(g, "p1", terrain("Terrain mort"));
    g = terrainMort.g;
    const sort = g.players.p1!.zones.hand[0]!;
    g = setData(g, sort, rituel("Premier sort", 1));
    g = addMana(g, "p1", "C");
    const life = g.players.p1!.life;
    g = resolve(act(g, "p1", { type: "castSpell", cardId: sort }));
    // Le terrain ne convient pas : seul le rituel pouvait être tiré.
    expect(g.cards[vieux.id]).toMatchObject({ zone: "exile", exiledWith: bomb });
    expect(g.cards[terrainMort.id]!.zone).toBe("graveyard");
    g = resolve(act(g, "p1", { type: "castSpell", cardId: g.pendingCast!.cardId }));
    // La copie (1 PV) et le premier sort (1 PV).
    expect(g.players.p1!.life).toBe(life + 2);
  });
});

describe("« total mana value X or less » (Rod of Absorption)", () => {
  it("les sorts lancés réduisent le total restant ; ce qui dépasse n'est plus proposé", () => {
    let { g, id: rod } = poser(debut(), real("Rod of Absorption"));
    const ids: string[] = [];
    for (const [nom, mv] of [["A", 2], ["B", 2], ["C", 1]] as const) {
      const c = auCimetiere(g, "p1", rituel(nom, mv));
      g = structuredClone(act(c.g, "p1", { type: "moveCard", cardId: c.id, to: "exile", force: true }));
      g.cards[c.id]!.exiledWith = rod;
      ids.push(c.id);
    }
    g = addMana(g, "p1", "CCC");
    g = resolve(act(g, "p1", { type: "activateAbility", cardId: rod, index: 0, x: 3 }));
    const [a, b, c] = ids as [string, string, string];
    const proposes: string[] = [];
    while (g.pendingCast) {
      proposes.push(g.pendingCast.cardId);
      g = act(g, "p1", { type: "castSpell", cardId: g.pendingCast.cardId });
    }
    // Un des deux sorts à 2, et celui à 1 : l'autre sort à 2 dépasserait le total de 3.
    expect(proposes).toHaveLength(2);
    expect(proposes).toContain(c);
    const reste = proposes.includes(a) ? b : a;
    expect(g.cards[reste]!.zone).toBe("exile");
    expect(g.cards[reste]!.castPermission).toBeUndefined();
  });
});

describe("« Cast the exiled card … If you do, … » (Smuggler's Buggy)", () => {
  it("le véhicule ne revient en main que si le sort est lancé", () => {
    for (const lancer of [true, false]) {
      let g = debut();
      const cachee = { id: g.players.p1!.zones.library[1]! };
      g = setData(g, cachee.id, rituel("Marchandise", 6));
      const buggy = g.players.p1!.zones.hand[0]!;
      g = setData(g, buggy, real("Smuggler's Buggy", { power: "5", toughness: "5" }));
      g = act(g, "p1", { type: "moveCard", cardId: buggy, to: "battlefield", force: true });
      const attend = () => g.stack.find((id) => g.cards[id]!.cardChoice);
      while (!attend()) g = act(g, g.priority!.playerId, { type: "passPriority" });
      g = resolve(act(g, "p1", { type: "chooseCards", cardId: attend()!, cardIds: [cachee.id] }));
      expect(g.cards[cachee.id]).toMatchObject({ zone: "exile", exiledWith: buggy });
      g = structuredClone(g);
      g.cards[buggy]!.summoningSick = false;
      const pilote = g.players.p1!.zones.hand[0]!;
      g = setData(g, pilote, fakeCard("Pilote", { typeLine: "Creature — Human", power: "2", toughness: "2" }));
      g = structuredClone(act(g, "p1", { type: "moveCard", cardId: pilote, to: "battlefield", force: true }));
      g.cards[pilote]!.summoningSick = false;
      g = resolve(act(g, "p1", { type: "activateAbility", cardId: buggy, index: 0, crew: [pilote] }));
      g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
      g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: buggy, defender: "p2" }] });
      g = resolve(act(g, "p1", { type: "nextStep", to: "combatDamage" }));
      expect(g.pendingCast).toMatchObject({ cardId: cachee.id });
      g = resolve(act(g, "p1", lancer ? { type: "castSpell", cardId: cachee.id } : { type: "declineCast", cardId: cachee.id }));
      expect(g.cards[buggy]!.zone).toBe(lancer ? "hand" : "battlefield");
    }
  });
});

describe("Permissions durables d'une carte exilée", () => {
  it("Rundvelt Hordemaster : un Gobelin se lance jusqu'à la fin du prochain tour, une autre carte jamais", () => {
    for (const [type, ok] of [["Creature — Goblin", true], ["Creature — Elf", false]] as const) {
      let { g, id } = poser(debut(), real("Rundvelt Hordemaster", { power: "2", toughness: "2" }));
      const top = g.players.p1!.zones.library[0]!;
      g = setData(g, top, fakeCard("Dessus", { typeLine: type, manaCost: "{1}", manaValue: 1, power: "1", toughness: "1" }));
      g = resolve(act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true }));
      expect(g.cards[top]!.zone).toBe("exile");
      expect(!!g.cards[top]!.castPermission).toBe(ok);
      if (!ok) continue;
      g = endTurn(g, "p1");
      g = endTurn(g, "p2");
      // Encore permise pendant le prochain tour de p1, plus après.
      expect(g.turn.activePlayerId).toBe("p1");
      expect(exilePermissionHolds(g, g.cards[top]!)).toBe(true);
      g = endTurn(g, "p1");
      expect(!!g.cards[top]!.castPermission && exilePermissionHolds(g, g.cards[top]!)).toBe(false);
    }
  });

  it("Neyali : la carte ne se joue que les tours où un jeton a attaqué", () => {
    let { g, id } = poser(debut(), real("Neyali, Suns' Vanguard", { power: "3", toughness: "3" }));
    const top = g.players.p1!.zones.library[0]!;
    const jeton = g.players.p1!.zones.hand[0]!;
    g = setData(g, jeton, fakeCard("Soldat", { typeLine: "Creature — Soldier", power: "1", toughness: "1" }));
    g = structuredClone(act(g, "p1", { type: "moveCard", cardId: jeton, to: "battlefield", force: true }));
    Object.assign(g.cards[jeton]!, { isToken: true, summoningSick: false });
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = resolve(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: jeton, defender: "p2" }] }));
    expect(g.cards[top]!.castPermission).toMatchObject({ lands: true, when: { sourceId: id } });
    expect(exilePermissionHolds(g, g.cards[top]!)).toBe(true);
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    // Au tour suivant de p1, aucun jeton n'a encore attaqué : permission gardée, mais pas utilisable.
    expect(g.turn.activePlayerId).toBe("p1");
    expect(g.cards[top]!.castPermission).toBeDefined();
    expect(exilePermissionHolds(g, g.cards[top]!)).toBe(false);
  });

  it("Fiend of the Shadows : la carte exilée de la main d'un joueur se joue tant qu'elle reste exilée, terrain compris", () => {
    let { g, id } = poser(debut(), real("Fiend of the Shadows", { power: "3", toughness: "3" }));
    g = structuredClone(g);
    const carte = g.players.p2!.zones.hand[0]!;
    // Une seule carte en main : le joueur n'a pas à choisir.
    for (const autre of g.players.p2!.zones.hand.slice(1)) g = act(g, "p2", { type: "moveCard", cardId: autre, to: "library", force: true });
    g = setData(g, carte, terrain("Marais volé"));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: id, defender: "p2" }] });
    g = resolve(act(g, "p1", { type: "nextStep", to: "combatDamage" }));
    g = resolve(act(g, "p1", { type: "nextStep", to: "main2" }));
    expect(g.cards[carte]!.zone).toBe("exile");
    g = act(g, "p1", { type: "playLand", cardId: carte });
    expect(g.cards[carte]).toMatchObject({ zone: "battlefield", controllerId: "p1", ownerId: "p2" });
  });

  it("Theater of Horrors : les cartes exilées ne se jouent que pendant son tour, si un adversaire a perdu des points de vie", () => {
    let { g, id } = poser(debut(), real("Theater of Horrors"));
    const top = g.players.p1!.zones.library[0]!;
    g = structuredClone(act(g, "p1", { type: "moveCard", cardId: top, to: "exile", force: true }));
    g.cards[top]!.exiledWith = id;
    const refus = applyAction(g, { actorId: "p1", action: { type: "playLand", cardId: top } });
    expect(refus.ok).toBe(false);
    g = resolve(act(addMana(g, "p1", "CCCR"), "p1", { type: "activateAbility", cardId: id, index: 0, targets: [{ kind: "player", id: "p2" }] }));
    g = act(g, "p1", { type: "playLand", cardId: top });
    expect(g.cards[top]!.zone).toBe("battlefield");
  });

  it("Norin : la créature bloquée est exilée depuis le champ de bataille, puis se rejoue ce tour-ci", () => {
    const norin = fakeCard("Norin, Swift Survivalist", { typeLine: "Legendary Creature — Human Coward", oracleText: "Norin can't block.\nWhenever a creature you control becomes blocked, you may exile it. You may play that card from exile this turn.", power: "2", toughness: "1" });
    let { g } = poser(debut(), norin);
    const ours = poser(g, fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{2}", manaValue: 2, power: "2", toughness: "2" }));
    g = ours.g;
    const mur = g.players.p2!.zones.hand[0]!;
    g = setData(g, mur, fakeCard("Mur", { typeLine: "Creature — Wall", power: "0", toughness: "4" }));
    g = act(g, "p2", { type: "moveCard", cardId: mur, to: "battlefield", force: true });
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ours.id, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: mur, attackerId: ours.id }] });
    for (let i = 0; i < 10 && g.cards[ours.id]!.zone === "battlefield"; i++) {
      const attend = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision);
      g = attend ? act(g, "p1", { type: "decideOptional", cardId: attend, accept: true }) : act(g, g.priority!.playerId, { type: "passPriority" });
    }
    expect(g.cards[ours.id]!.zone).toBe("exile");
    expect(g.cards[ours.id]!.castPermission).toMatchObject({ caster: "p1", free: false, turn: g.turn.number });
  });
});

describe("« You choose a nonland card from it. Exile that card. » (Night Terrors)", () => {
  it("la carte choisie est exilée, pas défaussée (701.9a)", () => {
    let g = debut();
    const sort = g.players.p1!.zones.hand[0]!;
    g = setData(g, sort, fakeCard("Night Terrors", { typeLine: "Sorcery", manaCost: "{2}", manaValue: 2, oracleText: "Target player reveals their hand. You choose a nonland card from it. Exile that card." }));
    const volee = g.players.p2!.zones.hand[0]!;
    g = setData(g, volee, rituel("Secret", 3));
    g = act(addMana(g, "p1", "CC"), "p1", { type: "castSpell", cardId: sort, targets: [{ kind: "player", id: "p2" }] });
    while (g.stack.length > 0 && !g.cards[sort]!.cardChoice) g = act(g, g.priority!.playerId, { type: "passPriority" });
    g = resolve(act(g, "p1", { type: "chooseCards", cardId: sort, cardIds: [volee] }));
    expect(g.cards[volee]!.zone).toBe("exile");
    expect(g.players.p2!.zones.graveyard).not.toContain(volee);
  });
});

describe("Copie d'une carte de permanent (Wondrous Crucible)", () => {
  it("la copie lancée devient un jeton sur le champ de bataille (707.10f, 111.13)", () => {
    let { g } = poser(debut(), real("Wondrous Crucible"));
    const ours = auCimetiere(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{2}", manaValue: 2, power: "2", toughness: "2" }));
    g = resolve(act(ours.g, "p1", { type: "nextStep", to: "end" }));
    expect(g.cards[ours.id]!.zone).toBe("exile");
    const copie = g.pendingCast!.cardId;
    g = resolve(act(g, "p1", { type: "castSpell", cardId: copie }));
    const jeton = Object.values(g.cards).find((c) => c.zone === "battlefield" && g.cardData[c.cardId]!.name === "Ours");
    expect(jeton).toMatchObject({ isToken: true, controllerId: "p1" });
  });
});
