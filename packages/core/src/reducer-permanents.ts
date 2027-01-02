import { remplacementsDeMarqueurs } from "./remplacements-actifs.js";
import { editCardOf, editCard, liveCard } from "./etat-copie.js";
import { lifeSharers, areTeammates } from "./modes.js";
import { isLegalTarget, rangCible, specAt, type Amount, type ExchangeRelation, type Target, type TargetSpec } from "./effects.js";
import { type TriggerEvent } from "./triggers.js";
import { objetInterdit } from "./interdits-objet.js";
import { controls, mostPermanentsBan, insacrifiable, opponentSacrificeBlocked, costPaymentBarred, counterRemovalLocked, playersCantGetCounters, entersTappedStatic, entersUntappedChoice, grantedTo, staticsOf, staticsOfKind, typeLineHasCreatureType } from "./statics.js";
import { askReplacementChoice, resolveReplacements, type Replacement } from "./replacement.js";
import { colorsOf, creatureStats, isCreature } from "./combat.js";
import { battlefield } from "./statics-acces.js";
import { staticConditionHolds } from "./statics-conditions.js";
import { countValue } from "./statics-comptage.js";
import { finirDureesDegagee } from "./layers.js";
import { type TurnStep } from "./turn.js";
import { type CardInstance, type CardInstanceId, type GameState, type PlayerId, type PlayerState } from "./types.js";
import { currentTypeLine } from "./reducer-mana.js";
import { cardName, log, plural } from "./reducer-divers.js";
import { ActionError } from "./reducer-types.js";
import { emit } from "./reducer-instances.js";
import { V } from "./reducer-variables.js";
import { moveCardTo, removeFromZone } from "./reducer-zones.js";
import { removeAttacker } from "./reducer-combat.js";
import { counterActorReplacements } from "./reducer-marqueurs.js";

/** Payer des points de vie (une perte de points de vie). */
/** « … unless you control two or more basic lands », « you may reveal … / pay 2 life. If you don't, it enters tapped. » */
export function entersUntapped(g: GameState, card: CardInstance, choice: boolean): boolean {
  const s = entersTappedStatic(g.cardData[card.cardId], card.faceIndex);
  if (!s) return false;
  const player = g.players[card.controllerId]!;
  if (s.unlessBasics !== undefined) {
    const basics = player.zones.battlefield.filter((id) => id !== card.instanceId && /\bBasic\b/.test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")).length;
    return basics >= s.unlessBasics;
  }
  if (s.unlessOpponents !== undefined) {
    return g.turnOrder.filter((id) => id !== player.id && !g.players[id]!.hasConceded && !areTeammates(g, id, player.id)).length >= s.unlessOpponents;
  }
  if (s.unlessOpponentLands !== undefined) {
    const lands = g.turnOrder
      .filter((id) => id !== player.id && !g.players[id]!.hasConceded && !areTeammates(g, id, player.id))
      .reduce((n, id) => n + g.players[id]!.zones.battlefield.filter((c) => /\bLand\b/.test(currentTypeLine(g, g.cards[c]!))).length, 0);
    return lands >= s.unlessOpponentLands;
  }
  if (s.unlessCond) return staticConditionHolds(g, s.unlessCond, card);
  if (s.unlessAnyLifeAtMost !== undefined) return g.turnOrder.some((id) => !g.players[id]!.hasConceded && g.players[id]!.life <= s.unlessAnyLifeAtMost!);
  if (s.unlessControl) {
    const types = s.unlessControl;
    const controls = player.zones.battlefield.some((id) => id !== card.instanceId && types.some((t) => new RegExp(`\\b${t}\\b`).test(currentTypeLine(g, g.cards[id]!))));
    // Temple of the Dragon Queen : sans Dragon contrôlé, il reste la révélation (`unlessReveal`, plus bas).
    if (controls || !s.unlessReveal) return controls;
  }
  if (s.unlessOthersOfType) {
    const { type, atLeast } = s.unlessOthersOfType;
    return player.zones.battlefield.filter((id) => id !== card.instanceId && new RegExp(`\\b${type}\\b`).test(currentTypeLine(g, g.cards[id]!))).length >= atLeast;
  }
  if (s.unlessLandsAtMost !== undefined || s.unlessLandsAtLeast !== undefined) {
    const lands = player.zones.battlefield.filter((id) => id !== card.instanceId && /\bLand\b/.test(currentTypeLine(g, g.cards[id]!))).length;
    return s.unlessLandsAtMost !== undefined ? lands <= s.unlessLandsAtMost : lands >= s.unlessLandsAtLeast!;
  }
  if (!choice) return false;
  const offer = entersUntappedChoice(g, player.id, card, card.faceIndex);
  if (!offer?.possible) return false;
  if (offer.life) {
    payLife(g, player, offer.life);
    log(g, player.id, `${player.name} paie ${offer.life} points de vie : ${cardName(g, card)} arrive dégagé.`);
    return true;
  }
  if (offer.reveal) {
    const lands = s.unlessRevealLand;
    const shown = player.zones.hand.find((id) => id !== card.instanceId && (lands ? lands.some((t) => new RegExp(`\\b${t}\\b`).test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")) : typeLineHasCreatureType(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "", g.cardData[g.cards[id]!.cardId]?.oracleText ?? "", offer.reveal!)));
    if (shown) log(g, player.id, `${player.name} révèle ${cardName(g, g.cards[shown]!)} : ${cardName(g, card)} arrive dégagé.`);
    return true;
  }
  return false;
}


/** Payer des PV comme coût d'un sort ou d'une capacité activée (Angel of Jubilation : impossible, 118.3). */
export function payLifeCost(g: GameState, actor: PlayerState, amount: number): void {
  if (amount > 0 && costPaymentBarred(g, "life")) throw new ActionError("Un effet interdit de payer des points de vie pour lancer un sort ou activer une capacité.");
  payLife(g, actor, amount);
}


/** Sacrifier un permanent comme coût d'un sort ou d'une capacité activée (Angel of Jubilation : pas de créature, 118.3). */
export function sacrificeCost(g: GameState, card: CardInstance): void {
  if (isCreature(g, card) && costPaymentBarred(g, "sacrificeCreatures")) throw new ActionError("Un effet interdit de sacrifier des créatures pour lancer un sort ou activer une capacité.");
  if (costPaymentBarred(g, "sacrificeNonland") && !/\bLand\b/.test(currentTypeLine(g, card))) throw new ActionError("Un effet interdit de sacrifier des permanents non-terrains pour lancer un sort ou activer une capacité.");
  sacrificePermanent(g, card, true);
}


export function payLife(g: GameState, actor: PlayerState, amount: number): void {
  // Règle 119.8 : un joueur dont les points de vie ne peuvent pas changer ne peut pas payer de PV.
  if (amount > 0 && lifeLocked(g, actor.id)) throw new ActionError("Tes points de vie ne peuvent pas changer : tu ne peux pas payer de points de vie.");
  for (const p of lifeSharers(g, actor.id)) p.life -= amount;
  emit(g, { type: "lifeLoss", playerId: actor.id, amount });
  // Font of Agonies : « Whenever you pay life, … that many » (payer 0 PV n'est pas un événement).
  if (amount > 0) emit(g, { type: "action", action: "pvPayes", playerId: actor.id, amount });
}


/** « you may pay N {E} », « an amount of {E} equal to that permanent's mana value » : le nombre de {E} demandé (cible lue au début de la résolution). */
export function energyToPay(g: GameState, amount: Amount, targets: Target[], legal: boolean[], card?: CardInstance): number {
  if (typeof amount === "number") return amount;
  if (typeof amount === "object" && "q" in amount && "eventManaValue" in amount.q) {
    const e = card?.ability?.eventCardId ? g.cards[card.ability.eventCardId] : undefined;
    return e ? (g.cardData[e.cardId]?.manaValue ?? 0) : 0;
  }
  if (typeof amount === "object" && "q" in amount && "manaValueOf" in amount.q) {
    const t = targets[amount.q.manaValueOf];
    const c = legal[amount.q.manaValueOf] && t && t.kind !== "player" ? g.cards[t.id] : undefined;
    return c ? (g.cardData[c.cardId]?.manaValue ?? 0) : 0;
  }
  return 0;
}


/**
 * Énergie (107.14, 122.1b) : « you get {E} ». Aether Refinery (« twice that many ») et Izzet Generatorium (« that many plus one ») remplacent
 * le nombre reçu (614.1a) ; quand l'ordre change le résultat, le joueur qui reçoit l'énergie choisit (616.1e). Rend le nombre reçu.
 */
export function gainEnergy(g: GameState, player: PlayerState, n: number): number {
  if (n <= 0 || playersCantGetCounters(g)) return 0;
  const got = playerCounterCount(g, player, "energy", n);
  player.counters.energy = (player.counters.energy ?? 0) + got;
  if (got > 0) emit(g, { type: "action", action: "energie", playerId: player.id, amount: got });
  return got;
}


/**
 * Le nombre de marqueurs `kind` que reçoit réellement ce joueur (614.1a) : Aether Refinery, Izzet Generatorium (énergie seule),
 * Winding Constrictor (« you get that many plus one of each of those kinds of counters instead » : toute sorte, poison compris).
 * Quand l'ordre change le résultat, le joueur qui reçoit les marqueurs choisit (616.1e).
 */
export function playerCounterCount(g: GameState, player: PlayerState, kind: string, n: number): number {
  if (n <= 0) return n;
  const effects: Replacement<{ n: number }>[] = [];
  for (const id of player.zones.battlefield) {
    const source = g.cards[id]!;
    staticsOf(g, source).forEach((s, i) => {
      if (s.kind !== "energyModify" || (!s.allKinds && kind !== "energy")) return;
      const what = kind === "energy" ? "{E}" : "marqueur";
      effects.push({
        id: `energyModify:${id}:${i}`,
        label: `${cardName(g, source)} : ${s.plusOne ? `un ${what} de plus` : `deux fois plus de ${what}s`}`,
        applies: (e) => e.n > 0,
        apply: (e) => ({ n: s.plusOne ? e.n + 1 : e.n * 2 }),
      });
    });
  }
  // Vorinclex, Monstrous Raider : selon le joueur qui donne les marqueurs (celui qui contrôle l'effet ou la source des blessures d'infection).
  effects.push(...counterActorReplacements(g, V.countersActor), ...remplacementsDeMarqueurs(g, { joueur: player.id }, kind));
  return effects.length ? resolveReplacements({ n }, effects, { score: (e) => (kind === "poison" ? e.n : -e.n), chooser: { playerId: player.id, what: kind === "energy" ? "Énergie reçue" : `Marqueurs ${kind} reçus` } }).event.n : n;
}


/** Paie N marqueurs d'énergie (107.14) et les compte pour « {E} you've paid or lost this turn » (Blaster Hulk, Izzet Generatorium). */
export function spendEnergy(g: GameState, player: PlayerState, n: number): void {
  if (n <= 0) return;
  if ((player.counters.energy ?? 0) < n) throw new ActionError(`Tu n'as pas assez de marqueurs d'énergie (${n} requis).`);
  setPlayerCounter(player, "energy", (player.counters.energy ?? 0) - n);
  const before = player.energySpent?.turn === g.turn.number ? player.energySpent.amount : 0;
  player.energySpent = { turn: g.turn.number, amount: before + n };
}


/** Les marqueurs d'énergie payés ou perdus par ce joueur ce tour. */
export function energySpentThisTurn(g: GameState, player: PlayerState | undefined): number {
  return player?.energySpent?.turn === g.turn.number ? player.energySpent.amount : 0;
}


function setPlayerCounter(player: PlayerState, kind: string, value: number): void {
  if (value > 0) player.counters[kind] = value;
  else delete player.counters[kind];
}


/**
 * Active une capacité d'un permanent (ou d'une carte du cimetière) : vérifie
 * le moment et les cibles, paie le coût, puis met la capacité sur la pile
 * (ou l'applique tout de suite pour une capacité de mana).
 */
/** Évocation : la capacité déclenchée donnée au permanent évoqué. */
export const EVOKE_TRIGGER = "When this permanent enters, sacrifice this permanent.";

export const BLITZ_TRIGGER = "When this creature dies, draw a card.";


/** Sacrifie un permanent (« Whenever you sacrifice… » se déclenche : Ashling). */
/** The Toymaker's Trap : clés des choix (`step` 0 : le nombre secret, 1 : l'adversaire, 2 : sa réponse) ; la clé 0 est cachée aux autres joueurs. */
export function secretNumberKey(index: number, step: 0 | 1 | 2): number {
  return -(55000 + index * 10 + step);
}


/**
 * The Master, Multiplied : « Triggered abilities you control can't cause you to sacrifice or exile creature tokens you control. »
 * Vrai si la capacité déclenchée qui se résout ne peut pas sacrifier ou exiler ce jeton.
 */
export function tokenShielded(g: GameState, card: CardInstance): boolean {
  if (!V.resolvingTriggerController || card.zone !== "battlefield" || !card.isToken || card.controllerId !== V.resolvingTriggerController || !isCreature(g, card)) return false;
  const shielded = g.players[card.controllerId]!.zones.battlefield.some((id) => staticsOfKind(g, g.cards[id]!, "triggersSpareTokens").some((s) => s.kind === "triggersSpareTokens"));
  if (shielded) log(g, null, `${cardName(g, card)} reste sur le champ de bataille : une capacité déclenchée de son contrôleur ne peut pas sacrifier ou exiler ses jetons de créature.`);
  return shielded;
}


/**
 * Damping Engine : « That player may sacrifice a permanent of their choice for that player to ignore this effect until end of turn. » Avant de refuser un terrain
 * ou un sort, le joueur concerné peut sacrifier un permanent (choix au moment de jouer ou de lancer) ; l'effet est alors ignoré jusqu'à la fin du tour.
 */
export function offerIgnoreMostPermanents(g: GameState, playerId: PlayerId, what: "land" | string): void {
  const ban = mostPermanentsBan(g, playerId, what);
  if (!ban?.sacrificeToIgnore) return;
  const me = g.players[playerId]!;
  const answer = askReplacementChoice(playerId, `${ban.name} : sacrifier un permanent pour ignorer cet effet jusqu'à la fin du tour ?`, [{ id: "no", label: "Non" }, { id: "yes", label: "Sacrifier un permanent" }], "no");
  if (answer !== "yes") return;
  const options = me.zones.battlefield.map((id) => g.cards[id]!);
  const pick = askReplacementChoice(playerId, `${ban.name} : quel permanent sacrifier ?`, options.map((c) => ({ id: c.instanceId, label: cardName(g, c) })), [...options].sort((a, b) => Number(!!b.isToken) - Number(!!a.isToken) || (g.cardData[a.cardId]?.manaValue ?? 0) - (g.cardData[b.cardId]?.manaValue ?? 0))[0]!.instanceId);
  const card = g.cards[pick];
  if (!card || card.zone !== "battlefield" || card.controllerId !== playerId) return;
  log(g, playerId, `${me.name} sacrifie ${cardName(g, card)} pour ignorer ${ban.name} jusqu'à la fin du tour.`);
  sacrificePermanent(g, card);
  me.ignoresMostPermanentsTurn = g.turn.number;
}


/**
 * Sacrifie un permanent ; faux si un effet l'en empêche (rien n'a lieu : pas de « sacrifie » au journal ni de « if you do »).
 * `cout` : coût d'un sort lancé ou d'une capacité activée, qu'aucun de ces effets n'empêche, même payé pendant la résolution d'un adversaire.
 */
export function sacrificePermanent(g: GameState, card: CardInstance, cout = false): boolean {
  if (insacrifiable(g, card)) {
    if (cout) throw new ActionError(`${cardName(g, card)} ne peut pas être sacrifié(e).`);
    log(g, null, `${cardName(g, card)} n'est pas sacrifié(e) : un effet l'interdit.`);
    return false;
  }
  if (!cout && tokenShielded(g, card)) return false;
  // Tajuru Preserver : le sort ou la capacité en cours de résolution (`countersActor`) appartient à un adversaire du joueur protégé.
  if (!cout && V.countersActor && card.zone === "battlefield" && opponentSacrificeBlocked(g, card.controllerId, V.countersActor)) {
    log(g, null, `${cardName(g, card)} n'est pas sacrifié(e) : les sorts et capacités des adversaires ne peuvent pas faire sacrifier de permanent à ${g.players[card.controllerId]!.name}.`);
    return false;
  }
  const event: TriggerEvent = {
    type: "sacrificed",
    cardId: card.instanceId,
    controllerId: card.controllerId,
    dataId: card.cardId,
    faceIndex: card.faceIndex,
    isToken: card.isToken,
    typeLine: currentTypeLine(g, card),
  };
  const avant = V.sacrifie;
  V.sacrifie = card.instanceId;
  try {
    moveCardTo(g, card.instanceId, "graveyard", "top");
  } finally {
    V.sacrifie = avant;
  }
  emit(g, event);
  return true;
}


/** Coût en mana d'un « unless … pays » : le montant imprimé, moins {N} par type de terrain de base parmi les terrains de la source (Draco, 207.2c domaine). */
export function unlessManaCost(g: GameState, sourceId: CardInstanceId, u: { mana?: string; domainReduction?: number }): string {
  const mana = u.mana ?? "";
  const src = g.cards[sourceId];
  if (!u.domainReduction || !src) return mana;
  const moins = countValue(g, { kind: "domain" }, src) * u.domainReduction;
  const generic = /\{(\d+)\}/.exec(mana);
  if (!generic) return mana;
  const reste = Math.max(0, parseInt(generic[1]!, 10) - moins);
  return mana.replace(generic[0], reste > 0 ? `{${reste}}` : "");
}

/** X d'un « unless … pays {X}, where X is this creature's power » : la force actuelle de la source (ou imprimée si elle est partie). */
export function unlessX(g: GameState, sourceId: CardInstanceId): number {
  const source = g.cards[sourceId];
  if (!source) return 0;
  if (source.zone === "battlefield") return Math.max(0, creatureStats(g, source).power);
  return Math.max(0, parseInt(g.cardData[source.cardId]?.power ?? "0", 10) || 0);
}


/** Dégage un permanent ; « Whenever ~ becomes untapped » (Daring Thief) se déclenche s'il était engagé. */
/** Engage un permanent et signale qu'il « devient engagé » (emblème de Tezzeret). */
export function tapCard(g: GameState, card: CardInstance, forMana: boolean | string[] = false, enAttaquant = false): void {
  card = liveCard(g, card);
  if (card.tapped) return;
  card = editCardOf(g, card);
  card.tapped = true;
  emit(g, { type: "tapped", cardId: card.instanceId, controllerId: card.controllerId, ...(forMana ? { forMana: true } : {}), ...(Array.isArray(forMana) && forMana.length > 0 ? { couleurs: forMana } : {}), ...(enAttaquant ? { enAttaquant: true as const } : {}), ...(V.countersActor ? { by: V.countersActor } : {}) });
}


/**
 * Dégage un permanent. 122.1g : s'il porte un marqueur d'étourdissement, il reste engagé et perd un de ces marqueurs
 * (`ignoreStun` : correction manuelle d'un joueur, qui n'est pas un dégagement du jeu).
 */
/** « …doesn't untap for as long as you control ~ / ~ remains tapped » : la source tient encore le permanent (les retenues périmées sont retirées). */
export function untapHeld(g: GameState, card: CardInstance): boolean {
  card = liveCard(g, card);
  if (g.continuousEffects?.some((e) => e.mod.kind === "pasDegager" && e.affected.includes(card.instanceId))) return true;
  const holds = card.untapHold;
  if (!holds) return false;
  card = editCardOf(g, card);
  card.untapHold = holds.filter((h) => {
    const src = g.cards[h.source];
    return src?.zone === "battlefield" && (h.mode === "control" ? src.controllerId === h.controllerId : src.tapped);
  });
  if (card.untapHold.length === 0) {
    delete card.untapHold;
    return false;
  }
  return true;
}


export function untap(g: GameState, card: CardInstance, options?: { ignoreStun?: boolean }): void {
  card = liveCard(g, card);
  if (!card.tapped) return;
  // Spider-Woman : « can't become untapped ».
  if (g.continuousEffects?.some((e) => e.mod.kind === "pasDegager" && e.mod.jamais && e.affected.includes(card.instanceId))) return;
  if (objetInterdit(grantedTo(g, card).keywords, "degager")) return;
  if (!options?.ignoreStun && (card.counters.stun ?? 0) > 0) {
    // 122.1d : l'action de dégager est remplacée par le retrait d'un marqueur ; s'il ne peut pas être retiré (Fear of Sleep Paralysis), le permanent reste engagé.
    if (counterRemovalLocked(g, card, "stun")) {
      log(g, null, `${cardName(g, card)} reste engagé : ses marqueurs d'étourdissement ne peuvent pas être retirés.`);
      return;
    }
    card = editCardOf(g, card);
    if (card.counters.stun! > 1) card.counters.stun!--;
    else delete card.counters.stun;
    log(g, null, `${cardName(g, card)} reste engagé : un marqueur d'étourdissement est retiré.`);
    return;
  }
  card = editCardOf(g, card);
  card.tapped = false;
  finirDureesDegagee(g, card.instanceId);
  // The Pandorica : le permanent hors phase revient quand elle se dégage.
  releasePhased(g, card);
  emit(g, { type: "untapped", cardId: card.instanceId, ...(g.turn.step === "untap" && card.controllerId === g.turn.activePlayerId ? { untapStep: true } : {}) });
}


/** Les points de vie de ce joueur (ou de son équipe, s'ils sont partagés) ne peuvent pas changer (Teferi's Protection). */
/** Âme liée (702.95b) : la créature appariée, tant que les deux sont sur le champ de bataille sous le contrôle du même joueur. */
export function pairedPartner(g: GameState, card: CardInstance): CardInstance | undefined {
  const other = card.pairedWith ? g.cards[card.pairedWith] : undefined;
  if (!other || card.zone !== "battlefield" || other.zone !== "battlefield" || other.controllerId !== card.controllerId || other.pairedWith !== card.instanceId || !isCreature(g, card) || !isCreature(g, other)) return undefined;
  return other;
}


export function lifeLocked(g: GameState, playerId: PlayerId): boolean {
  return lifeSharers(g, playerId).some((p) => controls(g, p.id, "pvFiges") || p.untilNextTurn?.lifeCantChange || p.lifeLockTurn === g.turn.number);
}


/**
 * Met des permanents hors phase (règle 702.26) : ils restent les mêmes objets mais
 * sont traités comme s'ils n'existaient pas, sans quitter le champ de bataille (rien
 * ne se déclenche). Ce qui leur est attaché part avec eux (hors phase « indirecte »).
 */
export function phaseOut(g: GameState, cards: CardInstance[]): void {
  const done: CardInstance[] = [];
  const out = (given: CardInstance, indirect: boolean) => {
    // L'objet courant (copie à l'écriture) : celui de la liste a pu passer hors phase entre-temps avec son hôte.
    let c = g.cards[given.instanceId];
    if (!c || c.zone !== "battlefield") return;
    // Spatial Binding : « can't phase out » ; indirectement non plus (702.26g), l'objet attaché reste seul.
    if (objetInterdit(grantedTo(g, c).keywords, "horsPhase")) {
      log(g, null, `${cardName(g, c)} ne peut pas passer hors phase.`);
      return;
    }
    removeFromZone(g, c);
    c = editCardOf(g, c);
    c.zone = "phasedOut";
    g.players[c.controllerId]!.zones.phasedOut.push(c.instanceId);
    if (indirect) c.phasedOutIndirectly = true;
    else delete c.phasedOutIndirectly;
    // Une créature hors phase est retirée du combat (règle 506.4).
    if (g.combat) {
      removeAttacker(g.combat, c.instanceId);
      delete g.combat.blockers[c.instanceId];
      g.combat.blocked = g.combat.blocked.filter((id) => id !== c.instanceId);
    }
    done.push(c);
    for (const other of Object.values(g.cards)) {
      if (other.attachedTo === c.instanceId) out(other, true);
    }
  };
  // 702.26h : un objet qui passerait hors phase à la fois directement et indirectement (attaché, même par une chaîne,
  // à un autre permanent de la liste) ne passe hors phase qu'indirectement : il reviendra avec son hôte.
  const direct = new Set(cards.map((c) => c.instanceId));
  const withHost = (c: CardInstance) => {
    const seen = new Set<CardInstanceId>();
    for (let host = c.attachedTo; host && !seen.has(host); host = g.cards[host]?.attachedTo) {
      if (direct.has(host) && g.cards[host]?.zone === "battlefield") return true;
      seen.add(host);
    }
    return false;
  };
  for (const c of cards.filter((c) => !withHost(g.cards[c.instanceId] ?? c))) out(c, false);
  if (done.length === 0) return;
  for (const c of done) emit(g, { type: "phasedOut", cardId: c.instanceId });
  const names = done.filter((c) => !c.phasedOutIndirectly).map((c) => cardName(g, c));
  const extra = done.length - names.length;
  log(g, null, `${names.join(", ")}${extra > 0 ? ` (et ${plural(extra, "carte attachée", "cartes attachées")})` : ""} ${done.length > 1 ? "passent" : "passe"} hors phase.`);
}


/** Les permanents hors phase de ces joueurs reviennent, avec ce qui leur était attaché (règle 502.1). */
export function phaseIn(g: GameState, players: PlayerState[], only?: CardInstance[]): void {
  const back: CardInstance[] = [];
  const bring = (c: CardInstance) => {
    if (c.zone !== "phasedOut") return;
    c = editCardOf(g, c);
    removeFromZone(g, c);
    c.zone = "battlefield";
    g.players[c.controllerId]!.zones.battlefield.push(c.instanceId);
    delete c.phasedOutIndirectly;
    // Il est resté sous le même contrôle : pas de mal d'invocation (règle 302.6).
    delete c.summoningSick;
    back.push(c);
    for (const other of Object.values(g.cards)) {
      if (other.attachedTo === c.instanceId && other.zone === "phasedOut" && other.phasedOutIndirectly) bring(other);
    }
  };
  for (const p of players) {
    for (const id of [...p.zones.phasedOut]) {
      const c = editCard(g, id);
      if (c.phasedOutIndirectly || (only ? !only.some((o) => o.instanceId === c.instanceId) : phaseHeld(g, c))) continue;
      const engager = !!only && !!c.phasedUntil?.engager;
      delete c.phasedUntil;
      bring(c);
      // Oubliette : elle est engagée en revenant (sans « devenir engagée » : elle revient ainsi).
      if (engager) editCard(g, id).tapped = true;
    }
  }
  for (const c of back) emit(g, { type: "phasedIn", cardId: c.instanceId });
  if (back.length > 0) log(g, null, `${back.map((c) => cardName(g, c)).join(", ")} ${back.length > 1 ? "reviennent" : "revient"} (fin de la mise hors phase).`);
}


/** Hors phase tenu par sa source (Out of Time, The Moment, The Pandorica) : la durée n'est pas finie. */
function phaseHeld(g: GameState, c: CardInstance): boolean {
  const src = c.phasedUntil ? g.cards[c.phasedUntil.sourceId] : undefined;
  return !!src && src.zone === "battlefield" && (!c.phasedUntil!.whileTapped || !!src.tapped) && (!c.phasedUntil!.controlee || src.controllerId === c.phasedUntil!.controlee);
}


/** Sanctuary Blade : l'Équipement s'attache à une créature, son contrôleur choisit une couleur (la dernière choisie compte). */
function choisirCouleurAttachee(g: GameState, equipment: CardInstance): void {
  if (!staticsOfKind(g, equipment, "chooseColorOnAttach").length) return;
  const host = g.cards[equipment.attachedTo!];
  if (!host || !isCreature(g, host)) return;
  const moi = equipment.controllerId;
  const compte = (c: string) => battlefield(g).filter((o) => o.controllerId !== moi && !areTeammates(g, o.controllerId, moi) && colorsOf(g, o).includes(c as never)).length;
  const couleurs = [["W", "Blanc"], ["U", "Bleu"], ["B", "Noir"], ["R", "Rouge"], ["G", "Vert"]] as const;
  const conseil = [...couleurs].sort((a, b) => compte(b[0]) - compte(a[0]))[0]![0];
  const choix = askReplacementChoice(moi, `${cardName(g, equipment)} : choisissez une couleur`, couleurs.map(([id, label]) => ({ id, label })), conseil);
  editCardOf(g, equipment).chosenType = choix;
  log(g, null, `${cardName(g, equipment)} : couleur choisie, ${couleurs.find(([id]) => id === choix)![1].toLowerCase()}.`);
}

/** Psychic Paper (614.12-like « as … becomes attached ») : l'Équipement vient de s'attacher à une créature : son contrôleur choisit un nom et un type. */
export function noteAttached(g: GameState, equipment: CardInstance): void {
  if (!equipment.attachedTo || equipment.zone !== "battlefield") return;
  choisirCouleurAttachee(g, equipment);
  if (!staticsOfKind(g, equipment, "chooseNameTypeOnAttach").some((s) => s.kind === "chooseNameTypeOnAttach")) return;
  const host = g.cards[equipment.attachedTo];
  if (!host || !isCreature(g, host)) return;
  g.nameTypeChoice = { cardId: equipment.instanceId, playerId: equipment.controllerId };
}


/** La durée d'une mise hors phase tenue par `source` est finie (elle quitte le champ de bataille, ou se dégage) : ces permanents reviennent. */
export function releasePhased(g: GameState, source: CardInstance): void {
  const held = Object.values(g.cards).filter((c) => c.zone === "phasedOut" && c.phasedUntil?.sourceId === source.instanceId && !c.phasedUntil.controlee && !phaseHeld(g, c));
  if (held.length === 0) return;
  phaseIn(g, [...new Set(held.map((c) => c.controllerId))].map((id) => g.players[id]!), held);
}


/** Le type choisi en arrivant : un type de créature (un mot), ou un type de carte (Cloud Key). */
export function checkChosenType(what: "creature" | "card" | "color" | "option" | "name", value: string | undefined, options: string[] | null = null): string | undefined {
  if (value === undefined || value === "") return undefined;
  const v = value.trim();
  if (what === "option") {
    const found = options?.find((o) => o.toLowerCase() === v.toLowerCase());
    if (!found) throw new ActionError(`Choisis : ${(options ?? []).join(" ou ")}.`);
    return found;
  }
  // Nevermore, Phyrexian Revoker : « choose a nonland card name » : un nom de carte (écrit en anglais, sans distinction de casse).
  if (what === "name") return v;
  if (what === "color") {
    const c = COLOR_LETTERS[v.toLowerCase()] ?? v.toUpperCase();
    if (!["W", "U", "B", "R", "G"].includes(c)) throw new ActionError("Choisis une couleur : W, U, B, R ou G.");
    if (options && !options.includes(c)) throw new ActionError(`Choisis une couleur parmi : ${options.join(", ")}.`);
    return c;
  }
  if (what === "card") {
    const t = v.toLowerCase();
    if (!["artifact", "creature", "enchantment", "instant", "sorcery"].includes(t)) throw new ActionError("Choisis : artifact, creature, enchantment, instant ou sorcery.");
    return t;
  }
  if (!/^[A-Za-z][A-Za-z'’-]*$/.test(v)) throw new ActionError("Type de créature invalide (un seul mot, en anglais : Elemental, Elf…).");
  return v.charAt(0).toUpperCase() + v.slice(1).toLowerCase();
}


const COLOR_LETTERS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G", blanc: "W", bleu: "U", noir: "B", rouge: "R", vert: "G" };


export const COMBAT_STEPS: TurnStep[] = ["beginCombat", "declareAttackers", "declareBlockers", "combatDamage", "endCombat"];


export const PERMANENT_TYPES = ["artifact", "battle", "creature", "enchantment", "land", "planeswalker"];

export const CARD_TYPE_WORDS = [...PERMANENT_TYPES, "instant", "sorcery", "kindred", "tribal"];


/** Condition entre deux permanents échangés (Role Reversal, Daring Thief, Puca's Mischief, Modify Memory). */
/** Nombre de cibles obligatoires : les dernières « up to one target » peuvent manquer. */
/**
 * « For each player, choose target … that player controls » (601.2c) : un joueur qui contrôle un permanent valide
 * doit en avoir un ciblé. Renvoie le nom du premier joueur oublié.
 */
function missingPerPlayerTarget(g: GameState, specs: TargetSpec[], chosen: Target[], actorId: PlayerId, sourceId: CardInstanceId): string | undefined {
  const spec = specs.find((s) => (s.perPlayer || s.perOpponent) && s.eachRequired);
  if (!spec) return undefined;
  // Mysterious Stranger : « for each graveyard with an instant or sorcery card in it » (une carte par cimetière, par propriétaire).
  const covered = new Set(chosen.filter((t) => t.kind === "card").map((t) => (spec.graveyard ? g.cards[t.id]?.ownerId : g.cards[t.id]?.controllerId)));
  const missing = g.turnOrder.find(
    (pid) => !g.players[pid]!.hasConceded && !covered.has(pid) && g.players[pid]!.zones[spec.graveyard ? "graveyard" : "battlefield"].some((id) => isLegalTarget(g, spec, { kind: "card", id }, actorId, sourceId)),
  );
  return missing ? g.players[missing]!.name : undefined;
}


/** « For each opponent / player, … target … that player controls » (601.2c) : au plus une cible par joueur pour ce mot, et celles qui sont obligatoires. Le message d'erreur, ou `null`. */
export function erreurCibleParJoueur(g: GameState, specs: TargetSpec[], chosen: Target[], actorId: PlayerId, sourceId: CardInstanceId): string | null {
  if (!specs.some((s) => s.perOpponent || s.perPlayer)) return null;
  const vus = new Set<string>();
  for (const [i, t] of chosen.entries()) {
    const spec = specAt(specs, rangCible(chosen, i));
    const c = t.kind === "card" ? g.cards[t.id] : undefined;
    if (!c || !spec || !(spec.perOpponent || spec.perPlayer)) continue;
    const joueur = c.zone === "graveyard" ? c.ownerId : c.controllerId;
    if (vus.has(joueur)) return spec.perPlayer ? "Une seule cible par joueur." : "Une seule cible par adversaire.";
    vus.add(joueur);
  }
  const missing = missingPerPlayerTarget(g, specs, chosen, actorId, sourceId);
  return missing ? `Choisis aussi une cible contrôlée par ${missing}.` : null;
}


export function requiredTargets(specs: { upTo?: boolean; anyNumber?: boolean; auMoinsUne?: true }[]): number {
  let n = specs.length;
  // Une spécification étalée dit `upTo` emplacement par emplacement ; « one or more target » en exige une (601.2c).
  while (n > 0 && (specs[n - 1]!.upTo || (specs[n - 1]!.anyNumber && !(specs[n - 1]!.auMoinsUne)))) n--;
  return n;
}


export function exchangeRelationHolds(g: GameState, a: CardInstance, b: CardInstance, relation: ExchangeRelation): boolean {
  const typesOf = (c: CardInstance, list: string[]) => {
    const line = currentTypeLine(g, c).toLowerCase().split("—")[0]!;
    return list.filter((t) => new RegExp(`\\b${t}\\b`).test(line));
  };
  const shares = (list: string[]) => typesOf(a, list).some((t) => typesOf(b, list).includes(t));
  if (typeof relation === "object") return shares(relation.types);
  switch (relation) {
    case "lesserPower":
      return creatureStats(g, b).power <= creatureStats(g, a).power;
    case "differentPlayers":
      return a.controllerId !== b.controllerId;
    case "sharePermanentType":
      return shares(PERMANENT_TYPES);
    case "shareCardType":
      return shares(CARD_TYPE_WORDS);
    case "lesserManaValue":
      return (g.cardData[b.cardId]?.manaValue ?? 0) <= (g.cardData[a.cardId]?.manaValue ?? 0);
  }
}
