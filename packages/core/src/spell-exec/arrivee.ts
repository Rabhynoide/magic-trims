import { addContinuousEffect } from "../layers.js";
import { colorsOf, isCreature } from "../combat.js";
import type { Effect } from "../effects-types.js";
import { matchesCardInHand, matchesPermanent } from "../effects-match.js";
import { editCardOf } from "../etat-copie.js";
import { addCounters, addRevealed, applySpellEffects, askOrderByChoice, cardName, changeLife, currentTypeLine, dealDamage, discardCard, drawCards, grantKeywords, log, moveCardTo, opponentsOf, plural, removeCounters, tapCard } from "../reducer.js";
import { withZoneBatch } from "../reducer-effets.js";
import { emitUnattached, shuffleLibrary } from "../reducer-instances.js";
import { counterLabel } from "../counters.js";
import { areTeammates } from "../modes.js";
import { askReplacementChoice } from "../replacement.js";
import { startingLifeOf } from "../statics-conditions.js";
import { DETAINED } from "../text.js";
import type { CardInstance, CardInstanceId, PlayerId, PlayerState } from "../types.js";
import { choisir } from "./chapitres.js";
import { auHasard } from "./defausse.js";
import type { EffectContext } from "./context.js";
import { attachByEffect, enchanter, peutEnchanter } from "./modifications.js";

const valeur = (c: EffectContext, id: CardInstanceId): number => c.g.cardData[c.g.cards[id]!.cardId]?.manaValue ?? 0;
const PERMANENT = /\b(?:Artifact|Battle|Creature|Enchantment|Land|Planeswalker)\b/;
const OUI_NON = [{ id: "yes", label: "Oui" }, { id: "no", label: "Non" }];

/** 508.7 : ce joueur ou ce permanent que la créature attaquante pourrait attaquer ; son contrôleur ne choisit pas, le joueur de l'effet oui. */
function reorienter(c: EffectContext, id: CardInstanceId): void {
  const { g, caster, sourceName } = c;
  const attaquant = g.cards[id];
  if (!g.combat?.attackers[id] || attaquant?.zone !== "battlefield") return;
  const options = opponentsOf(g, attaquant.controllerId).flatMap((p) => [
    { id: p.id, joueur: p.id, label: p.name },
    ...p.zones.battlefield.filter((x) => /\bPlaneswalker\b/.test(currentTypeLine(g, g.cards[x]!))).map((x) => ({ id: x, joueur: p.id, label: `${cardName(g, g.cards[x]!)} (${p.name})` })),
    ...Object.values(g.cards).filter((k) => k.zone === "battlefield" && k.protectorId === p.id && /\bBattle\b/.test(currentTypeLine(g, k))).map((k) => ({ id: k.instanceId, joueur: p.id, label: `${cardName(g, k)} (défendue par ${p.name})` })),
  ]);
  const actuel = g.combat.attackTargets?.[id] ?? g.combat.attackers[id]!;
  if (options.length < 2) return;
  const actuelContreMoi = g.combat.attackers[id] === caster.id;
  const conseil = actuelContreMoi ? (options.find((o) => o.joueur !== caster.id)?.id ?? actuel) : actuel;
  const pris = askReplacementChoice(caster.id, `${sourceName} : qui ${cardName(g, attaquant)} attaque-t-il ?`, options.map(({ id: x, label }) => ({ id: x, label: x === actuel ? `${label} (inchangé)` : label })), conseil);
  if (pris === actuel) return;
  const choix = options.find((o) => o.id === pris)!;
  g.combat.attackers[id] = choix.joueur;
  delete g.combat.attackTargets?.[id];
  if (choix.id !== choix.joueur) (g.combat.attackTargets ??= {})[id] = choix.id;
  log(g, null, `${cardName(g, attaquant)} attaque maintenant ${choix.label} (${sourceName}).`);
}

/** Effets de `lecteurs/arrivee.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyArriveeEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, caster, ability, sourceName, targets, legal, state } = c;
  /** La source, si c'est encore le même objet (400.7). */
  const source0 = ability ? g.cards[ability.sourceId] : c.self;
  const soi = source0?.zone === "battlefield" && (ability?.sourceMoves === undefined || (source0.moves ?? 0) === ability.sourceMoves) ? source0 : undefined;
  const evenement = ability?.eventCardId ? g.cards[ability.eventCardId] : source0;
  const oui = (joueur: PlayerId, question: string, conseil = "yes"): boolean => askReplacementChoice(joueur, `${sourceName} : ${question}`, OUI_NON, conseil) === "yes";
  const ciblees = (debut: number): CardInstanceId[] => targets.slice(debut).flatMap((t, i) => (legal[debut + i] && t?.kind === "card" && g.cards[t.id]?.zone === "battlefield" ? [t.id] : []));
  const joueurCible = (i: number): PlayerState | undefined => {
    const t = targets[i];
    return legal[i] && t?.kind === "player" ? g.players[t.id] : undefined;
  };
  switch (effect.type) {
    case "exileeDansBibliotheque": {
      const t = targets[effect.target];
      const k = legal[effect.target] && t?.kind === "card" ? g.cards[t.id] : undefined;
      if (k?.zone !== "exile") return true;
      const quoi = cardName(g, k);
      const maitre = g.players[k.ownerId]!;
      moveCardTo(g, k.instanceId, "library", "top");
      shuffleLibrary(g, maitre);
      log(g, null, `${maitre.name} mélange ${quoi} dans sa bibliothèque (${sourceName}).`);
      return true;
    }
    case "peuventSubir": {
      state.paid = state.optionalDone = false;
      const premier = opponentsOf(g, caster.id).find((p) => oui(p.id, `subir ${plural(effect.blessures, "blessure")} ? (le permanent est alors sacrifié)`, p.life > 2 * effect.blessures ? "yes" : "no"));
      if (premier) state.dealt += dealDamage(g, sourceName, { kind: "player", id: premier.id }, effect.blessures, c.damageFrom);
      if (!premier) log(g, null, `Aucun adversaire n'accepte les blessures (${sourceName}).`);
      state.paid = state.optionalDone = !!premier;
      return true;
    }
    case "mettreDeLaMain": {
      const joueurs = c.whoOf(effect.who).filter((p) => !effect.sansToi || p.id !== caster.id);
      const choix = joueurs.map((p) => {
        const cartes = p.zones.hand.filter((id) => PERMANENT.test(currentTypeLine(g, g.cards[id]!)) && matchesCardInHand(g, g.cards[id]!, effect.filtre, p.id));
        return { p, ids: choisir(c, p.id, `${sourceName} : quelle carte de ta main mettre sur le champ de bataille ?`, cartes, effect.tous ? cartes.length : 1, { min: 0, secret: true, conseil: (id) => valeur(c, id) }) };
      });
      withZoneBatch(g, () => {
        for (const { p, ids } of choix)
          for (const id of ids) {
            const k = moveCardTo(g, id, "battlefield", "top", { controllerId: p.id });
            if (k.zone === "battlefield") log(g, null, `${p.name} met ${cardName(g, k)} sur le champ de bataille (${sourceName}).`);
          }
      });
      return true;
    }
    case "attacherDepuis": {
      if (!soi) return true;
      const cartes = effect.zones.flatMap((z) => caster.zones[z]).filter((id) => {
        const k = g.cards[id]!;
        const ligne = currentTypeLine(g, k);
        if (effect.sousTypes.includes("Aura") && /\bAura\b/.test(ligne)) return peutEnchanter(g, k, soi, caster.id);
        return effect.sousTypes.includes("Equipment") && /\bEquipment\b/.test(ligne);
      });
      const [id] = choisir(c, caster.id, `${sourceName} : quelle carte mettre sur le champ de bataille, attachée à ${cardName(g, soi)} ?`, cartes, 1, { min: 0, secret: true, conseil: (x) => valeur(c, x) });
      if (!id) return true;
      const k = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      if (k.zone !== "battlefield") return true;
      log(g, null, `${caster.name} met ${cardName(g, k)} sur le champ de bataille (${sourceName}).`);
      if (/\bAura\b/.test(currentTypeLine(g, k))) enchanter(g, k, g.cards[soi.instanceId]!);
      else attachByEffect(g, k, { kind: "card", card: g.cards[soi.instanceId]! });
      return true;
    }
    case "examinerMain": {
      const p = joueurCible(effect.target);
      if (!p) return true;
      log(g, null, `${caster.name} regarde la main de ${p.name} (${sourceName}).`);
      for (const id of p.zones.hand) addRevealed(g, g.cards[id]!, [caster.id]);
      // 610.3b : la source déjà partie, rien n'est exilé.
      if (effect.devenir === "tantQue" && !soi) return true;
      const cartes = p.zones.hand.filter((id) => !effect.nonTerrain || !/\bLand\b/.test(currentTypeLine(g, g.cards[id]!)));
      const [id] = choisir(c, caster.id, `${sourceName} : quelle carte de la main de ${p.name} ?`, cartes, 1, { min: 0, secret: true, conseil: (x) => valeur(c, x) });
      if (!id) return true;
      const nom = cardName(g, g.cards[id]!);
      addRevealed(g, g.cards[id]!, g.turnOrder);
      if (effect.devenir === "defausse") {
        discardCard(g, id);
        log(g, null, `${p.name} défausse ${nom}.`);
      } else if (effect.devenir === "dessous") {
        moveCardTo(g, id, "library", "bottom");
        log(g, null, `${p.name} révèle ${nom} et la met au-dessous de sa bibliothèque (${sourceName}).`);
      } else {
        const k = moveCardTo(g, id, "exile", "top");
        if (k.zone === "exile" && ability) {
          const e = editCardOf(g, k);
          e.exiledWith = ability.sourceId;
          if (effect.devenir === "tantQue") {
            e.exiledUntilLeaves = ability.sourceId;
            e.exiledUntilLeavesFrom = "hand";
          }
        }
        log(g, null, `${nom} est exilé(e) de la main de ${p.name} (${sourceName}).`);
      }
      if (effect.pioche) drawCards(g, p, 1);
      return true;
    }
    case "exilerZone": {
      const joueurs = c.whoOf(effect.who);
      const lots = joueurs.map((p) => ({ p, ids: p.zones[effect.zone].slice(0, effect.garder !== undefined ? Math.max(0, p.zones[effect.zone].length - effect.garder) : undefined).filter((id) => id !== source0?.instanceId) }));
      withZoneBatch(g, () => {
        for (const { p, ids } of lots) {
          for (const id of ids) {
            if (g.cards[id]?.zone !== effect.zone) continue;
            const k = moveCardTo(g, id, "exile", "top", effect.cachee ? { faceDown: true } : {});
            if (k.zone !== "exile" || k.isToken) continue;
            state.exiledThisWay.push(k.instanceId);
            if (ability) editCardOf(g, k).exiledWith = ability.sourceId;
          }
          const quoi = effect.zone === "hand" ? "de sa main" : effect.zone === "library" ? "de sa bibliothèque" : "qu'il contrôle";
          log(g, null, `${p.name} exile ${plural(ids.length, effect.zone === "battlefield" ? "permanent" : "carte")} ${quoi}${effect.cachee ? " face cachée" : ""} (${sourceName}).`);
        }
      });
      if (effect.pioche) for (const { p, ids } of lots) drawCards(g, p, ids.length);
      return true;
    }
    case "vieMoitieDeDepart": {
      const p = joueurCible(effect.target);
      if (!p || p.hasConceded) return true;
      const vie = Math.floor(startingLifeOf(g, p.id) / 2);
      changeLife(g, p.id, vie - p.life);
      log(g, null, `Le total de vie de ${p.name} devient ${g.players[p.id]!.life} (${sourceName}).`);
      return true;
    }
    case "reorienterAttaque":
      for (const id of effect.debut === undefined ? Object.keys(g.combat?.attackers ?? {}) : ciblees(effect.debut)) reorienter(c, id);
      return true;
    case "attaquentCeJoueur": {
      const p = joueurCible(effect.joueur);
      if (!p || p.hasConceded || !g.combat) return true;
      for (const id of ciblees(effect.debut)) {
        if (!g.combat.attackers[id] || g.cards[id]!.controllerId === p.id || areTeammates(g, g.cards[id]!.controllerId, p.id)) continue;
        g.combat.attackers[id] = p.id;
        delete g.combat.attackTargets?.[id];
        log(g, null, `${cardName(g, g.cards[id]!)} attaque maintenant ${p.name} (${sourceName}).`);
      }
      return true;
    }
    case "detenirTous": {
      const touches = c.allMatching(effect.filtre);
      for (const k of touches) grantKeywords(g, k, [DETAINED], caster.id);
      if (touches.length > 0) log(g, null, `${caster.name} détient ${touches.map((k) => cardName(g, k)).join(", ")} jusqu'à son prochain tour.`);
      return true;
    }
    case "marqueursConvoqueurs":
      for (const id of new Set((source0?.convokedBy ?? []).flatMap((k) => (k.id ? [k.id] : [])))) {
        const k = g.cards[id];
        if (k?.zone === "battlefield" && isCreature(g, k)) addCounters(g, k, effect.kind, 1);
      }
      return true;
    case "devientAuraManifeste": {
      if (!soi) return true;
      addContinuousEffect(g, { layer: 4, duration: { type: "forever" }, affected: [soi.instanceId], mod: { kind: "addSubtypes", subtypes: ["Aura"] } });
      const avant = new Set(caster.zones.battlefield);
      applySpellEffects(g, source, [{ type: "manifest", who: "you" }], [], []);
      const manifeste = g.players[caster.id]!.zones.battlefield.find((id) => !avant.has(id));
      // Rien à manifester, ou une créature qu'elle ne peut pas enchanter : l'Aura va au cimetière (704.5m).
      if (manifeste) attachByEffect(g, g.cards[soi.instanceId]!, { kind: "card", card: g.cards[manifeste]! });
      return true;
    }
    case "attacherTousLesEquipements":
      if (soi) for (const k of c.allMatching({ types: [], notTypes: [], subtype: "Equipment" })) attachByEffect(g, g.cards[k.instanceId]!, { kind: "card", card: g.cards[soi.instanceId]! });
      return true;
    case "detacherHote": {
      const hote = soi?.attachedTo ? g.cards[soi.attachedTo] : undefined;
      if (hote?.zone !== "battlefield" || !hote.attachedTo) return true;
      const k = editCardOf(g, hote);
      const avant = k.attachedTo;
      delete k.attachedTo;
      emitUnattached(g, k, avant);
      log(g, null, `${cardName(g, k)} est détaché(e) (${sourceName}).`);
      return true;
    }
    case "detruireMemeCouleur": {
      if (!evenement) return true;
      const couleurs = evenement.zone === "battlefield" ? colorsOf(g, evenement) : (evenement.lastKnown?.colors ?? []);
      const ids = c.allMatching({ types: ["creature"], notTypes: [] }).filter((k) => k.instanceId !== evenement.instanceId && colorsOf(g, k).some((x) => couleurs.includes(x))).map((k) => k.instanceId);
      if (ids.length > 0) applySpellEffects(g, source, [{ type: "destroyAll", filter: { types: ["creature"], notTypes: [], ids }, noRegen: true }], [], []);
      return true;
    }
    case "engagerChezSonControleur": {
      const joueur = evenement?.zone === "battlefield" ? evenement.controllerId : (evenement?.lastKnown?.controllerId ?? ability?.eventPlayerId);
      if (!joueur) return true;
      const siens = g.players[joueur]!.zones.battlefield.map((id) => g.cards[id]!).filter((k) => !k.tapped && matchesPermanent(g, k, effect.filtre, joueur));
      for (const k of siens) tapCard(g, k);
      if (siens.length > 0) log(g, null, `${plural(siens.length, "permanent")} de ${g.players[joueur]!.name} ${siens.length > 1 ? "sont engagés" : "est engagé"} (${sourceName}).`);
      return true;
    }
    case "peutEngagerLeSien": {
      state.paid = state.optionalDone = false;
      if (evenement?.zone !== "battlefield" || evenement.tapped || g.players[evenement.controllerId]!.hasConceded) return true;
      if (!oui(evenement.controllerId, `engager ${cardName(g, evenement)} ?`)) return true;
      tapCard(g, evenement);
      log(g, null, `${g.players[evenement.controllerId]!.name} engage ${cardName(g, evenement)} (${sourceName}).`);
      state.paid = state.optionalDone = true;
      return true;
    }
    case "rangerDessus": {
      const p = effect.target === undefined ? caster : joueurCible(effect.target);
      let dessus = p?.zones.library.slice(0, effect.nombre) ?? [];
      if (!p || dessus.length === 0) return true;
      for (const id of dessus) addRevealed(g, g.cards[id]!, [caster.id]);
      if (effect.ouDessous) {
        const dessous = choisir(c, caster.id, `${sourceName} : quelles cartes mettre au-dessous de la bibliothèque de ${p.name} ?`, dessus, dessus.length, { min: 0, secret: true, conseil: (x) => (p.id === caster.id ? -1 : 1) * valeur(c, x) });
        const biblio = g.players[p.id]!.zones.library;
        const reste = biblio.filter((x) => !dessous.includes(x));
        biblio.splice(0, biblio.length, ...reste, ...(dessous.length > 1 ? askOrderByChoice(g, caster.id, dessous, `${sourceName} : dessous de la bibliothèque de ${p.name}`) : dessous));
        dessus = dessus.filter((x) => !dessous.includes(x));
      }
      const ordre = askOrderByChoice(g, caster.id, dessus, `${sourceName} : bibliothèque de ${p.name}`);
      const lib = g.players[p.id]!.zones.library;
      lib.splice(0, dessus.length, ...ordre);
      log(g, null, `${caster.name} regarde ${plural(dessus.length, "carte")} du dessus de la bibliothèque de ${p.name} et les remet dans l'ordre de son choix.`);
      return true;
    }
    case "adversaireExileUnDesTiens": {
      const adversaires = opponentsOf(g, caster.id);
      const siens = caster.zones.battlefield.filter((id) => id !== source0?.instanceId);
      if (adversaires.length === 0 || siens.length === 0) return true;
      const qui = adversaires.length === 1 ? adversaires[0]!.id : askReplacementChoice(caster.id, `${sourceName} : quel adversaire choisit ?`, adversaires.map((p) => ({ id: p.id, label: p.name })), adversaires[0]!.id);
      const [id] = choisir(c, qui, `${sourceName} : quel permanent de ${caster.name} exiler ?`, siens, 1, { conseil: (x) => valeur(c, x) });
      if (!id) return true;
      const nom = cardName(g, g.cards[id]!);
      const k = moveCardTo(g, id, "exile", "top");
      if (k.zone === "exile" && ability) editCardOf(g, k).exiledWith = ability.sourceId;
      log(g, null, `${g.players[qui]!.name} exile ${nom} (${sourceName}).`);
      return true;
    }
    case "chacunChoisitLeSien": {
      const contre = !!effect.detruire;
      const choisis = c.whoOf(effect.who).flatMap((p) => choisir(c, p.id, `${sourceName} : quel permanent choisir ?`, effect.parmi ? c.allMatching(effect.filtre).map((k) => k.instanceId) : p.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.filtre, p.id)), 1, { conseil: (id) => (contre ? -1 : 1) * valeur(c, id) * (effect.parmi && g.cards[id]!.controllerId === p.id ? -1 : 1) }));
      if (effect.marqueur) for (const id of choisis) addCounters(g, g.cards[id]!, effect.marqueur, 1);
      if (effect.detruire && choisis.length > 0) applySpellEffects(g, source, [{ type: "destroyAll", filter: { types: [], notTypes: [], ids: choisis } }], [], []);
      return true;
    }
    case "rassemblerMarqueurs": {
      if (!soi) return true;
      let total = 0;
      for (const k of c.allMatching(effect.filtre)) {
        const n = k.counters["+1/+1"] ?? 0;
        if (n <= 0 || (k.instanceId === soi.instanceId && !effect.retire)) continue;
        const pris = effect.tous ? n : Number(askReplacementChoice(caster.id, `${sourceName} : combien de marqueurs +1/+1 prendre à ${cardName(g, k)} ?`, Array.from({ length: n + 1 }, (_, i) => ({ id: String(i), label: String(i) })), String(effect.retire ? n : k.controllerId === caster.id ? 0 : n)));
        if (pris > 0) total += removeCounters(g, g.cards[k.instanceId]!, "+1/+1", pris);
      }
      state.paid = state.optionalDone = total > 0;
      if (total > 0) addCounters(g, g.cards[soi.instanceId]!, "+1/+1", total * (effect.fois ?? 1));
      return true;
    }
    case "duCimetiere": {
      let cartes = caster.zones.graveyard.filter((id) => matchesCardInHand(g, g.cards[id]!, effect.filtre, caster.id));
      if (effect.plusForte) {
        const force = (id: CardInstanceId): number => parseInt(g.cardData[g.cards[id]!.cardId]?.power ?? "0", 10) || 0;
        const max = Math.max(...cartes.map(force));
        cartes = cartes.filter((id) => force(id) === max);
      }
      const [id] = choisir(c, caster.id, `${sourceName} : quelle carte de ton cimetière ${effect.vers === "dessus" ? "mettre sur ta bibliothèque" : "renvoyer dans ta main"} ?`, cartes, 1, { ...(effect.facultatif ? { min: 0 } : {}), conseil: (x) => valeur(c, x) });
      if (!id) return true;
      const nom = cardName(g, g.cards[id]!);
      moveCardTo(g, id, effect.vers === "dessus" ? "library" : "hand", "top");
      log(g, null, `${caster.name} met ${nom} ${effect.vers === "dessus" ? "sur le dessus de sa bibliothèque" : "dans sa main"} (${sourceName}).`);
      return true;
    }
    case "unDesTiensDessus": {
      const siens = caster.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.filtre, caster.id));
      const [id] = choisir(c, caster.id, `${sourceName} : quel permanent mettre au-dessus de la bibliothèque de son propriétaire ?`, siens, 1, { conseil: (x) => -valeur(c, x) });
      if (!id) return true;
      const nom = cardName(g, g.cards[id]!);
      moveCardTo(g, id, "library", "top");
      log(g, null, `${nom} va sur le dessus de la bibliothèque de son propriétaire (${sourceName}).`);
      return true;
    }
    case "terrainsEtPioches":
      for (;;) {
        const main = g.players[caster.id]!.zones.hand.filter((id) => /\bLand\b/.test(currentTypeLine(g, g.cards[id]!)));
        const [id] = choisir(c, caster.id, `${sourceName} : quel terrain mettre sur le champ de bataille engagé ?`, main, 1, { min: 0, secret: true });
        if (!id) return true;
        const k = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id, tapped: true });
        log(g, null, `${caster.name} met ${cardName(g, k)} sur le champ de bataille engagé (${sourceName}).`);
        drawCards(g, g.players[caster.id]!, 1);
      }
    case "marqueurParGenre": {
      const genres = new Set(caster.zones.battlefield.flatMap((id) => Object.entries(g.cards[id]!.counters).filter(([, n]) => n > 0).map(([k]) => k)));
      for (const genre of genres) {
        if (!soi) return true;
        const options = [...new Set(["+1/+1", genre])].map((k) => ({ id: k, label: `Un marqueur ${counterLabel(k)}` }));
        const pris = askReplacementChoice(caster.id, `${sourceName} : quel marqueur mettre (genre ${counterLabel(genre)}) ?`, [...options, { id: "non", label: "Aucun" }], "+1/+1");
        if (pris !== "non") addCounters(g, g.cards[soi.instanceId]!, pris, 1);
      }
      return true;
    }
    case "memesMarqueurs": {
      const siens = soi?.counters ?? source0?.lastKnown?.counters ?? {};
      if (evenement?.zone !== "battlefield") return true;
      for (const [k, n] of Object.entries(siens)) if (n > 0) addCounters(g, g.cards[evenement.instanceId]!, k, n);
      return true;
    }
    case "faceCacheeCibles":
      for (const id of ciblees(0)) applySpellEffects(g, source, [{ type: "turnFaceDown", target: 0, as: { types: ["Creature"], subtypes: [effect.sousType], power: 2, toughness: 2 } }], [{ kind: "card", id }], [true]);
      return true;
    case "attacherEvenementAuJeton": {
      const jeton = state.lastObjects.map((id) => g.cards[id]).find((k): k is CardInstance => k?.zone === "battlefield" && !!k.isToken);
      if (!jeton || evenement?.zone !== "battlefield" || !/\bAura\b/.test(currentTypeLine(g, evenement))) return true;
      if (!peutEnchanter(g, evenement, jeton, evenement.controllerId) || !oui(caster.id, `attacher ${cardName(g, evenement)} au jeton ?`, "no")) return true;
      attachByEffect(g, evenement, { kind: "card", card: jeton });
      return true;
    }
    case "revelerAuHasardEtPerdre": {
      const p = joueurCible(effect.target);
      if (!p || p.zones.hand.length === 0) return true;
      const [id] = auHasard(c, p.zones.hand, 1);
      if (!id) return true;
      addRevealed(g, g.cards[id]!, g.turnOrder);
      const mv = valeur(c, id);
      log(g, null, `${p.name} révèle ${cardName(g, g.cards[id]!)} au hasard et perd ${plural(mv, "point")} de vie (${sourceName}).`);
      if (mv > 0) changeLife(g, p.id, -mv);
      return true;
    }
    default:
      return false;
  }
}
