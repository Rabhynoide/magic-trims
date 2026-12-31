import { creatureStats } from "../combat.js";
import type { Effect } from "../effects-types.js";
import { matchesCardInHand } from "../effects-match.js";
import { editCard, editCardOf } from "../etat-copie.js";
import { addContinuousEffect, ligneHorsChamp } from "../layers.js";
import { addCounters, applySpellEffects, cardName, emitAttache, log, moveCardTo, opponentsOf } from "../reducer.js";
import { shuffleLibrary } from "../reducer-instances.js";
import { shuffleInPlace } from "../rng.js";
import { capacitesIncontrables, cardTypeLine, typeLineHasCreatureType } from "../statics.js";
import type { CardInstance, CardInstanceId, PlayerId } from "../types.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";
import { resolvingStack } from "./lancer-jouer.js";
import { enchanter, peutEnchanter } from "./modifications.js";

/** Effets de `lecteurs/morts.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyMortsEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, caster, ability, sourceName, targets, legal, card, eventPlayer } = c;
  const sourceId = ability?.sourceId ?? source.instanceId;
  const donnees = (k: CardInstance) => g.cardData[k.cardId];
  const valeur = (id: CardInstanceId): number => donnees(g.cards[id]!)?.manaValue ?? 0;
  /** La carte de l'événement, si elle est restée là où l'événement l'a mise (400.7). */
  const partie = (): CardInstance | undefined => {
    const k = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
    return k && k.zone === ability!.eventZone && !k.isToken ? k : undefined;
  };
  switch (effect.type) {
    case "cimetiereDansBibliotheque": {
      const type = source.chosenType;
      if (effect.duTypeChoisi && !type) return true;
      const cartes = caster.zones.graveyard.filter((id) => {
        const k = g.cards[id]!;
        const face = donnees(k)?.faces?.[0] ?? donnees(k);
        return matchesCardInHand(g, k, effect.filtre, caster.id) && (!effect.duTypeChoisi || typeLineHasCreatureType(ligneHorsChamp(g, k), face?.oracleText ?? "", type!));
      });
      for (const id of cartes) moveCardTo(g, id, "library", "top");
      // 701.24 : la bibliothèque est mélangée même si aucune carte n'y retourne.
      shuffleLibrary(g, caster);
      log(g, null, `${caster.name} mélange ${cartes.length} carte(s) de son cimetière dans sa bibliothèque (${sourceName}).`);
      return true;
    }
    case "auraRevient": {
      const aura = g.cards[sourceId];
      if (aura?.zone !== "graveyard") return true;
      // Sans précision, elle revient sous le contrôle de celui qui la remet en jeu : c'est aussi lui qui choisit l'hôte (303.4f).
      const joueur = effect.par === "event" ? eventPlayer : caster;
      if (!joueur || joueur.hasConceded) return true;
      const convient = effect.hotes ? new Set(c.allMatching(effect.hotes).map((k) => k.instanceId)) : null;
      const hotes = g.turnOrder
        .flatMap((p) => g.players[p]!.zones.battlefield)
        .filter((id) => peutEnchanter(g, aura, g.cards[id]!, joueur.id) && (!convient || convient.has(id)));
      if (hotes.length === 0) {
        log(g, null, `${cardName(g, aura)} ne peut rien enchanter : elle reste au cimetière.`);
        return true;
      }
      let id: CardInstanceId | undefined;
      if (effect.par === "hasard") {
        g.rngState = shuffleInPlace(hotes, g.rngState);
        id = hotes[0];
      } else [id] = choisir(c, joueur.id, `${sourceName} : à quel permanent attacher ${cardName(g, aura)} ?`, hotes, 1, { conseil: (x) => (g.cards[x]!.controllerId === joueur.id ? 0 : 50) + valeur(x) });
      if (!id) return true;
      const posee = moveCardTo(g, sourceId, "battlefield", "top", { controllerId: joueur.id });
      if (posee.zone === "battlefield") enchanter(g, posee, g.cards[id]!);
      return true;
    }
    case "revientAttachee": {
      const k = partie();
      const cible = targets[effect.target];
      // La cible illégale fait échouer la capacité (608.2b) : la carte reste au cimetière.
      if (!k || !cible || !legal[effect.target]) return true;
      const deuxFaces = donnees(k)?.faces?.length === 2;
      if (effect.transformee && !deuxFaces) return true;
      const hote = cible.kind === "card" ? card(effect.target) : undefined;
      if (cible.kind === "card" && hote?.zone !== "battlefield") return true;
      const essai: CardInstance = effect.transformee ? { ...k, faceIndex: 1 } : k;
      if (hote && !peutEnchanter(g, essai, hote, caster.id)) return true;
      if (effect.transformee) editCardOf(g, k).faceIndex = 1;
      const nom = cardName(g, g.cards[k.instanceId]!);
      const revenue = moveCardTo(g, k.instanceId, "battlefield", "top", { controllerId: caster.id });
      if (revenue.zone !== "battlefield") return true;
      if (hote) enchanter(g, revenue, hote);
      else if (cible.kind === "player") {
        const a = editCardOf(g, revenue);
        a.attachedPlayer = cible.id as PlayerId;
        emitAttache(g, a);
        log(g, null, `${nom} arrive attachée à ${g.players[cible.id]!.name}.`);
      }
      return true;
    }
    case "revenueDevient": {
      const k = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (k?.zone !== "battlefield" || k.moves === undefined) return true;
      const forever = { type: "forever" as const };
      const affected = [k.instanceId];
      if (effect.types) addContinuousEffect(g, { layer: 4, duration: forever, affected, mod: { kind: "setCardTypes", types: effect.types } });
      if (effect.capacite) addContinuousEffect(g, { layer: 6, duration: forever, affected, mod: { kind: "ability", text: effect.capacite } });
      if (effect.typesEnPlus) addContinuousEffect(g, { layer: 4, duration: forever, affected, mod: { kind: "addSubtypes", subtypes: effect.typesEnPlus } });
      if (effect.perd) addContinuousEffect(g, { layer: 6, duration: forever, affected, mod: { kind: "loseAllAbilities" } });
      if (effect.motsCles) addContinuousEffect(g, { layer: 6, duration: forever, affected, mod: { kind: "keywords", keywords: effect.motsCles } });
      if (effect.perd) log(g, null, `${cardName(g, k)} perd toutes ses capacités${effect.motsCles ? ` et gagne : ${effect.motsCles.join(", ")}` : ""}.`);
      return true;
    }
    case "lancerSourceDuCimetiere": {
      const k = g.cards[sourceId];
      if (k?.zone !== "graveyard") return true;
      const carte = editCard(g, sourceId);
      carte.castPermission = { free: false, turn: g.turn.number, ignoreTiming: true, reason: sourceName, caster: caster.id };
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: sourceId, playerId: caster.id, declined: "stay" };
      log(g, null, `${caster.name} peut lancer ${cardName(g, k)} depuis son cimetière.`);
      return true;
    }
    case "contrerCapacitesAdverses": {
      const adversaires = new Set(opponentsOf(g, caster.id).map((p) => p.id));
      const vises = g.stack.filter((id) => id !== source.instanceId && !!g.cards[id]?.ability && adversaires.has(g.cards[id]!.controllerId));
      if (vises.length > 0 && capacitesIncontrables(g)) {
        log(g, null, "Les capacités ne peuvent pas être contrées.");
        return true;
      }
      for (const id of vises) {
        const nom = g.cards[id]!.ability!.sourceName;
        moveCardTo(g, id, "graveyard", "top");
        log(g, null, `La capacité de ${nom} est contrée par ${sourceName}.`);
      }
      return true;
    }
    case "carteSelonEvenement": {
      const lui = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      const donneesLui = g.cardData[ability?.eventDataId ?? lui?.cardId ?? ""];
      const stats = ability?.eventStats ?? lui?.lastKnown?.stats ?? (lui?.zone === "battlefield" ? creatureStats(g, lui) : undefined);
      const seuil = effect.evenement === "manaValue" ? (donneesLui?.manaValue ?? 0) : stats?.[effect.evenement];
      if (seuil === undefined) return true;
      const mesure = (k: CardInstance): number => {
        const d = donnees(k);
        return effect.carte === "manaValue" ? (d?.manaValue ?? 0) : parseInt(d?.faces?.[0]?.[effect.carte] ?? d?.[effect.carte] ?? "0", 10) || 0;
      };
      const cartes = caster.zones[effect.zone].filter((id) => {
        const k = g.cards[id]!;
        if (effect.vers === "battlefield" && /\b(?:Instant|Sorcery)\b/.test(cardTypeLine(g, k))) return false;
        return matchesCardInHand(g, k, effect.filtre, caster.id) && (effect.cmp === "lt" ? mesure(k) < seuil : mesure(k) <= seuil);
      });
      const [id] = choisir(c, caster.id, `${sourceName} : quelle carte ${effect.vers === "hand" ? "reprendre en main" : "mettre sur le champ de bataille"} ?`, cartes, 1, { conseil: valeur, secret: effect.zone === "hand" });
      if (!id) return true;
      const mise = moveCardTo(g, id, effect.vers, "top", effect.vers === "battlefield" ? { controllerId: caster.id } : undefined);
      log(g, null, `${cardName(g, mise)} ${effect.vers === "hand" ? `revient dans la main de ${caster.name}` : `arrive sous le contrôle de ${caster.name}`} (${sourceName}).`);
      return true;
    }
    case "jetonAvecMarqueurs": {
      const marqueurs = Object.entries(ability?.eventCounters ?? g.cards[sourceId]?.lastKnown?.counters ?? {});
      const avant = new Set(caster.zones.battlefield);
      applySpellEffects(g, source, effect.jeton, targets, legal);
      for (const id of g.players[caster.id]!.zones.battlefield.filter((x) => !avant.has(x) && g.cards[x]!.isToken)) for (const [genre, n] of marqueurs) if (n > 0) addCounters(g, editCard(g, id), genre, n);
      return true;
    }
    default:
      return false;
  }
}
