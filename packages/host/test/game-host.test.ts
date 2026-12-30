import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseBotAction, ENGINE_VERSION, GameReplay, replaySource, PROTOCOL_VERSION, timeoutAction, type ClientMessage, type ServerMessage } from "@magic-trims/core";
import { GameHost, type ConnectionIdentity, type GameHostOptions, type GameReport, type HostSnapshot } from "../src/game-host.js";
import { packGameLog, unpackGameLog } from "../src/game-log.js";
import { fakeDeck, fakeBotDeck } from "./helpers.js";

/** Une fausse connexion qui garde les messages reçus. */
class Conn {
  received: ServerMessage[] = [];
  constructor(
    readonly host: GameHost,
    readonly id: string,
    identity?: ConnectionIdentity,
  ) {
    host.connect(id, (msg) => this.received.push(structuredClone(msg)), identity);
  }
  /** Les tests de lancement n'ont pas à se déclarer prêts : sauf `manualReady`, un deck choisi vaut « prêt ». */
  manualReady = false;
  send(msg: ClientMessage) {
    this.host.receive(this.id, msg);
    if (msg.type === "setDeck" && !this.manualReady && this.received.some((m) => m.type === "lobby")) {
      const me = this.last("lobby").lobby.players.find((p) => p.id === this.last("welcome").playerId);
      if (me?.deck) this.host.receive(this.id, { type: "setReady", ready: true });
    }
  }
  last<T extends ServerMessage["type"]>(type: T): Extract<ServerMessage, { type: T }> {
    const found = this.received.filter((m) => m.type === type).at(-1);
    if (!found) throw new Error(`Aucun message ${type}`);
    return found as Extract<ServerMessage, { type: T }>;
  }
  hello(name: string, extra: Partial<Extract<ClientMessage, { type: "hello" }>> = {}) {
    this.send({ type: "hello", protocol: PROTOCOL_VERSION, name, ...extra });
    return this.last("welcome");
  }
}

function setup(playerCount: number) {
  const snapshots: HostSnapshot[] = [];
  const host = new GameHost({ hostKey: "secret", seed: 3, onChange: (s) => snapshots.push(s) });
  const conns = Array.from({ length: playerCount }, (_, i) => new Conn(host, `c${i}`));
  const names = ["Alice", "Bruno", "Chloé", "David", "Emma", "Farid"];
  const welcomes = conns.map((c, i) => c.hello(names[i]!, i === 0 ? { hostKey: "secret" } : {}));
  return { host, conns, welcomes, snapshots };
}

describe("salon", () => {
  it("montre la version de l'appli de chaque joueur", () => {
    const host = new GameHost({ hostKey: "secret", seed: 3 });
    const a = new Conn(host, "a");
    const b = new Conn(host, "b");
    const c = new Conn(host, "c");
    a.hello("Alice", { hostKey: "secret", app: { version: "0.1.40", commit: "abcdef1234" } });
    b.hello("Bruno", { app: { version: "0.1.39", engine: 4 } });
    // Version mal formée (ou appli ancienne) : on ne garde rien.
    c.hello("Chloé", { app: { version: "<script>" } as never });
    const players = c.last("lobby").lobby.players;
    expect(players.map((p) => p.app)).toEqual([
      { version: "0.1.40", commit: "abcdef1234" },
      { version: "0.1.39", engine: 4 },
      undefined,
    ]);
  });

  it("accueille les joueurs et reconnaît l'hôte", () => {
    const { conns, welcomes } = setup(3);
    expect(welcomes.map((w) => w.isHost)).toEqual([true, false, false]);
    const lobby = conns[2]!.last("lobby").lobby;
    expect(lobby.players.map((p) => [p.name, p.isHost, p.connected])).toEqual([
      ["Alice", true, true],
      ["Bruno", false, true],
      ["Chloé", false, true],
    ]);
  });

  it("refuse une mauvaise version et un sixième joueur", () => {
    const { host } = setup(5);
    const sixth = new Conn(host, "x");
    sixth.send({ type: "hello", protocol: PROTOCOL_VERSION, name: "Farid" });
    expect(sixth.received).toEqual([{ type: "error", fatal: true, message: "La table est pleine (5 joueurs)." }]);
    const old = new Conn(host, "y");
    old.send({ type: "hello", protocol: 0, name: "Vieux" });
    expect(old.last("error").fatal).toBe(true);
  });

  it("donne un nom unique", () => {
    const host = new GameHost({ hostKey: "k" });
    new Conn(host, "a").hello("Alice");
    const b = new Conn(host, "b");
    b.hello("Alice");
    expect(b.last("lobby").lobby.players.map((p) => p.name)).toEqual(["Alice", "Alice 2"]);
  });

  it("résume les decks et leurs problèmes dans le salon", () => {
    const { conns } = setup(2);
    conns[1]!.send({ type: "setDeck", deck: fakeDeck("Bruno") });
    const deck = conns[0]!.last("lobby").lobby.players[1]!.deck;
    expect(deck).toEqual({ commanders: ["Bruno Commander"], cardCount: 100, issues: [], legal: true, bracket: 2 });
  });

  it("réserve les réglages et le lancement à l'hôte", () => {
    const { conns } = setup(2);
    conns[1]!.send({ type: "configure", config: { mode: "duel" } });
    expect(conns[1]!.last("error").message).toBe("Seul l'hôte peut faire ça.");
    conns[1]!.send({ type: "start" });
    expect(conns[1]!.last("error").message).toBe("Seul l'hôte peut faire ça.");
  });

  it("attend tous les decks avant de lancer", () => {
    const { conns } = setup(2);
    conns[0]!.send({ type: "setDeck", deck: fakeDeck("Alice") });
    conns[0]!.send({ type: "start" });
    expect(conns[0]!.last("error").message).toBe("En attente du deck de Bruno.");
  });

  it("attend que les joueurs soient prêts avant de lancer, et retire « prêt » quand le deck change", () => {
    const { conns } = setup(3);
    conns.forEach((c) => (c.manualReady = true));
    conns.forEach((c, i) => c.send({ type: "setDeck", deck: fakeDeck(`P${i}`) }));
    const readyOf = (i: number) => conns[0]!.last("lobby").lobby.players[i]!.ready;
    expect([readyOf(0), readyOf(1), readyOf(2)]).toEqual([true, false, false]);
    conns[0]!.send({ type: "start" });
    expect(conns[0]!.last("error").message).toBe("En attente que Bruno, Chloé soient prêts.");
    conns[1]!.send({ type: "setReady", ready: true });
    conns[2]!.send({ type: "setReady", ready: true });
    expect(readyOf(1)).toBe(true);
    conns[2]!.send({ type: "setDeck", deck: fakeDeck("Autre") });
    expect(readyOf(2)).toBe(false);
    conns[0]!.send({ type: "start" });
    expect(conns[0]!.last("error").message).toMatch(/prêt/);
    conns[2]!.send({ type: "setReady", ready: true });
    conns[0]!.send({ type: "start" });
    expect(conns[0]!.last("lobby").lobby.started).toBe(true);
  });

  it("ne lance pas la partie sans un joueur prêt mais déconnecté", () => {
    const { host, conns, welcomes } = setup(2);
    conns.forEach((c, i) => c.send({ type: "setDeck", deck: fakeDeck(`P${i}`) }));
    host.disconnect("c1");
    conns[0]!.send({ type: "start" });
    expect(conns[0]!.last("error").message).toBe("Bruno est déconnecté : attends son retour ou retire-le de la table.");
    expect(conns[0]!.last("lobby").lobby.started).toBe(false);
    // Il revient : toujours prêt, la partie se lance.
    new Conn(host, "c1bis").hello("Bruno", { token: welcomes[1]!.token });
    conns[0]!.send({ type: "start" });
    expect(conns[0]!.last("lobby").lobby.started).toBe(true);
  });

  it("refuse « prêt » sans deck", () => {
    const { conns } = setup(2);
    conns[1]!.send({ type: "setReady", ready: true });
    expect(conns[1]!.last("error").message).toBe("Choisis un deck avant de te déclarer prêt.");
  });

  it("explique un mode incompatible avec le nombre de joueurs", () => {
    const { conns } = setup(3);
    conns.forEach((c, i) => c.send({ type: "setDeck", deck: fakeDeck(`P${i}`) }));
    conns[0]!.send({ type: "configure", config: { mode: "star" } });
    conns[0]!.send({ type: "start" });
    expect(conns[0]!.last("error").message).toBe("Le mode Étoile (Pentacle) se joue à 5 joueurs.");
  });

  it("refuse les decks non légaux si l'hôte le demande", () => {
    const { conns } = setup(2);
    const short = fakeDeck("Bruno");
    short.cards = short.cards.slice(0, 50);
    conns[0]!.send({ type: "setDeck", deck: fakeDeck("Alice") });
    conns[1]!.send({ type: "setDeck", deck: short });
    expect(conns[0]!.last("lobby").lobby.players[1]!.deck!.legal).toBe(false);
    conns[0]!.send({ type: "configure", config: { mode: "freeForAll", allowIllegalDecks: false } });
    conns[0]!.send({ type: "start" });
    expect(conns[0]!.last("error").message).toMatch(/^Decks non légaux pour ce mode : Bruno\./);
    conns[0]!.send({ type: "configure", config: { mode: "freeForAll", allowIllegalDecks: true } });
    conns[0]!.send({ type: "start" });
    expect(conns[0]!.last("lobby").lobby.started).toBe(true);
  });

  it("refuse un deck au-dessus de la tranche maximale de la table", () => {
    const { conns } = setup(2);
    const strong = fakeDeck("Fort");
    const names = ["Mana Vault", "Grim Monolith", "Mishra's Workshop", "Rhystic Study"];
    strong.cards.slice(0, 4).forEach((e, i) => (e.card.name = names[i]!));
    conns[0]!.send({ type: "configure", config: { mode: "freeForAll", maxBracket: 3 } });
    expect(conns[0]!.last("lobby").lobby.config.maxBracket).toBe(3);
    conns[1]!.send({ type: "setDeck", deck: strong });
    expect(conns[1]!.last("error").message).toMatch(/tranche 4, mais la table est limitée à la tranche 3/);
    conns[0]!.send({ type: "configure", config: { mode: "freeForAll", maxBracket: 9 } });
    expect(conns[0]!.last("error").message).toMatch(/Limite de tranche invalide/);
    // Limite relevée : le deck passe ; abaissée ensuite, le lancement est bloqué.
    conns[0]!.send({ type: "configure", config: { mode: "freeForAll", maxBracket: 4 } });
    conns[0]!.send({ type: "setDeck", deck: fakeDeck("Hôte") });
    conns[1]!.send({ type: "setDeck", deck: strong });
    conns[1]!.send({ type: "setReady", ready: true });
    conns[0]!.send({ type: "configure", config: { mode: "freeForAll", maxBracket: 2 } });
    conns[0]!.send({ type: "start" });
    expect(conns[0]!.last("error").message).toMatch(/^Decks au-dessus de la tranche 2 : /);
  });

  it("table « deck aléatoire pour tous » : tranche choisie avant le tirage, decks attribués par l'hôte", () => {
    const { conns, welcomes } = setup(2);
    const [alice, bruno] = welcomes.map((w) => w.playerId) as [string, string];
    const strong = fakeDeck("Fort");
    const names = ["Mana Vault", "Grim Monolith", "Mishra's Workshop", "Rhystic Study"];
    strong.cards.slice(0, 4).forEach((e, i) => (e.card.name = names[i]!));
    conns[0]!.send({ type: "configure", config: { mode: "freeForAll", randomDecks: { pool: "precons", bracket: 7 } } });
    expect(conns[0]!.last("error").message).toMatch(/Tirage des decks invalide/);
    conns[0]!.send({ type: "configure", config: { mode: "freeForAll", randomDecks: { pool: "precons", bracket: 2 } } });
    expect(conns[0]!.last("lobby").lobby.config.randomDecks).toEqual({ pool: "precons", bracket: 2 });
    // Les joueurs ne choisissent plus leur deck ; seul l'hôte tire, et seulement des decks de la tranche choisie.
    conns[1]!.send({ type: "setDeck", deck: fakeDeck("Bruno") });
    expect(conns[1]!.last("error").message).toMatch(/tirés au sort/);
    conns[1]!.send({ type: "assignDecks", decks: [{ playerId: bruno, name: "X", deck: fakeDeck("X") }] });
    expect(conns[1]!.last("error").message).toMatch(/hôte/i);
    conns[0]!.send({ type: "assignDecks", decks: [{ playerId: alice, name: "A", deck: fakeDeck("A") }, { playerId: bruno, name: "Fort", deck: strong }] });
    expect(conns[0]!.last("error").message).toMatch(/pas de la tranche 2/);
    expect(conns[0]!.last("lobby").lobby.players.every((p) => p.deck === null)).toBe(true);
    conns[0]!.send({ type: "start" });
    expect(conns[0]!.last("error").message).toMatch(/Tire d'abord les decks/);
    conns[0]!.send({ type: "assignDecks", decks: [{ playerId: alice, name: "Précon A", deck: fakeDeck("A") }, { playerId: bruno, name: "Précon B", deck: fakeDeck("B") }] });
    const lobby = conns[1]!.last("lobby").lobby;
    expect(lobby.players.map((p) => p.drawnDeck)).toEqual(["Précon A", "Précon B"]);
    expect(lobby.players[1]!.ready).toBe(true);
    expect(lobby.players[1]!.deck!.commanders).toEqual(["B Commander"]);
    // Tranche changée : les decks tirés ne valent plus.
    conns[0]!.send({ type: "configure", config: { mode: "freeForAll", randomDecks: { pool: "precons", bracket: 3 } } });
    expect(conns[0]!.last("lobby").lobby.players.every((p) => p.deck === null && p.drawnDeck === undefined)).toBe(true);
    conns[0]!.send({ type: "configure", config: { mode: "freeForAll", randomDecks: { pool: "precons", bracket: 2 } } });
    conns[0]!.send({ type: "assignDecks", decks: [{ playerId: alice, name: "Précon A", deck: fakeDeck("A") }, { playerId: bruno, name: "Précon B", deck: fakeDeck("B") }] });
    conns[0]!.send({ type: "start" });
    expect(conns[0]!.last("lobby").lobby.started).toBe(true);
  });

  it("permet à l'hôte d'exclure un joueur avant la partie", () => {
    const { conns, welcomes } = setup(3);
    conns[0]!.send({ type: "kick", playerId: welcomes[2]!.playerId });
    expect(conns[2]!.last("error")).toEqual({ type: "error", fatal: true, message: "L'hôte t'a retiré de la partie." });
    expect(conns[0]!.last("lobby").lobby.players).toHaveLength(2);
  });

  it("transmet le sleeve choisi aux autres joueurs, après validation", () => {
    const { conns, welcomes } = setup(2);
    conns.forEach((c, i) => c.send({ type: "setDeck", deck: fakeDeck(`P${i}`) }));
    conns[1]!.send({ type: "setSleeve", sleeve: "etoiles" });
    conns[0]!.send({ type: "setSleeve", sleeve: "https://exemple.fr/dos.png" }); // refusé : pas un motif ni une data URL
    conns[0]!.send({ type: "start" });
    const view = conns[0]!.last("state").view;
    expect(view.players[welcomes[1]!.playerId]!.sleeve).toBe("etoiles");
    // Refusé : il garde le sleeve de l'identité de couleur de son commandant (incolore ici).
    expect(view.players[welcomes[0]!.playerId]!.sleeve).toBe("couleurs-C");
  });

  it("sleeve par défaut : identité de couleur du commandant, montré au salon puis en partie (bots compris)", () => {
    const { conns, welcomes } = setup(2);
    const deck = fakeDeck("P0");
    deck.commanders[0]!.colorIdentity = ["G", "W"];
    conns[0]!.send({ type: "setDeck", deck });
    conns[1]!.send({ type: "setDeck", deck: fakeDeck("P1") });
    conns[1]!.send({ type: "setSleeve", sleeve: "couleurs-UB" });
    const bot = fakeDeck("Bot");
    bot.commanders[0]!.colorIdentity = ["R"];
    conns[0]!.send({ type: "addBot", deck: bot });
    const lobby = conns[0]!.last("lobby").lobby;
    expect(lobby.players.map((p) => p.sleeve)).toEqual(["couleurs-WG", "couleurs-UB", "couleurs-R"]);
    conns[1]!.send({ type: "setSleeve", sleeve: null });
    expect(conns[0]!.last("lobby").lobby.players[1]!.sleeve).toBe("couleurs-C");
    conns[1]!.send({ type: "setSleeve", sleeve: "couleurs-UB" });
    conns[0]!.send({ type: "start" });
    const view = conns[1]!.last("state").view;
    expect(view.players[welcomes[0]!.playerId]!.sleeve).toBe("couleurs-WG");
    expect(view.players[welcomes[1]!.playerId]!.sleeve).toBe("couleurs-UB");
  });

  it("diffuse le chat", () => {
    const { conns } = setup(2);
    conns[1]!.send({ type: "chat", text: "  Salut !  " });
    expect(conns[0]!.last("chat")).toMatchObject({ fromName: "Bruno", text: "Salut !" });
  });

  it("ignore les messages invalides sans planter", () => {
    const { host, conns } = setup(1);
    host.receive("c0", "pas du json");
    host.receive("c0", { type: "inconnu" });
    conns[0]!.send({ type: "setDeck", deck: { commanders: "x" } as never });
    expect(conns[0]!.received.filter((m) => m.type === "error")).toHaveLength(3);
  });
});

describe("partie", () => {
  function started(playerCount = 3) {
    const s = setup(playerCount);
    s.conns.forEach((c, i) => c.send({ type: "setDeck", deck: fakeDeck(`P${i}`) }));
    s.conns[0]!.send({ type: "start" });
    return s;
  }

  /** Partie lancée où tout le monde a gardé sa main de départ. */
  function kept(playerCount = 3) {
    const s = started(playerCount);
    for (const c of s.conns) c.send({ type: "action", action: { type: "keepHand" } });
    return s;
  }

  it("attend que tous gardent leur main ; seul l'hôte peut forcer", () => {
    const { host, conns, welcomes } = started(2);
    conns[0]!.send({ type: "action", requestId: "r0", action: { type: "keepHand" } });
    conns[0]!.send({ type: "action", requestId: "r1", action: { type: "nextStep" } });
    expect(conns[0]!.last("actionResult").error).toMatch(/tout le monde a gardé sa main/);
    conns[1]!.send({ type: "action", requestId: "r2", action: { type: "forceKeep", playerId: welcomes[0]!.playerId } });
    expect(conns[1]!.last("actionResult").error).toMatch(/Seul l'hôte/);
    conns[0]!.send({ type: "action", requestId: "r3", action: { type: "forceKeep", playerId: welcomes[1]!.playerId } });
    expect(conns[0]!.last("actionResult").ok).toBe(true);
    expect(host.state!.players[welcomes[1]!.playerId]!.handKept).toBe(true);
  });

  it("refuse un deck dont une carte n'est pas gérée à 100 %", () => {
    const { conns } = setup(1);
    const deck = fakeDeck("Alice");
    deck.cards[0]!.card = { ...deck.cards[0]!.card, oracleText: "Zorglub the frobnicate of the unknown realm." };
    conns[0]!.send({ type: "setDeck", deck });
    expect(conns[0]!.last("error").message).toMatch(/100 %/);
    expect(conns[0]!.last("lobby").lobby.players[0]!.deck).toBeFalsy();
    conns[0]!.send({ type: "addBot", deck });
    expect(conns[0]!.received.filter((m) => m.type === "error")).toHaveLength(2);
  });

  it("refuse les actions « à la main » (ajuster les PV…) : le moteur ne les connaît plus", () => {
    const { host, conns } = kept();
    const active = host.state!.turn.activePlayerId;
    conns[0]!.send({ type: "action", requestId: "m1", action: { type: "adjustLife", playerId: active, delta: 1 } as never });
    expect(conns[0]!.last("actionResult").ok).toBe(false);
  });

  it("envoie à chacun sa propre vue de la partie", () => {
    const { conns, welcomes } = started();
    const view = conns[1]!.last("state").view;
    expect(view.viewerId).toBe(welcomes[1]!.playerId);
    expect(view.players[welcomes[1]!.playerId]!.zones.hand.every((c) => !c.hidden)).toBe(true);
    expect(view.players[welcomes[0]!.playerId]!.zones.hand.every((c) => c.hidden)).toBe(true);
    expect(conns[0]!.last("lobby").lobby.started).toBe(true);
  });

  it("applique les actions, répond et diffuse le nouvel état", () => {
    const { host, conns, welcomes } = kept();
    const active = host.state!.turn.activePlayerId;
    const i = welcomes.findIndex((w) => w.playerId === active);
    const version = host.state!.version;
    conns[i]!.send({ type: "action", requestId: "r1", action: { type: "rollDie", sides: 6 } });
    expect(conns[i]!.last("actionResult")).toEqual({ type: "actionResult", requestId: "r1", ok: true });
    for (const c of conns) expect(c.last("state").view.version).toBe(version + 1);
    const other = conns[(i + 1) % 3]!;
    other.send({ type: "action", requestId: "r2", action: { type: "passTurn" } });
    expect(other.last("actionResult")).toEqual({
      type: "actionResult",
      requestId: "r2",
      ok: false,
      error: "Ce n'est pas ton tour.",
    });
  });

  it("refuse une action mal formée sans planter", () => {
    const { conns } = started();
    conns[0]!.send({ type: "action", requestId: "r", action: { type: "setTapped" } as never });
    expect(conns[0]!.last("actionResult")).toMatchObject({ ok: false });
  });

  it("n'envoie les données d'une carte qu'une fois", () => {
    const { host, conns, welcomes } = started();
    const first = conns[0]!.last("state").view;
    expect(Object.keys(first.cardData).length).toBeGreaterThan(0);
    const active = welcomes.findIndex((w) => w.playerId === host.state!.turn.activePlayerId);
    conns[active]!.send({ type: "action", action: { type: "rollDie", sides: 6 } });
    expect(conns[0]!.last("state").view.cardData).toEqual({});
  });

  it("envoie tout le journal à la (re)connexion, puis seulement sa fin", () => {
    const { host, conns, welcomes } = started();
    const active = welcomes.findIndex((w) => w.playerId === host.state!.turn.activePlayerId);
    for (let i = 0; i < 200; i++) conns[active]!.send({ type: "action", action: { type: "rollDie", sides: 6 } });
    const total = host.state!.log.length;
    expect(total).toBeGreaterThan(150);
    expect(conns[0]!.last("state").view.log.length).toBe(150);
    host.disconnect("c1");
    const back = new Conn(host, "back");
    back.hello("Bruno", { token: welcomes[1]!.token });
    expect(back.last("state").view.log.length).toBeGreaterThanOrEqual(total);
    expect(back.last("state").view.log[0]!.seq).toBe(host.state!.log[0]!.seq);
  });

  it("refuse les nouveaux venus mais laisse revenir un joueur avec son jeton", () => {
    const { host, conns, welcomes } = started();
    const late = new Conn(host, "late");
    late.send({ type: "hello", protocol: PROTOCOL_VERSION, name: "Retardataire" });
    expect(late.last("error").message).toBe("La partie a déjà commencé.");

    host.disconnect("c1");
    expect(conns[0]!.last("lobby").lobby.players[1]!.connected).toBe(false);
    const back = new Conn(host, "back");
    const welcome = back.hello("Bruno", { token: welcomes[1]!.token });
    expect(welcome.playerId).toBe(welcomes[1]!.playerId);
    // Après une reconnexion, toutes les données de cartes sont renvoyées.
    expect(Object.keys(back.last("state").view.cardData).length).toBeGreaterThan(0);
  });

  describe("spectateur", () => {
    const spectate = (host: GameHost, id = "spec") => {
      const spec = new Conn(host, id);
      spec.send({ type: "hello", protocol: PROTOCOL_VERSION, name: "Curieux", spectator: true });
      return spec;
    };

    it("regarde la partie sans voir aucune main ni bibliothèque, et sans prendre de place", () => {
      const { host, conns } = kept();
      const spec = spectate(host);
      expect(spec.last("welcome")).toMatchObject({ spectator: true, isHost: false });
      const view = spec.last("state").view;
      expect(view.spectator).toBe(true);
      for (const p of Object.values(view.players)) {
        expect(p.zones.hand.every((c) => c.hidden)).toBe(true);
        expect(p.zones.library.every((c) => c.hidden)).toBe(true);
      }
      // Les données des cartes cachées ne partent pas non plus.
      const hiddenIds = new Set(
        Object.values(host.state!.players).flatMap((p) => [...p.zones.hand, ...p.zones.library].map((id) => host.state!.cards[id]!.cardId)),
      );
      const publicIds = new Set(
        Object.values(host.state!.cards).filter((c) => c.zone !== "hand" && c.zone !== "library").map((c) => c.cardId),
      );
      for (const id of Object.keys(view.cardData)) expect(!hiddenIds.has(id) || publicIds.has(id)).toBe(true);
      // Ni salon ni place prise : les joueurs ne voient pas de quatrième joueur.
      expect(spec.received.some((m) => m.type === "lobby")).toBe(false);
      expect(conns[0]!.last("lobby").lobby.players).toHaveLength(3);
      expect(host.summary().spectators).toBe(1);
    });

    it("suit la partie, mais ne peut rien faire", () => {
      const { host, conns, welcomes } = kept();
      const spec = spectate(host);
      const active = host.state!.turn.activePlayerId;
      const i = welcomes.findIndex((w) => w.playerId === active);
      const version = host.state!.version;
      conns[i]!.send({ type: "action", requestId: "r1", action: { type: "rollDie", sides: 6 } });
      expect(spec.last("state").view.version).toBe(version + 1);

      const before = host.state!.version;
      for (const msg of [
        { type: "action", requestId: "x", action: { type: "passTurn" } },
        { type: "start" },
        { type: "kick", playerId: welcomes[1]!.playerId },
      ] as ClientMessage[]) {
        spec.send(msg);
        expect(spec.last("error").message).toBe("Un spectateur ne peut rien faire dans la partie.");
      }
      expect(host.state!.version).toBe(before);
      expect(conns[0]!.received.some((m) => m.type === "chat")).toBe(false);
      // Traductions envoyées d'office par l'appli du spectateur : ignorées, sans message d'erreur.
      const erreurs = spec.received.filter((m) => m.type === "error").length;
      spec.send({ type: "translations", lang: "fr", cards: { "carte-1": null } });
      expect(spec.received.filter((m) => m.type === "error")).toHaveLength(erreurs);
    });

    it("peut parler dans la discussion, que les joueurs et les autres spectateurs reçoivent", () => {
      const { host, conns } = kept();
      const spec = spectate(host);
      const other = spectate(host, "autre");
      const version = host.state!.version;
      spec.send({ type: "chat", text: "  salut  " });
      spec.send({ type: "chat", text: "   " });
      for (const c of [conns[0]!, other, spec]) {
        const chats = c.received.filter((m) => m.type === "chat");
        expect(chats).toHaveLength(1);
        expect(chats[0]).toMatchObject({ fromName: "👁 Curieux", text: "salut" });
      }
      expect(host.state!.version).toBe(version);
    });

    it("refuse avant le début de la partie, aux joueurs assis et au-delà de la limite", () => {
      const s = setup(2);
      const early = spectate(s.host, "early");
      expect(early.last("error")).toMatchObject({ fatal: true });
      expect(early.received.some((m) => m.type === "state")).toBe(false);

      const { host } = kept();
      for (let i = 0; i < 8; i++) expect(spectate(host, `s${i}`).last("welcome").spectator).toBe(true);
      expect(spectate(host, "s9").last("error").message).toBe("Il y a déjà trop de spectateurs à cette table.");
    });

    it("refuse un membre déjà assis à la table (il reprend sa place)", () => {
      const host = new GameHost({ hostKey: "k", seed: 3, hostAccount: "a1" });
      const a = new Conn(host, "a", { account: "a1", name: "Alice" });
      const b = new Conn(host, "b", { account: "a2", name: "Bruno" });
      a.hello("Alice");
      b.hello("Bruno");
      a.send({ type: "setDeck", deck: fakeDeck("A") });
      b.send({ type: "setDeck", deck: fakeDeck("B") });
      a.send({ type: "start" });
      expect(host.started).toBe(true);
      const again = new Conn(host, "again", { account: "a2", name: "Bruno" });
      again.send({ type: "hello", protocol: PROTOCOL_VERSION, name: "Bruno", spectator: true });
      expect(again.last("error")).toMatchObject({ fatal: true });
      const other = new Conn(host, "other", { account: "a3", name: "Chloé" });
      other.send({ type: "hello", protocol: PROTOCOL_VERSION, name: "Chloé", spectator: true });
      expect(other.last("welcome").spectator).toBe(true);
    });

    it("libère sa place à la déconnexion", () => {
      const { host } = kept();
      spectate(host);
      expect(host.summary().spectators).toBe(1);
      host.disconnect("spec");
      expect(host.summary().spectators).toBe(0);
    });
  });

  it("reprend une partie sauvegardée", () => {
    const { snapshots, welcomes } = started();
    const restored = GameHost.restore(snapshots.at(-1)!, { hostKey: "secret" });
    expect(restored.started).toBe(true);
    const hostConn = new Conn(restored, "h");
    expect(hostConn.hello("Alice", { hostKey: "secret" }).playerId).toBe(welcomes[0]!.playerId);
    const guest = new Conn(restored, "g");
    expect(guest.hello("Chloé", { token: welcomes[2]!.token }).playerId).toBe(welcomes[2]!.playerId);
    expect(guest.last("state").view.version).toBe(0);
  });
});

describe("bots", () => {
  it("l'hôte ajoute un bot qui joue son tour tout seul", () => {
    const host = new GameHost({ hostKey: "secret", seed: 3, botDelayMs: null });
    const alice = new Conn(host, "a");
    alice.hello("Alice", { hostKey: "secret" });
    alice.send({ type: "setDeck", deck: fakeDeck("Alice") });
    alice.send({ type: "addBot", deck: fakeBotDeck("Bot") });
    const lobby = alice.last("lobby").lobby;
    expect(lobby.players.map((p) => [p.name, p.isBot ?? false, p.connected])).toEqual([
      ["Alice", false, true],
      ["Bot", true, true],
    ]);
    alice.send({ type: "start" });
    // Le bot garde sa main tout de suite ; Alice garde la sienne.
    expect(host.stepBots()).toBe(true);
    expect(host.state!.players[lobby.players[1]!.id]!.handKept).toBe(true);
    alice.send({ type: "action", action: { type: "keepHand" } });
    const game = host.state!;
    const botId = lobby.players[1]!.id;
    const aliceId = lobby.players[0]!.id;
    // Si Alice commence, elle finit son tour : c'est alors au bot.
    if (game.turn.activePlayerId === aliceId) alice.send({ type: "action", action: { type: "passTurn" } });
    expect(host.state!.turn.activePlayerId).toBe(botId);
    // Alice s'arrête aux étapes clés du tour du bot : elle passe à chaque fois.
    let steps = 0;
    let passes = 0;
    while (steps < 200) {
      if (host.stepBots()) steps++;
      else if (host.state!.priority?.playerId === aliceId) {
        alice.send({ type: "action", action: { type: "passPriority" } });
        passes++;
      } else break;
    }
    expect(steps).toBeGreaterThan(0);
    expect(passes).toBeGreaterThan(0);
    expect(host.state!.turn.activePlayerId).toBe(aliceId);
    expect(alice.last("state").view.turn.activePlayerId).toBe(aliceId);
  });

  it("Archenemy : l'hôte donne une pioche de machinations à un bot, vérifiée (904.13d)", () => {
    const host = new GameHost({ hostKey: "secret", seed: 3, botDelayMs: null });
    const alice = new Conn(host, "a");
    const bruno = new Conn(host, "b");
    alice.hello("Alice", { hostKey: "secret" });
    bruno.hello("Bruno");
    alice.send({ type: "addBot", deck: fakeBotDeck("Bot") });
    const botId = alice.last("lobby").lobby.players.find((p) => p.isBot)!.id;
    const scheme = (name: string) => ({ ...fakeBotDeck(name).commanders[0]!, id: name, name, typeLine: "Scheme", oracleText: "When you set this scheme in motion, draw a card." });
    const schemes = Array.from({ length: 10 }, (_, i) => scheme(`Machination ${i}`));
    bruno.send({ type: "setBotSchemes", botId, schemes });
    expect(bruno.last("error").message).toMatch(/hôte/);
    alice.send({ type: "setBotSchemes", botId, schemes: schemes.slice(0, 9) });
    expect(alice.last("error").message).toMatch(/au moins 10/);
    alice.send({ type: "setBotSchemes", botId, schemes });
    expect(alice.last("lobby").lobby.players.find((p) => p.id === botId)!.schemeCount).toBe(10);
  });

  it("Supervillain Rumble : chacun donne sa pioche, qui reste en changeant de deck ; sans elle, la partie ne démarre pas (904.12a)", () => {
    const host = new GameHost({ hostKey: "secret", seed: 3, botDelayMs: null });
    const alice = new Conn(host, "a");
    const bruno = new Conn(host, "b");
    const aliceId = alice.hello("Alice", { hostKey: "secret" }).playerId;
    const brunoId = bruno.hello("Bruno").playerId;
    alice.send({ type: "addBot", deck: fakeBotDeck("Bot") });
    const lobby = () => alice.last("lobby").lobby;
    const botId = lobby().players.find((p) => p.isBot)!.id;
    alice.send({ type: "configure", config: { ...lobby().config, mode: "supervillainRumble" } });
    const schemes = Array.from({ length: 10 }, (_, i) => ({ ...fakeBotDeck("x").commanders[0]!, id: `m${i}`, name: `Machination ${i}`, typeLine: "Scheme", oracleText: "When you set this scheme in motion, draw a card." }));
    alice.send({ type: "setSchemes", schemes });
    alice.send({ type: "setBotSchemes", botId, schemes });
    alice.send({ type: "setDeck", deck: fakeBotDeck("Alice") });
    bruno.send({ type: "setDeck", deck: fakeBotDeck("Bruno") });
    bruno.send({ type: "setReady", ready: true });
    expect(lobby().players.find((p) => p.id === aliceId)!.schemeCount).toBe(10);
    alice.send({ type: "start" });
    expect(alice.last("error").message).toMatch(/pioche de machinations de Bruno/);
    bruno.send({ type: "setSchemes", schemes: schemes.slice(0, 9) });
    expect(bruno.last("error").message).toMatch(/au moins 10/);
    bruno.send({ type: "setSchemes", schemes });
    alice.send({ type: "start" });
    for (const id of [aliceId, brunoId, botId]) expect(host.state!.players[id]!.zones.schemes).toHaveLength(10);
  });

  it("le niveau du bot est gardé et un niveau inconnu est refusé", () => {
    const host = new GameHost({ hostKey: "secret", seed: 3, botDelayMs: null });
    const alice = new Conn(host, "a");
    alice.hello("Alice", { hostKey: "secret" });
    alice.send({ type: "addBot", deck: fakeBotDeck("Bot"), level: "difficile" });
    alice.send({ type: "addBot", deck: fakeBotDeck("Bot") });
    expect(alice.last("lobby").lobby.players.map((p) => p.botLevel)).toEqual([undefined, "difficile", "moyen"]);
    alice.send({ type: "addBot", deck: fakeBotDeck("Bot"), level: "dieu" } as unknown as ClientMessage);
    expect(alice.last("error").message).toMatch(/Niveau de bot inconnu/);
  });

  it("avec un thread de réflexion, le coup est joué s'il arrive sur la même partie, sinon le bot recommence", async () => {
    vi.useFakeTimers();
    try {
      const calls: number[] = [];
      let release: (() => void) | null = null;
      const host = new GameHost({
        hostKey: "secret",
        seed: 3,
        botDelayMs: 10,
        botThinker: async (game, _botId) => {
          calls.push(game.version);
          // La première réflexion attend : pendant ce temps, Alice garde sa main (la partie change).
          if (calls.length === 1) await new Promise<void>((r) => (release = r));
          return { type: "keepHand" } as const;
        },
      });
      const alice = new Conn(host, "a");
      alice.hello("Alice", { hostKey: "secret" });
      alice.send({ type: "setDeck", deck: fakeDeck("Alice") });
      alice.send({ type: "addBot", deck: fakeBotDeck("Bot"), level: "difficile" });
      alice.send({ type: "start" });
      const botId = alice.last("lobby").lobby.players[1]!.id;
      await vi.advanceTimersByTimeAsync(20);
      expect(calls).toHaveLength(1);
      alice.send({ type: "action", action: { type: "keepHand" } });
      release!();
      await vi.advanceTimersByTimeAsync(0);
      // Coup oublié : la partie a changé pendant la réflexion.
      expect(host.state!.players[botId]!.handKept).toBe(false);
      await vi.advanceTimersByTimeAsync(20);
      expect(calls).toHaveLength(2);
      expect(host.state!.players[botId]!.handKept).toBe(true);
      host.stopBots();
    } finally {
      vi.useRealTimers();
    }
  });

  it("un joueur qui n'est pas l'hôte ne peut pas ajouter de bot", () => {
    const { conns } = setup(2);
    conns[1]!.send({ type: "addBot", deck: fakeBotDeck("Bot") });
    expect(conns[1]!.last("error").message).toMatch(/Seul l'hôte/);
  });
});

describe("chrono de réflexion", () => {
  afterEach(() => vi.useRealTimers());

  function timed(seconds: number | undefined) {
    vi.useFakeTimers();
    const s = setup(3);
    s.conns.forEach((c, i) => c.send({ type: "setDeck", deck: fakeDeck(`P${i}`) }));
    if (seconds !== undefined) s.conns[0]!.send({ type: "configure", config: { mode: "freeForAll", turnTimerSeconds: seconds } });
    s.conns[0]!.send({ type: "start" });
    return s;
  }

  const clocks = (c: Conn) => c.received.filter((m) => m.type === "clock");

  it("est désactivé par défaut : aucun message de chrono", () => {
    const s = timed(undefined);
    vi.advanceTimersByTime(3_600_000);
    expect(s.conns.flatMap(clocks)).toEqual([]);
    expect(Object.values(s.host.state!.players).every((p) => p.handKept === false)).toBe(true);
  });

  it("sans chrono : dit à tous qui la partie attend, seulement quand cela change, et à celui qui revient", () => {
    const s = timed(undefined);
    const attentes = (c: Conn) => c.received.filter((m) => m.type === "waiting");
    expect(s.conns[1]!.last("waiting").waiting).toHaveLength(3);
    for (const c of s.conns) c.send({ type: "action", action: { type: "keepHand" } });
    const actif = s.host.state!.turn.activePlayerId;
    for (const c of s.conns) expect(c.last("waiting").waiting).toEqual([actif]);
    const avant = attentes(s.conns[0]!).length;
    const i = s.welcomes.findIndex((w) => w.playerId === actif);
    s.conns[i]!.send({ type: "action", action: { type: "rollDie", sides: 6 } });
    expect(attentes(s.conns[0]!)).toHaveLength(avant);
    // Fin de partie : plus personne n'est attendu.
    for (const c of s.conns.filter((_, n) => n !== i)) c.send({ type: "action", action: { type: "concede" } });
    expect(s.conns[i]!.last("waiting").waiting).toEqual([]);
  });

  it("refuse une durée invalide", () => {
    const s = setup(2);
    s.conns[0]!.send({ type: "configure", config: { mode: "freeForAll", turnTimerSeconds: 3 } });
    expect(s.conns[0]!.last("error").message).toMatch(/Chrono/);
    s.conns[0]!.send({ type: "configure", config: { mode: "freeForAll", turnTimerSeconds: 45 } });
    expect(s.conns[0]!.last("lobby").lobby.config.turnTimerSeconds).toBe(45);
  });

  it("annonce à tous les joueurs attendus, puis garde les mains à l'échéance", () => {
    const s = timed(30);
    const clock = s.conns[1]!.last("clock").clock!;
    expect(clock.totalMs).toBe(30_000);
    expect(clock.waiting).toHaveLength(3);
    vi.advanceTimersByTime(29_000);
    expect(Object.values(s.host.state!.players).every((p) => p.handKept === false)).toBe(true);
    vi.advanceTimersByTime(1_500);
    expect(Object.values(s.host.state!.players).every((p) => p.handKept)).toBe(true);
    expect(s.host.state!.log.some((e) => /Temps de réflexion écoulé/.test(e.message))).toBe(true);
  });

  it("passe le tour du joueur actif, puis attend ceux qui peuvent répondre", () => {
    const s = timed(20);
    for (const c of s.conns) c.send({ type: "action", action: { type: "keepHand" } });
    const first = s.host.state!.turn.activePlayerId;
    expect(s.conns[0]!.last("clock").clock!.waiting).toEqual([first]);
    vi.advanceTimersByTime(20_500);
    // Le joueur actif a passé : la priorité va à un autre joueur, qui a son propre chrono.
    const holder = s.host.state!.priority!.playerId;
    expect(holder).not.toBe(first);
    expect(s.conns[0]!.last("clock").clock!.waiting).toEqual([holder]);
    expect(s.conns[0]!.last("clock").clock!.remainingMs).toBe(20_000);
    // Les autres laissent aussi passer le temps : la partie avance toute seule d'étape en étape.
    vi.advanceTimersByTime(20_500 * 4);
    expect(s.host.state!.turn.step).not.toBe("upkeep");
  });

  it("repart de zéro quand le joueur attendu agit, pas quand un autre agit", () => {
    const s = timed(20);
    for (const c of s.conns) c.send({ type: "action", action: { type: "keepHand" } });
    const active = s.host.state!.turn.activePlayerId;
    const i = s.welcomes.findIndex((w) => w.playerId === active);
    const other = s.conns[(i + 1) % 3]!;
    vi.advanceTimersByTime(15_000);
    const before = clocks(s.conns[0]!).length;
    other.send({ type: "action", action: { type: "rollDie", sides: 6 } });
    expect(clocks(s.conns[0]!).length).toBe(before);
    s.conns[i]!.send({ type: "action", action: { type: "rollDie", sides: 6 } });
    expect(s.conns[0]!.last("clock").clock!.remainingMs).toBe(20_000);
  });

  it("n'attend pas un bot et s'arrête quand la partie est finie", () => {
    vi.useFakeTimers();
    const host = new GameHost({ hostKey: "secret", seed: 3, botDelayMs: null });
    const a = new Conn(host, "a");
    a.hello("Alice", { hostKey: "secret" });
    a.send({ type: "setDeck", deck: fakeDeck("A") });
    a.send({ type: "addBot", deck: fakeDeck("B") });
    a.send({ type: "configure", config: { mode: "freeForAll", turnTimerSeconds: 30 } });
    a.send({ type: "start" });
    // Le bot garde seul sa main : seule Alice est attendue.
    expect(a.last("clock").clock!.waiting).toEqual([a.last("welcome").playerId]);
  });
});

describe("historique des parties", () => {
  function table(withBot = false) {
    const reports: GameReport[] = [];
    const botReports: GameReport[] = [];
    const host = new GameHost({
      hostKey: "secret",
      seed: 5,
      botDelayMs: null,
      app: { version: "0.1.50" },
      onGameOver: (r) => reports.push(r),
      onBotGame: (r) => botReports.push(r),
    });
    const alice = new Conn(host, "a");
    const bruno = new Conn(host, "b");
    alice.hello("Alice", { hostKey: "secret" });
    if (!withBot) bruno.hello("Bruno");
    alice.send({ type: "setDeck", deck: fakeDeck("Alice") });
    if (withBot) alice.send({ type: "addBot", deck: fakeBotDeck("Bot") });
    else bruno.send({ type: "setDeck", deck: fakeDeck("Bruno") });
    alice.send({ type: "start" });
    alice.send({ type: "action", action: { type: "keepHand" } });
    if (!withBot) bruno.send({ type: "action", action: { type: "keepHand" } });
    return { host, alice, bruno, reports, botReports };
  }

  it("donne le journal complet de la partie en cours pour un rapport de bug, sans toucher au résultat", () => {
    const { host, bruno, reports } = table();
    const bug = host.bugSnapshot()!;
    expect(bug.finished).toBe(false);
    expect(bug.seed).toBe(5);
    expect(bug.finalState).toBeDefined();
    expect(bug.actions.map((a) => (a.action as { type: string }).type)).toEqual(["keepHand", "keepHand"]);
    expect(reports).toEqual([]);
    // Le résultat de la partie est toujours remis une fois, plus tard.
    bruno.send({ type: "action", action: { type: "concede" } });
    expect(reports).toHaveLength(1);
    expect(new GameHost({ hostKey: "k" }).bugSnapshot()).toBeNull();
  });

  it("remet une seule fois le résultat et le journal d'une partie entre vrais joueurs", () => {
    const { host, bruno, reports } = table();
    expect(reports).toEqual([]);
    bruno.send({ type: "action", action: { type: "concede" } });
    expect(reports).toHaveLength(1);
    const { summary, log } = reports[0]!;
    expect(summary.winners).toEqual(["Alice"]);
    expect(summary.players).toEqual([
      { name: "Alice", commanders: ["Alice Commander"], winner: true },
      { name: "Bruno", commanders: ["Bruno Commander"], winner: false, eliminated: "abandon" },
    ]);
    expect(summary.mode).toBe("freeForAll");
    expect(summary.durationMs).toBeGreaterThanOrEqual(0);
    expect(log.seed).toBe(5);
    expect(log.hostApp).toEqual({ version: "0.1.50" });
    expect(log.actions.map((a) => (a.action as { type: string }).type)).toEqual(["keepHand", "keepHand", "concede"]);
    expect(log.players[0]!.deck.cards).toHaveLength(99);
    expect(log.log.length).toBeGreaterThan(0);
    expect(log.cardNames && Object.values(log.cardNames)).toContain("Alice Commander");
    // Replay : l'état de départ et les actions acceptées redonnent la fin de la partie.
    const source = replaySource(log);
    if ("error" in source) throw new Error(source.error);
    expect(source.engine).toBe(ENGINE_VERSION);
    const replay = new GameReplay(source);
    while (!replay.prepare(1000));
    expect(replay.stopped).toBeNull();
    expect(replay.stateAt(replay.total).players[bruno.last("welcome").playerId]!.hasConceded).toBe(true);
    // La partie peut continuer à la main : pas de second envoi.
    expect(host.state).not.toBeNull();
    bruno.send({ type: "action", action: { type: "nextStep" } });
    host.stepBots();
    expect(reports).toHaveLength(1);
    // Le journal fait l'aller-retour gzip + base64.
    expect(unpackGameLog(packGameLog(log)).summary).toEqual(summary);
  });

  it("note aussi les actions refusées", () => {
    const { host, bruno } = table();
    bruno.send({ type: "action", action: { type: "castSpell", cardId: "inconnue" } });
    bruno.send({ type: "action", action: { type: "concede" } });
    const record = host.snapshot().record!;
    expect(record.actions.some((a) => a.refused !== undefined)).toBe(true);
  });

  it("n'enregistre pas une partie où il y a un bot dans l'historique, mais écrit un journal local complet", () => {
    const { alice, reports, botReports } = table(true);
    alice.send({ type: "action", action: { type: "concede" } });
    expect(reports).toEqual([]);
    expect(botReports).toHaveLength(1);
    const { log } = botReports[0]!;
    expect(log.vsBots).toBe(true);
    expect(log.finished).toBe(true);
    expect(log.players.map((p) => p.isBot ?? false)).toEqual([false, true]);
    expect(log.seed).toBe(5);
    expect(log.actions.length).toBeGreaterThan(0);
    expect(log.timeline!.length).toBeGreaterThan(0);
    expect(log.timeline![0]!.players).toHaveLength(2);
    expect(log.finalState).toBeDefined();
    // De quoi comprendre la partie sans l'appli : tour et étape de chaque action, main du bot, texte Oracle.
    expect(log.actions.every((a) => typeof a.turn === "number" && typeof a.step === "string")).toBe(true);
    const bot = log.players.find((p) => p.isBot)!;
    const human = log.players.find((p) => !p.isBot)!;
    const snapshot = log.timeline![0]!.players;
    expect(snapshot.find((p) => p.id === bot.id)!.handNames).toHaveLength(7);
    expect(snapshot.find((p) => p.id === human.id)!.handNames).toBeUndefined();
    expect(log.oracle?.["Alice Commander"]?.typeLine).toBeTruthy();
  });

  it("écrit le journal d'une partie contre un bot interrompue (fermeture de l'hôte)", () => {
    const { host, botReports } = table(true);
    host.flushBotGame();
    host.flushBotGame();
    expect(botReports).toHaveLength(1);
    expect(botReports[0]!.log.finished).toBe(false);
    expect(botReports[0]!.summary.winners).toEqual([]);
  });

  it("garde le journal et le temps de jeu quand la partie est reprise", () => {
    const { host } = table();
    const snapshot = JSON.parse(JSON.stringify(host.snapshot())) as HostSnapshot;
    expect(snapshot.record!.actions).toHaveLength(2);
    const reports: GameReport[] = [];
    const restored = GameHost.restore(snapshot, { hostKey: "secret", botDelayMs: null, onGameOver: (r) => reports.push(r) });
    const b = new Conn(restored, "b2");
    b.hello("Bruno", { token: snapshot.players[1]!.token });
    b.send({ type: "action", action: { type: "concede" } });
    expect(reports[0]!.log.actions).toHaveLength(3);
    expect(reports[0]!.log.seed).toBe(5);
  });
});

describe("vérification des cartes des autres joueurs", () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));

  function verified(verifier: (cards: unknown[]) => Promise<string | null>) {
    const host = new GameHost({ hostKey: "secret", seed: 3, cardVerifier: verifier as never });
    const alice = new Conn(host, "a");
    const bruno = new Conn(host, "b");
    alice.hello("Alice", { hostKey: "secret" });
    bruno.hello("Bruno");
    return { alice, bruno };
  }

  it("refuse le deck d'un joueur dont une carte est refusée, avec le message", async () => {
    const { bruno } = verified(async () => "Le texte de X ne correspond pas à Scryfall.");
    bruno.send({ type: "setDeck", deck: fakeDeck("Bruno") });
    await settle();
    expect(bruno.last("error").message).toMatch(/Scryfall/);
    expect(bruno.last("lobby").lobby.players.find((p) => p.name === "Bruno")?.deck).toBeNull();
  });

  it("accepte le deck vérifié", async () => {
    const { bruno } = verified(async () => null);
    bruno.send({ type: "setDeck", deck: fakeDeck("Bruno") });
    await settle();
    expect(bruno.last("lobby").lobby.players.find((p) => p.name === "Bruno")?.deck).not.toBeNull();
  });

  it("ne vérifie ni le deck de l'hôte ni ses bots (jeu hors ligne et solo)", async () => {
    let calls = 0;
    const { alice } = verified(async () => (calls++, "refusé"));
    alice.send({ type: "setDeck", deck: fakeDeck("Alice") });
    alice.send({ type: "addBot", deck: fakeBotDeck("Bot") });
    await settle();
    expect(calls).toBe(0);
    expect(alice.last("lobby").lobby.players.filter((p) => p.name !== "Bruno").every((p) => p.deck !== null)).toBe(true);
  });
});

describe("traductions partagées", () => {
  const nom = { lang: "fr", name: "Anneau solaire" };

  it("transmet aux autres joueurs les traductions nouvelles, et toutes à l'arrivée", () => {
    const { conns } = setup(2);
    const [a, b] = conns as [Conn, Conn];
    a.send({ type: "translations", lang: "fr", cards: { "id-1": nom, "id-2": null } });
    expect(b.last("translations")).toEqual({ type: "translations", lang: "fr", cards: { "id-1": nom, "id-2": null } });
    expect(a.received.some((m) => m.type === "translations")).toBe(false);

    // Déjà connues : rien n'est renvoyé.
    const before = b.received.length;
    a.send({ type: "translations", lang: "fr", cards: { "id-1": nom } });
    expect(b.received.length).toBe(before);

    const host = conns[0]!.host;
    const c = new Conn(host, "c3");
    c.hello("Chloé");
    expect(c.last("translations")).toEqual({ type: "translations", lang: "fr", cards: { "id-1": nom, "id-2": null } });
  });

  it("refuse un lot invalide", () => {
    const { conns } = setup(2);
    conns[0]!.send({ type: "translations", lang: "<b>", cards: {} } as never);
    expect(conns[0]!.last("error").message).toBe("Traductions invalides.");
  });
});

describe("tables du serveur en ligne : identité vérifiée", () => {
  const alice = { account: "m-alice", name: "Alice du groupe" };
  const bruno = { account: "m-bruno", name: "Bruno" };

  it("assied le membre sous son nom du groupe, fait du créateur l'hôte et lui rend sa place depuis un autre appareil", () => {
    const host = new GameHost({ hostKey: "secret", hostAccount: alice.account, botDelayMs: null });
    const b = new Conn(host, "b", bruno);
    const a = new Conn(host, "a", alice);
    // Le nom envoyé par l'appli est ignoré, et Bruno, arrivé le premier, n'est pas l'hôte.
    expect(b.hello("Pseudo inventé").isHost).toBe(false);
    const premier = a.hello("Autre", { hostKey: "faux" });
    expect(premier.isHost).toBe(true);
    expect(a.last("lobby").lobby.players.map((p) => [p.name, p.isHost])).toEqual([
      ["Alice du groupe", true],
      ["Bruno", false],
    ]);
    // Même membre, autre appareil, sans jeton : même place ; l'ancienne connexion est coupée.
    const a2 = new Conn(host, "a2", alice);
    expect(a2.hello("x").playerId).toBe(premier.playerId);
    expect(a.last("error")).toMatchObject({ fatal: true });
    // Le jeton d'un autre membre ne donne pas sa place.
    const intrus = new Conn(host, "i", { account: "m-chloe", name: "Chloé" });
    expect(intrus.hello("Chloé", { token: premier.token }).playerId).not.toBe(premier.playerId);
    expect(host.summary().players.map((p) => p.account)).toEqual(["m-alice", "m-bruno", "m-chloe"]);
  });

  it("ne laisse pas revenir un membre retiré du salon par l'hôte", () => {
    const host = new GameHost({ hostKey: "secret", hostAccount: alice.account, botDelayMs: null });
    const a = new Conn(host, "a", alice);
    a.hello("Alice");
    const b = new Conn(host, "b", bruno);
    const { playerId } = b.hello("Bruno");
    a.send({ type: "kick", playerId });
    const retour = new Conn(host, "b2", bruno);
    retour.send({ type: "hello", protocol: PROTOCOL_VERSION, name: "Bruno" });
    expect(retour.last("error")).toMatchObject({ fatal: true, message: "L'hôte t'a retiré de cette table." });
  });

  it("vérifie aussi le deck de l'hôte quand il n'est pas l'arbitre", async () => {
    const verifier = vi.fn(async () => "Texte de carte modifié : Alice Card 3.");
    const host = new GameHost({ hostKey: "secret", hostAccount: alice.account, botDelayMs: null, cardVerifier: verifier, verifyHostDeck: true });
    const a = new Conn(host, "a", alice);
    a.hello("Alice");
    a.send({ type: "setDeck", deck: fakeDeck("Alice") });
    await vi.waitFor(() => expect(a.last("error").message).toContain("Alice Card 3"));
    expect(verifier).toHaveBeenCalledOnce();
  });
});

describe("tables du serveur en ligne : vote quand un joueur est déconnecté", () => {
  afterEach(() => vi.useRealTimers());

  function partie(count: number, extra: Partial<GameHostOptions> = {}) {
    vi.useFakeTimers();
    const ends: string[][] = [];
    const host = new GameHost({
      hostKey: "secret",
      hostAccount: "m0",
      seed: 5,
      botDelayMs: null,
      disconnectVote: { graceMs: 30_000, retryMs: 300_000, onEnd: (names) => ends.push(names) },
      ...extra,
    });
    const names = ["Alice", "Bruno", "Chloé", "David"];
    const conns = names.slice(0, count).map((name, i) => new Conn(host, `c${i}`, { account: `m${i}`, name }));
    conns.forEach((c, i) => c.hello(names[i]!));
    conns.forEach((c, i) => c.send({ type: "setDeck", deck: fakeDeck(names[i]!) }));
    conns[0]!.send({ type: "start" });
    for (const c of conns) c.send({ type: "action", action: { type: "keepHand" } });
    return { host, conns, ends };
  }
  const votes = (c: Conn) => c.received.filter((m): m is Extract<ServerMessage, { type: "vote" }> => m.type === "vote");

  it("ouvre le vote après le délai de grâce, et l'annule si le joueur revient", () => {
    const { host, conns } = partie(3);
    host.disconnect("c2");
    vi.advanceTimersByTime(29_000);
    expect(votes(conns[0]!)).toEqual([]);
    vi.advanceTimersByTime(1_000);
    const ouvert = votes(conns[0]!).at(-1)!;
    expect(ouvert.vote).toMatchObject({ absent: [{ name: "Chloé" }], votes: {} });
    expect(ouvert.vote!.voters).toHaveLength(2);
    // Chloé revient (autre connexion, même membre) : le vote disparaît.
    const retour = new Conn(host, "c2bis", { account: "m2", name: "Chloé" });
    retour.hello("Chloé");
    expect(votes(conns[0]!).at(-1)!.vote).toBeNull();
    expect(votes(conns[0]!).at(-1)!.decided).toBeUndefined();
  });

  it("une reconnexion rapide ne déclenche pas de vote", () => {
    const { host, conns } = partie(2);
    host.disconnect("c1");
    vi.advanceTimersByTime(10_000);
    new Conn(host, "c1bis", { account: "m1", name: "Bruno" }).hello("Bruno");
    vi.advanceTimersByTime(60_000);
    expect(votes(conns[0]!)).toEqual([]);
  });

  it("attendre à égalité, puis nouveau vote 5 minutes plus tard ; terminer à la majorité", () => {
    const { host, conns, ends } = partie(3);
    host.disconnect("c2");
    vi.advanceTimersByTime(30_000);
    conns[0]!.send({ type: "vote", choice: "terminer" });
    expect(votes(conns[1]!).at(-1)!.vote!.votes).toEqual({ [conns[0]!.last("welcome").playerId]: "terminer" });
    conns[1]!.send({ type: "vote", choice: "attendre" });
    expect(votes(conns[0]!).at(-1)).toMatchObject({ vote: null, decided: "attendre" });
    expect(ends).toEqual([]);
    vi.advanceTimersByTime(299_000);
    expect(votes(conns[0]!).at(-1)!.vote).toBeNull();
    vi.advanceTimersByTime(1_000);
    expect(votes(conns[0]!).at(-1)!.vote).not.toBeNull();
    conns[0]!.send({ type: "vote", choice: "terminer" });
    conns[1]!.send({ type: "vote", choice: "terminer" });
    expect(votes(conns[0]!).at(-1)).toMatchObject({ vote: null, decided: "terminer" });
    expect(ends).toEqual([["Chloé"]]);
    // Plus rien n'est accepté ensuite.
    conns[0]!.send({ type: "action", action: { type: "passPriority" } } as never);
    expect(conns[0]!.last("error").message).toBe("La partie a été arrêtée par vote.");
  });

  it("refuse le vote d'un joueur absent ou hors vote, et un choix inconnu", () => {
    const { host, conns } = partie(2);
    conns[0]!.send({ type: "vote", choice: "attendre" });
    expect(conns[0]!.last("error").message).toBe("Aucun vote en cours.");
    host.disconnect("c1");
    vi.advanceTimersByTime(30_000);
    conns[0]!.send({ type: "vote", choice: "peut-être" as never });
    expect(conns[0]!.last("error").message).toBe("Vote invalide.");
  });

  it("n'attend pas un joueur qui a déjà perdu, et pas de vote sans l'option (hôte de l'appli)", () => {
    const { host, conns } = partie(3);
    conns[2]!.send({ type: "action", action: { type: "concede" } });
    host.disconnect("c2");
    vi.advanceTimersByTime(60_000);
    expect(votes(conns[0]!)).toEqual([]);

    const local = partie(2, { disconnectVote: undefined });
    local.host.disconnect("c1");
    vi.advanceTimersByTime(60_000);
    expect(votes(local.conns[0]!)).toEqual([]);
  });
});

describe("tables du serveur en ligne : bots pilotés par l'appli d'un joueur", () => {
  afterEach(() => vi.useRealTimers());

  /** Alice (créatrice de la table) et Bruno, plus un bot ; partie lancée. */
  function partie(extra: Partial<GameHostOptions> = {}) {
    vi.useFakeTimers();
    const host = new GameHost({ hostKey: "secret", hostAccount: "m0", seed: 5, botDelayMs: 10, remoteBots: { replyMs: 5_000 }, ...extra });
    const a = new Conn(host, "a", { account: "m0", name: "Alice" });
    const b = new Conn(host, "b", { account: "m1", name: "Bruno" });
    a.hello("Alice");
    b.hello("Bruno");
    a.send({ type: "setDeck", deck: fakeDeck("Alice") });
    b.send({ type: "setDeck", deck: fakeDeck("Bruno") });
    a.send({ type: "addBot", deck: fakeBotDeck("Bot"), level: "facile" });
    a.send({ type: "start" });
    const players = a.last("lobby").lobby.players;
    const botId = players.find((p) => p.isBot)!.id;
    return { host, a, b, botId, aliceId: players[0]!.id, brunoId: players[1]!.id };
  }
  const turns = (c: Conn) => c.received.filter((m): m is Extract<ServerMessage, { type: "botTurn" }> => m.type === "botTurn");

  it("le créateur reçoit la partie vue par le bot, sans les mains des autres, et seul son coup compte", async () => {
    const { host, a, b, botId, aliceId, brunoId } = partie();
    expect(a.last("lobby").lobby.players.find((p) => p.isBot)!.pilotId).toBe(aliceId);
    await vi.advanceTimersByTimeAsync(20);
    expect(turns(b)).toHaveLength(0);
    const [turn] = turns(a);
    expect(turn).toMatchObject({ botId, level: "facile", version: host.state!.version });
    const real = host.state!;
    for (const id of real.players[aliceId]!.zones.hand) expect(turn!.state.cards[id]!.cardId).toBe("carte-cachee");
    for (const id of real.players[brunoId]!.zones.hand) expect(turn!.state.cards[id]!.cardId).toBe("carte-cachee");
    for (const id of real.players[botId]!.zones.hand) expect(turn!.state.cards[id]!.cardId).toBe(real.cards[id]!.cardId);
    expect(JSON.stringify(turn!.state)).not.toContain("Alice Card");
    // Bruno ne pilote pas : ignoré. Une version périmée : ignorée.
    b.send({ type: "botAction", botId, version: turn!.version, action: { type: "keepHand" } });
    a.send({ type: "botAction", botId, version: turn!.version - 1, action: { type: "keepHand" } });
    expect(host.state!.players[botId]!.handKept).toBe(false);
    a.send({ type: "botAction", botId, version: turn!.version, action: { type: "keepHand" } });
    expect(host.state!.players[botId]!.handKept).toBe(true);
    host.stopBots();
  });

  it("le pilote passe au joueur suivant quand le créateur se déconnecte, et revient au créateur", async () => {
    const { host, a, b, botId, brunoId } = partie();
    await vi.advanceTimersByTimeAsync(20);
    expect(turns(a)).toHaveLength(1);
    host.disconnect("a");
    await vi.advanceTimersByTimeAsync(20);
    expect(turns(b)).toHaveLength(1);
    expect(b.last("lobby").lobby.players.find((p) => p.isBot)!.pilotId).toBe(brunoId);
    // La réponse tardive de l'ancien pilote ne compte plus ; celle du nouveau, si.
    const a2 = new Conn(host, "a2", { account: "m0", name: "Alice" });
    a2.hello("Alice");
    await vi.advanceTimersByTimeAsync(20);
    b.send({ type: "botAction", botId, version: turns(b)[0]!.version, action: { type: "keepHand" } });
    expect(host.state!.players[botId]!.handKept).toBe(false);
    const turn = turns(a2)[0]!;
    a2.send({ type: "botAction", botId, version: turn.version, action: { type: "keepHand" } });
    expect(host.state!.players[botId]!.handKept).toBe(true);
    host.stopBots();
  });

  it("coup refusé ou rien à proposer : l'action par défaut, dite dans le journal", async () => {
    const { host, a, botId } = partie({ remoteBots: { replyMs: 5_000 } });
    await vi.advanceTimersByTimeAsync(20);
    // Coup refusé (le bot ne peut pas passer la priorité pendant les mulligans) : il garde sa main par défaut.
    a.send({ type: "botAction", botId, version: turns(a)[0]!.version, action: { type: "passTurn" } });
    expect(host.state!.players[botId]!.handKept).toBe(true);
    expect(host.state!.log.at(-1)!.message).toMatch(/Bot : action par défaut \(coup refusé\)/);
    host.stopBots();
  });

  it("sans réponse du pilote dans le délai : l'action par défaut", async () => {
    const { host, botId } = partie();
    await vi.advanceTimersByTimeAsync(20);
    expect(host.state!.players[botId]!.handKept).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(host.state!.players[botId]!.handKept).toBe(true);
    expect(host.state!.log.at(-1)!.message).toMatch(/Bot : action par défaut \(son pilote n'a pas répondu à temps\)/);
    host.stopBots();
  });

  it("ordre des capacités déclenchées du bot pendant la priorité d'un joueur : le coup est demandé au pilote (#1088)", async () => {
    const { host, a, b, botId, aliceId } = partie();
    for (const c of [a, b]) c.send({ type: "action", action: { type: "keepHand" } });
    await vi.advanceTimersByTimeAsync(20);
    a.send({ type: "botAction", botId, version: turns(a).at(-1)!.version, action: { type: "keepHand" } });
    const g = structuredClone(host.state!);
    const ids = g.players[botId]!.zones.hand.slice(0, 2);
    g.stack = [...ids].reverse();
    g.priority = { playerId: aliceId, passed: [] };
    g.triggerOrder = [{ playerId: botId, ids }];
    g.version++;
    (host as unknown as { game: typeof g }).game = g;
    (host as unknown as { scheduleBots(): void }).scheduleBots();
    await vi.advanceTimersByTimeAsync(20);
    const turn = turns(a).at(-1)!;
    expect(turn.version).toBe(g.version);
    a.send({ type: "botAction", botId, version: turn.version, action: chooseBotAction(turn.state, botId) });
    expect(host.state!.triggerOrder).toBeUndefined();
    host.stopBots();
  });

  it("rien à proposer (null) : l'action par défaut, sans ligne de journal", async () => {
    const { host, a, botId } = partie();
    await vi.advanceTimersByTimeAsync(20);
    const lines = host.state!.log.length;
    a.send({ type: "botAction", botId, version: turns(a)[0]!.version, action: null });
    expect(host.state!.players[botId]!.handKept).toBe(true);
    expect(host.state!.log.slice(lines).some((e) => /action par défaut/.test(e.message))).toBe(false);
    host.stopBots();
  });

  it("une partie se joue avec le bot piloté sur son seul état", async () => {
    vi.useFakeTimers();
    const host = new GameHost({ hostKey: "secret", hostAccount: "m0", seed: 9, botDelayMs: 1, remoteBots: {} });
    const a = new Conn(host, "a", { account: "m0", name: "Alice" });
    const { playerId: aliceId } = a.hello("Alice");
    a.send({ type: "setDeck", deck: fakeDeck("Alice") });
    a.send({ type: "addBot", deck: fakeBotDeck("Bot"), level: "facile" });
    a.send({ type: "start" });
    let answered = 0;
    for (let i = 0; i < 400 && host.state!.turn.number < 6; i++) {
      await vi.advanceTimersByTimeAsync(2);
      const turn = turns(a).at(-1);
      if (turn && turn.version === host.state!.version) {
        a.send({ type: "botAction", botId: turn.botId, version: turn.version, action: chooseBotAction(turn.state, turn.botId) });
        answered++;
        continue;
      }
      const mine = timeoutAction(host.state!, aliceId);
      if (mine) a.send({ type: "action", action: mine });
    }
    expect(host.state!.turn.number).toBeGreaterThanOrEqual(6);
    expect(answered).toBeGreaterThan(10);
    expect(host.state!.log.some((e) => /action par défaut \(coup refusé\)/.test(e.message))).toBe(false);
    host.stopBots();
  });

  it("une partie avec un bot ne va pas dans l'historique mais se termine", async () => {
    const reports: GameReport[] = [];
    const botGames: GameReport[] = [];
    const { host, a, b } = partie({ onGameOver: (r) => reports.push(r), onBotGame: (r) => botGames.push(r) });
    a.send({ type: "action", action: { type: "concede" } });
    b.send({ type: "action", action: { type: "concede" } });
    expect(reports).toHaveLength(0);
    expect(botGames).toHaveLength(1);
    expect(botGames[0]!.log.finished).toBe(true);
    host.stopBots();
  });
});

describe("signalement et revanche", () => {
  function table() {
    const reports: GameReport[] = [];
    const host = new GameHost({ hostKey: "secret", seed: 5, botDelayMs: null, onGameOver: (r) => reports.push(r) });
    const alice = new Conn(host, "a");
    const bruno = new Conn(host, "b");
    alice.hello("Alice", { hostKey: "secret" });
    bruno.hello("Bruno");
    alice.send({ type: "setDeck", deck: fakeDeck("Alice") });
    bruno.send({ type: "setDeck", deck: fakeDeck("Bruno") });
    alice.send({ type: "start" });
    alice.send({ type: "action", action: { type: "keepHand" } });
    bruno.send({ type: "action", action: { type: "keepHand" } });
    return { host, alice, bruno, reports };
  }

  it("transmet un signalement de joueur à tous, mais refuse une carte cachée", () => {
    const { host, alice, bruno } = table();
    const brunoId = bruno.last("welcome").playerId;
    alice.send({ type: "signal", target: { kind: "player", id: brunoId } });
    for (const c of [alice, bruno]) {
      const s = c.last("signal");
      expect(s.fromName).toBe("Alice");
      expect(s.target).toEqual({ kind: "player", id: brunoId });
    }
    const hidden = host.state!.players[brunoId]!.zones.hand[0]!;
    alice.send({ type: "signal", target: { kind: "card", id: hidden } });
    expect(alice.last("error").message).toMatch(/visibles de tous/);
    expect(bruno.received.filter((m) => m.type === "signal")).toHaveLength(1);
  });

  it("lance la revanche quand tous les joueurs l'ont demandée : mêmes decks, nouvelle partie", () => {
    const { host, alice, bruno, reports } = table();
    alice.send({ type: "rematch" });
    expect(alice.last("error").message).toMatch(/terminée/);
    const firstId = host.gameId;
    bruno.send({ type: "action", action: { type: "concede" } });
    expect(reports).toHaveLength(1);
    alice.send({ type: "rematch" });
    expect(alice.last("lobby").lobby.rematch).toEqual([alice.last("welcome").playerId]);
    expect(host.state!.turn.number).toBeGreaterThanOrEqual(1);
    bruno.send({ type: "rematch" });
    expect(host.gameId).not.toBe(firstId);
    const state = host.state!;
    expect(state.players[alice.last("welcome").playerId]!.life).toBeGreaterThan(0);
    expect(Object.values(state.players).every((p) => p.lostReason === undefined)).toBe(true);
    expect(alice.last("lobby").lobby.rematch).toBeUndefined();
    // La nouvelle partie repart de zéro et son résultat est remis à son tour.
    alice.send({ type: "action", action: { type: "keepHand" } });
    bruno.send({ type: "action", action: { type: "keepHand" } });
    alice.send({ type: "action", action: { type: "concede" } });
    expect(reports).toHaveLength(2);
    expect(reports[1]!.summary.id).not.toBe(reports[0]!.summary.id);
    expect(reports[1]!.summary.winners).toEqual(["Bruno"]);
  });
});
