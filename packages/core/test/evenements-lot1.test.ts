// Déclencheurs aux événements rares et étapes du tour, lot 1 : comportement en jeu des cas délicats (textes Oracle exacts : test/lots/evenements-1.json).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { currentTypeLine } from "../src/reducer.js";
import type { Target } from "../src/effects.js";
import type { CardData, CardInstance, GameState } from "../src/types.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import lot from "./lots/evenements-1.json" with { type: "json" };

const vraie = (nom: string): CardData => {
  const c = (lot as unknown as { cartes: { carte: CardData }[] }).cartes.find((x) => x.carte.name.split(" // ")[0] === nom);
  if (!c) throw new Error(`Carte absente : ${nom}`);
  return c.carte;
};
const act = (g: GameState, joueur: string, action: GameAction): GameState => {
  const r = applyAction(g, { actorId: joueur, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const creature = (nom: string, plus: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "", ...plus });
const terrain = (nom = "Terrain", typeLine = "Land") => fakeCard(nom, { typeLine, oracleText: "", manaCost: "", manaValue: 0 });
const nomDe = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;

/** Une carte (la première de la main) prend les données voulues, puis va dans la zone voulue, sans mal d'invocation. */
function pose(g: GameState, carte: CardData, joueur = "p1", ou: "battlefield" | "graveyard" | "hand" = "battlefield"): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[joueur]!.zones.hand.find((x) => !g.cards[x]!.cardId.startsWith("posee-"))!;
  const cle = `posee-${id}`;
  g.cardData[cle] = { ...carte, id: cle };
  g.cards[id]!.cardId = cle;
  if (ou !== "hand") g = act(g, joueur, { type: "moveCard", cardId: id, to: ou, force: true });
  g.stack = [];
  delete g.triggerOrder;
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
/** Les cartes du dessus de la bibliothèque, dans cet ordre. */
function dessus(g: GameState, joueur: string, cartes: CardData[]): GameState {
  g = structuredClone(g);
  cartes.forEach((c, i) => {
    const id = g.players[joueur]!.zones.library[i]!;
    g.cardData[`dessus-${id}`] = { ...c, id: `dessus-${id}` };
    g.cards[id]!.cardId = `dessus-${id}`;
  });
  return g;
}

type Reponses = { sacrifie?: string; modes?: number[]; accepte?: boolean; cible?: (c: CardInstance, g: GameState) => Target[]; choix?: (question: string, options: { id: string; label: string }[], joueur: string) => string | undefined; cartes?: (options: string[], g: GameState) => string[]; vues?: string[] };
/** Résout la pile, en répondant à chaque question. */
function resous(g: GameState, r: Reponses = {}): GameState {
  for (let i = 0; i < 300; i++) {
    g = keepTriggerOrder(g);
    if (g.replacementChoice) {
      const q = g.replacementChoice;
      r.vues?.push(`${q.playerId} ${q.what} [${q.options.map((o) => o.label).join(" | ")}]`);
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: r.choix?.(q.what, q.options, q.playerId) ?? q.recommended });
      continue;
    }
    if (g.pendingCast) {
      g = act(g, g.pendingCast.playerId, r.accepte === false ? { type: "declineCast", cardId: g.pendingCast.cardId } : ({ type: "castSpell", cardId: g.pendingCast.cardId, targets: [] } as GameAction));
      continue;
    }
    const pile = g.stack.map((id) => g.cards[id]!);
    const cibles = pile.find((c) => c.ability?.needsTargets);
    if (cibles) {
      g = act(g, cibles.controllerId, { type: "chooseTargets", cardId: cibles.instanceId, targets: r.cible?.(cibles, g) ?? [] });
      continue;
    }
    const aModes = pile.find((c) => c.modes && !c.modes.chosen);
    if (aModes) {
      g = act(g, aModes.controllerId, { type: "chooseModes", cardId: aModes.instanceId, modes: r.modes ?? [0] });
      continue;
    }
    const regard = pile.find((c) => c.scry && !c.scry.done);
    if (regard) {
      g = act(g, regard.controllerId, { type: "scry", cardId: regard.instanceId, top: g.players[regard.controllerId]!.zones.library.slice(0, regard.scry!.count), bottom: [] });
      continue;
    }
    const attente = pile.find((c) => c.ability?.awaitingDecision);
    if (attente) {
      g = act(g, attente.ability!.decider ?? attente.controllerId, { type: "decideOptional", cardId: attente.instanceId, accept: r.accepte ?? true, ...(r.sacrifie ? { choice: r.sacrifie } : {}) });
      continue;
    }
    const choix = pile.find((c) => c.cardChoice);
    if (choix) {
      const k = choix.cardChoice!;
      g = act(g, k.playerId ?? choix.controllerId, { type: "chooseCards", cardId: choix.instanceId, cardIds: r.cartes?.(k.options, g) ?? k.options.slice(0, k.min) });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  throw new Error("la pile ne se vide pas");
}
const partie = (n = 2): GameState => act(newTestGame(n, 7), "p1", { type: "nextStep", to: "main1" });
const tourSuivant = (g: GameState): GameState => keepTriggerOrder(endTurn(g, g.turn.activePlayerId));
const stats = (g: GameState, id: string) => { const s = creatureStats(g, g.cards[id]!); return `${s.power}/${s.toughness}`; };
const pv = (g: GameState, j: string) => g.players[j]!.life;
const enJeu = (g: GameState, j: string) => g.players[j]!.zones.battlefield.map((id) => nomDe(g, id));
const main = (g: GameState, j: string) => g.players[j]!.zones.hand.length;
const type = (g: GameState, id: string) => currentTypeLine(g, g.cards[id]!);
const aMot = (g: GameState, id: string, mot: string) => hasKeyword(g, g.cards[id]!, mot as Parameters<typeof hasKeyword>[2]);
const surCarte = (...ids: string[]): Target[] => ids.map((id) => ({ kind: "card", id }));
const surJoueur = (id: string): Target[] => [{ kind: "player", id }];
/** Répond l'option dont le libellé (ou l'identifiant) contient ce texte, sinon ce qui est recommandé. */
const prend = (...textes: string[]) => (_q: string, o: { id: string; label: string }[]) => o.find((x) => textes.some((t) => x.label.includes(t) || x.id === t))?.id;
function mana(g: GameState): GameState {
  g = structuredClone(g);
  for (const p of Object.values(g.players)) p.manaPool = { ...p.manaPool, W: 20, U: 20, B: 20, R: 20, G: 20, C: 20 };
  return g;
}
type Plus = Partial<Extract<GameAction, { type: "activateAbility" }>>;
const essaie = (g: GameState, id: string, index: number, plus: Plus = {}, joueur = "p1") => applyAction(mana(g), { actorId: joueur, action: { type: "activateAbility", cardId: id, index, ...plus } as GameAction });
/** Active la capacité et résout la pile. */
const active = (g: GameState, id: string, index = 0, plus: Plus = {}, r: Reponses = {}, joueur = "p1"): GameState => resous(act(mana(g), joueur, { type: "activateAbility", cardId: id, index, ...plus } as GameAction), r);
/** Pose une carte du lot et la créature ou les créatures voulues. */
const avec = (nom: string, joueur = "p1") => pose(partie(), vraie(nom), joueur);

/** La carte va au cimetière depuis le champ de bataille, puis la pile se résout. */
const meurt = (g: GameState, id: string, r: Reponses = {}): GameState => resous(act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard" }), r);
/** Lance un sort inventé depuis la main et résout la pile. */
function lance(g: GameState, texte: string, cibles: Target[] = [], r: Reponses = {}): GameState {
  let id: string;
  [g, id] = pose(g, fakeCard("Sort", { typeLine: "Sorcery", oracleText: texte, manaCost: "", manaValue: 0 }), "p1", "hand");
  return resous(act(mana(g), "p1", { type: "castSpell", cardId: id, targets: cibles } as GameAction), r);
}
const zone = (g: GameState, id: string) => g.cards[id]!.zone;
const present = (g: GameState, nom: string, j = "p1") => enJeu(g, j).includes(nom);
const deNom = (g: GameState, j: string, nom: string) => g.players[j]!.zones.battlefield.find((id) => nomDe(g, id) === nom)!;

const etape = (g: GameState, to: "upkeep" | "draw" | "main1" | "beginCombat" | "main2" | "end", r: Reponses = {}): GameState => resous(act(g, g.turn.activePlayerId, { type: "nextStep", to }), r);
const sur = (g: GameState, id: string, sorte: string): number => g.cards[id]!.counters[sorte] ?? 0;
/** Attache la carte à cet hôte, sans passer par le jeu. */
function attache(g: GameState, id: string, hote: string): GameState {
  g = structuredClone(g);
  g.cards[id]!.attachedTo = hote;
  return g;
}
const jeton = "Create a 1/1 red Goblin creature token.";

describe("Étapes du tour", () => {
  it("Ruhan : un adversaire au hasard, que Ruhan doit attaquer", () => {
    let g = partie(4);
    let id: string;
    [g, id] = pose(g, vraie("Ruhan of the Fomori"));
    g = etape(g, "beginCombat");
    const f = g.forcedPlayerAttacks!.find((x) => x.creatureId === id)!;
    expect(["p2", "p3", "p4"]).toContain(f.defender);
  });
  it("Sol'Kanar : revient sous le contrôle d'un adversaire", () => {
    let [g, id] = avec("Sol'Kanar the Tainted");
    g = etape(g, "end", { modes: [3] });
    expect([zone(g, id), g.cards[id]!.controllerId]).toEqual(["battlefield", "p2"]);
  });
  it("Monsoon : engage les îles dégagées de ce joueur, qui perd autant de points de vie", () => {
    let [g] = avec("Monsoon");
    let ile: string, engagee: string, foret: string;
    [g, ile] = pose(g, terrain("Île", "Basic Land — Island"));
    [g, engagee] = pose(g, terrain("Île", "Basic Land — Island"));
    [g, foret] = pose(g, terrain("Forêt", "Basic Land — Forest"));
    g = structuredClone(g);
    g.cards[engagee]!.tapped = true;
    g = etape(g, "end");
    expect([g.cards[ile]!.tapped, g.cards[foret]!.tapped, pv(g, "p1")]).toEqual([true, false, 39]);
  });
  it("Angel's Trumpet et Kratos : seulement les créatures qui n'ont pas attaqué ce tour", () => {
    for (const nom of ["Angel's Trumpet", "Kratos, God of War"]) {
      let [g] = avec(nom);
      let a: string;
      [g, a] = pose(g, creature("Attaquante"));
      [g] = pose(g, creature("Oisive"));
      g = structuredClone(g);
      g.cards[a]!.attackedTurn = g.turn.number;
      g = etape(g, "end");
      expect(pv(g, "p1")).toBe(nom.startsWith("Kratos") ? 38 : 39);
      expect(g.cards[a]!.tapped).toBe(false);
    }
  });
  it("Manabond : pose tous les terrains et défausse le reste", () => {
    let [g] = avec("Manabond");
    let t: string, c: string;
    [g, t] = pose(g, terrain(), "p1", "hand");
    [g, c] = pose(g, creature("Ours"), "p1", "hand");
    g = etape(g, "end");
    expect([zone(g, t), zone(g, c), main(g, "p1")]).toEqual(["battlefield", "graveyard", 0]);
  });
  it("The Endstone : la moitié du total de départ", () => {
    let [g] = avec("The Endstone");
    g = etape(g, "end");
    expect(pv(g, "p1")).toBe(20);
  });
  it("Kynaios and Tiro : chaque joueur peut poser un terrain, l'adversaire qui n'en pose pas pioche", () => {
    let [g] = pose(partie(3), vraie("Kynaios and Tiro of Meletis"));
    const terrains: Record<string, string> = {};
    for (const j of ["p1", "p2", "p3"]) {
      g = structuredClone(g);
      for (const id of g.players[j]!.zones.hand) g.cardData[g.cards[id]!.cardId] = creature("Ours", { id: g.cards[id]!.cardId });
      [g, terrains[j]] = pose(g, terrain(`Terrain ${j}`), j, "hand");
    }
    const avant = [main(g, "p1"), main(g, "p2"), main(g, "p3")];
    g = etape(g, "end", { choix: (q, o, j) => (/terrain/.test(q) ? (j === "p2" ? o.find((x) => x.label.includes("Terrain"))?.id : o.find((x) => !x.label.includes("Terrain"))?.id) : undefined) });
    expect(present(g, "Terrain p2", "p2")).toBe(true);
    // p1 (« you ») a pioché sa carte ; sans terrain posé, seul un adversaire pioche.
    expect([main(g, "p1") - avant[0]!, main(g, "p2") - avant[1]!, main(g, "p3") - avant[2]!]).toEqual([1, -1, 1]);
  });
  it("Gluntch : trois joueurs différents", () => {
    let [g] = pose(partie(3), vraie("Gluntch, the Bestower"));
    let c: string;
    [g, c] = pose(g, creature("Ours"), "p2");
    const avant = main(g, "p3");
        g = etape(g, "end", { choix: prend("Bruno", "Chloé") });
    expect([sur(g, c, "+1/+1"), main(g, "p3") - avant]).toEqual([2, 1]);
    expect(enJeu(g, "p1").filter((n) => n === "Treasure")).toHaveLength(2);
  });
  it("Elemental Resonance : le mana du coût du permanent enchanté", () => {
    let g = partie();
    let aura: string, h: string;
    [g, aura] = pose(g, vraie("Elemental Resonance"));
    [g, h] = pose(g, creature("Hôte", { manaCost: "{X}{2}{G}{W/U}" }));
    g = tourSuivant(attache(g, aura, h));
    g = etape(tourSuivant(g), "main1", { choix: prend("bleu") });
    expect([g.players.p1!.manaPool.C, g.players.p1!.manaPool.G, g.players.p1!.manaPool.U, g.players.p1!.manaPool.W]).toEqual([2, 1, 1, 0]);
  });
  it("Bleeding Effect : les mots-clés des cartes de créature du cimetière", () => {
    let [g] = avec("Bleeding Effect");
    let c: string;
    [g, c] = pose(g, creature("Ours"));
    [g] = pose(g, creature("Oiseau", { oracleText: "Flying, lifelink" }), "p1", "graveyard");
    g = etape(g, "beginCombat");
    expect([aMot(g, c, "Flying"), aMot(g, c, "Lifelink"), aMot(g, c, "Trample")]).toEqual([true, true, false]);
  });
  it("Akroma : +1/+1 par mot-clé des autres créatures", () => {
    let [g, id] = avec("Akroma, Vision of Ixidor");
    let c: string;
    [g, c] = pose(g, creature("Chevalier", { oracleText: "Flying, first strike\nProtection from black" }));
    const avant = stats(g, id);
    g = etape(g, "beginCombat");
    expect([stats(g, c), stats(g, id)]).toEqual(["5/5", avant]);
  });
  it("Concerted Effort : la traversée et la protection sont partagées avec leur sorte", () => {
    let [g] = avec("Concerted Effort");
    let c: string;
    [g, c] = pose(g, creature("Ours"));
    [g] = pose(g, creature("Nageuse", { oracleText: "Islandwalk, protection from red" }));
    g = resous(tourSuivant(g)); // « each upkeep » : celui de l'adversaire aussi
    expect(JSON.stringify(g.continuousEffects ?? [])).toContain("islandwalk");
    expect(JSON.stringify(g.continuousEffects ?? [])).toContain("protection from red");
    expect(zone(g, c)).toBe("battlefield");
  });
  it("Bounty of the Luxa : un marqueur et une carte, puis {C}{G}{U}", () => {
    let [g, id] = avec("Bounty of the Luxa");
    g = etape(tourSuivant(tourSuivant(g)), "main1");
    expect(sur(g, id, "flood")).toBe(1);
    g = etape(tourSuivant(tourSuivant(g)), "main1");
    expect([sur(g, id, "flood"), g.players.p1!.manaPool.G, g.players.p1!.manaPool.U, g.players.p1!.manaPool.C]).toEqual([0, 1, 1, 1]);
  });
  it("Crystalline Giant : une sorte de marqueur qu'il n'a pas encore", () => {
    let [g, id] = avec("Crystalline Giant");
    g = etape(g, "beginCombat");
    expect(Object.values(g.cards[id]!.counters).reduce((a, b) => a + b, 0)).toBe(1);
    g = etape(tourSuivant(tourSuivant(g)), "beginCombat");
    expect(Object.values(g.cards[id]!.counters)).toEqual([1, 1]);
  });
  it("Aggression et Insubordination : rien si la créature enchantée a attaqué ce tour", () => {
    for (const attaque of [true, false]) {
      for (const nom of ["Aggression", "Insubordination"]) {
        let g = partie();
        let c: string, a: string;
        [g, c] = pose(g, creature("Porteur"));
        [g, a] = pose(g, vraie(nom), "p2");
        g = attache(g, a, c);
        if (attaque) g.cards[c]!.attackedTurn = g.turn.number;
        g = etape(g, "end");
        if (nom === "Aggression") expect(zone(g, c)).toBe(attaque ? "battlefield" : "graveyard");
        else expect(pv(g, "p1")).toBe(attaque ? 40 : 38);
      }
    }
  });
  it("Omenpath Journey : une carte exilée avec elle, au hasard, arrive engagée", () => {
    let [g, id] = avec("Omenpath Journey");
    let t: string;
    [g, t] = pose(g, terrain("Lande"));
    g = act(g, "p1", { type: "moveCard", cardId: t, to: "exile", force: true } as GameAction);
    g = structuredClone(g);
    g.cards[t]!.exiledWith = id;
    g = etape(g, "end");
    expect(g.cards[deNom(g, "p1", "Lande")]!.tapped).toBe(true);
  });
  it("Valakut Exploration : autant de blessures que de cartes mises au cimetière", () => {
    let [g, id] = avec("Valakut Exploration");
    for (let i = 0; i < 2; i++) {
      let t: string;
      [g, t] = pose(g, creature(`Carte ${i}`));
      g = structuredClone(act(g, "p1", { type: "moveCard", cardId: t, to: "exile", force: true } as GameAction));
      g.cards[t]!.exiledWith = id;
    }
    g = etape(g, "end");
    expect([pv(g, "p2"), g.players.p1!.zones.graveyard.length]).toEqual([38, 2]);
  });
  it("SOLDIER Military Program : les marqueurs vont aux Soldats choisis", () => {
    let [g] = avec("SOLDIER Military Program");
    let s: string, o: string;
    [g, s] = pose(g, creature("Soldat", { typeLine: "Creature — Human Soldier" }));
    [g, o] = pose(g, creature("Ours"));
    g = etape(g, "beginCombat", { modes: [1], cartes: (x) => x });
    expect([sur(g, s, "+1/+1"), sur(g, o, "+1/+1")]).toEqual([1, 0]);
  });
  it("Acrobatic Cheerleader : une seule fois tant qu'elle reste en jeu", () => {
    let [g, id] = avec("Acrobatic Cheerleader");
    for (let i = 0; i < 2; i++) {
      g = structuredClone(g);
      g.cards[id]!.tapped = true;
      g = etape(g, "main2");
      expect(sur(g, id, "flying")).toBe(1);
      g = act(tourSuivant(tourSuivant(g)), "p1", { type: "nextStep", to: "main1" });
    }
  });
});

describe("Premier du tour", () => {
  it("Akim : seulement les premiers jetons du tour", () => {
    let [g] = avec("Akim, the Soaring Wind");
    g = lance(g, jeton);
    g = lance(g, jeton);
    expect(enJeu(g, "p1").filter((n) => /Bird|Oiseau/.test(n))).toHaveLength(1);
  });
  it("Botanical Brawler : la première pose de marqueurs +1/+1 sur chaque autre permanent", () => {
    let [g, id] = avec("Botanical Brawler");
    const base = sur(g, id, "+1/+1");
    let a: string, b: string;
    [g, a] = pose(g, creature("Un"));
    [g, b] = pose(g, creature("Deux"));
    for (const c of [a, a, b]) g = lance(g, "Put a +1/+1 counter on target creature.", surCarte(c));
    expect(sur(g, id, "+1/+1") - base).toBe(2);
  });
  it("Stalwart Successor : le marqueur ajouté n'est pas une nouvelle première fois", () => {
    let [g] = avec("Stalwart Successor");
    let c: string;
    [g, c] = pose(g, creature("Un"));
    g = lance(g, "Put a +1/+1 counter on target creature.", surCarte(c));
    expect(sur(g, c, "+1/+1")).toBe(2);
    g = lance(g, "Put a +1/+1 counter on target creature.", surCarte(c));
    expect(sur(g, c, "+1/+1")).toBe(3);
  });
  it("Captain America : la créature engagée pour la première fois se dégage", () => {
    let [g] = avec("Captain America, Living Legend");
    let c: string;
    [g, c] = pose(g, creature("Un"));
    g = lance(g, "Tap target creature.", surCarte(c));
    expect(g.cards[c]!.tapped).toBe(false);
    g = lance(g, "Tap target creature.", surCarte(c));
    expect(g.cards[c]!.tapped).toBe(true);
  });
  it("Erdwal Illuminator : un indice de plus, une fois par tour", () => {
    let [g] = avec("Erdwal Illuminator");
    g = lance(g, "Investigate.");
    g = lance(g, "Investigate.");
    expect(enJeu(g, "p1").filter((n) => n === "Clue")).toHaveLength(3);
  });
});

describe("Zones : exil, main, bibliothèque", () => {
  it("Ketramose : cartes exilées des cimetières ou du champ de bataille à ton tour, pas de la main ni les jetons", () => {
    let [g] = avec("Ketramose, the New Dawn");
    let a: string, b: string;
    [g, a] = pose(g, creature("Un"), "p2");
    [g, b] = pose(g, creature("Deux"), "p1", "graveyard");
    g = lance(g, "Exile target creature.", surCarte(a));
    expect(pv(g, "p1")).toBe(39);
    g = lance(g, "Exile target card from a graveyard.", surCarte(b));
    expect(pv(g, "p1")).toBe(38);
    g = lance(g, jeton);
    g = lance(g, "Exile target creature.", surCarte(g.players.p1!.zones.battlefield.at(-1)!));
    expect(pv(g, "p1")).toBe(38);
  });
  it("Tameshi : un permanent non-créature renvoyé en main, une fois par tour", () => {
    let [g] = avec("Tameshi, Reality Architect");
    let c: string, a: string;
    [g, c] = pose(g, creature("Un"), "p2");
    [g, a] = pose(g, fakeCard("Bibelot", { typeLine: "Artifact", oracleText: "" }), "p2");
    let avant = main(g, "p1");
    g = lance(g, "Return target creature to its owner's hand.", surCarte(c));
    expect(main(g, "p1") - avant).toBe(-1);
    avant = main(g, "p1");
    g = lance(g, "Return target artifact to its owner's hand.", surCarte(a));
    expect(main(g, "p1") - avant).toBe(0);
  });
  it("Dutiful Knowledge Seeker : une fois par action, même pour plusieurs cartes", () => {
    let [g, id] = avec("Dutiful Knowledge Seeker");
    for (const n of ["Un", "Deux"]) [g] = pose(g, creature(n), "p1", "graveyard");
    g = lance(g, "Shuffle your graveyard into your library.");
    expect(sur(g, id, "+1/+1")).toBe(1);
  });
  it("Toluz : exile les cartes défaussées, puis les rend en mourant", () => {
    let [g, id] = avec("Toluz, Clever Conductor");
    g = lance(g, "Discard two cards.", [], { cartes: (o) => o.slice(0, 2) });
    const exilees = g.players.p1!.zones.exile;
    expect(exilees).toHaveLength(2);
    const avant = main(g, "p1");
    g = meurt(g, id);
    expect(main(g, "p1") - avant).toBe(2);
  });
  it("Conspiracy Theorist : exile une des cartes non-terrain défaussées, à lancer ce tour", () => {
    let [g] = avec("Conspiracy Theorist");
    let c: string;
    [g, c] = pose(g, creature("Ours", { manaCost: "{1}", manaValue: 1 }), "p1", "hand");
    g = lance(g, "Discard a card.", [], { cartes: () => [c], choix: prend("Ours") });
    expect(zone(g, c)).toBe("exile");
    g = resous(act(mana(g), "p1", { type: "castSpell", cardId: c, targets: [] } as GameAction));
    expect(zone(g, c)).toBe("battlefield");
  });
  it("Oskar : la carte défaussée se lance depuis le cimetière, en payant son coût", () => {
    let [g] = avec("Oskar, Rubbish Reclaimer");
    let c: string;
    [g, c] = pose(g, creature("Ours", { manaCost: "{1}", manaValue: 1 }), "p1", "hand");
    g = lance(g, "Discard a card.", [], { cartes: () => [c] });
    expect([zone(g, c), g.players.p1!.manaPool.C + g.players.p1!.manaPool.W]).toEqual(["battlefield", 39]);
  });
});

describe("Blessures", () => {
  it("Phyrexian Obliterator : le contrôleur de la source sacrifie autant de permanents", () => {
    let [g, id] = avec("Phyrexian Obliterator", "p2");
    for (const n of ["Un", "Deux", "Trois"]) [g] = pose(g, creature(n));
    g = lance(g, "Sort deals 2 damage to target creature.", surCarte(id), { cartes: (o) => o.slice(0, 2) });
    expect(enJeu(g, "p1")).toHaveLength(1);
  });
  it("Grievous Wound : le joueur ensorcelé perd la moitié de ses points de vie", () => {
    let [g, id] = avec("Grievous Wound");
    g = structuredClone(g);
    g.cards[id]!.attachedPlayer = "p2";
    g = lance(g, "Sort deals 3 damage to target player.", surJoueur("p2"));
    expect(pv(g, "p2")).toBe(18);
  });
  it("Imodane : seulement un sort qui ne cible qu'une créature", () => {
    let [g] = avec("Imodane, the Pyrohammer");
    let c: string;
    [g, c] = pose(g, creature("Un", { toughness: "9" }), "p2");
    g = lance(g, "Sort deals 3 damage to target creature.", surCarte(c));
    expect(pv(g, "p2")).toBe(37);
    g = lance(g, "Sort deals 3 damage to each creature.");
    expect(pv(g, "p2")).toBe(37);
  });
  it("Stuffy Doll : blesse le joueur choisi", () => {
    let [g, id] = avec("Stuffy Doll");
    g = structuredClone(g);
    g = resous(g, { choix: (_q, o) => o.find((x) => x.id.includes("p2") || x.label.includes("Bob"))?.id });
    g = lance(g, "Sort deals 4 damage to target creature.", surCarte(id));
    expect(pv(g, "p2")).toBe(36);
  });
  it("Night Dealings : les blessures à un autre joueur, pas les tiennes", () => {
    let [g, id] = avec("Night Dealings");
    g = lance(g, "Sort deals 3 damage to target player.", surJoueur("p2"));
    g = lance(g, "Sort deals 2 damage to target player.", surJoueur("p1"));
    expect(sur(g, id, "theft")).toBe(3);
  });
  it("Flameblade Angel : une source adverse qui blesse un de tes permanents", () => {
    let [g] = avec("Flameblade Angel", "p2");
    let c: string;
    [g, c] = pose(g, creature("Un", { toughness: "9" }), "p2");
    g = lance(g, "Sort deals 3 damage to target creature.", surCarte(c));
    expect(pv(g, "p1")).toBe(39);
  });
  it("Chandra's Phoenix : revient quand un sort rouge blesse un adversaire", () => {
    for (const couleur of ["R", "U"]) {
      let [g, id] = pose(partie(), vraie("Chandra's Phoenix"), "p1", "graveyard");
      let s: string;
      [g, s] = pose(g, fakeCard("Éclair", { typeLine: "Instant", oracleText: "Éclair deals 1 damage to target player.", colors: [couleur], manaCost: `{${couleur}}`, manaValue: 1 }), "p1", "hand");
      g = resous(act(mana(g), "p1", { type: "castSpell", cardId: s, targets: surJoueur("p2") } as GameAction));
      expect(zone(g, id)).toBe(couleur === "R" ? "hand" : "graveyard");
    }
  });
  it("Hulk : hors combat, pas de phase de combat de plus", () => {
    const carte = vraie("Bruce Banner");
    let [g, id] = pose(partie(), carte);
    g = structuredClone(g);
    g.cards[id]!.faceIndex = 1;
    g = lance(g, "Sort deals 2 damage to target creature.", surCarte(id));
    expect(sur(g, id, "+1/+1")).toBe(1);
    expect(g.turn.step).toBe("main1");
  });
});

describe("Marqueurs, cibles, artefacts, terrains", () => {
  it("Orcish Mine : au dernier marqueur, le contrôleur du terrain détruit reçoit les blessures", () => {
    let g = partie();
    let t: string, m: string;
    [g, t] = pose(g, terrain("Lande"), "p2");
    [g, m] = pose(g, vraie("Orcish Mine"));
    g = attache(g, m, t);
    g.cards[m]!.counters.ore = 1;
    g = resous(tourSuivant(resous(tourSuivant(g))));
    expect([zone(g, t), pv(g, "p2"), pv(g, "p1")]).toEqual(["graveyard", 38, 40]);
  });
  it("Auntie Ool : pioche pour ta créature, l'adversaire perd 1 point de vie pour la sienne", () => {
    let [g] = avec("Auntie Ool, Cursewretch");
    let a: string, b: string;
    [g, a] = pose(g, creature("Un"));
    [g, b] = pose(g, creature("Deux"), "p2");
    const avant = main(g, "p1");
    g = lance(g, "Put a -1/-1 counter on target creature.", surCarte(a));
    expect([main(g, "p1") - avant, pv(g, "p2")]).toEqual([0, 40]);
    g = lance(g, "Put a -1/-1 counter on target creature.", surCarte(b));
    expect(pv(g, "p2")).toBe(39);
  });
  it("Leyline of Combustion : une seule fois par sort, même s'il cible deux permanents", () => {
    let [g] = avec("Leyline of Combustion", "p2");
    let a: string, b: string;
    [g, a] = pose(g, creature("Un"), "p2");
    [g, b] = pose(g, creature("Deux"), "p2");
    g = lance(g, "Tap two target creatures.", surCarte(a, b));
    expect(pv(g, "p1")).toBe(38);
  });
  it("Dormant Gomazoa : devenir la cible d'un sort", () => {
    let [g, id] = avec("Dormant Gomazoa");
    g = structuredClone(g);
    g.cards[id]!.tapped = true;
    g = lance(g, "Target player draws a card.", surJoueur("p1"));
    expect(g.cards[id]!.tapped).toBe(false);
  });
  it("Loki : une capacité, pas un sort", () => {
    let [g] = avec("Loki, God of Mischief");
    let c: string;
    const avant = main(g, "p1");
    g = lance(g, "Target player gains 1 life.", surJoueur("p1"));
    expect(main(g, "p1") - avant).toBe(-1);
    [g, c] = pose(g, creature("Un", { oracleText: "{1}: Target player gains 1 life." }));
    const m = main(g, "p1");
    g = active(g, c, 0, { targets: surJoueur("p2") } as Plus);
    expect(main(g, "p1") - m).toBe(1);
  });
  it("Kudzu et Steam Vines : le contrôleur du terrain détruit choisit le suivant", () => {
    for (const nom of ["Kudzu", "Steam Vines"]) {
      let g = partie();
      let t: string, u: string, k: string;
      [g, t] = pose(g, terrain("Lande"), "p2");
      [g, u] = pose(g, terrain("Marais"), "p1");
      [g, k] = pose(g, vraie(nom));
      g = attache(g, k, t);
      g = lance(g, "Tap target land.", surCarte(t), { choix: prend("Marais") });
      expect([zone(g, t), g.cards[k]!.zone, g.cards[k]!.attachedTo]).toEqual(["graveyard", "battlefield", u]);
      expect(pv(g, "p2")).toBe(nom === "Kudzu" ? 40 : 39);
    }
  });
  it("Haunting Wind : l'artefact engagé, ou sa capacité activée sans {T}, mais pas les deux", () => {
    let [g] = avec("Haunting Wind");
    let a: string;
    [g, a] = pose(g, fakeCard("Bibelot", { typeLine: "Artifact", oracleText: "{T}: You gain 0 life.\n{1}: You gain 0 life." }));
    g = active(g, a, 0);
    expect(pv(g, "p1")).toBe(39);
    g = active(g, a, 1);
    expect(pv(g, "p1")).toBe(38);
  });
  it("Hidden Herd : un terrain non de base joué par un adversaire, pas un terrain de base", () => {
    let g = tourSuivant(avec("Hidden Herd")[0]);
    const id = deNom(g, "p1", "Hidden Herd");
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    let t: string;
    [g, t] = pose(g, terrain("Lande"), "p2", "hand");
    g = resous(act(g, "p2", { type: "playLand", cardId: t } as GameAction));
    expect([type(g, id), stats(g, id)]).toEqual(["Creature — Beast", "3/3"]);
  });
  it("Price of Glory : seulement hors de son tour", () => {
    let [g] = avec("Price of Glory");
    let a: string, b: string;
    const foret = fakeCard("Forêt", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)", manaCost: "", manaValue: 0 });
    [g, a] = pose(g, foret);
    [g, b] = pose(g, foret, "p2");
    g = resous(act(g, "p1", { type: "tapForMana", cardId: a } as GameAction));
    expect(zone(g, a)).toBe("battlefield");
    // Pendant le tour de son adversaire, avec la priorité.
    [g] = pose(g, creature("Un", { oracleText: "{0}: You gain 0 life." }));
    g = act(g, "p1", { type: "activateAbility", cardId: g.players.p1!.zones.battlefield.at(-1)!, index: 0 } as GameAction);
    g = act(g, "p1", { type: "passPriority" });
    g = resous(act(g, "p2", { type: "tapForMana", cardId: b } as GameAction));
    expect(zone(g, b)).toBe("graveyard");
  });
  it("Profaner of the Dead : renvoie les créatures adverses moins endurantes que la créature exploitée", () => {
    let g = partie();
    let gros: string, petite: string, grande: string, id: string;
    [g, gros] = pose(g, creature("Mur", { toughness: "4" }));
    [g, petite] = pose(g, creature("Petite", { toughness: "3" }), "p2");
    [g, grande] = pose(g, creature("Grande", { toughness: "4" }), "p2");
    [g, id] = pose(g, vraie("Profaner of the Dead"), "p1", "hand");
    g = resous(act(mana(g), "p1", { type: "castSpell", cardId: id, targets: [] } as GameAction), { sacrifie: gros });
    expect([zone(g, gros), zone(g, petite), zone(g, grande)]).toEqual(["graveyard", "hand", "battlefield"]);
  });
  it("Nimble Obstructionist : ne peut pas contrer ta propre capacité", () => {
    let g = partie();
    let id: string, c: string;
    [g, id] = pose(g, vraie("Nimble Obstructionist"), "p1", "hand");
    [g, c] = pose(g, creature("Un", { oracleText: "{1}: You gain 1 life." }), "p1");
    g = act(mana(g), "p1", { type: "activateAbility", cardId: c, index: 0 } as GameAction);
    const mienne = g.stack[0]!;
    g = act(mana(g), "p1", { type: "activateAbility", cardId: id, index: 0 } as GameAction);
    const declenche = g.stack.map((x) => g.cards[x]!).find((x) => x.ability?.needsTargets);
    if (declenche) expect(applyAction(g, { actorId: "p1", action: { type: "chooseTargets", cardId: declenche.instanceId, targets: surCarte(mienne) } }).ok).toBe(false);
    expect(g.cards[mienne]?.ability).toBeTruthy();
  });
  it("Sengir : gagne le total du début du tour", () => {
    let [g] = pose(partie(3), vraie("Sengir, the Dark Baron"));
    g = act(tourSuivant(tourSuivant(tourSuivant(g))), "p1", { type: "nextStep", to: "main1" });
    g = lance(g, "Target player loses 15 life.", surJoueur("p2"));
    g = lance(g, "Target player loses 25 life.", surJoueur("p2"));
    expect(pv(g, "p1")).toBe(80);
  });
});

/** p1 attaque p2 avec ces créatures ; p2 bloque comme indiqué, et la pile se résout après chaque étape. */
function combat(g: GameState, attaquants: string[], blocs: [string, string][], r: Reponses = {}): GameState {
  g = structuredClone(g);
  for (const id of attaquants) delete g.cards[id]!.summoningSick;
  g = act(etape(g, "beginCombat", r), "p1", { type: "nextStep", to: "declareAttackers" });
  g = resous(act(g, "p1", { type: "declareAttackers", attackers: attaquants.map((cardId) => ({ cardId, defender: "p2" })) } as GameAction), r);
  if (blocs.length === 0) return g;
  g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
  return resous(act(g, "p2", { type: "declareBlockers", blocks: blocs.map(([cardId, attackerId]) => ({ cardId, attackerId })) } as GameAction), r);
}
const versFin = (g: GameState, r: Reponses = {}): GameState => etape(resous(act(g, "p1", { type: "nextStep", to: "main2" }), r), "end", r);

describe("Combat", () => {
  it("Meglonoth : le contrôleur de la créature bloquée reçoit les blessures", () => {
    let [g, id] = avec("Meglonoth", "p2");
    let a: string;
    [g, a] = pose(g, creature("Attaquant"));
    const force = Number(stats(g, id).split("/")[0]);
    g = combat(g, [a], [[id, a]]);
    expect([pv(g, "p1"), pv(g, "p2")]).toEqual([40 - force, 40]);
  });
  it("Shape Stealer : prend la force et l'endurance de l'autre créature", () => {
    let [g, id] = avec("Shape Stealer");
    let b: string;
    [g, b] = pose(g, creature("Bloqueur", { power: "5", toughness: "7" }), "p2");
    g = combat(g, [id], [[b, id]]);
    expect(stats(g, id)).toBe("5/7");
  });
  it("Mammoth Harness : l'autre créature gagne l'initiative, pas la créature enchantée", () => {
    let g = partie();
    let a: string, b: string, h: string;
    [g, a] = pose(g, creature("Porteur"));
    [g, b] = pose(g, creature("Bloqueur"), "p2");
    [g, h] = pose(g, vraie("Mammoth Harness"));
    g = combat(attache(g, h, a), [a], [[b, a]]);
    expect([aMot(g, b, "First strike"), aMot(g, a, "First strike")]).toEqual([true, false]);
  });
  it("Venomous Fangs : détruit l'autre créature", () => {
    let g = partie();
    let a: string, b: string, h: string;
    [g, a] = pose(g, creature("Porteur", { toughness: "9" }));
    [g, b] = pose(g, creature("Bloqueur", { toughness: "9" }), "p2");
    [g, h] = pose(g, vraie("Venomous Fangs"));
    g = versFin(combat(attache(g, h, a), [a], [[b, a]]));
    expect([zone(g, b), zone(g, a)]).toEqual(["graveyard", "battlefield"]);
  });
  it("Defiant Vanguard : en fin de combat, détruite avec ce qu'elle a bloqué", () => {
    let [g, id] = avec("Defiant Vanguard", "p2");
    let a: string, autre: string;
    [g, a] = pose(g, creature("Attaquant", { power: "0", toughness: "9" }));
    [g, autre] = pose(g, creature("Autre", { power: "0", toughness: "9" }));
    g = versFin(combat(g, [a, autre], [[id, a]]));
    expect([zone(g, id), zone(g, a), zone(g, autre)]).toEqual(["graveyard", "graveyard", "battlefield"]);
  });
  it("Neyith : une seule carte, même si deux créatures sont bloquées", () => {
    let [g] = avec("Neyith of the Dire Hunt");
    let a: string, b: string, c: string, d: string;
    [g, a] = pose(g, creature("A"));
    [g, b] = pose(g, creature("B"));
    [g, c] = pose(g, creature("C"), "p2");
    [g, d] = pose(g, creature("D"), "p2");
    const avant = main(g, "p1");
    g = combat(g, [a, b], [[c, a], [d, b]], { accepte: false, cible: () => surCarte(a) });
    expect(main(g, "p1") - avant).toBe(1);
  });
  it("Riders of the Mark : revient en main et laisse autant de jetons que son endurance", () => {
    let [g, id] = avec("Riders of the Mark");
    const n = Number(stats(g, id).split("/")[1]);
    g = versFin(combat(g, [id], []));
    expect(zone(g, id)).toBe("hand");
    expect(enJeu(g, "p1")).toHaveLength(n);
  });
  it("Kitt Kanto : engage deux créatures, renforce et incite une créature de ce joueur", () => {
    let [g] = avec("Kitt Kanto, Mayhem Diva");
    let a: string, b: string, c: string;
    [g, a] = pose(g, creature("A"));
    [g, b] = pose(g, creature("B"));
    [g, c] = pose(g, creature("C"), "p2");
    const non: Reponses = { accepte: false, cible: () => surCarte(a) };
    g = act(resous(tourSuivant(etape(g, "beginCombat", non)), non), "p2", { type: "nextStep", to: "main1" });
    g = structuredClone(g);
    for (const x of [a, b]) g.cards[x]!.tapped = false;
    g = etape(g, "beginCombat", { cible: () => surCarte(c), cartes: (o) => [a, b].filter((x) => o.includes(x)), choix: (_q, o) => o.find((x) => x.id === a)?.id ?? o.find((x) => x.id === b)?.id });
    expect([stats(g, c), aMot(g, c, "Trample")]).toEqual(["4/4", true]);
    expect(JSON.stringify([g.cards[c], g.goads ?? null])).toMatch(/goad/i);
    expect(g.players.p1!.zones.battlefield.filter((x) => g.cards[x]!.tapped)).toHaveLength(2);
  });
});

describe("Sagas, suspension, regard et autres", () => {
  const saga = (texte = "I — You gain 1 life.") => fakeCard("Récit", { typeLine: "Enchantment — Saga", oracleText: `(As this Saga enters and after your draw step, add a lore counter. Sacrifice after I.)\n${texte}`, manaCost: "{2}", manaValue: 2 });
  const lanceSaga = (g: GameState): GameState => {
    let s: string;
    [g, s] = pose(g, saga(), "p1", "hand");
    return resous(act(mana(g), "p1", { type: "castSpell", cardId: s, targets: [] } as GameAction));
  };
  it("Historian's Boon : le dernier chapitre se déclenche, un Ange arrive", () => {
    const g = lanceSaga(avec("Historian's Boon")[0]);
    expect(enJeu(g, "p1").filter((n) => n === "Angel")).toHaveLength(1);
    expect(enJeu(g, "p1").filter((n) => n === "Soldier")).toHaveLength(1);
  });
  it("Narci : au dernier chapitre résolu, X est la valeur de mana de la Saga", () => {
    const g = lanceSaga(avec("Narci, Fable Singer")[0]);
    expect([pv(g, "p2"), pv(g, "p1")]).toEqual([38, 43]);
  });
  it("Tom Bombadil : met en jeu la prochaine Saga, une fois par tour", () => {
    let [g] = avec("Tom Bombadil");
    g = dessus(g, "p1", [creature("Ours"), fakeCard("Autre récit", { typeLine: "Enchantment — Saga", oracleText: "(As this Saga enters and after your draw step, add a lore counter. Sacrifice after III.)\nI, II, III — You gain 1 life." })]);
    g = lanceSaga(g);
    expect(present(g, "Autre récit")).toBe(true);
  });
  it("Riftmarked Knight : le dernier marqueur de temps retiré en exil crée le Chevalier noir", () => {
    let g = partie();
    let id: string;
    [g, id] = pose(g, vraie("Riftmarked Knight"), "p1", "hand");
    g = act(mana(g), "p1", { type: "suspend", cardId: id } as GameAction);
    expect(g.cards[id]!.counters.time).toBe(3);
    g = structuredClone(g);
    g.cards[id]!.counters.time = 1;
    g = resous(tourSuivant(resous(tourSuivant(g))), { accepte: false });
    expect(enJeu(g, "p1").some((n) => /Knight/.test(n))).toBe(true);
  });
  it("Primordial Plasm : +2/+2 et plus aucune capacité, jusqu'à la fin du tour", () => {
    let [g, id] = avec("Invasion of Muraganda");
    let c: string;
    [g, c] = pose(g, creature("Oiseau", { oracleText: "Flying" }), "p2");
    g = structuredClone(g);
    delete g.replacementChoice;
    g.cards[id]!.faceIndex = 1;
    g = etape(g, "beginCombat", { cible: () => surCarte(c) });
    expect([stats(g, c), aMot(g, c, "Flying")]).toEqual(["4/4", false]);
    g = resous(tourSuivant(g));
    expect([stats(g, c), aMot(g, c, "Flying")]).toEqual(["2/2", true]);
  });
  it("Surrak : ton sort de créature sur la pile compte, celui d'un adversaire non", () => {
    let [g] = avec("Surrak, Elusive Hunter");
    let s: string, contre: string;
    [g, s] = pose(g, creature("Ours", { manaCost: "{1}", manaValue: 1 }), "p1", "hand");
    [g, contre] = pose(g, fakeCard("Contre", { typeLine: "Instant", oracleText: "Counter target spell.", manaCost: "{U}", manaValue: 1 }), "p2", "hand");
    g = act(mana(g), "p1", { type: "castSpell", cardId: s, targets: [] } as GameAction);
    const avant = main(g, "p1");
    g = act(g, "p1", { type: "passPriority" });
    g = resous(act(mana(g), "p2", { type: "castSpell", cardId: contre, targets: surCarte(s) } as GameAction));
    expect(main(g, "p1") - avant).toBe(1);
  });
  it("Elesh Norn : le contrôleur de la source perd 2 points de vie, ou paie {1}", () => {
    for (const paie of [true, false]) {
      let [g] = avec("Elesh Norn", "p2");
      g = lance(g, "Sort deals 1 damage to target player.", surJoueur("p2"), { choix: (_q, o) => o.find((x) => (paie ? /pay|oui/i : /refus|perd|non/i).test(x.label))?.id, accepte: paie });
      expect(pv(g, "p1")).toBe(paie ? 40 : 38);
    }
  });
  it("Mirko : un marqueur quand tu surveilles", () => {
    let [g, id] = avec("Mirko, Obsessive Theorist");
    g = lance(g, "Surveil 1.");
    expect(sur(g, id, "+1/+1")).toBe(1);
  });
  it("Curator of Sun's Creation : découvre une seconde fois, même valeur, une fois par tour", () => {
    let [g] = avec("Curator of Sun's Creation");
    g = dessus(g, "p1", ["Un", "Deux", "Trois"].map((n) => creature(n, { manaCost: "{2}", manaValue: 2 })));
    g = lance(g, "Discover 3.");
    expect([present(g, "Un"), present(g, "Deux"), present(g, "Trois")]).toEqual([true, true, false]);
  });
  it("Disciple of Deceit : cherche une carte de même valeur de mana", () => {
    let [g, id] = avec("Disciple of Deceit");
    let c: string;
    [g, c] = pose(g, creature("Jetée", { manaCost: "{6}{W}", manaValue: 7 }), "p1", "hand");
    g = dessus(g, "p1", [creature("Trouvée", { manaCost: "{7}", manaValue: 7 })]);
    g = structuredClone(g);
    g.cards[id]!.tapped = true;
    g = lance(g, "Untap target creature.", surCarte(id), { choix: prend("Jetée", "Trouvée", "Oui") });
    expect(zone(g, c)).toBe("graveyard");
    expect(g.players.p1!.zones.hand.map((x) => nomDe(g, x))).toContain("Trouvée");
  });
  it("Phyrexian Totem : ne sacrifie que s'il est une créature", () => {
    for (const anime of [true, false]) {
      let [g, id] = avec("Phyrexian Totem");
      for (const n of ["A", "B", "C"]) [g] = pose(g, terrain(n));
      if (anime) g = active(g, id, 0);
      if (anime) expect(stats(g, id)).toBe("5/5");
      g = anime ? lance(g, "Sort deals 2 damage to target creature.", surCarte(id), { cartes: (o) => o.slice(0, 2) }) : g;
      expect(enJeu(g, "p1")).toHaveLength(anime ? 2 : 4);
    }
  });
});
