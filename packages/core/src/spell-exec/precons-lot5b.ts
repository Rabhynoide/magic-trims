import { creatureStats, isCreature } from "../combat.js";
import type { Effect } from "../effects.js";
import type { ResolutionCost } from "../effects-types-cibles.js";
import { editCard, editCardOf } from "../etat-copie.js";
import { flipCoin } from "../pile-ou-face.js";
import { askReplacementChoice } from "../replacement.js";
import {
  addCounters, addRevealed, applySpellEffects, cardName, changeLife, copiable, currentTypeLine, drawCards, giveControl, grantKeywords, log, moveCardTo, opponentsOf, plural, tapCard, untap,
} from "../reducer.js";
import { cardTypeLine } from "../statics.js";
import { TERRAINS_NON_BASE } from "../statics-couleurs.js";
import type { CardInstance, CardInstanceId, PlayerId, PlayerState } from "../types.js";
import type { EffectContext } from "./context.js";
import { devenirCopie } from "./copies.js";
import { proposerPaiement } from "./cout-resolution.js";
import { peutEnchanter } from "./dessus.js";
import { resolvingStack } from "./lancer-jouer.js";
import { attachByEffect } from "./modifications.js";

const PERMANENT_NON_TERRAIN = /\b(?:Artifact|Battle|Creature|Enchantment|Planeswalker)\b/;

/** Effets de `lecteurs/precons-lot5b.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyPreconsLot5b(c: EffectContext, effect: Effect): boolean {
  if (effect.type !== "preconsLot5b") return false;
  const { g, caster, source, ability, sourceName, targets, legal, state } = c;
  const op = effect.op;
  const nom = (id: CardInstanceId) => cardName(g, g.cards[id]!);
  const porteur = ability?.sourceId ?? source.instanceId;
  const typeDe = (id: CardInstanceId) => cardTypeLine(g, g.cards[id]!);
  const estTerrain = (id: CardInstanceId) => /\bLand\b/.test(typeDe(id));
  const mv = (id: CardInstanceId) => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
  const cible = (i: number): CardInstance | undefined => (legal[i] ? c.card(i) : undefined);
  /** L'objet nommé, s'il est sur le champ de bataille. */
  const enJeu = (id: CardInstanceId | undefined): CardInstance | undefined => (id && g.cards[id]?.zone === "battlefield" ? g.cards[id] : undefined);
  /** Le contrôleur d'un objet, ou le dernier connu s'il est parti (608.2h). */
  const controleur = (id: CardInstanceId): PlayerId | undefined => {
    const k = g.cards[id];
    return k?.zone === "battlefield" || k?.zone === "stack" ? k.controllerId : (k?.lastKnown?.controllerId ?? k?.controllerId);
  };
  /** Une carte parmi `ids` (choix obligatoire). */
  const choisir = (p: PlayerState, ids: CardInstanceId[], question: string, conseil = ids[0]): CardInstanceId | undefined =>
    ids.length <= 1 ? ids[0] : askReplacementChoice(p.id, `${sourceName} : ${question}`, ids.map((id) => ({ id, cardId: id, label: nom(id) })), conseil!);
  /** Chaque joueur encore en jeu, dans l'ordre du tour, à partir du joueur actif (101.4). */
  const dansLOrdre = (): PlayerState[] => {
    const i = Math.max(0, g.turnOrder.indexOf(g.turn.activePlayerId));
    return g.turnOrder.map((_, k) => g.players[g.turnOrder[(i + k) % g.turnOrder.length]!]!).filter((p) => !p.hasConceded);
  };
  /** « an opponent » : le contrôleur désigne lequel. */
  const unAdversaire = (question: string): PlayerState | undefined => {
    const adversaires = opponentsOf(g, caster.id).filter((p) => !p.hasConceded);
    if (adversaires.length <= 1) return adversaires[0];
    return g.players[askReplacementChoice(caster.id, `${sourceName} : ${question}`, adversaires.map((p) => ({ id: p.id, label: p.name })), adversaires[0]!.id)];
  };
  /** Lancer pendant la résolution sans payer le coût de mana (608.2g). */
  const permettre = (id: CardInstanceId) => {
    editCard(g, id).castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, reason: sourceName, caster: caster.id };
  };

  switch (op.op) {
    case "changerCiblesSiSecret": {
      const vise = cible(op.target);
      const revele = ability?.joueurRevele ?? g.cards[porteur]?.secretPlayer;
      if (!vise || vise.zone !== "stack") return true;
      const meVise = (vise.targets ?? []).some((t) => (t.kind === "player" ? t.id === caster.id : enJeu(t.id)?.controllerId === caster.id));
      if (!revele || vise.controllerId !== revele || !meVise) {
        log(g, null, `${sourceName} : ${cardName(g, vise)} garde ses cibles (${!revele || vise.controllerId !== revele ? "le joueur révélé ne le contrôle pas" : `ne vise ni ${caster.name} ni un de ses permanents`}).`);
        return true;
      }
      const k = editCardOf(g, vise);
      k.newTargets = true;
      k.retargetBy = caster.id;
      log(g, null, `${caster.name} peut choisir de nouvelles cibles pour ${cardName(g, k)}.`);
      return true;
    }
    case "secretsEchanges": {
      const lui = legal[op.target] ? c.player(op.target) : undefined;
      if (!lui) return true;
      for (let tour = 0; tour < 200; tour++) {
        drawCards(g, lui, op.lui);
        const possible = Math.min(op.toi, caster.zones.library.length);
        const n = askReplacementChoice(caster.id, `${sourceName} : combien de cartes piocher ?`, Array.from({ length: op.toi + 1 }, (_, i) => ({ id: String(op.toi - i), label: plural(op.toi - i, "carte") })), String(possible));
        if (n !== "0") drawCards(g, caster, parseInt(n, 10));
        if (lui.hasConceded || caster.hasConceded) return true;
        const encore = askReplacementChoice(lui.id, `${sourceName} : recommencer ?`, [{ id: "non", label: "S'arrêter là" }, { id: "oui", label: `Recommencer : tu pioches ${plural(op.lui, "carte")}, puis ${caster.name} en pioche jusqu'à ${op.toi}` }], "non");
        if (encore !== "oui") return true;
        log(g, null, `${lui.name} recommence (${sourceName}).`);
      }
      return true;
    }
    case "sauverPuisDetruire": {
      const tous = () => g.turnOrder.flatMap((p) => g.players[p]!.zones.battlefield).filter((id) => !/\bLand\b/.test(currentTypeLine(g, g.cards[id]!)));
      const sauves: CardInstanceId[] = [];
      for (const p of [caster, ...dansLOrdre().filter((x) => x.id !== caster.id)]) {
        const libres = tous().filter((id) => g.cards[id]!.controllerId !== p.id && !sauves.includes(id));
        // Le conseil : le permanent le moins gênant à laisser à un autre.
        const pick = choisir(p, libres, "quel permanent non-terrain que tu ne contrôles pas sauver ?", [...libres].sort((a, b) => mv(a) - mv(b))[0]);
        if (!pick) continue;
        sauves.push(pick);
        log(g, null, `${p.name} choisit ${nom(pick)}.`);
      }
      for (const id of tous().filter((x) => !sauves.includes(x))) if (enJeu(id)) c.destroy(g.cards[id]!);
      return true;
    }
    case "exilerJusquaNonTerrain": {
      const exilees: string[] = [];
      let trouvee: CardInstanceId | undefined;
      while (!trouvee && caster.zones.library.length > 0) {
        const id = caster.zones.library[0]!;
        exilees.push(nom(id));
        const k = moveCardTo(g, id, "exile", "top");
        if (PERMANENT_NON_TERRAIN.test(typeDe(k.instanceId)) && !estTerrain(k.instanceId)) trouvee = k.instanceId;
      }
      if (exilees.length > 0) log(g, null, `${caster.name} exile ${exilees.join(", ")} (${sourceName}).`);
      if (!trouvee || g.cards[trouvee]?.zone !== "exile") return true;
      const id = trouvee;
      const n = nom(id);
      const ou = askReplacementChoice(caster.id, `${sourceName} : où mettre ${n} ?`, [{ id: "champ", cardId: id, label: "Sur le champ de bataille" }, { id: "main", cardId: id, label: "Dans ta main" }], "champ");
      if (ou === "main") {
        moveCardTo(g, id, "hand", "top");
        log(g, null, `${caster.name} met ${n} dans sa main.`);
        return true;
      }
      let hote: { kind: "card" | "player"; id: string } | undefined;
      if (/\bAura\b/.test(typeDe(id))) {
        // 303.4f, 303.4g : l'Aura choisit son hôte ; sans hôte possible, elle reste exilée.
        const hotes = [...g.turnOrder.flatMap((p) => g.players[p]!.zones.battlefield.map((h) => ({ kind: "card" as const, id: h as string }))), ...dansLOrdre().map((p) => ({ kind: "player" as const, id: p.id as string }))].filter((h) => peutEnchanter(g, g.cards[id]!, h, caster.id));
        if (hotes.length === 0) return true;
        const pick = hotes.length === 1 ? hotes[0]!.id : askReplacementChoice(caster.id, `${sourceName} : que doit enchanter ${n} ?`, hotes.map((h) => ({ id: h.id, ...(h.kind === "card" ? { cardId: h.id } : {}), label: h.kind === "card" ? nom(h.id) : g.players[h.id]!.name })), hotes[0]!.id);
        hote = hotes.find((h) => h.id === pick);
      }
      const k = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      if (k.zone !== "battlefield") return true;
      c.noteObject(k.instanceId);
      if (hote) attachByEffect(g, editCardOf(g, k), hote.kind === "card" ? { kind: "card", card: g.cards[hote.id]! } : { kind: "player", id: hote.id });
      log(g, null, `${caster.name} met ${n} sur le champ de bataille (${sourceName}).`);
      return true;
    }
    case "devenirLaTrouvee": {
      const id = state.top?.prises.find((x) => g.cards[x]?.zone === "graveyard");
      const soi = enJeu(porteur);
      if (!id || !soi) return true;
      const avant = devenirCopie(c, editCardOf(g, soi), { dataId: g.cards[id]!.cardId, faceIndex: 0 }, {});
      log(g, null, `${avant} devient une copie de ${nom(id)} jusqu'à la fin du tour.`);
      return true;
    }
    case "marquerCibles": {
      targets.forEach((t, i) => {
        const k = t.kind === "card" && legal[i] ? enJeu(t.id) : undefined;
        if (k && addCounters(g, k, op.kind, 1) > 0) log(g, null, `${nom(k.instanceId)} reçoit un marqueur « ${op.kind === "contested" ? "contesté" : op.kind} ».`);
      });
      return true;
    }
    case "prendreTerrainMarque": {
      const joueur = c.eventPlayer;
      const qui = ability?.eventCardId ? controleur(ability.eventCardId) : undefined;
      const preneur = qui ? g.players[qui] : undefined;
      if (!joueur || !preneur || preneur.hasConceded) return true;
      const terrains = joueur.zones.battlefield.filter((id) => (g.cards[id]!.counters[op.kind] ?? 0) > 0 && /\bLand\b/.test(currentTypeLine(g, g.cards[id]!)));
      const pick = choisir(preneur, terrains, "de quel terrain prendre le contrôle ?", terrains.find((id) => !/\bBasic\b/.test(typeDe(id))) ?? terrains[0]);
      if (!pick) return true;
      giveControl(g, editCard(g, pick), preneur.id);
      if (enJeu(pick)) untap(g, editCard(g, pick));
      log(g, null, `${preneur.name} prend le contrôle de ${nom(pick)} et le dégage (${sourceName}).`);
      return true;
    }
    case "detruireAuTirage": {
      const gagne = flipCoin(g, caster.id, { label: sourceName });
      const k = cible(gagne ? op.gagne : op.perdu);
      if (k && enJeu(k.instanceId)) c.destroy(k);
      return true;
    }
    case "risquerUneCreature": {
      const miennes = caster.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
      const force = (id: CardInstanceId) => creatureStats(g, g.cards[id]!).power;
      const pick = choisir(caster, miennes, "quelle créature à toi risquer ?", [...miennes].sort((a, b) => force(a) - force(b) || mv(a) - mv(b))[0]);
      const adversaire = unAdversaire("à quel adversaire irait-elle ?");
      if (pick && adversaire) log(g, null, `${caster.name} choisit ${nom(pick)} et ${adversaire.name}.`);
      if (flipCoin(g, caster.id, { label: sourceName }) || !pick || !adversaire || !enJeu(pick)) return true;
      giveControl(g, editCard(g, pick), adversaire.id);
      log(g, null, `${adversaire.name} prend le contrôle de ${nom(pick)}.`);
      return true;
    }
    case "exilerPuisLancer": {
      const trouvees: CardInstanceId[] = [];
      for (const p of dansLOrdre()) {
        const exilees: string[] = [];
        while (p.zones.library.length > 0) {
          const id = p.zones.library[0]!;
          exilees.push(nom(id));
          const k = moveCardTo(g, id, "exile", "top");
          if (estTerrain(k.instanceId)) continue;
          if (k.zone === "exile") trouvees.push(k.instanceId);
          break;
        }
        if (exilees.length > 0) log(g, null, `${p.name} exile ${exilees.join(", ")} (${sourceName}).`);
      }
      const adversaire = unAdversaire("quel adversaire choisit une carte ?");
      const retiree = adversaire ? choisir(adversaire, trouvees, `choisis une carte (${caster.name} ne pourra pas la lancer)`, [...trouvees].sort((a, b) => mv(b) - mv(a))[0]) : undefined;
      if (retiree) log(g, null, `${adversaire!.name} choisit ${nom(retiree)}.`);
      const [premier, ...suite] = trouvees.filter((id) => id !== retiree).sort((a, b) => mv(b) - mv(a));
      if (!premier) return true;
      for (const id of [premier, ...suite]) permettre(id);
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: premier, playerId: caster.id, declined: "stay", ...(suite.length > 0 ? { queue: suite } : {}), left: op.max };
      log(g, null, `${caster.name} peut lancer jusqu'à ${plural(op.max, "sort")} parmi ${[premier, ...suite].map(nom).join(", ")} sans payer leur coût de mana.`);
      return true;
    }
    case "deuxPiles": {
      const cachee = caster.zones.library.slice(0, op.cartes).map((id) => moveCardTo(g, id, "exile", "top", { faceDown: true })).filter((k) => k.zone === "exile").map((k) => k.instanceId);
      const visible = caster.zones.library.slice(0, op.cartes).map((id) => moveCardTo(g, id, "exile", "top")).filter((k) => k.zone === "exile").map((k) => k.instanceId);
      log(g, null, `${caster.name} exile ${plural(cachee.length, "carte")} face cachée, puis ${visible.map(nom).join(", ") || "aucune carte"} (${sourceName}).`);
      const adversaire = unAdversaire("quel adversaire choisit une pile ?");
      if (!adversaire) return true;
      const total = visible.reduce((n, id) => n + mv(id), 0);
      const versCimetiere = askReplacementChoice(adversaire.id, `${sourceName} : quelle pile mettre dans le cimetière de ${caster.name} ?`, [
        { id: "visible", label: `La pile face visible (${visible.map(nom).join(", ") || "vide"})` },
        { id: "cachee", label: `La pile face cachée (${plural(cachee.length, "carte")})` },
      ], total >= visible.length * 2 ? "visible" : "cachee");
      log(g, null, `${adversaire.name} choisit la pile face ${versCimetiere === "visible" ? "visible" : "cachée"} : elle va au cimetière.`);
      for (const id of versCimetiere === "visible" ? visible : cachee) moveCardTo(g, id, "graveyard", "top");
      const pile = versCimetiere === "visible" ? cachee : visible;
      for (const id of pile) addRevealed(g, g.cards[id]!, [caster.id]);
      const sorts = pile.filter((id) => !/\bLand\b/.test(g.cardData[g.cards[id]!.cardId]?.typeLine.split("//")[0] ?? ""));
      const conseil = [...sorts].sort((a, b) => mv(b) - mv(a))[0];
      const reponse = sorts.length === 0 ? "aucun" : askReplacementChoice(caster.id, `${sourceName} : quel sort lancer sans payer son coût de mana ?`, [...sorts.map((id) => ({ id, cardId: id, label: g.cardData[g.cards[id]!.cardId]?.name ?? "?" })), { id: "aucun", label: "Aucun" }], conseil!, versCimetiere === "visible");
      for (const id of pile) if (id !== reponse) moveCardTo(g, id, "hand", "top");
      if (reponse === "aucun") return true;
      const carte = editCard(g, reponse);
      carte.faceDown = false;
      permettre(reponse);
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: reponse, playerId: caster.id, declined: "hand" };
      log(g, null, `${caster.name} peut lancer un sort de l'autre pile sans payer son coût de mana ; le reste va dans sa main.`);
      return true;
    }
    case "terrainsCopies": {
      const modele = cible(op.target);
      if (!modele || !enJeu(modele.instanceId)) return true;
      const sousTypes = (id: CardInstanceId) => (currentTypeLine(g, g.cards[id]!).split("—")[1] ?? "").trim().split(/\s+/);
      const terrains = caster.zones.battlefield.filter((id) => /\bLand\b/.test(currentTypeLine(g, g.cards[id]!)));
      const compte = (t: string) => terrains.filter((id) => sousTypes(id).includes(t)).length;
      const conseil = [...TERRAINS_NON_BASE].sort((a, b) => compte(b) - compte(a))[0]!;
      const type = askReplacementChoice(caster.id, `${sourceName} : choisis un type de terrain non de base`, TERRAINS_NON_BASE.map((t) => ({ id: t, label: `${t} (${compte(t)})` })), conseil);
      log(g, null, `${caster.name} choisit le type de terrain ${type} (${sourceName}).`);
      const valeurs = { ...copiable(g, modele) };
      const n = cardName(g, modele);
      const pris = terrains.filter((id) => sousTypes(id).includes(type));
      if (pris.length === 0) return true;
      const noms = pris.map(nom);
      for (const id of pris) devenirCopie(c, editCard(g, id), valeurs, {});
      for (const id of pris) grantKeywords(g, editCard(g, id), ["haste"]);
      log(g, null, `${noms.join(", ")} : ${plural(pris.length, "copie", "copies")} de ${n} avec la célérité jusqu'à la fin du tour.`);
      return true;
    }
    case "exilJusquAuDepart": {
      const soi = g.cards[porteur];
      const vise = cible(op.target);
      const n = soi ? cardName(g, soi) : sourceName;
      const la = soi?.zone === "graveyard" ? moveCardTo(g, porteur, "exile", "top") : undefined;
      if (la) log(g, null, `${n} est exilé(e) (${sourceName}).`);
      if (!la || la.zone !== "exile" || !vise || !enJeu(vise.instanceId)) return true;
      (g.delayedTriggers ??= []).push({
        text: "Whenever a permanent leaves the battlefield, return ~ from exile to the battlefield under its owner's control.",
        sourceId: la.instanceId, controllerId: caster.id, cardId: vise.instanceId, step: "event", onlyCard: true, forever: true, playerId: caster.id, objetSource: g.cards[la.instanceId]!.moves ?? 0,
      });
      log(g, null, `${n} reviendra quand ${cardName(g, vise)} quittera le champ de bataille.`);
      return true;
    }
    case "revenirDExil": {
      const soi = g.cards[porteur];
      if (!soi || soi.zone !== "exile") return true;
      const n = cardName(g, soi);
      if (moveCardTo(g, porteur, "battlefield", "top", { controllerId: soi.ownerId }).zone === "battlefield") log(g, null, `${n} revient sur le champ de bataille.`);
      return true;
    }
    case "payerPuisFouiller": {
      const cout: ResolutionCost = op.cost;
      if (!proposerPaiement(c, caster, [cout], "yes", false)) return true;
      const terrains = caster.zones.battlefield.filter((id) => /\bLand\b/.test(currentTypeLine(g, g.cards[id]!)));
      const pick = choisir(caster, terrains, "choisis un terrain que tu contrôles", terrains.find((id) => /\bBasic\b/.test(typeDe(id))) ?? terrains[0]);
      if (pick) log(g, null, `${caster.name} choisit ${nom(pick)} (${sourceName}).`);
      const fouille: Effect[] = [
        { type: "topSearch", who: "you", zones: ["library"], lots: [{ filtre: [{ mots: ["basic", "land"], noms: [pick ? nom(pick) : ""] }], max: op.max }] },
        { type: "topTake", hits: true, max: "all", to: "battlefield", tapped: true },
        { type: "topShuffle" },
      ];
      applySpellEffects(g, source, fouille, [], []);
      return true;
    }
    case "proprietairePerd": {
      const id = ability?.eventCardId;
      const sort = id ? g.cards[id] : undefined;
      if (sort) changeLife(g, sort.ownerId, -(ability?.eventAmount ?? 0));
      return true;
    }
    case "gelerLaCopiee": {
      const k = enJeu(op.id);
      if (!k || (k.moves ?? 0) !== op.moves) return true;
      tapCard(g, k);
      const gele = editCard(g, op.id);
      // « for as long as you control ~ » : rien ne commence si la source est déjà partie (611.2b).
      if (enJeu(porteur)?.controllerId === caster.id) gele.untapHold = [...(gele.untapHold ?? []), { source: porteur, controllerId: caster.id, mode: "control" }];
      log(g, null, `${cardName(g, gele)} s'engage${gele.untapHold?.some((h) => h.source === porteur) ? ` et ne se dégage plus tant que ${caster.name} contrôle ${nom(porteur)}` : ""}.`);
      return true;
    }
    default: {
      const jamais: never = op;
      return jamais;
    }
  }
}
