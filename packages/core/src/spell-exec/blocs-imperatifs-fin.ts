/** Phrases à une seule carte des decks préconstruits, troisième partie : attaques imposées, arrivées marquées, liens entre deux objets (`lecteurs/blocs-imperatifs.ts`). */
import { creatureStats, isCreature } from "../combat.js";
import { matchesPermanent } from "../effects-match.js";
import type { Effect } from "../effects-types.js";
import { editCardOf } from "../etat-copie.js";
import { capacitesActiveesDeCarte } from "../layers.js";
import { arriveAttaquant } from "../reducer-combat.js";
import { currentTypeLine } from "../reducer-mana.js";
import { cardName, drawCards, log, moveCardTo, opponentsOf, tapCard, untap } from "../reducer.js";
import { applySpellEffects } from "../reducer-effets.js";
import { giveControl } from "../reducer-pile.js";
import { grantAbilityText, grantKeywords } from "../reducer-sorts.js";
import { askReplacementChoice } from "../replacement.js";
import { shuffleInPlace } from "../rng.js";
import { BLOCKS_EACH_COMBAT } from "../text.js";
import type { CardInstance, CardInstanceId, PlayerId } from "../types.js";
import { typeImprime, valeurDe } from "./blocs-imperatifs.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";
import { lancerGratuit } from "./lancer-gratuit.js";
import { resolvingStack } from "./lancer-jouer.js";

export function applyBlocsImperatifsFinEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, caster, ability, sourceName, state, targets, legal } = c;
  const porteur = ability?.sourceId ?? source.instanceId;
  const enJeu = (id: CardInstanceId | undefined): CardInstance | undefined => (id && g.cards[id]?.zone === "battlefield" ? g.cards[id] : undefined);
  switch (effect.type) {
    case "attaquerUnNouveau": {
      const soi = enJeu(porteur);
      if (!soi) return true;
      // « your last combat » : la phase de combat d'avant celle-ci (506.1), même d'un tour précédent.
      const dernier = caster.sesCombats?.[1];
      const a = soi.attaquesAuCombat;
      const deja = dernier && a?.turn === dernier.turn && a.combat === dernier.combat ? a.ids : [];
      const possibles = opponentsOf(g, caster.id).map((p) => p.id).filter((id) => !deja.includes(id));
      if (possibles.length === 0) {
        log(g, null, `${sourceName} : aucun adversaire possible, ${cardName(g, soi)} s'engage.`);
        tapCard(g, editCardOf(g, soi));
        return true;
      }
      g.rngState = shuffleInPlace(possibles, g.rngState);
      log(g, null, `${sourceName} : ${g.players[possibles[0]!]!.name} est choisi(e) au hasard.`);
      (g.forcedPlayerAttacks ??= []).push({ creatureId: soi.instanceId, defender: possibles[0]!, turn: g.turn.number });
      return true;
    }
    case "choisirLesCombats": {
      const choix = (g.choixDuCombat ?? []).filter((x) => x.turn === g.turn.number);
      g.choixDuCombat = [...choix, { par: caster.id, turn: g.turn.number, ...(effect.ceCombat ? { combat: g.turn.combats ?? 0 } : {}), ...(effect.attaques ? { attaques: true as const } : {}), blocages: effect.blocages, ...(effect.obliges ? { obliges: true as const } : {}) }];
      log(g, caster.id, `${caster.name} choisit ${effect.attaques ? "les attaquants et " : ""}les blocages ${effect.blocages === "tous" ? "" : "de ses adversaires "}${effect.ceCombat ? "pour ce combat" : "pour ce tour"} (${sourceName}).`);
      return true;
    }
    case "gagnerActiveesDeLEvenement": {
      const soi = enJeu(porteur);
      const carte = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      const data = carte && g.cardData[carte.cardId];
      if (!soi || !data) return true;
      const textes = capacitesActiveesDeCarte(data, g.cardData[soi.cardId]?.name ?? "~");
      for (const texte of textes) grantAbilityText(g, soi, texte);
      log(g, null, textes.length > 0 ? `${cardName(g, soi)} gagne les capacités activées de ${data.faces?.[0]?.name ?? data.name} jusqu'à la fin du tour.` : `${data.faces?.[0]?.name ?? data.name} n'a pas de capacité activée à donner à ${cardName(g, soi)}.`);
      return true;
    }
    case "obligerABloquer": {
      const enJeuTous = g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).filter((id) => isCreature(g, g.cards[id]!));
      const elues = choisir(c, caster.id, `${sourceName} : quelles créatures doivent bloquer ce tour-ci ?`, enJeuTous, enJeuTous.length, { min: 0, conseil: (id) => (g.cards[id]!.controllerId === caster.id ? 0 : 1), arret: (id) => g.cards[id]!.controllerId === caster.id });
      for (const id of elues) grantKeywords(g, g.cards[id]!, [BLOCKS_EACH_COMBAT]);
      if (elues.length > 0) log(g, caster.id, `${elues.map((id) => cardName(g, g.cards[id]!)).join(", ")} : bloque(nt) ce tour-ci si possible (${sourceName}).`);
      return true;
    }
    case "forcerProchainCombat": {
      const k = legal[effect.target] ? enJeu(c.card(effect.target)?.instanceId) : undefined;
      if (!k) return true;
      editCardOf(g, k).prochainCombat = {};
      log(g, null, `${cardName(g, k)} attaquera à la prochaine phase de combat de ${g.players[k.controllerId]!.name}, si elle le peut (${sourceName}).`);
      return true;
    }
    case "arriveraMarquee": {
      const k = legal[effect.target] ? c.card(effect.target) : undefined;
      const face = k && (g.cardData[k.cardId]?.faces?.[0] ?? g.cardData[k.cardId]);
      const convient = !!face && (new RegExp(`\\b${effect.sousType}\\b`).test(face.typeLine) || /^Changeling\b/m.test(face.oracleText ?? ""));
      if (k && convient) {
        const arrive = editCardOf(g, k);
        arrive.enterExtraCounters = [...(arrive.enterExtraCounters ?? []), { kind: "+1/+1", n: effect.n }];
      }
      return true;
    }
    case "poserSelonLEvenement": {
      const evt = ability?.eventCardId;
      const max = evt && g.cards[evt] ? valeurDe(c, evt) : -1;
      const main = caster.zones.hand.filter((id) => /\b(?:Artifact|Battle|Creature|Enchantment|Land|Planeswalker)\b/.test(typeImprime(c, id)) && valeurDe(c, id) <= max);
      const [prise] = main.length === 0 ? [] : choisir(c, caster.id, `${sourceName} : quelle carte mettre sur le champ de bataille ?`, main, 1, { min: 0, secret: true, conseil: (id) => valeurDe(c, id) });
      if (!prise) return true;
      // « with this ability » : posé avant le déplacement, l'arrivée est regardée aussitôt.
      editCardOf(g, g.cards[prise]!).poseePar = porteur;
      const la = moveCardTo(g, prise, "battlefield", "top", { controllerId: caster.id });
      if (la.zone === "battlefield") {
        c.noteObject(la.instanceId);
        log(g, null, `${caster.name} met ${cardName(g, la)} sur le champ de bataille (${sourceName}).`);
      }
      return true;
    }
    case "confierAuJeton": {
      const jeton = Object.values(state.objets ?? {}).flat().map(enJeu).find((k) => !!k?.isToken);
      const exilee = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (jeton && exilee?.zone === "exile") editCardOf(g, exilee).exiledWith = jeton.instanceId;
      return true;
    }
    case "rendreExilees": {
      for (const k of Object.values(g.cards).filter((x) => x.zone === "exile" && x.exiledWith === porteur)) {
        const la = moveCardTo(g, k.instanceId, "battlefield", "top", { controllerId: caster.id, tapped: true });
        if (la.zone === "battlefield") log(g, null, `${cardName(g, la)} revient sur le champ de bataille, engagé(e) (${sourceName}).`);
      }
      return true;
    }
    case "exilerPosees": {
      for (const { id, moves } of g.cards[porteur]?.putWith ?? []) {
        const k = enJeu(id);
        if (!k || (k.moves ?? 0) !== moves) continue;
        log(g, null, `${cardName(g, k)} est exilé(e) (${sourceName}).`);
        moveCardTo(g, id, "exile", "top");
      }
      return true;
    }
    case "renvoyerPuis": {
      const possibles = g.turnOrder.flatMap((p) => g.players[p]!.zones.battlefield).filter((id) => matchesPermanent(g, g.cards[id]!, effect.filtre, caster.id));
      const [pris] = possibles.length === 0 ? [] : choisir(c, caster.id, `${sourceName} : quel permanent renvoyer en main ?`, possibles, 1, { min: 0, arret: true });
      if (!pris) return true;
      const nom = cardName(g, g.cards[pris]!);
      const la = moveCardTo(g, pris, "hand", "top");
      log(g, null, `${caster.name} renvoie ${nom} en main (${sourceName}).`);
      if (la.zone !== "battlefield") applySpellEffects(g, source, effect.effets, targets, legal);
      return true;
    }
    case "attaquantChoisi": {
      const p = c.eventPlayer;
      const attaquants = Object.keys(g.combat?.attackers ?? {}).filter((id) => enJeu(id));
      if (!p || attaquants.length === 0) return true;
      const [pris] = choisir(c, p.id, `${sourceName} : quelle créature attaquante gagne +${effect.power}/+${effect.toughness} ?`, attaquants, 1, { conseil: (id) => creatureStats(g, g.cards[id]!).power });
      if (!pris) return true;
      applySpellEffects(g, source, [{ type: "pumpTarget", target: 0, power: effect.power, toughness: effect.toughness, keywords: [] }], [{ kind: "card", id: pris }], [true]);
      log(g, null, `${p.name} choisit ${cardName(g, g.cards[pris]!)} : +${effect.power}/+${effect.toughness} jusqu'à la fin du tour (${sourceName}).`);
      return true;
    }
    case "preterEquipee": {
      const hote = enJeu(g.cards[porteur]?.attachedTo);
      const p = c.eventPlayer;
      if (!hote || !p || !isCreature(g, hote)) return true;
      const oui = askReplacementChoice(caster.id, `${sourceName} : ${p.name} prend le contrôle de ${cardName(g, hote)} jusqu'à la fin du tour ?`, [{ id: "oui", label: "Oui" }, { id: "non", label: "Non" }], hote.controllerId === caster.id ? "oui" : "non") === "oui";
      if (!oui) return true;
      const nomHote = cardName(g, hote);
      giveControl(g, editCardOf(g, hote), p.id, { type: "endOfTurn" }, porteur);
      log(g, null, `${p.name} prend le contrôle de ${nomHote} jusqu'à la fin du tour (${sourceName}).`);
      untap(g, editCardOf(g, g.cards[hote.instanceId]!));
      return true;
    }
    case "rejoindreLAttaque": {
      // 400.7 : seulement la source de la capacité, encore le même objet.
      const soi = enJeu(porteur);
      const p = c.eventPlayer;
      if (!soi || !p || p.hasConceded || (ability?.sourceMoves !== undefined && (soi.moves ?? 0) !== ability.sourceMoves)) return true;
      const nom = cardName(g, soi);
      // Ce que ses attaquants attaquent encore : un joueur ou un planeswalker, pas une bataille.
      const attaques = Object.entries(g.combat?.attackers ?? {}).flatMap(([id, joueur]) => {
        if (enJeu(id)?.controllerId !== p.id || !joueur) return [];
        const permanent = g.combat!.attackTargets?.[id];
        if (!permanent) return [{ id: joueur, joueur, label: g.players[joueur]!.name }];
        const vise = enJeu(permanent);
        return vise && /\bPlaneswalker\b/.test(currentTypeLine(g, vise)) ? [{ id: permanent, joueur, label: `${cardName(g, vise)} (${g.players[joueur]!.name})` }] : [];
      });
      const options = attaques.filter((a, i) => attaques.findIndex((b) => b.id === a.id) === i && !g.players[a.joueur]!.hasConceded);
      if (soi.controllerId !== p.id) log(g, null, `${p.name} prend le contrôle de ${nom} jusqu'à la fin du combat (${sourceName}).`);
      giveControl(g, editCardOf(g, soi), p.id, { type: "endOfCombat" });
      if (options.length === 0) return true;
      const choix = options.length === 1 ? options[0]!.id : askReplacementChoice(caster.id, `${sourceName} : quel joueur ou planeswalker ${nom} attaque-t-il ?`, options.map(({ id, label }) => ({ id, label })), (options.find((o) => o.joueur !== caster.id) ?? options[0]!).id);
      const vise = options.find((o) => o.id === choix)!;
      // 508.4 : elle attaque sans avoir été déclarée attaquante (ni « whenever … attacks », ni restriction d'attaque, 508.4c).
      const la = enJeu(porteur);
      if (la && la.controllerId === p.id && arriveAttaquant(g, la, { player: vise.joueur, ...(vise.id !== vise.joueur ? { target: vise.id } : {}) })) log(g, null, `${nom} attaque ${vise.label} (${sourceName}).`);
      return true;
    }
    case "engagerParAdversaire": {
      const pris: { id: CardInstanceId; adversaire: PlayerId }[] = [];
      for (const adversaire of opponentsOf(g, caster.id)) {
        const possibles = caster.zones.battlefield.filter((id) => !g.cards[id]!.tapped && isCreature(g, g.cards[id]!) && !pris.some((x) => x.id === id));
        const force = (id: CardInstanceId) => creatureStats(g, g.cards[id]!).power;
        const [id] = choisir(c, caster.id, `${sourceName} : quelle créature engager pour prendre une créature de ${adversaire.name} ?`, possibles, 1, { min: 0, conseil: force });
        if (id) pris.push({ id, adversaire: adversaire.id });
      }
      // Toutes engagées en même temps, puis une capacité réflexe pour chacune (603.12).
      for (const { id } of pris) tapCard(g, editCardOf(g, g.cards[id]!));
      if (pris.length > 0) log(g, null, `${caster.name} engage ${pris.map(({ id }) => cardName(g, g.cards[id]!)).join(", ")} (${sourceName}).`);
      const posees: CardInstanceId[] = [];
      for (const { id, adversaire } of pris) {
        const avant = g.stack.length;
        const { power, toughness } = creatureStats(g, g.cards[id]!);
        const parElle = { ...source, ability: { ...ability!, eventCardId: id, eventPlayerId: adversaire } };
        applySpellEffects(g, parElle, [{ type: "reflexive", effects: effect.reflexe }], [], []);
        for (const x of g.stack.slice(avant)) {
          // Un jeton engagé puis parti n'a plus de dernière information connue : sa force d'ici (608.2h).
          Object.assign(g.cards[x]!.ability!, { statsAuDeclenchement: { power, toughness }, ...(ability?.sourceMoves !== undefined ? { sourceMoves: ability.sourceMoves } : {}) });
          posees.push(x);
        }
      }
      // Leur contrôleur choisit l'ordre (603.3b).
      if (posees.length > 1) (g.triggerOrder ??= []).push({ playerId: caster.id, ids: [...posees].reverse() });
      return true;
    }
    case "lanceDeSaMainEtCopie": {
      const p = legal[effect.target] ? c.player(effect.target) : undefined;
      if (!p) return true;
      lancerGratuit({ ...c, caster: p } as EffectContext, { type: "castFree", from: "hand", filter: {} });
      if (g.pendingCast) g.pendingCast.copier = { joueur: caster.id, fois: 1, lances: [], sinonPioche: effect.sinon };
      else drawCards(g, caster, effect.sinon);
      return true;
    }
    case "lancerViseesEtCopier": {
      // Une carte à la fois éphémère et rituel peut être visée deux fois : elle ne se lance qu'une fois.
      const cartes = [...new Set(targets.flatMap((t, i) => (i >= effect.premier && legal[i] && t.kind === "card" && g.cards[t.id]?.zone === "graveyard" ? [t.id] : [])))];
      if (cartes.length === 0) return true;
      for (const id of cartes) editCardOf(g, g.cards[id]!).castPermission = { free: true, turn: g.turn.number, ignoreTiming: true, reason: sourceName, exileInstead: true, caster: caster.id };
      g.pendingCast = {
        stackBefore: resolvingStack(g, source),
        cardId: cartes[0]!,
        playerId: caster.id,
        declined: "stay",
        ...(cartes.length > 1 ? { queue: cartes.slice(1) } : {}),
        ...(c.amountOf("X") >= effect.siX ? { copier: { joueur: caster.id, fois: effect.fois, lances: [] } } : {}),
      };
      log(g, null, `${caster.name} peut lancer ${cartes.map((id) => cardName(g, g.cards[id]!)).join(", ")} depuis le cimetière sans payer ${cartes.length > 1 ? "leurs coûts" : "son coût"} de mana (${sourceName}).`);
      return true;
    }
    default:
      return false;
  }
}
