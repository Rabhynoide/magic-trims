import { objectInfo } from "../combat.js";
import { noterRevelees } from "./revelees.js";
import type { Effect } from "../effects.js";
import type { BrancheCarte, ConditionDessus, FiltreCarte, GroupeDeNoms, RefNom } from "../effects-types-effets-9.js";
import type { BorneMv } from "../effects-types-quantites.js";
import { addContinuousEffect, characteristics } from "../layers.js";
import { creatureTypesInGame } from "../reducer-effets.js";
import { auraTarget, matchesPermanent } from "../effects.js";
import { nomsDeCarte } from "../statics-noms.js";
import { nameOf } from "../triggers-conditions.js";
import { attachByEffect } from "./modifications.js";
import { protectedFromObject } from "../combat.js";
import { addCounters, addRevealed, announceReveal, opponentsOf, askOrderByChoice, attackDefender, cardName, faceTypeLine, log, moveCardTo, plural, shuffleLibrary } from "../reducer.js";
import { askReplacementChoice } from "../replacement.js";
import { nextRandom, shuffleInPlace } from "../rng.js";
import { cardTypeLine, mostCommonCreatureType, sharesCreatureType, typeLineHasCreatureType, attacheInterdite } from "../statics.js";
import type { CardInstance, CardInstanceId, GameState, PlayerId, Zone } from "../types.js";
import type { EffectContext, EtatDessus } from "./context.js";

type Prise = Extract<Effect, { type: "topTake" }>;

const TYPES_DE_CARTE = ["Artifact", "Battle", "Creature", "Enchantment", "Instant", "Kindred", "Land", "Planeswalker", "Sorcery"];

export const nouveauDessus = (ids: CardInstanceId[], zone: Zone): EtatDessus => ({ ids: [...ids], zone, hits: ids.length === 1 ? [...ids] : [], prises: [], enAttente: [], rangees: [], fait: ids.length > 0 });

const compare = (b: BorneMv, c: EffectContext) => {
  const borne = c.amountOf(b.amount);
  return (n: number) => (b.cmp === "lt" ? n < borne : b.cmp === "eq" ? n === borne : b.cmp === "ge" ? n >= borne : n <= borne);
};

/** Le texte de règles de la face avant (changelin, mots-clés imprimés : ils valent dans toutes les zones, 604.3, 702.73a). */
const texteDe = (c: EffectContext, x: CardInstance) => {
  const d = c.g.cardData[x.cardId];
  return d?.faces?.[0]?.oracleText ?? d?.oracleText ?? "";
};

function brancheConvient(c: EffectContext, x: CardInstance, b: BrancheCarte): boolean {
  const { g, ability, source } = c;
  const d = g.cardData[x.cardId];
  if (!d) return false;
  const ligne = faceTypeLine(g, x, 0);
  const texte = texteDe(c, x);
  const a = (mot: string) =>
    mot === "permanent"
      ? !/\b(?:Instant|Sorcery)\b/.test(ligne)
      : mot === "historic"
        ? /\b(?:Legendary|Artifact|Saga)\b/.test(ligne)
        : /^[a-z]/.test(mot)
          ? new RegExp(`\\b${mot}\\b`, "i").test(ligne)
          : typeLineHasCreatureType(ligne, texte, mot);
  if (b.mots?.some((m) => !a(m)) || b.sauf?.some(a)) return false;
  const couleurs = (d.colors ?? []) as string[];
  if (b.couleurs && !b.couleurs.some((k) => couleurs.includes(k))) return false;
  if (b.incolore && couleurs.length > 0) return false;
  if (b.mv && !compare(b.mv, c)(d.manaValue ?? 0)) return false;
  if (b.force && !compare(b.force, c)(objectInfo(g, x).power)) return false;
  if (b.endurance && !compare(b.endurance, c)(objectInfo(g, x).toughness)) return false;
  // Seule une carte de créature (ou de véhicule, 208.3a) a une force et une endurance.
  if ((b.force || b.endurance) && (d.faces?.[0]?.power ?? d.power) === undefined) return false;
  if (b.multicolore && couleurs.length < 2) return false;
  if (b.mvParmi && !b.mvParmi.includes(d.manaValue ?? 0)) return false;
  if (b.mvParite && ((d.manaValue ?? 0) % 2 === 0) !== (b.mvParite === "pair")) return false;
  if (b.forceOuEndurance) {
    const info = objectInfo(g, x);
    const ok = compare(b.forceOuEndurance, c);
    if ((d.faces?.[0]?.power ?? d.power) === undefined || (!ok(info.power) && !ok(info.toughness))) return false;
  }
  if (b.typeDeBase && !/\b(?:Plains|Island|Swamp|Mountain|Forest)\b/.test(ligne)) return false;
  if (b.sansCapacite && texte.replace(/\([^)]*\)/g, "").trim() !== "") return false;
  if (b.noms || b.sansNom || b.memeNom) {
    // 201.2 : une carte à deux moitiés a chacun de ses noms.
    const noms = d.name.split(" // ");
    const a = (n: string) => (n === "~" ? nomsDe(c, "self") : [n]).some((v) => noms.includes(v));
    if ((b.noms && !b.noms.some(a)) || b.sansNom?.some(a)) return false;
    if (b.memeNom && !nomsDe(c, b.memeNom).some((n) => noms.includes(n))) return false;
  }
  if (b.nomParmi || b.autreNomQue) {
    const ici = d.name.split(" // ");
    if (b.nomParmi && !nomsDuGroupe(c, b.nomParmi, x.instanceId).some((n) => ici.includes(n))) return false;
    if (b.autreNomQue && nomsDuGroupe(c, b.autreNomQue).some((n) => ici.includes(n))) return false;
  }
  if (b.peutEnchanter) {
    const hote = g.cards[(b.peutEnchanter === "self" ? (ability?.sourceId ?? source.instanceId) : ability?.eventCardId) ?? ""];
    if (!hote || !peutEnchanter(g, x, { kind: "card", id: hote.instanceId }, c.caster.id)) return false;
  }
  if (b.coutX && !/\{X\}/.test(d.faces?.[0]?.manaCost ?? d.manaCost ?? "")) return false;
  if (b.motsCles && !b.motsCles.some((k) => new RegExp(`(?:^|, |\\n)${k}\\b`, "im").test(texte))) return false;
  if (b.typeCreature || b.typeCarte) {
    const autreId = b.typeCreature === "self" ? (ability?.sourceId ?? source.instanceId) : ability?.eventCardId;
    const autre = autreId ? g.cards[autreId] : undefined;
    if (!autre) return false;
    // 608.2h : un objet qui a quitté le champ de bataille est lu tel qu'il y était.
    const autreLigne = autre.zone !== "battlefield" && autre.lastKnown?.typeLine ? autre.lastKnown.typeLine : cardTypeLine(g, autre);
    if (b.typeCreature && !sharesCreatureType({ typeLine: ligne, oracleText: texte }, { typeLine: autreLigne, oracleText: texteDe(c, autre) })) return false;
    if (b.typeCarte && !TYPES_DE_CARTE.some((t) => new RegExp(`\\b${t}\\b`).test(ligne) && new RegExp(`\\b${t}\\b`).test(autreLigne))) return false;
  }
  if (b.couleurCommune) {
    const autreId = b.couleurCommune === "self" ? (ability?.sourceId ?? source.instanceId) : ability?.eventCardId;
    const autre = autreId ? g.cards[autreId] : undefined;
    if (!autre) return false;
    // 608.2h : un objet qui a quitté le champ de bataille est lu tel qu'il y était.
    const sesCouleurs = autre.zone !== "battlefield" && autre.lastKnown?.colors ? autre.lastKnown.colors : characteristics(g, autre).colors;
    if (!couleurs.some((k) => sesCouleurs.includes(k as never))) return false;
  }
  if (b.typeChoisi) {
    const type = c.state.top?.typeChoisi ?? source.chosenType ?? (ability ? g.cards[ability.sourceId]?.chosenType : undefined);
    if (!type || !typeLineHasCreatureType(ligne, texte, type)) return false;
  }
  return true;
}

/** Les noms d'un groupe d'objets ; `sauf` : la carte comparée elle-même. */
export function nomsDuGroupe(c: EffectContext, groupe: GroupeDeNoms, sauf?: CardInstanceId): string[] {
  const { g, ability, source, caster } = c;
  const noms = (id: CardInstanceId) => (g.cards[id]!.faceDown ? [] : (nameOf(g, g.cards[id]!) ?? "").split(" // ").filter(Boolean));
  if (groupe === "cimetiere") return caster.zones.graveyard.filter((id) => id !== sauf).flatMap(noms);
  const enJeu = g.turnOrder.flatMap((p) => g.players[p]!.zones.battlefield);
  if (groupe === "attachesAuJoueur") {
    const porteur = ability ? g.cards[ability.sourceId] : source;
    const hote = porteur?.zone === "battlefield" ? porteur.attachedTo : porteur?.lastKnown?.attachedTo;
    return hote ? enJeu.filter((id) => g.cards[id]!.attachedTo === hote && /\bCurse\b/.test(cardTypeLine(g, g.cards[id]!))).flatMap(noms) : [];
  }
  return enJeu.filter((id) => matchesPermanent(g, g.cards[id]!, groupe.permanents, caster.id)).flatMap(noms);
}

/** Les noms de l'objet désigné (« with the same name as that creature »). */
export function nomsDe(c: EffectContext, ref: RefNom): string[] {
  const { g, ability, source, targets, caster } = c;
  if (ref === "dessus") {
    const id = c.state.top?.prises.at(-1) ?? c.state.top?.hits.at(-1) ?? c.state.exiledThisWay.at(-1) ?? c.state.lastObjects?.at(-1);
    return id ? nomsDeCarte(g, g.cards[id]) : [];
  }
  if (typeof ref === "object" && "autre" in ref) {
    const soi = ability?.sourceId ?? source.instanceId;
    return caster.zones.battlefield.filter((id) => id !== soi && matchesPermanent(g, g.cards[id]!, ref.autre, caster.id)).flatMap((id) => (g.cards[id]!.faceDown ? [] : (nameOf(g, g.cards[id]!) ?? "").split(" // ")));
  }
  const t = typeof ref === "object" ? targets[ref.target] : undefined;
  // 608.2b : une cible devenue illégale ne donne plus d'information.
  const id = typeof ref === "object" ? (c.legal[ref.target] && t?.kind === "card" ? t.id : undefined) : ref === "self" ? (ability?.sourceId ?? source.instanceId) : ability?.eventCardId;
  const x = id ? g.cards[id] : undefined;
  // 708.2 : un objet face cachée n'a pas de nom.
  if (!x || x.faceDown) return [];
  return (nameOf(g, x) ?? "").split(" // ").filter(Boolean);
}

export const convient = (c: EffectContext, id: CardInstanceId, filtre: FiltreCarte | undefined) => {
  const x = c.g.cards[id];
  return !!x && (!filtre || filtre.some((b) => brancheConvient(c, x, b)));
};

/** `ifTop` : la condition d'une phrase, vérifiée une seule fois pour tous ses effets ; une prise ou une révélation sautée compte comme non faite. */
export function conditionDessus(c: EffectContext, effect: Effect, cond: ConditionDessus, index: number): boolean {
  const top = c.state.top;
  if (!top) return false;
  const cle = JSON.stringify(cond);
  let tenue: boolean;
  if (top.verifiee?.cond === cle && top.verifiee.index === index - 1) tenue = top.verifiee.tenue;
  else {
    tenue = cond.pris === undefined || cond.pris === top.fait;
    if (cond.filtre) tenue &&= (cond.pris ? top.prises : cond.parmi ? top.ids : top.hits).some((id) => convient(c, id, cond.filtre)) !== !!cond.non;
  }
  top.verifiee = { cond: cle, index, tenue };
  if (!tenue && cond.pris === undefined && (effect.type === "topTake" || effect.type === "topReveal")) {
    top.fait = false;
    top.prises = [];
  }
  return tenue;
}

type Hote = { kind: "card" | "player"; id: string };

/** Cette carte d'Aura peut-elle enchanter cet objet ou ce joueur, sous le contrôle de `maitre` (303.4a, 303.4f) ? */
export function peutEnchanter(g: GameState, aura: CardInstance, hote: Hote, maitre: PlayerId): boolean {
  const d = g.cardData[aura.cardId];
  const spec = auraTarget(d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "", d?.faces?.[0]?.oracleText ?? d?.oracleText ?? "");
  if (hote.kind === "player") return !!spec?.player && !(spec.opponent && !opponentsOf(g, maitre).some((p) => p.id === hote.id));
  const x = g.cards[hote.id];
  return !!x && x.zone === "battlefield" && !!spec?.permanent && matchesPermanent(g, x, spec.permanent, maitre) && !protectedFromObject(g, x, aura) && !attacheInterdite(g, x, aura);
}

const estAura = (g: GameState, x: CardInstance) => /\bAura\b/.test(faceTypeLine(g, x, 0));

const VERS = {
  hand: "dans la main",
  battlefield: "sur le champ de bataille",
  graveyard: "dans le cimetière",
  exile: "en exil",
  top: "sur le dessus de la bibliothèque",
  bottom: "au-dessous de la bibliothèque",
  shuffle: "dans la bibliothèque, mélangée",
} as const;

/** Range des cartes au-dessus ou au-dessous de la bibliothèque : au hasard, ou dans l'ordre choisi par `chooser` (401.4). */
export function ranger(c: EffectContext, ids: CardInstanceId[], to: "top" | "bottom", random: boolean, chooser: PlayerId): void {
  const { g, sourceName } = c;
  let ordre = [...ids];
  if (random) g.rngState = shuffleInPlace(ordre, g.rngState);
  else if (ordre.length > 1) ordre = askOrderByChoice(g, chooser, ordre, `${sourceName} : cartes ${to === "top" ? "remises sur" : "mises sous"} la bibliothèque`);
  if (to === "top") ordre.reverse();
  for (const id of ordre) moveCardTo(g, id, "library", to);
}

export function applyDessusEffect(c: EffectContext, effect: Effect): boolean {
  const { g, caster, ability, sourceName, state, whoOf, amountOf, noteObject } = c;
  const nom = (id: CardInstanceId) => cardName(g, g.cards[id]!);
  const noms = (ids: CardInstanceId[]) => (ids.length > 0 ? ids.map(nom).join(", ") : "aucune carte");
  switch (effect.type) {
    case "topLook": {
      state.top = nouveauDessus([], "library");
      delete state.drawnRevealed;
      state.exiledThisWay = [];
      delete state.revealHits;
      const joueurs = whoOf(effect.who);
      if (effect.may && askReplacementChoice(caster.id, `${sourceName} : ${effect.how === "reveal" ? "révéler" : "regarder"} le dessus de la bibliothèque ?`, [{ id: "oui", label: "Oui" }, { id: "non", label: "Non" }], "oui") !== "oui") {
        state.top.fait = false;
        return true;
      }
      if (effect.choixType && ability) {
        const types = creatureTypesInGame(g);
        const courant = mostCommonCreatureType(g, caster.id);
        if (types.length > 0) state.top.typeChoisi = askReplacementChoice(caster.id, `${sourceName} : choisis un type de créature`, types.map((t) => ({ id: t, label: t })), types.includes(courant) ? courant : types[0]!);
        log(g, null, `${caster.name} choisit le type ${state.top.typeChoisi ?? courant} (${sourceName}).`);
      }
      for (const p of joueurs) {
        const n = Math.max(0, amountOf(effect.count, p));
        let vues: CardInstanceId[];
        if (effect.mainAuHasard) {
          const ordre = [...p.zones.hand];
          g.rngState = shuffleInPlace(ordre, g.rngState);
          vues = ordre.slice(0, n);
          state.top.zone = "hand";
        } else if (effect.until) {
          vues = [];
          const trouvees: CardInstanceId[] = [];
          for (const id of n > 0 ? p.zones.library : []) {
            vues.push(id);
            if (convient(c, id, effect.until)) trouvees.push(id);
            if (trouvees.length >= n) break;
          }
          state.top.hits.push(...trouvees);
        } else vues = p.zones.library.slice(0, n);
        state.top.ids.push(...vues);
        for (const id of vues) addRevealed(g, g.cards[id]!, effect.how === "reveal" ? g.turnOrder : [caster.id]);
        // Parley : « for each nonland card revealed this way » compte ces cartes (sans déplacement).
        if (effect.how === "reveal") noterRevelees(g, vues);
        if (effect.how === "reveal") {
          announceReveal(g, p.id, vues);
          log(g, null, `${p.name} révèle ${noms(vues)} (${sourceName}).`);
        } else log(g, null, `${caster.name} regarde ${plural(vues.length, "carte")} du dessus de la bibliothèque de ${p.name} (${sourceName}).`);
      }
      if (!effect.until && state.top.ids.length === 1) state.top.hits = [...state.top.ids];
      state.top.fait = true;
      if (state.top.hits.length === 1) state.drawnRevealed = state.top.hits[0]!;
      state.revealedCount = state.top.ids.length;
      return true;
    }
    case "topReveal": {
      const top = state.top;
      if (!top) return true;
      const ids = top.hits.filter((id) => g.cards[id]?.zone === top.zone);
      top.prises = [];
      top.fait = ids.length > 0 && (!effect.may || askReplacementChoice(caster.id, `${sourceName} : révéler ${noms(ids)} ?`, [{ id: "oui", label: "Révéler" }, { id: "non", label: "Ne pas révéler" }], "oui", true) === "oui");
      if (!top.fait) return true;
      top.prises = ids;
      for (const id of ids) addRevealed(g, g.cards[id]!, g.turnOrder);
      announceReveal(g, caster.id, ids);
      log(g, null, `${caster.name} révèle ${noms(ids)} (${sourceName}).`);
      return true;
    }
    case "topTake": {
      if (state.top) prendre(c, effect, state.top);
      return true;
    }
    case "topRest": {
      const top = state.top;
      if (!top) return true;
      for (const pid of g.turnOrder) {
        const reste = top.ids.filter((id) => !top.rangees.includes(id) && !top.enAttente.includes(id) && g.cards[id]?.zone === (top.zoneDe?.[id] ?? top.zone) && g.cards[id]!.ownerId === pid);
        if (reste.length === 0) continue;
        const p = g.players[pid]!;
        if (effect.to === "top" || effect.to === "bottom") {
          // 401.4 : dans l'ordre choisi par le joueur qui les a regardées (les siennes, ou celles d'un autre).
          ranger(c, reste, effect.to, !!effect.random, top.zone === "library" && !g.cards[reste[0]!]!.revealedTo.includes(pid) ? caster.id : pid);
        } else if (effect.to === "shuffle") shuffleLibrary(g, p);
        else for (const id of reste) moveCardTo(g, id, effect.to, "top", effect.to === "battlefield" && effect.tapped ? { tapped: true } : undefined);
        log(g, null, `${plural(reste.length, "carte")} de ${p.name} : ${VERS[effect.to]}.`);
        // Remises dans la bibliothèque : « the rest » ne les désigne plus.
        top.rangees.push(...reste);
      }
      return true;
    }
    case "topGain": {
      const at = (state.top?.prises ?? []).filter((id) => g.cards[id]?.zone === "battlefield");
      if (at.length === 0) return true;
      addContinuousEffect(g, { layer: 6, duration: effect.nextTurn ? { type: "untilTurnOf", playerId: c.caster.id } : { type: effect.forever ? "forever" : "endOfTurn" }, affected: at, mod: { kind: "keywords", keywords: effect.keywords } });
      // « Sacrifice it at the beginning of the next end step » désigne encore ces cartes (603.7).
      for (const id of at) noteObject(id);
      return true;
    }
    default:
      return false;
  }

  function prendre(c: EffectContext, effect: Prise, top: EtatDessus): void {
    const enPlace = (id: CardInstanceId) => !top.rangees.includes(id) && g.cards[id]?.zone === (top.zoneDe?.[id] ?? top.zone);
    const secret = !(top.ids.length > 0 && top.ids.every((id) => g.turnOrder.every((p) => g.cards[id]?.zone !== "library" || g.cards[id]!.revealedTo.includes(p))));
    let candidats = (effect.hits ? top.hits : top.ids).filter((id) => enPlace(id) && convient(c, id, effect.filtre));
    // 400.4a : une carte d'éphémère ou de rituel ne va pas sur le champ de bataille.
    if (effect.to === "battlefield") candidats = candidats.filter((id) => !/\b(?:Instant|Sorcery)\b/.test(faceTypeLine(g, g.cards[id]!, 0)));
    // Un Équipement ou une Aura mis « attaché à » : l'hôte désigné ; une Aura sans hôte désigné : au choix de son contrôleur (303.4f).
    const designe = hoteDesigne(effect.attache);
    // 303.4g, 303.4i : une Aura qui n'a rien à enchanter reste où elle est.
    if (effect.to === "battlefield") candidats = candidats.filter((id) => !estAura(g, g.cards[id]!) || (effect.attache ? !!designe && peutEnchanter(g, g.cards[id]!, designe, maitreDe(id)) : hotesDe(id).length > 0));
    if (effect.to === "exile") state.exiledThisWay = [];
    const vers = effect.to ? VERS[effect.to] : "à part";
    const proprietaire = candidats[0] ? g.cards[candidats[0]]!.ownerId : caster.id;
    // Aucun adversaire (cible devenue illégale, joueurs partis) : personne ne choisit, rien n'est mis à part (608.2d).
    const designeur = typeof effect.chooser === "object" ? whoOf(effect.chooser.joueur)[0]?.id : effect.chooser === "owner" ? proprietaire : caster.id;
    if (designeur === undefined) candidats = [];
    const chooser = designeur ?? caster.id;
    const mv = (id: CardInstanceId) => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
    let choisies: CardInstanceId[] = [];
    let budget = effect.totalMv !== undefined ? amountOf(effect.totalMv) : Infinity;
    const voulu = effect.max === "all" || effect.max === "any" ? candidats.length : Math.max(0, amountOf(effect.max));
    if (effect.random && effect.to !== "bottom") {
      const reste = [...candidats];
      while (choisies.length < voulu && reste.length > 0) {
        const r = nextRandom(g.rngState);
        g.rngState = r.state;
        choisies.push(...reste.splice(Math.floor(r.value * reste.length), 1));
      }
    } else if (effect.max === "all") {
      choisies = candidats;
      if (effect.may && choisies.length > 0) {
        const ok = askReplacementChoice(chooser, `${sourceName} : mettre ${noms(choisies)} ${vers} ?`, [{ id: "oui", label: "Oui" }, { id: "non", label: "Non" }], avantageux(effect, chooser, proprietaire) ? "oui" : "non", secret);
        if (ok !== "oui") choisies = [];
      }
    } else if (!effect.may && !effect.chacune && candidats.length <= voulu) choisies = candidats;
    else
      while (choisies.length < voulu) {
        const options = candidats.filter((id) => !choisies.includes(id) && mv(id) <= budget && (!effect.chacune || uneParBranche([...choisies, id], effect.filtre!))).sort((a, b) => (effect.moinsChere ? mv(a) - mv(b) : mv(b) - mv(a)));
        if (options.length === 0) break;
        const rep = askReplacementChoice(
          chooser,
          `${sourceName} : ${typeof effect.chooser === "object" ? "quelle carte choisis-tu" : `quelle carte mettre ${vers}`}${voulu > 1 ? ` (${choisies.length}/${voulu})` : ""} ?`,
          [...options.map((id) => ({ id, cardId: id, label: nom(id) })), ...(effect.may ? [{ id: "stop", label: choisies.length > 0 ? "Terminé" : "Aucune" }] : [])],
          effect.may && !avantageux(effect, chooser, proprietaire) ? "stop" : options[0]!,
          secret,
        );
        if (rep === "stop") break;
        choisies.push(rep);
        budget -= mv(rep);
      }
    top.fait = choisies.length > 0;
    top.prises = choisies;
    if (!effect.hits) {
      top.hits = [...choisies];
      delete state.drawnRevealed;
    }
    top.enAttente = effect.to ? [] : [...choisies];
    if (choisies.length === 0) {
      if (effect.hits && candidats.length === 0) return;
      if (!effect.hits || !effect.may) log(g, null, `${sourceName} : aucune carte ${vers === "à part" ? "choisie" : `mise ${vers}`}.`);
      else log(g, null, `${sourceName} : la carte n'est pas mise ${vers}.`);
      return;
    }
    if (effect.reveal) {
      for (const id of choisies) addRevealed(g, g.cards[id]!, g.turnOrder);
      announceReveal(g, chooser, choisies);
    }
    if (!effect.hits && choisies.length === 1) state.drawnRevealed = choisies[0]!;
    const cachee = secret && !effect.reveal && !["battlefield", "graveyard", "exile"].includes(effect.to ?? "");
    log(g, null, `${g.players[chooser]!.name} ${effect.to ? "met" : typeof effect.chooser === "object" ? "choisit" : "révèle"} ${cachee ? plural(choisies.length, "carte") : noms(choisies)}${effect.to ? ` ${vers}` : ""} (${sourceName}).`);
    if (!effect.to) return;
    if (effect.to === "shuffle") {
      for (const pid of new Set(choisies.map((id) => g.cards[id]!.ownerId))) shuffleLibrary(g, g.players[pid]!);
      return;
    }
    if (effect.to === "top" || effect.to === "bottom") {
      ranger(c, choisies, effect.to, !!effect.random, chooser);
      // Remises dans la bibliothèque : « the rest » ne les désigne plus.
      top.rangees.push(...choisies);
      return;
    }
    const arrivees: CardInstanceId[] = [];
    for (const id of choisies) {
      const maitre = maitreDe(id);
      const hotes = effect.to !== "battlefield" ? [] : effect.attache ? (designe ? [designe] : []) : estAura(g, g.cards[id]!) ? hotesDe(id) : [];
      const hote = hotes.length > 1 ? hotes.find((h) => h.id === askReplacementChoice(maitre, `${sourceName} : que doit enchanter ${nom(id)} ?`, hotes.map((o) => ({ id: o.id, ...(o.kind === "card" ? { cardId: o.id } : {}), label: o.kind === "card" ? nom(o.id) : g.players[o.id]!.name })), hotes[0]!.id)) : hotes[0];
      const x = moveCardTo(g, id, effect.to, "top", effect.to === "battlefield" ? { controllerId: maitre, ...(effect.tapped || effect.attacking ? { tapped: true } : {}) } : undefined);
      arrivees.push(x.instanceId);
      if (effect.to === "exile" && x.zone === "exile" && ability) x.exiledWith = ability.sourceId;
      if (effect.to !== "battlefield" || x.zone !== "battlefield") continue;
      noteObject(x.instanceId);
      // 508.4 : arrive attaquante sans avoir été déclarée ; son contrôleur choisit le joueur attaqué.
      if (effect.attacking && g.combat) {
        const defenseur = attackDefender(g, ability?.sourceId, x.controllerId, cardName(g, x));
        if (defenseur) g.combat.attackers[x.instanceId] = defenseur;
      }
      if (effect.counter) addCounters(g, x, effect.counter, effect.counterCount ?? 1);
      if (hote) attachByEffect(g, x, hote.kind === "card" ? { kind: "card", card: g.cards[hote.id]! } : { kind: "player", id: hote.id });
    }
    top.prises = arrivees;
    if (effect.to === "exile") state.exiledThisWay = arrivees;
  }

  function maitreDe(id: CardInstanceId): PlayerId {
    return (effect.type === "topTake" && effect.yours) || state.top?.zone !== "library" ? caster.id : g.cards[id]!.ownerId;
  }

  function hoteDesigne(attache: Prise["attache"]): Hote | undefined {
    if (attache === undefined) return undefined;
    if (attache === "eventPlayer") return c.eventPlayer ? { kind: "player", id: c.eventPlayer.id } : undefined;
    if (typeof attache === "object") return c.legal[attache.target] ? (c.targets[attache.target] as Hote | undefined) : undefined;
    const id = attache === "event" ? ability?.eventCardId : (ability?.sourceId ?? c.source.instanceId);
    return id && g.cards[id]?.zone === "battlefield" ? { kind: "card", id } : undefined;
  }

  /** Tout ce que cette Aura peut enchanter : les permanents de chacun, puis les joueurs. */
  function hotesDe(id: CardInstanceId): Hote[] {
    const maitre = maitreDe(id);
    const tous: Hote[] = [...g.turnOrder.flatMap((p) => g.players[p]!.zones.battlefield.map((x): Hote => ({ kind: "card", id: x }))), ...g.turnOrder.filter((p) => !g.players[p]!.hasConceded).map((p): Hote => ({ kind: "player", id: p }))];
    return tous.filter((h) => peutEnchanter(g, g.cards[id]!, h, maitre));
  }

  /** « a creature card and/or a land card » : chaque carte prend une branche différente (une créature-terrain compte pour l'une ou l'autre). */
  function uneParBranche(ids: CardInstanceId[], branches: FiltreCarte): boolean {
    return ids.length === 0 || branches.some((b, k) => convient(c, ids[0]!, [b]) && uneParBranche(ids.slice(1), branches.filter((_, j) => j !== k)));
  }

  /** L'option recommandée (bots, chrono) d'une prise facultative : prendre ce qui sert au joueur, laisser ce qui le dessert. */
  function avantageux(effect: Prise, chooser: PlayerId, proprietaire: PlayerId): boolean {
    const bon = effect.to === undefined || effect.to === "hand" || effect.to === "battlefield" || effect.to === "top";
    return chooser === proprietaire || effect.yours ? bon : !bon;
  }
}
