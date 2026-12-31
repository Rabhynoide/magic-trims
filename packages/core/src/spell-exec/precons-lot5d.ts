import { colorsOf, creatureStats, isCreature } from "../combat.js";
import type { Effect } from "../effects.js";
import { matchesCardInHand } from "../effects-match.js";
import { editCard, editCardOf } from "../etat-copie.js";
import { withZoneBatch } from "../reducer-effets.js";
import { lifeLocked } from "../reducer-permanents.js";
import { mouvementsDe } from "../reducer-sorts.js";
import { askReplacementChoice } from "../replacement.js";
import { addRevealed, announceReveal, cardName, createNamedTokens, currentTypeLine, drawCards, emit, gainEnergy, log, moveCardTo, opponentsOf, payLife, plural, sacrificePermanent } from "../reducer.js";
import { nextRandom, shuffleInPlace } from "../rng.js";
import type { CardInstance, CardInstanceId, PlayerId, PlayerState } from "../types.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";
import { devenirCopie } from "./copies.js";
import { resolvingStack } from "./lancer-jouer.js";
import { donnerPermission } from "./permission-exil.js";
import { noterRevelees } from "./revelees.js";

/** Effets de `lecteurs/precons-lot5d.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyPreconsLot5d(c: EffectContext, effect: Effect): boolean {
  if (effect.type !== "preconsLot5d") return false;
  const { g, caster, source, ability, sourceName, legal, state, amountOf } = c;
  const op = effect.op;
  const nom = (id: CardInstanceId) => cardName(g, g.cards[id]!);
  const noms = (ids: CardInstanceId[]) => ids.map(nom).join(", ");
  const porteur = ability?.sourceId ?? source.instanceId;
  /** Les données imprimées de la carte (jamais celles d'une copie qu'elle était). */
  const imprime = (id: CardInstanceId) => g.cardData[g.cards[id]!.copyBaseId ?? g.cards[id]!.cardId];
  /** La ligne de type imprimée de la face avant (une carte double face n'a que celle-ci hors du champ de bataille, 712.8a). */
  const ligne = (id: CardInstanceId) => imprime(id)?.faces?.[0]?.typeLine ?? imprime(id)?.typeLine ?? "";
  const mv = (id: CardInstanceId) => imprime(id)?.manaValue ?? 0;
  const cible = (i: number): CardInstance | undefined => (legal[i] ? c.card(i) : undefined);
  /** La source, si c'est encore l'objet dont la capacité se résout (400.7). */
  const soi = (): CardInstance | undefined => {
    const k = g.cards[porteur];
    return k?.zone === "battlefield" && (ability?.sourceMoves === undefined || (k.moves ?? 0) === ability.sourceMoves) ? k : undefined;
  };
  const vivants = (depuis: PlayerId): PlayerState[] => {
    const i = Math.max(0, g.turnOrder.indexOf(depuis));
    return g.turnOrder.map((_, k) => g.players[g.turnOrder[(i + k) % g.turnOrder.length]!]!).filter((p) => !p.hasConceded);
  };
  const ouiNon = (question: string, oui: string, non: string, conseil: "oui" | "non"): boolean =>
    askReplacementChoice(caster.id, `${sourceName} : ${question}`, [{ id: "oui", label: oui }, { id: "non", label: non }], conseil) === "oui";
  const exiler = (ids: CardInstanceId[]): CardInstanceId[] => {
    const parties = ids.filter((id) => {
      const k = moveCardTo(g, id, "exile", "top");
      if (k.zone === "exile") addRevealed(g, k, g.turnOrder);
      return k.zone === "exile";
    });
    return parties;
  };

  switch (op.op) {
    case "devenirLExilee": {
      const carte = ability?.coutCartes?.find((k) => k.comment === "exilee");
      const moi = soi();
      if (!carte || !moi) return true;
      const avant = devenirCopie(c, editCardOf(g, moi), { dataId: carte.dataId, faceIndex: carte.faceIndex }, { duration: "forever", except: { abilities: op.capacites } });
      log(g, null, `${avant} devient une copie de ${g.cardData[carte.dataId]?.faces?.[carte.faceIndex]?.name ?? g.cardData[carte.dataId]?.name ?? "la créature exilée"}.`);
      return true;
    }
    case "energieOuJouer": {
      const symboles = "{E}".repeat(op.energie);
      const exilee = state.exiledThisWay.find((id) => g.cards[id]?.zone === "exile");
      if (ouiNon(`recevoir ${symboles} ?${exilee ? ` Sinon, tu peux jouer ${nom(exilee)} ce tour.` : ""}`, `Recevoir ${symboles}`, "Pouvoir jouer la carte exilée", exilee ? "non" : "oui")) {
        const n = gainEnergy(g, caster, op.energie);
        log(g, null, `${caster.name} reçoit ${n} {E} (${sourceName}).`);
      } else donnerPermission(c, { type: "permissionExil", from: "thisWay", until: "turn" });
      return true;
    }
    case "junkSiCouleurDuMana": {
      const t = cible(op.target);
      if (t?.zone !== "battlefield" || !colorsOf(g, t).some((k) => ability?.eventCouleurs?.includes(k))) return true;
      createNamedTokens(g, caster, "Junk", 1, false);
      return true;
    }
    case "rendreLaCarteLiee": {
      const id = Object.values(g.cards).find((k) => k.zone === "exile" && k.jetonsLies?.includes(porteur))?.instanceId;
      if (!id) return true;
      const n = nom(id);
      moveCardTo(g, id, "graveyard", "top");
      log(g, null, `${n} est mis(e) dans le cimetière de son propriétaire (${sourceName}).`);
      return true;
    }
    case "lancerGratuitPuisDessous": {
      const t = cible(op.target);
      if (t?.zone !== "exile") return true;
      editCardOf(g, t).castPermission = { free: true, turn: g.turn.number, reason: sourceName, caster: caster.id, dessousInstead: true };
      log(g, null, `${caster.name} peut lancer ${cardName(g, t)} ce tour sans payer son coût de mana (${sourceName}).`);
      return true;
    }
    case "copierUneDuLot": {
      const moi = soi();
      const possibles = (ability?.batch ?? []).filter((id) => g.cards[id] && !g.cards[id]!.isToken && /\b(?:Artifact|Creature)\b/.test(ligne(id)));
      if (!moi || possibles.length === 0) return true;
      // Les valeurs imprimées de la carte, où qu'elle soit partie (elle était visible au cimetière).
      const data = (id: CardInstanceId) => g.cards[id]!.copyBaseId ?? g.cards[id]!.cardId;
      const nomImprime = (id: CardInstanceId) => imprime(id)?.faces?.[0]?.name ?? imprime(id)?.name ?? "";
      const pick = askReplacementChoice(caster.id, `${sourceName} : devenir une copie d'une de ces cartes jusqu'à la fin du tour ?`, [{ id: "non", label: "Ne pas changer" }, ...possibles.map((id) => ({ id, label: nomImprime(id) }))], "non");
      if (pick === "non" || !g.cards[pick]) return true;
      const avant = devenirCopie(c, editCardOf(g, moi), { dataId: data(pick), faceIndex: 0 }, {});
      log(g, null, `${avant} devient une copie de ${nomImprime(pick)} jusqu'à la fin du tour.`);
      return true;
    }
    case "revelerLancerPoserOuPiocher": {
      const id = caster.zones.library[0];
      if (!id) {
        // 608.2 : sans carte à révéler, aucune n'est « encore sur la bibliothèque » : rien n'est pioché.
        log(g, null, `${sourceName} : la bibliothèque de ${caster.name} est vide.`);
        return true;
      }
      addRevealed(g, editCard(g, id), g.turnOrder);
      noterRevelees(g, [id]);
      announceReveal(g, caster.id, [id]);
      log(g, null, `${caster.name} révèle ${nom(id)} du dessus de sa bibliothèque (${sourceName}).`);
      const limite = amountOf(op.limite);
      if (/\bLand\b/.test(ligne(id))) {
        if (ouiNon(`mettre ${nom(id)} sur le champ de bataille engagé ?`, "Le mettre sur le champ de bataille", "Le piocher", "oui")) {
          const n = nom(id);
          moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id, tapped: true });
          log(g, null, `${n} arrive engagé sur le champ de bataille.`);
        }
      } else if (mv(id) <= limite) {
        editCard(g, id).castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, reason: sourceName, caster: caster.id, fromLibrary: true, mvMax: limite };
        g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: id, playerId: caster.id, declined: "stay", sinonPiocher: true };
        return true;
      }
      if (caster.zones.library[0] === id) drawCards(g, caster, 1);
      return true;
    }
    case "poserAvecMarqueurs": {
      const n = amountOf(op.nombre);
      const possibles = caster.zones.hand.filter((id) => matchesCardInHand(g, g.cards[id]!, op.filtre, caster.id));
      const [id] = choisir(c, caster.id, `${sourceName} : quelle carte mettre sur le champ de bataille ?`, possibles, 1, { min: 0, secret: true, conseil: mv });
      if (!id) return true;
      if (n > 0) editCard(g, id).enterExtraCounters = [...(g.cards[id]!.enterExtraCounters ?? []), ...op.marqueurs.map((m) => ({ kind: m.sorte, n, ifType: m.siType }))];
      const k = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      log(g, null, `${caster.name} met ${cardName(g, k)} de sa main sur le champ de bataille (${sourceName}).`);
      return true;
    }
    case "sacrifieeRevientALaFin": {
      const id = ability?.coutCartes?.find((k) => k.comment === "sacrifiee")?.id;
      const k = id ? g.cards[id] : undefined;
      // 400.7j : la carte est cherchée là où le sacrifice l'a mise, une zone publique.
      if (!k || k.isToken || (k.zone !== "graveyard" && k.zone !== "exile")) return true;
      const passee = g.turn.step === "end" || g.turn.step === "cleanup";
      const suivant = vivants(g.turn.activePlayerId).filter((p) => p.id !== g.turn.activePlayerId)[0]?.id;
      (g.delayedTriggers ??= []).push({
        text: "At the beginning of the end step, return that card to the battlefield under its owner's control.",
        sourceId: porteur, controllerId: caster.id, cardId: k.instanceId, step: "end", zone: k.zone,
        playerId: passee ? (g.extraTurns?.at(-1) ?? suivant ?? g.turn.activePlayerId) : g.turn.activePlayerId,
        mouvements: mouvementsDe(g, [k.instanceId]),
      });
      log(g, null, `${cardName(g, k)} reviendra sur le champ de bataille au début de la prochaine étape de fin.`);
      return true;
    }
    case "payerSaValeurEnVie": {
      state.optionalDone = false;
      const k = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      // Partie du cimetière : « it » n'est plus là, payer ne servirait à rien.
      if (!k || k.zone !== "graveyard" || (ability?.eventCardMoves !== undefined && (k.moves ?? 0) !== ability.eventCardMoves)) return true;
      const n = mv(k.instanceId);
      if (n > caster.life || (n > 0 && lifeLocked(g, caster.id))) return true;
      if (!ouiNon(`payer ${n} PV pour mettre ${cardName(g, k)} sur le champ de bataille sous ton contrôle ?`, `Payer ${n} PV`, "Ne pas payer", caster.life - n >= 10 ? "oui" : "non")) return true;
      payLife(g, caster, n);
      if (n > 0) log(g, null, `${caster.name} paie ${n} PV (${caster.life} PV) (${sourceName}).`);
      state.optionalDone = true;
      return true;
    }
    case "exilerJusquAUnSort": {
      const trouvees: CardInstanceId[] = [];
      const adversaires = new Set(opponentsOf(g, caster.id).map((p) => p.id));
      for (const p of vivants(g.turn.activePlayerId).filter((x) => adversaires.has(x.id))) {
        const exilees: CardInstanceId[] = [];
        while (p.zones.library.length > 0) {
          const id = p.zones.library[0]!;
          const sort = !/\bLand\b/.test(ligne(id));
          const [partie] = exiler([id]);
          if (partie) exilees.push(partie);
          if (partie && sort) trouvees.push(partie);
          if (sort || p.zones.library[0] === id) break;
        }
        log(g, null, `${p.name} exile ${plural(exilees.length, "carte")} du dessus de sa bibliothèque : ${noms(exilees) || "aucune"} (${sourceName}).`);
      }
      state.exiledThisWay = trouvees;
      delete state.revealHits;
      return true;
    }
    case "exilerSelonForceChezProprietaire": {
      const morte = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      const p = g.players[morte?.ownerId ?? ability?.eventOwnerId ?? ability?.eventControllerId ?? ""];
      const n = Math.max(0, ability?.eventStats?.power ?? 0);
      state.exiledThisWay = [];
      delete state.revealHits;
      if (!p || p.hasConceded || n === 0) return true;
      state.exiledThisWay = exiler(p.zones.library.slice(0, n));
      log(g, null, `${sourceName} : ${plural(state.exiledThisWay.length, "carte")} du dessus de la bibliothèque de ${p.name} exilée(s) : ${noms(state.exiledThisWay) || "aucune"}.`);
      return true;
    }
    case "exilerSonDessus": {
      const p = c.eventPlayer;
      const id = p?.zones.library[0];
      if (!p || !id || p.hasConceded) return true;
      const [partie] = exiler([id]);
      if (!partie) return true;
      const k = editCard(g, partie);
      k.exiledWith = porteur;
      if (ability?.sourceMoves !== undefined) k.exiledWithMoves = ability.sourceMoves;
      log(g, null, `${p.name} exile ${cardName(g, k)} du dessus de sa bibliothèque (${sourceName}).`);
      return true;
    }
    case "souder": {
      const [artefact, carte] = [cible(0), cible(1)];
      if (artefact?.zone !== "battlefield" || carte?.zone !== "graveyard" || carte.ownerId !== artefact.controllerId) {
        log(g, null, `${sourceName} : une des deux cibles n'est plus légale, rien ne se passe.`);
        return true;
      }
      const joueur = g.players[artefact.controllerId]!;
      const [a, b] = [cardName(g, artefact), cardName(g, carte)];
      withZoneBatch(g, () => {
        const parti = sacrificePermanent(g, artefact);
        const k = moveCardTo(g, carte.instanceId, "battlefield", "top", { controllerId: joueur.id });
        log(g, null, `${joueur.name} ${parti ? `sacrifie ${a} et ` : ""}renvoie ${b} sur le champ de bataille (${sourceName}).`);
        return k;
      });
      return true;
    }
    case "controlesCroises": {
      const [a, b] = [0, 1].map((i) => (legal[i] ? c.player(i) : undefined));
      if (!a || !b || a.hasConceded || b.hasConceded) return true;
      (g.turnControlPending ??= []).push({ controllerId: a.id, controlledId: b.id }, { controllerId: b.id, controlledId: a.id });
      log(g, null, `${a.name} contrôlera ${b.name} pendant son prochain tour, et ${b.name} contrôlera ${a.name} pendant le sien (${sourceName}).`);
      return true;
    }
    case "manifesterLeCimetiere": {
      const p = legal[op.target] ? c.player(op.target) : undefined;
      if (!p) return true;
      const pile = p.zones.graveyard.filter((id) => /\bCreature\b/.test(ligne(id)));
      log(g, null, `${caster.name} exile face cachée ${plural(pile.length, "carte")} de créature du cimetière de ${p.name}.`);
      withZoneBatch(g, () => pile.forEach((id) => moveCardTo(g, id, "exile", "top", { faceDown: true })));
      const enExil = pile.filter((id) => g.cards[id]?.zone === "exile");
      // Mélangée : personne ne sait quelle carte est laquelle avant qu'elles soient manifestées, une à une dans cet ordre (701.40e).
      g.rngState = shuffleInPlace(enExil, g.rngState);
      for (const id of enExil) {
        const k = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id, faceDown: true });
        k.revealedTo = [caster.id];
        k.manifested = "manifest";
      }
      if (enExil.length > 0) log(g, null, `${caster.name} mélange ces cartes et les manifeste (${sourceName}).`);
      return true;
    }
    case "troisPiles": {
      const ordre = vivants(caster.id);
      const piles = ordre.map((p) => {
        const tous = [...p.zones.battlefield];
        const taille = Math.ceil(tous.length / 3);
        const une = (n: number, reste: CardInstanceId[]) => {
          let k = 0;
          return choisir(c, p.id, `${sourceName} : pile ${n} sur 3 (le reste ira dans ${n === 1 ? "les deux autres" : "la dernière"})`, reste, reste.length, { min: 0, arret: () => ++k > taille });
        };
        const a = une(1, tous);
        const b = une(2, tous.filter((id) => !a.includes(id)));
        const trois = [a, b, tous.filter((id) => !a.includes(id) && !b.includes(id))];
        log(g, null, `${p.name} fait trois piles : ${trois.map((l) => noms(l) || "rien").join(" / ")}.`);
        return trois;
      });
      const perdues = ordre.flatMap((p, i) => {
        const r = nextRandom(g.rngState);
        g.rngState = r.state;
        emit(g, { type: "action", action: "hasard", playerId: p.id });
        const n = Math.floor(r.value * 3);
        const pile = piles[i]![n]!;
        log(g, null, `Au hasard, ${p.name} sacrifie sa pile ${n + 1} : ${noms(pile) || "rien"}.`);
        return pile;
      });
      withZoneBatch(g, () => perdues.forEach((id) => g.cards[id]?.zone === "battlefield" && sacrificePermanent(g, g.cards[id]!)));
      return true;
    }
    case "exilerSelonRevelee": {
      const t = cible(op.target);
      if (t?.zone !== "battlefield" || source.revelee === undefined) return true;
      if (creatureStats(g, t).power > source.revelee.power) {
        log(g, null, `${sourceName} : ${cardName(g, t)} a une force supérieure à celle de la carte révélée (${source.revelee.power}).`);
        return true;
      }
      const n = cardName(g, t);
      moveCardTo(g, t.instanceId, "exile", "top");
      log(g, null, `${n} est exilé(e) (${sourceName}).`);
      return true;
    }
    case "exilerSousLaRevelee": {
      const seuil = source.revelee?.manaValue ?? 0;
      const vises = g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).filter((id) => {
        const k = g.cards[id]!;
        return (isCreature(g, k) || /\bPlaneswalker\b/.test(currentTypeLine(g, k))) && (k.faceDown ? 0 : (g.cardData[k.cardId]?.manaValue ?? 0)) < seuil;
      });
      log(g, null, `${sourceName} exile les créatures et planeswalkers de valeur de mana inférieure à ${seuil} : ${noms(vises) || "aucun"}.`);
      withZoneBatch(g, () => vises.forEach((id) => moveCardTo(g, id, "exile", "top")));
      return true;
    }
    default: {
      const jamais: never = op;
      return jamais;
    }
  }
}
