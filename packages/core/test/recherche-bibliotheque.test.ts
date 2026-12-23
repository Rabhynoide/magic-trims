import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/index.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, fakeCard, newTestGame } from "./helpers.js";


// Recherche dans la bibliothèque : brique commune (`lecteurs/fouille.ts`, `spell-exec/fouille.ts`).

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function setData(g: GameState, id: string, card: CardData): GameState {
  g = structuredClone(g);
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return g;
}

function resolve(g: GameState, max = 30): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice && !g.stack.some((id) => g.cards[id]!.cardChoice); i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

/** Répond au choix en cours, puis continue la résolution. */
function reponds(g: GameState, optionId: string): GameState {
  const choix = g.replacementChoice;
  if (!choix) throw new Error("Aucun choix en cours");
  expect(choix.options.map((o) => o.id)).toContain(optionId);
  return resolve(act(g, choix.playerId, { type: "chooseReplacement", optionId }));
}

const options = (g: GameState) => g.replacementChoice?.options.map((o) => o.id);

const creature = (name: string, mv: number, sous = "Bear") => fakeCard(name, { typeLine: `Creature — ${sous}`, manaCost: `{${mv}}`, manaValue: mv, power: "2", toughness: "2" });
const land = (name: string) => fakeCard(name, { typeLine: "Land", manaCost: "", manaValue: 0 });
const rituel = (name: string, mv = 1) => fakeCard(name, { typeLine: "Sorcery", manaCost: `{${mv}}`, manaValue: mv, oracleText: "Draw a card." });

function dessus(g: GameState, playerId: string, top: CardData[]): [GameState, string[]] {
  const lib = g.players[playerId]!.zones.library.slice(0, top.length);
  top.forEach((c, i) => (g = setData(g, lib[i]!, c)));
  return [g, lib];
}

/** Pose un permanent d'essai (de p1 ou de p2) sur le champ de bataille, sans passer par la pile. */
function pose(g: GameState, playerId: string, card: CardData): [GameState, string] {
  const id = g.players[playerId]!.zones.library.at(-1)!;
  g = setData(g, id, card);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield" });
  return [resolve(g), g.players[playerId]!.zones.battlefield.at(-1)!];
}

/** Comme `cast`, mais avec des permanents déjà en jeu et la partie préparée par `avant`. */
function castAvec(text: string, top: CardData[], avant: (g: GameState) => GameState, joueurs = 2, cible?: () => { kind: "player" | "card"; id: string }[]): [GameState, string[], string] {
  let g = act(newTestGame(joueurs), "p1", { type: "nextStep", to: "main1" });
  for (const p of g.turnOrder) for (const id of g.players[p]!.zones.library) g = setData(g, id, rituel(`Remplissage ${id}`));
  for (const id of g.players.p1!.zones.hand) g = setData(g, id, land(`Terrain ${id}`));
  g = avant(g);
  let ids: string[];
  [g, ids] = dessus(g, "p1", top);
  const spell = g.players.p1!.zones.hand[0]!;
  g = setData(g, spell, fakeCard("Sort d'essai", { typeLine: "Sorcery", manaCost: "{1}", manaValue: 1, oracleText: text }));
  g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 1 });
  g = act(g, "p1", { type: "castSpell", cardId: spell, ...(cible ? { targets: cible() } : {}) } as GameAction);
  return [resolve(g), ids, spell];
}
const rien = (g: GameState) => g;
const nomsDe = (g: GameState, ids: string[]) => ids.map((id) => g.cardData[g.cards[id]!.cardId]!.name).sort();
const dans = (g: GameState, p: string, z: "hand" | "battlefield" | "graveyard" | "exile" | "library") => nomsDe(g, g.players[p]!.zones[z]);
const melanges = (g: GameState) => g.log.filter((l) => /mélange sa bibliothèque/.test(l.message)).length;

const labels = (g: GameState) => g.replacementChoice?.options.map((o) => o.label) ?? [];
/** Répond par la carte de ce nom. */
function prend(g: GameState, nom: string): GameState {
  const o = g.replacementChoice?.options.find((x) => x.label.startsWith(nom));
  if (!o) throw new Error(`Pas d'option « ${nom} » parmi ${labels(g).join(", ")}`);
  return reponds(g, o.id);
}

describe("Recherche dans la bibliothèque : brique commune (701.23)", () => {
  it("« shuffle and put that card on top » : la carte trouvée est sur le dessus après le mélange (701.24d)", () => {
    const texte = "Search your library for a Bear card or a legendary card, reveal it, then shuffle and put that card on top.";
    let [g] = castAvec(texte, [rituel("Autre"), creature("Ourse", 2)], rien);
    g = prend(g, "Ourse");
    expect(g.cardData[g.cards[g.players.p1!.zones.library[0]!]!.cardId]!.name).toBe("Ourse");
    expect(melanges(g)).toBe(1);
  });

  it("deux cartes : une sur le champ de bataille, le reste en main, choix du joueur", () => {
    const texte = "Search your library for up to two Bear cards with different names, reveal those cards, put one onto the battlefield tapped and the rest into your hand, then shuffle.";
    let [g] = castAvec(texte, [creature("Ourse A", 2), creature("Ourse A", 2), creature("Ourse B", 3)], rien);
    g = prend(g, "Ourse A");
    // Noms différents : le second exemplaire n'est plus proposé.
    expect(labels(g).filter((l) => /Ourse A/.test(l))).toEqual([]);
    g = prend(g, "Ourse B");
    g = prend(g, "Ourse B");
    expect(dans(g, "p1", "battlefield")).toContain("Ourse B");
    expect(dans(g, "p1", "hand")).toContain("Ourse A");
    expect(g.cards[g.players.p1!.zones.battlefield.find((id) => g.cardData[g.cards[id]!.cardId]!.name === "Ourse B")!]!.tapped).toBe(true);
  });

  it("une carte décrite peut ne pas être trouvée (701.23b), une carte quelconque doit l'être (701.23d)", () => {
    const [g] = castAvec("Search your library for a card, put that card into your hand, discard a card at random, then shuffle.", [creature("Ourse", 2)], rien);
    expect(options(g)).not.toContain("stop");
    const [h] = castAvec("Search your library for an Island card, a Bear card, and a Mountain card. Reveal those cards, put them into your hand, then shuffle.", [creature("Ourse", 2)], rien);
    expect(options(h)).toContain("stop");
    const fin = reponds(h, "stop");
    expect(dans(fin, "p1", "hand")).not.toContain("Ourse");
    expect(melanges(fin)).toBe(1);
  });

  it("« with total mana value 5 or less » : le reste du budget limite les cartes proposées", () => {
    let [g] = castAvec("Search your library for any number of Bear cards with total mana value 5 or less, reveal them, put them into your hand, then shuffle.", [creature("Ourse 3", 3), creature("Ourse 4", 4), creature("Ourse 2", 2)], rien);
    g = prend(g, "Ourse 3");
    expect(labels(g).some((l) => /Ourse 4/.test(l))).toBe(false);
    g = prend(g, "Ourse 2");
    g = g.replacementChoice ? reponds(g, "stop") : g;
    expect(dans(g, "p1", "hand")).toEqual(expect.arrayContaining(["Ourse 2", "Ourse 3"]));
  });

  it("each player may search : dans l'ordre du tour, seuls ceux qui cherchent mélangent", () => {
    let [g] = castAvec("Each player may search their library for a Bear card, reveal it, put it into their hand. Then each player who searched their library this way shuffles.", [creature("Ourse 1", 1)], (x) => dessus(x, "p2", [creature("Ourse 2", 1)])[0]);
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = reponds(g, "non");
    expect(g.replacementChoice?.playerId).toBe("p2");
    g = prend(reponds(g, "oui"), "Ourse 2");
    expect(dans(g, "p1", "hand")).not.toContain("Ourse 1");
    expect(dans(g, "p2", "hand")).toContain("Ourse 2");
    expect(melanges(g)).toBe(1);
  });

  it("condition de jeu : « If an opponent controls more lands than you, … Otherwise, … »", () => {
    const texte = "Search your library for a basic Plains card and reveal it. If an opponent controls more lands than you, put it onto the battlefield tapped. Otherwise, put it into your hand. Then shuffle.";
    const plaine = fakeCard("Plains", { typeLine: "Basic Land — Plains", manaCost: "", manaValue: 0 });
    let [g] = castAvec(texte, [plaine], (x) => pose(x, "p2", land("Terrain adverse"))[0]);
    g = prend(g, "Plains");
    expect(dans(g, "p1", "battlefield")).toContain("Plains");
    expect(dans(g, "p1", "hand")).not.toContain("Plains");
    let [h] = castAvec(texte, [plaine], rien);
    h = prend(h, "Plains");
    expect(dans(h, "p1", "hand")).toContain("Plains");
    expect(dans(h, "p1", "battlefield")).not.toContain("Plains");
  });

  it("« all cards with the same name » dans les zones d'un adversaire : le cimetière est obligatoire, la bibliothèque au choix", () => {
    const cible = creature("Visée", 2);
    let visee = "";
    let [g] = castAvec("Exile target creature. Search its controller's graveyard, hand, and library for all cards with the same name as that creature and exile them. Then that player shuffles.", [], (x) => {
      [x, visee] = pose(x, "p2", cible);
      const enMain = x.players.p2!.zones.hand[0]!;
      x = setData(x, enMain, cible);
      const enBiblio = x.players.p2!.zones.library[0]!;
      x = setData(x, enBiblio, cible);
      const auCimetiere = x.players.p2!.zones.library[1]!;
      x = setData(x, auCimetiere, cible);
      return act(x, "p2", { type: "moveCard", cardId: auCimetiere, to: "graveyard" });
    }, 2, () => [{ kind: "card", id: visee }]);
    while (g.replacementChoice) g = reponds(g, g.replacementChoice.options[0]!.id);
    expect(dans(g, "p2", "exile")).toEqual(["Visée", "Visée", "Visée", "Visée"]);
    expect(melanges(g)).toBe(1);
  });

  it("Aura mise sur le champ de bataille : le joueur choisit un hôte légal ; sans hôte, elle reste dans la bibliothèque (303.4g)", () => {
    const aura = fakeCard("Aura d'essai", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature gets +1/+1." });
    const texte = "Search your library for up to two Aura cards with different names, put them onto the battlefield, then shuffle.";
    let hote = "";
    let [g] = castAvec(texte, [aura], (x) => {
      [x, hote] = pose(x, "p1", creature("Hôte", 2));
      return x;
    });
    while (g.replacementChoice) g = prend(g, g.replacementChoice.options.some((o) => /Aura/.test(o.label)) ? "Aura" : "Hôte");
    const posee = g.players.p1!.zones.battlefield.find((id) => g.cardData[g.cards[id]!.cardId]!.name === "Aura d'essai")!;
    expect(g.cards[posee]!.attachedTo).toEqual(hote);
    let [h] = castAvec(texte, [aura], rien);
    while (h.replacementChoice) h = prend(h, "Aura");
    expect(dans(h, "p1", "library")).toContain("Aura d'essai");
  });

  it("Opposition Agent : l'adversaire choisit, la carte trouvée est exilée et il peut la jouer", () => {
    const agent = creature("Agent", 3);
    let [g] = castAvec("Search your library for an Island card, a Bear card, and a Mountain card. Reveal those cards, put them into your hand, then shuffle.", [creature("Ourse", 2)], (x) => pose(x, "p2", { ...agent, oracleText: "You control your opponents while they're searching their libraries.\nWhile an opponent is searching their library, they exile each card they find. You may play those cards for as long as they remain exiled, and you may spend mana as though it were mana of any color to cast them." })[0]);
    expect(g.replacementChoice?.playerId).toBe("p2");
    g = prend(g, "Ourse");
    expect(dans(g, "p1", "exile")).toEqual(["Ourse"]);
    expect(dans(g, "p1", "hand")).not.toContain("Ourse");
    expect(g.cards[g.players.p1!.zones.exile[0]!]!.castPermission?.caster).toBe("p2");
  });

  const trois = "Search your library for an Island card, a Bear card, and a Mountain card. Reveal those cards, put them into your hand, then shuffle.";
  it("« can't search libraries » (Mindlock Orb, Stranglehold) : aucune carte proposée, la bibliothèque est tout de même mélangée", () => {
    for (const [texte, qui, bloque] of [["Players can't search libraries.", "p1", true], ["Your opponents can't search libraries.", "p2", true], ["Your opponents can't search libraries.", "p1", false]] as const) {
      const [g] = castAvec(trois, [creature("Ourse", 2)], (x) => pose(x, qui, fakeCard("Verrou", { oracleText: texte }))[0]);
      expect(!g.replacementChoice).toBe(bloque);
      if (bloque) expect(melanges(g)).toBe(1);
    }
  });

  it("Aven Mindcensor : seules les quatre premières cartes sont fouillées", () => {
    const top = [rituel("A"), rituel("B"), rituel("C"), creature("Ourse 4", 2), creature("Ourse 5", 2)];
    const [g] = castAvec(trois, top, (x) => pose(x, "p2", creature("Censeur", 3))[0]);
    expect(labels(g).filter((l) => /Ourse/.test(l))).toHaveLength(2);
    const [h] = castAvec(trois, top, (x) => pose(x, "p2", { ...creature("Censeur", 3), oracleText: "If an opponent would search a library, that player searches the top four cards of that library instead." })[0]);
    expect(labels(h).filter((l) => /Ourse/.test(l))).toHaveLength(1);
  });

  it("Shadow of Doubt : personne ne cherche ce tour-ci, y compris avec l'ancien effet de recherche", () => {
    for (const [texte, deja] of [[`Players can't search libraries this turn.\n${trois}`, false], ["Search your library for a creature card, reveal it, put it into your hand, then shuffle.", true]] as const) {
      const [g] = castAvec(texte, [creature("Ourse", 2)], (x) => (deja ? { ...structuredClone(x), noSearchTurn: x.turn.number } : x));
      expect(g.replacementChoice).toBeFalsy();
      expect(g.stack.flatMap((id) => g.cards[id]!.cardChoice?.options ?? [])).toEqual([]);
      expect(dans(g, "p1", "hand")).not.toContain("Ourse");
    }
  });

  it("« You may sacrifice … If you do, search » : rien n'est cherché sans sacrifice", () => {
    const carte = fakeCard("Énigme", { typeLine: "Enchantment", oracleText: "At the beginning of your end step, you may sacrifice another enchantment. If you do, search your library for a creature card with mana value equal to 1 plus the sacrificed enchantment's mana value, put that card onto the battlefield, then shuffle." });
    expect(cardSupport(carte).level).toBe("full");
    for (const sacrifie of [true, false]) {
      let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
      for (const id of g.players.p1!.zones.library) g = setData(g, id, rituel(`Remplissage ${id}`));
      let offerte = "";
      [g] = pose(g, "p1", carte);
      [g, offerte] = pose(g, "p1", fakeCard("Offerte", { typeLine: "Enchantment", manaCost: "{2}", manaValue: 2 }));
      [g] = dessus(g, "p1", [creature("Ourse 3", 3), creature("Ourse 4", 4)]);
      g = advanceUntil(g, (x) => x.stack.length > 0);
      const capacite = g.stack[0]!;
      while (!g.cards[capacite]!.ability!.awaitingDecision) g = act(g, g.priority!.playerId, { type: "passPriority" });
      g = resolve(act(g, "p1", { type: "decideOptional", cardId: capacite, accept: sacrifie, ...(sacrifie ? { choice: offerte } : {}) }));
      if (sacrifie) {
        // Valeur de mana 1 + 2 : seule l'Ourse 3 est proposée.
        expect(labels(g).filter((l) => /Ourse/.test(l))).toHaveLength(1);
        g = prend(g, "Ourse 3");
      }
      expect(dans(g, "p1", "battlefield").includes("Ourse 3")).toBe(sacrifie);
      expect(dans(g, "p1", "graveyard").includes("Offerte")).toBe(sacrifie);
      expect(melanges(g)).toBe(sacrifie ? 1 : 0);
    }
  });
});
