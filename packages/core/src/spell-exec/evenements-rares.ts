import { creatureStats, isCreature } from "../combat.js";
import type { Effect } from "../effects-types.js";
import type { ObjetNomme } from "../effects-types-effets-29.js";
import { matchesPermanent } from "../effects-match.js";
import { editCard, editCardOf } from "../etat-copie.js";
import { addContinuousEffect, motsClesPortes } from "../layers.js";
import type { ManaType } from "../mana.js";
import { addCounters, applySpellEffects, cardName, currentTypeLine, drawCards, log, moveCardTo, opponentsOf } from "../reducer.js";
import { changeLife } from "../reducer-degats.js";
import { announceReveal, shuffleLibrary } from "../reducer-instances.js";
import { removeCounters } from "../reducer-marqueurs.js";
import { tapCard } from "../reducer-permanents.js";
import { grantKeywords } from "../reducer-sorts.js";
import { discardCard, discardCards } from "../reducer-zones.js";
import { askReplacementChoice } from "../replacement.js";
import { shuffleInPlace } from "../rng.js";
import type { CardInstance, CardInstanceId, PlayerState } from "../types.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";
import { faireCommeJoueur } from "./entretien.js";
import { resolvingStack } from "./lancer-jouer.js";
import { enchanter, peutEnchanter } from "./modifications.js";

const NOMS_COULEURS: Record<string, string> = { W: "blanc", U: "bleu", B: "noir", R: "rouge", G: "vert", C: "incolore" };

/** Effets de `lecteurs/evenements-rares.ts`. Retourne faux si l'effet n'est pas de cette famille. */
/** Ce que recevra le joueur choisi (Gluntch), en français, pour la question posée. */
function quoiPourLui(effets: Effect[]): string {
  const e = effets[0]!;
  if (e.type === "draw") return "il pioche";
  if (e.type === "namedToken" || e.type === "token") return "il crée des jetons";
  return "sa créature reçoit des marqueurs";
}

export function applyRaresEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, caster, ability, state, sourceName, targets, legal, card, eventPlayer } = c;
  const sourceId = ability?.sourceId ?? source.instanceId;
  const donnees = (k: CardInstance) => g.cardData[k.cardId];
  const face = (k: CardInstance) => donnees(k)?.faces?.[0] ?? donnees(k);
  const valeur = (id: CardInstanceId): number => donnees(g.cards[id]!)?.manaValue ?? 0;
  const estTerrain = (id: CardInstanceId): boolean => /\bLand\b/.test(face(g.cards[id]!)?.typeLine ?? "");
  const surLeChamp = (id: CardInstanceId | undefined): CardInstance | undefined => (id && g.cards[id]?.zone === "battlefield" ? g.cards[id] : undefined);
  /** La source, si elle n'a pas changé de zone depuis (400.7). */
  const soi = surLeChamp(sourceId);
  const nommee = (o: ObjetNomme): CardInstance | undefined => {
    if (o === "soi") return soi;
    if (o === "event") return ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
    if (o === "hote") return surLeChamp(soi?.attachedTo ?? g.cards[sourceId]?.lastKnown?.attachedTo);
    return legal[o.target] ? surLeChamp(card(o.target)?.instanceId) : undefined;
  };
  /** Un joueur parmi ceux-ci, choisi par le contrôleur de l'effet. */
  const joueurParmi = (question: string, joueurs: PlayerState[], conseille = joueurs[0]): PlayerState | undefined => {
    if (joueurs.length < 2) return joueurs[0];
    const id = askReplacementChoice(caster.id, `${sourceName} : ${question}`, joueurs.map((p) => ({ id: p.id, label: p.name })), conseille!.id);
    return g.players[id];
  };
  /** Les cartes défaussées par l'événement, encore au cimetière (400.7). */
  const defaussees = (): CardInstanceId[] => {
    const ids = ability?.batch?.length ? ability.batch : ability?.eventCardId ? [ability.eventCardId] : [];
    return [...new Set(ids)].filter((id) => g.cards[id]?.zone === "graveyard" && !g.cards[id]!.isToken);
  };
  switch (effect.type) {
    case "attaquerAuHasard": {
      const adversaires = opponentsOf(g, caster.id).map((p) => p.id);
      if (adversaires.length === 0) return true;
      g.rngState = shuffleInPlace(adversaires, g.rngState);
      const choisi = adversaires[0]!;
      log(g, null, `${sourceName} : ${g.players[choisi]!.name} est choisi(e) au hasard.`);
      if (soi) (g.forcedPlayerAttacks ??= []).push({ creatureId: soi.instanceId, defender: choisi, turn: g.turn.number });
      return true;
    }
    case "forceComme": {
      const qui = nommee(effect.qui);
      const modele = nommee(effect.modele);
      if (qui?.zone !== "battlefield" || !modele) return true;
      // Parti entre-temps, le modèle vaut sa dernière information connue (608.2h).
      const stats = modele.zone === "battlefield" ? (isCreature(g, modele) ? creatureStats(g, modele) : undefined) : (ability?.eventStats ?? modele.lastKnown?.stats);
      if (!stats) return true;
      addContinuousEffect(g, { layer: "7b", duration: { type: "endOfTurn" }, affected: [qui.instanceId], mod: { kind: "basePT", power: stats.power, toughness: stats.toughness } });
      log(g, null, `${cardName(g, qui)} a une force et une endurance de base de ${stats.power}/${stats.toughness} jusqu'à la fin du tour.`);
      return true;
    }
    case "plusProvoquees": {
      for (const k of c.allMatching(effect.filtre)) {
        const e = editCardOf(g, k);
        delete e.goadedBy;
        delete e.goadedForever;
        delete e.goadedWhile;
      }
      log(g, null, `Les créatures de ${caster.name} ne sont plus incitées à attaquer (${sourceName}).`);
      return true;
    }
    case "engagerCeuxDuJoueur": {
      const siens = eventPlayer ? eventPlayer.zones.battlefield.map((id) => g.cards[id]!).filter((k) => !k.tapped && matchesPermanent(g, k, effect.filtre, caster.id)) : [];
      let n = 0;
      for (const k of siens) {
        tapCard(g, editCard(g, k.instanceId));
        if (g.cards[k.instanceId]!.tapped) n++;
      }
      state.tappedThisWay = n;
      if (n > 0) log(g, null, `${sourceName} engage ${siens.map((k) => cardName(g, k)).join(", ")}.`);
      return true;
    }
    case "poserSesTerrains": {
      if (caster.zones.hand.length > 0) announceReveal(g, caster.id, [...caster.zones.hand]);
      const terrains = caster.zones.hand.filter(estTerrain);
      for (const id of terrains) moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      log(g, null, `${caster.name} révèle sa main et met ${terrains.length} terrain(s) sur le champ de bataille (${sourceName}).`);
      if (caster.zones.hand.length > 0) discardCards(g, [...caster.zones.hand]);
      return true;
    }
    case "moitieDesPvDeDepart": {
      const depart = caster.id === g.archenemyId ? g.settings.archenemyLife : g.settings.startingLife;
      const pv = Math.ceil(depart / 2);
      if (caster.life !== pv) changeLife(g, caster.id, pv - caster.life);
      log(g, null, `Le total de vie de ${caster.name} devient ${g.players[caster.id]!.life}.`);
      return true;
    }
    case "marquerAuChoix": {
      const n = c.amountOf(effect.nombre, caster);
      const possibles = c.allMatching(effect.filtre).map((k) => k.instanceId);
      const max = effect.jusqua ?? 1;
      const pris = choisir(c, caster.id, `${sourceName} : sur quel permanent mettre ${n > 1 ? `${n} marqueurs` : "un marqueur"} ${effect.marqueur} ?`, possibles, max, { min: effect.jusqua ? 0 : 1, conseil: (id) => 1 + valeur(id) });
      for (const id of pris) {
        addCounters(g, g.cards[id]!, effect.marqueur, n);
        log(g, null, `${cardName(g, g.cards[id]!)} reçoit ${n} marqueur(s) ${effect.marqueur} (${sourceName}).`);
      }
      return true;
    }
    case "revenirChezUnAdversaire": {
      if (!soi) return true;
      const exilee = moveCardTo(g, soi.instanceId, "exile", "top");
      if (exilee.zone !== "exile" || exilee.isToken) return true;
      const chez = joueurParmi("sous le contrôle de quel adversaire revient-il ?", opponentsOf(g, caster.id));
      if (!chez) return true;
      const revenue = moveCardTo(g, exilee.instanceId, "battlefield", "top", { controllerId: chez.id });
      if (revenue.zone === "battlefield") log(g, null, `${cardName(g, revenue)} revient sous le contrôle de ${chez.name}.`);
      return true;
    }
    case "exileeAuHasard": {
      const ids = Object.values(g.cards).filter((k) => k.zone === "exile" && k.exiledWith === sourceId && !k.isToken).map((k) => k.instanceId);
      if (ids.length === 0) return true;
      g.rngState = shuffleInPlace(ids, g.rngState);
      const mise = moveCardTo(g, ids[0]!, "battlefield", "top", { controllerId: caster.id, tapped: true });
      log(g, null, `${cardName(g, mise)}, choisie au hasard, arrive engagée (${sourceName}).`);
      return true;
    }
    case "motsClesPartages": {
      const siennes = caster.zones.battlefield.map((id) => g.cards[id]!).filter((k) => isCreature(g, k));
      const porteuses = effect.cimetiere ? caster.zones.graveyard.map((id) => g.cards[id]!).filter((k) => /\bCreature\b/.test(face(k)?.typeLine ?? "")) : siennes;
      const motsCles = [...new Set(porteuses.flatMap((k) => motsClesPortes(g, k, effect.motsCles)))];
      if (motsCles.length > 0) for (const k of siennes) grantKeywords(g, k, motsCles);
      log(g, null, motsCles.length > 0 ? `Les créatures de ${caster.name} gagnent jusqu'à la fin du tour : ${motsCles.join(", ")} (${sourceName}).` : `${sourceName} : aucun mot-clé à partager.`);
      return true;
    }
    case "bonusParMotCle": {
      const autres = caster.zones.battlefield.map((id) => g.cards[id]!).filter((k) => k.instanceId !== sourceId && isCreature(g, k));
      const bonus = autres.map((k) => {
        const portes = motsClesPortes(g, k, effect.motsCles);
        return effect.motsCles.filter((m) => (m === "protection" ? portes.some((x) => x.startsWith("protection from ")) : portes.includes(m) || (m === "partner" && portes.some((x) => x.startsWith("partner"))))).length;
      });
      autres.forEach((k, i) => {
        if (bonus[i]! > 0) addContinuousEffect(g, { layer: "7c", duration: { type: "endOfTurn" }, affected: [k.instanceId], mod: { kind: "bonus", power: bonus[i]!, toughness: bonus[i]! } });
      });
      const dits = autres.flatMap((k, i) => (bonus[i]! > 0 ? [`${cardName(g, k)} +${bonus[i]}/+${bonus[i]}`] : []));
      if (dits.length > 0) log(g, null, `${sourceName}, jusqu'à la fin du tour : ${dits.join(", ")}.`);
      return true;
    }
    case "terrainOuPioche": {
      // Chacun choisit dans l'ordre du tour, puis tous les terrains arrivent en même temps (101.4).
      const depart = g.turnOrder.indexOf(g.turn.activePlayerId);
      const ordre = g.turnOrder.map((_, i) => g.players[g.turnOrder[(depart + i) % g.turnOrder.length]!]!).filter((p) => !p.hasConceded);
      const poses = ordre.map((p) => ({ p, id: choisir(c, p.id, `${sourceName} : quel terrain mettre de ta main sur le champ de bataille ?`, p.zones.hand.filter(estTerrain), 1, { min: 0, secret: true, conseil: () => 1 })[0] }));
      for (const { p, id } of poses) if (id) moveCardTo(g, id, "battlefield", "top", { controllerId: p.id });
      const adversaires = new Set(opponentsOf(g, caster.id).map((p) => p.id));
      for (const { p, id } of poses) if (!id && adversaires.has(p.id)) drawCards(g, g.players[p.id]!, 1);
      log(g, null, `${sourceName} : ${poses.map(({ p, id }) => (id ? `${p.name} met ${cardName(g, g.cards[id]!)}` : adversaires.has(p.id) ? `${p.name} pioche` : `${p.name} ne met rien`)).join(", ")}.`);
      return true;
    }
    case "joueursTourATour": {
      const pris: string[] = [];
      const ordinal = ["un", "un deuxième", "un troisième", "un quatrième"];
      effect.suites.forEach((suite, i) => {
        const restants = g.turnOrder.map((p) => g.players[p]!).filter((p) => !p.hasConceded && !pris.includes(p.id));
        const choisi = joueurParmi(`choisis ${ordinal[i] ?? "un autre"} joueur (${quoiPourLui(suite.effets)})`, restants, restants.find((p) => p.id === caster.id) ?? restants[0]);
        if (!choisi) return;
        pris.push(choisi.id);
        log(g, null, `${sourceName} : ${caster.name} choisit ${choisi.name}.`);
        faireCommeJoueur(c, choisi, suite.effets);
      });
      return true;
    }
    case "defausserPourChercher": {
      const cartes = caster.zones.hand.filter((id) => !estTerrain(id));
      const [id] = choisir(c, caster.id, `${sourceName} : quelle carte non-terrain défausser ?`, cartes, 1, { secret: true, conseil: (x) => -valeur(x) });
      if (!id) return true;
      const mv = valeur(id);
      log(g, null, `${caster.name} défausse ${cardName(g, g.cards[id]!)} (${sourceName}).`);
      discardCard(g, id);
      // Ne rien trouver est permis (701.23b).
      const [trouvee] = choisir(c, caster.id, `${sourceName} : cherche une carte de valeur de mana ${mv}`, caster.zones.library.filter((x) => valeur(x) === mv), 1, { min: 0, secret: true, conseil: () => 1 });
      if (trouvee) {
        const nom = cardName(g, g.cards[trouvee]!);
        moveCardTo(g, trouvee, "hand", "top");
        announceReveal(g, caster.id, [trouvee]);
        log(g, null, `${caster.name} révèle ${nom} et la met en main (${sourceName}).`);
      }
      shuffleLibrary(g, caster);
      return true;
    }
    case "lancerLaDefaussee": {
      const [id] = defaussees();
      if (!id || estTerrain(id)) return true;
      editCard(g, id).castPermission = { free: false, turn: g.turn.number, ignoreTiming: true, reason: sourceName, caster: caster.id };
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: id, playerId: caster.id, declined: "stay" };
      log(g, null, `${caster.name} peut lancer ${cardName(g, g.cards[id]!)} depuis son cimetière (${sourceName}).`);
      return true;
    }
    case "exilerUneDefaussee": {
      const [id] = choisir(c, caster.id, `${sourceName} : exiler une des cartes défaussées pour pouvoir la lancer ce tour ?`, defaussees().filter((x) => !estTerrain(x)), 1, { min: 0, conseil: (x) => 1 + valeur(x) });
      if (!id) return true;
      const exilee = moveCardTo(g, id, "exile", "top");
      if (exilee.zone !== "exile") return true;
      editCardOf(g, exilee).castPermission = { free: false, turn: g.turn.number, reason: sourceName, caster: caster.id };
      log(g, null, `${caster.name} exile ${cardName(g, exilee)} et peut la lancer ce tour (${sourceName}).`);
      return true;
    }
    case "exilerLesDefaussees": {
      const ids = defaussees();
      const noms = ids.map((id) => cardName(g, g.cards[id]!));
      for (const id of ids) {
        const exilee = moveCardTo(g, id, "exile", "top");
        if (exilee.zone === "exile") editCardOf(g, exilee).exiledWith = sourceId;
      }
      if (noms.length > 0) log(g, null, `${sourceName} exile ${noms.join(", ")}.`);
      return true;
    }
    case "revelerPourVaincre": {
      if (caster.zones.hand.length > 0) announceReveal(g, caster.id, [...caster.zones.hand]);
      const n = new Set(caster.zones.hand.map(valeur)).size;
      log(g, null, `${caster.name} révèle sa main : ${n} valeur(s) de mana différente(s) (${sourceName}).`);
      if (n >= effect.valeurs) applySpellEffects(g, source, [{ type: "loseGame", who: "event" }], targets, legal);
      return true;
    }
    case "manaDuCoutEnchante": {
      const hote = nommee("hote") ?? (g.cards[sourceId]?.lastKnown?.attachedTo ? g.cards[g.cards[sourceId]!.lastKnown!.attachedTo!] : undefined);
      const d = hote && donnees(hote);
      const cout = hote?.faceDown ? "" : (d?.faces?.[hote!.faceIndex]?.manaCost ?? d?.manaCost ?? "");
      const produit: string[] = [];
      for (const [, symbole] of (cout ?? "").matchAll(/\{([^}]+)\}/g)) {
        // 106.8 : un symbole hybride donne le mana d'une de ses moitiés, au choix ; un symbole phyrexian, celui de sa couleur ; {X} vaut 0.
        const texte = symbole!.toUpperCase();
        const parts = texte.split("/").filter((x) => x !== "P");
        const choix = parts.length > 1 ? askReplacementChoice(caster.id, `${sourceName} : quel mana pour {${texte}} ?`, parts.map((x) => ({ id: x, label: NOMS_COULEURS[x] ? `1 mana ${NOMS_COULEURS[x]}` : `${x} mana incolore` })), parts[0]!) : parts[0]!;
        if (/^\d+$/.test(choix)) produit.push(...Array<string>(parseInt(choix, 10)).fill("C"));
        else if (choix === "S") produit.push("C");
        else if (NOMS_COULEURS[choix]) produit.push(choix);
      }
      const p = g.players[caster.id]!;
      for (const m of produit) p.manaPool[m as ManaType] += 1;
      if (produit.length > 0) log(g, null, `${caster.name} ajoute ${produit.map((m) => `{${m}}`).join("")} (${sourceName}).`);
      return true;
    }
    case "renvoyerMoinsEndurantes": {
      const seuil = (ability?.sacrificedStats ?? state.sacrificedStats)?.toughness;
      if (seuil === undefined) return true;
      const adversaires = new Set(opponentsOf(g, caster.id).map((p) => p.id));
      const visees = Object.values(g.cards).filter((k) => k.zone === "battlefield" && adversaires.has(k.controllerId) && isCreature(g, k) && creatureStats(g, k).toughness < seuil);
      const noms = visees.map((k) => cardName(g, k));
      for (const k of visees) moveCardTo(g, k.instanceId, "hand", "top");
      log(g, null, noms.length > 0 ? `${noms.join(", ")} : renvoyé(e)s en main (${sourceName}).` : `${sourceName} : aucune créature à renvoyer.`);
      return true;
    }
    case "detruireSoiEtBloquees": {
      const bloquees = (g.journalTour?.faits ?? []).filter((f) => f.k === "bloque" && f.id === sourceId && f.face?.id).map((f) => f.face!.id!);
      g.endOfCombatDestroy = [...new Set([...(g.endOfCombatDestroy ?? []), ...(soi ? [sourceId] : []), ...bloquees])];
      log(g, null, `${sourceName} et les créatures qu'il a bloquées seront détruites à la fin du combat.`);
      return true;
    }
    case "selonControleur": {
      const lui = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      const chez = lui?.zone === "battlefield" ? lui.controllerId : (lui?.lastKnown?.controllerId ?? lui?.controllerId);
      if (chez === caster.id) applySpellEffects(g, source, effect.oui, targets, legal);
      else if (chez && g.players[chez]) faireCommeJoueur(c, g.players[chez]!, effect.non);
      return true;
    }
    case "deplacerAura": {
      // « That land's controller » : celui de l'événement, même si le terrain vient d'être détruit (608.2h).
      const hote = soi?.attachedTo ? g.cards[soi.attachedTo] : undefined;
      const joueur = g.players[hote?.controllerId ?? ""] ?? eventPlayer;
      if (soi) g.auraTenue = soi.instanceId;
      applySpellEffects(g, source, effect.avant, targets, legal);
      delete g.auraTenue;
      const aura = soi && g.cards[soi.instanceId];
      if (!aura || aura.zone !== "battlefield") return true;
      const lacher = () => {
        if (g.cards[aura.instanceId]!.attachedTo) return true;
        log(g, null, `${sourceName} n'est plus attachée et va au cimetière.`);
        moveCardTo(g, aura.instanceId, "graveyard", "top");
        return true;
      };
      if (!joueur || joueur.hasConceded) return lacher();
      const terrains = g.turnOrder.flatMap((p) => g.players[p]!.zones.battlefield).filter((id) => id !== aura.attachedTo && /\bLand\b/.test(currentTypeLine(g, g.cards[id]!)) && peutEnchanter(g, aura, g.cards[id]!, aura.controllerId));
      const [id] = choisir(c, joueur.id, `${sourceName} : à quel terrain l'attacher ?`, terrains, 1, { min: effect.facultatif ? 0 : 1, conseil: (x) => (g.cards[x]!.controllerId === joueur.id ? (effect.facultatif ? 0 : 1) : 5) });
      if (id) enchanter(g, g.cards[aura.instanceId]!, g.cards[id]!);
      return lacher();
    }
    case "marqueurAuHasard": {
      if (!soi) return true;
      const parmi = effect.parmi.filter((m) => !(soi.counters[m] ?? 0));
      if (parmi.length === 0) return true;
      g.rngState = shuffleInPlace(parmi, g.rngState);
      addCounters(g, soi, parmi[0]!, 1);
      log(g, null, `${cardName(g, soi)} reçoit au hasard un marqueur ${parmi[0]!}.`);
      return true;
    }
    case "retirerPuis": {
      const n = soi ? removeCounters(g, soi, effect.marqueur, soi.counters[effect.marqueur] ?? 0) : 0;
      if (n > 0) log(g, null, `${n} marqueur(s) ${effect.marqueur} retiré(s) de ${sourceName}.`);
      applySpellEffects(g, source, n > 0 ? effect.sinon : effect.aucun, targets, legal);
      return true;
    }
    case "vieDuPerdant": {
      const pv = ability?.eventPlayerId && g.debutTour?.turn === g.turn.number ? (g.debutTour.joueurs[ability.eventPlayerId]?.pv ?? 0) : 0;
      if (pv > 0) applySpellEffects(g, source, [{ type: "life", who: "you", amount: pv }], targets, legal);
      return true;
    }
    case "siHoteOisif": {
      const hote = nommee("hote");
      if (hote && hote.attackedTurn !== g.turn.number) applySpellEffects(g, source, effect.effets, targets, legal);
      return true;
    }
    case "blesserSelonSesRestees": {
      const n = eventPlayer ? eventPlayer.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!) && g.cards[id]!.attackedTurn !== g.turn.number).length : 0;
      if (n > 0) applySpellEffects(g, source, [{ type: "damage", target: "event", amount: n }], targets, legal);
      return true;
    }
    case "blesserLeJoueurChoisi": {
      const choisi = g.players[(soi ?? g.cards[sourceId])?.chosenPlayers?.[0] ?? c.source.chosenPlayers?.[0] ?? ""];
      const n = ability?.eventAmount ?? 0;
      if (choisi && !choisi.hasConceded && n > 0) applySpellEffects(g, { ...source, ...(ability ? { ability: { ...ability, eventPlayerId: choisi.id } } : {}) }, [{ type: "damage", target: "event", amount: n }], targets, legal);
      return true;
    }
    case "redecouvrir":
      applySpellEffects(g, source, [{ type: "discover", count: ability?.eventAmount ?? 0 }], targets, legal);
      return true;
  }
  return false;
}
