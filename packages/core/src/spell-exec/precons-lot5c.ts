import { creatureStats, isCreature, protectedFromObject } from "../combat.js";
import type { Effect } from "../effects.js";
import { editCard, editCardOf } from "../etat-copie.js";
import { avecPoseur } from "../reducer-marqueurs.js";
import { withZoneBatch } from "../reducer-effets.js";
import { askReplacementChoice } from "../replacement.js";
import {
  addCounters, addRevealed, announceReveal, cardName, changeLife, dealDamage, drawCards, giveControl, log, moveCardTo, opponentsOf, plural, sacrificePermanent, shuffleLibrary,
} from "../reducer.js";
import { cardTypeLine } from "../statics.js";
import type { CardInstance, CardInstanceId, PlayerId, PlayerState } from "../types.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";
import { devenirCopie } from "./copies.js";
import { copierSort } from "./copies-sorts.js";
import { resolvingStack } from "./lancer-jouer.js";
import { attachByEffect } from "./modifications.js";
import { noterRevelees } from "./revelees.js";

/** Effets de `lecteurs/precons-lot5c.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyPreconsLot5c(c: EffectContext, effect: Effect): boolean {
  if (effect.type !== "preconsLot5c") return false;
  const { g, caster, source, ability, sourceName, targets, legal, state } = c;
  const op = effect.op;
  const nom = (id: CardInstanceId) => cardName(g, g.cards[id]!);
  const porteur = ability?.sourceId ?? source.instanceId;
  const imprime = (id: CardInstanceId) => g.cardData[g.cards[id]!.cardId];
  /** La ligne de type imprimée de la face avant (une carte double face n'a que celle-ci hors du champ de bataille, 712.8a). */
  const ligne = (id: CardInstanceId) => imprime(id)?.faces?.[0]?.typeLine ?? imprime(id)?.typeLine ?? "";
  const mv = (id: CardInstanceId) => imprime(id)?.manaValue ?? 0;
  const cible = (i: number): CardInstance | undefined => (legal[i] ? c.card(i) : undefined);
  const enJeu = (id: CardInstanceId | undefined): CardInstance | undefined => (id && g.cards[id]?.zone === "battlefield" ? g.cards[id] : undefined);
  const force = (id: CardInstanceId) => creatureStats(g, g.cards[id]!).power;
  /** Les adversaires encore en jeu, dans l'ordre du tour, à partir du joueur actif (101.4). */
  const adversaires = (): PlayerState[] => {
    const i = Math.max(0, g.turnOrder.indexOf(g.turn.activePlayerId));
    const siens = opponentsOf(g, caster.id).map((p) => p.id);
    return g.turnOrder.map((_, k) => g.players[g.turnOrder[(i + k) % g.turnOrder.length]!]!).filter((p) => siens.includes(p.id) && !p.hasConceded);
  };
  const ouiNon = (p: PlayerId, question: string, oui: string, non: string, conseil: "oui" | "non"): boolean =>
    askReplacementChoice(p, `${sourceName} : ${question}`, [{ id: "oui", label: oui }, { id: "non", label: non }], conseil) === "oui";
  /** Lancer pendant la résolution sans payer le coût de mana (608.2g). */
  const permettre = (id: CardInstanceId, qui: PlayerId) => {
    editCard(g, id).castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, reason: sourceName, caster: qui };
  };

  switch (op.op) {
    case "blessuresEgales": {
      const joueur = op.chez === undefined ? undefined : legal[op.chez] ? c.player(op.chez) : undefined;
      if (op.chez !== undefined && !joueur) return true;
      const vises = joueur
        ? joueur.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!)).map((id) => ({ kind: "card" as const, id }))
        : targets.filter((_, i) => legal[i]);
      if (vises.length === 0) return true;
      const n = Math.floor(c.x / vises.length);
      if (n <= 0) {
        log(g, null, `${sourceName} : ${plural(c.x, "blessure")} à diviser entre ${vises.length} cibles, aucune n'est infligée.`);
        return true;
      }
      for (const t of vises) state.dealt += dealDamage(g, sourceName, t, n, c.damageFrom);
      return true;
    }
    case "copierLaRevelee": {
      const id = state.top?.hits[0];
      const soi = enJeu(porteur);
      if (!id || !soi || !g.cards[id]) return true;
      const avant = devenirCopie(c, editCardOf(g, soi), { dataId: g.cards[id]!.cardId, faceIndex: 0 }, {});
      log(g, null, `${avant} devient une copie de ${nom(id)} jusqu'à la fin du tour.`);
      return true;
    }
    case "piocherOuRenvoyer": {
      const ordre = adversaires().map((p) => p.id);
      const visees = targets.flatMap((t, i) => (t.kind === "card" && legal[i] && enJeu(t.id) ? [t.id] : [])).sort((a, b) => ordre.indexOf(g.cards[a]!.controllerId) - ordre.indexOf(g.cards[b]!.controllerId));
      const renvoyees: CardInstanceId[] = [];
      let pioches = 0;
      for (const id of visees) {
        const p = g.players[g.cards[id]!.controllerId]!;
        const pioche = ouiNon(p.id, `faire piocher une carte à ${caster.name} pour garder ${nom(id)} ?`, `${caster.name} pioche une carte`, `Renvoyer ${nom(id)} en main`, mv(id) >= 3 ? "oui" : "non");
        if (pioche) pioches++;
        else renvoyees.push(id);
        log(g, null, `${p.name} choisit ${pioche ? `de faire piocher ${caster.name}` : `de laisser renvoyer ${nom(id)}`}.`);
      }
      if (pioches > 0) drawCards(g, caster, pioches);
      withZoneBatch(g, () => {
        for (const id of renvoyees) {
          if (!enJeu(id)) continue;
          const n = nom(id);
          moveCardTo(g, id, "hand", "top");
          log(g, null, `${n} retourne dans la main de son propriétaire.`);
        }
      });
      return true;
    }
    case "memesMarqueurs": {
      const p = c.eventPlayer;
      const soi = enJeu(porteur);
      if (!p || !soi || p.hasConceded) return true;
      // 122.6 : c'est l'adversaire qui met les marqueurs ; un autre Bold Plagiarist en face ne se déclenche donc pas.
      avecPoseur(p.id, () => {
        for (const [kind, n] of Object.entries(ability?.eventCounters ?? {})) {
          const mis = addCounters(g, soi, kind, n);
          if (mis > 0) log(g, null, `${p.name} met ${plural(mis, "marqueur")} ${kind} sur ${nom(porteur)}.`);
        }
      });
      return true;
    }
    case "protegerDuRevele": {
      const joueur = ability?.joueurRevele;
      const vise = cible(op.target);
      if (!joueur) return true;
      const avec = (x: { protectionJoueursTour?: { turn: number; joueurs: PlayerId[] } }) => {
        const deja = x.protectionJoueursTour?.turn === g.turn.number ? x.protectionJoueursTour.joueurs : [];
        x.protectionJoueursTour = { turn: g.turn.number, joueurs: [...new Set([...deja, joueur])] };
      };
      avec(caster);
      if (vise && enJeu(vise.instanceId)) avec(editCardOf(g, vise));
      log(g, null, `${caster.name}${vise ? ` et ${cardName(g, vise)}` : ""} : protection contre ${g.players[joueur]!.name} jusqu'à la fin du tour.`);
      return true;
    }
    case "equiperLaSource": {
      const soi = enJeu(porteur);
      if (!soi || !isCreature(g, soi)) return true;
      // 301.5c, 702.16d : seulement ceux qui peuvent lui être attachés.
      const equipements = caster.zones.battlefield.filter((id) => id !== porteur && /\bEquipment\b/.test(cardTypeLine(g, g.cards[id]!)) && g.cards[id]!.attachedTo !== porteur && !protectedFromObject(g, soi, g.cards[id]!));
      const [pick] = equipements.length > 0 ? choisir(c, caster.id, `${sourceName} : quel Équipement attacher à ${nom(porteur)} ?`, equipements, 1, { min: 0, conseil: mv }) : [];
      if (pick) attachByEffect(g, editCard(g, pick), { kind: "card", card: g.cards[porteur]! });
      return true;
    }
    case "piocherSelonLancement": {
      const n = Math.max(0, source.nombreAuLancement ?? 0);
      const exil = !!source.castFromExile;
      if (n > 0) drawCards(g, caster, n);
      if (exil && n > 0) changeLife(g, caster.id, 2 * n);
      return true;
    }
    case "donnerDesCreatures": {
      const voulues = adversaires().length;
      const vues: CardInstanceId[] = [];
      const trouvees: CardInstanceId[] = [];
      for (const id of voulues > 0 ? caster.zones.library : []) {
        vues.push(id);
        if (/\bCreature\b/.test(ligne(id))) trouvees.push(id);
        if (trouvees.length >= voulues) break;
      }
      for (const id of vues) addRevealed(g, g.cards[id]!, g.turnOrder);
      if (vues.length > 0) {
        noterRevelees(g, vues);
        announceReveal(g, caster.id, vues);
        log(g, null, `${caster.name} révèle ${vues.map(nom).join(", ")} (${sourceName}).`);
      }
      const arrivees: CardInstanceId[] = [];
      withZoneBatch(g, () => {
        for (const id of trouvees) {
          const k = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
          if (k.zone !== "battlefield") continue;
          c.noteObject(k.instanceId);
          arrivees.push(k.instanceId);
        }
      });
      if (arrivees.length > 0) log(g, null, `${caster.name} met ${arrivees.map(nom).join(", ")} sur le champ de bataille.`);
      shuffleLibrary(g, caster);
      for (const id of arrivees) if (enJeu(id)) editCard(g, id).goadedForever = [...new Set([...(g.cards[id]!.goadedForever ?? []), caster.id])];
      const restants = adversaires();
      const choix: [CardInstanceId, PlayerState][] = [];
      for (const id of [...arrivees].sort((a, b) => mv(b) - mv(a))) {
        if (!enJeu(id) || restants.length === 0) continue;
        const qui = restants.length === 1 ? restants[0]!.id : askReplacementChoice(caster.id, `${sourceName} : quel adversaire prend le contrôle de ${nom(id)} ?`, restants.map((p) => ({ id: p.id, label: p.name })), restants[0]!.id);
        choix.push([id, restants.splice(restants.findIndex((p) => p.id === qui), 1)[0]!]);
      }
      for (const [id, p] of choix) {
        giveControl(g, editCard(g, id), p.id);
        log(g, null, `${p.name} prend le contrôle de ${nom(id)}, provoquée par ${caster.name} pour le reste de la partie.`);
      }
      return true;
    }
    case "lancerUneMeuleeParJoueur": {
      const sort = (id: CardInstanceId) => (imprime(id)?.faces?.length ? imprime(id)!.faces! : [{ typeLine: ligne(id) }]).some((f) => !/\bLand\b/.test(f.typeLine));
      // 701.13c : une carte meulée partie ailleurs que dans le cimetière (Rest in Peace) se retrouve encore dans une zone publique.
      const [premier, ...suite] = (state.milledThisWay ?? []).filter((id) => (g.cards[id]?.zone === "graveyard" || (g.cards[id]?.zone === "exile" && !g.cards[id]!.faceDown)) && sort(id)).sort((a, b) => mv(b) - mv(a));
      if (!premier) return true;
      for (const id of [premier, ...suite]) permettre(id, caster.id);
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: premier, playerId: caster.id, declined: "stay", ...(suite.length > 0 ? { queue: suite } : {}), unParProprietaire: true };
      log(g, null, `${caster.name} peut lancer, pour chaque joueur, une carte qu'il a meulée (${[premier, ...suite].map(nom).join(", ")}) sans payer son coût de mana.`);
      return true;
    }
    case "copieTentante": {
      const sort = cible(op.target);
      if (!sort || sort.zone !== "stack") return true;
      let copieurs = 0;
      for (const p of adversaires()) {
        if (!ouiNon(p.id, `copier ${cardName(g, sort)} ? (${caster.name} aura une copie de plus)`, "Copier le sort", "Refuser", "non")) continue;
        if (copierSort(g, sort, p.id, 1, { newTargets: true }).length === 0) continue;
        copieurs++;
        log(g, null, `${p.name} copie ${cardName(g, sort)} (${sourceName}).`);
      }
      const n = copierSort(g, sort, caster.id, 1 + copieurs, { newTargets: true }).length;
      if (n > 0) log(g, null, `${caster.name} copie ${cardName(g, sort)} ${plural(n, "fois", "fois")} (${sourceName}).`);
      return true;
    }
    case "melangerPuisJouerLeDessus": {
      const vise = cible(op.target);
      if (!vise || !enJeu(vise.instanceId)) return true;
      const p = g.players[vise.ownerId]!;
      const n = cardName(g, vise);
      moveCardTo(g, vise.instanceId, "library", "top");
      shuffleLibrary(g, p);
      log(g, null, `${p.name} mélange ${n} dans sa bibliothèque.`);
      const dessus = p.zones.library[0];
      if (!dessus) return true;
      const id = moveCardTo(g, dessus, "exile", "top").instanceId;
      if (g.cards[id]?.zone !== "exile") return true;
      log(g, null, `${p.name} exile ${nom(id)} du dessus de sa bibliothèque.`);
      if (/\bLand\b/.test(ligne(id))) {
        if (moveCardTo(g, id, "battlefield", "top", { controllerId: p.id }).zone === "battlefield") log(g, null, `${p.name} met ${nom(id)} sur le champ de bataille.`);
        return true;
      }
      permettre(id, p.id);
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: id, playerId: p.id, declined: "stay" };
      log(g, null, `${p.name} peut lancer ${nom(id)} sans payer son coût de mana.`);
      return true;
    }
    case "pilesASacrifier": {
      const separes = adversaires().map((p) => {
        const creatures = p.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
        const total = creatures.reduce((s, id) => s + Math.max(0, force(id)), 0);
        // Le conseil : deux piles de force proche, la plus grosse créature d'un côté.
        let pris = 0;
        const une = choisir(c, p.id, `${sourceName} : les créatures de ta première pile (les autres forment la seconde)`, creatures, creatures.length, {
          min: 0, conseil: force, arret: (suivante) => pris + Math.max(0, force(suivante)) > total / 2 || ((pris += Math.max(0, force(suivante))), false),
        });
        const deux = creatures.filter((id) => !une.includes(id));
        if (creatures.length > 0) log(g, null, `${p.name} sépare ses créatures : ${une.map(nom).join(", ") || "aucune"} / ${deux.map(nom).join(", ") || "aucune"}.`);
        return { p, une, deux };
      }).filter((x) => x.une.length + x.deux.length > 0);
      const condamnees: CardInstanceId[] = [];
      for (const { p, une, deux } of separes) {
        const poids = (pile: CardInstanceId[]) => pile.reduce((s, id) => s + 1 + Math.max(0, force(id)) + mv(id), 0);
        const pile = askReplacementChoice(caster.id, `${sourceName} : quelle pile ${p.name} sacrifie-t-il ?`, [{ id: "une", label: une.map(nom).join(", ") || "Pile vide" }, { id: "deux", label: deux.map(nom).join(", ") || "Pile vide" }], poids(une) >= poids(deux) ? "une" : "deux") === "une" ? une : deux;
        log(g, null, `${caster.name} choisit pour ${p.name} : ${pile.map(nom).join(", ") || "la pile vide"}.`);
        condamnees.push(...pile);
      }
      withZoneBatch(g, () => {
        for (const id of condamnees) {
          const n = enJeu(id) ? nom(id) : "";
          if (n && sacrificePermanent(g, g.cards[id]!)) log(g, null, `${n} est sacrifié(e).`);
        }
      });
      return true;
    }
    case "exilerSiEphemere": {
      const id = ability?.eventCardId;
      const k = id ? g.cards[id] : undefined;
      if (!id || k?.zone !== "graveyard" || !/\b(?:Instant|Sorcery)\b/.test(ligne(id))) return true;
      const n = cardName(g, k);
      if (moveCardTo(g, id, "exile", "top").zone !== "exile") return true;
      editCard(g, id).castPermission = { free: false, turn: g.turn.number, untilNextTurnEnd: true, reason: sourceName, caster: caster.id };
      log(g, null, `${n} est exilé(e) : ${caster.name} peut le lancer jusqu'à la fin de son prochain tour.`);
      return true;
    }
    case "marqueursSelonLesDessus": {
      let total = 0;
      for (const p of c.whoOf("all")) {
        const id = p.zones.library[0];
        if (!id) continue;
        addRevealed(g, g.cards[id]!, g.turnOrder);
        noterRevelees(g, [id]);
        announceReveal(g, p.id, [id]);
        log(g, null, `${p.name} révèle ${nom(id)} (valeur de mana ${mv(id)}).`);
        total += mv(id);
      }
      const sort = g.cards[porteur];
      if (total > 0 && sort?.zone === "stack") editCard(g, porteur).enterExtraCounters = [...(sort.enterExtraCounters ?? []), { kind: "+1/+1", n: total }];
      log(g, null, `${sourceName} arrivera avec ${plural(total, "marqueur")} +1/+1 de plus.`);
      return true;
    }
    default: {
      const jamais: never = op;
      return jamais;
    }
  }
}
