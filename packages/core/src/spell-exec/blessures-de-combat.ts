import { isCreature } from "../combat.js";
import type { Effect } from "../effects-types.js";
import { matchesCardInHand, matchesPermanent } from "../effects-match.js";
import { editCard } from "../etat-copie.js";
import { addCounters, addRevealed, applySpellEffects, cardName, changeLife, creatureDamage, discardCards, drawCards, log, moveCardTo, opponentsOf, sacrificePermanent, tapCard, transformPermanent, turnFaceUpByEffect } from "../reducer.js";
import { askReplacementChoice } from "../replacement.js";
import { shuffleInPlace } from "../rng.js";
import { nomsProposes } from "../statics-noms.js";
import type { CardInstance, CardInstanceId } from "../types.js";
import { nomParDefaut } from "../reducer-zones.js";
import { withZoneBatch } from "../reducer-effets.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";
import { resolvingStack } from "./lancer-jouer.js";
import { attachByEffect, peutEnchanter } from "./modifications.js";

/** Effets de `lecteurs/blessures-de-combat.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyBlessuresDeCombatEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, caster, ability, sourceName, targets, legal, card, self, state } = c;
  const valeur = (id: CardInstanceId): number => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
  /** La créature qui a blessé, si elle est encore sur le champ de bataille. */
  const blesseuse = (): CardInstance | undefined => {
    const k = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
    return k?.zone === "battlefield" ? k : undefined;
  };
  const ouiNon = (joueur: string, question: string, oui: string, non: string, conseil: "yes" | "no" = "yes"): boolean =>
    askReplacementChoice(joueur, question, [{ id: "yes", label: oui }, { id: "no", label: non }], conseil) === "yes";
  switch (effect.type) {
    case "sacrifierLesAutres": {
      const autres = caster.zones.battlefield.filter((id) => id !== self?.instanceId);
      withZoneBatch(g, () => {
        for (const id of autres) {
          const k = g.cards[id];
          if (k?.zone !== "battlefield") continue;
          const nom = cardName(g, k);
          if (sacrificePermanent(g, k)) log(g, null, `${caster.name} sacrifie ${nom}.`);
        }
      });
      return true;
    }
    case "perdSiExilees": {
      for (const p of c.whoOf(effect.who)) {
        const n = Object.values(g.cards).filter((k) => k.zone === "exile" && k.ownerId === p.id && !k.isToken && (k.counters[effect.marqueur] ?? 0) > 0).length;
        if (n >= effect.nombre) applySpellEffects(g, source, [{ type: "loseGame", who: effect.who }], targets, legal);
      }
      return true;
    }
    case "engagerLesSiens": {
      for (const p of c.whoOf(effect.who)) {
        const siens = p.zones.battlefield.filter((id) => !g.cards[id]!.tapped && matchesPermanent(g, g.cards[id]!, effect.filtre, p.id));
        for (const id of siens) tapCard(g, g.cards[id]!);
        if (siens.length > 0) log(g, null, `${siens.map((id) => cardName(g, g.cards[id]!)).join(", ")} ${siens.length > 1 ? "s'engagent" : "s'engage"} (${sourceName}).`);
      }
      return true;
    }
    case "nommerPuisReveler": {
      const noms = nomsProposes(g, "tous", caster.id);
      const conseil = nomParDefaut(g, caster.id);
      const nom = noms.length > 0 ? askReplacementChoice(caster.id, `${sourceName} : choisis un nom de carte`, noms.map((n) => ({ id: n, label: n })), noms.includes(conseil) ? conseil : noms[0]!) : "";
      log(g, null, `${caster.name} nomme « ${nom} » (${sourceName}).`);
      let trouve = false;
      for (const p of c.whoOf(effect.who)) {
        for (const id of p.zones.hand) {
          addRevealed(g, g.cards[id]!, g.turnOrder);
          const d = g.cardData[g.cards[id]!.cardId];
          if (nom && [d?.name, ...(d?.faces ?? []).map((f) => f.name)].includes(nom)) trouve = true;
        }
        log(g, null, `${p.name} révèle sa main : ${p.zones.hand.map((id) => cardName(g, g.cards[id]!)).join(", ") || "aucune carte"}.`);
      }
      if (trouve) applySpellEffects(g, source, effect.puis, targets, legal);
      return true;
    }
    case "rendreUneDuLot": {
      const lot = (ability?.batch ?? []).filter((id) => g.cards[id]?.zone === "battlefield");
      const [id] = choisir(c, caster.id, `${sourceName} : quelle créature renvoyer dans la main de son propriétaire ?`, lot, 1, { min: 0, conseil: (x) => -valeur(x) });
      if (!id) return true;
      const nom = cardName(g, g.cards[id]!);
      moveCardTo(g, id, "hand", "top");
      log(g, null, `${nom} retourne dans la main de son propriétaire.`);
      if (effect.puis.length > 0) applySpellEffects(g, source, effect.puis, targets, legal);
      return true;
    }
    case "creatureInflige": {
      const de = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      const n = ability?.eventAmount ?? 0;
      if (!de || n <= 0) return true;
      const adversaires = opponentsOf(g, caster.id).filter((p) => !p.hasConceded && p.id !== ability?.eventPlayerId);
      const ids = effect.a === "autresAdversaires" ? adversaires.map((p) => p.id) : (self?.chosenPlayers ?? []);
      for (const id of ids) if (g.players[id] && !g.players[id]!.hasConceded) creatureDamage(g, de, { kind: "player", id }, n);
      return true;
    }
    case "pileManifestee": {
      // La pile est mélangée face cachée : le joueur ne sait pas quelle carte est laquelle (701.40e : manifestées une à une, dans l'ordre de la pile).
      const pile = [...(self?.zone === "battlefield" && !self.isToken ? [self.instanceId] : []), ...caster.zones.library.slice(0, 1)];
      if (self?.zone === "battlefield") moveCardTo(g, self.instanceId, "exile", "top", { faceDown: true });
      for (const id of pile) if (g.cards[id] && g.cards[id]!.zone !== "exile") moveCardTo(g, id, "exile", "top", { faceDown: true });
      const enExil = pile.filter((id) => g.cards[id]?.zone === "exile");
      g.rngState = shuffleInPlace(enExil, g.rngState);
      for (const id of enExil) {
        const k = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id, faceDown: true });
        k.revealedTo = [caster.id];
        k.manifested = "manifest";
      }
      log(g, null, `${caster.name} mélange ${enExil.length} cartes face cachée et les manifeste (${sourceName}).`);
      return true;
    }
    case "commeNonBloquees": {
      if (effect.de === "source" && self?.zone !== "battlefield") return true;
      (g.commeNonBloquees ??= []).push({ turn: g.turn.number, ...(effect.de === "source" ? { carte: self!.instanceId } : { joueur: caster.id }) });
      log(g, null, `${effect.de === "source" ? cardName(g, self!) : `Les créatures de ${caster.name}`} ${effect.de === "source" ? "peut" : "peuvent"} infliger ses blessures de combat ce tour comme sans blocage.`.replace("peuvent infliger ses", "peuvent infliger leurs"));
      return true;
    }
    case "retournerOuMarqueur": {
      const k = blesseuse();
      if (!k) return true;
      const retourner = !!k.faceDown && ouiNon(caster.id, `${sourceName} : ${cardName(g, k)}`, "La retourner face visible", "Mettre un marqueur +1/+1");
      if (retourner) turnFaceUpByEffect(g, editCard(g, k.instanceId));
      else if (addCounters(g, editCard(g, k.instanceId), "+1/+1", 1) > 0) log(g, null, `${cardName(g, g.cards[k.instanceId]!)} reçoit un marqueur +1/+1.`);
      return true;
    }
    case "exilerTantQueDoublon": {
      for (const p of c.whoOf(effect.who)) {
        for (;;) {
          const ids = p.zones.library.slice(0, effect.nombre);
          if (ids.length === 0) break;
          // Deux cartes du même nom (201.2a) parmi celles-là : la même instruction recommence.
          const noms = ids.map((id) => g.cardData[g.cards[id]!.cardId]?.name ?? id);
          for (const id of ids) {
            moveCardTo(g, id, "exile", "top");
            state.exiledThisWay.push(id);
          }
          log(g, null, `${p.name} exile ${noms.join(", ")} du dessus de sa bibliothèque.`);
          if (new Set(noms).size === noms.length) break;
        }
      }
      return true;
    }
    case "provoquePourToujours": {
      for (const id of c.objetsAvant([1])) {
        const k = g.cards[id];
        if (k?.zone !== "battlefield") continue;
        editCard(g, id).goadedForever = [...new Set([...(k.goadedForever ?? []), caster.id])];
        log(g, null, `${cardName(g, g.cards[id]!)} est provoqué(e) par ${caster.name} pour le reste de la partie.`);
      }
      return true;
    }
    case "autreChoisitDansTonCimetiere": {
      const [joueur] = c.whoOf(effect.who);
      if (!joueur) return true;
      const cartes = caster.zones.graveyard.filter((id) => matchesCardInHand(g, g.cards[id]!, { types: [], notTypes: ["instant", "sorcery"] }, caster.id));
      const [id] = choisir(c, joueur.id, `${sourceName} : quelle carte de permanent ${caster.name} met sur le champ de bataille ?`, cartes, 1, { conseil: (x) => -valeur(x) });
      if (!id) return true;
      const nom = cardName(g, g.cards[id]!);
      moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      log(g, null, `${joueur.name} choisit ${nom} : ${caster.name} la met sur le champ de bataille.`);
      return true;
    }
    case "transformerEtAttacher": {
      if (self?.zone !== "battlefield" || !transformPermanent(g, self)) return true;
      const hote = card(effect.target);
      if (hote) attachByEffect(g, g.cards[self.instanceId]!, { kind: "card", card: hote });
      return true;
    }
    case "paientLesEmprunts": {
      const vivants = g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded);
      const dus = new Map(vivants.map((p) => [p.id, p.zones.battlefield.filter((id) => g.cards[id]!.ownerId !== p.id).length]));
      // 101.4 : chacun choisit ses cartes, dans l'ordre du tour, puis toutes sont défaussées en même temps.
      for (const p of vivants) if (dus.get(p.id)! > 0) changeLife(g, p.id, -dus.get(p.id)!);
      const jetees = vivants.flatMap((p) => choisir(c, p.id, `${sourceName} : quelle carte défausser ?`, [...p.zones.hand], dus.get(p.id)!, { secret: true, conseil: (x) => -valeur(x) }));
      if (jetees.length > 0) discardCards(g, jetees);
      for (const p of vivants) if (dus.get(p.id)! > 0) log(g, null, `${p.name} : ${dus.get(p.id)!} permanent(s) emprunté(s), autant de points de vie perdus et de cartes défaussées (${sourceName}).`);
      return true;
    }
    case "souffleDeFureur": {
      const hote = self?.attachedTo ? g.cards[self.attachedTo] : undefined;
      if (hote?.zone !== "battlefield" || hote.controllerId !== caster.id || self?.zone !== "battlefield") return true;
      const nom = cardName(g, hote);
      // 704.3 : les actions basées sur l'état attendent la fin de la résolution ; détachée d'abord, l'Aura reste là pour changer d'hôte.
      editCard(g, self.instanceId).attachedTo = undefined;
      if (!sacrificePermanent(g, hote)) {
        editCard(g, self.instanceId).attachedTo = hote.instanceId;
        return true;
      }
      log(g, null, `${caster.name} sacrifie ${nom}.`);
      const [id] = choisir(c, caster.id, `${sourceName} : à quelle créature l'attacher ?`, caster.zones.battlefield.filter((x) => isCreature(g, g.cards[x]!) && peutEnchanter(g, g.cards[self.instanceId]!, g.cards[x]!, caster.id)), 1, { conseil: valeur });
      if (id && attachByEffect(g, g.cards[self.instanceId]!, { kind: "card", card: g.cards[id]! })) applySpellEffects(g, source, effect.puis, targets, legal);
      return true;
    }
    case "piocheContreTreve": {
      for (const p of c.whoOf(effect.who)) {
        if (!ouiNon(p.id, `${sourceName} : piocher une carte ? À ton prochain tour, tu ne pourras pas attaquer ${caster.name} ni ses permanents.`, "Piocher", "Ne pas piocher")) continue;
        drawCards(g, p, 1);
        (g.attackBans ??= []).push({ attacker: p.id, protectedId: caster.id, source: sourceName, sonProchainTour: { cree: g.turn.number } });
        log(g, null, `${p.name} pioche une carte et ne pourra pas attaquer ${caster.name} pendant son prochain tour (${sourceName}).`);
      }
      return true;
    }
    case "exilerDeSaMainCachee": {
      for (const p of c.whoOf(effect.who)) {
        const [id] = choisir(c, p.id, `${sourceName} : quelle carte de ta main exiler face cachée ?`, [...p.zones.hand], 1, { secret: true, conseil: (x) => -valeur(x) });
        if (!id) continue;
        const k = moveCardTo(g, id, "exile", "top", { faceDown: true });
        k.exiledWith = ability?.sourceId ?? source.instanceId;
        k.revealedTo = [caster.id];
        state.exiledThisWay.push(id);
        log(g, null, `${p.name} exile une carte de sa main face cachée (${sourceName}).`);
      }
      return true;
    }
    case "devinerValeur": {
      const [devin] = c.whoOf(effect.who);
      const [id] = choisir(c, caster.id, `${sourceName} : choisis une carte de ta main`, [...caster.zones.hand], 1, { secret: true, conseil: valeur });
      if (!id || !devin) return true;
      const pari = askReplacementChoice(devin.id, `${sourceName} : la valeur de mana de la carte choisie par ${caster.name} est-elle supérieure à ${effect.valeur} ?`, [{ id: "plus", label: `Supérieure à ${effect.valeur}` }, { id: "moins", label: `Pas supérieure à ${effect.valeur}` }], "plus");
      log(g, null, `${devin.name} parie que la valeur de mana de la carte choisie ${pari === "plus" ? "est" : "n'est pas"} supérieure à ${effect.valeur}.`);
      if ((pari === "plus") === valeur(id) > effect.valeur) {
        log(g, null, `${devin.name} a deviné juste.`);
        return true;
      }
      const d = g.cardData[g.cards[id]!.cardId];
      if (/\bLand\b/.test(d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "")) return true;
      editCard(g, id).castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, fromHand: true, reason: sourceName, caster: caster.id };
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: id, playerId: caster.id, declined: "stay" };
      log(g, null, `${devin.name} s'est trompé(e) : ${caster.name} peut lancer la carte choisie sans payer son coût de mana (${sourceName}).`);
      return true;
    }
    case "cascadeDepuisLaMain":
      caster.cascadeDeLaMain = g.turn.number;
      log(g, null, `Les sorts que ${caster.name} lance de sa main ce tour ont la cascade (${sourceName}).`);
      return true;
    case "reanimerMeuleesDeChacun": {
      for (const p of opponentsOf(g, caster.id).filter((x) => !x.hasConceded)) {
        const cartes = p.zones.graveyard.filter((id) => {
          const cause = g.cards[id]!.graveyardCause;
          return cause?.turn === g.turn.number && (cause.kind === "library" || cause.kind === "mill") && matchesCardInHand(g, g.cards[id]!, effect.filtre, caster.id);
        });
        const [id] = choisir(c, caster.id, `${sourceName} : quelle créature du cimetière de ${p.name} ?`, cartes, 1, { conseil: valeur });
        if (!id) continue;
        const nom = cardName(g, g.cards[id]!);
        moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
        log(g, null, `${caster.name} met ${nom} sur le champ de bataille sous son contrôle.`);
      }
      return true;
    }
    default:
      return false;
  }
}
