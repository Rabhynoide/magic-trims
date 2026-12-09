// Profil d'une série de parties du bot « test » dans le thread courant (sans threads) :
//   node --import tsx --cpu-prof --cpu-prof-dir=/tmp/prof scripts/bots/profil.mts "Blame Game,Creative Energy,Timey" 4 1375608305 [bot]
import { playBotGame, type BotKind } from "../../packages/core/src/index.ts";
import { loadDecks, specFromArg } from "./commun.mts";
const [d, n, s, bot] = process.argv.slice(2);
const { decks } = await loadDecks(d!.split(",").map(specFromArg));
const kind = (bot ?? "test") as BotKind;
const t0 = Date.now();
let actions = 0;
for (let i = 0; i < Number(n); i++) {
  const r = playBotGame({ decks, seed: Number(s) + i, bots: decks.map(() => kind) });
  actions += r.result.actions;
}
const ms = Date.now() - t0;
console.log(`${kind} : ${actions} actions en ${ms} ms = ${(ms / actions).toFixed(2)} ms/action`);
