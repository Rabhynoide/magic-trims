/**
 * Les actions de mot-clé qui paient un coût (701.59 rassembler des preuves, 701.67 maîtrise de l'eau, 701.68 flétrir), communes
 * aux sorts, aux capacités activées et aux coûts payés pendant une résolution (garde, « unless you … », « you may … »).
 */
import { creatureStats, isCreature } from "./combat.js";
import { editCard, editCardOf, liveCard } from "./etat-copie.js";
import { parseManaCost } from "./mana.js";
import type { CoutPaye } from "./mana-regle.js";
import { noirsEnVie, sansNoirs } from "./noir-en-vie.js";
import { cardManaOptions, currentTypeLine, manaSurelyShort, restrictionFits } from "./reducer-mana.js";
import { addCounters, avecPoseur } from "./reducer-marqueurs.js";
import { cardName, plural } from "./reducer-divers.js";
import { emit } from "./reducer-instances.js";
import { tapCard } from "./reducer-permanents.js";
import { essaiDePaiement, payMana } from "./reducer-pile.js";
import { ActionError } from "./reducer-types.js";
import { getCard, moveCardTo } from "./reducer-zones.js";
import { askReplacementChoice } from "./replacement.js";
import { countersForbiddenOn, staticsOfKind } from "./statics.js";
import type { CardInstance, CardInstanceId, GameState, PlayerId, PlayerState } from "./types.js";

/** Le mana générique d'un coût, X compris. */
export function manaGenerique(cost: string, x = 0): number {
  return parseManaCost(cost).reduce((n, s) => n + (s.kind === "generic" ? s.amount : s.kind === "x" ? x : 0), 0);
}

/** 701.67a : les artefacts et créatures dégagés de ce joueur, qui paient chacun un mana générique d'un coût de maîtrise de l'eau (le mal d'invocation n'empêche pas de les engager). */
export function engageablesMaitriseEau(g: GameState, playerId: PlayerId, exclude?: CardInstanceId): CardInstance[] {
  return g.players[playerId]!.zones.battlefield
    .map((id) => g.cards[id]!)
    .filter((c) => c.controllerId === playerId && !c.tapped && c.instanceId !== exclude && (isCreature(g, c) || /\bArtifact\b/.test(currentTypeLine(g, c))));
}

/** 701.67a-b : les permanents choisis pour la maîtrise de l'eau, vérifiés ; au plus `max` (le mana générique de ce coût). */
export function cartesMaitriseEau(g: GameState, actor: PlayerState, ids: CardInstanceId[], max: number, exclude?: CardInstanceId): CardInstance[] {
  const cards = [...new Set(ids)].map((id) => getCard(g, id));
  for (const c of cards) {
    if (c.zone !== "battlefield" || c.controllerId !== actor.id || (!isCreature(g, c) && !/\bArtifact\b/.test(currentTypeLine(g, c)))) throw new ActionError("Maîtrise de l'eau : il faut engager des artefacts ou des créatures que tu contrôles.");
    if (c.instanceId === exclude) throw new ActionError(`${cardName(g, c)} s'engage déjà pour ce coût : choisis d'autres permanents.`);
    if (c.tapped) throw new ActionError(`${cardName(g, c)} est déjà engagé.`);
  }
  if (cards.length > max) throw new ActionError(`Maîtrise de l'eau : seulement ${max} mana générique à payer.`);
  return cards;
}

/** Le mana de ce joueur ne suffit-il pas, à coup sûr, à payer ce coût (`extra` : taxe, ou réduction si négatif) ? */
function manaInsuffisant(g: GameState, actor: PlayerState, cost: string, x: number, extra: number, exclude?: CardInstanceId): boolean {
  // K'rrik : au mieux, chaque {B} payable en points de vie l'est.
  cost = sansNoirs(cost, noirsEnVie(g, actor, cost, false));
  return manaSurelyShort(g, actor, { ...actor.manaPool }, parseManaCost(cost), x, extra, exclude ?? "", undefined, /\{X\}/.test(cost));
}

/** Sans permanent choisi et sans assez de mana, le joueur doit choisir ce qu'il engage : le refus le dit au lieu d'annoncer un manque de mana. */
export function exigerChoixMaitriseEau(g: GameState, actor: PlayerState, cost: string, x: number, extra: number, max: number, exclude?: CardInstanceId): void {
  const n = Math.min(max, engageablesMaitriseEau(g, actor.id, exclude).length);
  if (n > 0 && manaInsuffisant(g, actor, cost, x, extra, exclude) && !manaInsuffisant(g, actor, cost, x, extra - n, exclude)) {
    throw new ActionError("Choisis les artefacts et créatures à engager pour la maîtrise de l'eau : tu n'as pas assez de mana.");
  }
}

/** Maîtrise de l'eau payée pendant une résolution (garde, « you may waterbend ») : une question par permanent engagé, jusqu'à « payer le reste en mana ». */
export function choisirMaitriseEau(g: GameState, actor: PlayerState, cost: string, sourceName: string): CardInstance[] {
  const max = manaGenerique(cost);
  const out: CardInstance[] = [];
  const reste = engageablesMaitriseEau(g, actor.id).sort((a, b) => (isCreature(g, a) ? creatureStats(g, a).power : 0) - (isCreature(g, b) ? creatureStats(g, b).power : 0));
  while (out.length < max && reste.length > 0) {
    const enMana = !manaInsuffisant(g, actor, cost, 0, -out.length);
    const options = [...(enMana ? [{ id: "mana", label: out.length > 0 ? "Payer le reste en mana" : "Tout payer en mana" }] : []), ...reste.map((c) => ({ id: c.instanceId as string, label: cardName(g, c), cardId: c.instanceId }))];
    const id = askReplacementChoice(actor.id, `${sourceName} : maîtrise de l'eau ${cost} (${out.length} sur ${max} payé) : quel artefact ou quelle créature engager ?`, options, options[0]!.id);
    if (id === "mana") break;
    out.push(reste.splice(Math.max(0, reste.findIndex((c) => c.instanceId === id)), 1)[0]!);
  }
  for (const c of out) tapCard(g, editCardOf(g, c));
  return out;
}

/** Ce joueur peut-il payer ce coût de maîtrise de l'eau, en mana ou en engageant ses permanents ? */
export function peutMaitriserEau(g: GameState, actor: PlayerState, cost: string): boolean {
  const engageables = engageablesMaitriseEau(g, actor.id);
  const max = Math.min(manaGenerique(cost), engageables.length);
  if (manaInsuffisant(g, actor, cost, 0, -max)) return false;
  // Les permanents qui ne produisent pas de mana s'engagent d'abord : les autres servent au reste du coût.
  const ordre = engageables.sort((a, b) => cardManaOptions(g, a).length - cardManaOptions(g, b).length);
  for (let n = 0; n <= max; n++) {
    const paye = essaiDePaiement(g, actor, (essai, lui) => {
      for (const c of ordre.slice(0, n)) tapCard(essai, editCard(essai, c.instanceId));
      return payMana(essai, lui, cost, 0, -n, undefined, "payer ce coût");
    });
    if (paye) return true;
  }
  return false;
}

/**
 * Ce joueur peut-il payer ce coût de mana pendant une résolution (Chain Lightning) ? 118.3 : un coût impossible ne se propose pas. Le majorant
 * écarte vite les cas sûrs ; le paiement lui-même est essayé ensuite sur une copie (un Signet seul n'a rien pour payer son {1}, #1237).
 */
export function peutPayerMana(g: GameState, actor: PlayerState, cost: string): boolean {
  return !manaInsuffisant(g, actor, cost, 0, 0) && essaiDePaiement(g, actor, (essai, lui) => payMana(essai, lui, cost, 0, 0, undefined, "payer ce coût")) !== null;
}

/**
 * Chorus of the Conclave : « As an additional cost to cast creature spells, you may pay any amount of mana » (601.2b) : une question par permanent qui le
 * permet, avant de payer. Rend le mana générique ajouté au coût, autant que de marqueurs +1/+1. `extra` : taxe, moins ce que les réductions et les
 * permanents engagés paient déjà.
 */
export function manaEnPlusChoisi(g: GameState, actor: PlayerState, card: CardInstance, spell: CoutPaye, cost: string, x: number, extra: number, nom: string): number {
  if (!/\bCreature\b/.test(spell.typeLine)) return 0;
  const reserve = () => {
    const pool = { ...actor.manaPool };
    for (const r of actor.restrictedMana ?? []) if (restrictionFits(r, spell, /\{X\}/.test(cost))) pool[r.mana] += 1;
    return pool;
  };
  const manque = (n: number) => manaSurelyShort(g, actor, reserve(), parseManaCost(sansNoirs(cost, noirsEnVie(g, actor, cost, true))), x, extra + n, card.instanceId, spell, /\{X\}/.test(cost));
  let total = 0;
  for (const id of actor.zones.battlefield) {
    for (let i = staticsOfKind(g, g.cards[id]!, "manaEnPlusCreature").length; i > 0; i--) {
      let max = 0;
      while (max < 999 && !manque(total + max + 1)) max++;
      if (max === 0) continue;
      const pick = askReplacementChoice(actor.id, `${nom} : combien de mana payer en plus, pour autant de marqueurs +1/+1 (${cardName(g, g.cards[id]!)}) ?`, Array.from({ length: max + 1 }, (_, k) => ({ id: String(k), label: k === 0 ? "Rien de plus" : `{${k}} : ${plural(k, "marqueur +1/+1", "marqueurs +1/+1")}` })), "0");
      total += Number(pick);
    }
  }
  return total;
}

/** 701.68a : les créatures sur lesquelles ce joueur peut mettre des marqueurs -1/-1 en flétrissant. */
export function creaturesAFletrir(g: GameState, playerId: PlayerId): CardInstance[] {
  return g.players[playerId]!.zones.battlefield.map((id) => g.cards[id]!).filter((k) => k.controllerId === playerId && isCreature(g, k) && !countersForbiddenOn(g, k));
}

/** 701.68a : la créature choisie par ce joueur pour « blight N » (celle qui survit est proposée d'abord, puis la moins chère), ou rien s'il n'en contrôle pas. */
export function choisirFletrie(g: GameState, playerId: PlayerId, n: number, sourceName: string): CardInstance | undefined {
  const survit = (k: CardInstance) => (creatureStats(g, k).toughness > n ? 0 : 1);
  const cands = creaturesAFletrir(g, playerId).sort((a, b) => survit(a) - survit(b) || (g.cardData[a.cardId]?.manaValue ?? 0) - (g.cardData[b.cardId]?.manaValue ?? 0));
  if (cands.length < 2) return cands[0];
  const id = askReplacementChoice(playerId, `${sourceName} : sur quelle créature mettre ${plural(n, "marqueur -1/-1", "marqueurs -1/-1")} ?`, cands.map((k) => ({ id: k.instanceId, label: cardName(g, k), cardId: k.instanceId })), cands[0]!.instanceId);
  return cands.find((k) => k.instanceId === id);
}

/** 701.68a : flétrir N en coût : N marqueurs -1/-1 sur la créature choisie. */
export function fletrir(g: GameState, playerId: PlayerId, card: CardInstance, n: number): void {
  avecPoseur(playerId, () => addCounters(g, liveCard(g, card), "-1/-1", n), true);
}

const valeur = (g: GameState, k: CardInstance): number => g.cardData[k.cardId]?.manaValue ?? 0;

/** 701.59b : le cimetière de ce joueur suffit-il à rassembler des preuves N ? */
export function peutRassemblerPreuves(g: GameState, playerId: PlayerId, n: number): boolean {
  return g.players[playerId]!.zones.graveyard.reduce((t, id) => t + valeur(g, g.cards[id]!), 0) >= n;
}

/** 701.59a : les cartes choisies pour rassembler des preuves N, vérifiées (`exclude` : le sort ou la source, qui ne peut pas payer). */
export function cartesPreuves(g: GameState, actor: PlayerState, ids: CardInstanceId[], n: number, exclude?: CardInstanceId): CardInstance[] {
  const cards = [...new Set(ids)].map((id) => getCard(g, id));
  for (const c of cards) if (c.zone !== "graveyard" || c.ownerId !== actor.id || c.instanceId === exclude) throw new ActionError(`${cardName(g, c)} ne convient pas : il faut des cartes de ton cimetière.`);
  const total = cards.reduce((t, c) => t + valeur(g, c), 0);
  if (total < n) {
    throw new ActionError(peutRassemblerPreuves(g, actor.id, n)
      ? `Choisis des cartes de ton cimetière de valeur de mana totale ${n} ou plus pour rassembler des preuves (${total} choisie).`
      : `Rassembler des preuves ${n} : ton cimetière n'a pas assez de cartes (valeur de mana totale ${n} ou plus).`);
  }
  return cards;
}

/** 701.59a, pendant une résolution : autant de cartes qu'on veut, jusqu'à la valeur demandée ou au-delà ; la plus chère est proposée d'abord. */
export function choisirPreuves(g: GameState, playerId: PlayerId, n: number, sourceName: string): CardInstance[] {
  const reste = g.players[playerId]!.zones.graveyard.map((id) => g.cards[id]!).sort((a, b) => valeur(g, b) - valeur(g, a));
  const out: CardInstance[] = [];
  let total = 0;
  while (reste.length > 0) {
    const options = [...(total >= n ? [{ id: "fin", label: "Terminer" }] : []), ...reste.map((x) => ({ id: x.instanceId as string, label: `${cardName(g, x)} (${valeur(g, x)})`, cardId: x.instanceId }))];
    const id = askReplacementChoice(playerId, `${sourceName} : rassembler des preuves ${n} (${total} choisi) : quelle carte de ton cimetière exiler ?`, options, options[0]!.id);
    if (id === "fin") break;
    const k = reste.splice(Math.max(0, reste.findIndex((x) => x.instanceId === id)), 1)[0]!;
    out.push(k);
    total += valeur(g, k);
  }
  return out;
}

/** Exile les cartes d'une collecte de preuves et l'annonce (« Whenever you collect evidence »). `source` : elles lui sont liées (« exiled with it », 607.2a). */
export function exilerPreuves(g: GameState, playerId: PlayerId, cards: CardInstance[], source?: CardInstanceId): void {
  for (const c of cards) {
    const moved = moveCardTo(g, c.instanceId, "exile", "top");
    if (source && moved.zone === "exile") editCardOf(g, moved).exiledWith = source;
  }
  emit(g, { type: "evidenceCollected", playerId });
}
