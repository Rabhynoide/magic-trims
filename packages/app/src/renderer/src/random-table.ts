import { deckBracket, deckFullySupported, drawRandomDecks, type GameModeType, type PlayerId, type RandomDecksConfig, type ResolvedDeck, type SharedDeck } from "@magic-trims/core";
import { loadPreconOracle, loadPrecons, preconBracket, preconCommanders, preconIssues, preconSupport, preconText, savedPrecon, type Precon } from "./precons";

/** Un deck que le tirage peut donner : préconstruit (cartes cherchées au tirage) ou deck de la communauté. */
export type RandomCandidate = { kind: "precon"; id: string; name: string; precon: Precon } | { kind: "community"; id: string; name: string; deck: ResolvedDeck };

/**
 * Les decks de la réserve choisie, de la tranche choisie et gérés à 100 % par le moteur. Les préconstruits sont jugés
 * sur le texte Oracle embarqué (même calcul que la colonne « Auto ») ; leur deck réel est revérifié au tirage.
 */
export async function randomCandidates(config: RandomDecksConfig, community: SharedDeck[]): Promise<RandomCandidate[]> {
  const [file, oracle] = await Promise.all([loadPrecons(), loadPreconOracle()]);
  const out: RandomCandidate[] = [];
  for (const p of file.decks) {
    await laisserRespirer();
    const s = preconSupport(p, oracle);
    if (s.total === 0 || s.full !== s.total) continue;
    if (preconBracket(p, oracle).bracket !== config.bracket) continue;
    out.push({ kind: "precon", id: p.id, name: p.name, precon: p });
  }
  if (config.pool === "preconsCommunity") {
    for (const d of community) {
      if (deckFullySupported(d.deck) && deckBracket(d.deck).bracket === config.bracket) out.push({ kind: "community", id: d.id, name: d.name, deck: d.deck });
    }
  }
  return out;
}

/** Le deck d'un candidat : copie déjà dans « Mes decks », sinon cartes cherchées sur Scryfall (sans l'ajouter à « Mes decks »). */
async function resolveCandidate(c: RandomCandidate): Promise<ResolvedDeck | null> {
  if (c.kind === "community") return c.deck;
  const saved = savedPrecon(c.precon);
  if (saved) return saved.deck;
  const api = window.magic;
  if (!api) return null;
  const result = await api.importDeck(preconText(c.precon));
  return result.unresolved.length > 0 ? null : result.deck;
}

/**
 * Tire un deck pour chaque joueur, tous différents tant que la réserve suffit. Un préconstruit dont le deck réel n'est
 * pas de la tranche ou pas géré à 100 % (carte introuvable, texte Scryfall différent) est écarté et remplacé.
 */
export async function drawDecksFor(
  players: PlayerId[],
  candidates: RandomCandidate[],
  bracket: number,
): Promise<{ playerId: PlayerId; name: string; deck: ResolvedDeck }[]> {
  let pool = [...candidates];
  const resolved = new Map<string, ResolvedDeck>();
  const out: { playerId: PlayerId; name: string; deck: ResolvedDeck; id: string }[] = [];
  let order = drawRandomDecks(pool, players.length);
  for (let i = 0; i < players.length; ) {
    if (pool.length === 0) throw new Error(`Aucun deck de la tranche ${bracket} géré à 100 % dans cette réserve.`);
    const c = order[i]!;
    let deck = resolved.get(c.id) ?? null;
    if (!deck) {
      deck = await resolveCandidate(c).catch(() => null);
      if (deck && (!deckFullySupported(deck) || deckBracket(deck).bracket !== bracket)) deck = null;
      if (!deck) {
        // Écarté : on refait le tirage des places restantes sans lui (les places déjà tirées restent).
        pool = pool.filter((p) => p.id !== c.id);
        const taken = new Set(out.map((o) => o.id));
        const rest = pool.filter((p) => !taken.has(p.id));
        order = [...order.slice(0, i), ...drawRandomDecks(rest.length >= players.length - i ? rest : pool, players.length - i)];
        continue;
      }
      resolved.set(c.id, deck);
    }
    out.push({ playerId: players[i]!, name: c.name, deck, id: c.id });
    i++;
  }
  return out.map(({ id: _id, ...rest }) => rest);
}

/**
 * Préconstruit au hasard pour un bot (salon de Campagne) : géré à 100 %, légal dans le mode, dans la limite de tranche
 * de la table, et de préférence pas déjà à table (`pris` : commandants, comme dans le salon).
 */
export async function drawBotDeck(mode: GameModeType, maxBracket: number | undefined, pris: string[]): Promise<ResolvedDeck> {
  const [file, oracle] = await Promise.all([loadPrecons(), loadPreconOracle()]);
  const max = maxBracket ?? 5;
  const legaux = melanger(file.decks.filter((p) => !preconIssues(p, mode).some((i) => i.level === "error")));
  // Dans l'ordre du tirage, d'abord les decks absents de la table : l'analyse (coûteuse) s'arrête au premier qui convient.
  const ordre = [...legaux.filter((p) => !pris.includes(preconCommanders(p))), ...legaux.filter((p) => pris.includes(preconCommanders(p)))];
  let essais = 0;
  for (const precon of ordre) {
    await laisserRespirer();
    const s = preconSupport(precon, oracle);
    if (s.total === 0 || s.full !== s.total || preconBracket(precon, oracle).bracket > max) continue;
    // Quelques essais : le deck réel (cartes de Scryfall) peut différer du texte embarqué.
    const deck = await resolveCandidate({ kind: "precon", id: precon.id, name: precon.name, precon }).catch(() => null);
    if (deck && deckFullySupported(deck) && deckBracket(deck).bracket <= max) return deck;
    if (++essais >= 5) break;
  }
  throw new Error("aucun préconstruit jouable n'a pu être préparé (vérifie ta connexion à Internet).");
}

/** Rend la main à l'écran entre deux decks : analyser les 186 d'une traite figeait l'appli plusieurs secondes. */
function laisserRespirer(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Copie mélangée (Fisher-Yates) : chaque ordre est aussi probable. */
function melanger<T>(liste: readonly T[]): T[] {
  const out = [...liste];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
