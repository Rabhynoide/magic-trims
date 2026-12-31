import { addContinuousEffect } from "../layers.js";
import { colorsOf, creatureStats, isCreature } from "../combat.js";
import type { Effect, Target } from "../effects.js";
import { parseToken } from "../effects-helpers.js";
import { editCardOf } from "../etat-copie.js";
import { askReplacementChoice } from "../replacement.js";
import { cantBeCountered, cardTypeLine, sacrifiables, hasCreatureType, capacitesIncontrables } from "../statics.js";
import { addCounters, cardName, createNamedTokens, changeLife, currentTypeLine, dealDamage, drawCards, emit, log, moveCardTo, opponentsOf, plural, removeAttacker } from "../reducer.js";
import { sacrificePermanent } from "../reducer-permanents.js";
import type { CardInstance, CardInstanceId, PlayerState } from "../types.js";
import type { EffectContext } from "./context.js";

const COULEURS_NOIRES = "B";
const PERMANENTS = ["Artifact", "Battle", "Creature", "Enchantment", "Land", "Planeswalker"] as const;
const NOMS_TYPES: Record<string, string> = { Artifact: "artefact", Battle: "bataille", Creature: "créature", Enchantment: "enchantement", Land: "terrain", Planeswalker: "planeswalker" };

/** Effets de `lecteurs/precons-lot2.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyPreconsLot2(c: EffectContext, effect: Effect): boolean {
  if (effect.type !== "preconsLot2") return false;
  const { g, caster, source, ability, sourceName, targets, legal } = c;
  const op = effect.op;
  const nom = (id: CardInstanceId) => cardName(g, g.cards[id]!);
  const perms = (p: PlayerState) => p.zones.battlefield.map((id) => g.cards[id]!);
  const creatures = (p: PlayerState) => perms(p).filter((k) => isCreature(g, k));
  const terrains = (p: PlayerState) => perms(p).filter((k) => /\bLand\b/.test(currentTypeLine(g, k)));
  /** Les joueurs dans l'ordre APNAP (101.4). */
  const joueurs = c.whoOf("all");
  const joueur = (i: number) => c.player(i);

  /** `p` choisit `n` cartes parmi `ids` (obligatoire : toutes s'il y en a moins). */
  const choisirN = (p: PlayerState, ids: CardInstanceId[], n: number, question: string, secret = false): CardInstanceId[] => {
    const prises: CardInstanceId[] = [];
    while (prises.length < n) {
      const reste = ids.filter((id) => !prises.includes(id));
      if (reste.length <= n - prises.length) return [...prises, ...reste];
      prises.push(askReplacementChoice(p.id, `${sourceName} : ${question} (${prises.length + 1}/${n})`, reste.map((id) => ({ id, cardId: id, label: nom(id) })), reste[0]!, secret));
    }
    return prises;
  };
  const sacrifier = (p: PlayerState, ids: CardInstanceId[]) => {
    for (const id of sacrifiables(g, caster.id, p.id, ids.map((i) => g.cards[i]!).filter((k) => k && k.zone === "battlefield"))) sacrificePermanent(g, id);
  };
  const oui = (p: PlayerState, question: string, conseil = "non") => askReplacementChoice(p.id, `${sourceName} : ${question}`, [{ id: "oui", label: "Oui" }, { id: "non", label: "Non" }], conseil) === "oui";
  const manaValue = (k: CardInstance) => (k.isToken ? 0 : (g.cardData[k.cardId]?.manaValue ?? 0));

  switch (op.op) {
    case "detruireSaufUne": {
      const toutes = c.allMatching({ types: ["creature"], notTypes: [] });
      if (toutes.length === 0) return true;
      const pick = askReplacementChoice(caster.id, `${sourceName} : quelle créature épargner ?`, [{ id: "non", label: "Aucune" }, ...toutes.map((k) => ({ id: k.instanceId, cardId: k.instanceId, label: nom(k.instanceId) }))], toutes[0]!.instanceId);
      for (const k of toutes) if (k.instanceId !== pick) c.destroy(k);
      return true;
    }
    case "equilibre": {
      // Terrains, puis main et créatures « de la même façon » : chaque étape lit le plus petit nombre après la précédente.
      const nb = Math.min(...joueurs.map((p) => terrains(p).length));
      const aSacrifier = joueurs.map((p) => {
        const gardes = choisirN(p, terrains(p).map((k) => k.instanceId), nb, "quels terrains garder ?");
        return [p, terrains(p).map((k) => k.instanceId).filter((id) => !gardes.includes(id))] as const;
      });
      for (const [p, ids] of aSacrifier) sacrifier(p, ids);
      const enMain = Math.min(...joueurs.map((p) => p.zones.hand.length));
      const aDefausser = joueurs.map((p) => {
        const gardes = choisirN(p, [...p.zones.hand], enMain, "quelles cartes garder ?", true);
        return [p, p.zones.hand.filter((id) => !gardes.includes(id))] as const;
      });
      for (const [p, ids] of aDefausser) for (const id of ids) {
        moveCardTo(g, id, "graveyard", "top");
        emit(g, { type: "discarded", playerId: p.id, cardId: id });
      }
      const nc = Math.min(...joueurs.map((p) => creatures(p).length));
      const creaturesASacrifier = joueurs.map((p) => {
        const gardes = choisirN(p, creatures(p).map((k) => k.instanceId), nc, "quelles créatures garder ?");
        return [p, creatures(p).map((k) => k.instanceId).filter((id) => !gardes.includes(id))] as const;
      });
      for (const [p, ids] of creaturesASacrifier) sacrifier(p, ids);
      log(g, null, `${sourceName} : terrains, mains et créatures sont ramenés à égalité.`);
      return true;
    }
    case "perteForceEtEndurance": {
      const st = c.statsAtStart[op.target];
      const id = targets[op.target]?.kind === "card" ? (targets[op.target] as Extract<Target, { kind: "card" }>).id : undefined;
      const ctrl = c.controllers[op.target];
      if (!st || !ctrl || !id || !legal[op.target]) return true;
      changeLife(g, ctrl, -Math.max(0, st.power + st.toughness));
      return true;
    }
    case "affaiblirHorsTypes": {
      const estUn = (k: CardInstance) => op.types.some((t) => hasCreatureType(g, k, t));
      const n = creatures(caster).filter(estUn).length;
      const autres = c.allMatching({ types: ["creature"], notTypes: [] }).filter((k) => !estUn(k));
      if (n > 0 && autres.length > 0) addContinuousEffect(g, { layer: "7c", duration: { type: "endOfTurn" }, affected: autres.map((k) => k.instanceId), mod: { kind: "bonus", power: -n, toughness: -n } });
      return true;
    }
    case "piocherDifference": {
      const max = Math.max(...joueurs.map((p) => p.zones.hand.length));
      const manque = joueurs.map((p) => [p, max - p.zones.hand.length] as const);
      for (const [p, n] of manque) if (n > 0) drawCards(g, p, n);
      return true;
    }
    case "exilerSortsContrerCapacites": {
      for (const id of [...g.stack]) {
        const k = g.cards[id];
        if (!k || k.instanceId === source.instanceId) continue;
        if (k.ability) {
          if (capacitesIncontrables(g)) continue;
          g.stack = g.stack.filter((i) => i !== id);
          delete g.cards[id];
          log(g, null, `La capacité de ${k.ability.sourceName} est contrecarrée.`);
        } else if (k.zone === "stack") {
          const n = nom(id);
          moveCardTo(g, id, "exile", "top");
          log(g, null, `${n} est exilé(e).`);
        }
      }
      return true;
    }
    case "blessuresParSesCreatures": {
      // Les quantités se lisent toutes avant les blessures (608.2h : simultanées).
      const coups = joueurs.map((p) => [p, creatures(p).map((k) => k.instanceId)] as const);
      for (const [p, ids] of coups) {
        if (ids.length === 0) continue;
        dealDamage(g, sourceName, { kind: "player", id: p.id }, ids.length, c.damageFrom);
        for (const id of ids) dealDamage(g, sourceName, { kind: "card", id }, ids.length, c.damageFrom);
      }
      return true;
    }
    case "echangeArtefacts": {
      const estArtefact = (id: CardInstanceId) => /\bArtifact\b/.test(cardTypeLine(g, g.cards[id]!));
      const exiles = joueurs.map((p) => {
        const ids = p.zones.graveyard.filter(estArtefact);
        return [p, ids.map((id) => moveCardTo(g, id, "exile", "top").instanceId)] as const;
      });
      for (const p of joueurs) sacrifier(p, perms(p).filter((k) => /\bArtifact\b/.test(currentTypeLine(g, k))).map((k) => k.instanceId));
      for (const [p, ids] of exiles) for (const id of ids) if (g.cards[id]?.zone === "exile") moveCardTo(g, id, "battlefield", "top", { controllerId: p.id });
      return true;
    }
    case "reprendreUnType": {
      const pool = caster.zones.graveyard;
      const compte = (t: string) => pool.filter((id) => new RegExp(`\\b${t}\\b`).test(cardTypeLine(g, g.cards[id]!))).length;
      const pick = askReplacementChoice(caster.id, `${sourceName} : quel type de permanent ?`, PERMANENTS.map((t) => ({ id: t, label: `${NOMS_TYPES[t]} (${compte(t)})` })), [...PERMANENTS].sort((a, b) => compte(b) - compte(a))[0]!);
      const ids = pool.filter((id) => new RegExp(`\\b${pick}\\b`).test(cardTypeLine(g, g.cards[id]!)));
      for (const id of ids) moveCardTo(g, id, "hand", "top");
      if (ids.length > 0) log(g, null, `${caster.name} reprend ${plural(ids.length, "carte")} de son cimetière.`);
      return true;
    }
    case "jugementParForce": {
      const toutes = c.allMatching({ types: ["creature"], notTypes: [] });
      const forces = [...new Set(toutes.map((k) => creatureStats(g, k).power))].sort((a, b) => a - b);
      const epargnees = new Set<CardInstanceId>();
      for (const f of forces) {
        const de = toutes.filter((k) => creatureStats(g, k).power === f);
        const pick = de.length === 1 ? de[0]!.instanceId : askReplacementChoice(caster.id, `${sourceName} : quelle créature de force ${f} épargner ?`, de.map((k) => ({ id: k.instanceId, cardId: k.instanceId, label: nom(k.instanceId) })), de.find((k) => k.controllerId === caster.id)?.instanceId ?? de[0]!.instanceId);
        epargnees.add(pick);
      }
      for (const k of toutes) if (!epargnees.has(k.instanceId)) c.destroy(k);
      return true;
    }
    case "detruireMoinsFortes": {
      const k = legal[op.target] ? c.card(op.target) : undefined;
      if (!k || k.zone !== "battlefield") return true;
      const p = creatureStats(g, k).power;
      for (const o of c.allMatching({ types: ["creature"], notTypes: [] }).filter((o) => creatureStats(g, o).power < p)) c.destroy(o);
      return true;
    }
    case "blessuresAuxAnciennes": {
      const n = c.x + op.plus;
      for (const k of c.allMatching({ types: ["creature"], notTypes: [] }).filter((o) => o.enteredTurn !== g.turn.number)) dealDamage(g, sourceName, { kind: "card", id: k.instanceId }, n, c.damageFrom);
      return true;
    }
    case "rouletteDuCommandant": {
      for (const p of joueurs) {
        const commandants = [...p.zones.battlefield, ...p.zones.command].map((id) => g.cards[id]!).filter((k) => k.isCommander && k.ownerId === p.id);
        const n = Math.max(0, ...commandants.map((k) => g.cardData[k.cardId]?.manaValue ?? 0));
        if (!oui(p, `défausser ta main pour piocher ${n} cartes ?`, n > p.zones.hand.length ? "oui" : "non")) continue;
        for (const id of [...p.zones.hand]) {
          moveCardTo(g, id, "graveyard", "top");
          emit(g, { type: "discarded", playerId: p.id, cardId: id });
        }
        drawCards(g, p, n);
      }
      return true;
    }
    case "valseSinistre": {
      const ids = targets.map((t, i) => (legal[i] && t.kind === "card" && g.cards[t.id]?.zone === "graveyard" ? t.id : null)).filter((id): id is CardInstanceId => !!id);
      const melange = [...ids];
      for (let i = melange.length - 1; i > 0; i--) {
        const j = Math.floor((((g.rngState = (Math.imul(g.rngState, 1664525) + 1013904223) >>> 0) / 0x100000000) * (i + 1)));
        [melange[i], melange[j]] = [melange[j]!, melange[i]!];
      }
      const retour = melange.slice(0, 2);
      for (const id of retour) moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      for (const id of melange.slice(2)) moveCardTo(g, id, "library", "bottom");
      if (retour.length > 0) log(g, null, `${retour.map(nom).join(" et ")} ${retour.length > 1 ? "reviennent" : "revient"} sur le champ de bataille (au hasard).`);
      return true;
    }
    case "troupeauCurieux": {
      const p = joueur(op.target);
      const token = parseToken("3/3 green Beast creature tokens");
      if (!p || !token) return true;
      const n = perms(p).filter((k) => /\bArtifact\b/.test(currentTypeLine(g, k))).length;
      if (n > 0) c.makeTokens(token, [caster], n, false);
      return true;
    }
    case "canonDeBataille": {
      const choisis: CardInstanceId[] = [];
      for (const p of c.whoOf("opponents")) {
        const ids = perms(p).filter((k) => !/\bLand\b/.test(currentTypeLine(g, k))).map((k) => k.instanceId);
        if (ids.length === 0) continue;
        choisis.push(ids.length === 1 ? ids[0]! : askReplacementChoice(caster.id, `${sourceName} : quel permanent non-terrain de ${p.name} ?`, ids.map((id) => ({ id, cardId: id, label: nom(id) })), ids[0]!));
      }
      if (choisis.length === 0) return true;
      const j = Math.floor(((g.rngState = (Math.imul(g.rngState, 1664525) + 1013904223) >>> 0) / 0x100000000) * choisis.length);
      c.destroy(g.cards[choisis[j]!]!);
      return true;
    }
    case "blessuresAdversaireAuHasard": {
      const advs = opponentsOf(g, caster.id);
      if (advs.length === 0) return true;
      const j = Math.floor(((g.rngState = (Math.imul(g.rngState, 1664525) + 1013904223) >>> 0) / 0x100000000) * advs.length);
      dealDamage(g, sourceName, { kind: "player", id: advs[j]!.id }, op.amount, c.damageFrom);
      return true;
    }
    case "duelDeDefausse": {
      const defenseur = c.eventPlayer;
      const duo = [caster, ...(defenseur && defenseur.id !== caster.id ? [defenseur] : [])];
      for (const p of duo) drawCards(g, p, 1);
      const defaussees: { p: PlayerState; v: number }[] = [];
      for (const p of duo) {
        if (p.zones.hand.length === 0) continue;
        const [id] = choisirN(p, [...p.zones.hand], 1, "quelle carte défausser ?", true);
        const k = g.cards[id!]!;
        const v = g.cardData[k.cardId]?.manaValue ?? 0;
        moveCardTo(g, id!, "graveyard", "top");
        emit(g, { type: "discarded", playerId: p.id, cardId: id! });
        defaussees.push({ p, v });
      }
      const max = Math.max(0, ...defaussees.map((d) => d.v));
      const moi = defaussees.find((d) => d.p.id === caster.id);
      const self = ability ? g.cards[ability.sourceId] : undefined;
      if (moi && moi.v === max && self?.zone === "battlefield") addCounters(g, editCardOf(g, self), "+1/+1", op.counters);
      return true;
    }
    case "frapperSoiEtCible": {
      const self = ability ? g.cards[ability.sourceId] : undefined;
      const t = legal[op.target] ? targets[op.target] : undefined;
      if (!self || self.zone !== "battlefield" || !t) return true;
      const force = creatureStats(g, self).power;
      if (!oui(caster, `${nom(self.instanceId)} inflige ${force} blessures à toi et à la cible ?`)) return true;
      const de = { ...c.damageFrom, colors: colorsOf(g, self) };
      dealDamage(g, sourceName, { kind: "player", id: caster.id }, force, de);
      dealDamage(g, sourceName, t, force, de);
      return true;
    }
    case "sacrifierOuPerdre": {
      const n = caster.zones.graveyard.filter((id) => /\b(?:Instant|Sorcery)\b/.test(cardTypeLine(g, g.cards[id]!))).length * op.parCarte;
      for (const p of c.whoOf("opponents")) {
        const ids = sacrifiables(g, caster.id, p.id, creatures(p).filter((k) => !k.isToken)).map((k) => k.instanceId);
        const pick = ids.length === 0 ? "non" : askReplacementChoice(p.id, `${sourceName} : sacrifier une créature non-jeton, ou perdre ${n} points de vie ?`, [{ id: "non", label: `Perdre ${n} PV` }, ...ids.map((id) => ({ id, cardId: id, label: nom(id) }))], n > 4 ? ids[0]! : "non");
        if (pick === "non") changeLife(g, p.id, -n);
        else sacrificePermanent(g, g.cards[pick]!);
      }
      return true;
    }
    case "sacrificePlusForteDesBlesses": {
      for (const p of c.whoOf("opponents")) {
        if (p.lifeLost?.turn !== g.turn.number || p.lifeLost.amount <= 0) continue;
        const cs = sacrifiables(g, caster.id, p.id, creatures(p));
        if (cs.length === 0) continue;
        const max = Math.max(...cs.map((k) => creatureStats(g, k).power));
        const de = cs.filter((k) => creatureStats(g, k).power === max).map((k) => k.instanceId);
        sacrifier(p, choisirN(p, de, 1, "quelle créature sacrifier ?"));
      }
      return true;
    }
    case "sacrificePlusGrandeValeur": {
      const p = joueur(op.target);
      if (!p) return true;
      const cs = sacrifiables(g, caster.id, p.id, perms(p).filter((k) => /\b(?:Creature|Planeswalker)\b/.test(currentTypeLine(g, k))));
      if (cs.length === 0) return true;
      const max = Math.max(...cs.map(manaValue));
      sacrifier(p, choisirN(p, cs.filter((k) => manaValue(k) === max).map((k) => k.instanceId), 1, "quel permanent sacrifier ?"));
      return true;
    }
    case "piocherParEngagees": {
      const aura = ability ? g.cards[ability.sourceId] : undefined;
      const hote = aura?.attachedTo ? g.cards[aura.attachedTo] : undefined;
      if (!hote || hote.zone !== "battlefield") return true;
      if (g.combat) {
        removeAttacker(g.combat, hote.instanceId);
        delete g.combat.blockers[hote.instanceId];
      }
      const n = creatures(g.players[hote.controllerId]!).filter((k) => k.tapped).length;
      if (n > 0) drawCards(g, caster, n);
      return true;
    }
    case "revelerCartesNoires": {
      const noires = caster.zones.hand.filter((id) => (g.cardData[g.cards[id]!.cardId]?.colors ?? []).includes(COULEURS_NOIRES));
      if (noires.length === 0) return true;
      const k = legal[op.target] ? c.card(op.target) : undefined;
      if (!k || k.zone !== "battlefield") return true;
      const n = Number(askReplacementChoice(caster.id, `${sourceName} : combien de cartes noires révéler ?`, Array.from({ length: noires.length + 1 }, (_, i) => ({ id: String(i), label: `${i} carte${i > 1 ? "s" : ""}` })), String(noires.length)));
      if (n <= 0) return true;
      log(g, null, `${caster.name} révèle ${noires.slice(0, n).map(nom).join(", ")}.`);
      addContinuousEffect(g, { layer: "7c", duration: { type: "endOfTurn" }, affected: [k.instanceId], mod: { kind: "bonus", power: -n, toughness: -n } });
      return true;
    }
    case "zeloteForces": {
      const self = ability ? g.cards[ability.sourceId] : undefined;
      if (!self) return true;
      const x = Math.max(0, creatureStats(g, self).power);
      const toutes = c.allMatching({ types: ["creature"], notTypes: [] });
      const prises: CardInstanceId[] = [];
      for (;;) {
        const forces = new Set(prises.map((id) => creatureStats(g, g.cards[id]!).power));
        const restent = toutes.filter((k) => !prises.includes(k.instanceId) && !forces.has(creatureStats(g, k).power));
        if (restent.length === 0) break;
        const pick = askReplacementChoice(caster.id, `${sourceName} : quelle créature ajouter (forces différentes) ?`, [{ id: "non", label: "Terminer" }, ...restent.map((k) => ({ id: k.instanceId, cardId: k.instanceId, label: `${nom(k.instanceId)} (force ${creatureStats(g, k).power})` }))], restent.find((k) => k.controllerId === caster.id)?.instanceId ?? "non");
        if (pick === "non") break;
        prises.push(pick);
      }
      if (prises.length === 0) return true;
      addContinuousEffect(g, { layer: "7c", duration: { type: "endOfTurn" }, affected: prises, mod: { kind: "bonus", power: x, toughness: x } });
      addContinuousEffect(g, { layer: 6, duration: { type: "endOfTurn" }, affected: prises, mod: { kind: "keywords", keywords: ["vigilance"] } });
      return true;
    }
    case "presagerDeLaMain": {
      if (caster.zones.hand.length === 0) return true;
      const [id] = choisirN(caster, [...caster.zones.hand], 1, "quelle carte présager ?", true);
      const k = g.cards[id!]!;
      const data = g.cardData[k.cardId];
      let reste = op.reduction;
      const cout = (data?.faces?.[0]?.manaCost ?? data?.manaCost ?? "").replace(/\{(\d+)\}/g, (_, n: string) => {
        const garde = Math.max(0, parseInt(n, 10) - reste);
        reste -= parseInt(n, 10) - garde;
        return garde > 0 ? `{${garde}}` : "";
      }) || "{0}";
      const estTerrain = /\bLand\b/.test(data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "");
      const exilee = moveCardTo(g, id!, "exile", "top", { faceDown: true });
      if (exilee.zone === "exile" && !estTerrain) exilee.castPermission = { free: false, turn: g.turn.number, foretell: cout, reason: "présage" };
      log(g, null, `${caster.name} exile une carte face cachée, devenue présagée.`);
      return true;
    }
    case "decisionDeYuna": {
      const cs = sacrifiables(g, caster.id, caster.id, creatures(caster));
      if (cs.length === 0) return true;
      const [id] = choisirN(caster, cs.map((k) => k.instanceId), 1, "quelle créature sacrifier ?");
      if (!sacrificePermanent(g, g.cards[id!]!)) return true;
      drawCards(g, caster, 1);
      for (const type of ["Creature", "Land"]) {
        const ids = caster.zones.hand.filter((i) => new RegExp(`\\b${type}\\b`).test(cardTypeLine(g, g.cards[i]!)));
        if (ids.length === 0) continue;
        const pick = askReplacementChoice(caster.id, `${sourceName} : mettre une carte ${type === "Creature" ? "de créature" : "de terrain"} sur le champ de bataille ?`, [{ id: "non", label: "Aucune" }, ...ids.map((i) => ({ id: i, cardId: i, label: nom(i) }))], ids[0]!, true);
        if (pick !== "non") moveCardTo(g, pick, "battlefield", "top", { controllerId: caster.id });
      }
      return true;
    }
    case "terrainsDeLaMain": {
      for (let i = 0; i < op.count; i++) {
        const ids = caster.zones.hand.filter((id) => /\bLand\b/.test(cardTypeLine(g, g.cards[id]!)));
        if (ids.length === 0) break;
        const pick = askReplacementChoice(caster.id, `${sourceName} : mettre un terrain sur le champ de bataille engagé ? (${i + 1}/${op.count})`, [{ id: "non", label: "Aucun" }, ...ids.map((id) => ({ id, cardId: id, label: nom(id) }))], ids[0]!, true);
        if (pick === "non") break;
        moveCardTo(g, pick, "battlefield", "top", { controllerId: caster.id, tapped: true });
      }
      return true;
    }
    case "perteDesTouchesParNom": {
      const self = ability ? g.cards[ability.sourceId] : source;
      const nomSource = self ? g.cardData[self.cardId]?.name : undefined;
      const gagnes = caster.lifeGainedThisTurn?.turn === g.turn.number ? caster.lifeGainedThisTurn.amount : 0;
      if (!nomSource || gagnes <= 0) return true;
      for (const p of c.whoOf("opponents")) if (p.blesseParNoms?.includes(nomSource)) changeLife(g, p.id, -gagnes);
      return true;
    }
    case "contrerSortsAdverses": {
      for (const id of [...g.stack]) {
        const k = g.cards[id];
        if (!k || k.ability || k.zone !== "stack" || k.instanceId === source.instanceId || k.controllerId === caster.id) continue;
        const n = nom(id);
        if (cantBeCountered(g, k, source)) {
          log(g, null, `${n} ne peut pas être contré(e).`);
          continue;
        }
        emit(g, { type: "action", action: "contre", playerId: caster.id, cardId: k.instanceId, lanceur: k.controllerId });
        moveCardTo(g, k.instanceId, "graveyard", "top");
        log(g, null, `${n} est contré(e).`);
      }
      return true;
    }
    case "rendreCarteExilee": {
      const sid = ability?.sourceId;
      const ids = Object.values(g.cards).filter((k) => k.zone === "exile" && k.exiledWith === sid).map((k) => k.instanceId);
      if (ids.length === 0) return true;
      const id = ids.length === 1 ? ids[0]! : askReplacementChoice(caster.id, `${sourceName} : quelle carte exilée remettre au cimetière ?`, ids.map((i) => ({ id: i, cardId: i, label: nom(i) })), ids[0]!);
      const terrain = /\bLand\b/.test(cardTypeLine(g, g.cards[id]!));
      moveCardTo(g, id, "graveyard", "top");
      const token = terrain ? null : parseToken("2/2 black Rogue creature token");
      if (terrain) createNamedTokens(g, caster, "Treasure", 1, false);
      else if (token) c.makeTokens(token, [caster], 1, false);
      return true;
    }
    case "figerCreaturesAffrontement": {
      const p = c.eventPlayer;
      if (!c.state.clashWon || !p) return true;
      for (const k of creatures(p)) {
        const t = editCardOf(g, k);
        t.skipUntap = { player: p.id, steps: (k.skipUntap?.player === p.id ? k.skipUntap.steps : 0) + 1 };
      }
      return true;
    }
    case "sacrificeTypeCommun": {
      const id = ability?.eventCardId;
      const parti = id ? g.cards[id] : undefined;
      if (!parti) return true;
      const types = ["Artifact", "Battle", "Creature", "Enchantment", "Land", "Planeswalker"].filter((t) => new RegExp(`\\b${t}\\b`).test(cardTypeLine(g, parti)));
      for (const p of c.whoOf("opponents")) {
        const cs = sacrifiables(g, caster.id, p.id, perms(p).filter((k) => types.some((t) => new RegExp(`\\b${t}\\b`).test(currentTypeLine(g, k)))));
        if (cs.length > 0) sacrifier(p, choisirN(p, cs.map((k) => k.instanceId), 1, "quel permanent sacrifier ?"));
      }
      return true;
    }
    case "transplanerSansPlans":
      return true;
  }
}
