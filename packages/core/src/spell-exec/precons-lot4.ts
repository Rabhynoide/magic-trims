import { colorsOf, creatureStats } from "../combat.js";
import type { Effect } from "../effects.js";
import { editCard, editCardOf } from "../etat-copie.js";
import { askReplacementChoice } from "../replacement.js";
import { addCounters, applySpellEffects, cardName, changeLife, currentTypeLine, drawCards, log, moveCardTo, opponentsOf, plural, removeCounters } from "../reducer.js";
import { basculer } from "../reducer-divers.js";
import { gainEnergy, sacrificePermanent, spendEnergy } from "../reducer-permanents.js";
import { addDelayedAction } from "../reducer-sorts.js";
import { attacheInterdite, cardTypeLine, sacrifiables } from "../statics.js";
import type { CardInstance, CardInstanceId, PlayerState } from "../types.js";
import type { EffectContext } from "./context.js";
import { attachByEffect } from "./modifications.js";

const PERMANENT = /\b(?:Artifact|Battle|Creature|Enchantment|Land|Planeswalker)\b/;
const TYPES_DE_CARTE = ["Artifact", "Battle", "Creature", "Enchantment", "Instant", "Kindred", "Land", "Planeswalker", "Sorcery"] as const;

/** Effets de `lecteurs/precons-lot4.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyPreconsLot4(c: EffectContext, effect: Effect): boolean {
  if (effect.type !== "preconsLot4") return false;
  const { g, caster, source, ability, sourceName, targets, legal, state } = c;
  const op = effect.op;
  const nom = (id: CardInstanceId) => cardName(g, g.cards[id]!);
  const porteur = ability?.sourceId ?? source.instanceId;
  const typeDe = (id: CardInstanceId) => cardTypeLine(g, g.cards[id]!);
  const mv = (id: CardInstanceId) => (g.cards[id]!.isToken ? 0 : (g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0));
  const oui = (p: PlayerState, question: string, conseil = "oui") => askReplacementChoice(p.id, `${sourceName} : ${question}`, [{ id: "oui", label: "Oui" }, { id: "non", label: "Non" }], conseil) === "oui";
  const perms = (p: PlayerState) => p.zones.battlefield.map((id) => g.cards[id]!);
  const mesCreatures = () => perms(caster).filter((k) => /\bCreature\b/.test(currentTypeLine(g, k)));
  const cible = (i: number): CardInstance | undefined => (legal[i] ? c.card(i) : undefined);
  /** Une carte ou rien (`obligatoire` : pas de refus possible). */
  const choisir = (p: PlayerState, ids: CardInstanceId[], question: string, obligatoire = false, conseil?: CardInstanceId): CardInstanceId | undefined => {
    if (ids.length === 0) return undefined;
    const pick = askReplacementChoice(p.id, `${sourceName} : ${question}`, [...(obligatoire ? [] : [{ id: "non", label: "Aucune" }]), ...ids.map((id) => ({ id, cardId: id, label: nom(id) }))], conseil ?? ids[0]!);
    return pick === "non" ? undefined : pick;
  };
  /** Une quantité de 0 à `max`. */
  const combien = (p: PlayerState, max: number, question: string, conseil = max): number =>
    max <= 0 ? 0 : Number(askReplacementChoice(p.id, `${sourceName} : ${question}`, Array.from({ length: max + 1 }, (_, i) => ({ id: String(i), label: String(i) })), String(conseil)));
  /** Les genres de marqueurs présents sur ces permanents (les compteurs vides ne comptent pas). */
  const genres = (k: CardInstance) => Object.entries(k.counters).filter(([, n]) => n > 0).map(([genre]) => genre);
  const jetonsDepuis = (effets: Effect[]): CardInstanceId[] => {
    const avant = new Set(caster.zones.battlefield);
    applySpellEffects(g, source, effets, [], []);
    return caster.zones.battlefield.filter((id) => !avant.has(id));
  };

  switch (op.op) {
    case "mainDepuisExil": {
      const k = cible(op.target);
      if (!k || k.zone !== "exile") return true;
      const n = cardName(g, k);
      moveCardTo(g, k.instanceId, "hand", "top");
      log(g, null, `${n} revient de l'exil dans la main de ${caster.name}.`);
      return true;
    }
    case "marqueursParCouleur": {
      targets.forEach((t, i) => {
        const k = t.kind === "card" ? cible(i) : undefined;
        if (k?.zone === "battlefield") addCounters(g, k, "+1/+1", colorsOf(g, k).length);
      });
      return true;
    }
    case "rendreSiCinqCouleurs": {
      const k = cible(op.target);
      if (!k || k.zone !== "graveyard") return true;
      const toutes = colorsOf(g, k).length === 5;
      const n = cardName(g, k);
      moveCardTo(g, k.instanceId, "hand", "top");
      log(g, null, `${n} revient du cimetière dans la main de ${caster.name}.`);
      if (toutes) applySpellEffects(g, source, op.suite, [], []);
      return true;
    }
    case "revenirImpair": {
      const ids = caster.zones.graveyard.filter((id) => PERMANENT.test(typeDe(id)) && mv(id) % 2 === 1);
      const pick = choisir(caster, ids, "quelle carte de valeur de mana impaire remettre sur le champ de bataille ?", true, [...ids].sort((a, b) => mv(b) - mv(a))[0]);
      if (!pick) return true;
      const n = nom(pick);
      moveCardTo(g, pick, "battlefield", "top", { controllerId: caster.id });
      log(g, null, `${n} revient du cimetière sur le champ de bataille.`);
      return true;
    }
    case "detour": {
      const t = targets[op.target];
      const k = t?.kind === "card" ? cible(op.target) : undefined;
      if (!k) return true;
      const owner = g.players[k.ownerId]!;
      const n = cardName(g, k);
      const ou = askReplacementChoice(owner.id, `${sourceName} : mettre ${n} où dans ta bibliothèque ?`, [{ id: "top", label: "Au-dessus" }, { id: "bottom", label: "Au-dessous" }], owner.id === caster.id ? "top" : "bottom") as "top" | "bottom";
      if (k.zone === "stack" && g.stack.includes(k.instanceId)) g.stack = g.stack.filter((i) => i !== k.instanceId);
      moveCardTo(g, k.instanceId, "library", ou);
      log(g, null, `${owner.name} met ${n} ${ou === "top" ? "au-dessus" : "au-dessous"} de sa bibliothèque.`);
      return true;
    }
    case "promesseDeKahless": {
      const est = (ligne: string) => op.types.some((t) => new RegExp(`\\b${t}\\b`).test(ligne));
      const offrandes = sacrifiables(g, caster.id, caster.id, perms(caster).filter((k) => est(currentTypeLine(g, k)))).map((k) => k.instanceId);
      const pick = choisir(caster, offrandes, `sacrifier un ${op.types.join(" ou un ")} ?`, false, offrandes[0]);
      if (!pick) return true;
      sacrificePermanent(g, g.cards[pick]!);
      const retour = caster.zones.graveyard.filter((id) => id !== pick && /\bCreature\b/.test(typeDe(id)) && est(typeDe(id)));
      for (const id of retour) moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      if (retour.length > 0) log(g, null, `${plural(retour.length, "créature")} ${retour.length > 1 ? "reviennent" : "revient"} sur le champ de bataille (${sourceName}).`);
      return true;
    }
    case "gourmand": {
      for (let tour = 0; tour < 40; tour++) {
        jetonsDepuis([{ type: "namedToken", name: "Food", count: 1, tapped: false } as Effect]);
        if (caster.zones.graveyard.length < op.cartes || !oui(caster, `exiler ${op.cartes} cartes de ton cimetière pour recommencer ?`, tour === 0 ? "oui" : "non")) return true;
        for (let i = 0; i < op.cartes; i++) {
          const pick = choisir(caster, caster.zones.graveyard, "quelle carte exiler ?", true);
          if (pick) moveCardTo(g, pick, "exile", "top");
        }
      }
      return true;
    }
    case "kathril": {
      const soi = g.cards[porteur];
      let poses = 0;
      for (const mot of op.mots) {
        const re = new RegExp(`(?:^|\\n|, )${mot}(?=$|[,\\n ])`, "im");
        const present = caster.zones.graveyard.some((id) => /\bCreature\b/.test(typeDe(id)) && re.test(g.cardData[g.cards[id]!.cardId]?.oracleText ?? ""));
        const creatures = mesCreatures();
        if (!present || creatures.length === 0) continue;
        const pick = choisir(caster, creatures.map((k) => k.instanceId), `sur quelle créature poser le marqueur « ${mot} » ?`, true, porteur);
        if (pick) poses += addCounters(g, g.cards[pick]!, mot, 1) > 0 ? 1 : 0;
      }
      if (soi?.zone === "battlefield" && poses > 0) addCounters(g, soi, "+1/+1", poses);
      return true;
    }
    case "copierUnMarqueur": {
      const k = cible(op.target);
      if (!k || k.zone !== "battlefield") return true;
      const connus = [...new Set(perms(caster).flatMap(genres))].filter((genre) => !(k.counters[genre] ?? 0));
      if (connus.length === 0) return true;
      const genre = askReplacementChoice(caster.id, `${sourceName} : quel marqueur copier ?`, connus.map((x) => ({ id: x, label: x })), connus[0]!);
      addCounters(g, k, genre, 1);
      return true;
    }
    case "deplacerUnMarqueurVersEvenement": {
      const artefact = g.cards[porteur];
      const vers = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (artefact?.zone !== "battlefield" || vers?.zone !== "battlefield") return true;
      const connus = genres(artefact);
      if (connus.length === 0) return true;
      const genre = askReplacementChoice(caster.id, `${sourceName} : quel marqueur déplacer sur ${cardName(g, vers)} ?`, [{ id: "non", label: "Aucun" }, ...connus.map((x) => ({ id: x, label: x }))], connus[0]!);
      if (genre !== "non" && removeCounters(g, artefact, genre, 1) > 0) addCounters(g, vers, genre, 1);
      return true;
    }
    case "donnerExhumation": {
      for (const id of [...caster.zones.graveyard]) {
        if (!/\bArtifact\b/.test(typeDe(id)) || !/\bCreature\b/.test(typeDe(id))) continue;
        editCard(g, id).unearthGrant = { turn: g.turn.number, cost: op.cost };
      }
      log(g, null, `Les cartes de créature-artefact du cimetière de ${caster.name} gagnent l'exhumation ${op.cost} jusqu'à la fin du tour.`);
      return true;
    }
    case "partagerUnMarqueur": {
      const connus = [...new Set(mesCreatures().flatMap(genres))];
      if (connus.length === 0) return true;
      const genre = askReplacementChoice(caster.id, `${sourceName} : quel genre de marqueur partager ?`, connus.map((x) => ({ id: x, label: x })), connus.includes("+1/+1") ? "+1/+1" : connus[0]!);
      const sources = mesCreatures().filter((k) => (k.counters[genre] ?? 0) > 0);
      const source0 = choisir(caster, sources.map((k) => k.instanceId), "sur quelle créature est ce marqueur ?", true);
      for (const k of mesCreatures()) if (k.instanceId !== source0) addCounters(g, k, genre, 1);
      return true;
    }
    case "marqueursSurJetons": {
      const jetons = (state.lastObjects ?? []).filter((id) => g.cards[id]?.zone === "battlefield");
      if (jetons.length === 0) return true;
      for (const genre of [...new Set(mesCreatures().filter((k) => !jetons.includes(k.instanceId)).flatMap(genres))]) {
        const pick = choisir(caster, jetons, `sur quel jeton poser un marqueur « ${genre} » ?`, true);
        if (pick) addCounters(g, g.cards[pick]!, genre, 1);
      }
      return true;
    }
    case "deplacerVersCible": {
      const k = cible(op.target);
      if (!k || k.zone !== "battlefield") return true;
      for (const autre of mesCreatures().filter((x) => x.instanceId !== k.instanceId)) {
        for (const genre of genres(autre)) {
          const n = combien(caster, autre.counters[genre]!, `combien de marqueurs « ${genre} » déplacer de ${cardName(g, autre)} ?`);
          if (n > 0) {
            removeCounters(g, autre, genre, n);
            addCounters(g, k, genre, n);
          }
        }
      }
      return true;
    }
    case "retirerEtPiocher": {
      let total = 0;
      for (const p of c.whoOf("all").flatMap((x) => [x])) {
        for (const k of perms(p)) {
          for (const genre of genres(k)) {
            const n = combien(caster, k.counters[genre]!, `combien de marqueurs « ${genre} » retirer de ${cardName(g, k)} ?`, k.controllerId === caster.id ? 0 : k.counters[genre]!);
            total += removeCounters(g, k, genre, n);
          }
        }
      }
      if (total > 0) {
        log(g, null, `${caster.name} retire ${plural(total, "marqueur")} : il pioche et perd ${total} point(s) de vie (${sourceName}).`);
        drawCards(g, caster, total);
        changeLife(g, caster.id, -total);
      }
      return true;
    }
    case "marqueursSurToutes": {
      targets.forEach((t, i) => {
        const k = t.kind === "card" ? cible(i) : undefined;
        if (k?.zone === "battlefield") addCounters(g, k, op.kind, c.x);
      });
      return true;
    }
    case "permettreDuCimetiere": {
      const ids = caster.zones.graveyard.filter((id) => /\b(?:Instant|Sorcery)\b/.test(typeDe(id)));
      const pick = choisir(caster, ids, "quel éphémère ou rituel pourras-tu lancer ce tour ?", true, [...ids].sort((a, b) => mv(b) - mv(a))[0]);
      if (!pick) return true;
      editCard(g, pick).castPermission = { free: false, turn: g.turn.number, reason: sourceName, caster: caster.id, exileInstead: true };
      log(g, null, `${caster.name} peut lancer ${nom(pick)} depuis son cimetière ce tour-ci (${sourceName}).`);
      return true;
    }
    case "engagerEtMarquer": {
      const libres = mesCreatures().filter((k) => !k.tapped && new RegExp(`\\b${op.sousType}\\b`).test(currentTypeLine(g, k)));
      const choisis: CardInstanceId[] = [];
      for (;;) {
        const pick = choisir(caster, libres.map((k) => k.instanceId).filter((id) => !choisis.includes(id)), `engager un ${op.sousType} ?`);
        if (!pick) break;
        choisis.push(pick);
      }
      for (const id of choisis) editCard(g, id).tapped = true;
      for (const id of choisis) addCounters(g, g.cards[id]!, "+1/+1", 1);
      return true;
    }
    case "exilerPuisRendre": {
      const k = cible(op.target);
      if (!k || k.zone !== "battlefield") return true;
      const n = cardName(g, k);
      const ex = moveCardTo(g, k.instanceId, "exile", "top");
      log(g, null, `${n} est exilé(e) (${sourceName}).`);
      if (ex.zone !== "exile") return true;
      if (oui(caster, `faire revenir ${n} tout de suite ?`, k.ownerId === caster.id ? "non" : "oui")) {
        moveCardTo(g, ex.instanceId, "battlefield", "top", { controllerId: ex.ownerId });
      } else {
        const retour = editCard(g, ex.instanceId);
        retour.enterExtraCounters = [{ kind: "vigilance", n: 1 }, { kind: "lifelink", n: 1 }];
        addDelayedAction(g, { action: "returnBattlefield", cardIds: [ex.instanceId], controllerId: caster.id, player: "any" });
      }
      return true;
    }
    case "repartirMarqueursMorts": {
      const soi = g.cards[porteur];
      let reste = soi?.lastKnown?.counters?.["+1/+1"] ?? soi?.counters["+1/+1"] ?? 0;
      const creatures = mesCreatures();
      for (let i = 0; i < creatures.length && reste > 0; i++) {
        const n = i === creatures.length - 1 ? combien(caster, reste, `combien de marqueurs sur ${cardName(g, creatures[i]!)} ?`) : combien(caster, reste, `combien de marqueurs sur ${cardName(g, creatures[i]!)} ?`, i === 0 ? reste : 0);
        if (n > 0) addCounters(g, creatures[i]!, "+1/+1", n);
        reste -= n;
      }
      return true;
    }
    case "exilerEtRepartir": {
      const autres = mesCreatures().filter((k) => k.instanceId !== porteur).map((k) => k.instanceId);
      if (autres.length === 0 || g.cards[porteur]?.zone !== "battlefield") return true;
      const forces = new Map(autres.map((id) => [id, creatureStats(g, g.cards[id]!).power]));
      const avant = new Set(Object.values(g.cards).filter((k) => k.zone === "exile").map((k) => k.instanceId));
      applySpellEffects(g, source, [{ type: "exileChosenOwn", filter: { types: ["creature"], notTypes: [], controller: "you" }, another: true, untilLeaves: true } as Effect], [], []);
      const exilee = autres.find((id) => !g.cards[id] || g.cards[id]!.zone !== "battlefield") ?? Object.values(g.cards).find((k) => k.zone === "exile" && !avant.has(k.instanceId))?.instanceId;
      if (exilee === undefined) return true;
      const x = Math.max(0, forces.get(exilee) ?? 0);
      if (x === 0) return true;
      applySpellEffects(g, source, [{ type: "reflexive", effects: { targets: [{ label: "créature", permanent: { types: ["creature"], notTypes: [] }, anyNumber: true, repeatable: true, max: x }], effects: [{ type: "countersDivided", from: 0, amount: x, kind: "+1/+1" }], unknown: [] } } as Effect], [], []);
      return true;
    }
    case "envoi": {
      const k = legal[op.target] ? c.card(op.target) : undefined;
      if (!k || k.zone !== "graveyard" || !oui(caster, `exiler ${cardName(g, k)} pour créer un jeton Esprit ?`)) return true;
      const gros = mv(k.instanceId) >= op.seuil;
      const n = cardName(g, k);
      const ex = moveCardTo(g, k.instanceId, "exile", "top");
      log(g, null, `${n} est exilé(e) (${sourceName}).`);
      if (ex.zone !== "exile") return true;
      for (const id of jetonsDepuis(op.jeton)) if (gros) addCounters(g, g.cards[id]!, "+1/+1", 1);
      return true;
    }
    case "delireExil": {
      const typesDe = (ids: CardInstanceId[]) => new Set(ids.flatMap((id) => TYPES_DE_CARTE.filter((t) => new RegExp(`\\b${t}\\b`).test(typeDe(id)))));
      if (typesDe(caster.zones.graveyard).size < op.types || !oui(caster, `exiler des cartes de ton cimetière avec au moins ${op.types} types ?`)) return true;
      const choisies: CardInstanceId[] = [];
      for (;;) {
        const suffit = typesDe(choisies).size >= op.types;
        const reste = caster.zones.graveyard.filter((id) => !choisies.includes(id));
        const nouveau = reste.find((id) => [...typesDe([id])].some((t) => !typesDe(choisies).has(t)));
        const pick = choisir(caster, reste, suffit ? "exiler une autre carte ?" : "quelle carte exiler ?", !suffit, suffit ? undefined : (nouveau ?? reste[0]));
        if (!pick) break;
        choisies.push(pick);
      }
      if (typesDe(choisies).size < op.types) return true;
      const exiles = choisies.map((id) => moveCardTo(g, id, "exile", "top").instanceId).filter((id) => g.cards[id]?.zone === "exile");
      const permanents = exiles.filter((id) => PERMANENT.test(typeDe(id)));
      const pick = choisir(caster, permanents, "quelle carte de permanent mettre sur le champ de bataille (marqueur final) ?", true, [...permanents].sort((a, b) => mv(b) - mv(a))[0]);
      if (!pick) return true;
      const n = nom(pick);
      editCard(g, pick).enterExtraCounters = [{ kind: "finality", n: 1 }];
      moveCardTo(g, pick, "battlefield", "top", { controllerId: caster.id });
      log(g, null, `${n} arrive sur le champ de bataille avec un marqueur final.`);
      return true;
    }
    case "marqueursAuChoix": {
      const k = cible(op.target);
      if (!k || k.zone !== "battlefield") return true;
      const id = askReplacementChoice(caster.id, `${sourceName} : quel marqueur sur ${cardName(g, k)} ?`, op.choix.map((x, i) => ({ id: String(i), label: `${x.n} × ${x.kind}` })), "0");
      const choix = op.choix[Number(id)]!;
      addCounters(g, k, choix.kind, choix.n);
      return true;
    }
    case "exilerChacunEtMarquer": {
      let n = 0;
      for (const p of c.whoOf("all")) {
        const pick = choisir(p, p.zones.graveyard, "quelle carte de ton cimetière exiler ?", true, p.zones.graveyard.find((id) => /\bLand\b/.test(typeDe(id))));
        if (!pick) continue;
        if (!/\bLand\b/.test(typeDe(pick))) n++;
        moveCardTo(g, pick, "exile", "top");
      }
      if (n > 0) applySpellEffects(g, source, [{ type: "reflexive", effects: { targets: [{ label: "créature attaquante", permanent: { types: ["creature"], notTypes: [], state: "attacking" } }], effects: [{ type: "counterTarget", target: 0, kind: "+1/+1", count: n }], unknown: [] } } as Effect], [], []);
      return true;
    }
    case "exilerUneParType": {
      const def = ability?.eventPlayerId ? g.players[ability.eventPlayerId] : c.whoOf("defending")[0];
      if (!def) return true;
      let n = 0;
      for (const type of TYPES_DE_CARTE) {
        const ids = def.zones.graveyard.filter((id) => new RegExp(`\\b${type}\\b`).test(typeDe(id)));
        const pick = choisir(caster, ids, `exiler une carte « ${type} » du cimetière de ${def.name} ?`, false, ids[0]);
        if (!pick) continue;
        moveCardTo(g, pick, "exile", "top");
        n++;
      }
      const soi = g.cards[porteur];
      if (n > 0 && soi?.zone === "battlefield") addCounters(g, soi, "+1/+1", n);
      return true;
    }
    case "procheParent": {
      const mort = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      const limite = mort ? (mort.isToken ? 0 : (g.cardData[mort.cardId]?.manaValue ?? 0)) : 0;
      const ids = [...caster.zones.hand, ...caster.zones.command].filter((id) => g.cards[id]!.ownerId === caster.id && /\bCreature\b/.test(typeDe(id)) && mv(id) < limite);
      const pick = choisir(caster, ids, "quelle créature mettre sur le champ de bataille ?", false, [...ids].sort((a, b) => mv(b) - mv(a))[0]);
      if (!pick) return true;
      const la = moveCardTo(g, pick, "battlefield", "top", { controllerId: caster.id });
      const aura = g.cards[porteur];
      if (la.zone !== "battlefield" || !aura || aura.zone === "battlefield") return true;
      (g.delayedTriggers ??= []).push({
        text: "At the beginning of the end step, return ~ to the battlefield attached to that creature.",
        sourceId: aura.instanceId, controllerId: caster.id, cardId: la.instanceId, step: "end", zone: "battlefield",
        playerId: g.turn.step === "end" || g.turn.step === "cleanup" ? (g.turnOrder[(g.turnOrder.indexOf(g.turn.activePlayerId) + 1) % g.turnOrder.length] ?? g.turn.activePlayerId) : g.turn.activePlayerId,
      });
      return true;
    }
    case "payerPourDetruire": {
      const k = cible(op.target);
      if (!k || k.zone !== "battlefield") return true;
      const cout = mv(k.instanceId);
      if ((caster.counters.energy ?? 0) < cout || !oui(caster, `payer ${cout} {E} pour détruire ${cardName(g, k)} ?`, k.controllerId === caster.id ? "non" : "oui")) return true;
      spendEnergy(g, caster, cout);
      c.destroy(k);
      return true;
    }
    case "energieParTerrains": {
      const p = c.player(op.target);
      if (!p) return true;
      const n = perms(p).filter((k) => /\bLand\b/.test(currentTypeLine(g, k)) && !/\bBasic\b/.test(currentTypeLine(g, k))).length;
      if (n > 0) log(g, null, `${caster.name} gagne ${gainEnergy(g, caster, n)} {E} (${sourceName}).`);
      return true;
    }
    case "retirerEtReduire": {
      const t = targets[op.target];
      if (!t || !legal[op.target]) return true;
      let n = 0;
      if (t.kind === "card") {
        const k = g.cards[t.id]!;
        for (const genre of genres(k)) n += removeCounters(g, k, genre, k.counters[genre]!);
      } else {
        const p = g.players[t.id]!;
        n += p.poison;
        p.poison = 0;
        for (const genre of Object.keys(p.counters)) {
          n += p.counters[genre as keyof typeof p.counters] ?? 0;
          delete p.counters[genre as keyof typeof p.counters];
        }
      }
      if (n > 0) {
        const tour = caster.costReductionsTurn?.turn === g.turn.number ? caster.costReductionsTurn.list : [];
        caster.costReductionsTurn = { turn: g.turn.number, list: [...tour, { amount: n, types: [], notTypes: [], colors: [], next: true }] };
        log(g, null, `${plural(n, "marqueur")} retiré(s) : le prochain sort de ${caster.name} coûte {${n}} de moins.`);
      }
      return true;
    }
    case "sacrificeGlouton": {
      const x = c.x;
      let total = 0;
      for (const p of c.whoOf("all")) {
        const creatures = sacrifiables(g, caster.id, p.id, perms(p).filter((k) => /\bCreature\b/.test(currentTypeLine(g, k)))).map((k) => k.instanceId);
        const choisis: CardInstanceId[] = [];
        while (choisis.length < Math.min(x, creatures.length)) {
          const pick = choisir(p, creatures.filter((id) => !choisis.includes(id)), `quelle créature sacrifier ? (${choisis.length + 1}/${Math.min(x, creatures.length)})`, true);
          choisis.push(pick!);
        }
        for (const id of choisis) if (sacrificePermanent(g, g.cards[id]!)) total++;
      }
      const sort = g.cards[porteur];
      if (total > 0 && sort?.zone === "stack") editCard(g, porteur).enterExtraCounters = [...(sort.enterExtraCounters ?? []), { kind: "+1/+1", n: 2 * total }];
      return true;
    }
    case "chevreLegere": {
      const soi = g.cards[porteur];
      const n = soi?.lastKnown?.counters?.["-1/-1"] ?? soi?.counters["-1/-1"] ?? 0;
      if (!soi || n <= 0) return true;
      const proprio = g.players[soi.ownerId]!;
      drawCards(g, proprio, n);
      for (const p of opponentsOf(g, proprio.id)) changeLife(g, p.id, -n);
      return true;
    }
    case "evasion": {
      const k = cible(op.target);
      if (!k || k.zone !== "graveyard") return true;
      const n = cardName(g, k);
      const limite = mv(k.instanceId);
      const la = moveCardTo(g, k.instanceId, "battlefield", "top", { controllerId: k.ownerId });
      log(g, null, `${n} revient sur le champ de bataille sous le contrôle de son propriétaire.`);
      if (la.zone !== "battlefield") return true;
      applySpellEffects(g, source, [{ type: "reflexive", effects: { targets: [{ label: "carte de permanent de ton cimetière", graveyard: { types: ["artifact", "creature", "enchantment", "land", "planeswalker", "battle"], whose: "you", maxManaValue: limite }, upTo: true }], effects: [{ type: "fromGraveyard", target: 0, to: "battlefield" }], unknown: [] } } as Effect], [], []);
      return true;
    }
    case "lancerEtMarquer": {
      const k = cible(op.target);
      if (!k || k.zone !== "graveyard") return true;
      const carte = editCardOf(g, k);
      carte.castPermission = { free: false, turn: g.turn.number, ignoreTiming: true, reason: sourceName, exileInstead: true, caster: caster.id, marqueurSurSource: porteur };
      g.pendingCast = { stackBefore: g.stack.filter((id) => id !== source.instanceId), cardId: carte.instanceId, playerId: caster.id, declined: "stay" };
      log(g, null, `${caster.name} peut lancer ${cardName(g, carte)} depuis le cimetière (${sourceName}).`);
      return true;
    }
    case "heritageDeZack": {
      const k = cible(op.target);
      const soi = g.cards[porteur];
      if (!k || k.zone !== "battlefield" || !soi) return true;
      for (const [genre, n] of Object.entries(soi.lastKnown?.counters ?? soi.counters)) if (n > 0) addCounters(g, k, genre, n);
      const equipements = (soi.lastKnown?.attaches ?? []).map((id) => g.cards[id]!).filter((e) => e?.zone === "battlefield" && /\bEquipment\b/.test(currentTypeLine(g, e)));
      const pick = choisir(caster, equipements.map((e) => e.instanceId), "quel Équipement attacher à la créature ?", false, equipements[0]?.instanceId);
      if (pick && !attacheInterdite(g, k, g.cards[pick]!)) attachByEffect(g, g.cards[pick]!, { kind: "card", card: k });
      return true;
    }
    case "suspendreAvecCible": {
      const soi = g.cards[porteur];
      if (!soi || soi.zone !== "graveyard" || !oui(caster, "t'exiler avec des marqueurs temps ?")) return true;
      const suspendre = (k: CardInstance) => {
        const n = cardName(g, k);
        const ex = moveCardTo(g, k.instanceId, "exile", "top");
        if (ex.zone !== "exile") return;
        const carte = editCard(g, ex.instanceId);
        carte.counters = { ...carte.counters, time: op.marqueurs };
        carte.gainsSuspend = true;
        log(g, null, `${n} est exilé(e) avec ${plural(op.marqueurs, "marqueur de temps", "marqueurs de temps")} et gagne la suspension.`);
      };
      suspendre(soi);
      const k = cible(op.target);
      if (k?.zone === "battlefield") suspendre(k);
      return true;
    }
    case "secoursDeForce": {
      const soi = g.cards[porteur];
      const max = soi?.lastKnown?.stats?.power ?? (soi ? creatureStats(g, soi).power : 0);
      const force = (id: CardInstanceId) => parseInt(g.cardData[g.cards[id]!.cardId]?.power ?? "0", 10) || 0;
      const choisies: CardInstanceId[] = [];
      for (;;) {
        const reste = max - choisies.reduce((s, id) => s + force(id), 0);
        const libres = caster.zones.graveyard.filter((id) => id !== porteur && !choisies.includes(id) && /\bCreature\b/.test(typeDe(id)) && force(id) <= reste);
        const pick = choisir(caster, libres, `quelle créature remettre sur le champ de bataille (force totale restante : ${reste}) ?`, false, [...libres].sort((a, b) => mv(b) - mv(a))[0]);
        if (!pick) break;
        choisies.push(pick);
      }
      for (const id of choisies) moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      if (g.cards[porteur]?.zone === "graveyard") moveCardTo(g, porteur, "exile", "top");
      return true;
    }
    case "exilerEnSuspension": {
      const k = cible(op.target);
      if (!k || k.zone !== "graveyard") return true;
      const n = cardName(g, k);
      const ex = moveCardTo(g, k.instanceId, "exile", "top");
      if (ex.zone !== "exile") return true;
      const carte = editCard(g, ex.instanceId);
      carte.counters = { ...carte.counters, time: op.marqueurs };
      carte.gainsSuspend = true;
      log(g, null, `${n} est exilé(e) avec ${plural(op.marqueurs, "marqueur de temps", "marqueurs de temps")} et gagne la suspension.`);
      return true;
    }
    case "revenirAvecFinalite": {
      const ids = caster.zones.graveyard.filter((id) => /\bCreature\b/.test(typeDe(id)));
      const pick = choisir(caster, ids, "quelle créature faire revenir avec un marqueur final ?", true, [...ids].sort((a, b) => mv(b) - mv(a))[0]);
      if (!pick) return true;
      const n = nom(pick);
      editCard(g, pick).enterExtraCounters = [{ kind: "finality", n: 1 }];
      moveCardTo(g, pick, "battlefield", "top", { controllerId: caster.id });
      log(g, null, `${n} revient sur le champ de bataille avec un marqueur final.`);
      return true;
    }
    case "exilerPuisBasculer": {
      const k = cible(op.target);
      if (!k || k.zone !== "graveyard") return true;
      const proprio = g.players[k.ownerId]!;
      const n = cardName(g, k);
      moveCardTo(g, k.instanceId, "exile", "top");
      log(g, null, `${n} est exilé(e) (${sourceName}).`);
      const soi = g.cards[porteur];
      if (proprio.zones.graveyard.length === 0 && soi?.zone === "battlefield") basculer(g, soi);
      return true;
    }
    case "relancerCeTour": {
      const soi = g.cards[porteur];
      if (!soi || soi.zone !== "graveyard") return true;
      editCard(g, porteur).castPermission = { free: false, turn: g.turn.number, reason: sourceName, caster: caster.id };
      log(g, null, `${caster.name} peut lancer ${nom(porteur)} depuis son cimetière ce tour-ci.`);
      return true;
    }
    default: {
      const jamais: never = op;
      return jamais;
    }
  }
}
