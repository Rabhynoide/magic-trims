import { defaiteEstRemplacee, statiquesActifs } from "./remplacements-actifs.js";
import { editCard } from "./etat-copie.js";
import { eliminationReason, areTeammates, teamOf } from "./modes.js";
import { isLegalTarget, matchesPermanent, auraTarget } from "./effects.js";
import { sagaChapters } from "./triggers.js";
import { actionsDeSecteur } from "./secteurs.js";
import { attacheInterdite, cantLoseGame, noLoseAtZeroLife, staticsOf, staticsOfKind, legendRuleApplies } from "./statics.js";
import { withLayerScope, withReadOnlyLayers } from "./layers.js";
import { protectedFromObject, creatureStats, hasLethalDamage, isCreature } from "./combat.js";
import { type CardInstance, type CardInstanceId, type GameState, type PlayerState } from "./types.js";
import { type StateBasedScan, setCounter } from "./reducer-marqueurs.js";
import { evaluateOutcomeOver, leaveGame } from "./reducer-joueurs.js";
import { cardName, log } from "./reducer-divers.js";
import { porteUneAura } from "./effects-match.js";
import { currentTypeLine } from "./reducer-mana.js";
import { moveCardTo } from "./reducer-zones.js";
import { emit, emitUnattached } from "./reducer-instances.js";
import { sacrificePermanent } from "./reducer-permanents.js";
import { unbestow } from "./reducer-sorts.js";
import { replaceDestruction } from "./reducer-degats.js";

/**
 * 704.3 : repère, sans rien modifier, toutes les actions d'état applicables au même état ; elles sont faites ensuite, ensemble.
 * À appeler dans une portée des couches (`withLayerScope`).
 */
export function scanStateBasedActions(g: GameState): StateBasedScan {
  const actions: (() => void)[] = [];
  const present = (id: CardInstanceId) => g.cards[id]?.zone === "battlefield";
  actions.push(...lethalActions(g));
  // 704.5a/b/c, 903.10a : défaites (points de vie, bibliothèque vide, poison, blessures de commandant).
  const losers = g.turnOrder
    .map((id) => g.players[id]!)
    .filter((p) => !p.hasConceded)
    .map((p) => [p, eliminationReason(g, p, noLoseAtZeroLife(g, p.id))] as const)
    .filter(([p, reason]) => reason !== null && !cantLoseGame(g, p.id));
  if (losers.length > 0 && !evaluateOutcomeOver(g)) {
    actions.push(() => {
      const still = losers.filter(([p]) => !p.hasConceded && !defaiteEstRemplacee(g, p));
      if (still.length === 0) return;
      for (const [p, reason] of still) {
        p.lostReason = reason!;
        log(g, null, `${p.name} perd la partie (${reason}).`);
      }
      leaveGame(g, still.map(([p]) => p));
    });
  }
  for (const card of Object.values(g.cards)) {
    if (card.zone !== "battlefield") continue;
    const id = card.instanceId;
    // 704.5q : marqueurs +1/+1 et -1/-1 : ils s'annulent.
    const plus = card.counters["+1/+1"] ?? 0;
    const minus = card.counters["-1/-1"] ?? 0;
    if (plus > 0 && minus > 0) {
      actions.push(() => {
        // Le permanent a pu partir avec un joueur qui perd au même passage (800.4a).
        if (!present(id)) return;
        const c = g.cards[id]!;
        const n = Math.min(c.counters["+1/+1"] ?? 0, c.counters["-1/-1"] ?? 0);
        if (n <= 0) return;
        setCounter(g, c, "+1/+1", (c.counters["+1/+1"] ?? 0) - n);
        setCounter(g, c, "-1/-1", (c.counters["-1/-1"] ?? 0) - n);
      });
    }
    // 704.5i : planeswalker sans loyauté.
    if (card.hasLoyalty && (card.counters["loyalty"] ?? 0) <= 0 && /\bPlaneswalker\b/.test(currentTypeLine(g, card)) && !statiquesActifs(g, card.controllerId, "loyauteNulleGardee").length) {
      const name = cardName(g, card);
      actions.push(() => {
        if (!present(id)) return;
        moveCardTo(g, id, "graveyard", "top");
        log(g, null, `${name} n'a plus de loyauté et va au cimetière.`);
      });
    }
    // Bataille sans marqueur de défense (704.5v, 704.5w). Un Siège dont la capacité inhérente s'est déclenchée
    // (310.12b) reste jusqu'à ce qu'elle ait quitté la pile ; sinon il va au cimetière de son propriétaire.
    if (card.hasDefense && /\bBattle\b/.test(currentTypeLine(g, card))) {
      if ((card.counters["défense"] ?? 0) > 0) {
        if (card.defeatTriggered) actions.push(() => void (present(id) && delete editCard(g, id).defeatTriggered));
      } else {
        const name = cardName(g, card);
        const siege = /\bSiege\b/.test(currentTypeLine(g, card));
        if (siege && !card.defeatTriggered) {
          actions.push(() => {
            if (!present(id)) return;
            editCard(g, id).defeatTriggered = true;
            emit(g, { type: "defeated", cardId: id });
            log(g, null, `${name} n'a plus de marqueurs de défense : sa capacité « vaincu » se déclenche.`);
          });
        } else if (!siege || !((g.events ?? []).some((e) => e.type === "defeated" && e.cardId === id) || g.stack.some((sid) => g.cards[sid]?.ability?.sourceId === id))) {
          actions.push(() => {
            if (!present(id)) return;
            moveCardTo(g, id, "graveyard", "top");
            log(g, null, `${name} n'a plus de marqueurs de défense : elle est vaincue.`);
          });
        }
      }
    }
    if (card.faceDown) continue;
    // Une saga à son dernier chapitre est sacrifiée une fois ce chapitre parti de la pile (règle 714.4).
    const last = sagaChapters(g.cardData[card.cardId], card.faceIndex);
    if (last > 0 && (card.counters["lore"] ?? 0) >= last && !(g.events ?? []).some((e) => e.type === "lore" && e.cardId === id) && !g.stack.some((sid) => g.cards[sid]!.ability?.sourceId === id)) {
      const name = cardName(g, card);
      actions.push(() => {
        if (!present(id)) return;
        sacrificePermanent(g, g.cards[id]!);
        log(g, null, `${name} a fini son dernier chapitre : elle est sacrifiée.`);
      });
    }
    // Nine Lives : exilée à neuf marqueurs.
    const rule = staticsOfKind(g, card, "exileAtCounters").find((st) => st.kind === "exileAtCounters");
    if (rule && rule.kind === "exileAtCounters" && (card.counters[rule.counter] ?? 0) >= rule.count) {
      const name = cardName(g, card);
      actions.push(() => {
        if (!present(id)) return;
        moveCardTo(g, id, "exile", "top");
        log(g, null, `${name} a ${rule.count} marqueurs ${rule.counter} : elle est exilée.`);
      });
    }
  }
  // 704.5j : règle des légendes ; le choix de chaque joueur (`keepLegend`, noté dans `legendKept`) est appliqué avec les autres actions d'état.
  const groups: NonNullable<GameState["legendChoices"]> = [];
  legendGroups(g, groups);
  const pending: NonNullable<GameState["legendChoices"]> = [];
  for (const group of groups) {
    const kept = group.ids.find((id) => g.legendKept?.includes(id));
    if (!kept) {
      pending.push(group);
      continue;
    }
    const player = g.players[group.playerId]!;
    actions.push(() => {
      for (const id of group.ids) if (id !== kept && present(id)) moveCardTo(g, id, "graveyard", "top");
      log(g, player.id, `Règle des légendes : ${player.name} garde ${group.name} ; les autres vont au cimetière.`);
    });
  }
  if (pending.length > 0) return { actions: [], legendPending: pending };
  illegalAttachmentActions(g, actions);
  roleRuleActions(g, actions);
  actionsDeSecteur(g, actions);
  return { actions };
}


function legendGroups(g: GameState, groups: NonNullable<GameState["legendChoices"]>): void {
  return withReadOnlyLayers(g, () => legendGroupsIn(g, groups));
}

function legendGroupsIn(g: GameState, groups: NonNullable<GameState["legendChoices"]>): void {
  for (const player of Object.values(g.players)) {
    const byName = new Map<string, CardInstanceId[]>();
    for (const id of player.zones.battlefield) {
      const card = g.cards[id]!;
      if (card.faceDown || !/\bLegendary\b/.test(currentTypeLine(g, card))) continue;
      // Sakashima (tous ses permanents), Cadric (ses jetons) : la règle ne s'applique pas.
      if (!legendRuleApplies(g, card)) continue;
      const name = cardName(g, card);
      byName.set(name, [...(byName.get(name) ?? []), id]);
    }
    for (const [name, ids] of byName) {
      if (ids.length < 2 || player.hasConceded) continue;
      groups.push({ playerId: player.id, name, ids });
    }
  }
}


/**
 * L'hôte est-il protégé contre cette Aura ? Pas par la protection que donne une Aura qui dit « This effect doesn't remove this Aura »
 * (ou « … doesn't remove Auras », 702.16n) : on vérifie alors la protection sans cette Aura-là.
 */
function auraProtegee(g: GameState, host: CardInstance, aura: CardInstance): boolean {
  if (attacheInterdite(g, host, aura)) return true;
  if (!protectedFromObject(g, host, aura)) return false;
  const gardiennes = Object.values(g.cards).filter((c) => c.zone === "battlefield" && c.attachedTo === host.instanceId && staticsOf(g, c).some((s) => s.kind === "attached" && (s.keepsAttached === "auras" || (s.keepsAttached === "self" && c.instanceId === aura.instanceId))));
  if (gardiennes.length === 0) return true;
  const cards = { ...g.cards };
  for (const c of gardiennes) cards[c.instanceId] = { ...c, attachedTo: undefined };
  return protectedFromObject({ ...g, cards }, host, aura);
}


/**
 * Aura attachée à un objet illégal (704.5m : hôte qui ne correspond plus à « Enchant … », protection
 * contre la couleur de l'aura) → cimetière ; Équipement attaché à un permanent qui n'est plus une
 * créature ou qui en est protégé (704.5n) → il se détache et reste sur le champ de bataille.
 */
function illegalAttachmentActions(g: GameState, actions: (() => void)[]): void {
  for (const card of Object.values(g.cards)) {
    const id = card.instanceId;
    // Aura attachée à un joueur (704.5m) : « Enchant player / opponent ». Elle va au cimetière si le joueur
    // a quitté la partie ou ne correspond plus à la restriction (« Enchant opponent » dont le contrôleur change).
    if (card.zone === "battlefield" && !card.faceDown && card.attachedPlayer && /\bAura\b/.test(currentTypeLine(g, card))) {
      const hostPlayer = g.players[card.attachedPlayer];
      const data = g.cardData[card.cardId];
      const spec = auraTarget(currentTypeLine(g, card), data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "");
      const illegal = !hostPlayer || hostPlayer.hasConceded || !spec?.player || (spec.opponent && (hostPlayer.id === card.controllerId || areTeammates(g, hostPlayer.id, card.controllerId)));
      if (illegal) {
        const name = cardName(g, card);
        actions.push(() => {
          if (g.cards[id]?.zone !== "battlefield") return;
          moveCardTo(g, id, "graveyard", "top");
          log(g, null, `${name} est attachée à un joueur illégal et va au cimetière.`);
        });
      }
      continue;
    }
    // Gift of Doom retournée face visible sans être attachée : une Aura qui n'enchante rien (704.5m).
    if (card.zone === "battlefield" && !card.faceDown && !card.attachedTo && card.retourneFaceVisible && card.retourneFaceVisible.moves === (card.moves ?? 0) && /\bAura\b/.test(currentTypeLine(g, card))) {
      const name = cardName(g, card);
      actions.push(() => {
        if (g.cards[id]?.zone !== "battlefield") return;
        moveCardTo(g, id, "graveyard", "top");
        log(g, null, `${name} n'enchante rien et va au cimetière.`);
      });
      continue;
    }
    if (card.zone !== "battlefield" || card.faceDown || !card.attachedTo) continue;
    const host = g.cards[card.attachedTo];
    // Animate Dead : « Enchant creature card in a graveyard » : l'Aura attachée à une carte de cimetière reste tant que la carte y est (303.4a, 704.5m).
    if (host && host.zone !== "battlefield" && /\bAura\b/.test(currentTypeLine(g, card))) {
      const data = g.cardData[card.cardId];
      const spec = auraTarget(currentTypeLine(g, card), data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "");
      const legalHere = !!spec?.graveyard && !card.reanimated && host.zone === "graveyard" && isLegalTarget(g, spec, { kind: "card", id: host.instanceId }, card.controllerId, card.instanceId);
      if (!legalHere && (spec?.graveyard || card.reanimated)) {
        const name = cardName(g, card);
        actions.push(() => {
          if (g.cards[id]?.zone !== "battlefield") return;
          moveCardTo(g, id, "graveyard", "top");
          log(g, null, `${name} n'enchante plus une carte légale et va au cimetière.`);
        });
      }
      continue;
    }
    if (!host || host.zone !== "battlefield") continue;
    const hostId = host.instanceId;
    const typeLine = currentTypeLine(g, card);
    const name = cardName(g, card);
    // L'objet est encore sur le champ de bataille, attaché au même hôte, au moment d'agir.
    const unchanged = () => g.cards[id]?.zone === "battlefield" && g.cards[id]!.attachedTo === hostId;
    if (/\bAura\b/.test(typeLine)) {
      const data = g.cardData[card.cardId];
      const oracle = data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "";
      const spec = auraTarget(typeLine, oracle);
      // Animate Dead, Necromancy : « enchant creature put onto the battlefield with ~ » remplace l'enchantement imprimé (la même créature, toujours une créature).
      const link = card.reanimated;
      const illegal = link
        ? link.id !== host.instanceId || (host.moves ?? 0) !== link.moves || !isCreature(g, host) || auraProtegee(g, host, card)
        : (spec?.graveyard && !card.bestowed) || (spec?.permanent && !matchesPermanent(g, host, spec.permanent, card.controllerId)) || (spec?.permanent?.avecAura && !porteUneAura(g, host, card.instanceId)) || auraProtegee(g, host, card);
      if (illegal && card.bestowed) {
        // Grâce (702.103f) : elle se détache et reste sur le champ de bataille, comme une créature.
        actions.push(() => {
          if (!unchanged()) return;
          const c = g.cards[id]!;
          delete c.attachedTo;
          emitUnattached(g, c, hostId);
          unbestow(g, c);
        });
      } else if (illegal) {
        actions.push(() => {
          if (g.cards[id]?.zone !== "battlefield") return;
          moveCardTo(g, id, "graveyard", "top");
          log(g, null, `${name} est attachée à un objet illégal et va au cimetière.`);
        });
      }
    } else if (isCreature(g, card) || !/\b(?:Equipment|Fortification)\b/.test(typeLine)) {
      // 704.5p : une créature, ou un permanent qui n'est ni Aura, ni Équipement, ni Fortification (Dancing Sword), ne reste pas attaché.
      actions.push(() => {
        if (!unchanged()) return;
        delete editCard(g, id).attachedTo;
        emitUnattached(g, g.cards[id]!, hostId);
        log(g, null, `${name} ne peut plus être attaché : il se détache.`);
      });
    } else {
      // Équipement : créature ; Fortification : terrain.
      const legalHost = /\bFortification\b/.test(typeLine) ? /\bLand\b/.test(currentTypeLine(g, host)) : isCreature(g, host);
      if (!legalHost || protectedFromObject(g, host, card) || attacheInterdite(g, host, card)) {
        actions.push(() => {
          if (!unchanged()) return;
          delete editCard(g, id).attachedTo;
          emitUnattached(g, g.cards[id]!, hostId);
          log(g, null, `${name} n'est plus attaché à un permanent légal : il se détache.`);
        });
      }
    }
  }
}


/**
 * Rôles (303.7a) : si plusieurs Rôles du même contrôleur sont attachés à un même permanent, tous sauf le plus récent
 * (le dernier arrivé sur le champ de bataille) vont au cimetière de leur propriétaire.
 */
function roleRuleActions(g: GameState, actions: (() => void)[]): void {
  for (const player of Object.values(g.players)) {
    const byHost = new Map<CardInstanceId, CardInstance[]>();
    for (const id of player.zones.battlefield) {
      const card = g.cards[id];
      if (!card || card.zone !== "battlefield" || !card.attachedTo || card.controllerId !== player.id) continue;
      if (!/\bAura\b/.test(currentTypeLine(g, card)) || !/\bRole\b/.test(currentTypeLine(g, card))) continue;
      byHost.set(card.attachedTo, [...(byHost.get(card.attachedTo) ?? []), card]);
    }
    for (const roles of byHost.values()) {
      for (const old of roles.slice(0, -1)) {
        const id = old.instanceId;
        const name = cardName(g, old);
        actions.push(() => {
          if (g.cards[id]?.zone !== "battlefield") return;
          moveCardTo(g, id, "graveyard", "top");
          log(g, null, `${name} (Rôle) va au cimetière : un Rôle plus récent est attaché au même permanent.`);
        });
      }
    }
  }
}


/**
 * 704.5f/g/h : les créatures d'endurance nulle ou négative vont au cimetière, celles qui ont des blessures mortelles (ou
 * infligées par une source avec le contact mortel) sont détruites. Toutes sont repérées avant que la première parte.
 */
function lethalActions(g: GameState): (() => void)[] {
  const actions: (() => void)[] = [];
  for (const p of Object.values(g.players)) {
    for (const id of p.zones.battlefield) {
      const card = g.cards[id];
      if (!card || card.zone !== "battlefield" || !isCreature(g, card) || !hasLethalDamage(g, card)) continue;
      const positive = creatureStats(g, card).toughness > 0;
      const name = cardName(g, card);
      actions.push(() => {
        const c = g.cards[id];
        if (c?.zone !== "battlefield") return;
        // Des blessures mortelles détruisent la créature (704.5g) ; une endurance nulle ou négative ne la détruit pas (704.5f) : aucun remplacement de destruction.
        if (positive && replaceDestruction(g, c)) return;
        const avant = g.events?.length ?? 0;
        const partie = moveCardTo(g, id, "graveyard", "top");
        // 700.4 : « meurt » seulement si elle va au cimetière ; un remplacement (marqueur de finalité, exil…) a déjà écrit sa ligne.
        if (partie.zone === "graveyard" || (g.events ?? []).slice(avant).some((e) => e.type === "dies")) log(g, null, `${name} meurt.`);
      });
    }
  }
  return actions;
}


/** Les créatures blessées mortellement (ou d'endurance nulle) vont au cimetière, toutes en même temps (704.3, 603.10a). */
export function destroyLethal(g: GameState): void {
  const actions = withLayerScope(g, () => lethalActions(g));
  if (actions.length === 0) return;
  const outer = g.zoneBatch;
  g.damageEventSeq = (g.damageEventSeq ?? 0) + 1;
  g.zoneBatch ??= g.damageEventSeq;
  try {
    for (const run of actions) run();
  } finally {
    if (outer === undefined) delete g.zoneBatch;
    else g.zoneBatch = outer;
  }
}


/** Joueurs actifs encore en lice (plusieurs en tours partagés). */
export function activePlayers(g: GameState): PlayerState[] {
  const ids = g.settings.sharedTurns ? teamOf(g, g.turn.activePlayerId) : [g.turn.activePlayerId];
  return ids.map((id) => g.players[id]!).filter((p) => !p.hasConceded);
}
