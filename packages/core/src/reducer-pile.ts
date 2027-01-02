import { cloneState, editCard, editCardOf } from "./etat-copie.js";
import { type GameAction, type ManaSource } from "./actions.js";
import { reduceGenericCost } from "./activated.js";
import { depenserMana, type Depense } from "./choix-mana.js";
import { emptyPool, formatMana, MANA_TYPES, parseManaCost, payFromPool, type CostSymbol, type ManaType } from "./mana.js";
import { cardSupport, ciblesParRang, isLegalTarget, legaliteDesCibles, spellEffectsOf, auraTarget } from "./effects.js";
import { impendingInfo, entersWithCounters, mutateTarget, enterAsCopyOf, devourCount, devourQualite, marqueursDevores, costPaymentBarred } from "./statics.js";
import { isCreature } from "./combat.js";
import { addContinuousEffect, effectiveControllers, nextTimestamp, pruneContinuousEffects } from "./layers.js";
import { type CardInstance, type CardInstanceId, type EffectDuration, type GameState, type PlayerId, type PlayerState } from "./types.js";
import { resolveAbility, targetName } from "./reducer-cibles.js";
import { cardName, log } from "./reducer-divers.js";
import { regleTient, type CoutPaye } from "./mana-regle.js";
import { convertisseursDe, planAvecConvertisseurs } from "./mana-convertisseurs.js";
import { verserMana } from "./mana-verse.js";
import { activateAbility } from "./reducer-activation.js";
import { statiquesActifs } from "./remplacements-actifs.js";
import { cardManaOptions, cardManaRestrictions, currentTypeLine, findManaSource, manaSurelyShort, restrictionFits, tapForMana } from "./reducer-mana.js";
import { COPY_CHOICE, DEVOUR_CHOICE, ENTER_COUNTER_CHOICE, MUTATE_CHOICE, addDelayedAction, exileResolvedAdventure, finishSpell, grantAbilityText, mergeOnto, startModes, tirerLeMode, unbestow, withModes } from "./reducer-sorts.js";
import { enterAsCopyData, enterAsCopyOptions, getCard, getPlayer, moveCardTo, removeFromZone } from "./reducer-zones.js";
import { WORD_OPTION, applySpellEffects, lateSurveilPending, startScry } from "./reducer-effets.js";
import { startCardChoice } from "./reducer-choix-cartes.js";
import { emit, emitAttache, entryEffects } from "./reducer-instances.js";
import { BLITZ_TRIGGER, EVOKE_TRIGGER, lifeLocked, payLife, sacrificePermanent } from "./reducer-permanents.js";
import { V } from "./reducer-variables.js";
import { ActionError } from "./reducer-types.js";
import { handlers } from "./reducer.js";
import { arriveAttaquant, removeAttacker } from "./reducer-combat.js";
import { noirsEnVie, sansNoirs } from "./noir-en-vie.js";
import { askReplacementChoice, sansQuestions } from "./replacement.js";
import { RE_EPHEMERE_RITUEL } from "./motifs-types.js";

export function resolveTop(g: GameState, stackId?: CardInstanceId): void {
  const id = stackId ?? g.stack.at(-1)!;
  // L'objet qui se résout est presque toujours modifié (choix en attente, annonce, cibles) : modifiable d'emblée.
  const card = editCard(g, id);
  if (card.ability) return resolveAbility(g, card);
  const name = cardName(g, card);
  const typeLine = currentTypeLine(g, card);
  // Surveillance faite à la fin (Price of Fame) : les autres effets sont déjà appliqués.
  if (card.scry?.after && card.scry.done) {
    finishSpell(g, card);
    return;
  }
  if (RE_EPHEMERE_RITUEL.test(typeLine)) {
    let effects = card.targets ? spellEffectsOf(g, card) : null;
    if (effects?.modes?.random && !card.modes?.chosen) {
      tirerLeMode(g, card, effects, effects.modes.list.map((_, i) => i));
      effects = spellEffectsOf(g, card);
    }
    if (!effects || (effects.effects.length === 0 && !effects.modes)) {
      // Throes of Chaos : tout le texte est en mots-clés déjà appliqués (cascade, retracer) : rien ne reste à la main.
      const donnees = g.cardData[card.cardId];
      const main = donnees && cardSupport(donnees).level === "full" ? "" : " (appliquez son effet à la main)";
      if (exileResolvedAdventure(g, card, `${name} se résout${main}.`)) return;
      moveCardTo(g, id, "graveyard", "top");
      log(g, null, `${name} se résout et va au cimetière${main}.`);
      return;
    }
    const choisies = card.targets!;
    const { targets, legal: legales } = ciblesParRang(choisies, legaliteDesCibles(g, effects.targets, choisies, card.controllerId, card.instanceId), effects.targets);
    // 608.2b : la légalité des cibles se vérifie une fois, au début ; une résolution qui reprend après un choix garde ce résultat.
    const legal = card.pause?.legal ?? legales;
    // Toutes ses cibles sont devenues invalides : le sort ne fait rien (règle 608.2b).
    if (!card.pause && targets.length > 0 && legal.every((ok) => !ok)) {
      moveCardTo(g, id, "graveyard", "top");
      log(g, null, `${name} n'a plus de cible valide : il ne fait rien.`);
      return;
    }
    // 608.2 : la résolution est annoncée avant ce qu'elle fait (pioche d'Eureka Moment, regard de Ponder, surveillance), une seule fois.
    if (!card.resolveAnnounced) {
      log(g, null, `${name} se résout.`);
      card.resolveAnnounced = true;
    }
    if (startModes(g, card, effects) || startScry(g, card, effects) || startCardChoice(g, card, withModes(effects, card), targets, legal)) return;
    delete card.resolveAnnounced;
    applySpellEffects(g, card, withModes(effects, card), targets, legal, {});
    if (effects.unknown.length > 0) {
      log(g, null, `À appliquer à la main pour ${name} : « ${effects.unknown.join(" ")} »`);
    }
    if (lateSurveilPending(g.cards[id])) return;
    if (g.cards[id]?.zone === "stack") finishSpell(g, g.cards[id]!);
  } else {
    // Grâce (702.103e) : cible illégale → le sort cesse d'être une Aura et se résout comme une créature.
    if (card.bestowed) {
      const d = g.cardData[card.cardId];
      const spec = d ? auraTarget(currentTypeLine(g, card), d.oracleText) : null;
      const t = card.targets?.[0];
      if (!spec || !t || !isLegalTarget(g, spec, t, card.controllerId, id)) {
        unbestow(g, card);
        card.targets = [];
      }
    }
    // Une aura dont la cible est devenue invalide va au cimetière (règle 608.3b).
    const data0 = g.cardData[card.cardId];
    const aura = card.targets?.length && data0 ? auraTarget(typeLine, data0.faces?.[card.faceIndex]?.oracleText ?? data0.oracleText) : null;
    const host = aura ? card.targets![0]! : null;
    if (aura && host && !isLegalTarget(g, aura, host, card.controllerId, id)) {
      moveCardTo(g, id, "graveyard", "top");
      log(g, null, `${name} n'a plus de cible valide : elle va au cimetière.`);
      return;
    }
    // Mutation (702.140b, c) : cible toujours légale → le propriétaire choisit dessus ou dessous, puis les cartes fusionnent ;
    // sinon le sort cesse de muter et arrive comme une créature.
    const mutateOn = card.castAlt === "mutate" && card.targets?.[0]?.kind === "card" ? card.targets[0] : undefined;
    if (mutateOn && isLegalTarget(g, mutateTarget(), mutateOn, card.ownerId, id)) {
      const pick = card.choices?.[MUTATE_CHOICE];
      const host = g.cards[mutateOn.id]!;
      if (!pick) {
        card.cardChoice = { index: MUTATE_CHOICE, options: [`${WORD_OPTION}Au-dessus`, `${WORD_OPTION}Au-dessous`], min: 1, max: 1, label: `Mets ${name} au-dessus ou au-dessous de ${cardName(g, host)}`, playerId: card.ownerId };
        return;
      }
      mergeOnto(g, card, host, pick[0] === `${WORD_OPTION}Au-dessus`);
      return;
    }
    if (mutateOn) delete card.targets;
    // « You may have ~ enter as a copy of … » (Clone, Sakashima) : son contrôleur choisit d'abord la créature copiée.
    const asCopy = !card.faceDown ? enterAsCopyOf(g.cardData[card.cardId], card.faceIndex) : undefined;
    let copyDataId: string | undefined;
    // 616.1c : avec Essence of the Wild, la créature arrive de toute façon en copie d'Essence (appliquée en dernier, elle l'emporte) : pas de question.
    const start = { controllerId: card.controllerId, dataId: card.cardId, faceIndex: card.faceIndex };
    const forcedCopy = !!asCopy && entryEffects(g, card).some((r) => r.tier === "copy" && r.applies(start));
    if (asCopy && !asCopy.graveyardPair && !forcedCopy) {
      const chosen = card.choices?.[COPY_CHOICE];
      if (!chosen) {
        const options = enterAsCopyOptions(g, card, asCopy, card.controllerId);
        if (options.length > 0) {
          card.cardChoice = { index: COPY_CHOICE, options, min: 0, max: 1, label: `Choisis ${asCopy.cimetiere ? "la carte" : "la créature"} que ${name} copie en arrivant (ou aucune)` };
          log(g, null, `${g.players[card.controllerId]!.name} choisit si ${name} arrive en copie d'une créature.`);
          return;
        }
      } else if (chosen[0]) copyDataId = enterAsCopyData(g, card, asCopy, g.cards[chosen[0]]);
    }
    // Déchaîner (702.98a), émeute (702.136a) : son contrôleur choisit d'avoir le marqueur +1/+1 (ou, pour l'émeute, la célérité).
    const optional = !card.faceDown ? entersWithCounters(g.cardData[copyDataId ?? card.cardId], card.faceIndex).find((e) => e.condition === "chosen" || e.condition === "riot") : undefined;
    if (optional) {
      const pick = card.choices?.[ENTER_COUNTER_CHOICE];
      const yes = `${WORD_OPTION}Avec un marqueur +1/+1`;
      if (!pick) {
        card.cardChoice = { index: ENTER_COUNTER_CHOICE, options: [yes, `${WORD_OPTION}${optional.condition === "riot" ? "Avec la célérité" : "Sans marqueur"}`], min: 1, max: 1, label: `${name} arrive-t-elle avec un marqueur +1/+1 ?` };
        return;
      }
      card.enterWithCounter = pick[0] === yes;
    }
    // Dévorer (702.82a) : « As this creature enters, you may sacrifice any number of creatures » : un remplacement de son arrivée,
    // le choix et les sacrifices se font avant qu'il n'arrive (il ne voit donc pas les créatures sacrifiées quitter le champ de bataille).
    const devour = !card.faceDown ? devourCount(g.cardData[copyDataId ?? card.cardId], card.faceIndex) : 0;
    if (devour !== 0) {
      const qualite = devourQualite(g.cardData[copyDataId ?? card.cardId], card.faceIndex);
      const mange = new RegExp(`\\b${qualite}\\b`, "i");
      const fodder = Object.values(g.cards).filter((c) => c.zone === "battlefield" && c.controllerId === card.controllerId && c.instanceId !== id && (qualite === "Creature" ? isCreature(g, c) : mange.test(currentTypeLine(g, c)))).map((c) => c.instanceId);
      if (fodder.length > 0) {
        const pick = card.choices?.[DEVOUR_CHOICE];
        if (!pick) {
          card.cardChoice = { index: DEVOUR_CHOICE, options: fodder, min: 0, max: fodder.length, label: qualite === "Creature" ? `Dévorer : choisis les créatures à sacrifier pour ${name} (${devour} marqueur(s) +1/+1 par créature)` : `Dévorer : choisis les permanents (${qualite}) à sacrifier pour ${name} (${devour} marqueur(s) +1/+1 chacun)` };
          return;
        }
        let eaten = 0;
        for (const cid of pick.filter((p) => fodder.includes(p))) {
          const victim = g.cards[cid];
          if (!victim || victim.zone !== "battlefield") continue;
          const line = currentTypeLine(g, victim);
          sacrificePermanent(g, victim);
          if (g.cards[cid]?.zone === "battlefield") continue;
          eaten++;
          (card.devoured ??= []).push(line);
        }
        if (eaten > 0) card.enterExtraCounters = [...(card.enterExtraCounters ?? []), { kind: "+1/+1", n: marqueursDevores(devour, eaten) }];
      }
    }
    const evoked = card.evoked;
    const castAlt = card.castAlt;
    const gains = card.enterGains;
    // Sournoiserie (702.190b) : arrive engagé, et attaque ce qu'attaquait la créature renvoyée.
    const sneakAttack = card.sneakAttack;
    // Imminence (702.176a) : il arrive avec N marqueurs de temps (remplacement, avant toute capacité d'arrivée).
    const impending = castAlt === "impending" ? impendingInfo(g.cardData[card.cardId], card.faceIndex) : null;
    if (impending) card.enterExtraCounters = [...(card.enterExtraCounters ?? []), { kind: "time", n: impending.count }];
    // Évoquée : elle se sacrifie en arrivant (une capacité déclenchée, en même temps que les siennes).
    // Blitz (702.152a) : « When this creature dies, draw a card » tant qu'elle reste sur le champ de bataille.
    const granted = [...(evoked ? [EVOKE_TRIGGER] : []), ...(castAlt === "blitz" ? [BLITZ_TRIGGER] : [])];
    const entered = moveCardTo(g, id, "battlefield", "top", { controllerId: card.controllerId, copyDataId, ...((asCopy?.tapped && copyDataId) || castAlt === "sneak" ? { tapped: true } : {}), ...(granted.length > 0 ? { grantAbilities: granted } : {}), ...(card.faceDown ? { faceDown: true } : {}) });
    if (sneakAttack) arriveAttaquant(g, entered, sneakAttack);
    // Cursed Mirror : la copie dure jusqu'à la fin du tour (redevient elle-même au nettoyage, comme `becomeCopy`).
    if (asCopy?.untilEndOfTurn && copyDataId && entered.zone === "battlefield" && entered.copyBaseId) entered.tempCopyRevert ??= entered.copyBaseId;
    if (asCopy?.jusquaFaceCachee && copyDataId && entered.zone === "battlefield" && entered.copyBaseId) entered.copieJusquaFaceCachee = { copie: entered.cardId, revert: entered.copyBaseId };
    // Précipitation (702.109a) et blitz (702.152a) : célérité, puis renvoyée en main (ou sacrifiée) au début de la prochaine étape de fin.
    // Distorsion (702.185a) : exilé à la prochaine étape de fin ; son propriétaire peut le lancer plus tard, pour son coût normal.
    // Imminence : pas une créature tant qu'il a un marqueur de temps (statique lu sur la ligne « Impending ») ; un marqueur retiré à chaque étape de fin.
    if (impending && entered.zone === "battlefield") {
      entered.impending = true;
      grantAbilityText(g, entered, "At the beginning of your end step, if this permanent has a time counter on it, remove a time counter from ~.", { type: "forever" });
    } else if (entered.zone === "battlefield") delete entered.impending;
    if (castAlt === "warp" && entered.zone === "battlefield") {
      entered.warped = g.turn.number;
      addDelayedAction(g, { action: "exile", cardIds: [entered.instanceId], controllerId: entered.controllerId, player: "any" });
    } else delete entered.warped;
    // 400.7a : ce qu'un effet a donné au sort de permanent sur la pile (Nalfeshnee : « the copy gains haste and "…" ») reste au permanent.
    if (gains && entered.zone === "battlefield") {
      if (gains.keywords.length > 0) addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [entered.instanceId], mod: { kind: "keywords", keywords: gains.keywords } });
      for (const text of gains.abilities ?? []) grantAbilityText(g, entered, text, { type: "forever" });
    }
    if (gains) delete editCardOf(g, entered).enterGains;
    if ((castAlt === "dash" || castAlt === "blitz") && entered.zone === "battlefield") {
      addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [entered.instanceId], mod: { kind: "keywords", keywords: ["haste"] } });
      addDelayedAction(g, { action: castAlt === "dash" ? "returnHand" : "sacrifice", cardIds: [entered.instanceId], controllerId: entered.controllerId, player: "any" });
    }
    if (host?.kind === "card") {
      entered.attachedTo = host.id;
      emitAttache(g, entered);
      entered.timestamp = nextTimestamp(g);
      log(g, null, `${name} enchante ${targetName(g, host)}.`);
    } else if (host?.kind === "player") {
      entered.attachedPlayer = host.id;
      log(g, null, `${name} enchante ${targetName(g, host)}.`);
    }
    const data = g.cardData[card.cardId];
    const manual = data && !card.faceDown && cardSupport(data).level !== "full";
    log(g, null, `${name} se résout et arrive sur le champ de bataille${manual ? " (ses capacités sont à gérer à la main)" : ""}.`);
  }
}


const COULEUR_DE_X: Record<string, ManaType> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };

/**
 * Le coût tel qu'il se paie : « Spend only black mana on X » (107.3, Crypt Rats) met des symboles {B} à la place de X ;
 * « You may spend mana as though it were mana of any color » (609.4b, Chromatic Orrery) élargit les symboles colorés.
 */
function coutAPayer(g: GameState, actor: PlayerState, costText: string, x: number, extraGeneric: number, spell: CoutPaye | undefined): { cost: CostSymbol[]; x: number; extraGeneric: number } {
  let cost = parseManaCost(costText);
  const nX = cost.filter((s) => s.kind === "x").length;
  // Le texte de la capacité (ou du sort) porte sa propre phrase ; une autre capacité à {X} de la même carte n'est pas concernée.
  const seule = nX > 0 && x > 0 && spell ? /\bSpend only (white|blue|black|red|green) mana on X\b/i.exec(spell.texteCapacite ?? (spell.ability ? "" : spell.oracleText)) : null;
  if (seule) {
    // X reste du mana générique pour les réductions (601.2f) : elles touchent d'abord l'autre générique du coût.
    const autre = cost.reduce((n, s) => n + (s.kind === "generic" ? s.amount : 0), 0);
    const surX = Math.min(nX * x, Math.max(0, -extraGeneric - autre));
    cost = [...cost.filter((s) => s.kind !== "x"), ...Array.from({ length: nX * x - surX }, () => ({ kind: "color" as const, mana: COULEUR_DE_X[seule[1]!.toLowerCase()]! }))];
    extraGeneric += surX;
    x = 0;
  }
  // Throne of Eldraine : « Spend only mana of the chosen color to activate this ability » : tout le générique se paie avec cette couleur.
  if (/\bSpend only mana of the chosen color to activate this ability\b/i.test(spell?.texteCapacite ?? "")) {
    if (!spell?.couleurChoisie) throw new ActionError("Aucune couleur choisie : cette capacité ne peut pas être payée.");
    const generique = Math.max(0, cost.reduce((n, s) => n + (s.kind === "generic" ? s.amount : 0), 0) + extraGeneric);
    cost = [...cost.filter((s) => s.kind !== "generic"), ...Array.from({ length: generique }, () => ({ kind: "color" as const, mana: spell.couleurChoisie as ManaType }))];
    extraGeneric = 0;
  }
  const libres = statiquesActifs(g, undefined, "depenseLibre").filter((a) => a.s.tous || a.controllerId === actor.id).map((a) => a.s).filter((st) => !st.regle || (!!spell && regleTient(st.regle, spell)));
  if (spell?.libre) libres.push({ kind: "depenseLibre", ...(spell.libre === true ? {} : { de: spell.libre }) });
  if (libres.length === 0) return { cost, x, extraGeneric };
  const elargir = (options: ManaType[]): ManaType[] => {
    const out = new Set(options);
    for (const st of libres) {
      if (st.pour ? !options.includes(st.pour as ManaType) : !st.type && !options.some((o) => o !== "C")) continue;
      for (const m of st.de ? [st.de as ManaType] : MANA_TYPES) out.add(m);
    }
    return [...out];
  };
  cost = cost.map((s) => {
    const options = s.kind === "color" ? elargir([s.mana]) : s.kind === "hybrid" ? elargir(s.options) : s.kind === "phyrexian" ? elargir(s.options ?? [s.mana]) : [];
    if (s.kind === "color") return options.length > 1 ? { kind: "hybrid", options } : s;
    if (s.kind === "hybrid") return { ...s, options };
    if (s.kind === "phyrexian") return { ...s, options };
    // {2/W} payé comme {W} par n'importe quel mana : un seul mana suffit.
    if (s.kind === "twoOrColor" && elargir([s.mana]).length >= 5) return { kind: "generic", amount: 1 };
    return s;
  });
  return { cost, x, extraGeneric };
}


/** Active une capacité de mana payante (Signet) pendant un paiement : son coût vient de la réserve, son mana y va aussitôt (605.3b). */
function activerConvertisseur(g: GameState, actor: PlayerState, card: CardInstance, src: ManaSource, choix: "auto" | "choisi"): void {
  const conv = convertisseursDe(g, card).find((c) => c.ability === src.ability);
  const cle = (mana: readonly ManaType[]) => [...mana].sort().join("");
  const produit = conv?.produits.length === 1 ? conv.produits[0]! : conv?.produits.find((m) => cle(m) === cle(src.mana ?? []));
  if (!conv || !produit) throw new ActionError(`${cardName(g, card)} ne peut pas produire ce mana maintenant.`);
  const avant = V.paiementImbrique;
  const enregistreur = V.paymentRecorder;
  V.paiementImbrique = choix;
  V.paymentRecorder = null;
  try {
    activateAbility(g, actor, card.instanceId, conv.ability, [], undefined, conv.couleur ? produit[0] : undefined);
  } finally {
    V.paiementImbrique = avant;
    V.paymentRecorder = enregistreur;
  }
  // Terrain filtre : les couleurs, déjà choisies, sont versées tout de suite.
  if (g.pendingMana?.playerId === actor.id) {
    verserMana(g, actor, produit, g.pendingMana);
    log(g, actor.id, `${actor.name} ajoute ${formatMana(produit)} (${g.pendingMana.sourceName}).`);
    delete g.pendingMana;
  }
}

/** Essaie un paiement sur une copie de la partie, sans poser de question ; `null` s'il est refusé. */
export function essaiDePaiement<T>(g: GameState, actor: PlayerState, payer: (essai: GameState, lui: PlayerState) => T): T | null {
  const essai = cloneState(g, true);
  const { paymentRecorder, moveJournal } = V;
  V.paymentRecorder = null;
  V.moveJournal = null;
  try {
    return sansQuestions(() => payer(essai, essai.players[actor.id]!));
  } catch (err) {
    if (err instanceof ActionError) return null;
    throw err;
  } finally {
    V.paymentRecorder = paymentRecorder;
    V.moveJournal = moveJournal;
  }
}

const RE_PHYREXIAN = /\{((?:[WUBRG]\/){1,2})P\}/gi;
/** Le nombre de symboles phyrexians d'un coût (107.4f). */
const phyrexians = (cout: string): number => cout.match(RE_PHYREXIAN)?.length ?? 0;
/** Le coût en mana quand `n` symboles phyrexians sont payés en points de vie : les autres se paient avec leur couleur. */
export function phyrexiansEnVie(cout: string, n: number): string {
  let rang = 0;
  return cout.replace(RE_PHYREXIAN, (_s, couleurs: string) => (rang++ < n ? "" : `{${couleurs.slice(0, -1)}}`));
}

/**
 * Paie un coût de mana (601.2h). K'rrik : le joueur dit d'abord combien de {B} il paie en points de vie ; s'il a choisi ses sources, ce qu'elles ne
 * couvrent pas. Le nombre le plus petit possible est cherché en essayant le paiement sur une copie de la partie.
 */
export function payMana(
  g: GameState, actor: PlayerState, costText: string, xPaye: number, enPlus: number, excludeId: CardInstanceId | undefined, what: string,
  spell?: CoutPaye, payWith?: ManaSource[], completer = false,
): Depense {
  // 107.4f : chaque symbole phyrexian se paie avec sa couleur ou 2 PV, au choix du joueur. Sources choisies à la main : ce qu'elles ne couvrent pas.
  const symboles = phyrexians(costText);
  if (symboles > 0 && g !== V.dryState && V.paiementImbrique === null && !payWith?.length && !actor.autoMana) {
    const essaie = (cout: string): Depense | null => essaiDePaiement(g, actor, (essai, lui) => payerEnMana(essai, lui, cout, xPaye, enPlus, excludeId, what, spell, payWith, completer));
    const auto = essaie(costText);
    const enPv = (k: number): boolean => 2 * k <= actor.life && !lifeLocked(g, actor.id) && !(spell && costPaymentBarred(g, "life"));
    const possibles = Array.from({ length: symboles + 1 }, (_, k) => k).filter((k) => 2 * k === auto?.life || ((k === 0 || enPv(k)) && essaie(phyrexiansEnVie(costText, k)) !== null));
    const propose = auto ? auto.life / 2 : possibles[0];
    const n = possibles.length > 1 ? Number(askReplacementChoice(actor.id, `Payer ${what} : combien de symboles phyrexians payer 2 PV chacun ?`, possibles.map((k) => ({ id: String(k), label: k === 0 ? "Aucun : tout en mana" : `${k} : payer ${2 * k} PV` })), String(propose))) : propose;
    if (n !== undefined && 2 * n !== auto?.life) {
      const paid = payMana(g, actor, phyrexiansEnVie(costText, n), xPaye, enPlus, excludeId, what, spell, payWith, completer);
      if (n > 0) payLife(g, actor, 2 * n);
      return { ...paid, life: paid.life + 2 * n };
    }
  }
  const max = noirsEnVie(g, actor, costText, !!spell);
  if (max === 0) return payerEnMana(g, actor, costText, xPaye, enPlus, excludeId, what, spell, payWith, completer);
  // Essai sans copie : le refus n'est sûr qu'avec le plus de points de vie possible.
  if (g === V.dryState) return payerEnMana(g, actor, sansNoirs(costText, max), xPaye, enPlus, excludeId, what, spell, payWith, completer);
  const possible = (n: number): boolean =>
    essaiDePaiement(g, actor, (essai, lui) => (payerEnMana(essai, lui, sansNoirs(costText, n), xPaye, enPlus, excludeId, what, spell, payWith, completer), lui.life >= 2 * n)) === true;
  let min = 0;
  while (min < max && !possible(min)) min++;
  let n = min;
  if (min < max && V.paiementImbrique === null && !payWith?.length) {
    const options = Array.from({ length: max - min + 1 }, (_, i) => min + i).filter((k) => k === min || possible(k));
    if (options.length > 1) {
      n = Number(askReplacementChoice(actor.id, `Payer ${what} : combien de {B} payer 2 PV chacun ?`, options.map((k) => ({ id: String(k), label: k === 0 ? "Aucun : tout en mana" : `${k} : payer ${2 * k} PV` })), String(min)));
    }
  }
  const paid = payerEnMana(g, actor, sansNoirs(costText, n), xPaye, enPlus, excludeId, what, spell, payWith, completer);
  if (n > 0) {
    payLife(g, actor, 2 * n);
    log(g, actor.id, `${actor.name} paie ${2 * n} PV à la place de ${"{B}".repeat(n)} (${what}).`);
  }
  return paid;
}

/**
 * Paie un coût de mana avec la réserve, en engageant des sources de mana
 * quand il en manque. `extraGeneric` : taxe (positive) ou réduction (négative).
 */
function payerEnMana(
  g: GameState,
  actor: PlayerState,
  costText: string,
  xPaye: number,
  enPlus: number,
  excludeId: CardInstanceId | undefined,
  what: string,
  spell?: CoutPaye,
  payWith?: ManaSource[],
  /** Chorus of the Conclave : une partie du coût a été choisie après les sources ; le moteur engage ce qui manque. */
  completer = false,
): Depense {
  const { x, extraGeneric, ...aPayer } = coutAPayer(g, actor, costText, xPaye, enPlus, spell);
  let cost = aPayer.cost;
  /** Points de vie payés pour des symboles phyrexians dont la couleur sert au reste du coût (107.4f). */
  let vieEnPlus = 0;
  const xCost = /\{X\}/i.test(costText);
  // Le mana réservé (Primal Beyond…) compte seulement pour les sorts du bon type.
  const usable = () => (actor.restrictedMana ?? []).filter((r) => restrictionFits(r, spell, xCost));
  const poolWith = () => {
    const pool = { ...actor.manaPool };
    for (const r of usable()) pool[r.mana] += 1;
    return pool;
  };
  // Règles 601.2g-h : le joueur choisit lui-même les sources qu'il engage ; son choix n'est jamais complété
  // par le moteur (le mana en trop reste dans sa réserve jusqu'à la fin de l'étape).
  const imbrique = V.paiementImbrique;
  const choisies = imbrique !== null || (payWith !== undefined && payWith.length > 0);
  const manual = choisies && !(completer && imbrique === null);
  if (V.paymentRecorder) {
    const net = enPlus < 0 ? reduceGenericCost(costText, -enPlus) : enPlus > 0 ? `${costText}{${enPlus}}` : costText;
    V.paymentRecorder.cost = net.replace(/\{X\}/gi, `{${xPaye}}`);
  }
  if (choisies) {
    for (const src of payWith ?? []) {
      const card = getCard(g, src.cardId);
      if (card.zone !== "battlefield" || card.controllerId !== actor.id) throw new ActionError("Tu ne peux engager que tes propres permanents pour payer.");
      if (card.tapped) throw new ActionError(`${cardName(g, card)} est déjà engagé.`);
      if (card.instanceId === excludeId) throw new ActionError(`${cardName(g, card)} s'engage déjà pour le coût de la capacité : il ne peut pas aussi produire du mana.`);
      if (src.ability !== undefined) {
        activerConvertisseur(g, actor, card, src, "choisi");
        continue;
      }
      const choice = src.choice ?? 0;
      if (!cardManaOptions(g, card)[choice]) throw new ActionError(`${cardName(g, card)} ne produit pas ce mana : ajoute-le à la main.`);
      const only = cardManaRestrictions(g, card)[choice];
      if (only && !restrictionFits(only, spell, xCost)) throw new ActionError(`Le mana de ${cardName(g, card)} ne peut pas payer ${what}.`);
      tapForMana(g, actor, card, choice);
    }
  }
  let payment = payFromPool(poolWith(), cost, x, extraGeneric, actor.snowMana, !!spell?.snowAnyColor);
  // Essai sans copie : si même toutes les sources possibles ne suffisent pas, le paiement automatique échouera
  // (il n'engage que ces sources-là) ; inutile de les engager une à une.
  if (!payment.ok && !manual && g === V.dryState && manaSurelyShort(g, actor, poolWith(), cost, x, extraGeneric, excludeId ?? "", spell, xCost)) {
    throw new ActionError(`Pas assez de mana pour ${what}.`);
  }
  // Sources ordinaires insuffisantes : Signets et terrains filtres, activés pendant le paiement (601.2g, 605.3a).
  if (!payment.ok && !manual) {
    const reserve = emptyPool();
    for (const r of usable()) reserve[r.mana] += 1;
    for (const src of planAvecConvertisseurs(g, actor, { cost, x, extraGeneric, spell, xCost }, actor.manaPool, reserve, excludeId ?? "") ?? []) {
      V.paymentRecorder?.sources.push(src);
      const card = getCard(g, src.cardId);
      if (src.ability !== undefined) activerConvertisseur(g, actor, card, src, "auto");
      else tapForMana(g, actor, card, src.choice ?? 0);
    }
    payment = payFromPool(poolWith(), cost, x, extraGeneric, actor.snowMana, !!spell?.snowAnyColor);
  }
  while (!payment.ok) {
    let source = manual ? null : findManaSource(g, actor, payment.need, excludeId ?? "", spell, xCost, { pool: poolWith(), cost, x, extraGeneric });
    // Draugr Necromancer : faute de source de cette couleur, une source neige de n'importe quelle couleur convient.
    if (!source && !manual && spell?.snowAnyColor && payment.need.kind === "color") source = findManaSource(g, actor, { kind: "snow" }, excludeId ?? "", spell, xCost, { pool: poolWith(), cost, x, extraGeneric });
    if (source) V.paymentRecorder?.sources.push({ cardId: source.card.instanceId, choice: source.choice });
    if (!source) {
      // Le mana coloré qui manque au reste du coût paie ce reste : un symbole phyrexian se paie alors en points de vie ({1}{B/P} avec un seul marais).
      const enVie = cost.find((s) => s.kind === "phyrexian");
      if (enVie && !(spell && costPaymentBarred(g, "life")) && !lifeLocked(g, actor.id)) {
        cost = cost.filter((s) => s !== enVie);
        vieEnPlus += 2;
        payment = payFromPool(poolWith(), cost, x, extraGeneric, actor.snowMana, !!spell?.snowAnyColor);
        continue;
      }
      const missing = payment.need.kind === "color" ? payment.need.options.map((m) => `{${m}}`).join(" ou ") : payment.need.kind === "snow" ? "du mana d'une source neige ({S})" : "du mana";
      throw new ActionError(`Pas assez de mana pour ${what} : il manque ${missing}.`);
    }
    tapForMana(g, actor, source.card, source.choice);
    payment = payFromPool(poolWith(), cost, x, extraGeneric, actor.snowMana, !!spell?.snowAnyColor);
  }
  // 601.2h : le joueur choisit quel mana de sa réserve il dépense, quand il en reste et que ce reste peut différer.
  const creatureSpell = !!spell && !spell.ability && /\bCreature\b/.test(spell.typeLine);
  const useful = (r: NonNullable<PlayerState["manaRiders"]>[number]) =>
    r.rider === "copier" ? !!spell : r.rider === "creatureHaste" || r.rider === "creatureCounter" ? creatureSpell : !!spell?.commander;
  const depense = depenserMana(actor, usable(), { cost, x, extraGeneric, snowAnyColor: !!spell?.snowAnyColor }, payment, what, useful, /\{S\}/.test(spell?.oracleText ?? ""), g === V.dryState || !!actor.autoMana || imbrique === "auto");
  const paid = { ...depense, life: depense.life + vieEnPlus };
  if (paid.life > 0 && paid.life > actor.life) throw new ActionError(`Il faut payer ${paid.life} PV pour ${what} : tu n'en as que ${actor.life}.`);
  if (paid.life > 0) payLife(g, actor, paid.life);
  return paid;
}


/** Dépenser N (700.14) : le mana dépensé ce tour pour lancer des sorts, et l'événement qui fait passer les seuils. */
export function noteManaSpentCasting(g: GameState, actor: PlayerState, spent: number): void {
  if (spent <= 0) return;
  const before = actor.manaSpentCasting?.turn === g.turn.number ? actor.manaSpentCasting.amount : 0;
  actor.manaSpentCasting = { turn: g.turn.number, amount: before + spent };
  emit(g, { type: "manaSpentCasting", playerId: actor.id, before, after: before + spent });
}


/**
 * Proposition de paiement pour une action `castSpell` ou `activateAbility` (sans `payWith`) : les sources que le
 * paiement automatique engagerait, avec le coût réellement payé (réductions, taxes, X, coût alternatif ou
 * d'évocation compris). Le moteur joue l'action sur une copie de l'état, qui n'est pas modifié. `null` si l'action
 * est refusée (mana insuffisant, mauvaise cible…) ; `sources` vide quand la réserve suffit.
 */
export function suggestPayment(state: GameState, playerId: PlayerId, action: GameAction): { sources: ManaSource[]; cost: string } | null {
  const draft = cloneState(state);
  const recorder = { sources: [] as ManaSource[], cost: "" };
  V.paymentRecorder = recorder;
  try {
    const actor = getPlayer(draft, playerId);
    if (action.type !== "castSpell" && action.type !== "activateAbility") return null;
    handlers[action.type](draft, actor, { ...action, payWith: undefined } as never);
    return recorder;
  } catch (err) {
    if (err instanceof ActionError) return null;
    throw err;
  } finally {
    V.paymentRecorder = null;
  }
}


/**
 * Couche 2 (613.1b) : chaque permanent a pour contrôleur celui que désignent les effets de contrôle, dans l'ordre du
 * moteur de couches, sinon celui de son arrivée. À appeler après chaque ajout ou fin d'effet.
 */
export function syncControl(g: GameState): void {
  for (const card of Object.values(g.cards)) if (card.zone === "battlefield" && card.baseControllerId == null) editCard(g, card.instanceId).baseControllerId = card.controllerId;
  // Kellogg : un effet « for as long as you control ~ » prend fin quand la source change de contrôleur : on recommence
  // tant qu'un changement de contrôle met fin à un tel effet (quelques passes au plus).
  for (let pass = 0; pass < 4; pass++) {
    const before = g.continuousEffects?.length ?? 0;
    syncControlOnce(g);
    pruneContinuousEffects(g);
    if ((g.continuousEffects?.length ?? 0) === before) break;
  }
}


function syncControlOnce(g: GameState): void {
  pruneContinuousEffects(g);
  for (const [id, playerId] of effectiveControllers(g)) {
    const card = g.cards[id];
    if (!card || card.controllerId === playerId) continue;
    const p = g.players[playerId];
    if (!p) continue;
    if (p.hasConceded) {
      // 800.4c : l'effet de contrôle a pris fin et le contrôleur par défaut a quitté la partie : le permanent est exilé.
      if (!g.players[card.controllerId]?.hasConceded) {
        log(g, null, `${cardName(g, card)} est exilé : son contrôleur par défaut, ${p.name}, a quitté la partie (800.4c).`);
        moveCardTo(g, card.instanceId, "exile", "top");
      }
      continue;
    }
    setController(g, card, playerId);
  }
}


/** Un effet de contrôle (couche 2) donne le permanent à ce joueur, puis le contrôleur est recalculé. */
export function giveControl(g: GameState, card: CardInstance, playerId: PlayerId, duration: EffectDuration = { type: "forever" }, sourceId?: CardInstanceId): void {
  // 800.4b : un objet ne passe pas sous le contrôle d'un joueur qui a quitté la partie.
  if (g.players[playerId]?.hasConceded) return;
  card.baseControllerId ??= card.controllerId;
  addContinuousEffect(g, { layer: 2, duration, affected: [card.instanceId], mod: { kind: "control", playerId }, ...(sourceId ? { sourceId } : {}) });
  syncControl(g);
}


/** Tempête (702.40) : nombre de sorts lancés ce tour-ci par tous les joueurs. */
export function spellsCastThisTurn(g: GameState): number {
  return Object.values(g.players).reduce((n, p) => n + (p.spellsCast?.turn === g.turn.number ? p.spellsCast.count : 0), 0);
}


/** Le permanent passe sous le contrôle d'un autre joueur (il a de nouveau le mal d'invocation). */
function setController(g: GameState, card: CardInstance, playerId: PlayerId): void {
  if (card.controllerId === playerId) return;
  removeFromZone(g, card);
  const previous = card.controllerId;
  card = editCardOf(g, card);
  card.controllerId = playerId;
  // 701.54a : le porteur de l'Anneau cesse de l'être dès qu'un autre joueur en prend le contrôle, même s'il revient.
  for (const p of Object.values(g.players)) if (p.ring?.bearer === card.instanceId) delete p.ring.bearer;
  card.summoningSick = true;
  card.echoDue = true;
  if (g.combat) {
    removeAttacker(g.combat, card.instanceId);
    delete g.combat.blockers[card.instanceId];
  }
  g.players[playerId]!.zones.battlefield.push(card.instanceId);
  log(g, null, `${g.players[playerId]!.name} prend le contrôle de ${cardName(g, card)}.`);
  emit(g, { type: "controlChanged", cardId: card.instanceId, controllerId: playerId, previousControllerId: previous });
}
