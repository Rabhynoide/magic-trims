import { afterEach, describe, expect, it, vi } from "vitest";
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from "@magic-trims/core";
import { GameHost, type ConnectionIdentity, type GameHostOptions } from "../src/game-host.js";
import type { OptionsCampagne, ResultatCampagne } from "../src/campagne.js";
import { fakeBotDeck, fakeDeck } from "./helpers.js";

class Conn {
  received: ServerMessage[] = [];
  constructor(readonly host: GameHost, readonly id: string, identity: ConnectionIdentity) {
    host.connect(id, (msg) => this.received.push(structuredClone(msg)), identity);
  }
  send(msg: ClientMessage) {
    this.host.receive(this.id, msg);
  }
  last<T extends ServerMessage["type"]>(type: T): Extract<ServerMessage, { type: T }> {
    return this.received.filter((m) => m.type === type).at(-1) as Extract<ServerMessage, { type: T }>;
  }
  gains() {
    return this.received.filter((m): m is Extract<ServerMessage, { type: "campaignGains" }> => m.type === "campaignGains");
  }
}

const NOMS = ["Alice", "Bruno", "Chloé", "David"];

function campagne(count: number, extra: Partial<OptionsCampagne> = {}, options: Partial<GameHostOptions> = {}) {
  vi.useFakeTimers();
  const declares: ResultatCampagne[] = [];
  const campaign: OptionsCampagne = {
    cartesManquantes: () => [],
    declarer: (r) => {
      declares.push(r);
      return r.joueurs.map((j) => ({ account: j.account, pieces: j.issue === "abandon" ? 0 : j.issue === "victoire" ? 300 : 100 }));
    },
    ...extra,
  };
  const host = new GameHost({ hostKey: "k", hostAccount: "m0", seed: 5, botDelayMs: null, campaign, campaignRetryMs: 1_000, ...options });
  const conns = NOMS.slice(0, count).map((name, i) => new Conn(host, `c${i}`, { account: `m${i}`, name }));
  conns.forEach((c, i) => c.send({ type: "hello", protocol: PROTOCOL_VERSION, name: NOMS[i]! }));
  return { host, conns, declares, campaign };
}

function lancer(host: GameHost, conns: Conn[]) {
  conns.forEach((c, i) => {
    c.send({ type: "setDeck", deck: fakeDeck(NOMS[i]!) });
    c.send({ type: "setReady", ready: true });
  });
  conns[0]!.send({ type: "start" });
  for (const c of conns) c.send({ type: "action", action: { type: "keepHand" } });
}

describe("parties Campagne", () => {
  afterEach(() => vi.useRealTimers());

  it("la table est Campagne, et un client ne peut pas changer ça", () => {
    const { conns } = campagne(2);
    expect(conns[0]!.last("lobby").lobby.config).toMatchObject({ campagne: true, allowIllegalDecks: false });
    conns[0]!.send({ type: "configure", config: { mode: "freeForAll", allowIllegalDecks: true, randomDecks: { pool: "precons", bracket: 2 } as never } });
    expect(conns[0]!.last("lobby").lobby.config).toMatchObject({ campagne: true, allowIllegalDecks: false });
    expect(conns[0]!.last("lobby").lobby.config.randomDecks).toBeUndefined();
  });

  it("refuse un deck avec des cartes absentes de la collection, ou sans compte Campagne", () => {
    const { conns } = campagne(2, { cartesManquantes: (account, noms) => (account === "m1" ? null : noms.filter((n) => n.endsWith("Card 3"))) });
    conns[0]!.send({ type: "setDeck", deck: fakeDeck("Alice") });
    expect(conns[0]!.last("error").message).toContain("Cartes absentes de ta collection : Alice Card 3");
    conns[1]!.send({ type: "setDeck", deck: fakeDeck("Bruno") });
    expect(conns[1]!.last("error").message).toContain("préconstruit de départ");
  });

  it("deux joueurs : abandon en jeu = 0, celui qui reste gagne, une seule déclaration", () => {
    const { host, conns, declares } = campagne(2);
    lancer(host, conns);
    conns[1]!.send({ type: "action", action: { type: "concede" } });
    expect(declares).toHaveLength(1);
    expect(declares[0]!.joueurs.map((j) => [j.account, j.issue])).toEqual([["m0", "victoire"], ["m1", "abandon"]]);
    expect(conns[0]!.gains()[0]!.gains.map((g) => g.pieces)).toEqual([300, 0]);
    // Rien de plus après un nouvel événement.
    conns[0]!.send({ type: "chat", text: "gg" });
    expect(declares).toHaveLength(1);
    // Une reconnexion revoit les gains.
    const retour = new Conn(host, "c1bis", { account: "m1", name: "Bruno" });
    retour.send({ type: "hello", protocol: PROTOCOL_VERSION, name: "Bruno" });
    expect(retour.gains()).toHaveLength(1);
  });

  it("contre un bot : un seul humain, niveau du bot transmis", () => {
    const { host, conns, declares } = campagne(1);
    conns[0]!.send({ type: "addBot", level: "expert", deck: fakeBotDeck("Bot") } as never);
    conns[0]!.send({ type: "setDeck", deck: fakeDeck("Alice") });
    conns[0]!.send({ type: "setReady", ready: true });
    conns[0]!.send({ type: "start" });
    conns[0]!.send({ type: "action", action: { type: "keepHand" } });
    conns[0]!.send({ type: "action", action: { type: "concede" } });
    expect(declares).toHaveLength(1);
    expect(declares[0]!.joueurs).toMatchObject([{ account: "m0", issue: "abandon" }]);
    expect(declares[0]!.bots).toEqual(["expert"]);
    expect(host.campaignPending).toBe(false);
  });

  it("serveur momentanément injoignable : réessaie, sans double versement", () => {
    let panne = true;
    const versements: string[] = [];
    const { host, conns } = campagne(2, {
      declarer: (r) => {
        if (panne) throw new Error("base indisponible");
        versements.push(r.id);
        return r.joueurs.map((j) => ({ account: j.account, pieces: 100 }));
      },
    });
    lancer(host, conns);
    conns[1]!.send({ type: "action", action: { type: "concede" } });
    expect(host.campaignPending).toBe(true);
    expect(conns[0]!.gains()).toHaveLength(0);
    vi.advanceTimersByTime(1_000);
    expect(host.campaignPending).toBe(true);
    panne = false;
    vi.advanceTimersByTime(1_000);
    expect(host.campaignPending).toBe(false);
    expect(versements).toHaveLength(1);
    expect(conns[0]!.gains()).toHaveLength(1);
    vi.advanceTimersByTime(10_000);
    expect(versements).toHaveLength(1);
  });

  it("partie arrêtée par vote : l'absent abandonne, le dernier humain en jeu gagne", () => {
    const { host, conns, declares } = campagne(2, {}, { disconnectVote: { graceMs: 30_000, retryMs: 300_000, onEnd: () => {} } });
    lancer(host, conns);
    host.disconnect("c1");
    vi.advanceTimersByTime(30_000);
    conns[0]!.send({ type: "vote", choice: "terminer" });
    expect(declares).toHaveLength(1);
    expect(declares[0]!.joueurs.map((j) => [j.account, j.issue])).toEqual([["m0", "victoire"], ["m1", "abandon"]]);
  });

  it("vote à trois : un absent, deux joueurs encore en jeu = défaite pour eux (pas de vainqueur)", () => {
    const { host, conns, declares } = campagne(3, {}, { disconnectVote: { graceMs: 30_000, retryMs: 300_000, onEnd: () => {} } });
    lancer(host, conns);
    host.disconnect("c2");
    vi.advanceTimersByTime(30_000);
    conns[0]!.send({ type: "vote", choice: "terminer" });
    conns[1]!.send({ type: "vote", choice: "terminer" });
    expect(declares[0]!.joueurs.map((j) => j.issue)).toEqual(["defaite", "defaite", "abandon"]);
  });

  it("une table libre ne déclare rien", () => {
    vi.useFakeTimers();
    const declarer = vi.fn();
    const host = new GameHost({ hostKey: "k", hostAccount: "m0", seed: 5, botDelayMs: null });
    const conns = ["Alice", "Bruno"].map((name, i) => new Conn(host, `c${i}`, { account: `m${i}`, name }));
    conns.forEach((c, i) => c.send({ type: "hello", protocol: PROTOCOL_VERSION, name: NOMS[i]! }));
    lancer(host, conns);
    conns[1]!.send({ type: "action", action: { type: "concede" } });
    expect(declarer).not.toHaveBeenCalled();
    expect(conns[0]!.gains()).toHaveLength(0);
  });
});
