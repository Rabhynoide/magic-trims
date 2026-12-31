import { creatureStats, isCreature } from "../combat.js";
import type { Effect } from "../effects.js";
import { editCard, editCardOf } from "../etat-copie.js";
import { addContinuousEffect } from "../layers.js";
import { askReplacementChoice } from "../replacement.js";
import {
  addCounters, addRevealed, announceReveal, applySpellEffects, cardName, changeLife, copiable, currentTypeLine, emit, giveControl, grantKeywords, log,
  moveCardTo, opponentsOf, plural, tapCard, untap,
} from "../reducer.js";
import { apnapRank } from "../reducer-effets.js";
import { addDelayedAction } from "../reducer-sorts.js";
import { shuffleInPlace } from "../rng.js";
import { cardTypeLine } from "../statics.js";
import type { TokenSpec } from "../effects-types.js";
import type { CardInstance, CardInstanceId, PlayerState } from "../types.js";
import type { EffectContext } from "./context.js";
import { proposerPaiement } from "./cout-resolution.js";
import { peutEnchanter } from "./dessus.js";
import { creerJetonsCopies, hoteConnu } from "./jetons-copies.js";
import { attachByEffect } from "./modifications.js";

const PERMANENT = /\b(?:Artifact|Battle|Creature|Enchantment|Land|Planeswalker)\b/;

/** Effets de `lecteurs/precons-lot5a.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyPreconsLot5a(c: EffectContext, effect: Effect): boolean {
  if (effect.type !== "preconsLot5a") return false;
  const { g, caster, source, ability, sourceName, targets, legal } = c;
  const op = effect.op;
  const nom = (id: CardInstanceId) => cardName(g, g.cards[id]!);
  const porteur = ability?.sourceId ?? source.instanceId;
  const typeDe = (id: CardInstanceId) => cardTypeLine(g, g.cards[id]!);
  const mv = (id: CardInstanceId) => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
  const cible = (i: number): CardInstance | undefined => (legal[i] ? c.card(i) : undefined);
  /** L'objet nommé, s'il est sur le champ de bataille. */
  const enJeu = (id: CardInstanceId | undefined): CardInstance | undefined => (id && g.cards[id]?.zone === "battlefield" ? g.cards[id] : undefined);
  const creatures = (p: PlayerState) => p.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
  const force = (id: CardInstanceId) => creatureStats(g, g.cards[id]!).power;
  /** Une carte parmi `ids` (choix obligatoire). */
  const choisir = (p: PlayerState, ids: CardInstanceId[], question: string, conseil = ids[0]): CardInstanceId | undefined =>
    ids.length <= 1 ? ids[0] : askReplacementChoice(p.id, `${sourceName} : ${question}`, ids.map((id) => ({ id, cardId: id, label: nom(id) })), conseil!);
  /** Chaque joueur encore en jeu, dans l'ordre du tour, à partir de `debut`. */
  const aPartirDe = (debut: string, sens = 1): PlayerState[] => {
    const n = g.turnOrder.length;
    const i = Math.max(0, g.turnOrder.indexOf(debut));
    return g.turnOrder.map((_, k) => g.players[g.turnOrder[(i + sens * k + n * n) % n]!]!).filter((p) => !p.hasConceded);
  };
  const reveler = (p: PlayerState, ids: CardInstanceId[]) => {
    for (const id of ids) addRevealed(g, g.cards[id]!, g.turnOrder);
    announceReveal(g, p.id, ids);
    log(g, null, `${p.name} révèle ${ids.length > 0 ? ids.map(nom).join(", ") : "aucune carte"} (${sourceName}).`);
  };
  /** « on the bottom of your library in a random order ». */
  const dessousAuHasard = (ids: CardInstanceId[]) => {
    const ordre = [...ids];
    g.rngState = shuffleInPlace(ordre, g.rngState);
    for (const id of ordre) moveCardTo(g, id, "library", "bottom");
  };
  const creerJetons = (token: TokenSpec): CardInstanceId[] => {
    const avant = new Set(Object.keys(g.cards));
    c.makeTokens(token, [caster], 1, false);
    return Object.keys(g.cards).filter((id) => !avant.has(id) && enJeu(id)?.isToken);
  };

  switch (op.op) {
    case "engagerOuDegagerParEvenement": {
      const k = cible(op.target);
      const joueur = c.eventPlayer;
      if (!k || k.zone !== "battlefield" || !joueur || joueur.hasConceded) return true;
      const conseil = k.controllerId === joueur.id ? (k.tapped ? "untap" : "none") : k.tapped ? "none" : "tap";
      const choix = askReplacementChoice(joueur.id, `${sourceName} : que faire de ${cardName(g, k)} ?`, [{ id: "tap", label: "L'engager" }, { id: "untap", label: "Le dégager" }, { id: "none", label: "Ne rien faire" }], conseil);
      if (choix === "tap" && !k.tapped) {
        tapCard(g, k);
        log(g, null, `${cardName(g, k)} s'engage.`);
      } else if (choix === "untap" && k.tapped) {
        untap(g, k);
        log(g, null, `${cardName(g, k)} se dégage.`);
      }
      return true;
    }
    case "revelerEtFaireChoisir": {
      const vues = caster.zones.library.slice(0, op.cartes);
      reveler(caster, vues);
      const prises: CardInstanceId[] = [];
      for (const p of aPartirDe(caster.id).filter((x) => opponentsOf(g, caster.id).some((o) => o.id === x.id))) {
        const libres = vues.filter((id) => !prises.includes(id) && !/\bLand\b/.test(typeDe(id)));
        const pick = choisir(p, libres, `quelle carte ira dans la main de ${caster.name} ?`, [...libres].sort((a, b) => mv(a) - mv(b))[0]);
        if (!pick) break;
        prises.push(pick);
        log(g, null, `${p.name} choisit ${nom(pick)}.`);
      }
      for (const id of prises) moveCardTo(g, id, "hand", "top");
      dessousAuHasard(vues.filter((id) => !prises.includes(id)));
      return true;
    }
    case "gloireOuFortune": {
      const gloire: PlayerState[] = [];
      const fortune: PlayerState[] = [];
      for (const p of aPartirDe(g.turn.activePlayerId).filter((x) => opponentsOf(g, caster.id).some((o) => o.id === x.id))) {
        const choix = askReplacementChoice(p.id, `${sourceName} : gloire ou fortune ?`, [
          { id: "gloire", label: `Gloire : ${caster.name} prend le contrôle d'une de tes créatures jusqu'à la fin du tour` },
          { id: "fortune", label: `Fortune : ${caster.name} pioche une carte et crée un Trésor` },
        ], creatures(p).length === 0 ? "gloire" : "fortune");
        (choix === "gloire" ? gloire : fortune).push(p);
        log(g, null, `${p.name} choisit ${choix === "gloire" ? "la gloire" : "la fortune"}.`);
      }
      const prises: CardInstanceId[] = [];
      for (const p of gloire) {
        const ids = creatures(p);
        const pick = choisir(caster, ids, `de quelle créature de ${p.name} prendre le contrôle ?`, [...ids].sort((a, b) => force(b) - force(a))[0]);
        if (pick) prises.push(pick);
      }
      for (const id of prises) giveControl(g, editCard(g, id), caster.id, { type: "endOfTurn" });
      for (const id of prises) {
        if (!enJeu(id)) continue;
        untap(g, editCard(g, id));
        grantKeywords(g, editCard(g, id), ["haste"]);
      }
      if (prises.length > 0) log(g, null, `${caster.name} prend le contrôle de ${prises.map(nom).join(", ")} jusqu'à la fin du tour.`);
      for (let i = 0; i < fortune.length; i++) applySpellEffects(g, source, op.fortune, [], []);
      return true;
    }
    case "succession": {
      const dir = askReplacementChoice(caster.id, `${sourceName} : choisis un sens`, [{ id: "left", label: "Gauche (sens du tour)" }, { id: "right", label: "Droite (sens inverse du tour)" }], "left");
      // Aeon Engine : l'ordre du tour est inversé, mais la place des joueurs autour de la table ne change pas.
      const ordre = aPartirDe(caster.id, (dir === "left") !== !!g.ordreInverse ? 1 : -1);
      const prises: { id: CardInstanceId; a: PlayerState }[] = [];
      ordre.forEach((p, i) => {
        const voisin = ordre[(i + 1) % ordre.length]!;
        if (voisin.id === p.id) return;
        const ids = creatures(voisin);
        const pick = choisir(p, ids, `quelle créature de ${voisin.name} choisis-tu ?`, [...ids].sort((a, b) => force(b) - force(a))[0]);
        if (!pick) return;
        prises.push({ id: pick, a: p });
        log(g, null, `${p.name} choisit ${nom(pick)}.`);
      });
      for (const { id, a } of prises) giveControl(g, editCard(g, id), a.id);
      for (const { id, a } of prises) log(g, null, `${a.name} prend le contrôle de ${nom(id)}.`);
      return true;
    }
    case "recommencerSiGagne": {
      // « If you win, repeat this process » : sans choix, tant que l'affrontement est gagné (la bibliothèque finit par se vider).
      for (let tour = 0; tour < 200; tour++) {
        applySpellEffects(g, source, op.effets, [], []);
        if (!affronter()) return true;
      }
      return true;
    }
    case "exilerJusquaPermanents": {
      const x = enJeu(porteur)?.timesMutated ?? g.cards[porteur]?.lastKnown?.mutations ?? 0;
      const permanents: CardInstanceId[] = [];
      const exilees: string[] = [];
      while (permanents.length < x && caster.zones.library.length > 0) {
        const id = caster.zones.library[0]!;
        exilees.push(nom(id));
        const k = moveCardTo(g, id, "exile", "top");
        if (PERMANENT.test(typeDe(k.instanceId))) permanents.push(k.instanceId);
      }
      if (exilees.length > 0) log(g, null, `${caster.name} exile ${exilees.join(", ")} (${sourceName}).`);
      // 303.4f, 303.4g : chaque Aura choisit ce qu'elle enchante avant que rien n'arrive ; sans hôte possible, elle reste exilée.
      const poses = permanents.flatMap((id): { id: CardInstanceId; hote?: { kind: "card" | "player"; id: string } }[] => {
        if (g.cards[id]?.zone !== "exile") return [];
        if (!/\bAura\b/.test(typeDe(id))) return [{ id }];
        const hotes = [...g.turnOrder.flatMap((p) => g.players[p]!.zones.battlefield.map((h) => ({ kind: "card" as const, id: h as string }))), ...aPartirDe(caster.id).map((p) => ({ kind: "player" as const, id: p.id as string }))].filter((h) => peutEnchanter(g, g.cards[id]!, h, caster.id));
        if (hotes.length === 0) return [];
        const pick = hotes.length === 1 ? hotes[0]!.id : askReplacementChoice(caster.id, `${sourceName} : que doit enchanter ${nom(id)} ?`, hotes.map((h) => ({ id: h.id, ...(h.kind === "card" ? { cardId: h.id } : {}), label: h.kind === "card" ? nom(h.id) : g.players[h.id]!.name })), hotes[0]!.id);
        return [{ id, hote: hotes.find((h) => h.id === pick)! }];
      });
      for (const { id, hote } of poses) {
        const n = nom(id);
        const k = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
        if (k.zone !== "battlefield") continue;
        c.noteObject(k.instanceId);
        if (hote) attachByEffect(g, editCardOf(g, k), hote.kind === "card" ? { kind: "card", card: g.cards[hote.id]! } : { kind: "player", id: hote.id });
        log(g, null, `${caster.name} met ${n} sur le champ de bataille (${sourceName}).`);
      }
      return true;
    }
    case "copiesQuiBloquent": {
      const combat = g.combat;
      if (!combat) return true;
      const visee = (id: CardInstanceId) => {
        const objet = combat.attackTargets?.[id];
        return combat.attackers[id] === caster.id && (!objet || /\bPlaneswalker\b/.test(currentTypeLine(g, g.cards[objet]!)));
      };
      const attaquants = Object.keys(combat.attackers).filter((id) => visee(id) && enJeu(id) && isCreature(g, g.cards[id]!));
      // Les valeurs copiables sont celles du moment où l'effet s'applique (707.2) : lues avant qu'aucun jeton n'arrive.
      const copies = attaquants.map((id) => ({ id, valeurs: g.cards[id]!.faceDown ? undefined : { ...copiable(g, g.cards[id]!) } }));
      for (const { id, valeurs } of copies) {
        if (valeurs) creerJetonsCopies(c, valeurs, { bloque: id });
        // 708.2a : une créature face cachée n'a pour valeurs copiables que 2/2, sans nom ni couleur.
        else c.makeTokens({ power: "2", toughness: "2", colors: [], subtypes: [], keywords: [], artifact: false }, [caster], 1, false, { blocks: id, exileEndOfCombat: true });
      }
      return true;
    }
    case "devenirCreaturesArtefacts": {
      const ids = targets.flatMap((t, i) => (t.kind === "card" && legal[i] && enJeu(t.id) ? [t.id] : []));
      if (ids.length === 0) return true;
      // Sans durée : l'effet dure tant que l'objet reste sur le champ de bataille (611.2a) ; il garde ses autres types (205.1b).
      const toujours = { duration: { type: "forever" as const }, affected: ids };
      addContinuousEffect(g, { layer: 4, ...toujours, mod: { kind: "addCardTypes", types: ["Artifact", "Creature"] } });
      addContinuousEffect(g, { layer: "7b", ...toujours, mod: { kind: "basePT", power: op.force, toughness: op.endurance } });
      addDelayedAction(g, { action: "sacrifice", cardIds: ids, controllerId: caster.id, player: "any", sourceId: porteur });
      log(g, null, `${ids.map(nom).join(", ")} : ${plural(ids.length, "créature-artefact", "créatures-artefacts")} ${op.force}/${op.endurance} (${sourceName}).`);
      return true;
    }
    case "exilerAvecSesAuras": {
      const hote = enJeu(hoteConnu(c)?.carte.instanceId);
      if (!hote) return true;
      const id = hote.instanceId;
      const n = cardName(g, hote);
      const auras = Object.values(g.cards).filter((k) => k.zone === "battlefield" && k.attachedTo === id && /\bAura\b/.test(currentTypeLine(g, k))).map((k) => k.instanceId);
      // Les Auras d'abord : sinon elles iraient au cimetière en perdant leur hôte, alors que tout part en même temps.
      for (const a of auras) moveCardTo(g, a, "exile", "top");
      moveCardTo(g, id, "exile", "top");
      log(g, null, `${n} et ${plural(auras.length, "Aura")} sont exilées (${sourceName}).`);
      // Un jeton exilé a cessé d'exister (111.7) : rien ne reviendra ; pas plus si la créature est allée ailleurs (commandant, 903.9b).
      if (g.cards[id]?.zone !== "exile") return true;
      const cardIds = [id, ...auras.filter((a) => g.cards[a]?.zone === "exile")];
      const suivant = g.turnOrder[(g.turnOrder.indexOf(g.turn.activePlayerId) + 1) % g.turnOrder.length] ?? g.turn.activePlayerId;
      (g.delayedTriggers ??= []).push({
        text: "At the beginning of the end step, return that card to the battlefield under its owner's control. If you do, return the other cards exiled this way to the battlefield under their owners' control attached to that creature.",
        sourceId: porteur, controllerId: caster.id, cardId: id, cardIds, mouvements: Object.fromEntries(cardIds.map((x) => [x, g.cards[x]!.moves ?? 0])), step: "end", zone: "exile",
        playerId: g.turn.step === "end" || g.turn.step === "cleanup" ? suivant : g.turn.activePlayerId,
      });
      return true;
    }
    case "revenirAvecSesAuras": {
      const id = ability?.eventCardId;
      const encore = ability?.batch ?? [];
      const carte = id && encore.includes(id) ? g.cards[id] : undefined;
      if (!carte || carte.zone !== "exile") return true;
      const n = cardName(g, carte);
      const hote = moveCardTo(g, carte.instanceId, "battlefield", "top", { controllerId: carte.ownerId });
      if (hote.zone !== "battlefield") return true;
      log(g, null, `${n} revient sur le champ de bataille (${sourceName}).`);
      for (const a of encore.filter((x) => x !== id && g.cards[x]?.zone === "exile")) {
        const aura = g.cards[a]!;
        // Une Aura qui ne peut pas enchanter cette créature reste exilée (303.4i) ; une carte qui n'est plus une Aura (grâce) revient sans hôte.
        const estAura = /\bAura\b/.test(cardTypeLine(g, aura)) && !/\bCreature\b/.test(cardTypeLine(g, aura));
        if (estAura && !peutEnchanter(g, aura, { kind: "card", id: hote.instanceId }, aura.ownerId)) {
          log(g, null, `${nom(a)} ne peut pas enchanter ${n} : elle reste exilée.`);
          continue;
        }
        const revenue = moveCardTo(g, a, "battlefield", "top", { controllerId: aura.ownerId });
        if (estAura && revenue.zone === "battlefield") attachByEffect(g, editCardOf(g, revenue), { kind: "card", card: g.cards[hote.instanceId]! });
      }
      return true;
    }
    case "contrat": {
      const id = ability?.eventCardId;
      const k = id ? g.cards[id] : undefined;
      if (!id || !k) return true;
      // 608.2h : « its controller », même si la créature est partie ; « attacking one of your opponents » : le joueur, pas ses planeswalkers.
      const defenseur = g.combat?.attackers[id];
      const contreUnAdversaire = !!enJeu(id) && !!defenseur && !g.combat?.attackTargets?.[id] && opponentsOf(g, caster.id).some((p) => p.id === defenseur);
      if (contreUnAdversaire) {
        addContinuousEffect(g, { layer: "7c", duration: { type: "endOfTurn" }, affected: [id], mod: { kind: "bonus", power: op.force, toughness: 0 } });
        log(g, null, `${cardName(g, k)} gagne +${op.force}/+0 jusqu'à la fin du tour (${sourceName}).`);
      } else changeLife(g, k.zone === "battlefield" ? k.controllerId : (k.lastKnown?.controllerId ?? k.controllerId), -op.perte);
      return true;
    }
    case "payerPuisCopierAura": {
      const auras = new Map(Object.values(g.cards).filter((k) => k.zone === "battlefield" && k.attachedTo === porteur && k.controllerId === caster.id && /\bAura\b/.test(currentTypeLine(g, k))).map((k) => [k.instanceId, { moves: k.moves ?? 0, ...copiable(g, k) }]));
      if (!proposerPaiement(c, caster, [op.cost], "yes", false)) return true;
      const partie = [...auras].find(([id, v]) => g.cards[id]?.zone !== "battlefield" || (g.cards[id]!.moves ?? 0) !== v.moves);
      if (partie) applySpellEffects(g, source, [{ type: "reflexive", effects: { targets: [], effects: [{ type: "preconsLot5a", op: { op: "copierAuraSurAttaquantes", dataId: partie[1].dataId, faceIndex: partie[1].faceIndex } }], unknown: [] } }], [], []);
      return true;
    }
    case "copierAuraSurAttaquantes": {
      const autres = Object.keys(g.combat?.attackers ?? {}).filter((id) => id !== porteur && enJeu(id)?.controllerId === caster.id && isCreature(g, g.cards[id]!));
      for (const id of autres) creerJetonsCopies(c, { dataId: op.dataId, faceIndex: op.faceIndex }, { attache: id });
      return true;
    }
    case "jetonPuisRetourAttache": {
      const jetons = creerJetons(op.token);
      const jeton = choisir(caster, jetons, "à quel jeton attacher la carte ?");
      if (jeton) applySpellEffects(g, source, [{ type: "reflexive", effects: { targets: [op.cible], effects: [{ type: "preconsLot5a", op: { op: "revenirAttacheAuJeton", target: 0, jeton } }], unknown: [] } }], [], []);
      return true;
    }
    case "revenirAttacheAuJeton": {
      const carte = cible(op.target);
      if (!carte || carte.zone !== "graveyard") return true;
      const jeton = enJeu(op.jeton);
      // 303.4i : une Aura qui ne peut pas enchanter ce jeton (parti, protégé) reste au cimetière ; un Équipement arrive sans être attaché (301.5c).
      if (/\bAura\b/.test(typeDe(carte.instanceId)) && !(jeton && peutEnchanter(g, carte, { kind: "card", id: jeton.instanceId }, caster.id))) return true;
      const n = cardName(g, carte);
      const k = moveCardTo(g, carte.instanceId, "battlefield", "top", { controllerId: caster.id });
      log(g, null, `${n} revient du cimetière sur le champ de bataille.`);
      if (jeton && k.zone === "battlefield") attachByEffect(g, editCardOf(g, k), { kind: "card", card: g.cards[jeton.instanceId]! });
      return true;
    }
    case "ombreChangeante": {
      const soi = enJeu(porteur);
      const aura = enJeu(op.donneur);
      // 704.3 : l'Aura sans hôte n'est mise au cimetière qu'après la résolution.
      if (aura) g.auraTenue = aura.instanceId;
      if (soi) c.destroy(soi);
      const vues: CardInstanceId[] = [];
      let trouvee: CardInstanceId | undefined;
      for (const id of caster.zones.library) {
        vues.push(id);
        if (!/\bCreature\b/.test(typeDe(id))) continue;
        trouvee = id;
        break;
      }
      reveler(caster, vues);
      if (trouvee) {
        const n = nom(trouvee);
        const k = moveCardTo(g, trouvee, "battlefield", "top", { controllerId: caster.id });
        log(g, null, `${caster.name} met ${n} sur le champ de bataille.`);
        const la = enJeu(op.donneur);
        if (la && k.zone === "battlefield" && !attachByEffect(g, editCardOf(g, la), { kind: "card", card: g.cards[k.instanceId]! })) log(g, null, `${cardName(g, la)} ne peut pas être attachée à ${n}.`);
      }
      delete g.auraTenue;
      const reste = enJeu(op.donneur);
      if (reste && !reste.attachedTo) {
        log(g, null, `${cardName(g, reste)} n'est plus attachée et va au cimetière.`);
        moveCardTo(g, reste.instanceId, "graveyard", "top");
      }
      dessousAuHasard(vues.filter((id) => id !== trouvee));
      return true;
    }
    case "jetonSelonAttaches": {
      const ici = enJeu(porteur);
      const attaches = ici ? Object.values(g.cards).filter((k) => k.zone === "battlefield" && k.attachedTo === porteur) : (g.cards[porteur]?.lastKnown?.attaches ?? []).flatMap((id) => (g.cards[id] ? [g.cards[id]!] : []));
      const n = attaches.filter((k) => k.instanceId !== op.donneur && /\b(?:Aura|Equipment)\b/.test(currentTypeLine(g, k))).length;
      for (const id of creerJetons(op.token)) if (n > 0) addCounters(g, editCard(g, id), op.kind, n);
      return true;
    }
    case "aventureDepuisCimetiere": {
      const soi = g.cards[porteur];
      if (!soi || soi.zone !== "graveyard" || !g.cardData[soi.cardId]?.faces?.[1]) return true;
      editCard(g, porteur).castPermission = { free: false, turn: g.turn.number, untilNextTurnEnd: true, castFace: 1, auCimetiere: true, reason: sourceName, caster: caster.id };
      log(g, null, `${caster.name} peut lancer ${g.cardData[soi.cardId]!.faces![1]!.name} depuis le cimetière jusqu'à la fin de son prochain tour.`);
      return true;
    }
    case "regarderRevelerTerrain": {
      const id = caster.zones.library[0];
      if (!id) return true;
      addRevealed(g, g.cards[id]!, [caster.id]);
      log(g, null, `${caster.name} regarde la carte du dessus de sa bibliothèque (${sourceName}).`);
      if (!/\bLand\b/.test(typeDe(id))) return true;
      if (askReplacementChoice(caster.id, `${sourceName} : révéler ${nom(id)} ?`, [{ id: "oui", cardId: id, label: "La révéler" }, { id: "non", label: "Ne pas la révéler" }], "oui", true) !== "oui") return true;
      reveler(caster, [id]);
      applySpellEffects(g, source, op.siRevelee, [], []);
      return true;
    }
    case "detournerLesJetons": {
      (g.jetonsDetournes ??= []).push({ turn: g.turn.number, controllerId: caster.id, id: `${porteur}:${g.jetonsDetournes?.length ?? 0}`, nom: sourceName });
      log(g, null, `Ce tour-ci, les jetons qui seraient créés sous le contrôle d'un adversaire de ${caster.name} le sont sous le sien.`);
      return true;
    }
    default: {
      const jamais: never = op;
      return jamais;
    }
  }

  /** 701.30 : le contrôleur affronte un adversaire de son choix ; rend vrai s'il gagne. */
  function affronter(): boolean {
    const adversaires = opponentsOf(g, caster.id).filter((p) => !p.hasConceded);
    if (adversaires.length === 0) return false;
    const pris = adversaires.length === 1 ? adversaires[0]!.id : askReplacementChoice(caster.id, `${sourceName} : quel adversaire affronter ?`, adversaires.map((p) => ({ id: p.id, label: p.name })), adversaires[0]!.id);
    const adversaire = g.players[pris]!;
    const duo = [caster, adversaire].sort((a, b) => apnapRank(g, a.id) - apnapRank(g, b.id));
    const dessus = duo.map((p) => ({ p, id: p.zones.library[0] }));
    const valeur = (p: PlayerState) => {
      const id = dessus.find((d) => d.p.id === p.id)!.id;
      return id ? mv(id) : -1;
    };
    for (const { p, id } of dessus) if (id) reveler(p, [id]);
    const gagne = valeur(caster) > valeur(adversaire);
    const perdu = valeur(adversaire) > valeur(caster);
    log(g, null, `${caster.name} ${gagne ? "gagne" : "ne gagne pas"} l'affrontement contre ${adversaire.name}.`);
    // 701.30b : chacun choisit, dans l'ordre du tour, puis les cartes bougent ensemble.
    const dessous = dessus.filter(({ p, id }) => id && askReplacementChoice(p.id, `${sourceName} : où remettre ${nom(id)} ?`, [{ id: "dessus", cardId: id, label: "Au-dessus de ta bibliothèque" }, { id: "dessous", label: "Au-dessous" }], "dessus") === "dessous");
    for (const { p, id } of dessous) {
      moveCardTo(g, id!, "library", "bottom");
      log(g, null, `${p.name} met la carte révélée au-dessous de sa bibliothèque.`);
    }
    emit(g, { type: "clashed", playerId: caster.id, won: gagne });
    emit(g, { type: "clashed", playerId: adversaire.id, won: perdu });
    return gagne;
  }
}
