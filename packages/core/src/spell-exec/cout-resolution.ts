import { resoudreTypes } from "../effects-match.js";
/**
 * 603.12 / 608.2c : « you may <coût>. When you do, … » : le coût facultatif est payé pendant la résolution (`mayPayCost`).
 * Le joueur décide alors s'il paie, puis choisit les objets qui paient (une question par objet, `askReplacementChoice`) ;
 * la capacité réflexe qui suit (`reflexive` avec `afterCost`) n'existe que si le coût a été payé (`state.paid`).
 */
import { counterLabel } from "../counters.js";
import { capacitesIncontrables, sacrifiables } from "../statics.js";
import { editCardOf } from "../etat-copie.js";
import { sacrificedInfo } from "../combat.js";
import { isLegalTarget, matchesCardInHand, matchesPermanent, permanentLabel } from "../effects.js";
import { graveyardLabel, type Effect } from "../effects-types.js";
import { addCounters, addRevealed, announceReveal, askOrderByChoice, cardName, currentTypeLine, dealDamage, discardCards, emit, changeLife, discardCard, log, moveCardTo, payLife, plural, removeCounters, sacrificePermanent, spendEnergy, tapCard } from "../reducer.js";
import { choisirFletrie, choisirMaitriseEau, choisirPreuves, creaturesAFletrir, exilerPreuves, peutMaitriserEau, peutPayerMana, peutRassemblerPreuves } from "../reducer-mots-cles-cout.js";
import { payMana } from "../reducer-pile.js";
import { withZoneBatch } from "../reducer-effets.js";
import { cantBeCountered } from "../statics.js";
import { askReplacementChoice } from "../replacement.js";
import { ligneHorsChamp } from "../layers.js";
import { typeLineHasCreatureType } from "../statics.js";
import { creatureStats, isCreature } from "../combat.js";
import type { ResolutionCost } from "../effects-types-cibles.js";
import type { CardInstance, GameState, PlayerState } from "../types.js";
import { makeEffectContext, type EffectContext } from "./context.js";
import { ActionError } from "../reducer-types.js";

/** Conseil au joueur (et réponse du bot) quand on lui demande de payer. */
type Conseil = "yes" | "no";

/** Le mana dû au moment de payer, quantités variables comprises ; `null` : impossible à payer (118.6 : l'objet n'a pas de coût de mana). */
function manaDu(c: EffectContext, cost: ResolutionCost): string | null {
  let mana = cost.mana ?? "";
  if (cost.manaDe) {
    const id = cost.manaDe === "event" ? c.ability?.eventCardId : (c.ability?.sourceId ?? c.source.instanceId);
    const objet = id ? c.g.cards[id] : undefined;
    const data = objet ? c.g.cardData[objet.cardId] : undefined;
    const imprime = data?.faces?.[objet!.faceIndex]?.manaCost ?? data?.manaCost;
    if (!imprime) return null;
    // 107.3g : hors de la pile, X vaut 0.
    mana += imprime.replace(/\{X\}/gi, "");
    if (!mana) mana = "{0}";
  }
  if (cost.manaPar) {
    const n = Math.max(0, c.amountOf(cost.manaPar.quantite));
    const generique = /^\{(\d+)\}$/.exec(cost.manaPar.symbole);
    mana += generique ? `{${n * parseInt(generique[1]!, 10)}}` : cost.manaPar.symbole.repeat(n);
  }
  return mana || "{0}";
}

export function applyMayPayCost(c: EffectContext, effect: Extract<Effect, { type: "mayPayCost" }>): void {
  // Chain of Vapor : « that permanent's controller may … » ; ce joueur parti, personne ne paie.
  if (effect.obligatoire) {
    // Umbilicus : « they return a permanent they control to its owner's hand » (`who`).
    const joueur = effect.who ? c.whoOf(effect.who)[0] : c.caster;
    const faire = joueur ? preparerCout(c, joueur, effect.cost) : null;
    c.state.optionalDone = c.state.paid = !!faire;
    if (faire) faire();
    else log(c.g, null, `${c.sourceName} : ${(joueur ?? c.caster).name} ne peut pas ${effect.cost.text}.`);
    return;
  }
  const payeurs = effect.who ? c.whoOf(effect.who) : [c.caster];
  if (effect.sauf) {
    c.state.optionalDone = false;
    c.state.paid = false;
    // 118.12a, 101.4 : « unless any player pays » : chacun à son tour, jusqu'au premier qui paie. Le contrôleur n'a pas intérêt à payer pour empêcher son propre effet.
    for (const p of effect.sauf === "quiconque" ? payeurs : payeurs.slice(0, 1)) {
      if (proposerPaiement(c, p, [effect.cost, ...(effect.ou ?? [])], effect.sauf === "quiconque" && p.id === c.caster.id ? "no" : undefined)) return;
    }
    return;
  }
  c.state.optionalDone = false;
  c.state.paid = false;
  if (payeurs[0]) proposerPaiement(c, payeurs[0], [effect.cost, ...(effect.ou ?? [])], effect.who ? (effect.ou ? "yes" : "no") : "yes", false);
}

/** Join forces : chacun, en commençant par le contrôleur, paie autant de mana qu'il veut (101.4) ; rend le total. */
export function payerEnsemble(c: EffectContext): number {
  const { g, caster, sourceName } = c;
  const debut = g.turnOrder.indexOf(caster.id);
  let total = 0;
  for (const id of [...g.turnOrder.slice(debut), ...g.turnOrder.slice(0, debut)]) {
    const joueur = g.players[id]!;
    if (joueur.hasConceded) continue;
    let max = 0;
    while (max < 100 && peutPayerMana(g, joueur, `{${max + 1}}`)) max++;
    // Conseil (bot) : le lanceur paie tout, les autres rien.
    const n = max === 0 ? 0 : Number(askReplacementChoice(id, `${sourceName} : combien de mana payer ? (total : ${total})`, Array.from({ length: max + 1 }, (_, k) => ({ id: String(k), label: k === 0 ? "Ne rien payer" : `{${k}}` })), id === caster.id ? String(max) : "0"));
    if (n > 0) payMana(g, joueur, `{${n}}`, 0, 0, undefined, `payer « {${n}} »`);
    log(g, null, n > 0 ? `${joueur.name} paie {${n}} (${sourceName}).` : `${joueur.name} ne paie rien (${sourceName}).`);
    total += n;
  }
  return total;
}

/** Conseil par défaut face à « unless » : payer du mana, un peu de vie ou une carte ; pas la moitié de ses points de vie ni toute sa main. */
function conseilSauf(c: EffectContext, joueur: PlayerState, cost: ResolutionCost): Conseil {
  const vie = (cost.life ?? 0) + (cost.lifeOf !== undefined ? c.amountOf(cost.lifeOf) : 0) + (cost.blessures !== undefined ? c.amountOf(cost.blessures) : 0);
  if (vie * 3 > joueur.life) return "no";
  if (cost.defausserMain && joueur.zones.hand.length > 2) return "no";
  if ((cost.sacrifice?.count ?? 0) > 1 || cost.sacrifierForce) return "no";
  return "yes";
}

/** Demande à ce joueur s'il paie (et de quelle façon) ; rend vrai s'il a payé. */
export function proposerPaiement(c: EffectContext, caster: PlayerState, couts: ResolutionCost[], conseil?: Conseil, sauf = true): boolean {
  const { g, sourceName } = c;
  const prets = couts.map((k) => ({ cout: k, pret: preparerCout(c, caster, k) })).filter((x) => x.pret !== null);
  if (prets.length === 0) {
    log(g, null, `${sourceName} : ${caster.name} ne peut pas ${couts.map((k) => k.text.replace(/^you may /i, "")).join(" ou ")}.`);
    return false;
  }
  if (couts.length > 1) {
    const avis = conseil ?? conseilSauf(c, caster, prets[0]!.cout);
    const choix = askReplacementChoice(caster.id, `${sourceName} : ${sauf ? "payer pour l'éviter" : "payer"} ?`, [...prets.map((x, i) => ({ id: String(i), label: x.cout.text.charAt(0).toUpperCase() + x.cout.text.slice(1) })), { id: "no", label: "Ne pas payer" }], avis === "yes" ? "0" : "no");
    if (choix === "no") {
      log(g, null, `${caster.name} ne paie pas (${sourceName}).`);
      return false;
    }
    prets[Number(choix)]!.pret!();
    return true;
  }
  const brut = prets[0]!.cout;
  // Conseil (bot) : une quantité variable de points de vie ne se paie que s'il en reste au moins dix.
  const du = brut.lifeOf !== undefined ? Math.max(0, c.amountOf(brut.lifeOf)) : 0;
  const texte = brut.lifeOf !== undefined ? `payer ${du} PV` : brut.text;
  const yes = askReplacementChoice(caster.id, `${sourceName} : ${brut.lifeOf !== undefined ? texte : `payer « ${texteDuCout(c, brut)} »`} ?`, [{ id: "yes", label: "Payer" }, { id: "no", label: "Ne pas payer" }], brut.lifeOf !== undefined && caster.life - du < 10 ? "no" : (conseil ?? conseilSauf(c, caster, brut)));
  if (yes !== "yes") {
    log(g, null, `${caster.name} ne paie pas « ${texte} » (${sourceName}).`);
    return false;
  }
  prets[0]!.pret!();
  return true;
}

/** Le coût, avec le mana réellement dû quand il dépend de la partie. */
const texteDuCout = (c: EffectContext, cost: ResolutionCost): string => (cost.manaPar || cost.manaDe ? `payer ${manaDu(c, cost)}` : cost.text);

/** Vérifie que ce joueur peut payer ce coût en entier (118.3) ; rend la fonction qui le fait payer, ou `null`. */
function preparerCout(c: EffectContext, caster: PlayerState, brut: ResolutionCost): (() => void) | null {
  const { g, ability, sourceName, state, source } = c;
  // « pay life equal to its power » : une quantité négative vaut 0 (107.1b).
  const cost: ResolutionCost = brut.lifeOf !== undefined ? { ...brut, life: Math.max(0, c.amountOf(brut.lifeOf)) } : { ...brut };
  if (brut.lifeOf !== undefined) cost.text = `payer ${cost.life} PV`;
  if (cost.manaPar || cost.manaDe) {
    const du = manaDu(c, cost);
    if (du === null) return null;
    cost.mana = du;
    cost.text = `payer ${du}`;
  }
  // « any number of times », {X} : combien de fois ce mana peut être payé.
  let fois = 0;
  if (cost.fois) {
    const plafond = Math.min(cost.fois.max ?? 100, 100);
    while (fois < plafond && peutPayerMana(g, caster, cost.mana!.repeat(fois + 1))) fois++;
    if (fois < cost.fois.min) return null;
  }
  const sourceId = ability?.sourceId ?? source.instanceId;
  const host = g.cards[sourceId];
  const onField = (k: CardInstance | undefined): k is CardInstance => !!k && k.zone === "battlefield" && k.controllerId === caster.id;
  const yours = caster.zones.battlefield.map((id) => g.cards[id]!).filter((k) => onField(k));
  // Tajuru Preserver : sous l'effet d'un adversaire, il ne peut pas choisir de payer en sacrifiant.
  const sacrifiablesIci = sacrifiables(g, c.caster.id, caster.id, yours);
  const autre = cost.sacrifierAutreQue === "hote" ? host?.attachedTo : cost.sacrifierAutreQue !== undefined ? c.card(cost.sacrifierAutreQue)?.instanceId : undefined;
  // Three Dog : « an Aura attached to ~ » dépend de la source.
  const filtreSacrifice = cost.sacrifice?.filter.attacheA ? resoudreTypes(g, cost.sacrifice.filter, source) : cost.sacrifice?.filter;
  const sacrifiable = cost.sacrifice ? sacrifiablesIci.filter((k) => matchesPermanent(g, k, filtreSacrifice!, caster.id) && !(cost.sacrifice!.another && k.instanceId === sourceId) && k.instanceId !== autre) : [];
  const tappable = cost.tapOthers ? yours.filter((k) => !k.tapped && !((cost.tapOthers!.another || cost.tapSelf) && k.instanceId === sourceId) && matchesPermanent(g, k, cost.tapOthers!.filter, caster.id)) : [];
  const comptes = (k: CardInstance) => Object.entries(k.counters).filter(([, n]) => (n ?? 0) > 0).map(([kind]) => kind);
  const demarquables = cost.removeCounterFrom ? yours.filter((k) => comptes(k).some((x) => !cost.removeCounterFrom!.kind || x === cost.removeCounterFrom!.kind) && matchesPermanent(g, k, cost.removeCounterFrom!.filter, caster.id)) : [];
  // « remove a counter from it » : de cette sorte, ou de n'importe laquelle.
  const marqueursDe = (k: CardInstance): number => (cost.removeCounter?.kind ? (k.counters[cost.removeCounter.kind] ?? 0) : Object.values(k.counters).reduce((n: number, v) => n + Math.max(0, v ?? 0), 0));
  const exileSpec = cost.exileFromGraveyard ? { label: graveyardLabel(cost.exileFromGraveyard.filter), graveyard: cost.exileFromGraveyard.filter } : undefined;
  const exilable = exileSpec ? caster.zones.graveyard.filter((id) => id !== sourceId && isLegalTarget(g, exileSpec, { kind: "card", id }, caster.id)).map((id) => g.cards[id]!) : [];
  const d = cost.discard;
  const discardable = d
    ? caster.zones.hand.map((id) => g.cards[id]!).filter((k) => {
        const data = g.cardData[k.cardId];
        const typeLine = ligneHorsChamp(g, k);
        if (d.type && !new RegExp(`\\b${d.type}\\b`, "i").test(typeLine)) return false;
        if (d.subtype && !typeLineHasCreatureType(typeLine, data?.oracleText ?? "", d.subtype)) return false;
        return !d.filter || matchesCardInHand(g, k, d.filter, caster.id);
      })
    : [];
  const deplacables = cost.permanentsVers ? yours.filter((k) => matchesPermanent(g, k, cost.permanentsVers!.filter, caster.id) && !(cost.permanentsVers!.another && k.instanceId === sourceId)) : [];
  const repriseSpec = cost.cimetiereVers ? { label: graveyardLabel(cost.cimetiereVers.filter), graveyard: cost.cimetiereVers.filter } : undefined;
  const reprenables = repriseSpec ? caster.zones.graveyard.filter((id) => isLegalTarget(g, repriseSpec, { kind: "card", id }, caster.id)).map((id) => g.cards[id]!) : [];
  const objetId = cost.sacrifierObjet === "source" ? sourceId : cost.sacrifierObjet === "hote" ? (host?.attachedTo ?? host?.lastKnown?.attachedTo) : cost.sacrifierObjet !== undefined ? c.card(cost.sacrifierObjet)?.instanceId : undefined;
  const objet = objetId ? g.cards[objetId] : undefined;
  const forces = cost.sacrifierForce ? sacrifiablesIci.filter((k) => isCreature(g, k) && matchesPermanent(g, k, cost.sacrifierForce!.filter, caster.id)) : [];
  const dansLaMain = cost.exilerDeLaMain ?? cost.revelerDeLaMain;
  const deLaMain = dansLaMain ? caster.zones.hand.map((id) => g.cards[id]!).filter((k) => !dansLaMain.filter || matchesCardInHand(g, k, dansLaMain.filter, caster.id)) : [];
  const desCimetieres = cost.exilerDUnCimetiere ? g.turnOrder.flatMap((p) => g.players[p]!.zones.graveyard).map((id) => g.cards[id]!).filter((k) => !cost.exilerDUnCimetiere!.filter || matchesCardInHand(g, k, cost.exilerDUnCimetiere!.filter, k.ownerId)) : [];
  // 118.3 : un coût ne se paie que s'il peut l'être en entier (119.4 : assez de points de vie).
  const payable =
    (!cost.tapSelf || (onField(host) && !host.tapped)) &&
    (!cost.life || caster.life >= cost.life) &&
    (!cost.energieAuChoix || (caster.counters.energy ?? 0) > 0) &&
    (!cost.energy || (caster.counters.energy ?? 0) >= cost.energy) &&
    (!cost.sacrifice || sacrifiable.length >= cost.sacrifice.count) &&
    (!cost.tapOthers || tappable.length >= cost.tapOthers.count) &&
    (!cost.exileSelfFromGraveyard || host?.zone === "graveyard") &&
    (!cost.exileFromGraveyard || exilable.length >= cost.exileFromGraveyard.count) &&
    (!d || discardable.length >= d.count) &&
    (!cost.removeCounterFrom || demarquables.length >= (cost.removeCounterFrom.count ?? 1)) &&
    (!cost.permanentsVers || deplacables.length >= cost.permanentsVers.count) &&
    (!cost.cimetiereVers || reprenables.length > 0) &&
    (!dansLaMain || deLaMain.length > 0) &&
    (!cost.exilerDUnCimetiere || desCimetieres.length > 0) &&
    (!cost.mainSurBibliotheque || caster.zones.hand.length > 0) &&
    (cost.sacrifierObjet === undefined || (onField(objet) && sacrifiablesIci.length > 0)) &&
    (!cost.sacrifierForce || forces.reduce((n, k) => n + Math.max(0, creatureStats(g, k).power), 0) >= cost.sacrifierForce.min) &&
    (!cost.removeCounter || (onField(host) && marqueursDe(host) >= Math.max(1, cost.removeCounter.count)));
  // 701.68b, 701.59b, 701.4a : on ne peut pas choisir une action de mot-clé qu'on ne peut pas faire.
  const flechissables = cost.blight ? creaturesAFletrir(g, caster.id) : [];
  const vus = cost.behold
    ? [...yours, ...caster.zones.hand.map((id) => g.cards[id]!)].filter((k) => {
        const data = g.cardData[k.cardId];
        return typeLineHasCreatureType(k.zone === "battlefield" ? currentTypeLine(g, k) : (data?.typeLine ?? ""), data?.faces?.[k.faceIndex]?.oracleText ?? data?.oracleText ?? "", cost.behold!);
      })
    : [];
  const faisable = (!cost.blight || flechissables.length > 0) && (!cost.evidence || peutRassemblerPreuves(g, caster.id, cost.evidence)) && (!cost.waterbend || peutMaitriserEau(g, caster, cost.waterbend)) && (!cost.mana || !!cost.fois || peutPayerMana(g, caster, cost.mana)) && (!cost.behold || vus.length > 0);
  if (!payable || !faisable) return null;
  return () => {
  // Une question par objet ; s'il en reste juste assez, ils sont pris sans question. Le bot prend les moins chers.
  const pick = (cands: CardInstance[], n: number, what: string): CardInstance[] => {
    const left = [...cands].sort((a, b) => (g.cardData[a.cardId]?.manaValue ?? 0) - (g.cardData[b.cardId]?.manaValue ?? 0));
    const out: CardInstance[] = [];
    for (let k = 0; k < n; k++) {
      if (left.length === n - k) {
        out.push(...left);
        break;
      }
      const id = askReplacementChoice(caster.id, `${sourceName} : ${what}${n > 1 ? ` (${k + 1} sur ${n})` : ""}`, left.map((x) => ({ id: x.instanceId, label: cardName(g, x) })), left[0]!.instanceId);
      const i = Math.max(0, left.findIndex((x) => x.instanceId === id));
      out.push(left.splice(i, 1)[0]!);
    }
    return out;
  };
  const toSacrifice = cost.sacrifice ? pick(sacrifiable, cost.sacrifice.count, `quel(le) ${permanentLabel(cost.sacrifice.filter)} sacrifier ?`) : [];
  const toTap = cost.tapOthers ? pick(tappable, cost.tapOthers.count, `quel(le) ${permanentLabel(cost.tapOthers.filter)} engager ?`) : [];
  const quelleSorte = (k: CardInstance, deja: string[] = []): string => {
    const sortes = comptes(k).filter((x) => (k.counters[x] ?? 0) > deja.filter((y) => y === x).length);
    return sortes.length === 1 ? sortes[0]! : askReplacementChoice(caster.id, `${sourceName} : quel marqueur retirer de ${cardName(g, k)} ?`, sortes.map((kind) => ({ id: kind, label: counterLabel(kind) })), sortes[0]!);
  };
  const aDemarquer = (cost.removeCounterFrom ? pick(demarquables, cost.removeCounterFrom.count ?? 1, "sur quel permanent retirer un marqueur ?") : []).map((k) => ({ k, sorte: cost.removeCounterFrom!.kind ?? quelleSorte(k) }));
  // Marqueurs retirés de la source : la sorte du coût, sinon choisie un par un.
  const deLaSource: string[] = [];
  if (cost.removeCounter && host && !cost.removeCounter.kind) for (let i = 0; i < cost.removeCounter.count; i++) deLaSource.push(quelleSorte(host, deLaSource));
  const toExile = cost.exileFromGraveyard ? pick(exilable, cost.exileFromGraveyard.count, cost.exileFromGraveyard.sousBibliotheque ? "quelle carte de ton cimetière mettre au-dessous de ta bibliothèque ?" : "quelle carte de ton cimetière exiler ?") : [];
  const toDiscard = d ? pick(discardable, d.count, "quelle carte défausser ?") : [];
  const aFletrir = cost.blight ? choisirFletrie(g, caster.id, cost.blight, sourceName) : undefined;
  const aVoir = cost.behold ? pick(vus, 1, `quel(le) ${cost.behold} choisir ou révéler ?`) : [];
  const aExilerPreuves = cost.evidence ? choisirPreuves(g, caster.id, cost.evidence, sourceName) : [];
  const aDeplacer = cost.permanentsVers ? pick(deplacables, cost.permanentsVers.count, cost.permanentsVers.vers === "hand" ? "quel permanent renvoyer en main ?" : "quel permanent exiler ?") : [];
  const aReprendre = cost.cimetiereVers ? pick(reprenables, 1, cost.cimetiereVers.vers === "hand" ? "quelle carte de ton cimetière reprendre en main ?" : "quelle carte de ton cimetière mettre au-dessous de ta bibliothèque ?") : [];
  const aPoser = cost.mainSurBibliotheque ? pick(caster.zones.hand.map((id) => g.cards[id]!), 1, "quelle carte de ta main mettre sur ta bibliothèque ?") : [];
  const aExilerMain = cost.exilerDeLaMain ? pick(deLaMain, 1, "quelle carte de ta main exiler ?") : [];
  const aRevelerMain = cost.revelerDeLaMain ? pick(deLaMain, 1, "quelle carte de ta main révéler ?") : [];
  const aExilerCimetiere = cost.exilerDUnCimetiere ? pick(desCimetieres, 1, "quelle carte d'un cimetière exiler ?") : [];
  if (cost.sacrifierForce) {
    // Autant de créatures que voulu, tant que leur force totale atteint le minimum (de la plus forte à la plus faible au conseil).
    const force = (k: CardInstance) => creatureStats(g, k).power;
    const reste = [...forces].sort((a, b) => force(b) - force(a));
    let total = 0;
    while (reste.length > 0) {
      const assez = total >= cost.sacrifierForce.min;
      const id = askReplacementChoice(caster.id, `${sourceName} : créature à sacrifier (force totale ${total} sur ${cost.sacrifierForce.min})`, [...reste.map((k) => ({ id: k.instanceId, label: `${cardName(g, k)} (force ${force(k)})` })), ...(assez ? [{ id: "fin", label: "C'est tout" }] : [])], assez ? "fin" : reste[0]!.instanceId);
      if (id === "fin") break;
      const i = Math.max(0, reste.findIndex((k) => k.instanceId === id));
      total += force(reste[i]!);
      toSacrifice.push(reste.splice(i, 1)[0]!);
    }
  }
  if (cost.sacrifierObjet !== undefined && objet) toSacrifice.push(objet);
  const engages = cost.waterbend ? choisirMaitriseEau(g, caster, cost.waterbend, sourceName) : [];
  if (cost.waterbend) payMana(g, caster, cost.waterbend, 0, -engages.length, undefined, `payer « ${cost.text} »`);
  if (cost.fois) {
    const { min } = cost.fois;
    const n = fois === min ? min : Number(askReplacementChoice(caster.id, `${sourceName} : ${cost.mana === "{1}" && min === 0 ? "quelle valeur de X payer" : `combien de fois payer ${cost.mana!}`} ?`, Array.from({ length: fois - min + 1 }, (_, k) => ({ id: String(k + min), label: String(k + min) })), String(fois)));
    cost.mana = n > 0 ? cost.mana!.repeat(n) : undefined;
    cost.text = `payer ${cost.mana === undefined ? "{0}" : /^(?:\{1\})+$/.test(cost.mana) ? `{${n}}` : cost.mana}`;
    state.nombrePaye = n;
  }
  if (cost.energieAuChoix) {
    const n = Number(askReplacementChoice(caster.id, `${sourceName} : combien de {E} payer ?`, Array.from({ length: caster.counters.energy! }, (_, k) => ({ id: String(k + 1), label: `${k + 1} {E}` })), String(caster.counters.energy!)));
    cost.energy = n;
    cost.text = `payer ${n} {E}`;
    state.nombrePaye = n;
  }
  if (cost.vieAuChoix) {
    const n = Number(askReplacementChoice(caster.id, `${sourceName} : combien de PV payer ?`, Array.from({ length: Math.max(0, caster.life) + 1 }, (_, k) => ({ id: String(k), label: `${k} PV` })), String(Math.max(0, Math.min(5, caster.life - 15)))));
    cost.life = n;
    cost.text = `payer ${n} PV`;
    state.nombrePaye = n;
  }
  if (cost.mana) payMana(g, caster, cost.mana, 0, 0, undefined, `payer « ${cost.text} »`);
  const objects = [...aDemarquer.map((x) => x.k), ...toSacrifice, ...toTap, ...toExile, ...toDiscard, ...(aFletrir ? [aFletrir] : []), ...aVoir, ...aExilerPreuves, ...engages, ...aDeplacer, ...aReprendre, ...aRevelerMain, ...aExilerMain, ...aExilerCimetiere].map((k) => cardName(g, k));
  if (cost.tapSelf && host) tapCard(g, editCardOf(g, host));
  for (const k of toTap) tapCard(g, editCardOf(g, k));
  if (cost.life) payLife(g, caster, cost.life);
  // Payer des points de vie, c'est les perdre (119.4) : « that many » de la suite.
  if (cost.lifeOf !== undefined) state.lost = cost.life ?? 0;
  if (cost.energy) spendEnergy(g, caster, cost.energy);
  if (cost.removeCounter?.kind && host) state.countersRemoved = removeCounters(g, host, cost.removeCounter.kind, cost.removeCounter.all ? marqueursDe(host) : cost.removeCounter.count);
  else if (host && deLaSource.length > 0) state.countersRemoved = deLaSource.reduce((n, kind) => n + removeCounters(g, host, kind, 1), 0);
  if (aDemarquer.length > 0) state.countersRemoved = aDemarquer.reduce((n, x) => n + removeCounters(g, x.k, x.sorte, 1), 0);
  if (toSacrifice.some((k) => k.isCommander)) state.sacrificedCommander = true;
  withZoneBatch(g, () => { for (const k of toSacrifice) {
    // La capacité réflexe lit la créature sacrifiée (« the sacrificed creature's power », 608.2h).
    if (ability) ability.sacrificedStats = sacrificedInfo(g, k);
    sacrificePermanent(g, k);
  } });
  for (const k of aDeplacer) {
    const ou = cost.permanentsVers!.vers;
    moveCardTo(g, k.instanceId, ou, "top");
    // 607.2a : la carte exilée est liée à la source.
    if (ou === "exile" && g.cards[k.instanceId]?.zone === "exile") editCardOf(g, g.cards[k.instanceId]!).exiledWith = sourceId;
  }
  for (const k of aReprendre) moveCardTo(g, k.instanceId, cost.cimetiereVers!.vers === "hand" ? "hand" : "library", cost.cimetiereVers!.vers === "hand" ? "top" : "bottom");
  for (const k of aRevelerMain) {
    addRevealed(g, k, g.turnOrder);
    announceReveal(g, caster.id, [k.instanceId]);
  }
  for (const k of [...aExilerMain, ...aExilerCimetiere]) moveCardTo(g, k.instanceId, "exile", "top");
  for (const k of aPoser) moveCardTo(g, k.instanceId, "library", "top");
  if (cost.exilerCimetiere) for (const id of [...caster.zones.graveyard]) moveCardTo(g, id, "exile", "top");
  if (cost.defausserMain) for (const id of [...caster.zones.hand]) discardCard(g, id, { cost: true });
  if (cost.blessures !== undefined) dealDamage(g, sourceName, { kind: "player", id: caster.id }, Math.max(0, c.amountOf(cost.blessures)), c.damageFrom);
  if (cost.exileFromGraveyard?.sousBibliotheque) {
    // Dans l'ordre que le joueur veut (401.4).
    const ids = toExile.map((k) => k.instanceId);
    for (const id of ids.length > 1 ? askOrderByChoice(g, caster.id, ids, `${sourceName} : cartes mises sous la bibliothèque`) : ids) moveCardTo(g, id, "library", "bottom");
  } else for (const k of toExile) moveCardTo(g, k.instanceId, "exile", "top");
  if (cost.exileSelfFromGraveyard && host) moveCardTo(g, host.instanceId, "exile", "top");
  for (const k of toDiscard) discardCard(g, k.instanceId, { cost: true });
  if (aFletrir) {
    addCounters(g, aFletrir, "-1/-1", cost.blight!);
    state.fletrie = aFletrir.instanceId;
  }
  if (cost.evidence) exilerPreuves(g, caster.id, aExilerPreuves);
  state.paid = true;
  state.optionalDone = true;
  log(g, null, `${caster.name} paie « ${cost.text} » (${sourceName})${objects.length > 0 ? ` : ${objects.join(", ")}` : ""}${cost.life ? `, ${plural(cost.life, "PV")}` : ""}.`);
  };
}

/** 508.1h, 509.1d : les coûts sans mana d'une déclaration d'attaquants ou de bloqueurs (« can't attack unless you sacrifice a land »), tous payés ou la déclaration est refusée. */
export function payerCoutsDeCombat(g: GameState, actor: PlayerState, dus: { card: CardInstance; cout: ResolutionCost }[]): void {
  for (const { card, cout } of dus) {
    const payer = preparerCout(makeEffectContext(g, card, [], [], []), actor, cout);
    if (!payer) throw new ActionError(`${cardName(g, card)} : il faut ${cout.text}.`);
    payer();
  }
}

/** `chacunSauf` : chacun paie ou non d'abord, dans l'ordre du tour ; puis les sanctions ont lieu ensemble (101.4). */
export function applyChacunSauf(c: EffectContext, effect: Extract<Effect, { type: "chacunSauf" }>): void {
  const { g, caster, sourceName, state } = c;
  const couts = [effect.cost, ...(effect.ou ?? [])];
  const tous = c.whoOf("all");
  /** Une entrée par paiement demandé : à qui, et pour quel objet. */
  let cas: { joueur: PlayerState; objet?: CardInstance }[];
  if ("joueurs" in effect.pour) cas = c.whoOf(effect.pour.joueurs).map((joueur) => ({ joueur }));
  else if ("fois" in effect.pour) cas = Array.from({ length: Math.min(500, Math.max(0, c.amountOf(effect.pour.fois))) }, () => ({ joueur: caster }));
  else if ("detruits" in effect.pour) {
    // Stench of Evil : les permanents que l'effet précédent a détruits, avec leur contrôleur d'alors.
    const partis = (state.moves[state.current - 1] ?? []).filter((m) => m.destroyed);
    cas = tous.flatMap((joueur) => partis.filter((m) => m.controllerId === joueur.id).map(() => ({ joueur })));
  } else {
    const objets = "pile" in effect.pour
      ? g.stack.map((id) => g.cards[id]!).filter((k) => k && k.instanceId !== c.source.instanceId && k.zone === "stack" && c.whoOf("opponents").some((p) => p.id === k.controllerId))
      : c.allMatching(effect.pour.permanents);
    cas = tous.flatMap((joueur) => objets.filter((k) => k.controllerId === joueur.id).map((objet) => ({ joueur, objet })));
  }
  const punis = cas.filter(({ joueur, objet }) => {
    const nom = objet ? (objet.ability ? `la capacité de ${objet.ability.sourceName}` : cardName(g, objet)) : undefined;
    const ici = nom ? ({ ...c, sourceName: `${sourceName} (${nom})` } as EffectContext) : c;
    return !(effect.quiconque ? tous : [joueur]).some((p) => proposerPaiement(ici, p, couts, effect.quiconque && p.id !== joueur.id ? "no" : undefined));
  });
  state.paid = false;
  const { sinon } = effect;
  // 101.4 : les permanents à sacrifier sont choisis avant qu'aucun ne parte.
  const partants: CardInstance[] = [];
  const renvois: CardInstance[] = [];
  const defausses: { joueur: PlayerState; ids: string[] }[] = [];
  const choisir = (joueur: PlayerState, cands: CardInstance[], quoi: string): CardInstance | undefined => {
    const tries = [...cands].sort((a, b) => Number(!!b.isToken) - Number(!!a.isToken) || (g.cardData[a.cardId]?.manaValue ?? 0) - (g.cardData[b.cardId]?.manaValue ?? 0));
    if (tries.length < 2) return tries[0];
    const id = askReplacementChoice(joueur.id, `${sourceName} : ${quoi}`, tries.map((k) => ({ id: k.instanceId, label: cardName(g, k) })), tries[0]!.instanceId, quoi.includes("défausser"));
    return tries.find((k) => k.instanceId === id);
  };
  const sourceId = c.ability?.sourceId ?? c.source.instanceId;
  for (const { joueur } of punis) {
    if ("sacrifie" in sinon) {
      const choix = choisir(joueur, sacrifiables(g, c.caster.id, joueur.id, joueur.zones.battlefield).map((id) => g.cards[id]!).filter((k) => !partants.includes(k) && !(sinon.another && k.instanceId === sourceId) && matchesPermanent(g, k, { ...sinon.sacrifie, controller: undefined }, joueur.id)), `quel(le) ${permanentLabel(sinon.sacrifie)} sacrifier ?`);
      if (choix) partants.push(choix);
    } else if ("renvoie" in sinon) {
      const choix = choisir(joueur, joueur.zones.battlefield.map((id) => g.cards[id]!).filter((k) => !renvois.includes(k) && matchesPermanent(g, k, { ...sinon.renvoie, controller: undefined }, joueur.id)), "quel permanent renvoyer en main ?");
      if (choix) renvois.push(choix);
    } else if ("defausse" in sinon) {
      const ligne = defausses.find((d) => d.joueur.id === joueur.id) ?? { joueur, ids: [] as string[] };
      if (!defausses.includes(ligne)) defausses.push(ligne);
      for (let i = 0; i < sinon.defausse; i++) {
        const choix = choisir(joueur, joueur.zones.hand.filter((id) => !ligne.ids.includes(id)).map((id) => g.cards[id]!), "quelle carte défausser ?");
        if (choix) ligne.ids.push(choix.instanceId);
      }
    }
  }
  withZoneBatch(g, () => {
    for (const k of partants) if (g.cards[k.instanceId]?.zone === "battlefield") sacrificePermanent(g, g.cards[k.instanceId]!);
    for (const k of renvois) if (g.cards[k.instanceId]?.zone === "battlefield") {
      log(g, null, `${cardName(g, k)} retourne dans la main de son propriétaire.`);
      moveCardTo(g, k.instanceId, "hand", "top");
    }
    for (const d of defausses) discardCards(g, d.ids);
    for (const { joueur, objet } of punis) {
      if ("perte" in sinon) {
        const n = Math.max(0, c.amountOf(sinon.perte));
        const perdu = -changeLife(g, joueur.id, -n);
        if (perdu > 0) log(g, null, `${joueur.name} perd ${plural(perdu, "PV")} (${sourceName}).`);
      } else if ("degats" in sinon) state.dealt += dealDamage(g, sourceName, { kind: "player", id: joueur.id }, Math.max(0, c.amountOf(sinon.degats)), c.damageFrom);
      else if ("objet" in sinon && objet) {
        const k = g.cards[objet.instanceId];
        if (!k || k.zone !== (sinon.objet === "contrer" ? "stack" : "battlefield")) continue;
        if (sinon.objet === "sacrifier") sacrificePermanent(g, k);
        else if (sinon.objet === "detruire") c.destroy(k);
        else if (sinon.objet === "main") {
          log(g, null, `${cardName(g, k)} retourne dans la main de son propriétaire.`);
          moveCardTo(g, k.instanceId, "hand", "top");
        } else {
          const nom = k.ability ? `La capacité de ${k.ability.sourceName}` : cardName(g, k);
          if (k.ability ? capacitesIncontrables(g) : cantBeCountered(g, k, c.source)) {
            log(g, null, `${nom} ne peut pas être contré(e).`);
            continue;
          }
          if (!k.ability) emit(g, { type: "action", action: "contre", playerId: caster.id, cardId: k.instanceId, lanceur: k.controllerId });
          moveCardTo(g, k.instanceId, "graveyard", "top");
          log(g, null, `${nom} est contré(e) par ${sourceName}.`);
        }
      }
    }
  });
}
