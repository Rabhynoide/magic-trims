import { creatureStats, isCreature } from "../combat.js";
import type { Effect, PermanentFilter } from "../effects.js";
import { matchesCardInHand, matchesPermanent } from "../effects-match.js";
import { editCard, editCardOf } from "../etat-copie.js";
import { addContinuousEffect, parseTypeLine } from "../layers.js";
import { addCounters, addRevealed, announceReveal, cardName, changeLife, copiable, createNamedTokens, creatureDamage, drawCards, emitMilled, log, millTop, moveCardTo, plural, shuffleLibrary } from "../reducer.js";
import { giveControl } from "../reducer-pile.js";
import { nombreMeule } from "../remplacements-actifs.js";
import { transformPermanent } from "../reducer-divers.js";
import { WORD_OPTION, applySpellEffects, creatureTypesInGame } from "../reducer-effets.js";
import { currentTypeLine } from "../reducer-mana.js";
import { mouvementsDe } from "../reducer-sorts.js";
import { shuffleInPlace } from "../rng.js";
import { askReplacementChoice } from "../replacement.js";
import { sagaChapters } from "../triggers-acces.js";
import type { CardInstance, CardInstanceId, PlayerId, PlayerState } from "../types.js";
import type { EffectContext } from "./context.js";
import { creerJetonsCopies } from "./jetons-copies.js";
import { cartesLiees } from "./lancer-gratuit.js";
import { attachByEffect } from "./modifications.js";

const FIN = "fin";

/** Le joueur choisit jusqu'à `max` cartes, une à la fois ; `min` : le nombre à partir duquel il peut s'arrêter. `conseil` donne la meilleure en tête. */
export function choisir(c: EffectContext, joueur: PlayerId, question: string, ids: CardInstanceId[], max: number, options: { min?: number; secret?: boolean; conseil?: (id: CardInstanceId) => number; arret?: boolean | ((suivante: CardInstanceId) => boolean) } = {}): CardInstanceId[] {
  const { g } = c;
  const min = options.min ?? max;
  const choisies: CardInstanceId[] = [];
  const restantes = () => {
    const l = ids.filter((id) => !choisies.includes(id));
    return options.conseil ? l.sort((a, b) => options.conseil!(b) - options.conseil!(a)) : l;
  };
  while (choisies.length < max) {
    const l = restantes();
    if (l.length === 0) break;
    if (l.length === 1 && choisies.length < min) {
      choisies.push(l[0]!);
      break;
    }
    // Tout doit être choisi : pas de question (608.2d).
    if (min >= max && l.length <= max - choisies.length) {
      choisies.push(...l);
      break;
    }
    const libre = choisies.length >= min;
    const nom = (id: CardInstanceId) => {
      const k = g.cards[id]!;
      return k.zone === "battlefield" && k.controllerId !== joueur ? `${cardName(g, k)} (${g.players[k.controllerId]!.name})` : cardName(g, k);
    };
    const pick = askReplacementChoice(joueur, `${question}${max > 1 && max < 100 ? ` (${choisies.length + 1}/${max})` : ""}`, [...l.map((id) => ({ id, cardId: id, label: nom(id) })), ...(libre ? [{ id: FIN, label: choisies.length === 0 ? "Aucun" : "C'est tout" }] : [])], (typeof options.arret === "function" ? options.arret(l[0]!) : options.arret) && libre ? FIN : l[0]!, options.secret ?? false);
    if (pick === FIN) break;
    choisies.push(pick);
  }
  return choisies;
}

const mv = (c: EffectContext, id: CardInstanceId): number => {
  const k = c.g.cards[id];
  return !k || k.faceDown ? 0 : (c.g.cardData[k.cardId]?.manaValue ?? 0);
};

const typesDe = (c: EffectContext, id: CardInstanceId): string[] => {
  const d = c.g.cardData[c.g.cards[id]!.cardId];
  return parseTypeLine(d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "").types.filter((t) => t !== "Token");
};

/** Un type de carte commun à toutes ces cartes. */
const typeCommun = (c: EffectContext, ids: CardInstanceId[]): boolean => ids.length > 0 && typesDe(c, ids[0]!).some((t) => ids.every((id) => typesDe(c, id).includes(t)));

/** Chapitres de Sagas (`lecteurs/chapitres.ts`). Faux si l'effet n'est pas de cette famille. */
export function applyChapitresEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, caster, ability, sourceName, state, legal, targets } = c;
  const porteur = ability?.sourceId ?? source.instanceId;
  // La source de la capacité, seulement si elle est encore le même objet (400.7).
  const saga = (): CardInstance | undefined => (ability && ability.sourceMoves !== undefined && (g.cards[porteur]?.moves ?? 0) !== ability.sourceMoves ? undefined : g.cards[porteur]);
  const cible = (i: number): CardInstance | undefined => {
    const t = targets[i];
    return legal[i] && t?.kind === "card" ? g.cards[t.id] : undefined;
  };
  const joueurCible = (i: number): PlayerState | undefined => {
    const t = targets[i];
    return legal[i] && t?.kind === "player" ? g.players[t.id] : undefined;
  };
  const aLui = (p: PlayerState, filtre: PermanentFilter): CardInstanceId[] => p.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, { ...filtre, controller: undefined }, p.id));
  switch (effect.type) {
    case "chacunChoisit": {
      const tour = c.whoOf(effect.qui);
      const choisis: CardInstanceId[] = [];
      for (const p of tour) {
        const chez = effect.parmi === "soi" ? [p] : effect.parmi === "adversaires" ? c.whoOf("opponents") : g.turnOrder.map((id) => g.players[id]!);
        let options = chez.flatMap((q) => aLui(q, effect.filtre));
        if (effect.plusGrandeMv) {
          const max = Math.max(...options.map((id) => mv(c, id)));
          options = options.filter((id) => mv(c, id) === max);
        }
        const action = { exile: "exiler", hand: "renvoyer en main", destroy: "détruire", garder: "garder" }[effect.puis];
        // Le conseil : son meilleur permanent à garder, le pire des siens à perdre, le meilleur d'un adversaire sinon.
        const conseil = (id: CardInstanceId) => (effect.puis === "garder" ? mv(c, id) : g.cards[id]!.controllerId === p.id ? -100 + (effect.parmi === "soi" ? -mv(c, id) : 0) : mv(c, id));
        const pris = choisir(c, p.id, `${sourceName} : quel permanent ${action} ?`, options, effect.nombre, { ...(effect.jusqua ? { min: 0 } : {}), conseil });
        choisis.push(...pris);
        if (pris.length > 0) log(g, null, `${p.name} choisit ${pris.map((id) => cardName(g, g.cards[id]!)).join(", ")} (${sourceName}).`);
      }
      const touches = effect.puis === "garder" ? g.turnOrder.flatMap((id) => aLui(g.players[id]!, effect.filtre)).filter((id) => !choisis.includes(id)) : [...new Set(choisis)];
      for (const id of touches) {
        const k = g.cards[id];
        if (k?.zone !== "battlefield") continue;
        if (effect.puis === "destroy" || effect.puis === "garder") c.destroy(k);
        else {
          log(g, null, `${cardName(g, k)} ${effect.puis === "exile" ? "est exilé(e)" : "retourne dans la main de son propriétaire"} (${sourceName}).`);
          moveCardTo(g, id, effect.puis, "top");
        }
      }
      return true;
    }
    case "liees": {
      const ids = cartesLiees(g, porteur, ability?.sourceMoves).map((k) => k.instanceId);
      if (effect.avecSource) {
        const s = saga();
        if (s?.zone === "battlefield") ids.unshift(s.instanceId);
      }
      if (effect.siCreature) {
        for (const id of ids) {
          const nom = cardName(g, g.cards[id]!);
          const pose = typesDe(c, id).includes("Creature") && askReplacementChoice(caster.id, `${sourceName} : mettre ${nom} sur le champ de bataille ?`, [{ id: "oui", label: "Sur le champ de bataille" }, { id: "non", label: "Dans la main de son propriétaire" }], "oui") === "oui";
          moveCardTo(g, id, pose ? "battlefield" : "hand", "top", pose ? { controllerId: caster.id } : {});
          log(g, null, pose ? `${caster.name} met ${nom} sur le champ de bataille.` : `${nom} va dans la main de son propriétaire.`);
        }
        return true;
      }
      if (effect.hasard) g.rngState = shuffleInPlace(ids, g.rngState);
      const voulues = effect.nombre === undefined ? ids.length : c.amountOf(effect.nombre);
      const choisies = effect.nombre === undefined ? ids : effect.hasard ? ids.slice(0, voulues) : choisir(c, caster.id, `${sourceName} : quelle carte exilée ${effect.vers === "hand" ? "reprendre en main" : "renvoyer sur le champ de bataille"} ?`, ids, voulues, { ...(effect.jusqua ? { min: 0 } : {}), conseil: (id) => (g.cards[id]!.ownerId === caster.id ? 100 : 0) + mv(c, id) });
      for (const id of choisies) {
        const nom = cardName(g, g.cards[id]!);
        const proprietaire = g.cards[id]!.ownerId;
        const la = moveCardTo(g, id, effect.vers, "top", effect.vers === "battlefield" ? { controllerId: proprietaire } : {});
        if (la.zone === "battlefield") c.noteObject(la.instanceId);
        log(g, null, `${nom} ${effect.vers === "hand" ? "va dans la main" : "revient sur le champ de bataille sous le contrôle"} de ${g.players[proprietaire]!.name}.`);
      }
      if (effect.reste) {
        for (const id of ids.filter((x) => !choisies.includes(x))) {
          log(g, null, `${cardName(g, g.cards[id]!)} va au-dessous de la bibliothèque de ${g.players[g.cards[id]!.ownerId]!.name}.`);
          moveCardTo(g, id, "library", "bottom");
        }
      }
      return true;
    }
    case "retournerLiee": {
      for (const { instanceId } of cartesLiees(g, porteur, ability?.sourceMoves)) {
        const k = editCard(g, instanceId);
        k.faceDown = false;
        addRevealed(g, k, g.turnOrder);
        log(g, null, `${cardName(g, k)} est retourné(e) face visible (${sourceName}).`);
        if (typesDe(c, instanceId).includes("Creature")) changeLife(g, caster.id, -mv(c, instanceId));
      }
      return true;
    }
    case "pvValeurDeLiee": {
      const id = state.exiledThisWay.at(-1);
      if (id && g.cards[id]) changeLife(g, caster.id, mv(c, id));
      return true;
    }
    case "siLieesPartagent": {
      const ids = cartesLiees(g, porteur, ability?.sourceMoves).map((k) => k.instanceId);
      if (typeCommun(c, ids)) applySpellEffects(g, source, effect.effets, targets, legal);
      else log(g, null, `${sourceName} : les cartes exilées n'ont pas de type de carte en commun.`);
      return true;
    }
    case "meulerTantQuePartage": {
      state.milledThisWay = [];
      for (let encore = true; encore; ) {
        const ids: CardInstanceId[] = [];
        const n = nombreMeule(g, caster.id, effect.nombre);
        for (let i = 0; i < n && caster.zones.library.length > 0; i++) {
          const id = caster.zones.library[0]!;
          // Les types sont ceux de la carte ; un effet de remplacement peut l'envoyer ailleurs qu'au cimetière (614).
          ids.push(id);
          millTop(g, caster);
        }
        state.milledThisWay.push(...ids);
        log(g, null, `${caster.name} meule ${plural(ids.length, "carte")}.`);
        emitMilled(g, caster.id, ids);
        encore = ids.some((a, i) => ids.slice(i + 1).some((b) => typeCommun(c, [a, b])));
        if (encore) drawCards(g, caster, 1);
      }
      return true;
    }
    case "noterType": {
      const s = saga();
      const notes = s?.notedTypes ?? [];
      const types = creatureTypesInGame(g).filter((t) => !notes.includes(t));
      if (types.length === 0) return true;
      const enMain = (t: string) => caster.zones.hand.filter((id) => new RegExp(`\\b${t}\\b`).test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")).length;
      const conseil = [...types].sort((a, b) => enMain(b) - enMain(a))[0]!;
      const type = askReplacementChoice(caster.id, `${sourceName} : note un type de créature`, types.map((id) => ({ id, label: id })), conseil);
      log(g, null, `${caster.name} note le type ${type} (${sourceName}).`);
      if (s) editCardOf(g, s).notedTypes = [...notes, type];
      (g.delayedTriggers ??= []).push({ text: effect.texte.replace("TYPE", type).replace(/\ba (?=[AEIOU])/, "an "), sourceId: porteur, controllerId: caster.id, cardId: porteur, step: "event", playerId: caster.id, turn: g.turn.number });
      return true;
    }
    case "tresorsMemeValeur": {
      const options = caster.zones.hand.filter((id) => !/\bLand\b/.test(currentTypeLine(g, g.cards[id]!)));
      const memes = (id: CardInstanceId) => options.filter((x) => mv(c, x) === mv(c, id)).length;
      const revelees = choisir(c, caster.id, `${sourceName} : quelles cartes révéler ?`, options, effect.max, { min: 0, secret: true, conseil: (id) => memes(id) * 100 - mv(c, id) });
      if (revelees.length === 0) return true;
      for (const id of revelees) addRevealed(g, g.cards[id]!, g.turnOrder);
      announceReveal(g, caster.id, revelees);
      log(g, null, `${caster.name} révèle ${revelees.map((id) => cardName(g, g.cards[id]!)).join(", ")}.`);
      const n = revelees.filter((id) => revelees.some((x) => x !== id && mv(c, x) === mv(c, id))).length;
      if (n > 0) createNamedTokens(g, caster, "Treasure", n, false);
      return true;
    }
    case "melangerDesCimetieres": {
      for (const p of c.whoOf("all")) {
        const pris = choisir(c, caster.id, `${sourceName} : quelle carte du cimetière de ${p.name} mélanger dans sa bibliothèque ?`, p.zones.graveyard, effect.nombre, { conseil: (id) => (p.id === caster.id ? -mv(c, id) : mv(c, id)) });
        if (pris.length === 0) continue;
        log(g, null, `${p.name} mélange ${pris.map((id) => cardName(g, g.cards[id]!)).join(", ")} dans sa bibliothèque (${sourceName}).`);
        for (const id of pris) moveCardTo(g, id, "library", "top");
        shuffleLibrary(g, p);
      }
      return true;
    }
    case "copierJetonsDifferents": {
      const nomDe = (id: CardInstanceId) => cardName(g, g.cards[id]!);
      const pris: CardInstanceId[] = [];
      for (;;) {
        // « with different names » : un seul jeton de chaque nom.
        const options = caster.zones.battlefield.filter((id) => {
          const k = g.cards[id]!;
          return k.isToken && (isCreature(g, k) || /\bArtifact\b/.test(currentTypeLine(g, k))) && !pris.some((x) => nomDe(x) === nomDe(id));
        });
        if (options.length === 0) break;
        const pick = askReplacementChoice(caster.id, `${sourceName} : quel jeton copier ?`, [...options.map((id) => ({ id, cardId: id, label: nomDe(id) })), { id: FIN, label: pris.length === 0 ? "Aucun" : "C'est tout" }], options[0]!);
        if (pick === FIN) break;
        pris.push(pick);
      }
      const valeurs = pris.map((id) => copiable(g, g.cards[id]!));
      for (const v of valeurs) creerJetonsCopies(c, v, {});
      return true;
    }
    case "nommerCarte": {
      const nom = source.choices?.[c.effects.indexOf(effect)]?.[0]?.slice(WORD_OPTION.length) ?? "";
      if (!nom) return true;
      log(g, null, `${caster.name} nomme « ${nom} » (${sourceName}).`);
      if (effect.puis) (g.delayedTriggers ??= []).push({ text: effect.puis.replace("NOM", nom), sourceId: porteur, controllerId: caster.id, cardId: porteur, step: "event", playerId: caster.id, turn: g.turn.number, repeat: true });
      else {
        const s = saga();
        if (s) editCardOf(g, s).nomChoisi = nom;
      }
      return true;
    }
    case "retardeAvecNom": {
      const nom = g.cards[porteur]?.nomChoisi;
      if (!nom) return true;
      // « for the first time this turn » : un sort de ce nom déjà lancé ce tour, et ce n'est plus la première fois.
      const lances = caster.castHistory?.turn === g.turn.number ? caster.castHistory.spells : [];
      if (lances.some((s) => cardName(g, g.cards[s.cardId] ?? source) === nom)) return true;
      (g.delayedTriggers ??= []).push({ text: effect.texte.replace("NOM", nom), sourceId: porteur, controllerId: caster.id, cardId: porteur, step: "event", playerId: caster.id, turn: g.turn.number });
      return true;
    }
    case "regarderDessusDeChacun": {
      for (const p of c.whoOf("all")) {
        const id = p.zones.library[0];
        if (id) addRevealed(g, g.cards[id]!, [caster.id]);
      }
      log(g, null, `${caster.name} regarde la carte du dessus de la bibliothèque de chaque joueur (${sourceName}).`);
      return true;
    }
    case "piocherPuisMelanger": {
      const k = cible(effect.target);
      const p = k && g.players[k.ownerId];
      if (!k || !p) return true;
      drawCards(g, p, effect.nombre);
      if (g.cards[k.instanceId]?.zone !== "battlefield") return true;
      log(g, null, `${p.name} mélange ${cardName(g, g.cards[k.instanceId]!)} dans sa bibliothèque.`);
      moveCardTo(g, k.instanceId, "library", "top");
      shuffleLibrary(g, p);
      return true;
    }
    case "assimiler": {
      const k = cible(effect.target);
      if (!k) return true;
      giveControl(g, editCardOf(g, k), caster.id, { type: "forever" });
      const la = g.cards[k.instanceId]!;
      addCounters(g, la, "+1/+1", 1);
      addContinuousEffect(g, { layer: 4, duration: { type: "forever" }, affected: [k.instanceId], mod: { kind: "addCardTypes", types: ["Artifact"] } });
      addContinuousEffect(g, { layer: 4, duration: { type: "forever" }, affected: [k.instanceId], mod: { kind: "addSubtypes", subtypes: ["Borg"], replaceCreatureTypes: true } });
      editCard(g, k.instanceId).assimilePar = { source: porteur, moves: ability?.sourceMoves ?? g.cards[porteur]?.moves ?? 0, objet: g.cards[k.instanceId]!.moves ?? 0 };
      log(g, null, `${caster.name} assimile ${cardName(g, la)} (${sourceName}).`);
      return true;
    }
    case "rendreAssimiles": {
      const ma = ability?.sourceMoves ?? g.cards[porteur]?.moves ?? 0;
      const ids = Object.values(g.cards).filter((k) => k.zone === "battlefield" && k.assimilePar?.source === porteur && k.assimilePar.moves === ma && k.assimilePar.objet === (k.moves ?? 0) && /\bBorg\b/.test(currentTypeLine(g, k))).map((k) => k.instanceId);
      for (const id of ids) {
        const exile = moveCardTo(g, id, "exile", "top");
        if (exile.isToken || exile.zone !== "exile") continue;
        const la = moveCardTo(g, id, "battlefield", "top", { controllerId: exile.ownerId });
        log(g, null, `${cardName(g, la)} revient sur le champ de bataille sous le contrôle de ${g.players[la.controllerId]!.name}.`);
      }
      return true;
    }
    case "savoirSurJeton": {
      for (const id of state.lastObjects) {
        const k = g.cards[id];
        if (k?.zone !== "battlefield" || !/\bSaga\b/.test(currentTypeLine(g, k))) continue;
        const chapitres = sagaChapters(g.cardData[k.cardId], k.faceIndex);
        const deja = k.counters.lore ?? 0;
        const choix = Array.from({ length: effect.max + 1 }, (_, n) => ({ id: String(n), label: n === 0 ? "Aucun marqueur" : plural(n, "marqueur") }));
        const n = parseInt(askReplacementChoice(caster.id, `${sourceName} : combien de marqueurs de savoir mettre sur ${cardName(g, k)} ? (elle en a ${deja}, dernier chapitre ${chapitres})`, choix, String(Math.min(effect.max, Math.max(0, chapitres - deja)))), 10);
        const mis = n > 0 ? addCounters(g, k, "lore", n) : 0;
        if (mis === 0) continue;
        log(g, null, `${cardName(g, k)} reçoit ${plural(mis, "marqueur")} de savoir.`);
      }
      return true;
    }
    case "prochainSortGratuit":
      caster.prochainSortGratuit = { turn: g.turn.number, sourceId: porteur, colors: effect.colors, type: effect.sorte };
      log(g, null, `Le prochain sort de cette sorte que ${caster.name} lance ce tour peut être lancé sans payer son coût de mana (${sourceName}).`);
      return true;
    case "loyauteDouble":
      caster.loyauteDoubleTour = g.turn.number;
      log(g, null, `${caster.name} peut activer deux fois ce tour les capacités de loyauté de ses planeswalkers (${sourceName}).`);
      return true;
    case "chacuneMord": {
      const k = cible(effect.target);
      if (!k) return true;
      // Les créatures et leur force sont fixées avant les blessures, infligées en même temps (120.2).
      const mordeuses = caster.zones.battlefield.map((id) => g.cards[id]!).filter((x) => matchesPermanent(g, x, effect.filtre, caster.id)).map((x) => ({ x, force: creatureStats(g, x).power }));
      for (const { x, force } of mordeuses) creatureDamage(g, x, { kind: "card", id: k.instanceId }, force);
      return true;
    }
    case "auProchainCombat": {
      const k = cible(effect.target);
      if (!k || k.zone !== "battlefield") return true;
      (g.delayedTriggers ??= []).push({ text: `At the beginning of each combat, ${effect.texte}`, sourceId: k.instanceId, controllerId: caster.id, cardId: k.instanceId, step: "beginCombat", playerId: g.turn.activePlayerId, zone: "battlefield", mouvements: mouvementsDe(g, [k.instanceId]), ceTour: g.turn.number });
      return true;
    }
    case "redirigerVersChoisie": {
      const [id] = choisir(c, caster.id, `${sourceName} : quelle créature recevra les blessures ?`, caster.zones.battlefield.filter((x) => isCreature(g, g.cards[x]!)), 1, { conseil: (x) => (g.cards[x]!.isToken ? 100 : 0) - mv(c, x) });
      if (!id) return true;
      (g.damageRedirects ??= []).push({ sourceName, controllerId: caster.id, creaturesOf: caster.id, jusquAuTourDe: caster.id, dest: { card: id } });
      log(g, null, `${sourceName} : jusqu'au prochain tour de ${caster.name}, les blessures destinées à ses créatures sont infligées à ${cardName(g, g.cards[id]!)} à la place.`);
      return true;
    }
    case "attacherArrive": {
      const deplacees = Object.values(state.moves).flat().filter((m) => m.to === "battlefield").map((m) => g.cards[m.cardId]);
      const equipement = deplacees.find((k) => k?.zone === "battlefield" && /\bEquipment\b/.test(currentTypeLine(g, k)));
      if (!equipement) return true;
      const [hote] = choisir(c, caster.id, `${sourceName} : attacher ${cardName(g, equipement)} à quelle créature ?`, caster.zones.battlefield.filter((x) => isCreature(g, g.cards[x]!) && x !== equipement.instanceId), 1, { min: 0, conseil: (x) => creatureStats(g, g.cards[x]!).power });
      if (hote) attachByEffect(g, equipement, { kind: "card", card: g.cards[hote]! });
      return true;
    }
    case "transformerTous":
      for (const id of [...caster.zones.battlefield]) if (matchesPermanent(g, g.cards[id]!, effect.filtre, caster.id)) transformPermanent(g, g.cards[id]!);
      return true;
    case "jetonsDeLaDifference": {
      const p = joueurCible(effect.target);
      const ecart = p ? aLui(caster, effect.filtre).length - aLui(p, effect.filtre).length : 0;
      if (ecart > 0) c.makeTokens(effect.token, [caster], ecart, false);
      return true;
    }
    case "peutReveler": {
      state.optionalDone = false;
      const options = caster.zones.hand.filter((id) => matchesCardInHand(g, g.cards[id]!, effect.filtre, caster.id, porteur));
      const [id] = choisir(c, caster.id, `${sourceName} : quelle carte révéler de ta main ?`, options, 1, { min: 0, secret: true });
      if (!id) return true;
      addRevealed(g, g.cards[id]!, g.turnOrder);
      announceReveal(g, caster.id, [id]);
      log(g, null, `${caster.name} révèle ${cardName(g, g.cards[id]!)}.`);
      state.optionalDone = true;
      state.paid = true;
      return true;
    }
    case "peutExilerEnsemble": {
      state.optionalDone = false;
      const groupes = effect.filtres.map((f) => aLui(caster, f));
      // Deux permanents différents : un premier choix qui laisse un second possible.
      const [a, b] = groupes as [CardInstanceId[], CardInstanceId[]];
      const premiers = a.filter((x) => b.some((y) => y !== x));
      const cout = (x: CardInstanceId) => (g.cards[x]!.isToken ? 100 : 0) - mv(c, x);
      const [x] = choisir(c, caster.id, `${sourceName} : quel premier permanent exiler ?`, premiers, 1, { min: 0, conseil: cout });
      const [y] = x ? choisir(c, caster.id, `${sourceName} : quel second permanent exiler ?`, b.filter((k) => k !== x), 1, { conseil: cout }) : [];
      if (!x || !y) return true;
      log(g, null, `${caster.name} exile ${cardName(g, g.cards[x]!)} et ${cardName(g, g.cards[y]!)}.`);
      for (const id of [x, y]) moveCardTo(g, id, "exile", "top");
      state.optionalDone = true;
      state.paid = true;
      return true;
    }
  }
  return false;
}
