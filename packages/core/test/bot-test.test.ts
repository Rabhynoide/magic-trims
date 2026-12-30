import { describe, expect, it } from "vitest";
import { applyAction } from "./preparation.js";
import type { GameAction } from "./preparation.js";
import { chooseBotAction, chooseTestAction, testBotExtras } from "../src/index.js";
import { coupNuisible } from "../src/ia/bot-test.js";
import { tryAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function inZone(g: GameState, playerId: string, card: CardData, to: "hand" | "battlefield"): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  if (to === "battlefield") g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  return [g, id];
}

describe("Bot de test des benchmarks (éphémères, rituels, capacités)", () => {
  const bolt = fakeCard("Lightning Bolt", { typeLine: "Instant", manaCost: "{R}", oracleText: "Lightning Bolt deals 3 damage to any target." });

  function partie(): [GameState, string] {
    let g = act(newTestGame(3), "p1", { type: "nextStep", to: "main1" });
    let id: string;
    [g, id] = inZone(g, "p1", bolt, "hand");
    // De quoi payer {R} : un terrain qui donne du rouge.
    const mountain = fakeCard("Mountain", { typeLine: "Basic Land — Mountain", oracleText: "({T}: Add {R}.)", manaCost: "" });
    const land = g.players.p1!.zones.hand[1]!;
    g.cardData[g.cards[land]!.cardId] = { ...mountain, id: g.cards[land]!.cardId };
    g = act(g, "p1", { type: "moveCard", cardId: land, to: "battlefield", force: true });
    return [g, id];
  }

  it("liste les lancers d'un éphémère avec cibles, que le bot simple ne tente jamais", () => {
    const [g, id] = partie();
    const { spells } = testBotExtras(g, "p1");
    expect(spells.length).toBeGreaterThan(0);
    expect(spells.every((a) => a.type === "castSpell" && a.cardId === id)).toBe(true);
    expect(spells.some((a) => a.type === "castSpell" && (a.targets?.length ?? 0) === 1)).toBe(true);
    // Le bot simple ne lance pas l'éphémère.
    expect(chooseBotAction(g, "p1")).not.toMatchObject({ type: "castSpell", cardId: id });
  });

  it("lance l'éphémère à un moment ou à un autre du tour et ne dépasse pas sa borne par tour", () => {
    const [g, id] = partie();
    g.id = "partie-ephemere"; // le budget par tour est indexé par la partie : « test » est partagé avec les autres fichiers (sans isolation)
    const lances = new Set<string>();
    for (let version = 0; version < 40; version++) {
      const h = structuredClone(g);
      h.version = version;
      const a = chooseTestAction(h, "p1");
      if (a?.type === "castSpell" && a.cardId === id) lances.add(JSON.stringify(a));
    }
    expect(lances.size).toBeGreaterThan(0);
  });

  it("ne change rien hors du tour du bot ni pendant un sort sur la pile", () => {
    const [g] = partie();
    const autre = chooseTestAction(g, "p2");
    expect(autre).toBeNull();
    const pile = act(g, "p1", testBotExtras(g, "p1").spells[0]!);
    expect(chooseTestAction(pile, "p1")).toEqual(chooseBotAction(pile, "p1"));
  });

  // Prépare une main avec la carte donnée et assez de mana (terrains qui donnent {G}).
  function avecCarte(card: CardData, terrains = 4): [GameState, string] {
    let g = act(newTestGame(3), "p1", { type: "nextStep", to: "main1" });
    let id: string;
    [g, id] = inZone(g, "p1", card, "hand");
    const forest = fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)", manaCost: "" });
    const mains = g.players.p1!.zones.hand.filter((c) => c !== id).slice(0, terrains);
    for (const land of mains) {
      g.cardData[g.cards[land]!.cardId] = { ...forest, id: g.cards[land]!.cardId };
      g = act(g, "p1", { type: "moveCard", cardId: land, to: "battlefield", force: true });
    }
    return [g, id];
  }

  it("répond à un sort d'un autre joueur avec un contresort qui le vise (#578)", () => {
    const negate = fakeCard("Negate", { typeLine: "Instant", manaCost: "{G}", oracleText: "Counter target noncreature spell." });
    const sort = fakeCard("Rituel", { typeLine: "Sorcery", manaCost: "{G}", oracleText: "You gain 3 life." });
    let [g, rituel] = avecCarte(sort, 1);
    // p2 : Negate en main et une Forêt.
    const forest = fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)", manaCost: "" });
    const [contre, terrain] = g.players.p2!.zones.hand;
    g.cardData[g.cards[contre!]!.cardId] = { ...negate, id: g.cards[contre!]!.cardId };
    g.cardData[g.cards[terrain!]!.cardId] = { ...forest, id: g.cards[terrain!]!.cardId };
    g = act(g, "p2", { type: "moveCard", cardId: terrain!, to: "battlefield", force: true });
    g = act(g, "p1", { type: "castSpell", cardId: rituel });
    g = act(g, "p1", { type: "passPriority" });
    expect(g.priority?.playerId).toBe("p2");
    const reponses = new Set<string>();
    for (let version = 0; version < 40; version++) {
      const h = structuredClone(g);
      h.id = `partie-reponse-${version}`;
      h.version = version;
      const a = chooseTestAction(h, "p2");
      if (a?.type === "castSpell") {
        expect(a.cardId).toBe(contre);
        expect(a.targets).toEqual([{ kind: "card", id: rituel }]);
        reponses.add(h.id);
      } else expect(a).toEqual({ type: "passPriority" });
    }
    // Souvent, mais pas toujours.
    expect(reponses.size).toBeGreaterThan(5);
    expect(reponses.size).toBeLessThan(40);
  });

  it("Toxic Deluge : propose X en PV payés (coût supplémentaire hors mana, #578)", () => {
    const deluge = fakeCard("Toxic Deluge", { typeLine: "Sorcery", manaCost: "{2}{G}", oracleText: "As an additional cost to cast this spell, pay X life.\nAll creatures get -X/-X until end of turn." });
    const [g, id] = avecCarte(deluge);
    const xs = testBotExtras(g, "p1").spells.filter((a) => a.type === "castSpell" && a.cardId === id).map((a) => (a as { x?: number }).x);
    expect(xs.length).toBeGreaterThan(0);
    expect(xs.every((x) => x !== undefined && x >= 1 && x <= 5)).toBe(true);
  });

  it("Animate Dead : l'Aura vise une carte de créature d'un cimetière (#578)", () => {
    const animate = fakeCard("Animate Dead", { typeLine: "Enchantment — Aura", manaCost: "{1}{G}", oracleText: "Enchant creature card in a graveyard\nWhen this Aura enters, if it's on the battlefield, it loses \"enchant creature card in a graveyard\" and gains \"enchant creature put onto the battlefield with this Aura.\" Return enchanted creature card to the battlefield under your control and attach this Aura to it. When this Aura leaves the battlefield, that creature's controller sacrifices it.\nEnchanted creature gets -1/-0." });
    let [g, id] = avecCarte(animate);
    const mort = g.players.p2!.zones.hand[0]!;
    g.cardData[g.cards[mort]!.cardId] = { ...fakeCard("Défunt", { typeLine: "Creature — Bear", manaCost: "{1}", oracleText: "" }), id: g.cards[mort]!.cardId };
    g = act(g, "p2", { type: "moveCard", cardId: mort, to: "graveyard", force: true });
    const { spells } = testBotExtras(g, "p1");
    expect(spells.some((a) => a.type === "castSpell" && a.cardId === id && a.targets?.[0]?.id === mort)).toBe(true);
  });

  it("Abhorrent Oculus : créature à coût supplémentaire (exiler six cartes du cimetière), lancée par le bot test (#578)", () => {
    const oculus = fakeCard("Abhorrent Oculus", { typeLine: "Creature — Eye", manaCost: "{2}{G}", power: "5", toughness: "5", oracleText: "As an additional cost to cast this spell, exile six cards from your graveyard.\nFlying" });
    let [g, id] = avecCarte(oculus, 3);
    for (const c of g.players.p1!.zones.library.slice(0, 6)) g = act(g, "p1", { type: "moveCard", cardId: c, to: "graveyard", force: true });
    const { spells } = testBotExtras(g, "p1");
    expect(spells.some((a) => a.type === "castSpell" && a.cardId === id)).toBe(true);
  });

  it("lance une Aura avec une cible légale (303.4a)", () => {
    const aura = fakeCard("Pacifism", { typeLine: "Enchantment — Aura", manaCost: "{1}{G}", oracleText: "Enchant creature\nEnchanted creature can't attack or block." });
    const [g, id] = avecCarte(aura);
    // Une créature à enchanter.
    const cible = g.players.p2!.zones.hand[0]!;
    g.cardData[g.cards[cible]!.cardId] = { ...fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{1}{G}", oracleText: "" }), id: g.cards[cible]!.cardId };
    const h = act(g, "p2", { type: "moveCard", cardId: cible, to: "battlefield", force: true });
    const { spells } = testBotExtras(h, "p1");
    expect(spells.some((a) => a.type === "castSpell" && a.cardId === id && a.targets?.length === 1)).toBe(true);
  });

  it("lance un permanent à X avec un X petit et non nul", () => {
    const hydre = fakeCard("Hydre", { typeLine: "Creature — Hydra", manaCost: "{X}{G}", oracleText: "Hydre enters with X +1/+1 counters on it." });
    const [g, id] = avecCarte(hydre);
    const { spells } = testBotExtras(g, "p1");
    const xs = spells.filter((a) => a.type === "castSpell" && a.cardId === id).map((a) => (a as { x?: number }).x);
    expect(xs.length).toBeGreaterThan(0);
    expect(xs.every((x) => x !== undefined && x >= 1 && x <= 3)).toBe(true);
  });

  it("propose la face arrière d'une carte à deux faces", () => {
    const base = fakeCard("Avant // Arrière", { typeLine: "Creature — Elf", manaCost: "{1}{G}", oracleText: "" });
    const dfc: CardData = {
      ...base,
      faces: [
        { name: "Avant", typeLine: "Creature — Elf", manaCost: "{1}{G}", oracleText: "" },
        { name: "Arrière", typeLine: "Instant", manaCost: "{G}", oracleText: "You gain 2 life." },
      ],
    } as CardData;
    const [g, id] = avecCarte(dfc);
    const { spells } = testBotExtras(g, "p1");
    expect(spells.some((a) => a.type === "castSpell" && a.cardId === id && a.face === 1)).toBe(true);
  });

  it("choisit les cartes d'un coût supplémentaire (exiler une carte de son cimetière)", () => {
    const sort = fakeCard("Rituel", { typeLine: "Sorcery", manaCost: "{G}", oracleText: "As an additional cost to cast this spell, exile a creature card from your graveyard.\nYou gain 3 life." });
    let [g, id] = avecCarte(sort);
    const mort = g.players.p1!.zones.hand.find((c) => c !== id)!;
    g.cardData[g.cards[mort]!.cardId] = { ...fakeCard("Défunt", { typeLine: "Creature — Bear", manaCost: "{1}", oracleText: "" }), id: g.cards[mort]!.cardId };
    g = act(g, "p1", { type: "moveCard", cardId: mort, to: "graveyard", force: true });
    const { spells } = testBotExtras(g, "p1");
    expect(spells.some((a) => a.type === "castSpell" && a.cardId === id && (a.extraCosts?.[0]?.cards ?? []).includes(mort))).toBe(true);
  });

  it("propose Deadly Dispute avec un seul sacrifice (artefact ou créature, #569)", () => {
    const sort = fakeCard("Dispute", { typeLine: "Instant", manaCost: "{G}", oracleText: "As an additional cost to cast this spell, sacrifice an artifact or creature.\nDraw two cards and create a Treasure token." });
    let [g, id] = avecCarte(sort);
    const ours = g.players.p1!.zones.hand.find((c) => c !== id)!;
    g.cardData[g.cards[ours]!.cardId] = { ...fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{1}", power: "2", toughness: "2" }), id: g.cards[ours]!.cardId };
    g = act(g, "p1", { type: "moveCard", cardId: ours, to: "battlefield", force: true });
    const { spells } = testBotExtras(g, "p1");
    const lancer = spells.find((a) => a.type === "castSpell" && a.cardId === id);
    expect(lancer).toMatchObject({ sacrifice: ours });
    expect(lancer && "extraCosts" in lancer ? lancer.extraCosts : undefined).toBeUndefined();
    const r = applyAction(g, { actorId: "p1", action: lancer! });
    expect(r.ok).toBe(true);
  });

  it("propose pendant le combat un éphémère sur un attaquant (Condemn)", () => {
    const condemn = fakeCard("Condemn", { typeLine: "Instant", manaCost: "{G}", oracleText: "Put target attacking creature on the bottom of its owner's library. Its controller gains life equal to its toughness." });
    let [g, id] = avecCarte(condemn);
    const ours = g.players.p2!.zones.hand[0]!;
    g.cardData[g.cards[ours]!.cardId] = { ...fakeCard("Attaquant", { typeLine: "Creature — Bear", manaCost: "{1}", oracleText: "" }), id: g.cards[ours]!.cardId };
    g = act(g, "p2", { type: "moveCard", cardId: ours, to: "battlefield", force: true });
    g.id = "partie-combat"; // le budget par tour est indexé par la partie
    g.turn.step = "declareBlockers";
    g.combat = { attackersDeclared: true, attackers: { [ours]: "p1" }, attackTargets: {}, blockers: {}, blocked: [], blocksDeclared: ["p1"] } as never;
    expect(testBotExtras(g, "p1").spells.some((a) => a.type === "castSpell" && a.cardId === id)).toBe(true);
    const lances = new Set<string>();
    for (let version = 0; version < 40; version++) {
      const h = structuredClone(g);
      h.version = version;
      const a = chooseTestAction(h, "p1");
      if (a?.type === "castSpell" && a.cardId === id) lances.add(JSON.stringify(a));
    }
    expect(lances.size).toBeGreaterThan(0);
  });

  // Terrains de la couleur donnée, pour les sorts qui ne se paient pas en {G}.
  function terrainsDe(g: GameState, playerId: string, couleur: string, n: number, sauf: string[] = []): GameState {
    const land = fakeCard("Terrain", { typeLine: "Basic Land", oracleText: `({T}: Add {${couleur}}.)`, manaCost: "" });
    for (const c of [...g.players[playerId]!.zones.hand.filter((x) => !sauf.includes(x)), ...g.players[playerId]!.zones.library].slice(0, n)) {
      g.cardData[g.cards[c]!.cardId] = { ...land, id: g.cards[c]!.cardId };
      g = act(g, playerId, { type: "moveCard", cardId: c, to: "battlefield", force: true });
    }
    return g;
  }

  it("Aether Gale : six cibles (permanents non-terrains) choisies parmi tous les joueurs (#507)", () => {
    const gale = fakeCard("Aether Gale", { typeLine: "Sorcery", manaCost: "{3}{U}{U}", oracleText: "Return six target nonland permanents to their owners' hands." });
    let g = act(newTestGame(3), "p1", { type: "nextStep", to: "main1" });
    let id: string;
    [g, id] = inZone(g, "p1", gale, "hand");
    // Six permanents non-terrains : trois chez p1, trois chez p2.
    const ours = fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{1}", power: "2", toughness: "2" });
    for (const [pid, n] of [["p1", 3], ["p2", 3]] as const) {
      for (const c of g.players[pid]!.zones.hand.filter((x) => x !== id).slice(0, n)) {
        g.cardData[g.cards[c]!.cardId] = { ...ours, id: g.cards[c]!.cardId };
        g = act(g, pid, { type: "moveCard", cardId: c, to: "battlefield", force: true });
      }
    }
    g = terrainsDe(g, "p1", "U", 5, [id]);
    const bf = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield).filter((c) => !/Land/.test(g.cardData[g.cards[c]!.cardId]!.typeLine));
    const lancers = testBotExtras(g, "p1").spells.filter((a) => a.type === "castSpell" && a.cardId === id);
    expect(lancers.length).toBeGreaterThan(0);
    expect(new Set((lancers[0] as { targets: { id: string }[] }).targets.map((t) => t.id)).size).toBe(6);
    expect(tryAction(g, { actorId: "p1", action: lancers[0]! }).ok).toBe(true);
  });

  const reversal = fakeCard("Wyll's Reversal", {
    typeLine: "Instant", manaCost: "{2}{R}", oracleText: "Choose target spell or ability with one or more targets. Roll a d20 and add the greatest power among creatures you control.\n1—14 | You may choose new targets for that spell or ability.\n15+ | You may choose new targets for that spell or ability. Then copy it. You may choose new targets for the copy.",
  });
  const faveur = fakeCard("Return the Favor", {
    typeLine: "Instant", manaCost: "{R}{R}", oracleText: "Spree (Choose one or more additional costs.)\n+ {1} — Copy target instant spell, sorcery spell, activated ability, or triggered ability. You may choose new targets for the copy.\n+ {1} — Change the target of target spell or ability with a single target.",
  });
  for (const [carte, nom] of [[reversal, "Wyll's Reversal"], [faveur, "Return the Favor"]] as const) {
    it(`${nom} : répond à un sort adverse qui a une cible (#507)`, () => {
      const bolt2 = fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", oracleText: "Éclair deals 3 damage to any target." });
      let g = act(newTestGame(3), "p1", { type: "nextStep", to: "main1" });
      let id: string;
      [g, id] = inZone(g, "p2", carte, "hand");
      let eclair: string;
      [g, eclair] = inZone(g, "p1", bolt2, "hand");
      g = terrainsDe(g, "p1", "R", 1, [eclair]);
      g = terrainsDe(g, "p2", "R", 4, [id]);
      g = act(g, "p1", { type: "castSpell", cardId: eclair, targets: [{ kind: "player", id: "p3" }] });
      g = act(g, "p1", { type: "passPriority" });
      expect(g.priority?.playerId).toBe("p2");
      const { spells } = testBotExtras(g, "p2");
      const propose = spells.filter((a) => a.type === "castSpell" && a.cardId === id);
      expect(propose.length, JSON.stringify(spells)).toBeGreaterThan(0);
      let repondu = false;
      for (let version = 0; version < 40; version++) {
        const h = structuredClone(g);
        h.id = `partie-faveur-${version}`;
        h.version = version;
        const a = chooseTestAction(h, "p2");
        if (a?.type === "castSpell" && a.cardId === id) repondu = true;
      }
      expect(repondu).toBe(true);
    });
  }
});

describe("Bot de test : coups nuisibles écartés (Child of Alara 0 victoire sur 40)", () => {
  const bolt = fakeCard("Lightning Bolt", { typeLine: "Instant", manaCost: "{R}", oracleText: "Lightning Bolt deals 3 damage to any target." });

  it("n'inflige pas d'effet hostile à lui-même ni à ses propres permanents, mais vise les autres", () => {
    let g = act(newTestGame(3), "p1", { type: "nextStep", to: "main1" });
    let id: string;
    [g, id] = inZone(g, "p1", bolt, "hand");
    expect(coupNuisible(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "player", id: "p1" }] }, 0.9)).toBe(true);
    expect(coupNuisible(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "player", id: "p2" }] }, 0.9)).toBe(false);
  });

  it("ne paie plus de vie pour une capacité sous 25 PV", () => {
    let g = act(newTestGame(3), "p1", { type: "nextStep", to: "main1" });
    const necro = fakeCard("Necropotence", { typeLine: "Enchantment", manaCost: "{B}{B}{B}", oracleText: "Pay 1 life: Exile the top card of your library face down. Put that card into your hand at the beginning of your next end step." });
    let id: string;
    [g, id] = inZone(g, "p1", necro, "battlefield");
    g.players.p1!.life = 20;
    expect(coupNuisible(g, "p1", { type: "activateAbility", cardId: id, index: 0 }, 0.9)).toBe(true);
    g.players.p1!.life = 40;
    expect(coupNuisible(g, "p1", { type: "activateAbility", cardId: id, index: 0 }, 0.9)).toBe(false);
  });
});
