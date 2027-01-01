/**
 * Bot « test » des benchmarks de bugs : le bot simple, plus des lancers d'éphémères et de rituels et des activations de
 * capacités à des moments et avec des cibles variés (choisis au hasard parmi les coups que le moteur accepte). Le bot
 * simple ne lance que des permanents ; sans ce mode, Swords to Plowshares, Harmonize, Blasphemous Act… ne sont jamais
 * exercés par les benchmarks. Ce n'est pas un bot pour jouer : il ne sert qu'à faire passer les cartes dans le moteur.
 * Le bot simple et les autres bots ne sont pas touchés (le coût n'existe qu'avec `--ia test`).
 */
import { declarationAttendue } from "../declaration.js";
import type { GameAction } from "../actions.js";
import { chooseBotAction, holdsManaForAttackTax } from "../bot.js";
import { isActivePlayer } from "../modes.js";
import { withLayerScope } from "../layers.js";
import { tryAction } from "../reducer.js";
import { abilitiesOfCard } from "../triggers.js";
import { isCreature } from "../combat.js";
import { activeTurnControl } from "../clock.js";
import type { GameState, PlayerId } from "../types.js";
import { testBotExtras, testBotSources, testBotVariantes } from "./coups.js";

/** Coups supplémentaires par joueur et par tour (borne aussi les boucles de capacités qui se dégèlent elles-mêmes). */
const EXTRAS_PAR_TOUR = 8;
const budget = new Map<string, { turn: number; used: number }>();

/** Hasard déterministe (partie rejouable) : dépend de la partie, du tour, de la version de l'état et du joueur. */
function hasard(g: GameState, botId: PlayerId, salt: number): number {
  let h = 2166136261;
  for (const c of `${g.id}|${g.turn.number}|${g.version}|${botId}|${salt}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return (h >>> 0) / 2 ** 32;
}

/** Effet hostile : viser son propre permanent ou son propre joueur avec lui serait se tirer dessus. */
const RE_HOSTILE = /\b(destroy|exile|counter target|deals? [\dX]+ damage|returns? target [^.]*to (its|their) owner'?s? hand|gets? -[\dX]+\/-[\dX]+|loses? [\dX]+ life|sacrifices?)\b/i;
/** Effet de masse : détruit ou exile tout un plateau, le sien compris. */
const RE_BALAYAGE = /\b(destroy|exile) all\b|\ball (creatures|nonland permanents|permanents)\b|\beach creature\b|\beach player sacrifices\b/i;
/** Sous ce total de PV, le bot test ne paie plus de vie pour une capacité (Necropotence, terrains à sacrifier… vidaient le joueur). */
const PV_MINIMUM_CAPACITE = 25;

/**
 * Le bot test ne doit pas se saboter lui-même au point de fausser les benchmarks (Child of Alara : 0 victoire sur 40
 * parce que Swords to Plowshares visait son propre Archon, Damnation et Toxic Deluge tombaient sur un plateau vide,
 * Necropotence payait toute la vie…). Il reste au hasard pour couvrir les cartes, mais écarte ces coups-là :
 * 1. un effet hostile (détruire, exiler, dégâts, contrer…) qui vise son propre permanent, sa propre pile ou lui-même ;
 * 2. un balayage quand il a au moins autant de créatures que ses adversaires réunis ;
 * 3. une capacité qui paie de la vie sous 25 PV ;
 * 4. un sacrifice (coût) d'un permanent qui n'est pas un jeton, une fois sur cinq seulement.
 */
export function coupNuisible(g: GameState, botId: PlayerId, a: GameAction, aleat: number): boolean {
  if (a.type !== "castSpell" && a.type !== "activateAbility") return false;
  const card = g.cards[a.cardId];
  if (!card) return false;
  const data = g.cardData[card.cardId];
  let text = data?.oracleText ?? "";
  let costLife = 0;
  let sacrificeCost = false;
  if (a.type === "activateAbility") {
    try {
      const ab = abilitiesOfCard(g, card).activated[a.index];
      if (ab) {
        text = ab.text;
        costLife = (ab.cost.life ?? 0) + (ab.cost.lifeHalf ? Math.ceil((g.players[botId]?.life ?? 0) / 2) : 0);
        sacrificeCost = !!ab.cost.sacrifice && !ab.cost.sacrificeSelf;
      }
    } catch {
      /* texte de la carte */
    }
  }
  const me = g.players[botId];
  if (costLife > 0 && me && me.life <= PV_MINIMUM_CAPACITE) return true;
  if (sacrificeCost) {
    const donnes = [a.sacrifice, ...(a.type === "activateAbility" ? a.sacrifices ?? [] : [])].filter((x): x is string => !!x);
    if (donnes.some((id) => g.cards[id] && !g.cards[id]!.isToken && g.cards[id]!.zone === "battlefield") && aleat >= 0.2) return true;
  }
  // Final Fortune, Warrior's Oath : un tour de plus, puis la partie est perdue.
  if (a.type === "castSpell" && /\bthat turn's end step, you lose the game\b/i.test(text)) return true;
  const hostile = RE_HOSTILE.test(text) && !/\byou control\b/i.test(text);
  if (hostile && (a.targets ?? []).some((t) => {
    if (t.kind === "player") return t.id === botId;
    const c = g.cards[t.id];
    return !!c && c.controllerId === botId && (c.zone === "battlefield" || c.zone === "stack");
  })) return true;
  if (a.type === "castSpell" && RE_BALAYAGE.test(text)) {
    const compte = (propres: boolean) => Object.values(g.cards).filter((c) => c.zone === "battlefield" && (c.controllerId === botId) === propres && isCreature(g, c)).length;
    if (compte(true) > 0 && compte(true) * 2 >= compte(false)) return true;
  }
  return false;
}

/** Éphémère qui ne se lance que pendant un combat ou le tour d'un adversaire (Take the Bait) : le bot doit garder le mana pour lui (#1167). */
const RE_MOMENT_ADVERSE = /cast this spell only [^.\n]*(opponent's turn|declare attackers step|declare blockers step|during combat)/i;

function ephemeresDeCombat(g: GameState, botId: PlayerId): string[] {
  return g.players[botId]!.zones.hand.filter((id) => {
    const data = g.cardData[g.cards[id]!.cardId];
    return /\bInstant\b/.test(data?.typeLine ?? "") && RE_MOMENT_ADVERSE.test(data?.oracleText ?? "");
  });
}

/** Un tour sur deux, s'il a les terrains pour le payer, il ne dépense pas son mana à son tour : l'éphémère reste lançable chez l'adversaire. */
function gardeSonMana(g: GameState, botId: PlayerId): boolean {
  const cartes = ephemeresDeCombat(g, botId);
  if (cartes.length === 0) return false;
  const terrains = g.players[botId]!.zones.battlefield.filter((id) => /\bLand\b/.test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")).length;
  if (!cartes.some((id) => (g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0) <= terrains)) return false;
  // Décidé une fois par tour (pas à chaque version de l'état), pour que le mana reste vraiment dégagé.
  return hasard({ ...g, version: 0 }, botId, 11) < 0.5;
}

export function chooseTestAction(g: GameState, botId: PlayerId): GameAction | null {
  const base = chooseBotAction(g, botId);
  if (g.priority) return base?.type === "passPriority" ? (reponse(g, botId) ?? base) : base;
  // 508.1, 509.1 : rien d'autre à jouer avant la déclaration attendue.
  if (declarationAttendue(g)) return base;
  // Pendant un combat (attaquants déclarés, étape des attaquants ou des blockers), à son tour comme à celui d'un autre :
  // les éphémères de combat (« cast this spell only during combat », « attacking creature ») n'ont pas d'autre moment.
  const enCombat = (g.turn.step === "declareAttackers" || g.turn.step === "declareBlockers") && !!g.combat && Object.keys(g.combat.attackers).length > 0;
  if (enCombat) {
    // Au tour d'un adversaire, l'éphémère qui n'a que ce moment est lancé dès qu'il peut l'être.
    if (!isActivePlayer(g, botId)) {
      for (const carte of ephemeresDeCombat(g, botId)) {
        const coup = withLayerScope(g, () => testBotVariantes(g, botId, carte, "spells").find((x) => !coupNuisible(g, botId, x, 1) && tryAction(g, { actorId: botId, action: x }).ok));
        if (coup) return coup;
      }
    }
    if (hasard(g, botId, 4) < 0.5) return base;
  } else {
    if (g.turn.step !== "main1" && g.turn.step !== "main2") return base;
    if (!isActivePlayer(g, botId) || activeTurnControl(g)?.controlledId === botId) return base;
    // Mana gardé pour une taxe d'attaque (comme le bot simple) : les coups au hasard attendent la seconde phase principale.
    if (holdsManaForAttackTax(g, botId)) return base;
    // Un terrain d'abord (comme le bot simple) ; sinon, une fois sur deux avant les permanents, sinon quand il n'a plus rien d'autre.
    if (base?.type === "playLand") return base;
    if (gardeSonMana(g, botId)) return base?.type === "castSpell" || base?.type === "activateAbility" ? { type: "nextStep", to: g.turn.step === "main1" ? "declareAttackers" : "cleanup" } : base;
    const passe = base?.type === "nextStep";
    if (!passe && hasard(g, botId, 1) < 0.5) return base;
  }
  const b = budget.get(g.id) ?? { turn: -1, used: 0 };
  if (b.turn !== g.turn.number) { b.turn = g.turn.number; b.used = 0; }
  budget.set(g.id, b);
  if (b.used >= EXTRAS_PAR_TOUR) return base;
  const extra = withLayerScope(g, () => {
    const sources = testBotSources(g, botId);
    // Les sorts d'abord (plus rares), les capacités ensuite ; un choix au hasard dans chaque liste.
    // D'abord une carte (ou capacité) au hasard, puis l'une de ses variantes : sinon les cartes qui ont beaucoup de variantes
    // (X, cibles, modes) éclipsent celles qui n'en ont qu'une (Approach of the Second Sun, Unwind… restaient presque jamais lancées, #507).
    // Seules les variantes de la carte tirée sont essayées ; sans coup légal, on tire la carte suivante (#1169).
    const pick = (quoi: "spells" | "abilities"): GameAction | undefined => {
      const restantes = [...sources[quoi]];
      for (let essai = 0; restantes.length > 0; essai++) {
        const [carte] = restantes.splice(Math.floor(hasard(g, botId, 100 + essai) * restantes.length), 1);
        const variantes = testBotVariantes(g, botId, carte!, quoi).filter((x) => !coupNuisible(g, botId, x, hasard(g, botId, 9)));
        if (variantes.length > 0) return variantes[Math.floor(hasard(g, botId, 2) * variantes.length)];
      }
      return undefined;
    };
    const choisi = hasard(g, botId, 3) < 0.6 ? (pick("spells") ?? pick("abilities")) : (pick("abilities") ?? pick("spells"));
    return choisi && tryAction(g, { actorId: botId, action: choisi }).ok ? choisi : null;
  });
  if (!extra) return base;
  b.used++;
  return extra;
}

/** Probabilité de répondre quand il le peut (contresort, redirection…) : souvent, pour exercer ces cartes, mais pas toujours. */
const REPONSE = 0.6;

/**
 * Réponse à un sort ou une capacité d'un autre joueur au sommet de la pile (Swan Song, Negate, Force of Will, Bolt Bend…) :
 * un sort de sa main, de préférence un qui vise un objet de la pile. Seulement s'il a en main un éphémère ou une carte
 * à flash (sinon le calcul des coups est inutile : les benchmarks restent rapides).
 */
function reponse(g: GameState, botId: PlayerId): GameAction | null {
  if (g.priority?.playerId !== botId) return null;
  const topId = g.stack[g.stack.length - 1];
  const top = topId ? g.cards[topId] : undefined;
  if (!top || top.controllerId === botId) return null;
  const me = g.players[botId]!;
  const instantane = me.zones.hand.some((id) => {
    const data = g.cardData[g.cards[id]!.cardId];
    const faces = data?.faces && data.faces.length > 1 ? data.faces : [data];
    return faces.some((f) => /\bInstant\b/.test(f?.typeLine ?? "")) || (data?.keywords ?? []).includes("Flash");
  });
  if (!instantane || hasard(g, botId, 5) >= REPONSE) return null;
  const b = budget.get(g.id) ?? { turn: -1, used: 0 };
  if (b.turn !== g.turn.number) { b.turn = g.turn.number; b.used = 0; }
  budget.set(g.id, b);
  if (b.used >= EXTRAS_PAR_TOUR) return null;
  const choisi = withLayerScope(g, () => {
    const spells = testBotExtras(g, botId).spells.filter((x) => !coupNuisible(g, botId, x, hasard(g, botId, 9)));
    const surPile = new Set(g.stack);
    const vise = spells.filter((a) => a.type === "castSpell" && (a.targets ?? []).some((t) => t.kind === "card" && surPile.has(t.id)));
    const liste = vise.length > 0 ? vise : spells;
    const cartes = [...new Set(liste.map((x) => (x as { cardId?: string }).cardId))];
    const carte = cartes[Math.floor(hasard(g, botId, 8) * cartes.length)];
    const variantes = liste.filter((x) => (x as { cardId?: string }).cardId === carte);
    const a = variantes[Math.floor(hasard(g, botId, 6) * variantes.length)];
    return a && tryAction(g, { actorId: botId, action: a }).ok ? a : null;
  });
  if (choisi) b.used++;
  return choisi;
}
