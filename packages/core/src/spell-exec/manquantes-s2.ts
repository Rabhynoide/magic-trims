/** Cartes Commander manquantes, lot S2 : effets de `lecteurs/manquantes-s2.ts`. */
import { creatureStats, hasKeyword, isCreature } from "../combat.js";
import { type Effect, parseSpellEffects, type Target } from "../effects.js";
import { editCard } from "../etat-copie.js";
import { addCounters, addRevealed, announceReveal, cardName, changeLife, drawCards, emit, grantKeywords, log, moveCardTo, opponentsOf, sacrificePermanent } from "../reducer.js";
import { shuffleZone } from "../reducer-instances.js";
import { applySpellEffects, withZoneBatch } from "../reducer-effets.js";
import { askReplacementChoice } from "../replacement.js";
import { nextRandom } from "../rng.js";
import { hasSuspend, sharesCreatureType } from "../statics.js";
import type { CardInstance, CardInstanceId, GameState, PlayerId } from "../types.js";
import { choisir } from "./chapitres.js";
import { decouvrir } from "./lancer-jouer.js";
import { sousLaBibliothequeAuHasard } from "./manquantes-s1.js";
import type { EffectContext } from "./context.js";

const hasFlash = (g: GameState, k: CardInstance): boolean => !!g.cardData[k.cardId]?.keywords.includes("Flash");

/** Effets de `lecteurs/manquantes-s2.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyManquantesS2(c: EffectContext, effect: Effect): boolean {
  if (effect.type !== "manquantesS2") return false;
  const { g, caster, source, ability, sourceName, targets, legal } = c;
  const op = effect.op;
  const enJeu = () => Object.values(g.cards).filter((k) => k.zone === "battlefield");
  const nom = (id: CardInstanceId) => cardName(g, g.cards[id]!);
  const data = (id: CardInstanceId) => g.cardData[g.cards[id]!.cardId];
  const mv = (id: CardInstanceId) => data(id)?.manaValue ?? 0;
  const ligne = (id: CardInstanceId) => data(id)?.faces?.[0]?.typeLine ?? data(id)?.typeLine ?? "";
  const estCreature = (id: CardInstanceId) => /\bCreature\b/.test(ligne(id));
  /** Des effets appliqués à des objets choisis ici, comme s'ils étaient les cibles. */
  const surChacun = (liste: Target[], effet: (i: number) => Effect, suite: Effect[] = []) => applySpellEffects(g, source, [...liste.map((_, i) => effet(i)), ...suite], liste, liste.map(() => true));
  const lire = (texte: string) => parseSpellEffects(texte, "~");
  const jeton = (texte: string) => applySpellEffects(g, source, lire(texte).effects, targets, legal);

  switch (op.op) {
    case "regarderDoubleX": {
      const x = c.amountOf("X");
      const vues = caster.zones.library.slice(0, 2 * x);
      const prises = choisir(c, caster.id, `${sourceName} : quelles cartes prendre en main ?`, vues, x, { secret: true, conseil: mv });
      for (const id of prises) moveCardTo(g, id, "hand", "top");
      for (const id of vues.filter((v) => !prises.includes(v))) moveCardTo(g, id, "graveyard", "top");
      log(g, null, `${caster.name} regarde ${vues.length} cartes et en prend ${prises.length} en main (${sourceName}).`);
      return true;
    }
    case "renaitreOuReprendre": {
      const k = legal[op.cible] ? c.card(op.cible) : undefined;
      if (!k || k.zone !== "graveyard") return true;
      const enJeuAussi = mv(k.instanceId) <= op.max && askReplacementChoice(caster.id, `${sourceName} : mettre ${nom(k.instanceId)} sur le champ de bataille ?`, [{ id: "oui", label: "Sur le champ de bataille" }, { id: "non", label: "Dans ta main" }], "oui") === "oui";
      applySpellEffects(g, source, [{ type: "fromGraveyard", target: op.cible, to: enJeuAussi ? "battlefield" : "hand" }], targets, legal);
      return true;
    }
    case "armeeDesMorts": {
      const ids = targets.flatMap((t, i) => (legal[i] && t.kind === "card" ? [t.id] : []));
      const total = ids.reduce((n, id) => n + mv(id), 0);
      if (total > 0) surChacun([{ kind: "player", id: caster.id }], (i) => ({ type: "damage", target: i, amount: total }));
      withZoneBatch(g, () => {
        for (const id of ids) {
          const n = nom(id);
          if (moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id }).zone === "battlefield") log(g, null, `${n} arrive sur le champ de bataille (${sourceName}).`);
        }
      });
      return true;
    }
    case "enqueterParCreatures": {
      const joueurs = new Set(targets.flatMap((t, i) => (legal[i] && t.kind === "player" ? [t.id] : [])));
      const n = enJeu().filter((k) => joueurs.has(k.controllerId) && isCreature(g, k)).length;
      if (n > 0) applySpellEffects(g, source, [{ type: "investigate", count: n }], targets, legal);
      return true;
    }
    case "exilerAttaquantsEtTerrains": {
      const p = legal[op.cible] ? c.player(op.cible) : undefined;
      if (!p) return true;
      const attaquants = enJeu().filter((k) => k.controllerId === p.id && isCreature(g, k) && g.combat?.attackers[k.instanceId]).map((k) => ({ kind: "card", id: k.instanceId }) as Target);
      surChacun(attaquants, (i) => ({ type: "exile", target: i }));
      const n = attaquants.length;
      if (n === 0) return true;
      const cherche = lire("That player may search their library for up to X basic land cards, put those cards onto the battlefield tapped, then shuffle.").effects.map((e) =>
        e.type === "topSearch" ? ({ ...e, who: { target: op.cible }, lots: e.lots.map((l) => ({ ...l, max: n })) } as Effect) : e.type === "topTake" || e.type === "topShuffle" ? e : e);
      applySpellEffects(g, source, cherche, targets, legal);
      return true;
    }
    case "revelerTerrainsLegendaires": {
      const n = enJeu().filter((k) => k.controllerId === caster.id && isCreature(g, k) && /\bLegendary\b/.test(ligne(k.instanceId))).length;
      if (n === 0) return true;
      applySpellEffects(g, source, [{ type: "revealUntil", types: ["land"], to: "battlefield", tapped: true, count: n }], targets, legal);
      return true;
    }
    case "symbiose": {
      const vues = caster.zones.library.slice(0, op.n);
      const [pris] = choisir(c, caster.id, `${sourceName} : quelle carte de créature mettre sur le champ de bataille ?`, vues.filter(estCreature), 1, { min: 0, secret: true, conseil: mv, arret: false });
      if (pris) {
        const n = nom(pris);
        const bonus = mv(pris) <= op.max ? op.bonus : 0;
        const k = moveCardTo(g, pris, "battlefield", "top", { controllerId: caster.id });
        if (bonus > 0 && k.zone === "battlefield") addCounters(g, k, "+1/+1", bonus);
        log(g, null, `${n} arrive sur le champ de bataille${bonus > 0 ? ` avec ${bonus} marqueurs +1/+1` : ""} (${sourceName}).`);
      }
      sousLaBibliothequeAuHasard(g, caster, vues.filter((v) => v !== pris));
      return true;
    }
    case "ecremer": {
      const choisies: CardInstanceId[] = [];
      const joueurs = g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded);
      for (const p of joueurs) {
        const creatures = enJeu().filter((k) => k.controllerId === p.id && isCreature(g, k)).map((k) => k.instanceId);
        const [id] = choisir(c, caster.id, `${sourceName} : quelle créature de ${p.name} garder ?`, creatures, 1, { conseil: (x) => (p.id === caster.id ? mv(x) : -mv(x)) });
        if (id) choisies.push(id);
      }
      const gardees = choisies.map((id) => g.cards[id]!);
      const sacrifices = enJeu().filter((k) => {
        if (!isCreature(g, k) || choisies.includes(k.instanceId)) return false;
        const modele = gardees.find((m) => m.controllerId === k.controllerId);
        return !!modele && !sharesCreatureType({ typeLine: ligne(k.instanceId), oracleText: data(k.instanceId)?.oracleText ?? "" }, { typeLine: ligne(modele.instanceId), oracleText: data(modele.instanceId)?.oracleText ?? "" });
      });
      withZoneBatch(g, () => {
        for (const k of sacrifices) sacrificePermanent(g, k);
      });
      return true;
    }
    case "eruption": {
      const cibles = targets.flatMap((t, i) => (legal[i] ? [t] : []));
      const exilees: CardInstanceId[] = [];
      for (const t of cibles) {
        const dessus = caster.zones.library[0];
        if (!dessus) break;
        const valeur = mv(dessus);
        const carte = moveCardTo(g, dessus, "exile", "top");
        if (carte.zone === "exile") {
          exilees.push(carte.instanceId);
          log(g, null, `${caster.name} exile ${nom(carte.instanceId)} (${sourceName}).`);
        }
        if (valeur > 0) surChacun([t], (i) => ({ type: "damage", target: i, amount: valeur }));
      }
      for (const id of exilees) {
        const k = g.cards[id];
        if (k?.zone === "exile") editCard(g, id).castPermission = { free: false, turn: g.turn.number, reason: sourceName, caster: caster.id, lands: true, untilNextTurnEnd: true };
      }
      return true;
    }
    case "contrerTout": {
      const adverses = new Set(opponentsOf(g, caster.id).map((p) => p.id));
      const liste = g.stack.filter((id) => id !== source.instanceId && g.cards[id] && adverses.has(g.cards[id]!.controllerId)).map((id) => ({ kind: "card", id }) as Target);
      surChacun(liste, (i) => ({ type: "counter", target: i }));
      // Seuls les objets qui ont quitté la pile ont été contrecarrés.
      const n = liste.filter((t) => t.kind === "card" && !g.stack.includes(t.id)).length;
      for (let i = 0; i < n; i++) jeton("Create a 1/1 blue and black Faerie creature token with flying.");
      return true;
    }
    case "chercherAuPrix": {
      const vues = caster.zones.library.slice(0, op.n);
      const prises = choisir(c, caster.id, `${sourceName} : quelles cartes prendre en main (${op.pv} points de vie chacune) ?`, vues, vues.length, { min: 0, secret: true, conseil: mv, arret: false });
      for (const id of prises) moveCardTo(g, id, "hand", "top");
      for (const id of vues.filter((v) => !prises.includes(v))) moveCardTo(g, id, "graveyard", "top");
      if (prises.length > 0) changeLife(g, caster.id, -op.pv * prises.length);
      log(g, null, `${caster.name} regarde ${vues.length} cartes et en prend ${prises.length} en main (${sourceName}).`);
      return true;
    }
    case "lumiereFulgurante": {
      const maitrise = caster.zones.graveyard.filter((id) => /\b(Instant|Sorcery)\b/.test(ligne(id))).length >= 2;
      const choisies: { joueur: PlayerId; id: CardInstanceId; force: number }[] = [];
      for (const p of opponentsOf(g, caster.id)) {
        const creatures = enJeu().filter((k) => k.controllerId === p.id && isCreature(g, k));
        const max = Math.max(...creatures.map((k) => creatureStats(g, k).power));
        const [id] = choisir(c, p.id, `${sourceName} : quelle créature de plus grande force exiler ?`, creatures.filter((k) => creatureStats(g, k).power === max).map((k) => k.instanceId), 1);
        if (id) choisies.push({ joueur: p.id, id, force: creatureStats(g, g.cards[id]!).power });
      }
      surChacun(choisies.map((k) => ({ kind: "card", id: k.id }) as Target), (i) => ({ type: "exile", target: i }));
      if (maitrise) {
        withZoneBatch(g, () => {
          for (const k of choisies) if (k.force > 0) surChacun([{ kind: "player", id: k.joueur }], (i) => ({ type: "damage", target: i, amount: k.force }));
        });
      }
      return true;
    }
    case "jugementDernier": {
      const toutes = [...caster.zones.library, ...caster.zones.graveyard];
      const gardees = choisir(c, caster.id, `${sourceName} : quelles cartes garder ?`, toutes, op.n, { secret: true, conseil: mv });
      withZoneBatch(g, () => {
        for (const id of toutes.filter((x) => !gardees.includes(x))) moveCardTo(g, id, "exile", "top");
      });
      // Les cartes sont placées sous le dessus une à une : la dernière choisie finit au-dessus.
      const restantes = [...gardees];
      while (restantes.length > 0) {
        const [id] = choisir(c, caster.id, `${sourceName} : quelle carte placer ${restantes.length === 1 ? "sur le dessus" : "sous les suivantes"} ?`, restantes, 1, { secret: true });
        restantes.splice(restantes.indexOf(id!), 1);
        moveCardTo(g, id!, "library", "top");
      }
      log(g, null, `${caster.name} exile le reste et garde ${gardees.length} cartes sur le dessus de sa bibliothèque (${sourceName}).`);
      return true;
    }
    case "tourneeSupplementaire": {
      for (let tour = 0; tour <= c.amountOf("X"); tour++) {
        const miennes = enJeu().filter((k) => k.controllerId === caster.id && isCreature(g, k)).map((k) => k.instanceId);
        const choisies = choisir(c, caster.id, `${sourceName} : quelles créatures exiler puis ramener ?`, miennes, miennes.length, { min: 0, arret: false });
        if (choisies.length === 0) continue;
        const exilees: CardInstanceId[] = [];
        withZoneBatch(g, () => {
          for (const id of choisies) {
            const k = moveCardTo(g, id, "exile", "top");
            if (k.zone === "exile") exilees.push(k.instanceId);
          }
        });
        withZoneBatch(g, () => {
          for (const id of exilees) if (g.cards[id]?.zone === "exile") moveCardTo(g, id, "battlefield", "top", { controllerId: g.cards[id]!.ownerId });
        });
        log(g, null, `${choisies.length} créature(s) exilée(s) puis ramenée(s) (${sourceName}).`);
      }
      return true;
    }
    case "justiceDeZoyowa": {
      const k = legal[op.cible] ? c.card(op.cible) : undefined;
      if (!k || k.zone !== "battlefield") return true;
      const valeur = k.faceDown ? 0 : mv(k.instanceId);
      const proprio = g.players[k.ownerId]!;
      const n = nom(k.instanceId);
      moveCardTo(g, k.instanceId, "library", "top");
      shuffleZone(g, proprio.zones.library);
      log(g, null, `${n} est mélangée dans la bibliothèque de ${proprio.name} (${sourceName}).`);
      decouvrir(c, proprio, valeur);
      return true;
    }
    case "airbendAutres": {
      const garde = legal[op.cible] && targets[op.cible]?.kind === "card" ? (targets[op.cible] as { id: CardInstanceId }).id : undefined;
      const autres = enJeu().filter((k) => isCreature(g, k) && k.instanceId !== garde).map((k) => ({ kind: "card", id: k.instanceId }) as Target);
      const permission = lire("Airbend up to one target creature.").effects.filter((e) => e.type === "permissionExil");
      surChacun(autres, (i) => ({ type: "exile", target: i }), permission);
      return true;
    }
    case "donnerSuspension": {
      const t = targets[op.cible];
      const ex = t?.kind === "card" ? g.cards[t.id] ?? c.card(op.cible) : undefined;
      if (ex?.zone === "exile" && !hasSuspend(g, ex)) editCard(g, ex.instanceId).gainsSuspend = true;
      return true;
    }
    case "protegerSousForce": {
      const terrain = legal[op.cible] ? c.card(op.cible) : undefined;
      if (!terrain || terrain.zone !== "battlefield") return true;
      const force = creatureStats(g, terrain).power;
      for (const k of enJeu()) if (k.controllerId === caster.id && isCreature(g, k) && creatureStats(g, k).power <= force) grantKeywords(g, k, ["hexproof", "indestructible"]);
      return true;
    }
    case "animerTerrains": {
      const liste = targets.filter((_, i) => legal[i]);
      const modele = lire("Target land you control becomes a 1/1 Elemental creature with vigilance, indestructible, and haste until end of turn. It's still a land.").effects;
      for (const t of liste) applySpellEffects(g, source, modele, [t], [true]);
      return true;
    }
    case "poserPuisDegager": {
      const main = caster.zones.hand.filter(estCreature);
      const [id] = choisir(c, caster.id, `${sourceName} : quelle carte de créature mettre sur le champ de bataille ?`, main, 1, { min: 0, secret: true, conseil: mv, arret: false });
      if (!id) return true;
      const n = nom(id);
      const k = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      log(g, null, `${n} arrive sur le champ de bataille (${sourceName}).`);
      const moi = g.cards[ability?.sourceId ?? source.instanceId];
      if (k.zone === "battlefield" && moi?.zone === "battlefield" && new RegExp(`\\b(?:${op.types.join("|")})\\b`).test(ligne(k.instanceId))) applySpellEffects(g, source, lire("Untap ~.").effects, targets, legal);
      return true;
    }
    case "comploterDeMain": {
      const main = caster.zones.hand.filter((id) => !/\bLand\b/.test(ligne(id)) && mv(id) <= op.max);
      const [id] = choisir(c, caster.id, `${sourceName} : quelle carte exiler et comploter ?`, main, 1, { min: 0, secret: true, conseil: mv, arret: false });
      if (!id) return true;
      const n = nom(id);
      const exiled = moveCardTo(g, id, "exile", "top");
      if (exiled.zone !== "exile") return true;
      exiled.castPermission = { free: true, turn: g.turn.number, plotted: true, reason: "complot" };
      log(g, null, `${caster.name} complote ${n} (exilée, à lancer gratuitement lors d'un prochain tour).`);
      emit(g, { type: "action", action: "complote", playerId: caster.id, cardId: exiled.instanceId });
      return true;
    }
    case "zombiesSaufSacrifice": {
      for (const p of opponentsOf(g, caster.id)) {
        const creatures = enJeu().filter((k) => k.controllerId === p.id && isCreature(g, k)).map((k) => k.instanceId);
        const [id] = choisir(c, p.id, `${sourceName} : sacrifier une créature pour que ${caster.name} ne crée pas de Zombie ?`, creatures, 1, { min: 0, arret: true });
        if (id) sacrificePermanent(g, g.cards[id]!);
        else jeton("Create a 2/2 black Zombie creature token.");
      }
      return true;
    }
    case "jetonAuHasard": {
      const textes = [
        "Create a 3/1 red and white Human Warrior creature token with trample and haste.",
        "Create a 2/1 red and white Human Cleric creature token with lifelink and haste.",
        "Create a 1/2 red and white Human Rogue creature token with haste and \"When this token enters, it deals 1 damage to any target.\"",
      ];
      const r = nextRandom(g.rngState);
      g.rngState = r.state;
      jeton(textes[Math.floor(r.value * textes.length)]!);
      return true;
    }
    case "marqueurRapides": {
      withZoneBatch(g, () => {
        for (const k of enJeu()) if (k.controllerId === caster.id && isCreature(g, k) && (hasFlash(g, k) || hasKeyword(g, k, "Haste"))) addCounters(g, k, "+1/+1", 1);
      });
      return true;
    }
    case "armeDuPacte": {
      const dessus = caster.zones.library[0];
      drawCards(g, caster, 1);
      if (!dessus || !caster.zones.hand.includes(dessus)) return true;
      addRevealed(g, editCard(g, dessus), g.turnOrder);
      announceReveal(g, caster.id, [dessus]);
      const x = mv(dessus);
      const hote = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (x > 0) {
        if (hote?.zone === "battlefield") surChacun([{ kind: "card", id: hote.instanceId }], () => lire(`Target creature gets +${x}/+${x} until end of turn.`).effects[0]!);
        changeLife(g, caster.id, -x);
      }
      return true;
    }
    case "siMarchande": {
      if (source.bargained) applySpellEffects(g, source, op.effets, targets, legal);
      return true;
    }
    case "creatureMoinsChere": {
      const sort = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (!sort) return true;
      const max = mv(sort.instanceId) + (sort.xValue ?? 0);
      applySpellEffects(g, source, lire("Search your library for a creature card, put it onto the battlefield, then shuffle.").effects.map((e) => (e.type === "search" ? ({ ...e, mv: { cmp: "le", amount: max - 1 } } as Effect) : e)), targets, legal);
      return true;
    }
  }
  return true;
}
