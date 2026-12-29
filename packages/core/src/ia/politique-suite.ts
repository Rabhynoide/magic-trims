/**
 * La suite d'une partie imaginée par la recherche (`recherche.ts`) : comment chaque joueur, le bot compris, joue dans une manche.
 *
 * Le bot simple (`bot.ts`) ne lance que ses permanents, attaque sans regarder la riposte, n'échange jamais ses créatures et vise
 * au hasard : une suite jouée ainsi ne voit ni les suppressions ni la contre-attaque. Cette politique reste aussi peu coûteuse
 * (aucun coup essayé pour être noté, seulement des règles) mais :
 * - en phase principale, elle lance aussi ses suppressions, balayages et pioches quand ils sont utiles, au meilleur rapport ;
 * - elle attaque quand l'échange lui convient et garde des bloqueurs si la riposte serait mortelle ;
 * - elle bloque en échangeant une créature contre une meilleure ;
 * - elle vise les permanents adverses avec ce qui nuit, les siens avec ce qui aide.
 * Tout le reste (choix pendant une résolution, avancée du tour) reste celui du bot simple.
 */
import type { GameAction } from "../actions.js";
import { accepted, attackersOf, attackWith, blockWith, chooseBotAction, holdsManaForAttackTax, mustDeclareBlockers, untappedCreatures, type BotAttack } from "../bot.js";
import { activeTurnControl } from "../clock.js";
import { canBlockFree as canBlockAttacker, cantAttackPlayer, creatureStats, hasKeyword, isCreature } from "../combat.js";
import { isLegalTarget, matchesPermanent, spellEffectsOf, type Target } from "../effects.js";
import type { Effect, SpellEffects } from "../effects-types.js";
import { withLayerScope } from "../layers.js";
import { areTeammates, isActivePlayer, playersChoosingOpeningHand } from "../modes.js";
import { abilityEffects } from "../reducer.js";
import { landPlaysAllowed } from "../statics.js";
import { RE_TYPE_PERMANENT_NON_TERRAIN } from "../motifs-types.js";
import type { CardInstance, GameState, PlayerId } from "../types.js";
import { availableManaUpperBound } from "./coups.js";

/** Ce que vaut un permanent pour un échange ou une suppression : ses caractéristiques et son coût. */
function worthOf(g: GameState, c: CardInstance): number {
  const mv = c.isToken ? 0 : (g.cardData[c.cardId]?.manaValue ?? 0);
  if (!isCreature(g, c)) return 0.8 * mv;
  const { power, toughness } = creatureStats(g, c);
  return 0.6 * Math.max(0, power) + 0.3 * toughness + 0.5 * mv + (c.isCommander ? 0.5 : 0);
}

/** Effets qui nuisent à leur cible. */
const HOSTILE = new Set<Effect["type"]>(["destroy", "exile", "exileTargets", "exileUntil", "bounce", "damage", "damageDivided", "takeControl", "fight", "tap", "goad", "noUntap", "counter"]);
const REMOVAL = new Set<Effect["type"]>(["destroy", "exile", "exileTargets", "bounce", "damage", "takeControl"]);

/** L'effet nuit-il à la cible qu'il touche ? */
function hostile(e: Effect): boolean {
  if (HOSTILE.has(e.type)) return true;
  if (e.type === "counterTarget") return e.kind.startsWith("-");
  if (e.type === "pumpTarget") return (typeof e.power === "number" && e.power < 0) || (typeof e.toughness === "number" && e.toughness < 0);
  if (e.type === "devientEnPlus") return !!e.forme.perdTout || (e.forme.bonus?.power ?? 0) < 0 || (e.forme.bonus?.toughness ?? 0) < 0 || (e.forme.keywords ?? []).some((k) => /^can't /i.test(k));
  return false;
}

/** Les cibles d'une suite d'effets, une par cible demandée : chez un adversaire si l'effet nuit, chez soi sinon ; `null` si une cible obligatoire manque. */
function targetsFor(g: GameState, me: PlayerId, effects: SpellEffects, sourceId: string): { targets: Target[]; gain: number } | null {
  const picked: Target[] = [];
  let gain = 0;
  for (const [i, spec] of effects.targets.entries()) {
    if (spec.perOpponent || spec.perPlayer || spec.graveyard || spec.spell || spec.hand || spec.anyNumber) return null;
    const on = effects.effects.filter((e) => "target" in e && e.target === i);
    const harm = on.some(hostile);
    const dmg = on.find((e) => e.type === "damage");
    const amount = dmg && "amount" in dmg && typeof dmg.amount === "number" ? dmg.amount : undefined;
    const side = (id: PlayerId) => id === me || areTeammates(g, id, me);
    const pool = !spec.permanent ? [] : g.turnOrder
      .filter((p) => !g.players[p]!.hasConceded)
      .flatMap((p) => g.players[p]!.zones.battlefield)
      .map((id) => g.cards[id]!)
      .filter((c) => side(c.controllerId) !== harm)
      .map((c) => {
        let v = worthOf(g, c);
        // Des blessures qui ne tuent pas ne valent presque rien.
        if (amount !== undefined && isCreature(g, c) && creatureStats(g, c).toughness - (c.damage ?? 0) > amount) v = 0.1;
        return { c, v };
      })
      .sort((a, b) => b.v - a.v);
    const best = pool.find(({ c }) => !picked.some((p) => p.id === c.instanceId) && isLegalTarget(g, spec, { kind: "card", id: c.instanceId }, me, sourceId));
    if (spec.player && (!best || best.v < 1)) {
      const seats = g.turnOrder.filter((p) => !g.players[p]!.hasConceded && side(p) !== harm).sort((a, b) => g.players[a]!.life - g.players[b]!.life);
      const p = seats.find((id) => isLegalTarget(g, spec, { kind: "player", id }, me, sourceId));
      if (p) {
        if (amount !== undefined) gain += amount >= g.players[p]!.life ? 50 : 0.3 * amount;
        picked.push({ kind: "player", id: p });
        continue;
      }
    }
    if (!best) return null;
    if (on.some((e) => REMOVAL.has(e.type))) gain += best.v;
    picked.push({ kind: "card", id: best.c.instanceId });
  }
  return { targets: picked, gain };
}

/** Un sort non permanent qui vaut d'être lancé maintenant, et combien ; `null` sinon. */
function spellPlan(g: GameState, me: PlayerId, card: CardInstance): { action: GameAction; score: number } | null {
  const fx = spellEffectsOf(g, card);
  if (!fx || fx.modes || fx.effects.length === 0) return null;
  let score = 0;
  for (const e of fx.effects) {
    if (e.type === "destroyAll" || e.type === "exileAll" || e.type === "bounceAll") {
      let diff = 0;
      for (const p of g.turnOrder) for (const id of g.players[p]!.zones.battlefield) {
        const c = g.cards[id]!;
        if (matchesPermanent(g, c, e.filter, me)) diff += (c.controllerId === me || areTeammates(g, c.controllerId, me) ? -1 : 1) * worthOf(g, c);
      }
      if (diff < 4) return null;
      score += diff;
    } else if (e.type === "draw" && e.who === "you") score += 1.5 * (typeof e.count === "number" ? e.count : 2);
    else if (e.type === "search" || e.type === "token" || e.type === "namedToken") score += 2;
  }
  let targets: Target[] = [];
  if (fx.targets.length > 0) {
    const t = targetsFor(g, me, fx, card.instanceId);
    if (!t) return null;
    targets = t.targets;
    if (fx.effects.some((e) => REMOVAL.has(e.type))) {
      if (t.gain < 2 && score < 1) return null;
      score += t.gain;
    }
  }
  if (score < 1) return null;
  return { action: { type: "castSpell", cardId: card.instanceId, ...(targets.length ? { targets } : {}) }, score };
}

function mainPhase(g: GameState, me: PlayerId): GameAction | null {
  const p = g.players[me]!;
  const type = (c: CardInstance) => g.cardData[c.cardId]?.faces?.[0]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? "";
  const hand = p.zones.hand.map((id) => g.cards[id]!);
  if (p.landsPlayed < landPlaysAllowed(g, me)) {
    for (const c of hand) if (/\bLand\b/.test(type(c))) {
      const a: GameAction = { type: "playLand", cardId: c.instanceId };
      if (accepted(g, me, a)) return a;
    }
  }
  if (g.turn.step === "main1" && holdsManaForAttackTax(g, me)) return null;
  const mana = availableManaUpperBound(g, me);
  const plans: { action: GameAction; score: number }[] = [];
  for (const c of [...hand, ...p.zones.command.map((id) => g.cards[id]!).filter((x) => x.isCommander)]) {
    const data = g.cardData[c.cardId];
    const t = type(c), cost = data?.faces?.[0]?.manaCost || data?.manaCost || "";
    if (/\bLand\b/.test(t) || /\{X\}/.test(cost)) continue;
    const mv = data?.manaValue ?? 0;
    // Trop cher même en engageant tout (une réduction de coût d'un ou deux manas reste essayée).
    if (mv > mana + 2) continue;
    if (RE_TYPE_PERMANENT_NON_TERRAIN.test(t)) plans.push({ action: { type: "castSpell", cardId: c.instanceId }, score: mv + 0.5 });
    else {
      const plan = spellPlan(g, me, c);
      if (plan) plans.push(plan);
    }
  }
  plans.sort((a, b) => b.score - a.score);
  for (const { action } of plans) if (accepted(g, me, action)) return action;
  return null;
}

/** Les attaquants : ceux dont le meilleur blocage adverse ne coûte pas plus qu'il ne rapporte, en gardant de quoi survivre à la riposte. */
function attacks(g: GameState, me: PlayerId, foes: PlayerId[]): BotAttack[] {
  const ready = attackersOf(g, me).filter((c) => creatureStats(g, c).power > 0);
  const enemies = foes.filter((f) => !areTeammates(g, f, me));
  if (ready.length === 0 || enemies.length === 0) return [];
  const options = enemies.map((foe) => {
    const life = g.players[foe]!.life;
    const blockers = untappedCreatures(g, foe);
    const able = ready.filter((c) => !cantAttackPlayer(g, c, foe));
    const threats = able.map((c) => {
      const { power, toughness } = creatureStats(g, c);
      const can = blockers.filter((b) => canBlockAttacker(g, b, c));
      // Le pire blocage : ce que l'attaquant perd, moins ce qu'il emporte.
      let loss = 0;
      for (const b of can) {
        const s = creatureStats(g, b);
        const first = hasKeyword(g, c, "First strike") || hasKeyword(g, c, "Double strike");
        const kills = power >= s.toughness || hasKeyword(g, c, "Deathtouch");
        const dies = (s.power >= toughness || (s.power > 0 && hasKeyword(g, b, "Deathtouch"))) && !(first && kills) && !hasKeyword(g, c, "Indestructible");
        if (dies) loss = Math.max(loss, worthOf(g, c) - (kills ? worthOf(g, b) : 0));
      }
      return { c, power: hasKeyword(g, c, "Double strike") ? 2 * power : power, free: can.length === 0, loss };
    });
    // Mortel même si chaque bloqueur arrête le plus gros attaquant qu'il peut bloquer.
    const blockable = threats.filter((t) => !t.free).map((t) => t.power).sort((a, b) => b - a);
    const sure = threats.filter((t) => t.free).reduce((n, t) => n + t.power, 0) + blockable.slice(blockers.length).reduce((n, x) => n + x, 0);
    if (sure >= life) return { foe, sent: threats, lethal: true, score: 1000 };
    const sent = threats.filter((t) => t.loss <= 0.3 || (t.power >= life / 3 && t.loss < 1));
    return { foe, sent, lethal: false, score: sent.reduce((n, t) => n + t.power * (t.free ? 1 : 0.5), 0) / Math.max(5, life) };
  });
  const best = options.reduce((m, o) => (o.score > m.score ? o : m));
  let sent = best.sent;
  if (!best.lethal || enemies.length > 1) {
    // La riposte : la force adverse que mes bloqueurs restants n'arrêtent pas, au prochain tour de chacun.
    const powers = enemies.filter((f) => !best.lethal || f !== best.foe).flatMap((f) => g.players[f]!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => isCreature(g, c)).map((c) => creatureStats(g, c).power)).filter((x) => x > 0).sort((a, b) => b - a);
    const home = untappedCreatures(g, me).length;
    const life = g.players[me]!.life;
    const riposte = (away: number) => powers.slice(Math.max(0, home - away)).reduce((n, x) => n + x, 0);
    const tapping = (list: typeof sent) => list.filter((t) => !hasKeyword(g, t.c, "Vigilance")).length;
    // Le moins utile reste à la maison d'abord ; inutile si même tout garder ne suffit pas.
    if (riposte(0) < life) {
      sent = [...sent].sort((a, b) => b.power * (b.free ? 2 : 1) - a.power * (a.free ? 2 : 1));
      while (sent.length > 0 && tapping(sent) > 0 && riposte(tapping(sent)) >= life) {
        const last = sent.map((t) => !hasKeyword(g, t.c, "Vigilance")).lastIndexOf(true);
        sent = sent.filter((_, i) => i !== last);
      }
    }
  }
  return sent.map((t) => ({ cardId: t.c.instanceId, defender: best.foe }));
}

/** Les cibles d'une capacité déclenchée ou activée à lui, qui attend sur la pile. */
function waitingTargets(g: GameState, me: PlayerId): GameAction | null {
  const card = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets && (c.ability.targetChooser ?? c.controllerId) === me);
  if (!card || card.controllerId !== me) return null;
  const fx = abilityEffects(g, card);
  if (!fx || fx.targets.length === 0) return null;
  const t = targetsFor(g, me, fx, card.instanceId);
  if (!t) return null;
  const action: GameAction = { type: "chooseTargets", cardId: card.instanceId, targets: t.targets };
  return accepted(g, me, action) ? action : null;
}

/** La prochaine action d'un joueur dans une manche, ou `null` s'il n'a rien à faire. */
export function chooseRolloutAction(g: GameState, id: PlayerId): GameAction | null {
  return withLayerScope(g, () => ownAction(g, id) ?? chooseBotAction(g, id));
}

function ownAction(g: GameState, id: PlayerId): GameAction | null {
  const p = g.players[id];
  if (!p || p.hasConceded || activeTurnControl(g)) return null;
  if (g.commanderChoices?.length || g.pendingMana || g.nameTypeChoice || g.replacementChoice || g.pendingCast || g.triggerOrder?.length || g.legendChoices?.length) return null;
  if (g.stack.length > 0) return waitingTargets(g, id);
  if (g.priority || p.mulliganBottom > 0 || playersChoosingOpeningHand(g).length > 0) return null;
  if (mustDeclareBlockers(g, id)) return blockWith(g, id, (c) => worthOf(g, c));
  if (!isActivePlayer(g, id) || Object.values(g.players).some((x) => !x.hasConceded && x.mulliganBottom > 0)) return null;
  if (g.turn.step === "main1" || g.turn.step === "main2") return mainPhase(g, id);
  if (g.turn.step === "declareAttackers" && g.combat && !g.combat.attackersDeclared) return attackWith(g, id, attacks);
  return null;
}
