// Couleurs et types de terrain, lot 1 : comportement en jeu des cas délicats (textes Oracle exacts : test/lots/couleurs-1.json).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { colorsOf, creatureStats, hasKeyword, protectionColors, blockRestriction, canBlock } from "../src/combat.js";
import { duplicateTargetError, parseSpellEffects, type Target } from "../src/effects.js";
import { parsePermanentAbilities } from "../src/triggers.js";
import { characteristics, remplacerMot } from "../src/layers.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import lot from "./lots/couleurs-1.json" with { type: "json" };

const vraie = (nom: string): CardData => {
  const c = (lot as unknown as { cartes: { carte: CardData }[] }).cartes.find((x) => x.carte.name.split(" // ")[0] === nom);
  if (!c) throw new Error(`Carte absente : ${nom}`);
  return c.carte;
};
const essaie = (g: GameState, joueur: string, action: GameAction) => applyAction(g, { actorId: joueur, action });
const act = (g: GameState, joueur: string, action: GameAction): GameState => {
  const r = essaie(g, joueur, action);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const creature = (nom: string, colors: string[] = [], plus: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "", colors, ...plus });
const terrain = (nom: string, typeLine = "Land", oracleText = "") => fakeCard(nom, { typeLine, oracleText, manaCost: "", manaValue: 0, colors: [] });
const foret = () => terrain("Forest", "Basic Land — Forest");

/** Une carte (la première de la main) prend les données voulues, puis va dans la zone voulue, sans mal d'invocation. */
function pose(g: GameState, carte: CardData, joueur = "p1", ou: "battlefield" | "hand" = "battlefield"): [GameState, string] {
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
type Reponses = { choix?: (question: string, options: { id: string; label: string }[], joueur: string) => string | undefined; vues?: string[]; cible?: Target[] };
/** Résout la pile, en répondant à chaque question. */
function resous(g: GameState, r: Reponses = {}): GameState {
  for (let i = 0; i < 200; i++) {
    g = keepTriggerOrder(g);
    if (g.replacementChoice) {
      const q = g.replacementChoice;
      r.vues?.push(`${q.playerId} ${q.options.map((o) => o.label).join("|")}`);
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: r.choix?.(q.what, q.options, q.playerId) ?? q.recommended });
      continue;
    }
    const pile = g.stack.map((id) => g.cards[id]!);
    const cibles = pile.find((c) => c.ability?.needsTargets);
    if (cibles) {
      g = act(g, cibles.controllerId, { type: "chooseTargets", cardId: cibles.instanceId, targets: r.cible ?? [] });
      continue;
    }
    const attente = pile.find((c) => c.ability?.awaitingDecision);
    if (attente) {
      g = act(g, attente.controllerId, { type: "decideOptional", cardId: attente.instanceId, accept: true });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  throw new Error("la pile ne se vide pas");
}
const partie = (n = 2): GameState => {
  const g = structuredClone(act(newTestGame(n, 7), "p1", { type: "nextStep", to: "main1" }));
  for (const p of Object.values(g.players)) p.manaPool = { ...p.manaPool, W: 9, U: 9, B: 9, R: 9, G: 9, C: 9 };
  return g;
};
const surCarte = (...ids: string[]): Target[] => ids.map((id) => ({ kind: "card", id }));
/** Lance une carte de la main de p1 sans payer (réserve pleine) et résout. */
function lance(g: GameState, nom: string, targets: Target[], r: Reponses = {}, plus: object = {}): GameState {
  let id;
  [g, id] = pose(g, vraie(nom), "p1", "hand");
  return resous(act(g, "p1", { type: "castSpell", cardId: id, targets, ...plus } as GameAction), r);
}
const couleurs = (g: GameState, id: string) => [...colorsOf(g, g.cards[id]!)].sort().join("");
const types = (g: GameState, id: string) => characteristics(g, g.cards[id]!);
const stats = (g: GameState, id: string) => { const s = creatureStats(g, g.cards[id]!); return `${s.power}/${s.toughness}`; };
const finDuTour = (g: GameState): GameState => resous(endTurn(g, "p1"));
const prend = (id: string) => (_q: string, o: { id: string }[]) => o.find((x) => x.id === id)?.id;

describe("changer la couleur", () => {
  it("Aphotic Wisps : devient noire (seulement) et gagne la peur jusqu'à la fin du tour", () => {
    let [g, ours] = pose(partie(), creature("Ours", ["G"]));
    g = lance(g, "Aphotic Wisps", surCarte(ours));
    expect([couleurs(g, ours), hasKeyword(g, g.cards[ours]!, "Fear")]).toEqual(["B", true]);
  });
  it("Chaoslace sur un sort de créature : le permanent reste rouge (400.7a)", () => {
    let [g, id] = pose(partie(), creature("Ours", ["G"], { manaCost: "{G}" }), "p1", "hand");
    g = act(g, "p1", { type: "castSpell", cardId: id } as GameAction);
    let lace;
    [g, lace] = pose({ ...g }, vraie("Chaoslace"), "p1", "hand");
    g = structuredClone(g);
    g.stack = [id];
    g = act(g, "p1", { type: "castSpell", cardId: lace, targets: surCarte(id) } as GameAction);
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    expect([g.cards[id]!.zone, couleurs(g, id)]).toEqual(["stack", "R"]);
    g = resous(g);
    expect([g.cards[id]!.zone, couleurs(g, id)]).toEqual(["battlefield", "R"]);
  });
  it("Heaven's Gate exige au moins une cible (« one or more », 601.2c)", () => {
    let [g, a] = pose(partie(), creature("A", ["G"]));
    let b;
    [g, b] = pose(g, creature("B", ["R"]));
    const [h, id] = pose(g, vraie("Heaven's Gate"), "p1", "hand");
    expect(essaie(h, "p1", { type: "castSpell", cardId: id, targets: [] } as GameAction).ok).toBe(false);
    g = lance(g, "Heaven's Gate", surCarte(a, b));
    expect([couleurs(g, a), couleurs(g, b)]).toEqual(["W", "W"]);
  });
  it("Sway of Illusion : une seule couleur choisie pour toutes les cibles, zéro cible permise", () => {
    let [g, a] = pose(partie(), creature("A", ["G"]));
    let b;
    [g, b] = pose(g, creature("B", ["R"]));
    const vues: string[] = [];
    g = lance(g, "Sway of Illusion", surCarte(a, b), { vues, choix: prend("U") });
    expect([couleurs(g, a), couleurs(g, b), vues.length]).toEqual(["U", "U", 1]);
    expect(() => lance(g, "Sway of Illusion", [])).not.toThrow();
  });
  it("Darkest Hour, Thran Lens et Leyline of the Guildpact : la plus récente l'emporte (613.7)", () => {
    let [g, a] = pose(partie(), creature("A", ["G"]));
    [g] = pose(g, vraie("Darkest Hour"));
    expect(couleurs(g, a)).toBe("B");
    [g] = pose(g, vraie("Thran Lens"));
    expect(couleurs(g, a)).toBe("");
    [g] = pose(g, vraie("Leyline of the Guildpact"));
    expect(couleurs(g, a)).toBe("BGRUW");
  });
  it("Shifting Sky : la couleur choisie en arrivant, pas pour les terrains", () => {
    let [g, a] = pose(partie(), creature("A", ["G"]));
    let t, ciel;
    [g, t] = pose(g, foret());
    [g, ciel] = pose(g, vraie("Shifting Sky"));
    g = structuredClone(g);
    g.cards[ciel]!.chosenType = "R";
    expect([couleurs(g, a), couleurs(g, ciel), couleurs(g, t)]).toEqual(["R", "R", ""]);
  });
  it("Neurok Transmuter : la créature-artefact devient bleue et n'est plus un artefact", () => {
    let [g, golem] = pose(partie(), creature("Golem", [], { typeLine: "Artifact Creature — Golem" }));
    let source;
    [g, source] = pose(g, vraie("Neurok Transmuter"));
    g = resous(act(g, "p1", { type: "activateAbility", cardId: source, index: 1, targets: surCarte(golem) } as GameAction));
    expect([couleurs(g, golem), types(g, golem).types]).toEqual(["U", ["Creature"]]);
  });
});

describe("types de terrain", () => {
  it("Tidal Warrior : le terrain devient une Île, perd ses capacités et ses autres types de terrain (305.7)", () => {
    let [g, source] = pose(partie(), vraie("Tidal Warrior"));
    let t;
    [g, t] = pose(g, terrain("Désert", "Land — Desert", "{T}: Add {C}."), "p2");
    g = resous(act(g, "p1", { type: "activateAbility", cardId: source, index: 0, targets: surCarte(t) } as GameAction));
    expect([types(g, t).subtypes, types(g, t).noPrinted]).toEqual([["Island"], true]);
  });
  it("Phantasmal Terrain : le terrain enchanté est du type choisi", () => {
    let [g, t] = pose(partie(), foret());
    let aura;
    [g, aura] = pose(g, vraie("Phantasmal Terrain"), "p1", "hand");
    g = resous(act(g, "p1", { type: "castSpell", cardId: aura, targets: surCarte(t), chosenType: "Swamp" } as GameAction));
    expect([g.cards[aura]!.attachedTo, types(g, t).subtypes]).toEqual([t, ["Swamp"]]);
  });
  it("Ambush Commander et Kormus Bell : des créatures qui restent des terrains, de la couleur dite", () => {
    let [g, f] = pose(partie(), foret());
    let m;
    [g, m] = pose(g, terrain("Marais", "Basic Land — Swamp"), "p2");
    [g] = pose(g, vraie("Ambush Commander"));
    [g] = pose(g, vraie("Kormus Bell"));
    expect([stats(g, f), couleurs(g, f), types(g, f).types.sort(), types(g, f).subtypes.sort()]).toEqual(["1/1", "G", ["Creature", "Land"], ["Elf", "Forest"]]);
    expect([stats(g, m), couleurs(g, m)]).toEqual(["1/1", "B"]);
  });
  it("Energybending : les cinq types de base en plus, le terrain garde ses capacités", () => {
    let [g, t] = pose(partie(), terrain("Désert", "Land — Desert", "{T}: Add {C}."));
    g = lance(g, "Energybending", []);
    expect([types(g, t).subtypes.length, types(g, t).noPrinted]).toEqual([6, false]);
  });
  it("Planar Nexus : tous les types qui ne sont pas de base ; Melting : plus rien d'enneigé", () => {
    let [g, n] = pose(partie(), vraie("Planar Nexus"));
    let s;
    [g, s] = pose(g, terrain("Forêt enneigée", "Basic Snow Land — Forest"));
    expect(types(g, n).subtypes).toEqual(expect.arrayContaining(["Gate", "Locus", "Urza's", "Town"]));
    expect(types(g, n).subtypes).not.toContain("Forest");
    [g] = pose(g, vraie("Melting"));
    expect(types(g, s).supertypes).toEqual(["Basic"]);
  });
  it("Akoum Hellkite : 2 blessures seulement si le terrain est une Montagne", () => {
    const joue = (ligne: string) => {
      let [g] = pose(partie(), vraie("Akoum Hellkite"));
      let t;
      [g, t] = pose(g, terrain("Terrain", ligne), "p1", "hand");
      const avant = g.players.p2!.life;
      g = resous(act(g, "p1", { type: "playLand", cardId: t } as GameAction), { cible: [{ kind: "player", id: "p2" }] });
      return avant - g.players.p2!.life;
    };
    expect([joue("Basic Land — Forest"), joue("Basic Land — Mountain")]).toEqual([1, 2]);
  });
  it("traversées : « snow swampwalk » veut un Marais enneigé, « nonbasic landwalk » un terrain non de base", () => {
    let [g, zombie] = pose(partie(), vraie("Legions of Lim-Dûl"));
    let dryade, bloqueur;
    [g, dryade] = pose(g, vraie("Dryad Sophisticate"));
    [g, bloqueur] = pose(g, creature("Mur"), "p2");
    const libre = (h: GameState, a: string) => blockRestriction(h, h.cards[bloqueur]!, h.cards[a]!) !== null;
    [g] = pose(g, terrain("Marais", "Basic Land — Swamp"), "p2");
    expect([libre(g, zombie), libre(g, dryade)]).toEqual([false, false]);
    [g] = pose(g, terrain("Marais enneigé", "Basic Snow Land — Swamp"), "p2");
    expect([libre(g, zombie), libre(g, dryade)]).toEqual([true, false]);
    [g] = pose(g, terrain("Tour"), "p2");
    expect(libre(g, dryade)).toBe(true);
  });
});

describe("protections et couleur choisie", () => {
  it("Razor Barrier propose les artefacts en plus des couleurs", () => {
    let [g, a] = pose(partie(), creature("A", ["G"]));
    const vues: string[] = [];
    g = lance(g, "Razor Barrier", surCarte(a), { vues, choix: prend("artifacts") });
    expect(vues[0]!.split("|")).toHaveLength(6);
    expect(types(g, a).keywords).toContain("protection from artifacts");
  });
  it("Wishmonger : le contrôleur de la créature visée choisit", () => {
    let [g, source] = pose(partie(), vraie("Wishmonger"));
    let b;
    [g, b] = pose(g, creature("B", ["R"]), "p2");
    const vues: string[] = [];
    g = resous(act(g, "p1", { type: "activateAbility", cardId: source, index: 0, targets: surCarte(b) } as GameAction), { vues, choix: prend("green") });
    expect(vues[0]).toMatch(/^p2 /);
    expect(protectionColors(g, g.cards[b]!)).toEqual(["G"]);
  });
  it("Samite Elder : protection contre chacune des couleurs du permanent visé", () => {
    let [g, source] = pose(partie(), vraie("Samite Elder"));
    let b;
    [g, b] = pose(g, creature("B", ["R", "G"]));
    g = resous(act(g, "p1", { type: "activateAbility", cardId: source, index: 0, targets: surCarte(b) } as GameAction));
    expect(protectionColors(g, g.cards[source]!).sort()).toEqual(["G", "R"]);
  });
  it("Floating Shield sacrifié : la couleur choisie en arrivant vaut encore (608.2h)", () => {
    let [g, a] = pose(partie(), creature("A", ["G"]));
    let aura;
    [g, aura] = pose(g, vraie("Floating Shield"));
    g = structuredClone(g);
    g.cards[aura]!.attachedTo = a;
    g.cards[aura]!.chosenType = "R";
    expect(protectionColors(g, g.cards[a]!)).toEqual(["R"]);
    g = resous(act(g, "p1", { type: "activateAbility", cardId: aura, index: 0, targets: surCarte(a) } as GameAction));
    expect([g.cards[aura]!.zone, protectionColors(g, g.cards[a]!)]).toEqual(["graveyard", ["R"]]);
  });
  it("Earnest Fellowship suit la couleur actuelle", () => {
    let [g, a] = pose(partie(), creature("A", ["G"]));
    [g] = pose(g, vraie("Earnest Fellowship"));
    expect(protectionColors(g, g.cards[a]!)).toEqual(["G"]);
    [g] = pose(g, vraie("Darkest Hour"));
    expect(protectionColors(g, g.cards[a]!)).toEqual(["B"]);
  });
  it("Mondo Gecko : la même couleur pour lui et pour sa défense talismanique", () => {
    let [g, id] = pose(partie(), vraie("Mondo Gecko"));
    const jetee = g.players.p1!.zones.hand[0]!;
    g = resous(act(g, "p1", { type: "activateAbility", cardId: id, index: 0, discard: [jetee] } as GameAction), { choix: prend("B") });
    expect([couleurs(g, id), types(g, id).keywords]).toEqual(["B", ["hexproof from black"]]);
  });
  it("Wash Out : renvoie tous les permanents de la couleur choisie à la résolution", () => {
    let [g, a] = pose(partie(), creature("A", ["G"]));
    let b, c;
    [g, b] = pose(g, creature("B", ["G", "W"]), "p2");
    [g, c] = pose(g, creature("C", ["R"]), "p2");
    g = lance(g, "Wash Out", [], { choix: prend("G") });
    expect([a, b, c].map((x) => g.cards[x]?.zone === "battlefield")).toEqual([false, false, true]);
    expect(g.players.p2!.zones.hand.some((x) => g.cardData[g.cards[x]!.cardId]!.name === "B")).toBe(true);
  });
  it("Gauntlet of Power : +1/+1 aux créatures de la couleur choisie", () => {
    let [g, a] = pose(partie(), creature("A", ["G"]));
    let b, gant;
    [g, b] = pose(g, creature("B", ["R"]));
    [g, gant] = pose(g, vraie("Gauntlet of Power"));
    g = structuredClone(g);
    g.cards[gant]!.chosenType = "G";
    expect([stats(g, a), stats(g, b)]).toEqual(["3/3", "2/2"]);
  });
});

describe("Radiance et conditions de couleur", () => {
  it("Cleansing Beam : la cible et les autres créatures qui partagent une couleur ; une cible incolore est seule", () => {
    const joue = (cible: string[]) => {
      let [g, a] = pose(partie(), creature("A", cible));
      let b, c, d;
      [g, b] = pose(g, creature("B", ["G", "R"]), "p2");
      [g, c] = pose(g, creature("C", ["U"]), "p2");
      [g, d] = pose(g, creature("D"), "p2");
      g = lance(g, "Cleansing Beam", surCarte(a));
      return [a, b, c, d].map((x) => g.cards[x]!.zone === "graveyard");
    };
    expect(joue(["G"])).toEqual([true, true, false, false]);
    expect(joue([])).toEqual([true, false, false, false]);
  });
  it("Incite Hysteria : toutes celles-là ne peuvent pas bloquer", () => {
    let [g, a] = pose(partie(), creature("A", ["G"]), "p2");
    let b, c, attaquant;
    [g, b] = pose(g, creature("B", ["G"]), "p2");
    [g, c] = pose(g, creature("C", ["U"]), "p2");
    [g, attaquant] = pose(g, creature("D"));
    g = lance(g, "Incite Hysteria", surCarte(a));
    expect([a, b, c].map((x) => canBlock(g, g.cards[x]!, g.cards[attaquant]!))).toEqual([false, false, true]);
  });
  it("Burning Hands : 6 blessures à la place de 2 si elle est verte", () => {
    const joue = (col: string) => {
      let [g, a] = pose(partie(), creature("A", [col], { toughness: "9" }), "p2");
      g = lance(g, "Burning Hands", surCarte(a));
      return g.cards[a]!.damage;
    };
    expect([joue("G"), joue("R")]).toEqual([6, 2]);
  });
  it("Consign to Dream : sur la bibliothèque à la place de la main si elle est rouge ou verte", () => {
    const joue = (col: string) => {
      let [g, a] = pose(partie(), creature("A", [col]), "p2");
      g = lance(g, "Consign to Dream", surCarte(a));
      // Un objet qui part dans une zone cachée change d'identifiant (400.7) : on cherche la carte.
      const dans = (zone: "library" | "hand") => g.players.p2!.zones[zone].findIndex((id) => g.cardData[g.cards[id]!.cardId]!.name === "A");
      return [dans("library"), dans("hand") >= 0];
    };
    expect([joue("R"), joue("U")]).toEqual([[0, false], [-1, true]]);
  });
});

describe("changer un mot du texte (612)", () => {
  it("remplacerMot : pluriels, « nonblack », « swampwalk », casse", () => {
    expect(remplacerMot("Destroy target nonblack creature.", "black", "red")).toBe("Destroy target nonred creature.");
    expect(remplacerMot("Swampwalk. Swamps you control", "Swamp", "Plains")).toBe("Plainswalk. Plains you control");
    expect(remplacerMot("plainswalk, a Plains", "Plains", "Island")).toBe("islandwalk, a Island");
  });
  it("Mind Bend : « Protection from black » devient « Protection from red », sans durée", () => {
    let [g, a] = pose(partie(), creature("Chevalier", ["W"], { oracleText: "Protection from black", keywords: ["Protection"] }));
    const vues: string[] = [];
    g = lance(g, "Mind Bend", surCarte(a), { vues, choix: (_q, o) => (o.some((x) => x.id === "black") ? "black" : "red") });
    expect(vues).toHaveLength(2);
    expect(protectionColors(g, g.cards[a]!)).toEqual(["R"]);
    g = finDuTour(g);
    expect(protectionColors(g, g.cards[a]!)).toEqual(["R"]);
  });
  it("Trait Doctoring : une Forêt devient un Marais jusqu'à la fin du tour", () => {
    let [g, f] = pose(partie(), foret());
    g = lance(g, "Trait Doctoring", surCarte(f), { choix: (_q, o) => (o.some((x) => x.id === "Forest") ? "Forest" : "Swamp") });
    expect(types(g, f).subtypes).toEqual(["Swamp"]);
    g = finDuTour(g);
    expect(types(g, f).subtypes).toEqual(["Forest"]);
  });
});

describe("correctifs trouvés en route", () => {
  it("« untap two target lands » : deux terrains différents (115.3)", () => {
    let [g, a] = pose(partie(), foret());
    let b;
    [g, b] = pose(g, foret());
    const lu = parseSpellEffects("Untap two target lands.", "Essai").targets;
    expect(duplicateTargetError(lu, surCarte(a, a))).not.toBeNull();
    expect(duplicateTargetError(lu, surCarte(a, b))).toBeNull();
  });
  it("Hedge-Mage : la condition « if you control two or more Swamps » est lue", () => {
    const lu = parsePermanentAbilities("When this creature enters, if you control two or more Swamps, you may have target player discard a card.", "Mage", "Creature — Hag");
    expect(lu.unknown).toEqual([]);
    expect(JSON.stringify(lu.triggers)).toMatch(/"subtype":"Swamp"/);
  });
});
