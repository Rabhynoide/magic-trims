import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CentralClient, chooseBotAction, GameClient, type ResolvedDeck } from "@magic-trims/core";
import { fakeCard } from "../../host/test/helpers.js";
import precons from "../../app/src/renderer/src/data/precons.json";
import { donneesProgression } from "../src/progression.js";
import { startServeur, type Serveur } from "../src/serveur.js";

const serveurs: Serveur[] = []; const clients: GameClient[] = [];
afterEach(async () => { for (const c of clients.splice(0)) c.close(); for (const s of serveurs.splice(0)) await s.close(); });
const fakeDiscord = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = String(url);
  if (u.endsWith("/oauth2/token")) return new Response(JSON.stringify({ access_token: `at-${new URLSearchParams(String(init?.body)).get("code")!.slice(5)}` }));
  const id = /Bearer at-(.+)/.exec(String((init?.headers as Record<string, string>).Authorization))![1]!;
  if (u.includes("/guilds/")) return new Response(JSON.stringify({ nick: null, roles: [] }));
  return new Response(JSON.stringify({ id, username: `user${id}`, global_name: null }));
}) as typeof fetch;
/** Joueur automatique : passe ses tours sans jamais jouer ; le bot (créatures 5/5) l'élimine en une dizaine de tours. */
const forest = () => fakeCard("Forest", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0 });
const deckDe = (pid: string): ResolvedDeck => {
  const d = (precons as any).decks.find((x: any) => x.id === pid);
  const nom = (l: string) => /^(\d+) (.+?)(?: \([a-z0-9]+\) \S+)?$/.exec(l)!;
  return { commanders: d.commanders.map((l: string) => fakeCard(nom(l)[2]!, { typeLine: "Legendary Creature — X" })), cards: d.cards.map((l: string) => { const m = nom(l); return { card: fakeCard(m[2]!, /^(Plains|Island|Swamp|Mountain|Forest|Wastes)$/.test(m[2]!) ? { typeLine: "Basic Land — " + m[2], manaCost: "", manaValue: 0 } : {}), quantity: Number(m[1]) }; }) };
};

async function partie(botCartes: number, niveau: "facile" | "expert", issueAttendue: string, piecesAttendues: number, botAbandonne = false) {
  const dataDir = await mkdtemp(join(tmpdir(), "mt-bot-"));
  const serveur = await startServeur({ port: 0, hostname: "127.0.0.1", dataDir, maxTables: 2, languesCartes: ["fr"], traductionsDeFond: false, trustProxy: false, version: "test", adminKey: "cle-admin-assez-longue-pour-le-test", discord: { clientId: "cid", clientSecret: "secret", fetch: fakeDiscord }, progression: donneesProgression() });
  serveurs.push(serveur);
  const url = `http://127.0.0.1:${serveur.port}`;
  const g = serveur.store.createGroup("Amis", { guildId: "G1" });
  const c = new CentralClient({ url }); const st = await c.authStart();
  await fetch(`${url}/api/auth/callback?state=${new URL(st.url).searchParams.get("state")}&code=code-1`);
  const j = await c.join(g.id, "Alice", { auth: { state: st.state, secret: st.secret } });
  const cc = new CentralClient({ url, token: j.token });
  const dep = serveur.store.progression!.etat(serveur.store.discordIdOf(j.member.id)!).departs[0]!.id;
  await cc.campagneDepart("d", dep);
  const t = (await cc.createTable(true)) as any;
  const a = new GameClient({ url: `ws://127.0.0.1:${serveur.port}/tables/${t.id}`, name: "Alice", autoReconnect: false, auth: j.token });
  clients.push(a);
  const { playerId: me } = await a.connect();
  a.setDeck(deckDe(dep));
  await vi.waitFor(() => expect(a.lobby?.players.every((p) => p.deck)).toBe(true));
  const bot: ResolvedDeck = { commanders: [fakeCard("Bot Commander", { typeLine: "Legendary Creature — X", colors: ["G"], colorIdentity: ["G"] })], cards: botCartes === 250 ? [{ card: forest(), quantity: 50 }, ...Array.from({ length: 49 }, (_, i) => ({ card: fakeCard(`Bear ${i}`, { typeLine: "Creature — Bear", manaCost: "{G}", manaValue: 1, power: "5", toughness: "5", colors: ["G"], colorIdentity: ["G"] }), quantity: 1 }))] : [{ card: forest(), quantity: 99 }] };
  a.addBot(bot, niveau);
  await vi.waitFor(() => expect(a.lobby?.players.length).toBe(2));
  const gains: any[] = []; a.on("campaignGains", (m) => gains.push(m));
  a.on("botTurn", (t) => { const act = botAbandonne ? ({ type: "concede" } as const) : chooseBotAction(t.state, t.botId); if (act) a.sendBotAction(t.botId, t.version, act); });
  // Un état reçu pendant qu'une action attend sa réponse n'est pas perdu : il est traité juste après. Sinon la partie se fige
  // quand le bot garde sa main pendant que l'hôte refuse notre « passTurn » venu trop tôt (vu en CI).
  let busy = false; let enAttente = false;
  const pump = async () => {
    if (busy) { enAttente = true; return; }
    const v = a.view; if (!v || v.outcome?.winners?.length) return; busy = true;
    try {
      if (!v.players[me]!.handKept) await a.act({ type: "keepHand" });
      else if (v.priority?.playerId === me && v.turn.activePlayerId !== me) await a.act({ type: "passPriority" } as never);
      else if (v.turn.activePlayerId === me) {
        const n = v.players[me]!.handSizeDiscards ?? 0;
        if (n > 0) await a.act({ type: "discardToHandSize", cardIds: v.players[me]!.zones.hand.slice(-n).map((c) => (c as { instanceId: string }).instanceId) });
        else await a.act({ type: "passTurn" });
      }
    } finally { busy = false; }
    if (enAttente) { enAttente = false; void pump(); }
  };
  a.on("state", () => void pump());
  a.start();
  await vi.waitFor(() => expect(gains.length).toBeGreaterThan(0), { timeout: 100_000, interval: 500 });
  const e = (await fetch(`${url}/api/campagne`, { headers: { Authorization: `Bearer ${j.token}` } }).then((r) => r.json())) as any;
  expect(gains[0].gains[0]).toMatchObject({ issue: issueAttendue, pieces: piecesAttendues });
  expect(e.pieces).toBe(piecesAttendues);
  // La partie contre le bot entre dans l'historique de Campagne, avec les pièces gagnées, mais pas dans la liste
  // que lisent les applis d'avant (elles la mêleraient à la Partie libre).
  await vi.waitFor(async () => expect(await cc.campagneHistorique()).toHaveLength(1));
  const [jouee] = await cc.campagneHistorique();
  expect(jouee).toMatchObject({ campagne: true, bots: true, gain: piecesAttendues });
  expect(jouee!.players.find((p) => p.name === "Alice")!.member).toBe(j.member.id);
  expect(jouee!.players.some((p) => p.bot)).toBe(true);
  expect(await cc.gameLog(jouee!.id)).not.toBe("");
  expect(await cc.listGames()).toEqual([]);
  if (issueAttendue === "victoire") expect(e.elo.elo).toBeGreaterThan(1000);
  else expect(e.elo.elo).toBeLessThan(1000);
}
// Un joueur battu par un bot (et pas parti) touche la défaite (50 pièces contre un bot Facile), pas l'abandon (0) :
// le moteur marque « parti » tout joueur éliminé, l'hôte ne compte comme abandon que la concession demandée.
describe("partie de Campagne contre un bot", () => {
  it("un joueur éliminé par le bot touche la défaite, pas l'abandon", async () => {
    await partie(250, "facile", "defaite", 50);
  }, 120_000);

  it("un joueur qui bat le bot (qui abandonne) touche la victoire : 100 pièces contre un bot Facile", async () => {
    await partie(99, "facile", "victoire", 100, true);
  }, 60_000);
});
