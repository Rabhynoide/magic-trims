import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GameClient } from "../src/client.js";

/** WebSocket de test : ouvert tout de suite, il ne répond que si `repond` est vrai. */
class FauxSocket {
  readyState = 1;
  repond = true;
  envois: string[] = [];
  onopen: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  send(data: string) {
    const type = (JSON.parse(data) as { type: string }).type;
    this.envois.push(type);
    if (!this.repond) return;
    if (type === "hello") this.recoit({ type: "welcome", playerId: "p1", token: "t", isHost: false });
    if (type === "ping") this.recoit({ type: "pong" });
  }
  recoit(msg: object) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
  /** Coupure silencieuse : `close` ne déclenche aucun événement, comme un navigateur qui attend l'autre bout. */
  close() {
    this.readyState = 2;
  }
}

describe("connexion d'un joueur à une table", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  async function assis(accueil = true) {
    const sockets: FauxSocket[] = [];
    const client = new GameClient({
      url: "ws://test",
      name: "Alice",
      createSocket: () => {
        const s = new FauxSocket();
        s.repond = accueil || sockets.length === 0;
        sockets.push(s);
        queueMicrotask(() => s.onopen?.({}));
        return s;
      },
    });
    const coupures: boolean[] = [];
    client.on("disconnected", (d) => coupures.push(d.willReconnect));
    await client.connect();
    return { client, sockets, coupures };
  }

  it("garde la connexion tant que l'hôte répond", async () => {
    const { client, sockets, coupures } = await assis();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(sockets).toHaveLength(1);
    expect(coupures).toEqual([]);
    client.close();
    const envois = sockets[0]!.envois.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets[0]!.envois).toHaveLength(envois);
  });

  it("coupure silencieuse : la connexion est tenue pour perdue en 30 s, puis reprise", async () => {
    const { client, sockets, coupures } = await assis();
    sockets[0]!.repond = false;
    const action = client.act({ type: "passPriority" });
    await vi.advanceTimersByTimeAsync(31_000);
    expect(coupures).toEqual([true]);
    expect((await action).ok).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sockets).toHaveLength(2);
    expect(sockets[1]!.envois[0]).toBe("hello");
    client.close();
  });

  it("un hôte qui ouvre puis referme aussitôt est rappelé de moins en moins souvent", async () => {
    const { client, sockets } = await assis(false);
    sockets[0]!.onclose?.({});
    for (let s = 0; s < 60; s++) {
      await vi.advanceTimersByTimeAsync(1_000);
      const dernier = sockets.at(-1)!;
      if (dernier.envois.length > 0) dernier.onclose?.({});
    }
    // 1, 2, 4, 8, puis 10 s : une dizaine d'essais au plus en une minute, pas soixante.
    expect(sockets.length).toBeLessThan(12);
    client.close();
  });
});
