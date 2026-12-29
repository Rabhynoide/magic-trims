import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, CardInstance, GameState, ReplacementOption } from "../src/types.js";
import { applyAction, type GameAction } from "./preparation.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { parsePermanentAbilities } from "../src/triggers.js";
import lot1 from "./lots/a-moins-que-1.json" with { type: "json" };
import lot2 from "./lots/a-moins-que-2.json" with { type: "json" };

// Effets « … unless … » (118.12a) : qui paie, quand, et ce qui arrive sinon ; sur les textes Oracle exacts du lot.

const essai = (g: GameState, actorId: string, action: GameAction) => applyAction(g, { actorId, action });
function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = essai(g, actorId, action);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function vraie(name: string): CardData {
  const c = [...lot1.cartes, ...lot2.cartes].map((x) => (x as unknown as { carte: CardData }).carte).find((x) => x.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return c;
}
const ours = (name = "Ours", extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "2", toughness: "2", ...extra });
const terrain = (name: string) => fakeCard(name, { typeLine: `Basic Land — ${name}`, manaCost: "", manaValue: 0 });
const carte = (id: string) => ({ kind: "card" as const, id });
const joueur = (id: string) => ({ kind: "player" as const, id });

function enMain(g: GameState, p: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[p]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}
function pose(g: GameState, p: string, card: CardData, to: "battlefield" | "graveyard" = "battlefield"): [GameState, string] {
  let id: string;
  [g, id] = enMain(g, p, card);
  g = act(g, p, { type: "moveCard", cardId: id, to, force: true });
  if (to === "battlefield") {
    delete g.cards[id]!.summoningSick;
    g.cards[id]!.enteredTurn = -1;
  }
  return [g, id];
}
function mana(g: GameState, p: string, pool: string): GameState {
  for (const m of pool) g = act(g, p, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
const debut = (n = 2) => act(newTestGame(n), "p1", { type: "nextStep", to: "main1" });
const zone = (g: GameState, id: string) => g.cards[id]?.zone;

type Vue = { qui: string; quoi: string; options: string[] };
/** Résout la pile ; `choix` répond aux questions (« recommandé » par défaut), `vues` les note. */
function resoudre(g: GameState, choix: (quoi: string, options: ReplacementOption[], qui: string) => string | undefined = () => undefined, vues: Vue[] = [], cibles: (c: CardInstance) => { kind: "card" | "player"; id: string }[] = () => []): GameState {
  for (let i = 0; i < 100; i++) {
    const q = g.replacementChoice;
    if (q) {
      vues.push({ qui: q.playerId, quoi: q.what, options: q.options.map((o) => o.label) });
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: choix(q.what, q.options, q.playerId) ?? q.recommended });
      continue;
    }
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    const pile = g.stack.map((id) => g.cards[id]!);
    const vise = pile.find((c) => c.ability?.needsTargets);
    if (vise) {
      g = act(g, vise.controllerId, { type: "chooseTargets", cardId: vise.instanceId, targets: cibles(vise) });
      continue;
    }
    // « You may pay {X} » : X vaut 2.
    const decide = pile.find((c) => c.ability?.awaitingDecision);
    if (decide) {
      g = act(g, decide.ability!.decider ?? decide.controllerId, { type: "decideOptional", cardId: decide.instanceId, accept: true, x: 2 });
      continue;
    }
    const main = pile.find((c) => c.cardChoice);
    if (main) {
      const c = main.cardChoice!;
      const qui = c.playerId ?? main.controllerId;
      vues.push({ qui, quoi: c.label, options: c.options });
      const prendre = essai(g, qui, { type: "chooseCards", cardId: main.instanceId, cardIds: c.options.slice(0, c.max) });
      // Un paiement au-dessus de ses moyens est refusé : on ne paie pas.
      g = prendre.ok ? prendre.state : act(g, qui, { type: "chooseCards", cardId: main.instanceId, cardIds: [] });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  throw new Error("La pile ne se vide pas");
}
const lancer = (g: GameState, p: string, id: string, extra: object = {}) => act(g, p, { type: "castSpell", cardId: id, ...extra } as GameAction);
/** Va à l'étape demandée du tour du joueur actif, sans résoudre ce qui s'y déclenche. */
const etape = (g: GameState, to: string) => act(g, g.turn.activePlayerId, { type: "nextStep", to } as GameAction);

describe("payer pour empêcher l'effet (118.12a)", () => {
  it("Thirst for Discovery : la question vient après la pioche ; un terrain de base défaussé, ou deux cartes", () => {
    let [g, soif] = enMain(debut(), "p1", vraie("Thirst for Discovery"));
    let ile: string;
    [g, ile] = enMain(g, "p1", terrain("Island"), 1);
    g = lancer(mana(g, "p1", "UUUCC"), "p1", soif);
    const avant = g.players.p1!.zones.hand.length;
    const oui = resoudre(g, (_, o) => (o.some((x) => x.id === "yes") ? "yes" : undefined));
    expect(oui.players.p1!.zones.hand.length).toBe(avant + 3 - 1);
    expect(zone(oui, ile)).toBe("graveyard");
    const non = resoudre(g, (_, o) => (o.some((x) => x.id === "no") ? "no" : undefined));
    expect(non.players.p1!.zones.hand.length).toBe(avant + 3 - 2);
  });
  it("Steamcore Scholar : une créature sans le vol ne suffit pas", () => {
    let [g, savant] = enMain(debut(), "p1", vraie("Steamcore Scholar"));
    [g] = enMain(g, "p1", ours("Marcheur"), 1);
    [g] = enMain(g, "p1", ours("Oiseau", { oracleText: "Flying" }), 2);
    const vues: Vue[] = [];
    g = resoudre(lancer(mana(g, "p1", "UUWWRRCC"), "p1", savant), undefined, vues);
    const q = vues.find((v) => /payer/i.test(v.quoi))!;
    expect(q).toBeDefined();
    expect(g.players.p1!.zones.graveyard.map((id) => g.cardData[g.cards[id]!.cardId]!.name)).toEqual(["Oiseau"]);
  });
  it("Thrull Wizard : deux façons de payer, au choix du contrôleur du sort ; sinon le sort est contré", () => {
    let [g, sorcier] = pose(debut(), "p1", vraie("Thrull Wizard"));
    let sort: string;
    [g, sort] = enMain(g, "p1", ours("Noir", { colors: ["B"], manaCost: "{B}" }));
    g = lancer(mana(g, "p1", "BBCCC"), "p1", sort);
    g = mana(g, "p1", "BC");
    g = act(g, "p1", { type: "activateAbility", cardId: sorcier, index: 0, targets: [carte(sort)] } as GameAction);
    const vues: Vue[] = [];
    const paye = resoudre(g, undefined, vues);
    expect(vues[0]).toMatchObject({ qui: "p1", options: ["Payer {B}", "Payer {3}", "Ne pas payer"] });
    expect(zone(paye, sort)).toBe("battlefield");
    expect(zone(resoudre(g, () => "no"), sort)).toBe("graveyard");
  });
  it("Rhystic Tutor : chaque joueur à son tour peut payer ; le premier qui paie arrête la recherche", () => {
    let [g, tuteur] = enMain(debut(3), "p1", vraie("Rhystic Tutor"));
    g = lancer(mana(g, "p1", "BBCC"), "p1", tuteur);
    g = mana(g, "p3", "CC");
    const bibliotheque = g.players.p1!.zones.library.length;
    const vues: Vue[] = [];
    g = resoudre(g, undefined, vues);
    expect(vues.filter((v) => /payer/.test(v.quoi)).map((v) => v.qui)).toEqual(["p3"]);
    expect(g.players.p3!.manaPool.C).toBe(0);
    expect(g.players.p1!.zones.library).toHaveLength(bibliotheque);
  });
  it("Rishadan Cutpurse : chaque adversaire décide pour lui, puis les sacrifices ont lieu", () => {
    let g = debut(3);
    let a: string, b: string, coupe: string;
    [g, a] = pose(g, "p2", ours("Ours 2"));
    [g, b] = pose(g, "p3", ours("Ours 3"));
    [g, coupe] = enMain(g, "p1", vraie("Rishadan Cutpurse"));
    g = lancer(mana(g, "p1", "UUUCC"), "p1", coupe);
    g = mana(g, "p2", "C");
    g = resoudre(g, (q) => (/payer/.test(q) ? "yes" : undefined));
    expect([zone(g, a), zone(g, b)]).toEqual(["battlefield", "graveyard"]);
  });
  it("Torment of Venom : la créature visée ne peut pas être « another » permanent sacrifié", () => {
    let g = debut();
    let cible: string, tourment: string;
    [g, cible] = pose(g, "p2", ours("Gros", { power: "5", toughness: "5" }));
    g = structuredClone(g);
    for (const id of g.players.p2!.zones.hand.splice(0)) { g.players.p2!.zones.library.push(id); g.cards[id]!.zone = "library"; }
    [g, tourment] = enMain(g, "p1", vraie("Torment of Venom"));
    g = lancer(mana(g, "p1", "BBCC"), "p1", tourment, { targets: [carte(cible)] });
    const vie = g.players.p2!.life;
    const vues: Vue[] = [];
    g = resoudre(g, () => "yes", vues);
    expect(vues).toEqual([]);
    expect(g.players.p2!.life).toBe(vie - 3);
    expect(zone(g, cible)).toBe("battlefield");
  });
  it("Lofty Denial : {4} au lieu de {1} avec une créature volante", () => {
    for (const vol of [false, true]) {
      let g = debut();
      let sort: string, refus: string;
      [g] = pose(g, "p2", ours("Bête", vol ? { oracleText: "Flying", keywords: ["Flying"] } : {}));
      [g, sort] = enMain(g, "p1", ours("Sort"));
      [g, refus] = enMain(g, "p2", vraie("Lofty Denial"));
      g = lancer(mana(g, "p1", "GGCC"), "p1", sort);
      g = act(g, "p1", { type: "passPriority" });
      g = lancer(mana(g, "p2", "UC"), "p2", refus, { targets: [carte(sort)] });
      // p1 garde {C}{C} : assez pour {1}, pas pour {4}.
      const vues: Vue[] = [];
      g = resoudre(g, undefined, vues);
      expect(vues.map((v) => /\{\d\}/.exec(v.quoi)?.[0])).toEqual([vol ? "{4}" : "{1}"]);
      expect(zone(g, sort)).toBe(vol ? "graveyard" : "battlefield");
    }
  });
  it("Soul Tithe : c'est le permanent enchanté qui est sacrifié, faute de payer sa valeur de mana", () => {
    let g = debut();
    let bete: string, dime: string;
    [g, bete] = pose(g, "p1", ours("Bête", { manaValue: 3 }));
    [g, dime] = pose(g, "p2", vraie("Soul Tithe"));
    g = act(g, "p2", { type: "attach", cardId: dime, targetId: bete } as GameAction);
    g = act(g, "p1", { type: "passTurn" });
    g = resoudre(g);
    g = act(g, "p2", { type: "passTurn" });
    g = resoudre(g);
    expect(g.turn.activePlayerId).toBe("p1");
    expect(zone(g, bete)).toBe("graveyard");
  });
  it("Frontline Medic : ne vise qu'un sort dont le coût de mana contient {X}", () => {
    let g = debut();
    let medic: string, x: string, sans: string;
    [g, medic] = pose(g, "p1", vraie("Frontline Medic"));
    [g, x] = enMain(g, "p1", fakeCard("Boule", { typeLine: "Instant", manaCost: "{X}{R}", oracleText: "Draw a card." }));
    [g, sans] = enMain(g, "p1", fakeCard("Trait", { typeLine: "Instant", manaCost: "{R}", oracleText: "Draw a card." }), 1);
    g = lancer(mana(g, "p1", "RRC"), "p1", x, { x: 1, xValue: 1 });
    g = lancer(g, "p1", sans);
    expect(essai(g, "p1", { type: "activateAbility", cardId: medic, index: 0, targets: [carte(sans)] } as GameAction).ok).toBe(false);
    g = resoudre(act(g, "p1", { type: "activateAbility", cardId: medic, index: 0, targets: [carte(x)] } as GameAction));
    expect(zone(g, x)).toBe("graveyard");
  });
  it("Cleansing : chaque terrain, un joueur peut payer 1 PV pour le garder", () => {
    let g = debut();
    let mien: string, sien: string, purge: string;
    [g, mien] = pose(g, "p1", terrain("Plains"));
    [g, sien] = pose(g, "p2", terrain("Island"));
    [g, purge] = enMain(g, "p1", vraie("Cleansing"));
    const vie = g.players.p1!.life;
    g = lancer(mana(g, "p1", "WWWWCC"), "p1", purge);
    g = resoudre(g, (q, _, qui) => (/payer/.test(q) ? (qui === "p1" && q.includes("Plains") ? "yes" : "no") : undefined));
    expect([zone(g, mien), zone(g, sien)]).toEqual(["battlefield", "graveyard"]);
    expect(g.players.p1!.life).toBe(vie - 1);
  });
  it("Wormfang Drake : la créature exilée revient quand il part", () => {
    let g = debut();
    let bete: string, drake: string;
    [g, bete] = pose(g, "p1", ours());
    [g, drake] = enMain(g, "p1", vraie("Wormfang Drake"));
    g = resoudre(lancer(mana(g, "p1", "UUUCC"), "p1", drake), (_, o) => (o.some((x) => x.id === "yes") ? "yes" : undefined));
    expect([zone(g, bete), zone(g, drake)]).toEqual(["exile", "battlefield"]);
    g = resoudre(act(g, "p1", { type: "moveCard", cardId: drake, to: "graveyard", force: true }));
    expect(zone(g, bete)).toBe("battlefield");
  });
  it("Whirlwind Denial : chaque sort et capacité adverse, contré à moins de payer {4}", () => {
    let g = debut();
    let un: string, deux: string, deni: string;
    const eph = (n: string) => fakeCard(n, { typeLine: "Instant", manaCost: "{R}", oracleText: "You gain 1 life." });
    [g, un] = enMain(g, "p1", eph("Un"));
    [g, deux] = enMain(g, "p1", eph("Deux"), 1);
    [g, deni] = enMain(g, "p2", vraie("Whirlwind Denial"));
    g = lancer(mana(g, "p1", "RRCCCC"), "p1", un);
    g = lancer(g, "p1", deux);
    const vie = g.players.p1!.life;
    g = act(g, "p1", { type: "passPriority" });
    g = lancer(mana(g, "p2", "UCC"), "p2", deni);
    const vues: Vue[] = [];
    g = resoudre(g, () => "yes", vues);
    // Assez de mana pour un seul des deux.
    expect(vues).toHaveLength(1);
    expect(g.players.p1!.life).toBe(vie + 1);
  });
});

describe("à moins que la condition soit vraie", () => {
  it("Furnace Punisher : la condition porte sur le joueur dont c'est l'entretien", () => {
    let g = debut();
    [g] = pose(g, "p1", vraie("Furnace Punisher"));
    [g] = pose(g, "p2", terrain("Plains"));
    [g] = pose(g, "p2", terrain("Island"));
    const vie = [g.players.p1!.life, g.players.p2!.life];
    g = resoudre(act(g, "p1", { type: "passTurn" }));
    expect(g.players.p2!.life).toBe(vie[1]);
    g = resoudre(act(g, "p2", { type: "passTurn" }));
    expect(g.players.p1!.life).toBe(vie[0]! - 2);
  });
  it("Tilonalli's Summoner : la bénédiction se vérifie à l'étape de fin, pas à l'attaque (603.7)", () => {
    for (const beni of [false, true]) {
      let g = debut();
      let invoc: string;
      [g, invoc] = pose(g, "p1", vraie("Tilonalli's Summoner"));
      g = etape(g, "declareAttackers");
      g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: invoc, defender: "p2" }] });
      g = mana(g, "p1", "RCC");
      g = resoudre(g);
      const jetons = () => g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken).length;
      expect(jetons()).toBe(2);
      if (beni) { g = structuredClone(g); g.players.p1!.citysBlessing = true; }
      g = resoudre(etape(g, "end"));
      expect(jetons()).toBe(beni ? 2 : 0);
    }
  });
});

describe("attaquer ou bloquer à moins de payer (508.1h, 509.1d)", () => {
  it("Exalted Dragon : un terrain sacrifié à la déclaration ; sans terrain, il n'attaque pas", () => {
    let g = debut();
    let dragon: string, plaine: string;
    [g, dragon] = pose(g, "p1", vraie("Exalted Dragon"));
    const attaque = (h: GameState) => essai(etape(h, "declareAttackers"), "p1", { type: "declareAttackers", attackers: [{ cardId: dragon, defender: "p2" }] });
    expect(attaque(g).ok).toBe(false);
    [g, plaine] = pose(g, "p1", terrain("Plains"));
    const r = attaque(g);
    if (!r.ok) throw new Error(r.error);
    expect(zone(r.state, plaine)).toBe("graveyard");
    expect(r.state.combat!.attackers[dragon]).toBeDefined();
  });
  it("Flooded Woodlands : un terrain par créature verte attaquante, rien pour les autres", () => {
    let g = debut();
    let vert1: string, vert2: string, rouge: string;
    [g] = pose(g, "p2", vraie("Flooded Woodlands"));
    [g, vert1] = pose(g, "p1", ours("V1"));
    [g, vert2] = pose(g, "p1", ours("V2"));
    [g, rouge] = pose(g, "p1", ours("R", { colors: ["R"], manaCost: "{R}" }));
    [g] = pose(g, "p1", terrain("Forest"));
    g = etape(g, "declareAttackers");
    const avec = (...ids: string[]) => essai(g, "p1", { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender: "p2" })) });
    expect(avec(vert1, vert2).ok).toBe(false);
    expect(avec(rouge).ok).toBe(true);
    const r = avec(vert1, rouge);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.players.p1!.zones.graveyard).toHaveLength(1);
  });
  it("Awesome Presence et Hipparion : la taxe se paie en déclarant les bloqueurs", () => {
    let g = debut();
    let presence: string, gros: string, petit: string, cheval: string;
    [g, gros] = pose(g, "p1", ours("Gros", { power: "4" }));
    [g, petit] = pose(g, "p1", ours("Petit"));
    [g, presence] = pose(g, "p1", vraie("Awesome Presence"));
    g = act(g, "p1", { type: "attach", cardId: presence, targetId: petit } as GameAction);
    [g, cheval] = pose(g, "p2", vraie("Hipparion"));
    g = etape(g, "declareAttackers");
    g = act(g, "p1", { type: "declareAttackers", attackers: [gros, petit].map((cardId) => ({ cardId, defender: "p2" })) });
    g = etape(g, "declareBlockers");
    const bloque = (h: GameState, a: string) => essai(h, "p2", { type: "declareBlockers", blocks: [{ cardId: cheval, attackerId: a }] }).ok;
    expect(bloque(g, gros)).toBe(false);
    expect(bloque(mana(g, "p2", "C"), gros)).toBe(true);
    expect(bloque(mana(g, "p2", "CC"), petit)).toBe(false);
    expect(bloque(mana(g, "p2", "CCC"), petit)).toBe(true);
  });
});

it("Mishra's War Machine : la suite qui dépend des blessures n'a lieu que si elles ont été infligées", () => {
  const c = fakeCard("Essai", { typeLine: "Creature — Bear", oracleText: "At the beginning of your upkeep, this creature deals 3 damage to you unless you discard a card. If it deals damage to you this way, tap it." });
  expect(cardSupport(c).level).toBe("full");
  expect(parsePermanentAbilities(c.oracleText!, c.name).triggers[0]!.effects.effects).toMatchObject([{ type: "mayPayCost" }, { type: "damage", ifPaid: false }, { type: "tapSelf", ifPaid: false, siBlesse: true }]);
});
