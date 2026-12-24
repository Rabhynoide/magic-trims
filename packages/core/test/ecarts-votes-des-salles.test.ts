import { describe, expect, it } from "vitest";
import { cardSupport, matchesPermanent } from "../src/effects.js";
import { parsePermanentFilter } from "../src/effects-filters.js";
import { creatureStats } from "../src/combat.js";
import { cardName, copiable, copyDataWith } from "../src/reducer.js";
import { nextRandom } from "../src/rng.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, named, pending, put, resolveAll, toMain } from "./argentum-helpers.js";
import oracle from "./ecarts-votes-des-salles-oracle.json" with { type: "json" };

// Écarts §6 de l'issue #231 : votes d'objets et de joueurs (701.38), lancers de plusieurs dés (706), portes de Salle (709.5). Textes Oracle exacts.

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (oracle as unknown as Partial<CardData>[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { ...c, ...extra });
}
const card = (id: string) => ({ kind: "card" as const, id });
const main = (n = 2) => toMain(newTestGame(n));

/** Lance un sort gratuit de la main de p1. */
function cast(g: GameState, data: CardData, targets: { kind: "card"; id: string }[] = [], extra: Record<string, unknown> = {}): GameState {
  let id: string;
  [g, id] = inHand(g, "p1", { ...data, manaCost: data.manaCost?.includes("X") ? data.manaCost : "" });
  return act(g, "p1", { type: "castSpell", cardId: id, targets, ...extra } as Parameters<typeof act>[2]);
}
/** Les votes dans l'ordre : un mot (« choix: » ajouté) ou l'identifiant d'un objet. */
function votes(g: GameState, bulletins: string[]): GameState {
  for (const b of bulletins) {
    const id = pending(g)!;
    const c = g.cards[id]!.cardChoice!;
    expect(c.kind).toBe("vote");
    g = act(g, c.playerId!, { type: "chooseCards", cardId: id, cardIds: [c.options.includes(b) ? b : `choix:${b}`] });
  }
  return g;
}
function choose(g: GameState, label: string): GameState {
  const c = g.replacementChoice!;
  const o = c.options.find((x) => x.label.includes(label));
  if (!o) throw new Error(`Option absente : ${c.options.map((x) => x.label).join(" | ")}`);
  return act(g, c.playerId, { type: "chooseReplacement", optionId: o.id });
}
/** Un état du générateur dont les prochains dés à `faces` faces donnent `rolls`. */
function graine(rolls: number[], faces: number): number {
  for (let s = 1; s < 50_000_000; s++) {
    let state = s;
    if (rolls.every((want) => { const r = nextRandom(state); state = r.state; return 1 + Math.floor(r.value * faces) === want; })) return s;
  }
  throw new Error("Aucune graine trouvée");
}
function lancer(g: GameState, name: string, rolls: number[], faces: number, extra: Record<string, unknown> = {}): GameState {
  g = cast(g, real(name), [], extra);
  g.rngState = graine(rolls, faces);
  while (g.stack.length > 0 && g.priority && !g.replacementChoice && !g.triggerOrder?.length && g.stack.some((id) => !g.cards[id]!.ability)) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

describe("votes, dés et Salles : les cartes sont gérées", () => {
  it.each((oracle as { name: string }[]).map((c) => c.name).filter((n) => !n.startsWith("Smoky")))("%s", (name) => {
    expect(cardSupport(real(name))).toEqual({ level: "full", unknown: [] });
  });
});

describe("vote pour un objet ou un joueur (701.38)", () => {
  it("Council's Judgment : à égalité, tous les permanents en tête sont exilés", () => {
    let g = main(3);
    let a: string, b: string, c: string, mien: string;
    [g, a] = put(g, "p2", creature("Ours A", 2, 2));
    [g, b] = put(g, "p3", creature("Ours B", 2, 2));
    [g, c] = put(g, "p3", creature("Ours C", 2, 2));
    [g, mien] = put(g, "p1", creature("Le mien", 2, 2));
    g = resolveAll(cast(g, real("Council's Judgment")));
    const options = g.cards[pending(g)!]!.cardChoice!.options;
    expect(options).toEqual(expect.arrayContaining([a, b, c]));
    expect(options).not.toContain(mien);
    g = votes(g, [a]);
    // Le vote déjà exprimé est public.
    expect(g.cards[pending(g)!]!.cardChoice!.votes).toEqual([{ name: g.players.p1!.name, option: a }]);
    g = resolveAll(votes(g, [b, a]));
    expect([a, b, c].map((id) => g.cards[id]!.zone)).toEqual(["exile", "battlefield", "battlefield"]);

    let h = main(2);
    [h, a] = put(h, "p2", creature("Ours A", 2, 2));
    [h, b] = put(h, "p2", creature("Ours B", 2, 2));
    h = resolveAll(votes(resolveAll(cast(h, real("Council's Judgment"))), [a, b]));
    expect([a, b].map((id) => h.cards[id]!.zone)).toEqual(["exile", "exile"]);
  });

  it("Trap the Trespassers : vote secret, chaque créature reçoit autant de marqueurs que de votes puis est engagée", () => {
    let g = main(3);
    let a: string, b: string;
    [g, a] = put(g, "p2", creature("Ours A", 2, 2));
    [g, b] = put(g, "p3", creature("Ours B", 2, 2));
    g = votes(resolveAll(cast(g, real("Trap the Trespassers"))), [a]);
    expect(g.cards[pending(g)!]!.cardChoice!.votes).toEqual([]);
    g = resolveAll(votes(g, [a, b]));
    expect(g.cards[a]).toMatchObject({ tapped: true, counters: { stun: 2 } });
    expect(g.cards[b]).toMatchObject({ tapped: true, counters: { stun: 1 } });
  });

  it("Custodi Squire : les cartes du cimetière en tête reviennent en main", () => {
    let g = main(2);
    let ours: string, rituel: string;
    [g, ours] = put(g, "p1", creature("Ours", 2, 2));
    [g, rituel] = put(g, "p1", fakeCard("Rituel", { typeLine: "Sorcery", oracleText: "" }));
    g = act(g, "p1", { type: "moveCard", cardId: ours, to: "graveyard" });
    g = act(g, "p1", { type: "moveCard", cardId: rituel, to: "graveyard" });
    g = resolveAll(cast(g, real("Custodi Squire")));
    expect(g.cards[pending(g)!]!.cardChoice!.options).toEqual([ours]);
    g = resolveAll(votes(g, [ours, ours]));
    expect(g.cards[ours]!.zone).toBe("hand");
    expect(g.cards[rituel]!.zone).toBe("graveyard");
  });

  it("Círdan : chacun pioche par vote reçu ; un joueur sans vote peut poser un permanent de sa main", () => {
    let g = main(3);
    g = resolveAll(cast(g, real("Círdan the Shipwright")));
    const noms = ["p1", "p2", "p3"].map((p) => g.players[p]!.name);
    expect(g.cards[pending(g)!]!.cardChoice!.options).toEqual(noms.map((n) => `choix:${n}`));
    let perm: string;
    [g, perm] = inHand(g, "p3", creature("Baleine", 5, 5));
    const mains = ["p1", "p2"].map((p) => g.players[p]!.zones.hand.length);
    g = resolveAll(votes(g, [noms[0]!, noms[1]!, noms[0]!]));
    expect(g.replacementChoice?.playerId).toBe("p3");
    g = resolveAll(choose(g, "Baleine"));
    expect(g.cards[perm]).toMatchObject({ zone: "battlefield", controllerId: "p3" });
    expect(["p1", "p2"].map((p) => g.players[p]!.zones.hand.length)).toEqual([mains[0]! + 2, mains[1]! + 1]);
  });

  it("Brago's Representative : un vote de plus, obligatoire (Council Guardian protège des couleurs en tête)", () => {
    let g = main(2);
    [g] = put(g, "p1", real("Brago's Representative"));
    g = resolveAll(cast(g, real("Council Guardian")));
    expect(g.cards[pending(g)!]!.cardChoice!.playerId).toBe("p1");
    g = votes(g, ["blue"]);
    expect(g.cards[pending(g)!]!.cardChoice).toMatchObject({ playerId: "p1", options: ["blue", "black", "red", "green"].map((o) => `choix:${o}`) });
    g = votes(g, ["red"]);
    expect(g.cards[pending(g)!]!.cardChoice!.playerId).toBe("p2");
    g = resolveAll(votes(g, ["red"]));
    const [gardien] = named(g, "p1", "Council Guardian");
    // Un sort rouge ne peut plus cibler le Gardien ; un sort bleu le peut encore.
    const sort = (couleur: string) => fakeCard(`Mort ${couleur}`, { typeLine: "Instant", oracleText: "Destroy target creature.", colors: [couleur] });
    expect(() => cast(g, sort("R"), [card(gardien!)])).toThrow();
    expect(() => cast(g, sort("U"), [card(gardien!)])).not.toThrow();
  });

  it("Expropriate : un tour de plus par vote « time », un permanent du votant par vote « money »", () => {
    let g = main(3);
    let a: string;
    [g, a] = put(g, "p2", creature("Ours A", 2, 2));
    g = resolveAll(votes(resolveAll(cast(g, real("Expropriate"))), ["time", "money", "time"]));
    expect(g.cards[a]!.controllerId).toBe("p1");
    expect(g.log.filter((l) => /tour/i.test(l.message)).length).toBeGreaterThan(0);
    expect(g.extraTurns?.filter((t) => JSON.stringify(t).includes("p1")).length).toBe(2);
  });

  it("Capital Punishment : un sacrifice par vote « death » et une défausse par vote « taxes »", () => {
    let g = main(3);
    const ids: string[] = [];
    for (const p of ["p2", "p2", "p3"]) { let id: string; [g, id] = put(g, p, creature(`Ours ${ids.length}`, 2, 2)); ids.push(id); }
    const mains = ["p2", "p3"].map((p) => g.players[p]!.zones.hand.length);
    g = resolveAll(votes(resolveAll(cast(g, real("Capital Punishment"))), ["death", "death", "taxes"]));
    // p2 et p3 choisissent chacun une carte à défausser (seul choix : leurs sacrifices sont forcés).
    for (let i = 0; i < 2; i++) g = resolveAll(act(g, g.replacementChoice!.playerId, { type: "chooseReplacement", optionId: g.replacementChoice!.options[0]!.id }));
    expect(ids.map((id) => g.cards[id]!.zone)).toEqual(["graveyard", "graveyard", "graveyard"]);
    expect(["p2", "p3"].map((p) => g.players[p]!.zones.hand.length)).toEqual(mains.map((n) => n - 1));
  });

  it("Split Decision : contrer à la majorité, copier à égalité", () => {
    const partie = (bulletins: string[]) => {
      let g = main(2);
      g = cast(g, fakeCard("Pioche", { typeLine: "Instant", oracleText: "You gain 3 life." }));
      const sort = g.stack.at(-1)!;
      g = cast(g, real("Split Decision"), [{ kind: "card", id: sort }]);
      while (!pending(g)) g = act(g, g.priority!.playerId, { type: "passPriority" });
      return resolveAll(votes(g, bulletins)).players.p1!.life;
    };
    expect(partie(["denial", "denial"])).toBe(40);
    expect(partie(["denial", "duplication"])).toBe(46);
  });

  it("Sail into the West : le sort n'est exilé que si « return » l'emporte", () => {
    const partie = (bulletins: string[]) => {
      let g = main(2);
      g = resolveAll(votes(resolveAll(cast(g, real("Sail into the West"))), bulletins));
      while (g.replacementChoice) g = resolveAll(act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: g.replacementChoice.options[0]!.id }));
      return { zone: Object.values(g.cards).find((c) => g.cardData[c.cardId]!.name === "Sail into the West")!.zone, main: g.players.p2!.zones.hand.length };
    };
    expect(partie(["return", "return"]).zone).toBe("exile");
    expect(partie(["return", "embark"])).toEqual({ zone: "graveyard", main: 7 });
  });

  it("Grudge Keeper et Erestor : « whenever players finish voting »", () => {
    let g = main(3);
    [g] = put(g, "p1", real("Grudge Keeper"));
    [g] = put(g, "p1", real("Erestor of the Council"));
    g = votes(resolveAll(cast(g, real("Tyrant's Choice"))), ["death", "torture", "death"]);
    g = advanceUntil(g, (x) => x.stack.length === 0 || !!x.replacementChoice, 60);
    // p2 a voté autrement : 2 points de vie ; p3 comme p1 : un Trésor.
    expect(g.players.p2!.life).toBe(38);
    expect(named(g, "p3", "Treasure").length).toBe(1);
    expect(named(g, "p2", "Treasure").length).toBe(0);
  });

  it("Truth or Consequences : 3 blessures par vote à un adversaire tiré au sort", () => {
    let g = main(3);
    const main1 = g.players.p1!.zones.hand.length;
    g = resolveAll(votes(resolveAll(cast(g, real("Truth or Consequences"))), ["truth", "consequences", "consequences"]));
    expect(g.players.p1!.zones.hand.length).toBe(main1 - 1 + 1);
    expect([g.players.p2!.life, g.players.p3!.life].sort()).toEqual([34, 40]);
  });
});

describe("plusieurs dés (706)", () => {
  it("Reckless Endeavor : le joueur choisit un résultat, l'autre sert à la suite", () => {
    let g = main(2);
    let ours: string;
    [g, ours] = put(g, "p2", creature("Ours", 5, 5));
    g = lancer(g, "Reckless Endeavor", [4, 9], 12);
    expect(g.replacementChoice?.options.map((o) => o.label)).toEqual(expect.arrayContaining([expect.stringContaining("4"), expect.stringContaining("9")]));
    g = resolveAll(choose(g, "4"));
    expect(g.cards[ours]!.zone).toBe("battlefield");
    expect(g.cards[ours]!.damage).toBe(4);
    expect(named(g, "p1", "Treasure").length).toBe(9);
  });

  it("Valiant Endeavor : détruit chaque créature de force supérieure ou égale au résultat choisi", () => {
    let g = main(2);
    let petit: string, gros: string;
    [g, petit] = put(g, "p2", creature("Petit", 2, 2));
    [g, gros] = put(g, "p2", creature("Gros", 3, 3));
    g = resolveAll(choose(lancer(g, "Valiant Endeavor", [3, 5], 6), "3"));
    expect([petit, gros].map((id) => g.cards[id]!.zone)).toEqual(["battlefield", "graveyard"]);
    expect(g.players.p1!.zones.battlefield.length).toBe(5);
  });

  it("Circuits Act : un jeton par résultat différent ; « one or more dice » une fois, « a die » à chaque dé", () => {
    let g = main(2);
    [g] = put(g, "p1", real("Brazen Dwarf"));
    let saurien: string;
    [g, saurien] = put(g, "p1", real("Resolute Veggiesaur"));
    [g] = put(g, "p1", fakeCard("Compteur", { typeLine: "Enchantment", oracleText: "Whenever you roll a die, you gain 1 life." }));
    g = lancer(g, "Circuits Act", [2, 2, 5], 6);
    g = advanceUntil(g, (x) => x.stack.length === 0, 60);
    expect(named(g, "p1", "Clown Robot").length + g.players.p1!.zones.battlefield.filter((id) => /Clown/.test(g.cardData[g.cards[id]!.cardId]!.typeLine)).length).toBeGreaterThan(0);
    expect(g.players.p1!.zones.battlefield.filter((id) => /Clown/.test(g.cardData[g.cards[id]!.cardId]!.typeLine)).length).toBe(2);
    expect(g.players.p2!.life).toBe(39);
    expect(g.players.p1!.life).toBe(43);
    // Le troisième dé du tour.
    expect(g.cards[saurien]!.counters["+1/+1"]).toBe(1);
  });

  it("Wyll : l'instruction lance un dé de plus en tout, le plus faible est ignoré", () => {
    let g = main(2);
    [g] = put(g, "p1", real("Wyll, Blade of Frontiers"));
    g = lancer(g, "Circuits Act", [1, 4, 5, 5], 6);
    g = advanceUntil(g, (x) => x.stack.length === 0, 60);
    expect(g.players.p1!.zones.battlefield.filter((id) => /Clown/.test(g.cardData[g.cards[id]!.cardId]!.typeLine)).length).toBe(2);
  });

  it("Dissatisfied Customer et Boing! : la condition sur le résultat", () => {
    let g = cast(main(2), real("Dissatisfied Customer"));
    while (g.stack.length > 0 && !g.cards[g.stack[0]!]!.ability) g = act(g, g.priority!.playerId, { type: "passPriority" });
    const jouer = (n: number) => {
      const h = structuredClone(g);
      h.rngState = graine([n], 6);
      return resolveAll(h).players.p1!.life;
    };
    expect(jouer(3)).toBe(37);
    expect(jouer(4)).toBe(40);
  });
});

describe("portes de Salle (709.5)", () => {
  const salleOuverte = () => {
    let g = main(2);
    let room: string;
    [g, room] = inHand(g, "p1", real("Glassworks // Shattered Yard"));
    g = mana(g, "p1", "RRRRRR");
    g = act(g, "p1", { type: "castSpell", cardId: room, face: 1, targets: [] });
    g = resolveAll(g);
    expect(g.cards[room]!.unlocked).toEqual([false, true]);
    return { g, room };
  };
  it("Marina Vendrell : verrouille ou déverrouille une porte ; sans porte ouverte, la Salle n'a plus de nom", () => {
    let { g, room } = salleOuverte();
    let marina: string, ours: string;
    [g, marina] = put(g, "p1", real("Marina Vendrell"));
    [g, ours] = put(g, "p2", creature("Ours", 2, 2));
    g = resolveAll(g);
    // Son arrivée révèle sept cartes : aucun enchantement.
    if (pending(g)) g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: [] }));
    const activer = (x: GameState) => resolveAll(act(x, "p1", { type: "activateAbility", cardId: marina, index: 0, targets: [card(room)] } as Parameters<typeof act>[2]));
    // Déverrouiller Glassworks déclenche « When you unlock this door » (4 blessures).
    expect(g.stack.map((id) => cardName(g, g.cards[id]!))).toEqual([]);
    let h = activer(g);
    expect(h.replacementChoice!.options.map((o) => o.label)).toEqual(["Déverrouiller Glassworks", "Verrouiller Shattered Yard"]);
    h = resolveAll(choose(h, "Glassworks"));
    expect(h.cards[room]!.unlocked).toEqual([true, true]);
    const capacite = h.stack.find((id) => h.cards[id]!.ability?.needsTargets);
    if (capacite) h = resolveAll(act(h, "p1", { type: "chooseTargets", cardId: capacite, targets: [card(ours)] } as Parameters<typeof act>[2]));
    expect(h.cards[ours]!.zone).toBe("graveyard");
    // Verrouiller la seule porte ouverte.
    let v = resolveAll(choose(activer(g), "Verrouiller"));
    expect(v.cards[room]!.unlocked).toEqual([false, false]);
    expect(v.cardData[v.cards[room]!.cardId]!.sansNom).toBe(true);
    expect(v.cards[room]!.zone).toBe("battlefield");
    // On peut encore déverrouiller au prix de la porte.
    v = mana(v, "p1", "RRRRR");
    v = act(v, "p1", { type: "unlockDoor", cardId: room, door: 1 });
    expect(cardName(v, v.cards[room]!)).toBe("Shattered Yard");
  });

  it("Rampaging Soulrager : deux portes déverrouillées ou plus", () => {
    let { g, room } = salleOuverte();
    let rageur: string;
    [g, rageur] = put(g, "p1", real("Rampaging Soulrager"));
    const base = creatureStats(g, g.cards[rageur]!).power;
    g = mana(g, "p1", "RRR");
    g = act(g, "p1", { type: "unlockDoor", cardId: room, door: 0 });
    expect(creatureStats(g, g.cards[rageur]!).power).toBe(base + 3);
  });

  it("la copie d'une Salle garde ses deux moitiés (707.2)", () => {
    const { g, room } = salleOuverte();
    const { dataId, faceIndex } = copiable(g, g.cards[room]!);
    const copie = g.cardData[copyDataWith(g, dataId, faceIndex, { nonLegendary: true })]!;
    expect(copie.faces!.map((f) => f.name)).toEqual(["Glassworks", "Shattered Yard"]);
  });
});

describe("cas isolés des familles §5 et §6", () => {
  it("{Q} : une créature engagée se dégage pour payer sa propre capacité (107.6)", () => {
    let g = main(2);
    let pili: string;
    [g, pili] = put(g, "p1", real("Pili-Pala"));
    g = mana(g, "p1", "CC");
    const activer = (x: GameState) => act(x, "p1", { type: "activateAbility", cardId: pili, index: 0, color: "G" } as Parameters<typeof act>[2]);
    expect(() => activer(g)).toThrow(/pas engagé/);
    g = act(g, "p1", { type: "setTapped", cardIds: [pili], tapped: true });
    g = activer(g);
    expect(g.cards[pili]!.tapped).toBe(false);
  });

  it("« an opponent's graveyard » ne compte pas un coéquipier (102.3)", () => {
    const filtre = parsePermanentFilter("creature an opponent owns")!;
    expect(filtre.owner).toBe("opponent");
    let g = main(4);
    let a: string, b: string;
    [g, a] = put(g, "p2", creature("Coéquipière", 2, 2));
    [g, b] = put(g, "p3", creature("Adverse", 2, 2));
    g = structuredClone(g);
    g.teams = [["p1", "p2"], ["p3", "p4"]];
    expect([a, b].map((id) => matchesPermanent(g, g.cards[id]!, filtre, "p1"))).toEqual([false, true]);
  });
});
