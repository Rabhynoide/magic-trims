import { creatureStats, isCreature } from "../combat.js";
import { lancerDes } from "../des.js";
import type { ConditionTirage } from "../effects-types-condition.js";
import type { Effect, PermanentFilter } from "../effects.js";
import { matchesPermanent } from "../effects-match.js";
import { editCard, editCardOf } from "../etat-copie.js";
import { addContinuousEffect } from "../layers.js";
import { flipCoin } from "../pile-ou-face.js";
import { addCounters, addRevealed, announceReveal, cardName, changeLife, dealDamage, log, moveCardTo, plural, shuffleLibrary } from "../reducer.js";
import { removeAttacker } from "../reducer-combat.js";
import { annoncerDes } from "../reducer-divers.js";
import { applySpellEffects } from "../reducer-effets.js";
import { sacrificePermanent } from "../reducer-permanents.js";
import { grantKeywords } from "../reducer-sorts.js";
import { askReplacementChoice } from "../replacement.js";
import { nextRandom } from "../rng.js";
import { cardTypeLine, sacrifiables } from "../statics.js";
import { CANT_ATTACK_PLAYER, CANT_BLOCK } from "../text.js";
import type { CardInstance, CardInstanceId, PlayerId, PlayerState } from "../types.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";
import { cartesLiees } from "./lancer-gratuit.js";
import { attachByEffect } from "./modifications.js";

/** `Effect.ifTirage` : la condition sur les pièces ou les dés de cette résolution. */
export function conditionTirage(c: EffectContext, cond: ConditionTirage): boolean {
  const { g, state, ability } = c;
  if ("pieces" in cond) {
    const gagnes = state.flipsWon ?? 0;
    const perdus = state.flipsLost ?? 0;
    return gagnes + perdus > 0 && (cond.pieces === "tous" ? perdus === 0 : gagnes === 0);
  }
  if ("resultatAuPlus" in cond) return state.dieRoll !== undefined && state.dieRoll <= c.amountOf(cond.resultatAuPlus);
  if ("resultatPlusQue" in cond) return state.dieRoll !== undefined && (state.dieRoll > c.amountOf(cond.resultatPlusQue) || state.dieRoll === cond.ou);
  if ("desEvenement" in cond) return (ability?.eventDes ?? []).some((r) => r >= cond.desEvenement);
  const elle = g.cards[ability?.eventCardId ?? ""];
  if (elle?.zone !== "battlefield") return false;
  const forces = Object.values(g.cards).filter((k) => k.zone === "battlefield" && isCreature(g, k)).map((k) => creatureStats(g, k).power);
  return creatureStats(g, elle).power >= Math.max(...forces);
}

const ouiNon = (joueur: PlayerId, question: string, oui: string, non: string, conseil: boolean): boolean => askReplacementChoice(joueur, question, [{ id: "oui", label: oui }, { id: "non", label: non }], conseil ? "oui" : "non") === "oui";

/** Dés et pile ou face (`lecteurs/des-et-pieces.ts`). Faux si l'effet n'est pas de cette famille. */
export function applyDesEtPiecesEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, caster, ability, sourceName, state, legal, targets } = c;
  const porteur = ability?.sourceId ?? source.instanceId;
  // La source de la capacité, seulement si elle est encore le même objet (400.7).
  const soi = (): CardInstance | undefined => (ability && ability.sourceMoves !== undefined && (g.cards[porteur]?.moves ?? 0) !== ability.sourceMoves ? undefined : g.cards[porteur]);
  const enJeu = (): CardInstance | undefined => {
    const s = soi();
    return s?.zone === "battlefield" ? s : undefined;
  };
  const carteCible = (i: number): CardInstance | undefined => {
    const t = targets[i];
    return legal[i] && t?.kind === "card" ? g.cards[t.id] : undefined;
  };
  const joueurCible = (i: number): PlayerState | undefined => {
    const t = targets[i];
    return legal[i] && t?.kind === "player" ? g.players[t.id] : undefined;
  };
  const vm = (id: CardInstanceId): number => (g.cards[id]!.isToken ? 0 : (g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0));
  const deType = (id: CardInstanceId, mot: string): boolean => {
    const ligne = cardTypeLine(g, g.cards[id]!);
    return mot === "permanent" ? !/\b(?:Instant|Sorcery)\b/.test(ligne) : new RegExp(`\\b${mot}\\b`, "i").test(ligne);
  };
  /** Chacun choisit dans l'ordre du tour, puis tous les permanents choisis sont sacrifiés ensemble (101.4). */
  const sacrifier = (joueurs: PlayerState[], filtre: PermanentFilter): void => {
    const choisis = joueurs.map((p) => {
      const siens = sacrifiables(g, caster.id, p.id, p.zones.battlefield).filter((id) => matchesPermanent(g, g.cards[id]!, { ...filtre, controller: undefined }, p.id));
      return { p, id: choisir(c, p.id, `${sourceName} : quel permanent sacrifier ?`, siens, 1, { conseil: (id) => (g.cards[id]!.isToken ? 100 : 0) - vm(id) })[0] };
    });
    for (const { p, id } of choisis) {
      if (!id || g.cards[id]?.zone !== "battlefield") continue;
      const nom = cardName(g, g.cards[id]!);
      if (sacrificePermanent(g, g.cards[id]!)) log(g, null, `${p.name} sacrifie ${nom} (${sourceName}).`);
    }
  };
  /** Blessures d'une source nommée à un joueur. */
  const blesser = (joueur: PlayerId, n: number): void => {
    if (n > 0) state.dealt += dealDamage(g, sourceName, { kind: "player", id: joueur }, n, c.damageFrom);
  };
  switch (effect.type) {
    case "pieces": {
      let nombre: number;
      if (typeof effect.nombre === "object" && "entre" in effect.nombre) {
        const [de, a] = effect.nombre.entre;
        nombre = Number(askReplacementChoice(caster.id, `${sourceName} : combien de pièces lancer ?`, Array.from({ length: a - de + 1 }, (_, i) => ({ id: String(de + i), label: String(de + i) })), String(a)));
      } else if (effect.nombre === "choix") nombre = Number(askReplacementChoice(caster.id, `${sourceName} : choisis un nombre de lancers`, Array.from({ length: 21 }, (_, i) => ({ id: String(i), label: String(i) })), "2"));
      else nombre = c.amountOf(effect.nombre);
      state.flipsWon = 0;
      state.flipsLost = 0;
      for (let i = 0; i < nombre; i++) {
        // « Flip a coin that many times » : des lancers séparés ; « flip five coins » : un seul lancer de plusieurs pièces.
        if (flipCoin(g, caster.id, { label: `pour ${sourceName}`, ...(effect.pileOuFace ? { headsTails: true } : {}), ...(i > 0 && !effect.jusquaPerdre ? { suite: true } : {}) })) state.flipsWon++;
        else {
          state.flipsLost++;
          if (effect.jusquaPerdre) break;
        }
      }
      return true;
    }
    case "mainGratuite":
      caster.mainGratuite = { turn: g.turn.number, sourceId: porteur };
      log(g, null, `${caster.name} peut lancer ce tour les sorts de sa main sans payer leur coût de mana (${sourceName}).`);
      return true;
    case "peut":
      state.optionalDone = ouiNon((effect.who ? c.whoOf(effect.who)[0] : undefined)?.id ?? caster.id, `${sourceName} : ${effect.question ?? "appliquer cet effet facultatif ?"}`, "Oui", "Non", true);
      return true;
    case "baseEndurance": {
      const k = carteCible(effect.target);
      if (k?.zone !== "battlefield") return true;
      addContinuousEffect(g, { layer: "7b", duration: { type: "endOfTurn" }, affected: [k.instanceId], mod: { kind: "basePT", toughness: effect.toughness } });
      log(g, null, `${cardName(g, k)} a une endurance de base de ${effect.toughness} jusqu'à la fin du tour.`);
      return true;
    }
    case "quitteBlocage": {
      const k = enJeu();
      if (!k) return true;
      if (g.combat) {
        const bloques = [...(g.combat.blockers[k.instanceId] ?? [])].flat();
        removeAttacker(g.combat, k.instanceId);
        delete g.combat.blockers[k.instanceId];
        // 509.1h : bloquée par elle seule depuis le début de ce combat, une créature redevient non bloquée.
        const autres = [...Object.values(g.combat.blockers), ...Object.entries(g.combat.formerBlockers ?? {}).filter(([id]) => id !== k.instanceId).map(([, l]) => l)].flat();
        for (const a of bloques) {
          if (autres.includes(a)) continue;
          g.combat.blocked = g.combat.blocked.filter((x) => x !== a);
          log(g, null, `${cardName(g, g.cards[a]!)} n'est plus bloqué(e).`);
        }
        log(g, null, `${cardName(g, k)} est retiré(e) du combat.`);
      }
      grantKeywords(g, k, [CANT_BLOCK]);
      return true;
    }
    case "degatsSaufChoisie": {
      const creatures = g.turnOrder.flatMap((p) => g.players[p]!.zones.battlefield).filter((id) => isCreature(g, g.cards[id]!));
      const [epargnee] = choisir(c, caster.id, `${sourceName} : quelle créature épargner ?`, creatures, 1, { min: 0, conseil: (id) => (g.cards[id]!.controllerId === caster.id ? 100 : 0) + vm(id) });
      if (epargnee) log(g, null, `${caster.name} épargne ${cardName(g, g.cards[epargnee]!)} (${sourceName}).`);
      for (const id of creatures) if (id !== epargnee && g.cards[id]?.zone === "battlefield") state.dealt += dealDamage(g, sourceName, { kind: "card", id }, effect.amount, c.damageFrom);
      return true;
    }
    case "attacherAuHasard": {
      const k = enJeu();
      const autres = c.whoOf("opponents").filter((p) => p.id !== k?.attachedPlayer);
      if (!k || autres.length === 0) return true;
      const r = nextRandom(g.rngState);
      g.rngState = r.state;
      const vise = autres[Math.floor(r.value * autres.length)]!;
      if (attachByEffect(g, k, { kind: "player", id: vise.id })) log(g, null, `${sourceName} s'attache à ${vise.name}, tiré(e) au hasard.`);
      return true;
    }
    case "revelerSousResultat": {
      const id = caster.zones.library[0];
      if (!id) return true;
      addRevealed(g, g.cards[id]!, g.turnOrder);
      announceReveal(g, caster.id, [id]);
      log(g, null, `${caster.name} révèle ${cardName(g, g.cards[id]!)}.`);
      if (vm(id) < (ability?.eventAmount ?? 0)) state.revelee = id;
      return true;
    }
    case "exilerRevelee": {
      const id = ability?.eventCardId;
      const k = id ? g.cards[id] : undefined;
      if (!k || k.zone !== "library" || !ouiNon(caster.id, `${sourceName} : exiler ${cardName(g, k)} pour pouvoir la jouer ce tour ?`, "L'exiler", "La laisser", true)) return true;
      const la = moveCardTo(g, k.instanceId, "exile", "top");
      if (la.zone !== "exile") return true;
      log(g, null, `${caster.name} exile ${cardName(g, la)} et peut la jouer ce tour.`);
      editCardOf(g, la).castPermission = { free: false, turn: g.turn.number, reason: sourceName, caster: caster.id, lands: true };
      return true;
    }
    case "controlerSort": {
      const sort = carteCible(effect.target);
      if (sort?.zone !== "stack") return true;
      const k = editCardOf(g, sort);
      k.controllerId = caster.id;
      if ((k.targets ?? []).length > 0) k.newTargets = true;
      log(g, null, `${caster.name} acquiert le contrôle de ${cardName(g, k)}.`);
      return true;
    }
    case "tirageParAdversaire": {
      state.flipsWon = 0;
      const perdus: PlayerState[] = [];
      c.whoOf("opponents").forEach((p, i) => {
        if (flipCoin(g, caster.id, { label: `pour ${p.name}`, ...(i > 0 ? { suite: true } : {}) })) state.flipsWon!++;
        else perdus.push(p);
      });
      state.flipsLost = perdus.length;
      applySpellEffects(g, source, [{ type: "draw", who: "you", count: state.flipsWon }], [], []);
      for (const p of perdus) blesser(p.id, effect.blessures);
      return true;
    }
    case "poserDunCimetiere": {
      const ids = g.turnOrder.flatMap((p) => g.players[p]!.zones.graveyard).filter((id) => deType(id, "creature"));
      const [id] = choisir(c, caster.id, `${sourceName} : quelle carte de créature mettre sur le champ de bataille ?`, ids, 1, { conseil: (x) => vm(x) + (g.cards[x]!.ownerId === caster.id ? 0 : 0.5) });
      if (!id) return true;
      const la = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      if (la.zone !== "battlefield") return true;
      c.noteObject(la.instanceId);
      log(g, null, `${caster.name} met ${cardName(g, la)} sur le champ de bataille sous son contrôle (${sourceName}).`);
      if (effect.retarde) (g.delayedTriggers ??= []).push({ text: effect.retarde, sourceId: la.instanceId, controllerId: caster.id, cardId: la.instanceId, step: "event", playerId: caster.id, onlyCard: true, forever: true });
      return true;
    }
    case "proprietairePerd": {
      const k = g.cards[ability?.eventCardId ?? porteur];
      if (k) applySpellEffects(g, source, [{ type: "loseGame", who: { target: 0 } }], [{ kind: "player", id: k.ownerId }], [true]);
      return true;
    }
    case "adversaireSacrifie": {
      const adversaires = c.whoOf("opponents");
      if (adversaires.length === 0) return true;
      const conseil = [...adversaires].sort((a, b) => a.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!)).length - b.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!)).length).find((p) => p.zones.battlefield.some((id) => isCreature(g, g.cards[id]!))) ?? adversaires[0]!;
      const pris = adversaires.length === 1 ? adversaires[0]!.id : askReplacementChoice(caster.id, `${sourceName} : quel adversaire choisir ?`, adversaires.map((p) => ({ id: p.id, label: p.name })), conseil.id);
      sacrifier([g.players[pris]!], effect.filtre);
      return true;
    }
    case "chacunLance": {
      const jets = c.whoOf("all").map((p) => {
        const lance = lancerDes(g, p, effect.faces, 1, sourceName);
        log(g, null, `${p.name} lance un d${effect.faces} : ${lance.resultats[0]}${lance.note}.`);
        return { p, lance };
      });
      const plusHaut = Math.max(...jets.map((j) => j.lance.resultats[0]!));
      for (const { p, lance } of jets) annoncerDes(g, p, lance.resultats, lance.naturels, effect.faces);
      const interdits = jets.filter((j) => j.lance.resultats[0] === plusHaut && j.p.id !== caster.id && c.whoOf("opponents").includes(j.p)).map((j) => j.p);
      const k = enJeu();
      if (!k || interdits.length === 0) return true;
      grantKeywords(g, k, interdits.map((p) => `${CANT_ATTACK_PLAYER}${p.id.toLowerCase()}`), undefined, undefined, true);
      log(g, null, `${sourceName} ne peut pas attaquer ${interdits.map((p) => p.name).join(", ")} ce combat.`);
      return true;
    }
    case "duelDePieces": {
      const adverse = joueurCible(effect.target);
      if (!adverse) return true;
      for (;;) {
        const joueurs = [caster, adverse].filter((p) => !p.hasConceded);
        // 705.2 : seul le côté compte ; tous les tirages, puis les blessures en même temps.
        const faces = joueurs.filter((p) => !flipCoin(g, p.id, { headsTails: true, label: `pour ${sourceName}` }));
        for (const p of faces) blesser(p.id, effect.blessures);
        if (faces.length === 0) return true;
        // 104.3b ne s'applique qu'après la résolution : la boucle s'arrête d'elle-même, les deux joueurs à 0 PV ou moins compris.
        if (joueurs.every((p) => p.life <= 0)) return true;
      }
    }
    case "jeuDeMise": {
      const adverse = joueurCible(effect.target);
      if (!adverse) return true;
      for (let mise = 1; ; mise *= 2) {
        const gagne = flipCoin(g, caster.id, { label: `pour ${sourceName} (mise : ${mise} PV)` });
        const [vainqueur, perdant] = gagne ? [caster, adverse] : [adverse, caster];
        changeLife(g, vainqueur.id, mise);
        changeLife(g, perdant.id, -mise);
        log(g, null, `${vainqueur.name} gagne ${mise} PV, ${perdant.name} en perd ${mise} (${sourceName}).`);
        // Conseil : s'arrêter dès que le prochain tirage perdu serait mortel, ou une fois l'autre à 0.
        if (!ouiNon(vainqueur.id, `${sourceName} : relancer la pièce pour ${mise * 2} PV ?`, "Relancer", "S'arrêter", perdant.life > 0 && vainqueur.life > mise * 4)) return true;
      }
    }
    case "chacunTire": {
      const faces = c.whoOf("all").filter((p) => !flipCoin(g, p.id, { headsTails: true, label: `pour ${sourceName}` }));
      sacrifier(faces, effect.filtre);
      return true;
    }
    case "chanceAuCombat": {
      const bloqueuses = Object.keys(g.combat?.blockers ?? {}).filter((id) => g.cards[id]?.zone === "battlefield");
      for (const id of bloqueuses) {
        const nom = cardName(g, g.cards[id]!);
        // Des lancers séparés, un par créature.
        if (!flipCoin(g, caster.id, { label: `pour ${nom}`, prefer: g.cards[id]!.controllerId !== caster.id })) continue;
        (g.damagePreventions ??= []).push({ sourceName, controllerId: caster.id, combat: true, byCardIds: [id] });
        log(g, null, `Les blessures de combat de ${nom} sont prévenues ce tour.`);
      }
      return true;
    }
    case "poserExilees": {
      const ids = (effect.liees ? cartesLiees(g, porteur, ability?.sourceMoves).map((k) => k.instanceId) : [...state.exiledThisWay]).filter((id) => g.cards[id]?.zone === "exile" && deType(id, effect.mot));
      const prises = effect.peut ? choisir(c, caster.id, `${sourceName} : quelle carte mettre sur le champ de bataille ?`, ids, 1, { min: 0, conseil: vm }) : ids;
      for (const id of prises) {
        const la = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
        log(g, null, `${caster.name} met ${cardName(g, la)} sur le champ de bataille (${sourceName}).`);
      }
      return true;
    }
    case "marqueursParExilee": {
      const n = state.exiledThisWay.filter((id) => g.cards[id] && deType(id, effect.mot)).length;
      if (n > 0) for (const id of state.lastObjects) if (g.cards[id]?.zone === "battlefield") log(g, null, `${cardName(g, g.cards[id]!)} reçoit ${plural(addCounters(g, g.cards[id]!, "+1/+1", n), "marqueur +1/+1", "marqueurs +1/+1")}.`);
      return true;
    }
    case "reprendreSacrifiees": {
      const ids = [...new Set(Object.values(state.moves).flat().filter((m) => m.from === "battlefield" && m.to === "graveyard").map((m) => m.cardId))].filter((id) => g.cards[id]?.zone === "graveyard" && deType(id, "creature"));
      for (const id of choisir(c, caster.id, `${sourceName} : quelle carte de créature remettre sur le champ de bataille ?`, ids, effect.nombre, { ...(effect.jusqua ? { min: 0 } : {}), conseil: vm })) {
        const la = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
        log(g, null, `${caster.name} met ${cardName(g, la)} sur le champ de bataille sous son contrôle.`);
      }
      return true;
    }
    case "deEnPlus": {
      const p = joueurCible(effect.target);
      if (!p) return true;
      p.desEnPlus = [...(p.desEnPlus ?? []).filter((d) => d.turn === g.turn.number), { turn: g.turn.number, par: caster.id, sourceName }];
      log(g, null, `La prochaine fois que ${p.name} lancera des dés ce tour, ce sera un de plus ; ${caster.name} choisira celui à ignorer.`);
      return true;
    }
    case "garderDes": {
      const lance = lancerDes(g, caster, effect.faces, effect.nombre, sourceName);
      log(g, null, `${caster.name} lance ${effect.nombre}d${effect.faces} : ${lance.resultats.join(", ")}${lance.note}.`);
      annoncerDes(g, caster, lance.resultats, lance.naturels, effect.faces);
      const k = enJeu();
      if (k) editCardOf(g, k).desGardes = { moves: k.moves ?? 0, des: lance.resultats.map((valeur) => ({ faces: effect.faces, valeur })) };
      return true;
    }
    case "relancerDesGardes": {
      const k = enJeu();
      const gardes = k?.desGardes?.moves === (k?.moves ?? 0) ? k?.desGardes?.des : undefined;
      if (!k || !gardes?.length) return true;
      // Conseil : garder la valeur la plus fréquente, relancer les autres.
      const compte = (v: number) => gardes.filter((d) => d.valeur === v).length;
      const meilleure = gardes.reduce((m, d) => (compte(d.valeur) > compte(m) ? d.valeur : m), gardes[0]!.valeur);
      const relances: number[] = [];
      for (;;) {
        const restants = gardes.map((_, i) => i).filter((i) => !relances.includes(i));
        if (restants.length === 0) break;
        const conseil = restants.find((i) => gardes[i]!.valeur !== meilleure);
        const pris = askReplacementChoice(caster.id, `${sourceName} : quel résultat gardé relancer ?`, [...restants.map((i) => ({ id: String(i), label: `Relancer le ${gardes[i]!.valeur}` })), { id: "fin", label: relances.length === 0 ? "Aucun" : "C'est tout" }], conseil === undefined ? "fin" : String(conseil));
        if (pris === "fin") break;
        relances.push(Number(pris));
      }
      if (relances.length === 0) return true;
      // 706.8b : les dés relancés le sont ensemble, chacun avec le même nombre de faces.
      const faces = gardes[0]!.faces;
      const lance = lancerDes(g, caster, faces, relances.length, sourceName);
      annoncerDes(g, caster, lance.resultats, lance.naturels, faces);
      const des = gardes.map((d, i) => (relances.includes(i) ? { ...d, valeur: lance.resultats[relances.indexOf(i)] ?? d.valeur } : d));
      editCard(g, k.instanceId).desGardes = { moves: k.moves ?? 0, des };
      log(g, null, `${caster.name} relance ${plural(relances.length, "dé")} de ${sourceName} : ${des.map((d) => d.valeur).join(", ")}.`);
      return true;
    }
    case "desDeCapacites": {
      const k = enJeu();
      if (!k) return true;
      const jets = state.diceResults ?? [];
      const uns = jets.filter((r) => r === 1).length;
      if (uns > 0) addContinuousEffect(g, { layer: "7c", duration: { type: "endOfTurn" }, affected: [k.instanceId], mod: { kind: "bonus", power: uns, toughness: uns } });
      const mots = [...new Set(jets.flatMap((r) => (effect.capacites[r] ? [effect.capacites[r]!] : [])))];
      // 706.? : « doubles » : deux dés du même résultat.
      if (new Set(jets).size < jets.length) mots.push(effect.doubles);
      grantKeywords(g, k, mots);
      return true;
    }
    case "exilerJusquaSort": {
      state.exiledThisWay = [];
      for (const p of c.whoOf("opponents")) {
        const noms: string[] = [];
        while (p.zones.library.length > 0) {
          const id = p.zones.library[0]!;
          const trouve = /\b(?:Instant|Sorcery)\b/.test(cardTypeLine(g, g.cards[id]!));
          const la = moveCardTo(g, id, "exile", "top");
          addRevealed(g, la, g.turnOrder);
          noms.push(cardName(g, la));
          if (la.zone === "exile") state.exiledThisWay.push(la.instanceId);
          if (trouve) break;
        }
        const reste = state.exiledThisWay.filter((id) => g.cards[id]!.ownerId === p.id && !/\b(?:Instant|Sorcery)\b/.test(cardTypeLine(g, g.cards[id]!)));
        log(g, null, `${p.name} exile ${noms.join(", ")} (${sourceName}).`);
        for (const id of reste) moveCardTo(g, id, "library", "top");
        state.exiledThisWay = state.exiledThisWay.filter((id) => !reste.includes(id));
        shuffleLibrary(g, p);
      }
      return true;
    }
    case "seRetourne": {
      const k = enJeu();
      if (k) applySpellEffects(g, source, [{ type: "turnFaceDown", target: 0 }], [{ kind: "card", id: k.instanceId }], [true]);
      return true;
    }
    case "blessuresSelonAdversaire": {
      const t = targets[effect.target];
      // La cible est morte ou partie : dernière information connue (608.2h).
      const lui = t?.kind === "player" ? g.players[t.id] : t?.kind === "card" ? g.players[c.debut.controleurs[effect.target] ?? g.cards[t.id]?.controllerId ?? ""] : undefined;
      if (lui) blesser(caster.id, lui.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!)).length);
      return true;
    }
    case "allerRetour": {
      const revenues: CardInstanceId[] = [];
      for (const id of state.exiledThisWay) {
        if (g.cards[id]?.zone !== "exile") continue;
        const la = moveCardTo(g, id, "battlefield", "top", { controllerId: g.cards[id]!.ownerId });
        if (la.zone === "battlefield") revenues.push(la.instanceId);
      }
      log(g, null, `Les créatures exilées par ${sourceName} reviennent sur le champ de bataille, puis sont exilées de nouveau.`);
      state.exiledThisWay = revenues.filter((id) => moveCardTo(g, id, "exile", "top").zone === "exile");
      return true;
    }
    case "sexiler": {
      const k = enJeu();
      if (!k) return true;
      const la = moveCardTo(g, k.instanceId, "exile", "top");
      log(g, null, `${sourceName} est exilé(e).`);
      state.exiledThisWay = la.zone === "exile" && !la.isToken ? [la.instanceId] : [];
      return true;
    }
    case "seRemettreDessus": {
      const k = soi();
      if (k?.zone !== "graveyard") return true;
      moveCardTo(g, k.instanceId, "library", "top");
      log(g, null, `${caster.name} met ${sourceName} au-dessus de sa bibliothèque.`);
      return true;
    }
  }
  return false;
}
