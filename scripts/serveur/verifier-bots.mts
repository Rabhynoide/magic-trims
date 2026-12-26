// Vérifie les bots des tables du serveur maison Magic Trims (lot 3 des parties en ligne), de bout en bout, à travers
// BunkerWeb : le serveur ne fait pas réfléchir les bots, il confie chaque décision à l'appli du créateur de la table
// avec la partie telle que le bot la voit, jamais les mains des autres joueurs.
//
// Le script se connecte avec Discord comme l'appli (un lien à ouvrir dans le navigateur), ouvre ta table (ou reprend
// celle qui n'a pas commencé), s'y assied avec un préconstruit, ajoute un bot « facile », lance la partie et joue
// le rôle de ton appli : il fait réfléchir le bot sur ce qu'il reçoit et renvoie ses coups. Il vérifie que la partie
// reçue pour le bot ne contient pas ta main, que les coups sont acceptés, puis concède (la table se ferme seule
// 5 minutes plus tard, la partie n'entre pas dans l'historique : il y a un bot) et retire l'appareil créé.
//
//   npx tsx scripts/serveur/verifier-bots.mts https://mtg.exemple.org [--groupe "Nom du groupe"] [--decks "Blame Game,Creative Energy"] [--coups 12]
//
// Depuis le dépôt (comme les benchmarks de bots) : les decks sont lus dans le bulk Oracle de Scryfall en cache
// (téléchargé au premier lancement). Node 22 ou plus. Le salon Discord des annonces reçoit « … ouvre une table en
// ligne » si la table est neuve.
import { parseArgs } from "node:util";
import { chooseBotAction, GameClient, stateFromView, timeoutAction, type GameAction, type GameView, type LobbyState, type ServerMessage } from "../../packages/core/src/index.ts";
import { loadDecks, specFromArg } from "../bots/commun.mts";
import { api, bilan, connexionDiscord, ko, ok, retirerAppareil, sante } from "./commun.mjs";

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    groupe: { type: "string" },
    decks: { type: "string", default: "Blame Game,Creative Energy" },
    coups: { type: "string", default: "12" },
  },
});
const base = new URL(positionals[0] ?? "");
const APPAREIL = "Vérification des bots";
const coupsVoulus = Number(opt.coups);
type BotTurn = Extract<ServerMessage, { type: "botTurn" }>;

console.log(`Vérification des bots de ${base.origin}\n`);
const etat = await sante(base);
if (etat.protocol < 3) {
  ko(`Le serveur parle le protocole ${etat.protocol} : il n'a pas encore les bots pilotés (protocole 3). Mets l'image à jour.`);
  process.exit(1);
}
const { decks } = await loadDecks(opt.decks!.split(",").map((s) => s.trim()).slice(0, 2).map(specFromArg));
if (decks.length < 2) {
  ko("Il faut deux decks (--decks \"Deck du joueur,Deck du bot\").");
  process.exit(1);
}
ok(`Decks : ${decks[0]!.name} (toi), ${decks[1]!.name} (bot)`);

const { token, deviceId, member } = await connexionDiscord(base, APPAREIL, opt.groupe);
let client: GameClient | null = null;
try {
  const ouverte = await api(base, "POST", "/api/tables", { token });
  if (ouverte.status !== 200 && ouverte.status !== 201) throw new Error(`Ouverture d'une table : réponse ${ouverte.status} ${ouverte.json?.error ?? ""}`);
  const tableId: string = ouverte.json.id;
  const liste = await api(base, "GET", "/api/tables", { token });
  const deja = (liste.json?.tables ?? []).find((t: { id: string; started: boolean }) => t.id === tableId);
  if (deja?.started) throw new Error("Ta table a déjà une partie en cours : termine-la (ou attends qu'elle se ferme) puis relance le script.");
  ok(ouverte.json.existing ? `Ta table déjà ouverte est reprise (${tableId.slice(0, 4)}…)` : `Table ouverte (${tableId.slice(0, 4)}…)`);

  const c = new GameClient({ url: `${base.origin.replace(/^http/, "ws")}/tables/${tableId}`, name: member.name, auth: token, autoReconnect: false });
  client = c;
  const { playerId } = await c.connect();
  const attendreSalon = (pred: (l: LobbyState) => boolean, ms: number) =>
    new Promise<LobbyState>((resolve, reject) => {
      if (c.lobby && pred(c.lobby)) return resolve(c.lobby);
      const timer = setTimeout(() => {
        off();
        reject(new Error("pas de réponse du salon"));
      }, ms);
      const off = c.on("lobby", (l) => {
        if (!pred(l)) return;
        clearTimeout(timer);
        off();
        resolve(l);
      });
    });
  const erreurs: string[] = [];
  c.on("error", (e) => erreurs.push(e.message));

  // Salon : son deck, puis un bot « facile » (le deck est vérifié auprès de Scryfall par le serveur : quelques secondes).
  c.setDeck(decks[0]!.deck);
  await attendreSalon((l) => !!l.players.find((p) => p.id === playerId)?.deck, 30_000);
  if (!c.lobby!.players.some((p) => p.isBot)) c.addBot(decks[1]!.deck, "facile");
  const salon = await attendreSalon((l) => l.players.some((p) => p.isBot && p.deck), 30_000).catch(() => null);
  const bot = salon?.players.find((p) => p.isBot);
  if (!bot) throw new Error(`Ajout du bot refusé : ${erreurs.at(-1) ?? "pas de réponse"}`);
  if (bot.pilotId === playerId) ok("Le salon dit que le bot est joué par ton appli");
  else ko(`Pilote du bot dans le salon : ${bot.pilotId ?? "aucun"} (attendu : toi)`);

  // Partie : le script joue ton appli (il fait réfléchir le bot et joue l'action par défaut pour toi).
  let vue: GameView | null = null;
  c.on("state", (v) => (vue = v));
  let recus = 0;
  let octets = 0;
  let fuite: string | null = null;
  let dernierBot = -1;
  c.on("botTurn", (t: BotTurn) => {
    recus++;
    octets += JSON.stringify(t).length;
    const mienne = vue ? vue.players[playerId]!.zones.hand.flatMap((card) => (card.hidden ? [] : [vue!.cardData[card.cardId]?.name ?? ""])) : [];
    // Ses cartes en main ne doivent pas figurer dans ce que reçoit l'appli qui pilote (sauf une carte du même nom visible ailleurs).
    const publiques = new Set(Object.values(t.state.cards).filter((card) => card.zone !== "hand" && card.zone !== "library").map((card) => t.state.cardData[card.cardId]?.name));
    const vues = new Set(Object.values(t.state.cardData).map((d) => d.name));
    for (const nom of mienne) if (nom && vues.has(nom) && !publiques.has(nom) && !decks[1]!.deck.cards.some((e) => e.card.name === nom)) fuite ??= nom;
    for (const card of Object.values(t.state.cards)) if (card.ownerId === playerId && card.zone === "hand" && card.cardId !== "carte-cachee") fuite ??= `carte ${card.instanceId}`;
    const action = chooseBotAction(t.state, t.botId);
    dernierBot = t.version;
    c.sendBotAction(t.botId, t.version, action);
  });
  c.start();
  const debut = Date.now();
  while (Date.now() - debut < 120_000) {
    await new Promise((r) => setTimeout(r, 300));
    const v = vue as GameView | null;
    if (!v) continue;
    if (recus >= coupsVoulus && dernierBot < v.version) break;
    if (v.outcome.winners) break;
    // Pour toi : l'action par défaut (garder sa main, passer la priorité, passer le tour).
    let mine: GameAction | null = null;
    try {
      mine = timeoutAction(stateFromView(v), playerId);
    } catch {
      mine = v.priority?.playerId === playerId ? { type: "passPriority" } : null;
    }
    if (mine) await c.act(mine);
  }
  const v = vue as GameView | null;
  if (!v) throw new Error(`La partie n'a pas commencé : ${erreurs.at(-1) ?? "pas de réponse"}`);
  if (recus >= Math.min(coupsVoulus, 3)) ok(`${recus} décisions du bot confiées à ton appli (${Math.round(octets / recus / 1024)} Ko par envoi, avant compression)`);
  else ko(`Seulement ${recus} décision(s) du bot reçue(s) en 2 minutes`);
  if (fuite) ko(`La partie reçue pour le bot contient ta main (${fuite})`);
  else ok("La partie reçue pour le bot ne contient pas ta main");
  const refus = v.log.filter((e) => /action par défaut \((coup refusé|coup illisible|son pilote n'a pas répondu)/.test(e.message));
  if (refus.length === 0) ok(`Coups du bot acceptés par le serveur (partie au tour ${v.turn.number})`);
  else ko(`Action par défaut jouée pour le bot : ${refus.map((e) => e.message).join(" / ")}`);

  // Fin : on concède ; la partie avec un bot n'entre pas dans l'historique, la table se ferme dans 5 minutes.
  const fin = await c.act({ type: "concede" });
  if (fin.ok) ok("Abandon accepté : la table se fermera seule dans 5 minutes");
  else ko(`Abandon refusé : ${fin.error}`);
} catch (err) {
  ko(err instanceof Error ? err.message : String(err));
} finally {
  client?.close();
  await retirerAppareil(base, token, deviceId, APPAREIL);
}

bilan();
