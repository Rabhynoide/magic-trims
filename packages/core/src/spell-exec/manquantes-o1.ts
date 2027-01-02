import { creatureStats, hasKeyword, isCreature } from "../combat.js";
import { parseDamageModify, damageOpLabel } from "../damage-modify.js";
import { type Effect, type Target, matchesPermanent, parseSpellEffects } from "../effects.js";
import { editCard, editCardOf } from "../etat-copie.js";
import { addContinuousEffect, capacitesActiveesDeCarte } from "../layers.js";
import { verserMana } from "../mana-verse.js";
import { flipCoin } from "../pile-ou-face.js";
import { addCounters, addRevealed, announceReveal, cardName, changeLife, currentTypeLine, drawCards, log, moveCardTo, plural, sacrificePermanent } from "../reducer.js";
import { creatureDamage, dealDamage, mortelles } from "../reducer-degats.js";
import { defendingPlayerOf, transformPermanent } from "../reducer-divers.js";
import { applySpellEffects, withZoneBatch } from "../reducer-effets.js";
import { lifeLocked } from "../reducer-permanents.js";
import { grantAbilityText } from "../reducer-sorts.js";
import { shuffleLibrary } from "../reducer-instances.js";
import { askReplacementChoice } from "../replacement.js";
import { hasSuspend } from "../statics-mots-cles.js";
import { NOM_DU_MANA, type ManaType } from "../mana.js";
import { statiquesActifs } from "../remplacements-actifs.js";
import type { CardInstance, CardInstanceId } from "../types.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";
import { sousLaBibliothequeAuHasard } from "./manquantes-s1.js";
import { lancerGratuit } from "./lancer-gratuit.js";

/** Effets de `lecteurs/manquantes-o1.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyManquantesO1(c: EffectContext, effect: Effect): boolean {
  if (effect.type !== "manquantesO1") return false;
  const { g, caster, source, ability, sourceName, targets, legal, state } = c;
  const op = effect.op;
  const enJeu = () => Object.values(g.cards).filter((k) => k.zone === "battlefield");
  const nom = (id: CardInstanceId) => cardName(g, g.cards[id]!);
  const mv = (id: CardInstanceId) => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
  const ligne = (id: CardInstanceId) => {
    const d = g.cardData[g.cards[id]!.cardId];
    return d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "";
  };
  const porteur = ability?.sourceId ?? source.instanceId;
  const appliquer = (effects: Effect[], cibles: Target[] = targets, legales: boolean[] = legal) => applySpellEffects(g, source, effects, cibles, legales);
  const reveler = (ids: CardInstanceId[]) => {
    for (const id of ids) addRevealed(g, editCard(g, id), g.turnOrder);
    announceReveal(g, caster.id, ids);
  };

  switch (op.op) {
    case "contrerEtSuspendre": {
      const t = targets[op.cible];
      const sort = legal[op.cible] && t?.kind === "card" ? g.cards[t.id] : undefined;
      if (sort?.zone !== "stack") return true;
      appliquer([{ type: "counter", target: op.cible, instead: "exile" }]);
      const k = g.cards[sort.instanceId];
      if (k?.zone !== "exile") return true;
      addCounters(g, k, "time", op.n);
      const carte = editCard(g, k.instanceId);
      if (!hasSuspend(g, carte)) carte.gainsSuspend = true;
      carte.suspended = true;
      log(g, null, `${nom(k.instanceId)} est suspendue avec ${plural(op.n, "marqueur de temps", "marqueurs de temps")}.`);
      return true;
    }
    case "creatureEtTerrain": {
      const x = Math.max(0, c.amountOf("X"));
      const vues = caster.zones.library.slice(0, x + 1);
      if (vues.length === 0) return true;
      reveler(vues);
      log(g, null, `${caster.name} révèle ${vues.map(nom).join(", ")} (${sourceName}).`);
      const creatures = vues.filter((id) => /\bCreature\b/.test(ligne(id)));
      const terrains = vues.filter((id) => /\bLand\b/.test(ligne(id)));
      const prises = choisir(c, caster.id, `${sourceName} : quelle carte de créature choisir ?`, creatures, 1, { min: 0, conseil: mv, arret: false });
      const possibles = terrains.filter((id) => !prises.includes(id));
      // « a creature card and/or a land card » : au moins une des deux si c'est possible.
      prises.push(...choisir(c, caster.id, `${sourceName} : quelle carte de terrain choisir ?`, possibles, 1, { min: prises.length === 0 ? 1 : 0, arret: false }));
      if (prises.length === 0 && creatures.length > 0) prises.push(creatures[0]!);
      const enJeuAussi = x >= op.seuil && prises.length > 0 && askReplacementChoice(caster.id, `${sourceName} : où mettre ${prises.map(nom).join(" et ")} ?`, [{ id: "jeu", label: "Sur le champ de bataille" }, { id: "main", label: "En main" }], "jeu") === "jeu";
      log(g, null, `${caster.name} met ${prises.map(nom).join(" et ") || "aucune carte"} ${enJeuAussi ? "sur le champ de bataille" : "en main"}.`);
      withZoneBatch(g, () => {
        for (const id of prises) moveCardTo(g, id, enJeuAussi ? "battlefield" : "hand", "top", enJeuAussi ? { controllerId: caster.id } : {});
      });
      const reste = vues.filter((id) => !prises.includes(id));
      sousLaBibliothequeAuHasard(g, caster, reste);
      return true;
    }
    case "garderPourChacun": {
      const partants: CardInstanceId[] = [];
      for (const pid of g.turnOrder) {
        const p = g.players[pid]!;
        if (p.hasConceded) continue;
        const siens = p.zones.battlefield.filter((id) => !/\bLand\b/.test(currentTypeLine(g, g.cards[id]!)));
        const gardes = new Set<CardInstanceId>();
        for (const type of op.types) {
          const possibles = siens.filter((id) => matchesPermanent(g, g.cards[id]!, { types: [type], notTypes: ["land"] }, pid));
          const [id] = choisir(c, caster.id, `${sourceName} : quel permanent ${p.name} garde-t-il (${type === "artifact" ? "artefact" : type === "creature" ? "créature" : type === "enchantment" ? "enchantement" : "planeswalker"}) ?`, possibles, 1, { conseil: (k) => (pid === caster.id ? mv(k) : -mv(k)) });
          if (id) gardes.add(id);
        }
        partants.push(...siens.filter((id) => !gardes.has(id)));
      }
      const noms = partants.map(nom);
      withZoneBatch(g, () => {
        for (const id of partants) sacrificePermanent(g, g.cards[id]!);
      });
      if (noms.length > 0) log(g, null, `Sacrifiés : ${noms.join(", ")} (${sourceName}).`);
      return true;
    }
    case "blesserForceMontree": {
      const t = targets[op.cible];
      if (legal[op.cible] && t) dealDamage(g, sourceName, t, Math.max(0, source.revelee?.power ?? 0), c.damageFrom);
      return true;
    }
    case "controlerCombat": {
      const p = legal[op.cible] ? c.player(op.cible) : undefined;
      if (!p || p.hasConceded || p.id === caster.id) return true;
      (g.turnControlPending ??= []).push({ controllerId: caster.id, controlledId: p.id, combat: true });
      log(g, null, `${caster.name} contrôlera ${p.name} pendant sa prochaine phase de combat.`);
      return true;
    }
    case "ramenerToutFinal": {
      const ids = caster.zones.graveyard.filter((id) => /\bCreature\b/.test(ligne(id)));
      withZoneBatch(g, () => {
        for (const id of ids) {
          const k = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
          if (k.zone !== "battlefield") continue;
          addCounters(g, k, "finality", 1);
          addContinuousEffect(g, { layer: 4, duration: { type: "forever" }, affected: [k.instanceId], mod: { kind: "addSubtypes", subtypes: [op.sousType] } });
          log(g, null, `${cardName(g, k)} revient sur le champ de bataille avec un marqueur « final » (${sourceName}).`);
        }
      });
      return true;
    }
    case "recyclerVersJeu": {
      const k = g.cards[porteur];
      if (k?.zone !== "graveyard") return true;
      const n = caster.recyclees?.[g.cardData[k.cardId]?.name ?? ""] ?? 0;
      if (n >= op.n) {
        log(g, null, `${nom(porteur)} : recyclée ${n} fois, elle arrive sur le champ de bataille.`);
        moveCardTo(g, porteur, "battlefield", "top", { controllerId: caster.id });
        return true;
      }
      const proprietaire = g.players[k.ownerId]!;
      log(g, null, `${nom(porteur)} est mélangée dans la bibliothèque (recyclée ${n} fois).`);
      moveCardTo(g, porteur, "library", "top");
      shuffleLibrary(g, proprietaire);
      return true;
    }
    case "melangerSource": {
      const k = g.cards[porteur];
      if (k?.zone !== "battlefield" || (ability?.sourceMoves !== undefined && (k.moves ?? 0) !== ability.sourceMoves)) return true;
      const proprietaire = g.players[k.ownerId]!;
      log(g, null, `${nom(porteur)} est mélangée dans la bibliothèque de ${proprietaire.name}.`);
      moveCardTo(g, porteur, "library", "top");
      shuffleLibrary(g, proprietaire);
      return true;
    }
    case "reprendreUneEnJeu": {
      const ids = op.cibles.flatMap((i) => {
        const k = legal[i] ? c.card(i) : undefined;
        return k?.zone === "graveyard" ? [k.instanceId] : [];
      });
      const possibles = source.bargained ? ids.filter((id) => mv(id) <= op.mv) : [];
      const [posee] = choisir(c, caster.id, `${sourceName} : mettre une de ces cartes sur le champ de bataille au lieu de la main ?`, possibles, 1, { min: 0, conseil: mv, arret: false });
      withZoneBatch(g, () => {
        for (const id of ids) {
          log(g, null, id === posee ? `${nom(id)} arrive sur le champ de bataille (${sourceName}).` : `${caster.name} reprend ${nom(id)}.`);
          moveCardTo(g, id, id === posee ? "battlefield" : "hand", "top", id === posee ? { controllerId: caster.id } : {});
        }
      });
      return true;
    }
    case "blesserExcesAuControleur": {
      const k = legal[op.cible] ? c.card(op.cible) : undefined;
      if (!k || k.zone !== "battlefield") return true;
      const montant = Math.max(0, c.amountOf(op.montant));
      // 120.4a : l'excès se compte avant toute modification, puis tout est infligé en même temps.
      const src = g.cards[porteur];
      const seuil = mortelles(g, k, !!src && hasKeyword(g, src, "Deathtouch"));
      const exces = Math.max(0, montant - seuil);
      const controleur = k.controllerId;
      withZoneBatch(g, () => {
        dealDamage(g, sourceName, { kind: "card", id: k.instanceId }, montant - exces, c.damageFrom);
        if (exces > 0) dealDamage(g, sourceName, { kind: "player", id: controleur }, exces, c.damageFrom);
      });
      if (exces > 0 && op.convertir) {
        const moi = g.cards[porteur];
        if (moi?.zone === "battlefield") transformPermanent(g, moi);
      }
      return true;
    }
    case "renvoyerPuisJetons": {
      const rangs = op.tous ? targets.map((_, i) => i).filter((i) => i >= op.depuis) : [op.depuis];
      const ids = rangs.flatMap((i) => {
        const k = legal[i] ? c.card(i) : undefined;
        return k?.zone === "battlefield" ? [k.instanceId] : [];
      });
      let n = 0;
      withZoneBatch(g, () => {
        for (const id of ids) {
          log(g, null, `${nom(id)} retourne dans la main de son propriétaire (${sourceName}).`);
          if (moveCardTo(g, id, "hand", "top").zone === "hand") n++;
        }
      });
      // Un jeton renvoyé passe par la main avant de cesser d'exister (111.7) : il compte.
      for (let i = 0; i < n; i++) {
        const r = parseSpellEffects(`At the beginning of the next upkeep, create a ${op.jeton}.`, "~");
        if (i === 0) {
          const plusieurs = n === 1 ? r : parseSpellEffects(`At the beginning of the next upkeep, create ${n} ${op.jeton.replace(/ creature token\b/, " creature tokens")}.`, "~");
          appliquer(plusieurs.unknown.length === 0 ? plusieurs.effects : r.effects);
        }
      }
      return true;
    }
    case "blesserSelonReveles": {
      const t = targets[op.cible];
      const vues = state.top?.ids ?? [];
      const n = vues.filter((id) => g.cards[id] && !/\bLand\b/.test(ligne(id))).length;
      const terrain = vues.find((id) => g.cards[id] && /\bLand\b/.test(ligne(id)));
      const double = !!terrain && new RegExp(`\\b${op.double}\\b`).test(ligne(terrain));
      if (legal[op.cible] && t) dealDamage(g, sourceName, t, double ? n * 2 : n, c.damageFrom);
      return true;
    }
    case "modifierBlessures": {
      const vise = op.cible !== undefined ? (legal[op.cible] ? c.card(op.cible)?.instanceId : undefined) : undefined;
      if (op.cible !== undefined && !vise) return true;
      const mod = parseDamageModify(op.texte.replace(/\bX\b/, String(Math.max(0, c.amountOf("X")))))?.mod;
      if (!mod) return true;
      (g.damageModifiers ??= []).push({ controllerId: caster.id, ...(op.jusquATonTour ? { untilTurnOf: caster.id } : {}), sourceName, ...(ability?.sourceId ? { sourceCardId: ability.sourceId } : {}), mod, ...(vise ? { byCardIds: [vise] } : {}) });
      log(g, null, `${sourceName} : ${op.jusquATonTour ? `jusqu'au prochain tour de ${caster.name}` : "jusqu'à la fin du tour"}${vise ? `, pour ${nom(vise)}` : ""}, ${damageOpLabel(mod.op)}.`);
      return true;
    }
    case "doubleOuRien": {
      // 609.7a : un permanent, ou un sort sur la pile, que tu contrôles.
      const sources = Object.values(g.cards).filter((k) => k.controllerId === caster.id && (k.zone === "battlefield" || (k.zone === "stack" && !k.ability && k.instanceId !== source.instanceId))).map((k) => k.instanceId);
      const force = (id: CardInstanceId) => (g.cards[id]!.zone === "battlefield" && isCreature(g, g.cards[id]!) ? creatureStats(g, g.cards[id]!).power + 1 : 0);
      const [id] = choisir(c, caster.id, `${sourceName} : quelle source choisir ?`, sources, 1, { conseil: force });
      const gagne = flipCoin(g, caster.id);
      if (!id) return true;
      const qui = g.cards[id]!.zone === "stack" ? { bySpellIds: [id] } : { byCardIds: [id] };
      if (gagne) (g.damageModifiers ??= []).push({ controllerId: caster.id, sourceName, mod: { source: {}, op: { kind: "multiply", factor: 2 } }, ...qui, once: true });
      else (g.damagePreventions ??= []).push({ sourceName, controllerId: caster.id, ...qui, once: true });
      log(g, null, `${sourceName} : les prochaines blessures de ${nom(id)} ce tour seront ${gagne ? "doublées" : "prévenues"}.`);
      return true;
    }
    case "piocherSelonProvenance": {
      const k = g.cards[porteur];
      const venue = k?.deBibliotheque !== undefined && k.deBibliotheque === (ability?.sourceMoves ?? k.moves ?? 0);
      drawCards(g, caster, venue ? 2 : 1);
      return true;
    }
    case "lancerDuCimetiereCher": {
      const k = legal[op.cible] ? c.card(op.cible) : undefined;
      if (k?.zone !== "graveyard") return true;
      editCardOf(g, k).castPermission = { free: false, turn: g.turn.number, reason: `${sourceName}, depuis le cimetière`, caster: caster.id, exileInstead: true, surcoutSansTaCreature: op.surcout };
      log(g, null, `${caster.name} peut lancer ${nom(k.instanceId)} depuis son cimetière ce tour-ci ({${op.surcout}} de plus si le sort ne cible pas une créature qu'il contrôle).`);
      return true;
    }
    case "volerEnAttaquant": {
      const moi = g.cards[porteur];
      const defenseur = g.players[ability?.eventPlayerId ?? (moi ? defendingPlayerOf(g, moi, caster.id) : undefined) ?? ""];
      // 603.4 : la condition du déclencheur est revérifiée à la résolution.
      if (!defenseur || defenseur.zones.hand.length <= caster.zones.hand.length) return true;
      const id = defenseur.zones.library[0];
      if (!id) return true;
      const k = moveCardTo(g, id, "exile", "top");
      if (k.zone !== "exile") return true;
      addRevealed(g, k, g.turnOrder);
      log(g, null, `${sourceName} exile ${cardName(g, k)} du dessus de la bibliothèque de ${defenseur.name}.`);
      if (/\bLand\b/.test(ligne(k.instanceId)) && !/\/\//.test(g.cardData[k.cardId]?.typeLine ?? "")) return true;
      editCard(g, k.instanceId).castPermission = { free: false, turn: g.turn.number, reason: sourceName, caster: caster.id, anyColor: true, lasting: true, when: { cond: { kind: "attackedWith", what: { subtype: op.sousType } }, sourceId: porteur } };
      return true;
    }
    case "commandantsFrappent": {
      const cible = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (cible?.zone !== "battlefield") return true;
      const forces = enJeu().filter((k) => k.isCommander && k.controllerId === caster.id && isCreature(g, k)).map((k) => [k, Math.max(0, creatureStats(g, k).power)] as const);
      withZoneBatch(g, () => {
        for (const [k, f] of forces) creatureDamage(g, k, { kind: "card", id: cible.instanceId }, f);
      });
      return true;
    }
    case "exilerSiFaible": {
      const k = legal[op.cible] ? c.card(op.cible) : undefined;
      if (k?.zone !== "battlefield") return true;
      if (mv(k.instanceId) <= op.mv || (g.players[k.controllerId]?.poison ?? 0) >= op.poison) appliquer([{ type: "exile", target: op.cible }]);
      else log(g, null, `${nom(k.instanceId)} n'est pas exilée : valeur de mana supérieure à ${op.mv}.`);
      return true;
    }
    case "adaptationLibre": {
      const k = legal[op.cible] ? c.card(op.cible) : undefined;
      if (k?.zone !== "battlefield") return true;
      editCard(g, k.instanceId).adaptationLibre = { turn: g.turn.number, moves: k.moves ?? 0 };
      log(g, null, `${nom(k.instanceId)} s'adaptera la prochaine fois ce tour comme si elle n'avait pas de marqueur +1/+1.`);
      return true;
    }
    case "trierPuisPiocher": {
      const vues = caster.zones.library.slice(0, 2);
      for (const id of vues) addRevealed(g, editCard(g, id), [caster.id]);
      const [jetee] = choisir(c, caster.id, `${sourceName} : quelle carte mettre au cimetière ?`, vues, 1, { secret: true, conseil: (id) => -mv(id) });
      if (jetee) {
        log(g, null, `${caster.name} met ${nom(jetee)} au cimetière (${sourceName}).`);
        moveCardTo(g, jetee, "graveyard", "top");
      }
      drawCards(g, caster, 1);
      return true;
    }
    case "piocheDisputee": {
      const id = caster.zones.library[0];
      if (id) {
        reveler([id]);
        log(g, null, `${caster.name} révèle ${nom(id)} au lieu de la piocher (${sourceName}).`);
        // « Then any other player may pay 2 life » : chacun son tour, dans l'ordre du tour (101.4), jusqu'à ce que l'un d'eux paie.
        const debut = g.turnOrder.indexOf(g.turn.activePlayerId);
        const autres = g.turnOrder.map((_, i) => g.players[g.turnOrder[(debut + i) % g.turnOrder.length]!]!).filter((p) => p.id !== caster.id && !p.hasConceded);
        for (const p of autres) {
          // 119.4 : on ne paie que des points de vie qu'on a, et qui peuvent changer.
          if (p.life < op.pv || lifeLocked(g, p.id)) continue;
          if (askReplacementChoice(p.id, `${sourceName} : payer ${op.pv} PV pour mettre ${nom(id)} dans le cimetière de ${caster.name} ?`, [{ id: "non", label: "Ne pas payer" }, { id: "oui", label: `Payer ${op.pv} PV`, cardId: id }], "non") !== "oui") continue;
          changeLife(g, p.id, -op.pv);
          log(g, null, `${p.name} paie ${op.pv} PV : ${nom(id)} va au cimetière.`);
          moveCardTo(g, id, "graveyard", "top");
          return true;
        }
      }
      drawCards(g, caster, 1);
      return true;
    }
    case "exilerDeLeurMain": {
      const moi = g.cards[porteur];
      // 610.3b : si la source a déjà quitté le champ de bataille, rien n'est exilé.
      if (moi?.zone !== "battlefield" || (ability?.sourceMoves !== undefined && (moi.moves ?? 0) !== ability.sourceMoves)) return true;
      const prises = c.whoOf("opponents").flatMap((p) => choisir(c, p.id, `${sourceName} : quelle carte de ta main exiler ?`, [...p.zones.hand], 1, { secret: true, conseil: (id) => -mv(id) }));
      withZoneBatch(g, () => {
        for (const id of prises) {
          const k = moveCardTo(g, id, "exile", "top");
          if (k.zone !== "exile") continue;
          Object.assign(editCardOf(g, k), { exiledWith: porteur, exiledWithMoves: moi.moves ?? 0, exiledUntilLeaves: porteur, exiledUntilLeavesFrom: "hand" });
          log(g, null, `${g.players[k.ownerId]!.name} exile ${nom(k.instanceId)} de sa main (${sourceName}).`);
        }
      });
      return true;
    }
    case "exilerPourLAttaquant": {
      const blesse = g.players[ability?.eventPlayerId ?? ""];
      const attaquant = g.cards[ability?.eventCardId ?? ""]?.controllerId;
      const id = blesse?.zones.library[0];
      if (!id) return true;
      const k = moveCardTo(g, id, "exile", "top");
      if (k.zone !== "exile") return true;
      log(g, null, `${blesse.name} exile ${nom(k.instanceId)} du dessus de sa bibliothèque (${sourceName}).`);
      if (attaquant) editCardOf(g, k).castPermission = { free: false, turn: g.turn.number, reason: sourceName, caster: attaquant, anyColor: true };
      return true;
    }
    case "gagnerActivees": {
      const k = legal[op.cible] ? c.card(op.cible) : undefined;
      const moi = g.cards[porteur];
      const data = k ? g.cardData[k.cardId] : undefined;
      if (!k || !data || moi?.zone !== "battlefield") return true;
      for (const t of capacitesActiveesDeCarte(data, g.cardData[moi.cardId]?.name ?? "~", k.faceIndex)) grantAbilityText(g, moi, t);
      log(g, null, `${nom(porteur)} gagne les capacités activées de ${nom(k.instanceId)} jusqu'à la fin du tour.`);
      return true;
    }
    case "regarderTroisSymboles": {
      const id = caster.zones.library[0];
      if (!id) return true;
      addRevealed(g, editCard(g, id), [caster.id]);
      const d = g.cardData[g.cards[id]!.cardId];
      const cout = d?.faces?.[0]?.manaCost ?? d?.manaCost ?? "";
      const colores = (cout.match(/\{[^}]*[WUBRG][^}]*\}/g) ?? []).length;
      const couleurs = [...new Set(cout.match(/[WUBRG]/g) ?? [])];
      const oui = colores >= 3 && askReplacementChoice(caster.id, `${sourceName} : révéler ${nom(id)} pour ajouter trois manas de ses couleurs ?`, [{ id: "oui", label: "Révéler" }, { id: "non", label: "Ne pas révéler" }], "oui", true) === "oui";
      if (oui) {
        reveler([id]);
        const mana: ManaType[] = [];
        for (let i = 0; i < 3; i++) mana.push((couleurs.length === 1 ? couleurs[0]! : askReplacementChoice(caster.id, `${sourceName} : mana ${i + 1} sur 3 ?`, couleurs.map((x) => ({ id: x, label: NOM_DU_MANA[x]! })), couleurs[i % couleurs.length]!)) as ManaType);
        verserMana(g, caster, mana);
        log(g, null, `${caster.name} révèle ${nom(id)} et ajoute ${mana.map((m) => `{${m}}`).join("")} (${sourceName}).`);
      } else log(g, null, `${caster.name} met la carte du dessus de sa bibliothèque dans sa main (${sourceName}).`);
      moveCardTo(g, id, "hand", "top");
      return true;
    }
  }
}

/** Guile : ce sort, qu'un effet du contrôleur de Guile contrecarrerait, est exilé à la place (il n'est pas contrecarré) ; il peut aussitôt être joué sans payer son coût de mana. */
export function contreParExil(c: EffectContext, sort: CardInstance): boolean {
  const { g, caster } = c;
  const [source] = statiquesActifs(g, caster.id, "contreExile");
  if (!source) return false;
  const nom = cardName(g, sort);
  const moved = moveCardTo(g, sort.instanceId, "exile", "top");
  log(g, null, `${source.nom} : ${nom} est exilé(e) au lieu d'être contré(e).`);
  // 707.10a : une copie de sort cesse d'exister.
  if (!g.cards[moved.instanceId] || g.cards[moved.instanceId]!.zone !== "exile") return true;
  const avant = c.state.exiledThisWay;
  c.state.exiledThisWay = [moved.instanceId];
  lancerGratuit(c, { type: "castFree", from: "thisWay", filter: {} });
  c.state.exiledThisWay = avant;
  return true;
}
