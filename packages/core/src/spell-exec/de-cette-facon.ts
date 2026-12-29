import type { Effect, ThisWay } from "../effects-types.js";
import { editCard, editCardOf } from "../etat-copie.js";
import { cardName, creatureDamage, drawCards, log, giveControl, moveCardTo, newInstance, applySpellEffects } from "../reducer.js";
import { withZoneBatch } from "../reducer-effets.js";
import { askReplacementChoice } from "../replacement.js";
import { nextRandom } from "../rng.js";
import type { CardInstance, CardInstanceId, GameState, PlayerState } from "../types.js";
import { choisir } from "./chapitres.js";
import { attachByEffect } from "./modifications.js";
import { creatureStats } from "../combat.js";
import { addContinuousEffect } from "../layers.js";
import { areTeammates } from "../modes.js";
import { currentTypeLine } from "../reducer-mana.js";
import { matchesPermanent } from "../effects-match.js";
import { creerJetonsCopies } from "./choix-table.js";
import { deplaces, fitsThisWay, type EffectContext, type MoveRecord } from "./context.js";
import { faireCommeJoueur } from "./entretien.js";

/** Les objets de ce genre déplacés par l'effet précédent le plus récent qui en a déplacé (comme `countThisWay`). */
export function deplacesAinsi(c: EffectContext, quoi: ThisWay): MoveRecord[] {
  const convient = fitsThisWay(quoi, c.ability?.sourceId ?? c.source.instanceId, c.caster.id);
  for (let i = c.state.current; i >= -1; i--) {
    const trouves = deplaces(c.state, i).filter(convient);
    if (trouves.length > 0) return trouves;
  }
  return [];
}

/** Effets de `lecteurs/de-cette-facon.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyDeCetteFaconEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, caster, ability, sourceName, targets, legal, state } = c;
  /** Le joueur dont c'était l'objet : son contrôleur sur le champ de bataille ou la pile, son propriétaire ailleurs (109.4). */
  const joueurDe = (m: MoveRecord): PlayerState | undefined => g.players[m.from === "battlefield" || m.from === "stack" ? m.controllerId : (g.cards[m.cardId]?.ownerId ?? m.controllerId)];
  const accepte = (p: PlayerState, question: string): boolean => askReplacementChoice(p.id, `${sourceName} : ${question}`, [{ id: "yes", label: "Oui" }, { id: "no", label: "Non" }], "yes") === "yes";
  const evenement = (): CardInstance | undefined => (ability?.eventCardId ? g.cards[ability.eventCardId] : undefined);
  switch (effect.type) {
    case "evenementFrappe": {
      // 608.2h : partie entre-temps, la créature inflige avec sa dernière information connue.
      const k = evenement();
      const cible = targets[effect.cible];
      if (!k || !cible || !legal[effect.cible]) return true;
      const force = k.zone === "battlefield" ? creatureStats(g, k).power : (k.lastKnown?.stats?.power ?? 0);
      if (force > 0) state.dealt += creatureDamage(g, k, cible, force);
      return true;
    }
    case "evenementCombatSource": {
      if (c.self?.zone === "battlefield") applySpellEffects(g, source, [{ type: "fightSelf", event: true, b: 0 }], [{ kind: "card", id: c.self.instanceId }], [true]);
      return true;
    }
    case "detruireParJoueur": {
      const choisis = c.whoOf("all").flatMap((p) => choisir(c, caster.id, `${sourceName} : que détruire chez ${p.name} ?`, p.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.filtre, caster.id)), 1, { min: 0, conseil: (id) => (p.id === caster.id ? -1 : (g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0)) }));
      withZoneBatch(g, () => {
        for (const id of choisis) if (g.cards[id]) c.destroy(g.cards[id]!);
      });
      return true;
    }
    case "attacherUneAinsi": {
      const ids = deplacesAinsi(c, effect.quoi).map((m) => m.cardId).filter((id) => g.cards[id]?.zone === "battlefield");
      const hotes = caster.zones.battlefield.filter((id) => !ids.includes(id) && matchesPermanent(g, g.cards[id]!, effect.hote, caster.id));
      if (ids.length === 0 || hotes.length === 0) return true;
      const [id] = choisir(c, caster.id, `${sourceName} : quel Équipement attacher ?`, ids, 1, { min: 0 });
      const [hote] = id ? choisir(c, caster.id, `${sourceName} : attacher ${cardName(g, g.cards[id]!)} à quelle créature ?`, hotes, 1) : [];
      if (id && hote) attachByEffect(g, g.cards[id]!, { kind: "card", card: g.cards[hote]! });
      return true;
    }
    case "remettreMortes": {
      const ids = deplacesAinsi(c, effect.quoi).map((m) => m.cardId).filter((id) => g.cards[id]?.zone === "graveyard" && !g.cards[id]!.isToken && (!effect.tonCimetiere || g.cards[id]!.ownerId === caster.id));
      const valeur = (id: CardInstanceId) => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
      const pris = effect.nombre ? choisir(c, caster.id, `${sourceName} : quelle carte remettre sur le champ de bataille ?`, ids, effect.nombre, { conseil: valeur }) : ids;
      withZoneBatch(g, () => {
        for (const id of pris) {
          const nom = cardName(g, g.cards[id]!);
          const venu = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
          if (venu.zone !== "battlefield") continue;
          c.noteObject(id);
          log(g, null, `${nom} revient sur le champ de bataille sous le contrôle de ${caster.name} (${sourceName}).`);
        }
      });
      return true;
    }
    case "jetonALImage": {
      const s = c.debut.stats[effect.de];
      if (s) c.makeTokens({ ...effect.token, power: String(s.power), toughness: String(s.toughness) }, [caster], 1, false);
      return true;
    }
    case "copiesDeMoitie": {
      const valeurs = c.debut.copiables?.[effect.de];
      const s = c.debut.stats[effect.de];
      const joueur = g.players[c.debut.controleurs[effect.de] ?? ""];
      if (!valeurs || !s || !joueur) return true;
      const moitie = (n: number) => String(Math.ceil(n / 2));
      creerJetonsCopies(c, joueur, valeurs.dataId, valeurs.faceIndex, effect.nombre, { power: moitie(s.power), toughness: moitie(s.toughness) });
      return true;
    }
    case "pourChacunAinsi": {
      for (const m of deplacesAinsi(c, effect.quoi)) {
        const p = joueurDe(m);
        if (p && !p.hasConceded && (!effect.facultatif || accepte(p, effect.facultatif))) faireCommeJoueur(c, p, effect.effets);
      }
      return true;
    }
    case "parJoueurAinsi": {
      const ids = new Set(deplacesAinsi(c, effect.quoi).map((m) => joueurDe(m)?.id));
      const joueurs = c.whoOf(effect.adversaires ? "opponents" : "all").filter((p) => ids.has(p.id));
      for (const p of joueurs) {
        if (effect.parToi) applySpellEffects(g, source, effect.effets, targets, legal);
        else if (!effect.facultatif || accepte(p, effect.facultatif)) faireCommeJoueur(c, p, effect.effets);
      }
      return true;
    }
    case "exilerMain": {
      const nombres = c.whoOf(effect.who).map((p) => {
        const ids = [...p.zones.hand];
        for (const id of ids) {
          moveCardTo(g, id, "exile", "top", effect.cachee ? { faceDown: true } : {});
          if (g.cards[id]?.zone !== "exile") continue;
          state.exiledThisWay.push(id);
          if (ability) editCard(g, id).exiledWith = ability.sourceId;
        }
        log(g, null, `${p.name} exile sa main (${ids.length} carte${ids.length > 1 ? "s" : ""}) (${sourceName}).`);
        return { p, n: ids.length };
      });
      for (const { p, n } of nombres) {
        const pioche = effect.pioche === "autant" ? n : effect.pioche;
        if (pioche > 0) drawCards(g, p, pioche);
      }
      return true;
    }
    case "piocherJusqua": {
      // 101.4 : chacun annonce son nombre dans l'ordre des tours, puis pioche ; le gain compte les cartes réellement piochées (614.11).
      for (const p of c.whoOf("all")) {
        const options = Array.from({ length: effect.nombre + 1 }, (_, i) => ({ id: String(effect.nombre - i), label: `${effect.nombre - i} carte${effect.nombre - i > 1 ? "s" : ""}` }));
        const n = Number(askReplacementChoice(p.id, `${sourceName} : combien de cartes piocher ?`, options, String(Math.min(effect.nombre, p.zones.library.length))));
        const deja = () => (p.drawsThisTurn?.turn === g.turn.number ? p.drawsThisTurn.count : 0);
        const avant = deja();
        if (n > 0) drawCards(g, p, n);
        const manque = effect.nombre - (deja() - avant);
        if (manque > 0) faireCommeJoueur(c, p, [{ type: "life", who: "you", amount: manque * effect.vieParManque }]);
      }
      return true;
    }
    case "blesserAuHasard": {
      const adversaires = c.whoOf("opponents");
      if (adversaires.length === 0) return true;
      const montant = effect.amount === "plusGrandeRevelee" ? Math.max(0, ...deplacesAinsi(c, { revealed: true }).map((m) => m.info.manaValue)) : c.amountOf(effect.amount);
      const p = adversaires[(() => { const r = nextRandom(g.rngState); g.rngState = r.state; return Math.floor(r.value * adversaires.length); })()]!;
      log(g, null, `${p.name} est désigné(e) au hasard (${sourceName}).`);
      if (montant > 0) applySpellEffects(g, source, [{ type: "damage", target: 0, amount: montant }], [{ kind: "player", id: p.id }], [true]);
      return true;
    }
    case "autresFont": {
      for (const p of c.whoOf("all")) if (p.id !== caster.id && accepte(p, effect.facultatif)) faireCommeJoueur(c, p, effect.effets);
      return true;
    }
    case "equipeFait": {
      for (const p of c.whoOf("all").filter((x) => x.id === caster.id || areTeammates(g, x.id, caster.id))) faireCommeJoueur(c, p, effect.effets);
      return true;
    }
    case "reprendreDuCimetiere": {
      const mises = new Set(effect.autre ? deplacesAinsi(c, effect.autre).map((m) => m.cardId) : []);
      const ligne = (id: CardInstanceId) => g.cardData[g.cards[id]!.cardId]?.faces?.[0]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? "";
      const choix = caster.zones.graveyard.filter((id) => !mises.has(id) && (effect.types ? effect.types.every((t) => new RegExp(`\\b${t}\\b`, "i").test(ligne(id))) : true) && !(effect.permanent && /\b(?:Instant|Sorcery)\b/.test(ligne(id))));
      const n = Math.min(choix.length, Math.max(0, c.amountOf(effect.nombre)));
      if (n === 0) return true;
      const pris = choisir(c, caster.id, `${sourceName} : quelle${n > 1 ? "s" : ""} carte${n > 1 ? "s" : ""} reprendre de ton cimetière ?`, choix, n, { ...(effect.facultatif ? { min: 0 } : {}), conseil: (id) => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0 });
      withZoneBatch(g, () => {
        for (const id of pris) {
          const nom = cardName(g, g.cards[id]!);
          moveCardTo(g, id, effect.vers, "top", effect.vers === "battlefield" ? { controllerId: caster.id } : {});
          c.noteObject(id);
          log(g, null, `${nom} ${effect.vers === "hand" ? `revient dans la main de ${caster.name}` : "revient sur le champ de bataille"} (${sourceName}).`);
        }
      });
      return true;
    }
    case "prolifererManque": {
      const manque = effect.attendu - deplacesAinsi(c, effect.quoi).length;
      for (let i = 0; i < manque; i++) applySpellEffects(g, source, [{ type: "proliferate" }], [], []);
      return true;
    }
    case "marqueursSurUnChoisi": {
      const n = c.amountOf(effect.nombre);
      const ids = caster.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.filtre, caster.id) && (!effect.commandant || g.cards[id]!.isCommander));
      if (n <= 0 || ids.length === 0) return true;
      const [id] = choisir(c, caster.id, `${sourceName} : sur quel permanent mettre ${n} marqueur${n > 1 ? "s" : ""} ?`, ids, 1);
      if (id) applySpellEffects(g, source, [{ type: "counterTarget", target: 0, kind: effect.kind, count: n }], [{ kind: "card", id }], [true]);
      return true;
    }
    case "rendreMains": {
      const sourceId = ability?.sourceId ?? source.instanceId;
      if (!effect.maintenant) {
        const fini = g.turn.step === "end" || g.turn.step === "cleanup";
        const suivant = g.turnOrder[(g.turnOrder.indexOf(g.turn.activePlayerId) + 1) % g.turnOrder.length] ?? g.turn.activePlayerId;
        (g.delayedTriggers ??= []).push({ text: "At the beginning of the end step, each player discards their hand and returns to their hand each card they exiled with ~.", sourceId, controllerId: caster.id, cardId: sourceId, step: "end", playerId: fini ? suivant : g.turn.activePlayerId, zone: g.cards[sourceId]?.zone ?? "graveyard" });
        log(g, null, `À la prochaine étape de fin, chacun défaussera sa main et reprendra ses cartes exilées (${sourceName}).`);
        return true;
      }
      applySpellEffects(g, source, [{ type: "discardHand", who: "all" }], [], []);
      withZoneBatch(g, () => {
        for (const k of Object.values(g.cards)) {
          if (k.zone !== "exile" || k.exiledWith !== sourceId) continue;
          moveCardTo(g, k.instanceId, "hand", "top");
        }
      });
      log(g, null, `Chaque joueur reprend en main les cartes exilées par ${sourceName}.`);
      return true;
    }
    case "suiteDeRegeneration": {
      const k = effect.cible !== undefined ? c.card(effect.cible) : c.self;
      if (k?.zone !== "battlefield" || !k.regenerationShield) return true;
      const joueur = effect.joueur !== undefined ? c.player(effect.joueur) : undefined;
      if (effect.joueur !== undefined && !joueur) return true;
      const suite = { sourceId: ability?.sourceId ?? source.instanceId, sourceName, cardId: source.cardId, faceIndex: source.faceIndex, controllerId: caster.id, ...(effect.controle ? { controle: true as const } : {}), ...(effect.effets ? { effets: effect.effets } : {}), ...(joueur ? { joueurId: joueur.id } : {}) };
      editCardOf(g, k).regenerationSuite = suite;
      return true;
    }
    default:
      return false;
  }
}

/** Le bouclier de régénération a servi (701.19a) : changement de contrôle immédiat, ou capacité réflexe « when it regenerates this way, … » (603.12). */
export function suiteDeRegeneration(g: GameState, card: CardInstance, suite: NonNullable<CardInstance["regenerationSuite"]>): void {
  if (suite.controle) {
    if (card.controllerId === suite.controllerId) return;
    giveControl(g, card, suite.controllerId);
    log(g, null, `${g.players[suite.controllerId]!.name} acquiert le contrôle de ${cardName(g, card)} (${suite.sourceName}).`);
    return;
  }
  const effets: Effect[] = suite.joueurId ? [{ type: "commeJoueur", who: "event", facultatif: "faire ce que dit la capacité ?", effets: suite.effets ?? [] }] : (suite.effets ?? []);
  const reflexe = newInstance(g, suite.cardId, suite.controllerId, "stack");
  reflexe.faceIndex = suite.faceIndex;
  reflexe.ownerId = suite.controllerId;
  reflexe.revealedTo = [...g.turnOrder];
  reflexe.ability = { sourceId: suite.sourceId, sourceName: suite.sourceName, text: "When it regenerates this way, …", index: -1, faceIndex: suite.faceIndex, reflexive: { targets: [], effects: effets, unknown: [] }, ...(suite.joueurId ? { eventPlayerId: suite.joueurId } : {}) };
  g.stack.push(reflexe.instanceId);
  log(g, null, `${suite.sourceName} se déclenche.`);
}

/** La source d'une capacité contrecarrée : Trickbind (ses capacités activées, ce tour), Tishana's Tidebinder (toutes, tant que la source de l'effet reste : 611.2b). */
export function sourceContree(c: EffectContext, k: CardInstance, suite: { quoi: "muette" | "vide"; types?: string[] }): void {
  const { g, sourceName, self } = c;
  if (suite.types && !suite.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(currentTypeLine(g, k)))) return;
  if (suite.quoi === "muette") {
    applySpellEffects(g, c.source, [{ type: "noActivationsTurn", target: 0 }], [{ kind: "card", id: k.instanceId }], [true]);
    return;
  }
  if (self?.zone !== "battlefield") return;
  addContinuousEffect(g, { layer: 6, duration: { type: "sourceOnBattlefield" }, sourceId: self.instanceId, affected: [k.instanceId], mod: { kind: "loseAllAbilities" } });
  log(g, null, `${cardName(g, k)} perd toutes ses capacités tant que ${cardName(g, self)} est sur le champ de bataille.`);
}
