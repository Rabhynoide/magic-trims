import { creatureStats, isCreature } from "../combat.js";
import type { Effect } from "../effects.js";
import { editCard, editCardOf } from "../etat-copie.js";
import { withZoneBatch } from "../reducer-effets.js";
import { mouvementsDe } from "../reducer-sorts.js";
import { askReplacementChoice } from "../replacement.js";
import { addCounters, addRevealed, announceReveal, applySpellEffects, cardName, changeLife, createNamedTokens, discardCards, drawCards, emit, log, moveCardTo, opponentsOf, plural, sacrificePermanent } from "../reducer.js";
import { SECTEURS, type Secteur, nomDuSecteur } from "../secteurs.js";
import { sacrifiables } from "../statics-divers.js";
import type { CardInstance, CardInstanceId, PlayerId, PlayerState } from "../types.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";
import { devenirCopie } from "./copies.js";
import { auHasard } from "./defausse.js";
import { creerJetonsCopies, valeursEvenement } from "./jetons-copies.js";
import { resolvingStack } from "./lancer-jouer.js";
import { noterRevelees } from "./revelees.js";

/** Effets de `lecteurs/precons-lot5f.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyPreconsLot5f(c: EffectContext, effect: Effect): boolean {
  if (effect.type !== "preconsLot5f") return false;
  const { g, caster, source, ability, sourceName, targets, legal, state } = c;
  const op = effect.op;
  const nom = (id: CardInstanceId) => cardName(g, g.cards[id]!);
  const noms = (ids: CardInstanceId[]) => ids.map(nom).join(", ");
  const porteur = ability?.sourceId ?? source.instanceId;
  /** La ligne de type de la carte hors du champ de bataille : une carte double face n'a que sa face avant (712.8a). */
  const ligne = (id: CardInstanceId) => {
    const d = g.cardData[g.cards[id]!.copyBaseId ?? g.cards[id]!.cardId];
    return d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "";
  };
  const mv = (id: CardInstanceId) => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
  const cible = (i: number): CardInstance | undefined => (legal[i] ? c.card(i) : undefined);
  /** La source, si c'est encore l'objet dont la capacité se résout (400.7). */
  const soi = (): CardInstance | undefined => {
    const k = g.cards[porteur];
    return k?.zone === "battlefield" && (ability?.sourceMoves === undefined || (k.moves ?? 0) === ability.sourceMoves) ? k : undefined;
  };
  /** Les joueurs en jeu, dans l'ordre du tour à partir de celui-ci. */
  const vivants = (depuis: PlayerId): PlayerState[] => {
    const i = Math.max(0, g.turnOrder.indexOf(depuis));
    return g.turnOrder.map((_, k) => g.players[g.turnOrder[(i + k) % g.turnOrder.length]!]!).filter((p) => !p.hasConceded);
  };
  /** Les adversaires, dans l'ordre du tour à partir du joueur actif (101.4) ou de celui-ci. */
  const adversaires = (depuis: PlayerId = g.turn.activePlayerId): PlayerState[] => {
    const eux = new Set(opponentsOf(g, caster.id).map((p) => p.id));
    return vivants(depuis).filter((p) => eux.has(p.id));
  };
  const reveler = (ids: CardInstanceId[], qui: PlayerId) => {
    for (const id of ids) addRevealed(g, editCard(g, id), g.turnOrder);
    noterRevelees(g, ids);
    announceReveal(g, qui, ids);
  };

  switch (op.op) {
    case "proprietairesPerdent": {
      if (g.pendingCast) g.pendingCast = { ...g.pendingCast, copier: { joueur: caster.id, fois: 0, lances: [], perte: { source: sourceName } } };
      return true;
    }
    case "lancerUneMeulee": {
      // 701.17c : une carte meulée partie ailleurs qu'au cimetière (Rest in Peace) se retrouve encore dans une zone publique.
      const ids = (state.milledThisWay ?? []).filter((id) => (g.cards[id]?.zone === "graveyard" || (g.cards[id]?.zone === "exile" && !g.cards[id]!.faceDown)) && (g.cardData[g.cards[id]!.cardId]?.faces ?? [{ typeLine: ligne(id) }]).some((f) => !/\bLand\b/.test(f.typeLine)));
      // Un seul sort : le lancer retire la permission des autres (`consumeOneOf`).
      const groupe = `${source.instanceId}:${g.turn.number}:${ids.join(",")}`;
      for (const id of ids) editCard(g, id).castPermission = { free: false, turn: g.turn.number, reason: sourceName, caster: caster.id, oneOf: groupe };
      if (ids.length > 0) log(g, null, `${caster.name} peut lancer ce tour un sort parmi ${noms(ids)} (${sourceName}).`);
      return true;
    }
    case "exilerPuisLancer": {
      const lui = legal[op.target] ? c.player(op.target) : undefined;
      if (!lui) return true;
      const exilees: CardInstanceId[] = [];
      let trouvee: CardInstanceId | undefined;
      while (lui.zones.library.length > 0 && !trouvee) {
        const id = lui.zones.library[0]!;
        const convient = /\b(?:Instant|Sorcery|Creature)\b/.test(ligne(id));
        const k = moveCardTo(g, id, "exile", "top");
        if (k.zone === "exile") {
          addRevealed(g, k, g.turnOrder);
          exilees.push(k.instanceId);
          if (convient) trouvee = k.instanceId;
        } else if (convient || lui.zones.library[0] === id) break;
      }
      state.exiledThisWay.push(...exilees);
      log(g, null, `${lui.name} exile ${plural(exilees.length, "carte")} du dessus de sa bibliothèque : ${noms(exilees) || "aucune"} (${sourceName}).`);
      if (!trouvee) return true;
      editCard(g, trouvee).castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, reason: sourceName, caster: caster.id, gainsSiCreature: structuredClone(op.gains) };
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: trouvee, playerId: caster.id, declined: "stay" };
      log(g, null, `${caster.name} peut lancer ${nom(trouvee)} sans payer son coût de mana (${sourceName}).`);
      return true;
    }
    case "reflexeCopierUneExilee": {
      const exilees = state.exiledThisWay.filter((id) => g.cards[id]?.zone === "exile");
      if (exilees.length === 0) return true;
      const parmi = Object.fromEntries(exilees.filter((id) => /\bCreature\b/.test(ligne(id))).map((id) => [id, g.cards[id]!.moves ?? 0]));
      applySpellEffects(g, source, [{ type: "reflexive", effects: { targets: [{ label: "carte de créature exilée ainsi", exiledFaceUp: true, exileesAinsi: parmi, upTo: true }], effects: [{ type: "preconsLot5f", op: { op: "jetonCopieDeLaCible", target: 0, except: op.except } }], unknown: [] } }], [], []);
      return true;
    }
    case "jetonCopieDeLaCible": {
      const t = cible(op.target);
      if (t?.zone === "exile") creerJetonsCopies(c, { dataId: t.cardId, faceIndex: 0 }, { except: op.except });
      return true;
    }
    case "chaqueAdversaireChoisitUneMorte": {
      const choisies: CardInstanceId[] = [];
      for (const p of adversaires(caster.id)) {
        const possibles = caster.zones.graveyard.filter((id) => !choisies.includes(id) && /\bCreature\b/.test(ligne(id)));
        const [id] = choisir(c, p.id, `${sourceName} : quelle carte de créature ${caster.name} remet-il sur le champ de bataille ?`, possibles, 1, { conseil: (x) => -mv(x) });
        if (!id) break;
        choisies.push(id);
        log(g, null, `${p.name} choisit ${nom(id)}.`);
      }
      withZoneBatch(g, () => {
        for (const id of choisies) {
          const n = nom(id);
          if (moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id }).zone === "battlefield") log(g, null, `${n} revient sur le champ de bataille sous le contrôle de ${caster.name}.`);
        }
      });
      return true;
    }
    case "copiesProvoqueesPourChacun": {
      const valeurs = valeursEvenement(c);
      if (!valeurs) return true;
      for (const p of adversaires()) {
        for (const id of creerJetonsCopies(c, valeurs, { createur: p })) {
          if (g.cards[id]?.zone === "battlefield") editCard(g, id).goadedForever = [caster.id];
        }
      }
      return true;
    }
    case "argentAmisSecrets": {
      const choix = adversaires().map((p) => {
        const quoi = askReplacementChoice(p.id, `${sourceName} : que choisis-tu ? (${caster.name} et toi le recevez chacun)`, [
          { id: "argent", label: "L'argent : un Trésor chacun" },
          { id: "amis", label: "Les amis : un jeton Citoyen 1/1 chacun" },
          { id: "secrets", label: "Les secrets : une carte chacun" },
        ], "secrets");
        log(g, null, `${p.name} choisit ${quoi === "argent" ? "l'argent" : quoi === "amis" ? "les amis" : "les secrets"} (${sourceName}).`);
        return { p, quoi };
      });
      for (const { p } of choix.filter((x) => x.quoi === "argent")) for (const q of [caster, p]) createNamedTokens(g, q, "Treasure", 1, false);
      for (const { p } of choix.filter((x) => x.quoi === "amis")) c.makeTokens(op.jeton, [caster, p], 1, false);
      for (const { p } of choix.filter((x) => x.quoi === "secrets")) for (const q of [caster, p]) drawCards(g, q, 1);
      return true;
    }
    case "piocherPuisDefausserAuHasard": {
      const eux = new Set([caster.id, ...(ability?.joueursAttaques ?? [])]);
      const joueurs = vivants(g.turn.activePlayerId).filter((p) => eux.has(p.id));
      for (const p of joueurs) drawCards(g, p, 1);
      // 701.9b : tirées au hasard, puis défaussées en même temps.
      const tirees = joueurs.filter((p) => !p.hasConceded).map((p) => ({ p, id: auHasard(c, p.zones.hand, 1)[0] }));
      const noms = tirees.map(({ id }) => (id ? nom(id) : ""));
      discardCards(g, tirees.flatMap(({ id }) => id ?? []));
      tirees.forEach(({ p, id }, i) => {
        if (!id) return;
        log(g, null, `${p.name} défausse ${noms[i]!} (au hasard).`);
        emit(g, { type: "action", action: "hasard", playerId: p.id });
      });
      state.discardedThisWay = tirees.flatMap(({ id }) => id ?? []);
      return true;
    }
    case "tresorParCreatureQuiABlesse": {
      const faits = g.journalTour?.turn === g.turn.number ? g.journalTour.faits : [];
      const elles = new Set(faits.filter((f) => f.k === "blesse" && f.genre === "combat" && !f.face && f.p === caster.id).map((f) => `${f.id}:${f.objet}`));
      if (elles.size > 0) createNamedTokens(g, caster, "Treasure", elles.size, false);
      return true;
    }
    case "perdreOuSacrifier": {
      const n = ability?.eventAmount ?? 0;
      const k = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      // Le contrôleur de la source à la résolution, ou le dernier connu (608.2h).
      const lui = g.players[(k?.zone === "battlefield" || k?.zone === "stack" ? k.controllerId : k?.lastKnown?.controllerId) ?? ability?.eventPlayerId ?? ""] ?? g.players[ability?.eventPlayerId ?? ""];
      if (!lui || lui.hasConceded || n <= 0) return true;
      const siens = sacrifiables(g, caster.id, lui.id, [...lui.zones.battlefield]);
      const sacrifie = siens.length >= n && askReplacementChoice(lui.id, `${sourceName} : perdre ${n} PV ou sacrifier ${plural(n, "permanent")} ?`, [{ id: "vie", label: `Perdre ${n} PV` }, { id: "sacrifice", label: `Sacrifier ${plural(n, "permanent")}` }], lui.life <= n ? "sacrifice" : "vie") === "sacrifice";
      if (!sacrifie) {
        changeLife(g, lui.id, -n);
        log(g, null, `${lui.name} perd ${n} PV (${sourceName}).`);
        return true;
      }
      const pris = choisir(c, lui.id, `${sourceName} : quel permanent sacrifier ?`, siens, n, { conseil: (id) => (g.cards[id]!.isToken ? 1 : 0) - mv(id) });
      withZoneBatch(g, () => {
        for (const id of pris) {
          const x = nom(id);
          if (g.cards[id]?.zone === "battlefield" && sacrificePermanent(g, g.cards[id]!)) log(g, null, `${lui.name} sacrifie ${x} (${sourceName}).`);
        }
      });
      return true;
    }
    case "unSortDuCimetiere": {
      caster.sortsDuCimetiere = [...(caster.sortsDuCimetiere ?? []).filter((p) => p.turn === g.turn.number), { turn: g.turn.number, types: op.types, sourceName }];
      log(g, null, `${caster.name} peut lancer ce tour un sort de créature depuis son cimetière (${sourceName}).`);
      return true;
    }
    case "pilesDesExilees": {
      const visees = targets.flatMap((t, i) => (t.kind === "card" && legal[i] && g.cards[t.id]?.zone === "graveyard" ? [t.id] : []));
      const exilees: CardInstanceId[] = [];
      withZoneBatch(g, () => {
        for (const id of visees) if (moveCardTo(g, id, "exile", "top").zone === "exile") exilees.push(id);
      });
      state.exiledThisWay.push(...exilees);
      log(g, null, `${noms(exilees) || "Aucune carte"} : en exil (${sourceName}).`);
      if (exilees.length === 0) return true;
      const eux = adversaires();
      const lui = eux.length <= 1 ? eux[0] : g.players[askReplacementChoice(caster.id, `${sourceName} : quel adversaire fait les deux piles ?`, eux.map((p) => ({ id: p.id, label: p.name })), eux[0]!.id)];
      // Le conseil : deux piles de valeur proche, la carte la plus chère d'un côté.
      const total = exilees.reduce((s, id) => s + mv(id), 0);
      let pris = 0;
      const une = lui ? choisir(c, lui.id, `${sourceName} : les cartes de la première pile (les autres forment la seconde)`, exilees, exilees.length, { min: 0, conseil: mv, arret: (suivante) => pris + mv(suivante) > total / 2 + 1 || ((pris += mv(suivante)), false) }) : [];
      const deux = exilees.filter((id) => !une.includes(id));
      if (lui) log(g, null, `${lui.name} fait deux piles : ${noms(une) || "aucune carte"} / ${noms(deux) || "aucune carte"}.`);
      const poids = (pile: CardInstanceId[]) => pile.reduce((s, id) => s + 1 + mv(id), 0);
      const gardee = askReplacementChoice(caster.id, `${sourceName} : quelle pile mettre sur le champ de bataille ?`, [{ id: "une", label: noms(une) || "Pile vide" }, { id: "deux", label: noms(deux) || "Pile vide" }], poids(une) >= poids(deux) ? "une" : "deux") === "une" ? une : deux;
      withZoneBatch(g, () => {
        for (const id of exilees) {
          const n = nom(id);
          const k = moveCardTo(g, id, gardee.includes(id) ? "battlefield" : "graveyard", "top", gardee.includes(id) ? { controllerId: caster.id } : {});
          log(g, null, k.zone === "battlefield" ? `${n} arrive sur le champ de bataille sous le contrôle de ${caster.name}.` : `${n} retourne dans le cimetière de son propriétaire.`);
        }
      });
      return true;
    }
    case "revelerPourDevenirCopie": {
      const id = caster.zones.library[0];
      if (!id) return true;
      const creature = /\bCreature\b/.test(ligne(id));
      // Question cachée : les autres joueurs ne savent pas s'il y avait une créature.
      if (askReplacementChoice(caster.id, `${sourceName} : révéler ${nom(id)}, la carte du dessus de ta bibliothèque ?`, [{ id: "oui", label: creature ? `La révéler et en devenir une copie` : "La révéler" }, { id: "non", label: "Ne pas la révéler" }], creature && mv(id) >= 3 ? "oui" : "non", true) !== "oui") return true;
      reveler([id], caster.id);
      log(g, null, `${caster.name} révèle ${nom(id)} du dessus de sa bibliothèque (${sourceName}).`);
      const moi = soi();
      if (!creature || !moi) return true;
      const copiee = nom(id);
      const avant = devenirCopie(c, editCardOf(g, moi), { dataId: g.cards[id]!.cardId, faceIndex: 0 }, { except: op.except });
      log(g, null, `${avant} devient une copie de ${copiee} jusqu'à la fin du tour.`);
      return true;
    }
    case "revelerAuHasardPuisExiler": {
      const lui = legal[op.target] ? c.player(op.target) : undefined;
      const [id] = lui ? auHasard(c, lui.zones.hand, 1) : [];
      if (!lui || !id) return true;
      emit(g, { type: "action", action: "hasard", playerId: lui.id });
      reveler([id], lui.id);
      log(g, null, `${lui.name} révèle ${nom(id)} au hasard de sa main (${sourceName}).`);
      if (!/\b(?:Instant|Sorcery)\b/.test(ligne(id))) return true;
      const k = moveCardTo(g, id, "exile", "top");
      if (k.zone !== "exile") return true;
      addRevealed(g, k, g.turnOrder);
      state.exiledThisWay.push(k.instanceId);
      editCardOf(g, k).castPermission = { free: true, turn: g.turn.number, reason: sourceName, caster: caster.id, lasting: true };
      // Lancée, la carte change de zone : la capacité retardée ne la retrouve plus (400.7).
      const passee = g.turn.step === "end" || g.turn.step === "cleanup";
      const suivant = vivants(g.turn.activePlayerId).filter((p) => p.id !== g.turn.activePlayerId)[0]?.id;
      (g.delayedTriggers ??= []).push({
        text: "At the beginning of the end step, return that card to its owner's hand.",
        sourceId: porteur, controllerId: caster.id, cardId: k.instanceId, step: "end", zone: "exile",
        playerId: passee ? (g.extraTurns?.at(-1) ?? suivant ?? g.turn.activePlayerId) : g.turn.activePlayerId,
        mouvements: mouvementsDe(g, [k.instanceId]),
      });
      log(g, null, `${cardName(g, k)} est exilé(e) : ${caster.name} peut la lancer sans payer son coût de mana, sinon elle revient en main à la prochaine étape de fin.`);
      return true;
    }
    case "duelPourLesCibles": {
      const cartes = vivants(g.turn.activePlayerId).flatMap((p) => (p.zones.library[0] ? [{ p, id: p.zones.library[0] }] : []));
      for (const { p, id } of cartes) {
        reveler([id], p.id);
        log(g, null, `${p.name} révèle ${nom(id)} (valeur de mana ${mv(id)}).`);
      }
      const max = Math.max(-1, ...cartes.map(({ id }) => mv(id)));
      const premiers = cartes.filter(({ id }) => mv(id) === max);
      const objet = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (premiers.length !== 1) {
        log(g, null, `${sourceName} : égalité, les cibles ne changent pas.`);
        return true;
      }
      if (objet?.zone !== "stack" || (objet.targets?.length ?? 0) === 0) return true;
      const k = editCardOf(g, objet);
      k.newTargets = true;
      k.retargetBy = premiers[0]!.p.id;
      k.retargetSaufNom = sourceName;
      log(g, null, `${premiers[0]!.p.name} peut changer les cibles de ${cardName(g, k)} (${sourceName}).`);
      return true;
    }
    case "exilerChezUnAdversaire": {
      // 101.3 : une bibliothèque vide n'a pas de carte du dessus ; toutes vides, la pioche reste remplacée.
      const eux = adversaires().filter((p) => p.zones.library.length > 0);
      if (eux.length === 0) return true;
      const conseil = [...eux].sort((a, b) => b.zones.library.length - a.zones.library.length)[0]!;
      const lui = eux.length === 1 ? eux[0]! : g.players[askReplacementChoice(caster.id, `${sourceName} : de quelle bibliothèque exiler la carte du dessus ?`, eux.map((p) => ({ id: p.id, label: p.name })), conseil.id)]!;
      const k = moveCardTo(g, lui.zones.library[0]!, "exile", "top", { faceDown: true });
      log(g, null, `${caster.name} exile face cachée la carte du dessus de la bibliothèque de ${lui.name} (${sourceName}).`);
      if (k.zone !== "exile") return true;
      const exilee = editCardOf(g, k);
      exilee.exiledWith = porteur;
      exilee.exiledWithMoves = g.cards[porteur]?.moves ?? 0;
      exilee.exiledBy = caster.id;
      exilee.revealedTo = [caster.id];
      return true;
    }
    case "blocageParSecteur": {
      g.blocageParSecteur = { turn: g.turn.number };
      log(g, null, `Ce tour, les créatures d'un secteur ne peuvent être bloquées que par des créatures du même secteur (${sourceName}).`);
      return true;
    }
    case "surLeSecteur": {
      const elles = (s: Secteur) => c.allMatching({ types: ["creature"], notTypes: [] }).filter((k) => k.secteur === s && isCreature(g, k));
      const allies = new Set([caster.id, ...vivants(caster.id).filter((p) => !adversaires().some((a) => a.id === p.id)).map((p) => p.id)]);
      const signe = op.faire === "marqueur" ? 1 : -1;
      const interet = (s: Secteur) => elles(s).reduce((n, k) => n + (allies.has(k.controllerId) ? signe : -signe) * (op.faire === "marqueur" ? 1 : 1 + Math.max(0, creatureStats(g, k).power)), 0);
      const conseil = [...SECTEURS].sort((a, b) => interet(b) - interet(a))[0]!;
      const s = askReplacementChoice(caster.id, `${sourceName} : quel secteur ?`, SECTEURS.map((x) => ({ id: x, label: `${nomDuSecteur(x)} (${elles(x).map((k) => cardName(g, k)).join(", ") || "aucune créature"})` })), conseil) as Secteur;
      log(g, null, `${caster.name} choisit le secteur ${nomDuSecteur(s).toLowerCase()} (${sourceName}).`);
      const visees = elles(s);
      withZoneBatch(g, () => {
        for (const k of visees) {
          if (op.faire === "detruire") c.destroy(k);
          else if (g.cards[k.instanceId]?.zone === "battlefield") addCounters(g, editCard(g, k.instanceId), "+1/+1", 1);
        }
      });
      return true;
    }
  }
}
