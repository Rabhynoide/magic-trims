import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, keepTriggerOrder, endTurn, advanceUntil } from "./helpers.js";
import deck from "./giada-oracle.json" with { type: "json" };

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string; faces?: CardData["faces"] };

/** Une carte du deck Giada, avec son texte Oracle exact. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...(c.loyalty ? { loyalty: c.loyalty } : {}),
    ...(c.faces ? { faces: c.faces.map((f) => ({ ...f, manaCost: f.manaCost ?? "" })) } : {}),
    ...extra,
  });
}

/** Met la carte (donnée) dans la main, puis dans la zone voulue (sans mal d'invocation). */
function poser(g: GameState, playerId: string, card: CardData, zone: "battlefield" | "graveyard" | "hand" = "battlefield", n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  if (zone !== "hand") {
    g = act(g, playerId, { type: "moveCard", cardId: id, to: zone, force: true });
    delete g.cards[id]!.summoningSick;
  }
  return [g, id];
}

/** Passe la priorité jusqu'à la pile vide ou une décision à prendre. */
function resoudre(g: GameState, max = 60): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  g = structuredClone(g);
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g.players[playerId]!.manaPool[m as "W"] = (g.players[playerId]!.manaPool[m as "W"] ?? 0) + 1;
  return g;
}

const debut = () => act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
const ours = (nom = "Ours", extra: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, power: "2", toughness: "2", ...extra });
const surLeChamp = (g: GameState, pid: string, filtre: (c: GameState["cards"][string]) => boolean = () => true) => g.players[pid]!.zones.battlefield.filter((id) => filtre(g.cards[id]!));
const engager = (g: GameState, id: string): GameState => { g = structuredClone(g); g.cards[id]!.tapped = true; return g; };

describe("Deck Giada, Font of Hope : lecture", () => {
  it("toutes les cartes du deck sont gérées à 100 %", () => {
    for (const c of deck as OracleCard[]) {
      const r = cardSupport(c as never);
      expect({ nom: c.name, unknown: r.unknown }).toEqual({ nom: c.name, unknown: [] });
      expect(r.level, c.name).toBe("full");
    }
  });
});

describe("Halo Fountain : dégager des créatures engagées comme coût", () => {
  it("{W}, {T}, dégager une créature engagée : un jeton Citoyen 1/1", () => {
    let g = debut();
    let fontaine: string, a: string;
    [g, fontaine] = poser(g, "p1", real("Halo Fountain"));
    [g, a] = poser(g, "p1", ours("A"));
    g = engager(g, a);
    g = mana(g, "p1", "W");
    g = resoudre(act(g, "p1", { type: "activateAbility", cardId: fontaine, index: 0, tap: [a] }));
    expect(g.cards[a]!.tapped).toBe(false);
    expect(g.cards[fontaine]!.tapped).toBe(true);
    const jetons = surLeChamp(g, "p1", (c) => c.isToken);
    expect(jetons).toHaveLength(1);
    expect(g.cardData[g.cards[jetons[0]!]!.cardId]!.typeLine).toMatch(/Citizen/);
    expect(creatureStats(g, g.cards[jetons[0]!]!)).toMatchObject({ power: 1, toughness: 1 });
  });

  it("refuse de dégager une créature déjà dégagée", () => {
    let g = debut();
    let fontaine: string, a: string;
    [g, fontaine] = poser(g, "p1", real("Halo Fountain"));
    [g, a] = poser(g, "p1", ours("A"));
    g = mana(g, "p1", "W");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: fontaine, index: 0, tap: [a] })).toMatch(/engagé/);
  });

  it("{W}{W}, {T}, dégager deux créatures engagées : piocher une carte", () => {
    let g = debut();
    let fontaine: string, a: string, b: string;
    [g, fontaine] = poser(g, "p1", real("Halo Fountain"));
    [g, a] = poser(g, "p1", ours("A"));
    [g, b] = poser(g, "p1", ours("B"));
    g = engager(engager(g, a), b);
    g = mana(g, "p1", "WW");
    const main = g.players.p1!.zones.hand.length;
    g = resoudre(act(g, "p1", { type: "activateAbility", cardId: fontaine, index: 1, tap: [a, b] }));
    expect(g.players.p1!.zones.hand.length).toBe(main + 1);
    expect(g.cards[a]!.tapped || g.cards[b]!.tapped).toBe(false);
  });

  it("quinze créatures engagées dégagées : le contrôleur gagne la partie", () => {
    let g = debut();
    let fontaine: string;
    g = act(g, "p1", { type: "draw", count: 10 });
    [g, fontaine] = poser(g, "p1", real("Halo Fountain"));
    const ids: string[] = [];
    for (let i = 0; i < 15; i++) {
      let id: string;
      [g, id] = poser(g, "p1", ours(`C${i}`));
      g = engager(g, id);
      ids.push(id);
    }
    g = mana(g, "p1", "WWWWW");
    g = resoudre(act(g, "p1", { type: "activateAbility", cardId: fontaine, index: 2, tap: ids }));
    expect(ids.every((id) => !g.cards[id]!.tapped)).toBe(true);
    expect(g.players.p2!.lostReason).toMatch(/gagne/);
  });
});

describe("Angelic Field Marshal : Lieutenant", () => {
  it("+2/+2 et vigilance pour les créatures seulement si l'on contrôle son commandant", () => {
    let g = debut();
    let marechal: string, cmd: string, autre: string;
    [g, marechal] = poser(g, "p1", real("Angelic Field Marshal"));
    [g, autre] = poser(g, "p1", ours("Autre"));
    const base = creatureStats(g, g.cards[marechal]!);
    expect(hasKeyword(g, g.cards[autre]!, "Vigilance")).toBe(false);
    [g, cmd] = poser(g, "p1", fakeCard("Commandant", { typeLine: "Legendary Creature — Human", power: "2", toughness: "2" }));
    g = structuredClone(g);
    g.cards[cmd]!.isCommander = true;
    expect(creatureStats(g, g.cards[marechal]!)).toMatchObject({ power: base.power + 2, toughness: base.toughness + 2 });
    expect(creatureStats(g, g.cards[autre]!)).toMatchObject({ power: 2, toughness: 2 });
    expect(hasKeyword(g, g.cards[autre]!, "Vigilance")).toBe(true);
    expect(hasKeyword(g, g.cards[cmd]!, "Vigilance")).toBe(true);
  });
});

describe("Endless Atlas : trois terrains du même nom", () => {
  const terrain = (nom: string) => fakeCard(nom, { typeLine: nom === "Plains" || nom === "Island" ? `Basic Land — ${nom}` : "Land" });
  it("refuse l'activation sans trois terrains de même nom, l'autorise avec", () => {
    let g = debut();
    let atlas: string;
    [g, atlas] = poser(g, "p1", real("Endless Atlas"));
    [g] = poser(g, "p1", terrain("Plains"));
    [g] = poser(g, "p1", terrain("Plains"));
    [g] = poser(g, "p1", terrain("Island"));
    g = mana(g, "p1", "CC");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: atlas, index: 0 })).toMatch(/seulement|ne peut|condition|Activate/i);
    [g] = poser(g, "p1", terrain("Plains"));
    const main = g.players.p1!.zones.hand.length;
    g = resoudre(act(g, "p1", { type: "activateAbility", cardId: atlas, index: 0 }));
    expect(g.players.p1!.zones.hand.length).toBe(main + 1);
  });
});

describe("Angel of Jubilation : plus de PV ni de créatures sacrifiées en coût", () => {
  const pion = () => fakeCard("Pion", { typeLine: "Artifact", oracleText: "Pay 2 life: Draw a card.\nSacrifice a creature: Draw a card.\nSacrifice an artifact: Gain 1 life." });
  it("refuse de payer des PV ou de sacrifier une créature pour activer, accepte un artefact", () => {
    let g = debut();
    let machine: string, a: string, art: string;
    [g] = poser(g, "p1", real("Angel of Jubilation"));
    [g, machine] = poser(g, "p1", pion());
    [g, a] = poser(g, "p1", ours("A"));
    [g, art] = poser(g, "p1", fakeCard("Bibelot", { typeLine: "Artifact" }));
    expect(refuse(g, "p1", { type: "activateAbility", cardId: machine, index: 0 })).toMatch(/points de vie/);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: machine, index: 1, sacrifice: a })).toMatch(/créatures/);
    // Un artefact reste sacrifiable.
    g = resoudre(act(g, "p1", { type: "activateAbility", cardId: machine, index: 2, sacrifice: art }));
    expect(g.cards[art]!.zone).toBe("graveyard");
  });

  it("sans l'Ange, payer des PV est permis", () => {
    let g = debut();
    let machine: string;
    [g, machine] = poser(g, "p1", pion());
    const main = g.players.p1!.zones.hand.length;
    g = resoudre(act(g, "p1", { type: "activateAbility", cardId: machine, index: 0 }));
    expect(g.players.p1!.life).toBe(38);
    expect(g.players.p1!.zones.hand.length).toBe(main + 1);
  });

  it("refuse le coût supplémentaire « sacrifier une créature » d'un sort", () => {
    let g = debut();
    let sort: string, a: string;
    [g] = poser(g, "p1", real("Angel of Jubilation"));
    [g, a] = poser(g, "p1", ours("A"));
    [g, sort] = poser(g, "p1", fakeCard("Rituel", { typeLine: "Sorcery", manaCost: "{R}", manaValue: 1, oracleText: "As an additional cost to cast this spell, sacrifice a creature.\nDraw a card." }), "hand");
    g = mana(g, "p1", "R");
    expect(refuse(g, "p1", { type: "castSpell", cardId: sort, sacrifice: a })).toMatch(/créatures/);
  });
});

describe("Sigarda's Splendor : noter ses PV", () => {
  /** Joue Sigarda's Splendor, règle le total de PV, puis laisse passer un tour de chaque joueur jusqu'à l'entretien suivant de p1 ; renvoie l'état et le nombre de cartes piochées. */
  function unTour(pvApres: number | undefined) {
    let g = debut();
    let splendeur: string;
    [g, splendeur] = poser(g, "p1", real("Sigarda's Splendor"), "hand");
    g = mana(g, "p1", "WWWWW");
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: splendeur }));
    const noted = g.cards[splendeur]!.notedLife;
    if (pvApres !== undefined) { g = structuredClone(g); g.players.p1!.life = pvApres; }
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    const avant = g.players.p1!.zones.hand.length;
    g = advanceUntil(g, (s) => s.turn.step === "main1" && s.turn.activePlayerId === "p1" && s.stack.length === 0);
    return { g, splendeur, noted, piochees: g.players.p1!.zones.hand.length - avant };
  }

  it("note les PV à l'arrivée (40) et pioche à l'entretien si le total n'a pas baissé", () => {
    const r = unTour(undefined);
    expect(r.noted).toBe(40);
    expect(r.piochees).toBe(2); // pioche normale + Sigarda's Splendor
    expect(r.g.cards[r.splendeur]!.notedLife).toBe(40);
  });

  it("ne pioche pas si les PV ont baissé, puis note le nouveau total", () => {
    const r = unTour(30);
    expect(r.piochees).toBe(1);
    expect(r.g.cards[r.splendeur]!.notedLife).toBe(30);
  });
});

/** Passe la priorité jusqu'à une question de résolution, une décision, ou la pile vide. */
function jusquaQuestion(g: GameState, max = 30): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice; i++) {
    g = keepTriggerOrder(g);
    if (g.replacementChoice) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

describe("Sanctuary Warden : retirer un marqueur pour piocher et créer un Citoyen", () => {
  it("à l'arrivée : un marqueur de bouclier retiré, une carte piochée, un jeton Citoyen", () => {
    let g = debut();
    let gardienne: string;
    [g, gardienne] = poser(g, "p1", real("Sanctuary Warden"), "hand");
    g = mana(g, "p1", "WWWWWWWW");
    g = act(g, "p1", { type: "castSpell", cardId: gardienne });
    g = jusquaQuestion(g);
    expect(g.cards[gardienne]!.counters["shield"]).toBe(2);
    expect(g.replacementChoice).toBeTruthy();
    const main = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "chooseReplacement", optionId: "yes" });
    g = jusquaQuestion(g);
    expect(g.cards[gardienne]!.counters["shield"]).toBe(1);
    expect(g.players.p1!.zones.hand.length).toBe(main + 1);
    expect(surLeChamp(g, "p1", (c) => c.isToken && /Citizen/.test(g.cardData[c.cardId]!.typeLine))).toHaveLength(1);
  });

  it("refuser : rien ne se passe", () => {
    let g = debut();
    let gardienne: string;
    [g, gardienne] = poser(g, "p1", real("Sanctuary Warden"), "hand");
    g = mana(g, "p1", "WWWWWWWW");
    g = act(g, "p1", { type: "castSpell", cardId: gardienne });
    g = jusquaQuestion(g);
    const main = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "chooseReplacement", optionId: "no" });
    g = jusquaQuestion(g);
    expect(g.cards[gardienne]!.counters["shield"]).toBe(2);
    expect(g.players.p1!.zones.hand.length).toBe(main);
    expect(surLeChamp(g, "p1", (c) => c.isToken)).toHaveLength(0);
  });
});

/** Attaque p2 avec ces créatures de p1 et laisse tout le combat se dérouler (aucun bloqueur) jusqu'à la deuxième phase principale. */
function attaquer(g: GameState, ids: string[]): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender: "p2" })) });
  return advanceUntil(g, (s) => s.turn.step === "main2" && s.stack.length === 0, 40);
}

describe("Battle Angels of Tyr : comparer le joueur blessé aux autres joueurs", () => {
  const terrain = () => fakeCard("Plaine", { typeLine: "Basic Land — Plains" });
  it("le joueur blessé a plus de cartes, de terrains et de PV : pioche, Trésor, 3 PV", () => {
    let g = debut();
    let anges: string;
    [g, anges] = poser(g, "p1", real("Battle Angels of Tyr"));
    [g] = poser(g, "p2", terrain());
    g = act(g, "p2", { type: "draw", count: 2 });
    g = structuredClone(g);
    g.players.p2!.life = 60;
    const main = g.players.p1!.zones.hand.length;
    g = attaquer(g, [anges]);
    expect(g.players.p1!.zones.hand.length).toBe(main + 1);
    expect(surLeChamp(g, "p1", (c) => /Treasure/.test(g.cardData[c.cardId]!.typeLine))).toHaveLength(1);
    expect(g.players.p1!.life).toBe(43);
  });

  it("à égalité ou en dessous, rien", () => {
    let g = debut();
    let anges: string;
    [g, anges] = poser(g, "p1", real("Battle Angels of Tyr"));
    [g] = poser(g, "p1", terrain());
    g = act(g, "p1", { type: "draw", count: 2 });
    const main = g.players.p1!.zones.hand.length;
    g = attaquer(g, [anges]);
    expect(g.players.p1!.zones.hand.length).toBe(main);
    expect(surLeChamp(g, "p1", (c) => /Treasure/.test(g.cardData[c.cardId]!.typeLine))).toHaveLength(0);
    expect(g.players.p1!.life).toBe(40);
  });

  it("chaque condition est jugée seule : seulement plus de terrains", () => {
    let g = debut();
    let anges: string;
    [g, anges] = poser(g, "p1", real("Battle Angels of Tyr"));
    [g] = poser(g, "p2", terrain());
    const main = g.players.p1!.zones.hand.length;
    g = attaquer(g, [anges]);
    expect(g.players.p1!.zones.hand.length).toBe(main);
    expect(surLeChamp(g, "p1", (c) => /Treasure/.test(g.cardData[c.cardId]!.typeLine))).toHaveLength(1);
    expect(g.players.p1!.life).toBe(40);
  });
});

describe("Angel of Destiny : gain de PV partagé et victoire par les PV", () => {
  it("une créature qui blesse un joueur : vous et lui gagnez autant de PV", () => {
    let g = debut();
    let ange: string, ours3: string;
    [g] = poser(g, "p1", real("Angel of Destiny"));
    [g, ours3] = poser(g, "p1", ours("Ours", { power: "3", toughness: "3" }));
    g = attaquer(g, [ours3]);
    // p2 perd 3 puis regagne 3 ; p1 gagne 3.
    expect(g.players.p2!.life).toBe(40);
    expect(g.players.p1!.life).toBe(43);
  });

  it("à l'étape de fin, +15 PV au-dessus du départ : le joueur attaqué par l'Ange perd la partie", () => {
    let g = debut();
    let ange: string;
    [g, ange] = poser(g, "p1", real("Angel of Destiny"));
    g = structuredClone(g);
    g.players.p1!.life = 60;
    g = attaquer(g, [ange]);
    g = advanceUntil(g, (s) => s.turn.step === "end" && s.stack.length === 0 || s.players.p2!.lostReason !== undefined, 40);
    expect(g.players.p2!.lostReason).toMatch(/Angel of Destiny/);
  });

  it("sans l'attaque de l'Ange, ou avec trop peu de PV, personne ne perd", () => {
    let g = debut();
    let ange: string;
    [g, ange] = poser(g, "p1", real("Angel of Destiny"));
    g = structuredClone(g);
    g.players.p1!.life = 40;
    g = attaquer(g, [ange]);
    g = advanceUntil(g, (s) => s.turn.step === "end" && s.stack.length === 0, 40);
    expect(g.players.p2!.lostReason).toBeUndefined();

    let h = debut();
    [h] = poser(h, "p1", real("Angel of Destiny"));
    h = structuredClone(h);
    h.players.p1!.life = 80;
    h = advanceUntil(h, (s) => s.turn.step === "end" && s.stack.length === 0, 40);
    expect(h.players.p2!.lostReason).toBeUndefined();
  });
});

describe("Serra Paragon : jouer un terrain ou lancer un permanent de valeur 3 ou moins depuis le cimetière", () => {
  const preparer = () => {
    let g = debut();
    let paragon: string, terrain: string, petit: string, gros: string;
    [g, paragon] = poser(g, "p1", real("Serra Paragon"));
    [g, terrain] = poser(g, "p1", fakeCard("Plaine", { typeLine: "Basic Land — Plains" }), "graveyard");
    [g, petit] = poser(g, "p1", ours("Petit Ours", { manaCost: "{1}{W}", manaValue: 2, typeLine: "Creature — Bear" }), "graveyard");
    [g, gros] = poser(g, "p1", ours("Gros Ours", { manaCost: "{3}{W}", manaValue: 4, typeLine: "Creature — Bear", power: "4", toughness: "4" }), "graveyard");
    return { g, paragon, terrain, petit, gros };
  };

  it("joue un terrain du cimetière, une seule fois par tour pour les deux permissions réunies", () => {
    const { g: g0, terrain, petit } = preparer();
    let g = act(g0, "p1", { type: "playLand", cardId: terrain });
    expect(g.cards[terrain]!.zone).toBe("battlefield");
    // La permission est consommée : plus de sort depuis le cimetière ce tour.
    g = mana(g, "p1", "WW");
    expect(refuse(g, "p1", { type: "castSpell", cardId: petit })).toBeTruthy();
  });

  it("lance un permanent de valeur de mana 3 ou moins, refuse celui de valeur 4", () => {
    const { g: g0, petit, gros } = preparer();
    let g = mana(g0, "p1", "WWWWWW");
    expect(refuse(g, "p1", { type: "castSpell", cardId: gros })).toBeTruthy();
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: petit }));
    expect(g.cards[petit]!.zone).toBe("battlefield");
  });

  it("le permanent joué ainsi est exilé en allant au cimetière, et son contrôleur gagne 2 PV", () => {
    const { g: g0, petit } = preparer();
    let g = mana(g0, "p1", "WW");
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: petit }));
    expect(g.cards[petit]!.zone).toBe("battlefield");
    // Il meurt : « When this permanent is put into a graveyard from the battlefield, exile it and you gain 2 life. »
    g = act(g, "p1", { type: "moveCard", cardId: petit, to: "graveyard", force: true });
    g = resoudre(g);
    expect(g.cards[petit]!.zone).toBe("exile");
    expect(g.players.p1!.life).toBe(42);
  });

  it("un permanent lancé normalement n'a pas cette capacité", () => {
    let g = debut();
    let ours1: string;
    [g, ours1] = poser(g, "p1", ours("Ours"), "hand");
    g = mana(g, "p1", "GG");
    g = resoudre(act(g, "p1", { type: "castSpell", cardId: ours1 }));
    g = act(g, "p1", { type: "moveCard", cardId: ours1, to: "graveyard", force: true });
    g = resoudre(g);
    expect(g.cards[ours1]!.zone).toBe("graveyard");
    expect(g.players.p1!.life).toBe(40);
  });
});

describe("The Book of Exalted Deeds : un Ange que l'on ne peut pas faire perdre", () => {
  const preparer = () => {
    let g = debut();
    let livre: string, ange: string;
    [g, livre] = poser(g, "p1", real("The Book of Exalted Deeds"));
    [g, ange] = poser(g, "p1", fakeCard("Ange", { typeLine: "Creature — Angel", power: "2", toughness: "2" }));
    g = mana(g, "p1", "WWW");
    g = resoudre(act(g, "p1", { type: "activateAbility", cardId: livre, index: 0, targets: [{ kind: "card", id: ange }] }));
    return { g, livre, ange };
  };

  it("l'activation pose un marqueur « enlightened » sur l'Ange et exile le Livre", () => {
    const { g, livre, ange } = preparer();
    expect(g.cards[livre]!.zone).toBe("exile");
    expect(g.cards[ange]!.counters["enlightened"]).toBe(1);
  });

  it("son contrôleur ne perd pas la partie à 0 PV tant que l'Ange est là", () => {
    const { g: g0, ange } = preparer();
    let g = act(g0, "p1", { type: "adjustLife", playerId: "p1", delta: -45 });
    expect(g.players.p1!.life).toBe(-5);
    expect(g.players.p1!.lostReason).toBeUndefined();
    expect(g.players.p1!.hasConceded).toBeFalsy();
    // Sans l'Ange, il perd.
    let h = structuredClone(g0);
    h = act(h, "p1", { type: "moveCard", cardId: ange, to: "graveyard", force: true });
    h = act(h, "p1", { type: "adjustLife", playerId: "p1", delta: -45 });
    expect(h.players.p1!.lostReason !== undefined || h.players.p1!.hasConceded).toBe(true);
  });
});
