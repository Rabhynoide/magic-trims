import { matchesPermanent } from "../effects.js";
import { isLegalTarget } from "../effects-match.js";
import { rangCible, specAt, type Target } from "../effects-types.js";
import type { CopyExcept, Effect } from "../effects-types.js";
import { cardName, copySpellOnStack, currentTypeLine, log, newInstance, opponentsOf, plural, stackTargetSpecs, targetName } from "../reducer.js";
import { castFilterMatches } from "../triggers-lancer.js";
import { askReplacementChoice } from "../replacement.js";
import { staticsOfKind } from "../statics.js";
import type { CardInstance, GameState, PlayerId, PlayerState, StackAbility } from "../types.js";
import type { EffectContext } from "./context.js";

/** Le sort dont parle une capacité (celui de l'événement, ou sa source), encore sur la pile ou tel qu'il était en la quittant (608.2h : contrecarré, il est copié quand même). */
export function sortSurLaPile(g: GameState, ability: StackAbility | undefined, id: string | undefined): CardInstance | undefined {
  // Ce qu'il était en quittant la pile prime : la même carte relancée depuis est un autre objet (400.7).
  if (ability?.sortParti && ability.sortParti.instanceId === id) return ability.sortParti;
  const ici = id ? g.cards[id] : undefined;
  if (ici?.zone === "stack") return ici.ability ? undefined : ici;
  return undefined;
}

/** « This spell can't be copied » (Choreographed Sparks), « This ability can't be copied » (Gogo, Master of Mimicry). */
export function peutEtreCopie(g: GameState, objet: CardInstance): boolean {
  const data = g.cardData[objet.cardId];
  const texte = objet.ability ? objet.ability.text : (data?.faces?.[objet.faceIndex]?.oracleText ?? data?.oracleText ?? "");
  if (!/\bcan't be copied\b/i.test(texte)) return true;
  log(g, null, `${objet.ability ? `La capacité de ${objet.ability.sourceName}` : cardName(g, objet)} ne peut pas être copié${objet.ability ? "e" : ""}.`);
  return false;
}

/**
 * 707.10 : `n` copies du sort, contrôlées par `controllerId` ; Twinning Staff (614.1a) : une copie de plus par Staff que contrôle
 * le joueur qui copie, dont il peut choisir les cibles. Rend les copies créées (aucune si le sort ne peut pas être copié).
 */
export function copierSort(g: GameState, spell: CardInstance, controllerId: PlayerId, n: number, options: { newTargets?: boolean | undefined; except?: CopyExcept | undefined } = {}): CardInstance[] {
  if (n <= 0 || !peutEtreCopie(g, spell)) return [];
  const copies = Array.from({ length: n }, () => copySpellOnStack(g, spell, controllerId, options.newTargets, options.except));
  return [...copies, ...copiesEnPlus(g, spell, controllerId, options.except)];
}

/** Les copies supplémentaires de Twinning Staff, quand au moins une copie est créée. */
function copiesEnPlus(g: GameState, spell: CardInstance, controllerId: PlayerId, except?: CopyExcept): CardInstance[] {
  const staffs = (g.players[controllerId]?.zones.battlefield ?? []).reduce((t, id) => t + staticsOfKind(g, g.cards[id]!, "copieEnPlus").length, 0);
  if (staffs > 0) log(g, null, `${cardName(g, spell)} est copié ${plural(staffs, "fois", "fois")} de plus.`);
  return Array.from({ length: staffs }, () => copySpellOnStack(g, spell, controllerId, true, except));
}

/** Thousand-Year Storm, Show of Confidence : les autres sorts de ces types lancés ce tour (avant celui-ci) par son lanceur. */
export function autresSortsLances(g: GameState, joueur: PlayerState, spell: CardInstance, par: { types: string[]; avant?: true }): number {
  const sorts = joueur.castHistory?.turn === g.turn.number ? joueur.castHistory.spells : [];
  const rang = sorts.findIndex((r) => r.cardId === spell.instanceId);
  const vus = par.avant && rang >= 0 ? sorts.slice(0, rang) : sorts.filter((_, i) => i !== rang);
  return vus.filter((r) => castFilterMatches({ types: par.types, notTypes: [] }, r)).length;
}

/** Zada, Precursor Golem, Beamsplitter Mage, Zevlor, Ivy, Frontline Heroism, Agrus Kos : des copies qui visent chacune un autre objet (707.10d, 707.10e). */
export function copierPourCibles(c: EffectContext, effect: Extract<Effect, { type: "copiePourCibles" }>): void {
  const { g, ability, sourceName, state, caster } = c;
  const id = ability?.eventCardId;
  const capacite = id && g.cards[id]?.zone === "stack" && g.cards[id]!.ability ? g.cards[id]! : undefined;
  const original = capacite ?? sortSurLaPile(g, ability, id);
  const copieur = effect.parLanceur ? (ability?.eventPlayerId ? g.players[ability.eventPlayerId] : undefined) : caster;
  const visees = original?.targets ?? [];
  if (!original || !copieur || copieur.hasConceded || visees.length === 0 || !peutEtreCopie(g, original)) return;
  // 707.10d : un objet que le sort « pourrait cibler » doit être légal pour chacune de ses cibles.
  const specs = visees.map((_, i) => specAt(stackTargetSpecs(g, original), rangCible(visees, i)));
  if (specs.some((x) => !x)) return;
  const possible = (t: Target): boolean => specs.every((spec) => isLegalTarget(g, spec!, t, copieur.id, original.instanceId));
  const dejaVise = (t: Target): boolean => visees.some((v) => v.kind === t.kind && v.id === t.id);
  const permanents = (): CardInstance[] => g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield.map((x) => g.cards[x]!));
  const convient = (x: CardInstance): boolean => !effect.filter || matchesPermanent(g, x, effect.filter, copieur.id);
  const carte = (x: CardInstance): Target => ({ kind: "card", id: x.instanceId });
  const choisir = (question: string, liste: Target[]): Target | undefined => {
    if (liste.length <= 1) return liste[0];
    const choix = askReplacementChoice(copieur.id, question, liste.map((t) => ({ id: t.id, label: targetName(g, t), ...(t.kind === "card" ? { cardId: t.id } : {}) })), liste[0]!.id);
    return liste.find((t) => t.id === choix);
  };
  const nom = capacite ? `la capacité de ${capacite.ability!.sourceName}` : cardName(g, original);
  let nouvelles: Target[] = [];
  if (effect.vers === "chaque") nouvelles = permanents().filter(convient).map(carte).filter((t) => !dejaVise(t) && possible(t));
  else if (effect.vers === "source" || effect.vers === "jeton") {
    const ids = effect.vers === "source" ? (ability ? [ability.sourceId] : []) : state.lastObjects;
    const vus = ids.map((x) => g.cards[x]).filter((x): x is CardInstance => !!x && x.zone === "battlefield").map(carte);
    // 707.10e : plusieurs jetons créés au lieu d'un (Doubling Season) : le contrôleur de la copie en choisit un.
    const un = choisir(`${sourceName} : quel jeton la copie de ${nom} cible-t-elle ?`, vus.filter(possible));
    nouvelles = un ? [un] : [];
  } else if (effect.vers === "une") {
    // Exterminator Magmarch : « another opponent » : pas celui qui contrôle le permanent visé par l'original.
    const vise = visees[0]!.kind === "card" ? g.cards[visees[0]!.id]?.controllerId : visees[0]!.id;
    const options = permanents().filter((x) => convient(x) && !(effect.autreAdversaire && x.controllerId === vise)).map(carte).filter((t) => !dejaVise(t) && possible(t));
    const un = choisir(`${sourceName} : que cible la copie de ${nom} ?`, options);
    nouvelles = un ? [un] : [];
  } else {
    // Zevlor : pour chaque autre adversaire (celui de l'original exclu), lui ou un permanent qu'il contrôle ; sans cible légale, pas de copie (707.10e).
    const vise = visees[0]!.kind === "card" ? g.cards[visees[0]!.id]?.controllerId : visees[0]!.id;
    for (const adversaire of opponentsOf(g, copieur.id).filter((p) => p.id !== vise)) {
      const options = [{ kind: "player" as const, id: adversaire.id }, ...adversaire.zones.battlefield.map((x) => carte(g.cards[x]!))].filter(possible);
      const un = choisir(`${sourceName} : pour ${adversaire.name}, que cible la copie de ${nom} ?`, options);
      if (un) nouvelles.push(un);
    }
  }
  for (const t of nouvelles) {
    const viser = visees.map((o) => ({ ...o, ...t }));
    if (capacite) copierCapacite(g, capacite, copieur.id, false, viser);
    else copySpellOnStack(g, original, copieur.id, false, undefined, viser);
  }
  if (nouvelles.length > 0 && !capacite) copiesEnPlus(g, original, copieur.id);
  log(g, null, nouvelles.length === 0 ? `${copieur.name} ne peut copier ${nom} pour aucune autre cible.` : `${copieur.name} copie ${nom} ${plural(nouvelles.length, "fois", "fois")} (${nouvelles.map((t) => targetName(g, t)).join(", ")}).`);
}

/** Le sort copié est-il un sort de permanent (la copie devient un jeton, 707.10f) ? */
export function estSortDePermanent(g: GameState, copy: CardInstance): boolean {
  return /\b(?:Artifact|Creature|Enchantment|Land|Planeswalker|Battle)\b/.test(currentTypeLine(g, copy));
}

/** 707.10 : une copie d'une capacité sur la pile (pas activée : elle ne redéclenche pas « whenever you activate »), contrôlée par `controllerId`. */
export function copierCapacite(g: GameState, original: CardInstance, controllerId: PlayerId, newTargets?: boolean, targetsOverride?: Target[]): CardInstance {
  const copy = newInstance(g, original.cardId, controllerId, "stack");
  copy.faceIndex = original.faceIndex;
  copy.ownerId = controllerId;
  copy.isToken = true;
  copy.revealedTo = [...g.turnOrder];
  copy.ability = structuredClone(original.ability);
  copy.targets = (targetsOverride ?? original.targets ?? []).map((t) => ({ ...t }));
  if (original.modes) copy.modes = structuredClone(original.modes);
  if (original.choices) copy.choices = structuredClone(original.choices);
  // 707.10 : la copie reprend la valeur de X choisie pour l'original (Magus Lucea Kane, Unbound Flourishing).
  if (original.xValue !== undefined) copy.xValue = original.xValue;
  // 707.10 : la copie reprend les cibles de l'original. 707.10c / 115.7 : « you may choose new targets for the copy »
  // est facultatif ; le contrôleur de la copie garde ou change les cibles (une cible changée doit être légale, une cible
  // gardée reste même illégale pour lui, et la copie est retirée à la résolution sans cible légale, 608.2b).
  if (newTargets && copy.targets.length > 0) copy.newTargets = true;
  g.stack.push(copy.instanceId);
  return copy;
}

