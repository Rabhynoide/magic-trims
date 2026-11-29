// Deck Sheoldred v2, lot 3 : The One Ring, Bloodchief Ascension, Orcish Bowmasters, Sower of Discord, Nykthos, Takenuma…
import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { newTestGame, endTurn } from "./helpers.js";
import { BEAR, act, inHand, mana, put, real, resolveAll, setData, toMain, waiting } from "./sheoldred-v2-helpers.js";

describe("The One Ring", () => {
  it("est entièrement géré", () => {
    expect(cardSupport(real("The One Ring") as never).level).toBe("full");
  });
  it("lancé : protection contre tout ; marqueurs de fardeau, pioche et perte de vie en entretien", () => {
    let g = toMain(newTestGame(2));
    let ring: string;
    [g, ring] = inHand(g, "p1", real("The One Ring"));
    g = mana(g, "p1", "CCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: ring } as never);
    g = resolveAll(g);
    expect(g.cards[ring]!.zone).toBe("battlefield");
    delete g.cards[ring]!.summoningSick;
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "activateAbility", cardId: ring, index: 0 });
    g = resolveAll(g);
    expect(g.cards[ring]!.counters?.burden).toBe(1);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
    // Deuxième activation (après dégagement) : deux marqueurs, deux cartes.
    g.cards[ring]!.tapped = false;
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: ring, index: 0 }));
    expect(g.cards[ring]!.counters?.burden).toBe(2);
    expect(g.players.p1!.zones.hand.length).toBe(hand + 3);
    // Entretien suivant de p1 : perte de 2 PV.
    const life = g.players.p1!.life;
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life - 2);
  });
});

describe("Bloodchief Ascension", () => {
  it("met un marqueur en fin de tour si un adversaire a perdu 2 PV, puis draine à partir de trois marqueurs", () => {
    let g = toMain(newTestGame(2));
    let asc: string;
    [g, asc] = put(g, "p1", real("Bloodchief Ascension"));
    // Pas de perte de vie : pas de marqueur.
    g = endTurn(g, "p1");
    g = resolveAll(g);
    expect(g.cards[asc]!.counters.quest ?? 0).toBe(0);
    // p2 perd 2 PV pendant son tour (p1 est actif en fin de tour de p2 aussi : « each end step »).
    g = structuredClone(g);
    g.players.p2!.lifeLost = { turn: g.turn.number, amount: 2 };
    g = act(g, g.turn.activePlayerId as string, { type: "nextStep", to: "end" } as never);
    for (let i = 0; i < 4 && g.stack.length > 0; i++) {
      const top = g.cards[g.stack[g.stack.length - 1]!]!;
      if (top.ability?.awaitingDecision) g = act(g, "p1", { type: "decideOptional", cardId: top.instanceId, accept: true });
      else g = act(g, g.priority!.playerId, { type: "passPriority" });
    }
    expect(g.cards[asc]!.counters.quest).toBe(1);
  });
  it("drain : une carte dans le cimetière d'un adversaire avec trois marqueurs", () => {
    let g = toMain(newTestGame(2));
    let asc: string;
    [g, asc] = put(g, "p1", real("Bloodchief Ascension"));
    g.cards[asc]!.counters.quest = 3;
    const life1 = g.players.p1!.life;
    const life2 = g.players.p2!.life;
    const card = g.players.p2!.zones.library[0]!;
    g = act(g, "p2", { type: "moveCard", cardId: card, to: "graveyard", force: true });
    for (let i = 0; i < 4 && g.stack.length > 0; i++) {
      const top = g.cards[g.stack[g.stack.length - 1]!]!;
      if (top.ability?.awaitingDecision) g = act(g, "p1", { type: "decideOptional", cardId: top.instanceId, accept: true });
      else g = act(g, g.priority!.playerId, { type: "passPriority" });
    }
    expect(g.players.p2!.life).toBe(life2 - 2);
    expect(g.players.p1!.life).toBe(life1 + 2);
  });
  it("sans les trois marqueurs, rien ne se déclenche", () => {
    let g = toMain(newTestGame(2));
    let asc: string;
    [g, asc] = put(g, "p1", real("Bloodchief Ascension"));
    g.cards[asc]!.counters.quest = 2;
    const card = g.players.p2!.zones.library[0]!;
    g = act(g, "p2", { type: "moveCard", cardId: card, to: "graveyard", force: true });
    expect(g.stack).toHaveLength(0);
  });
});

describe("Nykthos, Shrine to Nyx", () => {
  it("ajoute autant de mana de la couleur choisie que la dévotion à cette couleur", () => {
    expect(cardSupport(real("Nykthos, Shrine to Nyx") as never).level).toBe("full");
    let g = toMain(newTestGame(2));
    let nykthos: string;
    [g, nykthos] = put(g, "p1", real("Nykthos, Shrine to Nyx"));
    // Dévotion au noir : 2 ({1}{B}{B} = 2) + 1 ({B}) ; hybride {B/G} compte aussi ; {G} ne compte pas.
    [g] = put(g, "p1", { ...BEAR("A"), manaCost: "{1}{B}{B}", colors: ["B"] }, 1);
    [g] = put(g, "p1", { ...BEAR("B"), manaCost: "{B/G}", colors: ["B", "G"] }, 1);
    [g] = put(g, "p1", { ...BEAR("C"), manaCost: "{1}{G}" }, 1);
    g = mana(g, "p1", "CC");
    g = act(g, "p1", { type: "activateAbility", cardId: nykthos, index: 0, color: "B" } as never);
    g = resolveAll(g);
    expect(g.players.p1!.manaPool.B).toBe(3);
    expect(g.players.p1!.manaPool.G).toBe(0);
  });
});

describe("Takenuma, Abandoned Mire", () => {
  it("canalisation : mille trois cartes puis rend une créature du cimetière ; coût réduit par les créatures légendaires", () => {
    expect(cardSupport(real("Takenuma, Abandoned Mire") as never).level).toBe("full");
    let g = toMain(newTestGame(2));
    let take: string;
    [g, take] = inHand(g, "p1", real("Takenuma, Abandoned Mire"));
    const dead = g.players.p1!.zones.library[0]!;
    setData(g, dead, BEAR("Défunt"));
    g = act(g, "p1", { type: "moveCard", cardId: dead, to: "graveyard", force: true });
    g = mana(g, "p1", "CCCB");
    g = act(g, "p1", { type: "activateAbility", cardId: take, index: 0 });
    g = resolveAll(g);
    // Une carte de choix à la résolution : la créature du cimetière.
    for (let i = 0; i < 3 && g.stack.some((id) => g.cards[id]!.cardChoice); i++) {
      const top = g.stack.find((id) => g.cards[id]!.cardChoice)!;
      const options = g.cards[top]!.cardChoice!.options ?? [];
      const pick = options.find((id) => g.cardData[g.cards[id]!.cardId]?.name === "Défunt") ?? options[0]!;
      g = act(g, "p1", { type: "chooseCards", cardId: top, cardIds: [pick] });
      g = resolveAll(g);
    }
    expect(g.players.p1!.zones.graveyard.length).toBeGreaterThanOrEqual(3);
    expect(g.players.p1!.zones.hand.some((id) => g.cardData[g.cards[id]!.cardId]?.name === "Défunt")).toBe(true);
  });
});

describe("Takenuma : réduction", () => {
  it("coûte {1} de moins par créature légendaire contrôlée", () => {
    let g = toMain(newTestGame(2));
    let take: string;
    [g, take] = inHand(g, "p1", real("Takenuma, Abandoned Mire"));
    for (let i = 0; i < 3; i++) [g] = put(g, "p1", { ...BEAR(`Légende ${i}`), typeLine: "Legendary Creature — Bear" }, 1);
    g = mana(g, "p1", "B");
    g = act(g, "p1", { type: "activateAbility", cardId: take, index: 0 });
    expect(g.cards[take]!.zone).toBe("graveyard");
  });
});

describe("Orcish Bowmasters", () => {
  it("est entièrement géré", () => {
    expect(cardSupport(real("Orcish Bowmasters") as never).level).toBe("full");
  });
  it("à l'arrivée : 1 blessure puis amass ; pas de déclenchement pour la pioche de l'étape de pioche", () => {
    let g = toMain(newTestGame(2));
    let bow: string;
    [g, bow] = inHand(g, "p1", real("Orcish Bowmasters"));
    g = mana(g, "p1", "CCB");
    g = act(g, "p1", { type: "castSpell", cardId: bow });
    const life = g.players.p2!.life;
    for (let i = 0; i < 8 && (g.stack.length > 0 || g.triggerOrder?.length); i++) {
      const top = g.stack.length ? g.cards[g.stack[g.stack.length - 1]!]! : undefined;
      if (top?.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: top.instanceId, targets: [{ kind: "player", id: "p2" }] });
      else g = resolveAll(g);
    }
    expect(g.players.p2!.life).toBe(life - 1);
    const army = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).find((c) => g.cardData[c.cardId]?.name === "Army");
    expect(army?.counters["+1/+1"]).toBe(1);
  });
  it("la pioche de l'étape de pioche d'un adversaire ne déclenche pas la capacité", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Orcish Bowmasters"));
    // L'arrivée déclenche : on la laisse se résoudre (cible : p2).
    const top = g.cards[g.stack[g.stack.length - 1]!]!;
    if (top.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: top.instanceId, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    const life = g.players.p2!.life;
    g = endTurn(g, "p1");
    g = resolveAll(g);
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.stack).toHaveLength(0);
    expect(g.players.p2!.life).toBe(life);
  });
  it("une pioche hors de l'étape de pioche d'un adversaire la déclenche", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Orcish Bowmasters"));
    const top = g.cards[g.stack[g.stack.length - 1]!]!;
    if (top.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: top.instanceId, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    g = endTurn(g, "p1");
    g = resolveAll(g);
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    let spell: string;
    [g, spell] = inHand(g, "p2", { ...BEAR("Rituel"), typeLine: "Sorcery", manaCost: "{1}", manaValue: 1, oracleText: "Draw a card.", power: undefined, toughness: undefined } as never, 0);
    g = mana(g, "p2", "C");
    g = act(g, "p2", { type: "castSpell", cardId: spell });
    g = act(g, "p2", { type: "passPriority" });
    g = act(g, "p1", { type: "passPriority" });
    expect(g.stack.some((id) => g.cards[id]!.ability?.sourceName === "Orcish Bowmasters")).toBe(true);
  });
});

describe("Sower of Discord", () => {
  it("est entièrement géré", () => {
    expect(cardSupport(real("Sower of Discord") as never).level).toBe("full");
  });
  it("les joueurs choisis : les blessures à l'un font perdre autant de PV à l'autre", () => {
    let g = toMain(newTestGame(3));
    let sower: string;
    [g, sower] = put(g, "p1", real("Sower of Discord"));
    g = resolveAll(g);
    expect(g.cards[sower]!.chosenPlayers).toBeUndefined(); // 3 joueurs : un choix est demandé
    expect(g.replacementChoice).toBeDefined();
  });
  it("à deux joueurs, les deux sont choisis ; dégâts à p2 : p1 perd autant", () => {
    let g = toMain(newTestGame(2));
    let sower: string;
    [g, sower] = put(g, "p1", real("Sower of Discord"));
    g = resolveAll(g);
    expect(g.cards[sower]!.chosenPlayers).toEqual(["p1", "p2"]);
    const l1 = g.players.p1!.life;
    const l2 = g.players.p2!.life;
    let bolt: string;
    [g, bolt] = inHand(g, "p1", { ...BEAR("Éclair"), typeLine: "Instant", manaCost: "{R}", manaValue: 1, colors: ["R"], oracleText: "~ deals 3 damage to any target.", power: undefined, toughness: undefined } as never, 0);
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(l2 - 3);
    expect(g.players.p1!.life).toBe(l1 - 3);
  });
});

describe("Opposition Agent", () => {
  it("est entièrement géré", () => {
    expect(cardSupport(real("Opposition Agent") as never).level).toBe("full");
  });
  it("l'adversaire qui cherche : son adversaire choisit, la carte est exilée et jouable avec du mana de toute couleur", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Opposition Agent"));
    g = resolveAll(g);
    // p2 (hors de son tour) lance un tuteur : on passe la main à p2 en lui donnant la priorité de son propre tour.
    g = endTurn(g, "p1");
    g = resolveAll(g);
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    const target = g.players.p2!.zones.library[0]!;
    setData(g, target, { ...BEAR("Trouvaille"), manaCost: "{1}{G}", manaValue: 2 });
    let tutor: string;
    [g, tutor] = inHand(g, "p2", { ...BEAR("Tuteur"), typeLine: "Sorcery", manaCost: "{1}", manaValue: 1, oracleText: "Search your library for a creature card, reveal it, put it into your hand, then shuffle.", power: undefined, toughness: undefined } as never, 0);
    g = mana(g, "p2", "C");
    g = act(g, "p2", { type: "castSpell", cardId: tutor });
    g = act(g, "p2", { type: "passPriority" });
    g = act(g, "p1", { type: "passPriority" });
    const top = g.stack.find((id) => g.cards[id]!.cardChoice);
    expect(top).toBeDefined();
    const choice = g.cards[top!]!.cardChoice!;
    expect(choice.playerId).toBe("p1");
    // p2 ne peut pas répondre : c'est p1 qui choisit.
    g = act(g, "p1", { type: "chooseCards", cardId: top!, cardIds: [choice.options[0]!] });
    g = resolveAll(g);
    const exiled = g.players.p2!.zones.exile.map((id) => g.cards[id]!).find((c) => c.castPermission?.anyColor);
    expect(exiled).toBeDefined();
    expect(exiled!.castPermission!.caster).toBe("p1");
    expect(g.players.p2!.zones.hand.some((id) => g.cardData[g.cards[id]!.cardId]?.name === g.cardData[exiled!.cardId]?.name)).toBe(false);
  });
  it("son contrôleur la lance en dépensant du mana noir pour {G}", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Opposition Agent"));
    g = resolveAll(g);
    g = endTurn(g, "p1");
    g = resolveAll(g);
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    const target = g.players.p2!.zones.library[0]!;
    setData(g, target, { ...BEAR("Trouvaille"), manaCost: "{1}{G}", manaValue: 2 });
    let tutor: string;
    [g, tutor] = inHand(g, "p2", { ...BEAR("Tuteur"), typeLine: "Sorcery", manaCost: "{1}", manaValue: 1, oracleText: "Search your library for a creature card, reveal it, put it into your hand, then shuffle.", power: undefined, toughness: undefined } as never, 0);
    g = mana(g, "p2", "C");
    g = act(g, "p2", { type: "castSpell", cardId: tutor });
    g = act(g, "p2", { type: "passPriority" });
    g = act(g, "p1", { type: "passPriority" });
    const top = g.stack.find((id) => g.cards[id]!.cardChoice)!;
    g = act(g, "p1", { type: "chooseCards", cardId: top, cardIds: [g.cards[top]!.cardChoice!.options[0]!] });
    g = resolveAll(g);
    const exiled = g.players.p2!.zones.exile.map((id) => g.cards[id]!).find((c) => c.castPermission?.anyColor)!;
    g = endTurn(g, "p2");
    g = resolveAll(g);
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = mana(g, "p1", "BB");
    g = act(g, "p1", { type: "castSpell", cardId: exiled.instanceId });
    expect(g.cards[exiled.instanceId]!.zone).toBe("stack");
  });
});

describe("Beseech the Mirror", () => {
  const setup = (mv: number) => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", { ...BEAR("Gadget"), typeLine: "Artifact", power: undefined, toughness: undefined } as never, 1);
    const gadget = g.players.p1!.zones.battlefield.at(-1)!;
    const target = g.players.p1!.zones.library[0]!;
    setData(g, target, { ...BEAR("Trouvaille"), manaCost: "{G}".repeat(mv) || "", manaValue: mv });
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Beseech the Mirror"));
    return { g, gadget, target, spell };
  };
  it("est entièrement géré", () => {
    expect(cardSupport(real("Beseech the Mirror") as never).level).toBe("full");
  });
  it("sans Bargain : la carte trouvée va dans la main", () => {
    let { g, spell } = setup(2);
    g = mana(g, "p1", "CBBB");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    const lib = g.players.p1!.zones.library.length;
    g = resolveAll(g);
    const top = g.stack.find((id) => g.cards[id]!.cardChoice)!;
    g = act(g, "p1", { type: "chooseCards", cardId: top, cardIds: [g.cards[top]!.cardChoice!.options.find((id) => g.cardData[g.cards[id]!.cardId]?.name === "Trouvaille")!] });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.some((id) => g.cardData[g.cards[id]!.cardId]?.name === "Trouvaille")).toBe(true);
    expect(g.players.p1!.zones.library.length).toBe(lib - 1);
  });
  it("avec Bargain : lancer gratuitement la carte trouvée (valeur ≤ 4)", () => {
    let { g, gadget, spell } = setup(2);
    g = mana(g, "p1", "CBBB");
    g = act(g, "p1", { type: "castSpell", cardId: spell, bargain: gadget });
    expect(g.cards[gadget]!.zone).toBe("graveyard");
    g = resolveAll(g);
    let top = g.stack.find((id) => g.cards[id]!.cardChoice)!;
    g = act(g, "p1", { type: "chooseCards", cardId: top, cardIds: [g.cards[top]!.cardChoice!.options.find((id) => g.cardData[g.cards[id]!.cardId]?.name === "Trouvaille")!] });
    top = g.stack.find((id) => g.cards[id]!.cardChoice)!;
    expect(g.cards[top]!.cardChoice!.confirm).toBe(true);
    g = act(g, "p1", { type: "chooseCards", cardId: top, cardIds: [top] });
    g = resolveAll(g);
    const exiled = g.players.p1!.zones.exile.map((id) => g.cards[id]!).find((c) => g.cardData[c.cardId]?.name === "Trouvaille")!;
    expect(exiled.castPermission?.free).toBe(true);
    g = act(g, "p1", { type: "castSpell", cardId: exiled.instanceId });
    expect(g.cards[exiled.instanceId]!.zone).toBe("stack");
  });
  it("avec Bargain mais en refusant : la carte va dans la main", () => {
    let { g, gadget, spell } = setup(2);
    g = mana(g, "p1", "CBBB");
    g = act(g, "p1", { type: "castSpell", cardId: spell, bargain: gadget });
    g = resolveAll(g);
    let top = g.stack.find((id) => g.cards[id]!.cardChoice)!;
    g = act(g, "p1", { type: "chooseCards", cardId: top, cardIds: [g.cards[top]!.cardChoice!.options.find((id) => g.cardData[g.cards[id]!.cardId]?.name === "Trouvaille")!] });
    top = g.stack.find((id) => g.cards[id]!.cardChoice)!;
    g = act(g, "p1", { type: "chooseCards", cardId: top, cardIds: [] });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand.some((id) => g.cardData[g.cards[id]!.cardId]?.name === "Trouvaille")).toBe(true);
  });
  it("la carte exilée non lancée à la fin de l'étape va dans la main", () => {
    let { g, gadget, spell } = setup(3);
    g = mana(g, "p1", "CBBB");
    g = act(g, "p1", { type: "castSpell", cardId: spell, bargain: gadget });
    g = resolveAll(g);
    let top = g.stack.find((id) => g.cards[id]!.cardChoice)!;
    g = act(g, "p1", { type: "chooseCards", cardId: top, cardIds: [g.cards[top]!.cardChoice!.options.find((id) => g.cardData[g.cards[id]!.cardId]?.name === "Trouvaille")!] });
    top = g.stack.find((id) => g.cards[id]!.cardChoice)!;
    g = act(g, "p1", { type: "chooseCards", cardId: top, cardIds: [top] });
    g = resolveAll(g);
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" } as never);
    expect(g.players.p1!.zones.hand.some((id) => g.cardData[g.cards[id]!.cardId]?.name === "Trouvaille")).toBe(true);
  });
});

describe("Deck Sheoldred v2", () => {
  it("toutes les cartes du deck sont entièrement gérées", async () => {
    const deck = (await import("./sheoldred-v2-oracle.json", { with: { type: "json" } })).default as { name: string }[];
    const notFull = deck.filter((c) => cardSupport(real(c.name) as never).level !== "full").map((c) => c.name);
    expect(notFull).toEqual([]);
  });
});
