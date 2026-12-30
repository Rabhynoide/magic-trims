import { creatureStats, isCreature } from "../combat.js";
import type { Effect } from "../effects-types.js";
import { matchesCardInHand, matchesPermanent } from "../effects-match.js";
import { editCard } from "../etat-copie.js";
import { addContinuousEffect } from "../layers.js";
import { addCounters, addRevealed, announceReveal, applySpellEffects, cardName, changeLife, currentTypeLine, drawCards, log, moveCardTo, opponentsOf } from "../reducer.js";
import { shuffleLibrary } from "../reducer-instances.js";
import { askReplacementChoice } from "../replacement.js";
import { shuffleInPlace } from "../rng.js";
import type { CardInstance, CardInstanceId, PlayerId } from "../types.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";
import { attachByEffect, peutEnchanter } from "./modifications.js";

const SORTES = [["creatures", "Créatures"], ["artifacts", "Artefacts"], ["enchantments", "Enchantements"], ["instants", "Éphémères"], ["sorceries", "Rituels"], ["planeswalkers", "Planeswalkers"], ["lands", "Terrains"], ["battles", "Batailles"]] as const;

/** Effets de `lecteurs/activees.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyActiveesEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, caster, ability, sourceName, targets, legal, card, self } = c;
  const sourceId = ability?.sourceId ?? source.instanceId;
  const valeur = (id: CardInstanceId): number => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
  const ligneDeTypes = (k: CardInstance): string => g.cardData[k.cardId]?.faces?.[0]?.typeLine ?? g.cardData[k.cardId]?.typeLine ?? "";
  switch (effect.type) {
    case "exileesReviennent": {
      if (effect.siRangee && !(ability?.eventCardId && g.cards[ability.eventCardId]?.zone === "library")) return true;
      const cartes = Object.values(g.cards).filter((k) => k.zone === "exile" && k.exiledWith === sourceId && !k.isToken && (!effect.filtre || matchesCardInHand(g, k, effect.filtre, caster.id)));
      for (const k of cartes) {
        // Une carte qui n'est pas un permanent reste en exil (307.4).
        if (effect.vers === "battlefield" && /\b(?:Instant|Sorcery)\b/.test(ligneDeTypes(k))) continue;
        const retour = moveCardTo(g, k.instanceId, effect.vers, "top", effect.vers === "battlefield" ? { controllerId: effect.tien ? caster.id : k.ownerId, ...(effect.engagees ? { tapped: true } : {}) } : undefined);
        log(g, null, `${cardName(g, retour)} revient ${effect.vers === "hand" ? "dans la main de son propriétaire" : `sur le champ de bataille sous le contrôle de ${effect.tien ? caster.name : "son propriétaire"}`}.`);
      }
      if (effect.perte && cartes.length > 0) {
        const perdu = -changeLife(g, caster.id, -cartes.length);
        log(g, null, `${caster.name} perd ${perdu} point(s) de vie (${sourceName}).`);
      }
      return true;
    }
    case "attacherMesEquipements": {
      if (self?.zone !== "battlefield") return true;
      for (const id of [...caster.zones.battlefield]) {
        const k = g.cards[id]!;
        if (id !== self.instanceId && k.attachedTo !== self.instanceId && /\bEquipment\b/.test(currentTypeLine(g, k))) attachByEffect(g, k, { kind: "card", card: g.cards[self.instanceId]! });
      }
      return true;
    }
    case "echangerPv": {
      const joueur = effect.qui === "you" ? caster : c.player(effect.qui);
      // 701.12b : si l'échange ne peut pas se faire en entier, il n'a pas lieu.
      if (!joueur || joueur.hasConceded || self?.zone !== "battlefield" || !isCreature(g, self)) return true;
      const stat = creatureStats(g, self)[effect.stat];
      const pv = joueur.life;
      if (stat !== pv && changeLife(g, joueur.id, stat - pv) !== stat - pv) {
        changeLife(g, joueur.id, pv - g.players[joueur.id]!.life);
        log(g, null, `${joueur.name} ne peut pas échanger son total de points de vie.`);
        return true;
      }
      const base = c.g.cards[self.instanceId]!;
      addContinuousEffect(g, { layer: "7b", duration: { type: "forever" }, affected: [base.instanceId], mod: effect.stat === "power" ? { kind: "basePT", power: pv } : { kind: "basePT", toughness: pv } });
      log(g, null, `${joueur.name} passe à ${stat} points de vie et ${cardName(g, self)} a une ${effect.stat === "power" ? "force" : "endurance"} de base de ${pv} (${sourceName}).`);
      return true;
    }
    case "melangerAvecSource": {
      const lui = g.cards[sourceId];
      const ids: CardInstanceId[] = [];
      if (lui?.zone === "battlefield") ids.push(lui.instanceId);
      if (effect.cible !== undefined) {
        const cible = card(effect.cible);
        if (cible?.zone === "battlefield" && cible.instanceId !== sourceId) ids.push(cible.instanceId);
      }
      if (effect.bloc) {
        const lies = new Set([...(g.combat?.blockers[sourceId] ? [g.combat.blockers[sourceId]].flat() : []), ...(effect.bloc === "lesDeux" ? Object.entries(g.combat?.blockers ?? {}).filter(([, a]) => [a].flat().includes(sourceId)).map(([b]) => b) : [])] as string[]);
        for (const id of lies) if (g.cards[id]?.zone === "battlefield") ids.push(id);
      }
      // 400.3 : chacune va dans la bibliothèque de son propriétaire ; ceux-là mélangent, même si leur seule « carte » était un jeton.
      const proprietaires = new Set<PlayerId>(ids.map((id) => g.cards[id]!.ownerId));
      const noms = ids.map((id) => cardName(g, g.cards[id]!));
      for (const id of ids) moveCardTo(g, id, "library", "top");
      for (const p of proprietaires) shuffleLibrary(g, g.players[p]!);
      if (noms.length > 0) log(g, null, `${noms.join(", ")} ${noms.length > 1 ? "sont mélangés dans la bibliothèque de leur propriétaire" : "est mélangé dans la bibliothèque de son propriétaire"} (${sourceName}).`);
      if (effect.pioche && lui) drawCards(g, g.players[lui.ownerId]!, effect.pioche);
      return true;
    }
    case "auraVersHote": {
      const aura = card(effect.aura);
      if (!aura) return true;
      const duCimetiere = aura.zone === "graveyard";
      const hotes = (duCimetiere ? caster.zones.battlefield : g.turnOrder.flatMap((p) => g.players[p]!.zones.battlefield)).filter((id) => {
        const h = g.cards[id]!;
        return isCreature(g, h) && id !== aura.attachedTo && peutEnchanter(g, aura, h, duCimetiere ? caster.id : aura.controllerId);
      });
      const [id] = choisir(c, caster.id, `${sourceName} : à quelle créature attacher ${cardName(g, aura)} ?`, hotes, 1, { conseil: (x) => (g.cards[x]!.controllerId === caster.id ? 50 : 0) + valeur(x) });
      // Pas d'hôte possible : l'Aura reste où elle est (303.4g, 701.3b).
      if (!id) return true;
      const nom = cardName(g, aura);
      const posee = duCimetiere ? moveCardTo(g, aura.instanceId, "battlefield", "top", { controllerId: caster.id }) : aura;
      if (posee.attachedTo !== id) attachByEffect(g, g.cards[posee.instanceId]!, { kind: "card", card: g.cards[id]! });
      log(g, null, `${nom} est attachée à ${cardName(g, g.cards[id]!)} (${sourceName}).`);
      return true;
    }
    case "carteDuDessous": {
      const joueur = effect.joueur === undefined ? caster : c.player(effect.joueur);
      const id = joueur?.zones.library.at(-1);
      if (!joueur || !id) return true;
      const carte = moveCardTo(g, id, "graveyard", "top");
      log(g, null, `${joueur.name} met ${cardName(g, carte)} du dessous de sa bibliothèque dans son cimetière.`);
      if (carte.zone !== "graveyard" || !/\bCreature\b/.test(ligneDeTypes(carte))) return true;
      if (effect.reanimer) {
        const lui = g.cards[sourceId];
        const force = lui?.zone === "battlefield" ? creatureStats(g, lui).power : (lui?.lastKnown?.stats?.power ?? 0);
        const forceCarte = parseInt(g.cardData[carte.cardId]?.faces?.[0]?.power ?? g.cardData[carte.cardId]?.power ?? "0", 10) || 0;
        if (forceCarte > force) return true;
        moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
        log(g, null, `${caster.name} met ${cardName(g, g.cards[id]!)} sur le champ de bataille (${sourceName}).`);
        return true;
      }
      applySpellEffects(g, source, effect.puis, targets, legal);
      return true;
    }
    case "duCimetiereVersBibliotheque": {
      const lui = g.cards[sourceId];
      if (lui?.zone !== "graveyard") return true;
      const proprietaire = g.players[lui.ownerId]!;
      const nom = cardName(g, lui);
      const rangee = moveCardTo(g, sourceId, "library", "top");
      if (rangee.zone !== "library") return true;
      if (effect.melange) shuffleLibrary(g, proprietaire);
      else {
        const biblio = proprietaire.zones.library;
        biblio.splice(biblio.indexOf(rangee.instanceId), 1);
        biblio.splice(Math.min(effect.rang, biblio.length), 0, rangee.instanceId);
      }
      log(g, null, `${nom} est ${effect.melange ? "mélangée dans la bibliothèque" : `mise en ${effect.rang + 1}e position dans la bibliothèque`} de ${proprietaire.name}.`);
      return true;
    }
    case "regarderFaceCachee": {
      const k = card(effect.target);
      if (k?.zone !== "battlefield" || !k.faceDown) return true;
      addRevealed(g, k, [caster.id]);
      log(g, null, `${caster.name} regarde une créature face cachée (${sourceName}).`);
      return true;
    }
    case "carteAuChoixDUnAdversaire": {
      const cartes = caster.zones.graveyard.filter((id) => matchesCardInHand(g, g.cards[id]!, effect.filtre, caster.id));
      const adversaires = opponentsOf(g, caster.id).filter((p) => !p.hasConceded);
      if (cartes.length === 0 || adversaires.length === 0) return true;
      const qui = adversaires.length === 1 ? adversaires[0]!.id : askReplacementChoice(caster.id, `${sourceName} : quel adversaire choisit la carte ?`, adversaires.map((p) => ({ id: p.id, label: p.name })), adversaires[0]!.id);
      const [id] = choisir(c, qui, `${sourceName} : quelle carte ${caster.name} reprend en main ?`, cartes, 1, { conseil: (x) => -valeur(x) });
      if (!id) return true;
      log(g, null, `${g.players[qui]!.name} choisit ${cardName(g, g.cards[id]!)}, qui revient dans la main de ${caster.name}.`);
      moveCardTo(g, id, "hand", "top");
      return true;
    }
    case "perteMainVide": {
      for (const p of opponentsOf(g, caster.id).filter((x) => !x.hasConceded && x.zones.hand.length === 0)) {
        const perdu = -changeLife(g, p.id, -effect.pv);
        if (perdu > 0) log(g, null, `${p.name} perd ${perdu} points de vie (${sourceName}).`);
      }
      return true;
    }
    case "protectionTypeAuChoix": {
      const k = card(effect.target);
      if (k?.zone !== "battlefield") return true;
      const type = askReplacementChoice(caster.id, `${sourceName} : protection contre quel type de carte ?`, SORTES.map(([id, label]) => ({ id, label })), "creatures");
      addContinuousEffect(g, { layer: 6, duration: { type: "endOfTurn" }, affected: [k.instanceId], mod: { kind: "keywords", keywords: [`protection from ${type}`] } });
      log(g, null, `${cardName(g, k)} gagne la protection contre les ${SORTES.find(([id]) => id === type)![1].toLowerCase()} jusqu'à la fin du tour.`);
      return true;
    }
    case "regleDeCeTour": {
      const texte = effect.texte.replace(/\{X\}/g, `{${c.x}}`);
      applySpellEffects(g, source, [{ type: "emblem", text: texte, ceTour: true }], targets, legal);
      return true;
    }
    case "forceDeBaseDevient": {
      if (self?.zone !== "battlefield") return true;
      const force = c.amountOf(effect.valeur);
      addContinuousEffect(g, { layer: "7b", duration: { type: effect.duration === "forever" ? "forever" : "endOfTurn" }, affected: [self.instanceId], mod: { kind: "basePT", power: force } });
      log(g, null, `${cardName(g, self)} a une force de base de ${force}${effect.duration === "forever" ? "" : " jusqu'à la fin du tour"}.`);
      return true;
    }
    case "revelerHasardPuisBonus": {
      const joueur = c.player(effect.joueur);
      if (!joueur || joueur.zones.hand.length === 0) return true;
      const main = [...joueur.zones.hand];
      g.rngState = shuffleInPlace(main, g.rngState);
      const id = main[0]!;
      addRevealed(g, g.cards[id]!, g.turnOrder);
      announceReveal(g, joueur.id, [id]);
      const mv = valeur(id);
      log(g, null, `${joueur.name} révèle ${cardName(g, g.cards[id]!)} au hasard.`);
      if (card(effect.creature)) applySpellEffects(g, source, [{ type: "pumpTarget", target: effect.creature, power: effect.signe * mv, toughness: effect.signe * mv, keywords: [] }], targets, legal);
      return true;
    }
    case "marqueursDeLaSourceVers": {
      const k = card(effect.target);
      const marqueurs = g.cards[sourceId]?.lastKnown?.counters ?? {};
      if (k?.zone !== "battlefield") return true;
      for (const [genre, n] of Object.entries(marqueurs)) if (n > 0) addCounters(g, editCard(g, k.instanceId), genre, n);
      return true;
    }
    default:
      return false;
  }
}
