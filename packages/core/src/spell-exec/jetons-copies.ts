import { addCounters, copiable, copyDataWith, copyTokenKind, copyTokenReplacement, arriverAttaquante, cardName, currentTypeLine, emitEnters, grantAbilityText, log, newInstance, tokenCount } from "../reducer.js";
import { isCreature } from "../combat.js";
import { arriverBloquante } from "../reducer-combat.js";
import { selfCopyEntry } from "../reducer-zones.js";
import { addContinuousEffect } from "../layers.js";
import { matchesPermanent } from "../effects-match.js";
import { editCard } from "../etat-copie.js";
import { askReplacementChoice } from "../replacement.js";
import type { CopyExcept, Effect } from "../effects-types.js";
import type { Duration } from "../effects-types-condition.js";
import type { CardInstance, CardInstanceId, PlayerId, PlayerState } from "../types.js";
import type { EffectContext } from "./context.js";
import { attachByEffect } from "./modifications.js";
import { peutEnchanter } from "./dessus.js";
import { cartesLiees } from "./lancer-gratuit.js";
import { choixDArrivee } from "../choix-d-arrivee.js";

/** Les valeurs copiables d'un objet (707.2). */
export interface ValeursCopie {
  dataId: string;
  faceIndex: number;
}

interface OptionsCopie {
  createur?: PlayerState;
  nombre?: number;
  except?: CopyExcept;
  tapped?: boolean;
  /** Engagé et attaquant (508.4) ; un identifiant : le joueur qu'il attaque. */
  attaque?: boolean | { joueur: PlayerId };
  haste?: boolean;
  duration?: Duration;
  /** Capacité donnée au jeton jusqu'à la fin du tour (sacrifice à l'étape de fin). */
  donne?: string;
  /** Mirror Match : l'attaquant que le jeton, s'il est une créature, bloque en arrivant (509.4) ; le jeton est exilé à la fin du combat. */
  bloque?: CardInstanceId;
  /** Three Dog : le jeton copie d'une Aura arrive attaché à ce permanent ; s'il ne peut pas l'enchanter, il n'est pas créé (303.4i). */
  attache?: CardInstanceId;
  /** Ochre Jelly : « The token enters with N +1/+1 counters on it ». */
  avecPlus?: number;
}

/** Crée des jetons copies (707.2, exceptions 707.9), après les effets qui changent leur nombre ou les remplacent (614). */
export function creerJetonsCopies(c: EffectContext, valeurs: ValeursCopie, o: OptionsCopie): CardInstanceId[] {
  const { g, caster, ability, self, noteObject } = c;
  const createur = o.createur ?? caster;
  const voulus = o.nombre ?? 1;
  if (voulus <= 0) return [];
  const crees: CardInstanceId[] = [];
  // 707.9a : « except it has haste » fait partie des valeurs copiables, sans durée.
  const { haste, marqueurPlus, ...autres } = o.except ?? {};
  const except: CopyExcept = haste ? { ...autres, keywords: [...(autres.keywords ?? []), "haste"] } : autres;
  const copyId = Object.keys(except).length > 0 ? copyDataWith(g, valeurs.dataId, valeurs.faceIndex, except) : valeurs.dataId;
  const n = tokenCount(g, createur.id, voulus, copyTokenKind(g, copyId));
  const sub = n > 0 ? copyTokenReplacement(g, createur.id, copyId) : undefined;
  for (let k = 0; k < n; k++) {
    const jeton = newInstance(g, sub ?? copyId, createur.id, "battlefield");
    jeton.faceIndex = sub || copyId !== valeurs.dataId ? 0 : valeurs.faceIndex;
    jeton.isToken = true;
    // 707.5 : le jeton copie d'une carte qui arrive « en copie de » (Vizier of Many Faces embaumé, une copie de Clone) pose la même question à son arrivée.
    const copie = selfCopyEntry(g, jeton, createur.id);
    if (copie) {
      jeton.copyBaseId = jeton.cardId;
      jeton.cardId = copie.copyDataId;
      jeton.faceIndex = 0;
      if (copie.asCopy.tapped) jeton.tapped = true;
      if (copie.asCopy.untilEndOfTurn) jeton.tempCopyRevert = jeton.copyBaseId;
      if (copie.asCopy.jusquaFaceCachee) jeton.copieJusquaFaceCachee = { copie: jeton.cardId, revert: jeton.copyBaseId };
    }
    const enPlus = jeton.enterExtraCounters;
    delete jeton.enterExtraCounters;
    jeton.summoningSick = true;
    jeton.createdBy = ability?.sourceId ?? c.source.instanceId;
    if (o.attaque || o.tapped) jeton.tapped = true;
    if (o.haste) {
      const duration = o.duration === "forever" ? { type: "forever" as const } : o.duration === "untilYourNextTurn" ? { type: "untilTurnOf" as const, playerId: caster.id } : { type: "endOfTurn" as const };
      addContinuousEffect(g, { layer: 6, duration, affected: [jeton.instanceId], mod: { kind: "keywords", keywords: ["haste"] } });
    }
    if (o.donne) grantAbilityText(g, jeton, o.donne);
    createur.zones.battlefield.push(jeton.instanceId);
    // 303.4f, 303.4g : une Aura sans hôte désigné choisit ce qu'elle enchante ; si rien ne convient, le jeton n'est pas créé.
    if (!o.attache && /\bAura\b/.test(currentTypeLine(g, jeton))) {
      const hotes = [...Object.values(g.cards).filter((x) => x.zone === "battlefield" && x.instanceId !== jeton.instanceId).map((x) => ({ kind: "card" as const, id: x.instanceId })), ...g.turnOrder.filter((id) => !g.players[id]!.hasConceded).map((id) => ({ kind: "player" as const, id }))].filter((h) => peutEnchanter(g, jeton, h, createur.id));
      const sien = (h: (typeof hotes)[number]) => (h.kind === "player" ? h.id : g.cards[h.id]!.controllerId) === createur.id;
      const choisi = hotes.length > 1 ? askReplacementChoice(createur.id, `${c.sourceName} : que doit enchanter le jeton copie de ${cardName(g, jeton)} ?`, hotes.map((h) => (h.kind === "player" ? { id: h.id, label: g.players[h.id]!.name } : { id: h.id, cardId: h.id, label: `${cardName(g, g.cards[h.id]!)} (${g.players[g.cards[h.id]!.controllerId]!.name})` })), (hotes.find(sien) ?? hotes[0]!).id) : hotes[0]?.id;
      const hote = hotes.find((h) => h.id === choisi);
      if (!hote || !attachByEffect(g, jeton, hote.kind === "player" ? { kind: "player", id: hote.id } : { kind: "card", card: g.cards[hote.id]! })) {
        createur.zones.battlefield.splice(createur.zones.battlefield.indexOf(jeton.instanceId), 1);
        log(g, null, `Le jeton copie de ${cardName(g, jeton)} n'a rien à enchanter : il n'est pas créé.`);
        delete g.cards[jeton.instanceId];
        continue;
      }
    }
    if (o.attache && /\bAura\b/.test(currentTypeLine(g, jeton)) && !(g.cards[o.attache] && attachByEffect(g, jeton, { kind: "card", card: g.cards[o.attache]! }))) {
      createur.zones.battlefield.splice(createur.zones.battlefield.indexOf(jeton.instanceId), 1);
      delete g.cards[jeton.instanceId];
      log(g, null, `Le jeton copie de ${g.cardData[jeton.cardId]?.name ?? "l'Aura"} ne peut pas enchanter ${g.cards[o.attache] ? cardName(g, g.cards[o.attache]!) : "cette créature"} : il n'est pas créé.`);
      continue;
    }
    // Arna, Stangg : un Équipement arrive attaché lui aussi ; s'il ne peut pas l'être, il arrive détaché (303.4i ne vaut que pour une Aura).
    if (o.attache && g.cards[o.attache] && !/\bAura\b/.test(currentTypeLine(g, jeton))) attachByEffect(g, jeton, { kind: "card", card: g.cards[o.attache]! });
    if (o.avecPlus) addCounters(g, jeton, "+1/+1", o.avecPlus);
    if (o.bloque) {
      if (isCreature(g, jeton)) arriverBloquante(g, jeton, o.bloque);
      if (g.combat) (g.endOfCombatExile ??= []).push(jeton.instanceId);
    }
    // 508.4 : « tapped and attacking » : il attaque sans avoir été déclaré attaquant, donc sans déclencheur « attacks ».
    const attaque = !!o.attaque && arriverAttaquante(g, jeton, ability?.sourceId ?? self?.instanceId, typeof o.attaque === "object" ? { joueur: o.attaque.joueur } : {});
    if (marqueurPlus) addCounters(g, jeton, marqueurPlus, 1);
    for (const m of enPlus ?? []) if (!m.ifType || new RegExp(`\\b${m.ifType}\\b`).test(g.cardData[jeton.cardId]?.typeLine ?? "")) addCounters(g, jeton, m.kind, m.n);
    noteObject(jeton.instanceId);
    crees.push(jeton.instanceId);
    choixDArrivee(g, jeton);
    emitEnters(g, jeton);
    log(g, null, `${createur.name} crée un jeton copie de ${cardName(g, jeton)}${attaque ? ", engagé et attaquant" : ""}.`);
  }
  return crees;
}

/** La carte de l'événement : ses données quand elle est partie (dernière information connue, 608.2h), sinon les siennes. */
export function valeursEvenement({ g, ability }: EffectContext): ValeursCopie | undefined {
  // « a spell that targets only a single creature …, that creature » : la cible du sort, pas le sort.
  const visee = ability?.eventCibleId ? g.cards[ability.eventCibleId] : undefined;
  if (visee) return visee.zone === "battlefield" ? (visee.faceDown ? undefined : copiable(g, visee)) : (visee.lastKnown?.copie ?? { dataId: visee.cardId, faceIndex: 0 });
  const e = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
  // Infinite Reflection : la créature enchantée à l'arrivée ; partie, ses dernières valeurs copiables (608.2h).
  if (ability?.eventHote) {
    const { moves, copie } = ability.eventHote;
    if (e?.zone === "battlefield" && (e.moves ?? 0) === moves) return copiable(g, e);
    return (e?.lastKnown?.moves === moves ? e.lastKnown.copie : undefined) ?? copie;
  }
  const dataId = ability?.eventDataId ?? (e && !e.faceDown ? e.cardId : undefined);
  if (!dataId || !g.cardData[dataId]) return undefined;
  const faceIndex = ability?.eventFaceIndex ?? e?.faceIndex ?? 0;
  return e ? copiable(g, { ...e, faceDown: false, cardId: dataId, faceIndex }) : { dataId, faceIndex };
}

/** Le permanent auquel la source est attachée, ou l'était en quittant le champ de bataille (608.2h), et ses valeurs copiables. */
export function hoteConnu({ g, ability, self }: EffectContext): { carte: CardInstance; valeurs: ValeursCopie } | undefined {
  const source = self ?? (ability ? g.cards[ability.sourceId] : undefined);
  const id = source?.zone === "battlefield" ? source.attachedTo : source?.lastKnown?.attachedTo;
  const carte = id ? g.cards[id] : undefined;
  if (!carte || (carte.zone === "battlefield" && carte.faceDown)) return undefined;
  return { carte, valeurs: carte.zone === "battlefield" ? copiable(g, carte) : (carte.lastKnown?.copie ?? { dataId: carte.cardId, faceIndex: 0 }) };
}

/** Brique « jetons copies ». Retourne faux si l'effet n'est pas de cette famille. */
export function applyJetonsCopiesEffect(c: EffectContext, effect: Effect): boolean {
  if (effect.type !== "jetonsCopies") return false;
  const { g, source, sourceName, caster, ability, self, state, legal, card, player, allMatching, amountOf, whoOf } = c;
  const { de } = effect;
  // « exile … . If you do, … » : seulement si une carte est bien partie en exil pendant cette résolution.
  if (effect.siExile && !Object.values(state.moves).some((l) => l.some((m) => m.to === "exile"))) return true;
  const deLaCarte = (x: CardInstance): ValeursCopie & { controleur: PlayerId } => ({ ...(x.zone === "battlefield" ? copiable(g, x) : { dataId: x.cardId, faceIndex: 0 }), controleur: x.controllerId });
  const existe = (x: CardInstance | undefined): x is CardInstance => !!x;
  let copies: (ValeursCopie & { controleur?: PlayerId })[] = [];
  if (de === "event") {
    const v = valeursEvenement(c);
    if (v) copies = [v];
  } else if (de === "self") {
    const src = ability ? g.cards[ability.sourceId] : self;
    if (src) copies = [{ ...copiable(g, src), controleur: src.controllerId }];
  } else if (de === "attached") {
    const hote = hoteConnu(c);
    if (hote) copies = [{ ...hote.valeurs, controleur: hote.carte.controllerId }];
  } else if (de === "exiled") {
    // La carte exilée pour le coût, sinon par cette résolution, sinon celles que la source a exilées (607.2a ; plusieurs : une copie de chacune, 607.3).
    const porteur = ability?.sourceId ?? source.instanceId;
    const exilees = Object.values(state.moves).flat().filter((m) => m.to === "exile").map((m) => m.cardId);
    const ids = ability?.costExiledIds ?? (exilees.length > 0 ? exilees : cartesLiees(g, porteur, ability?.sourceMoves).map((x) => x.instanceId));
    let cartes = ids.map((id) => g.cards[id]).filter(existe).filter((x) => x.zone === "exile" && !x.faceDown);
    if (effect.une && cartes.length > 1) {
      const id = askReplacementChoice(caster.id, `${sourceName} : quelle carte exilée copier ?`, cartes.map((x) => ({ id: x.instanceId, cardId: x.instanceId, label: cardName(g, x) })), cartes[0]!.instanceId);
      cartes = cartes.filter((x) => x.instanceId === id);
    }
    copies = cartes.map(deLaCarte);
  } else if (de === "last") {
    copies = state.lastObjects.map((id) => g.cards[id]).filter(existe).filter((x) => x.zone === "battlefield").map(deLaCarte);
  } else if (de === "cible") {
    const x = effect.target !== undefined && legal[effect.target] ? card(effect.target) : undefined;
    // Supplant Form : la créature vient de partir pendant cette résolution : ses dernières valeurs copiables (608.2h).
    const partie = x && x.zone !== "battlefield" && Object.values(state.moves).some((l) => l.some((m) => m.cardId === x.instanceId && m.from === "battlefield"));
    if (x && x.zone !== "stack") copies = [{ ...deLaCarte(x), ...(partie ? x.lastKnown?.copie : {}) }];
  } else if (de === "lot") {
    copies = (ability?.batch ?? []).map((id) => g.cards[id]).filter(existe).filter((x) => !x.faceDown).map((x) => ({ ...(x.zone === "battlefield" ? copiable(g, x) : (x.lastKnown?.copie ?? { dataId: x.cardId, faceIndex: 0 })), controleur: x.controllerId }));
  } else if ("cibles" in de) {
    copies = legal.map((ok, i) => (ok && i >= de.cibles ? card(i) : undefined)).filter(existe).filter((x) => x.zone === "battlefield" && !x.faceDown).map(deLaCarte);
  } else if ("ainsi" in de) {
    const bouges = Object.values(state.moves).flat().filter((m) => m.to === de.ainsi);
    copies = bouges.map((m) => ({ m, x: g.cards[m.cardId] })).filter((o): o is { m: (typeof bouges)[number]; x: CardInstance } => !!o.x && !o.x.faceDown)
      .map(({ m, x }) => ({ ...deLaCarte(x), ...(m.from === "battlefield" ? x.lastKnown?.copie : {}) }))
      .filter((v) => !de.type || new RegExp(`\\b${de.type}\\b`, "i").test(g.cardData[v.dataId]?.faces?.[v.faceIndex]?.typeLine ?? g.cardData[v.dataId]?.typeLine ?? ""));
  } else if ("each" in de) {
    // Les permanents sont comptés à la résolution (608.2h) ; `player` : ceux du joueur ciblé.
    const chez = effect.player !== undefined ? player(effect.player) : undefined;
    if (effect.player !== undefined && !chez) return true;
    copies = (chez ? chez.zones.battlefield.map((id) => g.cards[id]!).filter((x) => matchesPermanent(g, x, { ...de.each, controller: "you" }, chez.id)) : allMatching(de.each).filter((x) => !de.other || x.instanceId !== (ability?.sourceId ?? source.instanceId))).map(deLaCarte);
  } else {
    // « a copy of a [permanent] you control » : pas une cible, choisi à la résolution (608.2d).
    const options = allMatching(de.choix).filter((x) => !de.another || x.instanceId !== (ability?.sourceId ?? source.instanceId));
    const valeur = (x: CardInstance) => g.cardData[x.cardId]?.manaValue ?? 0;
    options.sort((a, b) => valeur(b) - valeur(a));
    const id = options.length <= 1 ? options[0]?.instanceId : askReplacementChoice(caster.id, `${sourceName} : quel permanent copier ?`, options.map((x) => ({ id: x.instanceId, cardId: x.instanceId, label: cardName(g, x) })), options[0]!.instanceId);
    const x = id ? g.cards[id] : undefined;
    if (x) copies = [deLaCarte(x)];
  }
  if (copies.length === 0) {
    log(g, null, `${sourceName} : rien à copier.`);
    return true;
  }
  const nombre = effect.nombre === undefined ? 1 : amountOf(effect.nombre);
  const attaques: OptionsCopie["attaque"][] = typeof effect.attaque === "object" ? whoOf(effect.attaque.joueurs).map((p) => ({ joueur: p.id })) : [effect.attaque];
  const crees: CardInstanceId[] = [];
  for (const v of copies) {
    const createurs = effect.qui === "controleur" ? [g.players[v.controleur ?? caster.id]!] : effect.qui !== undefined ? whoOf(effect.qui) : [caster];
    for (const createur of createurs) for (const attaque of attaques) crees.push(...creerJetonsCopies(c, v, { createur, nombre, except: effect.except, tapped: effect.tapped, attaque, haste: effect.haste, duration: effect.duration }));
  }
  // Hofri Ghostforge : « the exiled card » de la capacité donnée est celle que cette résolution a exilée (607.2, 607.3) ; une copie du jeton n'a pas ce lien.
  if (effect.siExile && effect.except?.abilities?.some((a) => /\bthe exiled card\b/i.test(a))) {
    const exilee = Object.values(state.moves).flat().find((m) => m.to === "exile")?.cardId;
    if (exilee && g.cards[exilee]?.zone === "exile") editCard(g, exilee).jetonsLies = crees;
  }
  return true;
}
