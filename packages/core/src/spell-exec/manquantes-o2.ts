/** Cartes Commander manquantes, lot O2 (copies) : effets de `lecteurs/manquantes-o2.ts`. */
import { isCreature, nearestOpponent } from "../combat.js";
import { type Effect, isLegalTarget, type Target } from "../effects.js";
import { rangCible, specAt } from "../effects-types.js";
import { editCard, editCardOf } from "../etat-copie.js";
import { addContinuousEffect } from "../layers.js";
import { areTeammates } from "../modes.js";
import { nomActuel } from "../effects-match.js";
import { memeNomQue } from "../statics-noms.js";
import { addCounters, addDelayedAction, addRevealed, announceReveal, cardName, copiable, currentTypeLine, drawCards, grantAbilityText, log, moveCardTo, opponentsOf, stackTargetSpecs } from "../reducer.js";
import { applySpellEffects, withZoneBatch } from "../reducer-effets.js";
import { askReplacementChoice } from "../replacement.js";
import { nextRandom } from "../rng.js";
import type { CardInstance, CardInstanceId, PlayerId } from "../types.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";
import { copierSort, estSortDePermanent } from "./copies-sorts.js";
import { devenirCopie } from "./copies.js";
import { auHasard } from "./defausse.js";
import { creerJetonsCopies, type ValeursCopie, valeursEvenement } from "./jetons-copies.js";
import { cartesLiees, exileesAinsi, lancerCopies } from "./lancer-gratuit.js";
import { resolvingStack } from "./lancer-jouer.js";
import { sousLaBibliothequeAuHasard } from "./manquantes-s1.js";

/** Effets de `lecteurs/manquantes-o2.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyManquantesO2(c: EffectContext, effect: Effect): boolean {
  if (effect.type !== "manquantesO2") return false;
  const { g, caster, source, ability, sourceName, targets, legal, state } = c;
  const op = effect.op;
  const enJeu = () => Object.values(g.cards).filter((k) => k.zone === "battlefield");
  const nom = (id: CardInstanceId) => cardName(g, g.cards[id]!);
  const data = (id: CardInstanceId) => g.cardData[g.cards[id]!.cardId];
  const mv = (id: CardInstanceId) => data(id)?.manaValue ?? 0;
  /** La ligne de type d'une carte hors du champ de bataille (sa face avant, 712.8a). */
  const ligne = (id: CardInstanceId) => data(id)?.faces?.[0]?.typeLine ?? data(id)?.typeLine ?? "";
  const estCreature = (id: CardInstanceId) => /\bCreature\b/.test(ligne(id));
  const estTerrain = (id: CardInstanceId) => /\bLand\b/.test(ligne(id));
  const porteur = ability?.sourceId ?? source.instanceId;
  const oui = (question: string, joueur: PlayerId = caster.id, conseil: "yes" | "no" = "yes") => askReplacementChoice(joueur, `${sourceName} : ${question}`, [{ id: "yes", label: "Oui" }, { id: "no", label: "Non" }], conseil) === "yes";
  const cible = (i: number): CardInstance | undefined => (legal[i] ? c.card(i) : undefined);
  /** Les valeurs copiables d'une carte hors du champ de bataille (sa face avant). */
  const carteSeule = (id: CardInstanceId): ValeursCopie => ({ dataId: g.cards[id]!.cardId, faceIndex: 0 });
  /** La source, encore le même objet sur le champ de bataille (400.7). */
  const sourceEnJeu = (): CardInstance | undefined => {
    const k = g.cards[porteur];
    return k?.zone === "battlefield" && (ability?.sourceMoves === undefined || (k.moves ?? 0) === ability.sourceMoves) ? k : undefined;
  };
  /** Les valeurs copiables de la source, ou celles qu'elle avait en partant (608.2h). */
  const valeursSource = (): ValeursCopie => {
    const k = g.cards[porteur];
    if (!k) return { dataId: source.cardId, faceIndex: source.faceIndex };
    return k.zone === "battlefield" ? copiable(g, k) : (k.lastKnown?.copie ?? { dataId: k.cardId, faceIndex: 0 });
  };
  const attachesDe = (id: CardInstanceId) => enJeu().filter((k) => k.attachedTo === id);
  const reveler = (ids: CardInstanceId[], joueur = caster) => {
    for (const id of ids) addRevealed(g, editCard(g, id), g.turnOrder);
    announceReveal(g, joueur.id, ids);
    log(g, null, `${joueur.name} révèle ${ids.map(nom).join(", ") || "aucune carte"} (${sourceName}).`);
  };
  const appliquer = (effects: Effect[], cibles: Target[] = targets, legales: boolean[] = legal) => applySpellEffects(g, source, effects, cibles, legales);

  switch (op.op) {
    case "animerJetons": {
      for (const id of state.lastObjects) {
        const k = g.cards[id];
        if (k?.zone !== "battlefield" || isCreature(g, k)) continue;
        const effet = { duration: { type: "forever" as const }, affected: [id] };
        addContinuousEffect(g, { layer: 4, ...effet, mod: { kind: "addCardTypes", types: ["Creature"] } });
        addContinuousEffect(g, { layer: 4, ...effet, mod: { kind: "addSubtypes", subtypes: op.sousTypes } });
        addContinuousEffect(g, { layer: "7b", ...effet, mod: { kind: "basePT", power: op.power, toughness: op.toughness } });
        log(g, null, `${nom(id)} devient une créature ${op.sousTypes.join(" ")} ${op.power}/${op.toughness} en plus de ses autres types.`);
      }
      return true;
    }
    case "jetonOuDevenir": {
      const k = cible(op.cible);
      if (k?.zone !== "battlefield") return true;
      if (g.monarch === caster.id) {
        if (oui(`créer un jeton copie de ${nom(k.instanceId)} ?`)) creerJetonsCopies(c, copiable(g, k), {});
        return true;
      }
      const moi = sourceEnJeu();
      if (!moi || !oui(`devenir une copie de ${nom(k.instanceId)} (en gardant cette capacité) ?`, caster.id, "no")) return true;
      const avant = devenirCopie(c, editCardOf(g, moi), copiable(g, k), { except: { abilities: ability ? [ability.text.replace(/~/g, "this permanent")] : [] }, duration: "forever" });
      log(g, null, `${avant} devient une copie de ${nom(k.instanceId)}.`);
      return true;
    }
    case "scissionPlusTard": {
      const n = Math.floor((ability?.eventCounters?.["+1/+1"] ?? g.cards[porteur]?.lastKnown?.counters["+1/+1"] ?? 0) / 2);
      appliquer([{ type: "delayedObject", text: `create a token that's a copy of ~. The token enters with ${n} +1/+1 counters on it`, step: "end", of: "self" }]);
      return true;
    }
    case "jetonDeLaSource":
      creerJetonsCopies(c, valeursSource(), { avecPlus: op.n });
      return true;
    case "copierAttaches": {
      const hote = op.a === "source" ? porteur : ability?.eventCardId;
      const jeton = state.lastObjects.find((id) => g.cards[id]?.zone === "battlefield");
      const vers = op.surLeJeton ? jeton : hote;
      if (!hote || !vers || g.cards[vers]?.zone !== "battlefield") return true;
      const modeles = attachesDe(hote).filter((k) => (op.nonJeton ? !k.isToken : /\b(?:Aura|Equipment)\b/.test(currentTypeLine(g, k)))).map((k) => copiable(g, k));
      for (const v of modeles) creerJetonsCopies(c, v, { attache: vers });
      return true;
    }
    case "sacrifierCreesPlusTard":
      addDelayedAction(g, { action: "sacrifice", cardIds: Object.values(state.objets ?? {}).flat().filter((id, i, t) => g.cards[id]?.isToken && t.indexOf(id) === i), controllerId: caster.id, player: "any", sourceId: porteur });
      return true;
    case "jetonsDesMarquees": {
      const ids = Object.values(g.cards).filter((k) => k.zone === "exile" && k.ownerId === caster.id && !k.isToken && !k.faceDown && (k.counters[op.marqueur] ?? 0) > 0 && estCreature(k.instanceId)).map((k) => k.instanceId);
      for (const id of ids) creerJetonsCopies(c, carteSeule(id), { attaque: true });
      if (ids.length === 0) log(g, null, `${sourceName} : rien à copier.`);
      return true;
    }
    case "copierFletrie": {
      const k = state.fletrie ? g.cards[state.fletrie] : undefined;
      if (k) creerJetonsCopies(c, k.zone === "battlefield" ? copiable(g, k) : (k.lastKnown?.copie ?? carteSeule(k.instanceId)), { attaque: true, except: op.except });
      return true;
    }
    case "exilerAuHasardEtCopier": {
      for (;;) {
        const [id] = auHasard(c, caster.zones.graveyard.filter((x) => /\b(?:Artifact|Battle|Creature|Enchantment|Land|Planeswalker)\b/.test(ligne(x))), 1);
        if (!id) return true;
        const terrain = estTerrain(id);
        const valeurs = carteSeule(id);
        log(g, null, `${caster.name} exile ${nom(id)}, prise au hasard dans son cimetière (${sourceName}).`);
        const exilee = moveCardTo(g, id, "exile", "top");
        creerJetonsCopies(c, valeurs, { tapped: true });
        if (exilee.zone !== "exile" || !terrain) return true;
      }
    }
    case "copiesJusquaEtapeDeFin": {
      const k = cible(op.cible);
      if (!k) return true;
      // La cible vient d'être exilée : ses dernières valeurs copiables (608.2h).
      const valeurs = k.zone === "battlefield" ? copiable(g, k) : (k.lastKnown?.copie ?? { dataId: k.cardId, faceIndex: 0 });
      const passee = g.turn.step === "end" || g.turn.step === "cleanup";
      for (const s of enJeu().filter((x) => x.controllerId === caster.id && x.instanceId !== k.instanceId && new RegExp(`\\b${op.sousType}\\b`).test(currentTypeLine(g, x)))) {
        const avant = devenirCopie(c, editCardOf(g, s), valeurs, { liee: { finAuTour: g.turn.number + (passee ? 1 : 0) } });
        log(g, null, `${avant} devient une copie de ${cardName(g, k)} jusqu'à la prochaine étape de fin.`);
      }
      return true;
    }
    case "copieLieeALaSource": {
      const moi = sourceEnJeu();
      const id = op.sujet === "hote" ? moi?.attachedTo : (ability?.eventHostId ?? ability?.eventCardId);
      const sujet = id ? g.cards[id] : undefined;
      // 611.2b : la durée est déjà finie (détachée depuis, ou partie) : l'effet ne commence pas.
      if (!moi || sujet?.zone !== "battlefield" || (op.attachee && moi.attachedTo !== sujet.instanceId)) return true;
      let modele: { nom: string; valeurs: ValeursCopie } | undefined;
      if (typeof op.modele === "object") {
        const k = cible(op.modele.cible);
        if (k?.zone === "battlefield") modele = { nom: nom(k.instanceId), valeurs: copiable(g, k) };
      } else {
        const ids = op.modele === "exileeAinsi" ? exileesAinsi(c) : cartesLiees(g, porteur, ability?.sourceMoves).filter((k) => !k.faceDown && estCreature(k.instanceId)).map((k) => k.instanceId);
        const [pris] = choisir(c, caster.id, `${sourceName} : quelle carte exilée copier ?`, ids, 1, { conseil: mv });
        // « a copy of that creature » : telle qu'elle était sur le champ de bataille (un jeton exilé a cessé d'exister).
        if (pris) modele = { nom: nom(pris), valeurs: (op.modele === "exileeAinsi" ? g.cards[pris]!.lastKnown?.copie : undefined) ?? carteSeule(pris) };
        else if (op.modele === "exileeAinsi" && state.lastExiledInfo) modele = { nom: state.lastExiledInfo.name, valeurs: state.lastExiledInfo.values };
      }
      if (!modele || (op.facultatif && !oui(`${nom(sujet.instanceId)} devient une copie de ${modele.nom} ?`))) return true;
      const avant = devenirCopie(c, editCardOf(g, sujet), modele.valeurs, { liee: { par: { id: moi.instanceId, moves: moi.moves ?? 0, attachee: op.attachee } } });
      log(g, null, `${avant} devient une copie de ${modele.nom} tant que ${nom(moi.instanceId)} ${op.attachee ? "lui reste attaché" : "reste sur le champ de bataille"}.`);
      return true;
    }
    case "jetonPourLeJoueur": {
      const p = legal[op.cible] ? c.player(op.cible) : undefined;
      const valeurs = valeursEvenement(c);
      if (!p || !valeurs) return true;
      const crees = creerJetonsCopies(c, valeurs, { createur: p });
      if (crees.length > 0 && opponentsOf(g, caster.id).some((o) => o.id === p.id)) drawCards(g, caster, 1);
      return true;
    }
    case "revelerEtDevenir": {
      const dessus = caster.zones.library[0];
      if (!dessus) return true;
      reveler([dessus]);
      const autres = enJeu().filter((k) => k.controllerId === caster.id && k.instanceId !== porteur && isCreature(g, k));
      if (estCreature(dessus) && autres.length > 0 && oui(`tes autres créatures deviennent des copies de ${nom(dessus)} jusqu'à la fin du tour ?`, caster.id, "no")) {
        for (const k of autres) devenirCopie(c, editCardOf(g, k), carteSeule(dessus), {});
        log(g, null, `Les autres créatures de ${caster.name} deviennent des copies de ${nom(dessus)} jusqu'à la fin du tour.`);
      }
      if (oui(`mettre ${nom(dessus)} au-dessous de ta bibliothèque ?`, caster.id, "no")) {
        moveCardTo(g, dessus, "library", "bottom");
        log(g, null, `${caster.name} met la carte révélée au-dessous de sa bibliothèque.`);
      }
      return true;
    }
    case "revelerPuisJouer": {
      const dessus = caster.zones.library[0];
      if (!dessus) return true;
      reveler([dessus]);
      if (estTerrain(dessus)) {
        moveCardTo(g, dessus, "battlefield", "top", { controllerId: caster.id });
        return true;
      }
      editCard(g, dessus).castPermission = { free: false, altCost: op.cout, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, reason: sourceName, caster: caster.id, fromLibrary: true };
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: dessus, playerId: caster.id, declined: "stay" };
      log(g, null, `${caster.name} peut lancer ${nom(dessus)} pour ${op.cout} (${sourceName}).`);
      return true;
    }
    case "lancerCopiesMarquees": {
      const ids = Object.values(g.cards).filter((k) => k.zone === "exile" && k.ownerId === caster.id && !k.isToken && !k.faceDown && (k.counters[op.marqueur] ?? 0) > 0).map((k) => k.instanceId);
      lancerCopies(c, { type: "castCopies", from: "thisWay", pay: true }, ids);
      return true;
    }
    case "copierLAutre": {
      const joue = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      const liees = cartesLiees(g, porteur, ability?.sourceMoves);
      const face = joue ? (g.cardData[joue.cardId]?.faces?.[joue.faceIndex]?.name ?? g.cardData[joue.cardId]?.name) : undefined;
      const memes = liees.filter((k) => face && [g.cardData[k.cardId]?.name, ...(g.cardData[k.cardId]?.faces ?? []).map((f) => f.name)].some((n) => memeNomQue(n, face)));
      if (memes.length === 0) return true;
      const autres = liees.length === memes.length ? liees.slice(1) : liees.filter((k) => !memes.includes(k));
      lancerCopies(c, { type: "castCopies", from: "exiledWith" }, autres.map((k) => k.instanceId));
      return true;
    }
    case "revelerAuCimetiere": {
      const vues = caster.zones.library.slice(0, op.n);
      reveler(vues);
      const prises = vues.filter((id) => new RegExp(`\\b${op.sousType}\\b`).test(ligne(id)));
      withZoneBatch(g, () => {
        for (const id of prises) moveCardTo(g, id, "graveyard", "top");
      });
      sousLaBibliothequeAuHasard(g, caster, vues.filter((id) => !prises.includes(id)));
      return true;
    }
    case "prochainesEnCopies": {
      const k = cible(op.cible);
      if (k?.zone !== "battlefield") return true;
      (g.prochainesEnCopies ??= []).push({ ...copiable(g, k), sourceName });
      log(g, null, `Les prochaines créatures ou les prochains planeswalkers qui arriveront ensemble ce tour arriveront en copies de ${nom(k.instanceId)}.`);
      return true;
    }
    case "chacunTerrainEtSort": {
      for (const pid of g.turnOrder) {
        const p = g.players[pid]!;
        if (p.hasConceded) continue;
        const vues = p.zones.library.slice(0, op.n);
        const [terrain] = choisir(c, pid, `${sourceName} : quelle carte de terrain prendre en main ?`, vues.filter(estTerrain), 1, { min: 0, secret: true, conseil: mv, arret: false });
        const [sort] = choisir(c, pid, `${sourceName} : quelle carte d'éphémère ou de rituel prendre en main ?`, vues.filter((id) => /\b(?:Instant|Sorcery)\b/.test(ligne(id))), 1, { min: 0, secret: true, conseil: mv, arret: false });
        const prises = [terrain, sort].filter((id): id is CardInstanceId => !!id);
        if (prises.length > 0) reveler(prises, p);
        for (const id of prises) moveCardTo(g, id, "hand", "top");
        sousLaBibliothequeAuHasard(g, p, vues.filter((id) => !prises.includes(id)));
        log(g, null, `${p.name} regarde ${vues.length} cartes et en prend ${prises.length} en main (${sourceName}).`);
      }
      return true;
    }
    case "contrerEtCopier": {
      const sort = cible(op.cible);
      if (sort?.zone !== "stack") return true;
      // 608.2h : le sort tel qu'il était sur la pile.
      const avant = structuredClone(sort);
      appliquer([{ type: "counter", target: op.cible }]);
      if (g.cards[avant.instanceId]?.zone === "stack") return true;
      if (caster.zones.graveyard.filter((id) => /\b(?:Instant|Sorcery)\b/.test(ligne(id))).length < 2) return true;
      if (oui(`copier ${g.cardData[avant.cardId]?.name ?? "le sort"} ?`)) copierSort(g, avant, caster.id, 1, { newTargets: true });
      return true;
    }
    case "exilerJetonsHomonymes": {
      const id = ability?.eventDataId ?? g.cards[ability?.eventCardId ?? ""]?.cardId;
      const d = id ? g.cardData[id] : undefined;
      const voulu = d?.faces?.[ability?.eventFaceIndex ?? 0]?.name ?? d?.name;
      const partants = enJeu().filter((k) => k.isToken && !!voulu && memeNomQue(nomActuel(g, k), voulu)).map((k) => k.instanceId);
      withZoneBatch(g, () => {
        for (const k of partants) moveCardTo(g, k, "exile", "top");
      });
      if (partants.length > 0) log(g, null, `${sourceName} : les jetons ${voulu} sont exilés.`);
      return true;
    }
    case "exilerJetonsDeLaSource": {
      const partants = enJeu().filter((k) => k.isToken && k.createdBy === porteur).map((k) => k.instanceId);
      withZoneBatch(g, () => {
        for (const k of partants) moveCardTo(g, k, "exile", "top");
      });
      if (partants.length > 0) log(g, null, `${sourceName} : les jetons qu'il a créés sont exilés.`);
      return true;
    }
    case "moelle": {
      const p = c.eventPlayer;
      const dessus = p?.zones.library[0];
      if (!p || !dessus) return true;
      reveler([dessus], p);
      if (!estCreature(dessus)) return true;
      const valeurs = carteSeule(dessus);
      const quoi = nom(dessus);
      moveCardTo(g, dessus, "graveyard", "top");
      const moi = sourceEnJeu();
      if (!moi) return true;
      const avant = devenirCopie(c, editCardOf(g, moi), valeurs, { duration: "forever" });
      log(g, null, `${avant} devient une copie de ${quoi}.`);
      return true;
    }
    case "jetonsDesCoequipiers": {
      for (const pid of g.turnOrder) if (pid !== caster.id && !g.players[pid]!.hasConceded && areTeammates(g, pid, caster.id)) creerJetonsCopies(c, valeursSource(), { createur: g.players[pid]! });
      return true;
    }
    case "zombieDeLaCarte": {
      const k = cible(op.cible);
      const d = k ? g.cardData[k.cardId] : undefined;
      if (!d) return true;
      const entier = (v: string | undefined) => Math.max(0, parseInt(v ?? "0", 10) || 0);
      appliquer([{ type: "token", count: 1, token: { power: String(entier(d.faces?.[0]?.power ?? d.power)), toughness: String(entier(d.faces?.[0]?.toughness ?? d.toughness)), colors: ["B"], subtypes: ["Zombie"], keywords: [], artifact: false }, tapped: false }]);
      return true;
    }
    case "jetonsDuCimetiere": {
      const ids = caster.zones.graveyard.filter(estCreature);
      withZoneBatch(g, () => {
        for (const id of ids) creerJetonsCopies(c, carteSeule(id), { except: op.except });
      });
      return true;
    }
    case "marqueurSiMeulee": {
      const noire = Object.values(state.moves).flat().some((m) => m.from === "library" && m.to === "graveyard" && m.colors?.includes(op.couleur));
      const jetons = Object.values(state.objets ?? {}).flat().concat(state.lastObjects).filter((id, i, t) => t.indexOf(id) === i && g.cards[id]?.isToken && g.cards[id]!.zone === "battlefield");
      if (noire) for (const id of jetons) addCounters(g, g.cards[id]!, op.marqueur, 1);
      return true;
    }
    case "baiserDuChef": {
      const sort = cible(op.cible);
      if (sort?.zone !== "stack") return true;
      appliquer([{ type: "controlerSort", target: op.cible }]);
      const original = g.cards[sort.instanceId]!;
      const copies = copierSort(g, original, caster.id, 1);
      for (const s of [original, ...copies]) {
        const specs = stackTargetSpecs(g, s);
        const avant = s.targets ?? [];
        const possibles = (i: number): Target[] =>
          [...g.turnOrder.filter((id) => id !== caster.id).map((id) => ({ kind: "player", id }) as Target), ...enJeu().filter((k) => k.controllerId !== caster.id).map((k) => ({ kind: "card", id: k.instanceId }) as Target)]
            .filter((t) => !!specAt(specs, rangCible(avant, i)) && isLegalTarget(g, specAt(specs, rangCible(avant, i))!, t, caster.id, s.instanceId));
        const nouvelles = avant.map((t, i) => {
          const l = possibles(i);
          // 115.7 : sans cible légale, elle reste inchangée.
          if (l.length === 0) return t;
          const r = nextRandom(g.rngState);
          g.rngState = r.state;
          return { ...t, ...l[Math.floor(r.value * l.length)]! };
        });
        editCardOf(g, s).targets = nouvelles;
        // Les cibles sont tirées au sort : personne n'en choisit d'autres.
        delete editCardOf(g, s).newTargets;
        log(g, null, `${cardName(g, s)}${s.spellCopy ? " (copie)" : ""} vise au hasard ${nouvelles.map((t) => (t.kind === "player" ? g.players[t.id]!.name : nom(t.id))).join(", ")}.`);
      }
      return true;
    }
    case "copierLesSorts": {
      const sorts = targets.flatMap((_, i) => {
        const k = cible(i);
        return k?.zone === "stack" ? [k] : [];
      });
      for (const s of sorts) {
        const faites = copierSort(g, s, caster.id, 1, { newTargets: true });
        if (faites.length > 0) log(g, null, `${caster.name} copie ${cardName(g, s)}${estSortDePermanent(g, s) ? " (jeton)" : ""} (${sourceName}).`);
      }
      return true;
    }
    case "siJetonAura":
      if (state.lastObjects.some((id) => g.cards[id]?.zone === "battlefield" && /\bAura\b/.test(currentTypeLine(g, g.cards[id]!)))) appliquer(op.effets);
      return true;
    case "devenirSansCouleur": {
      const k = cible(op.cible);
      const moi = sourceEnJeu();
      if (k?.zone !== "battlefield" || !moi || !oui(`devenir une copie de ${nom(k.instanceId)} ?`)) return true;
      const avant = devenirCopie(c, editCardOf(g, moi), copiable(g, k), { except: { setColors: [...(g.cardData[moi.copyBaseId ?? moi.cardId]?.colors ?? [])], abilities: ability ? [ability.text] : [] }, duration: "forever" });
      log(g, null, `${avant} devient une copie de ${nom(k.instanceId)}, sans sa couleur.`);
      return true;
    }
    case "exilerDefaussee": {
      const ids = Object.values(state.moves).flat().filter((m) => m.discarded).map((m) => m.cardId).filter((id) => g.cards[id]?.zone === "graveyard" && new RegExp(`\\b${op.type}\\b`).test(ligne(id)));
      for (const id of ids) {
        log(g, null, `${nom(id)} est exilée (${sourceName}).`);
        moveCardTo(g, id, "exile", "top");
      }
      return true;
    }
    case "copierUneExilee": {
      const k = cible(op.cible);
      const parmi = (ability?.batch ?? []).filter((id) => g.cards[id]?.zone === "exile" && !g.cards[id]!.isToken && estCreature(id));
      if (k?.zone !== "battlefield" || parmi.length === 0) return true;
      const [prise] = choisir(c, caster.id, `${sourceName} : quelle carte ${nom(k.instanceId)} copie-t-il ?`, parmi, 1, { min: 0, conseil: mv });
      if (!prise) return true;
      const avant = devenirCopie(c, editCardOf(g, k), carteSeule(prise), { except: op.except });
      log(g, null, `${avant} devient une copie de ${nom(prise)} jusqu'à la fin du tour.`);
      return true;
    }
    case "copieParLaGauche": {
      const voisin = nearestOpponent(g, caster.id, "left");
      if (!voisin || source.ability || source.zone !== "stack") return true;
      if (!oui("copier ce sort (tu pourras choisir de nouvelles cibles pour la copie) ?", voisin, "no")) return true;
      copierSort(g, source, voisin, 1, { newTargets: true });
      log(g, null, `${g.players[voisin]!.name} copie ${sourceName}.`);
      return true;
    }
    case "exilSiPart": {
      const k = cible(op.cible);
      if (k?.zone === "battlefield") editCardOf(g, k).exilSiPartAuTour = g.turn.number;
      return true;
    }
    case "lierEtDonner": {
      const k = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      const [id] = exileesAinsi(c);
      if (!id || k?.zone !== "battlefield" || (ability?.eventCardMoves !== undefined && (k.moves ?? 0) !== ability.eventCardMoves)) return true;
      const carte = editCard(g, id);
      // 607.2a, 607.3 : « the exiled card » de la capacité donnée.
      carte.exiledWith = k.instanceId;
      carte.exiledWithMoves = k.moves ?? 0;
      grantAbilityText(g, k, op.texte, { type: "forever" });
      log(g, null, `${nom(k.instanceId)} gagne « ${op.texte} ».`);
      return true;
    }
  }
}
