/** Phrases à une seule carte des decks préconstruits, seconde partie : effets répétés, jetons, blessures, contrôle et capacités retardées (`lecteurs/blocs-imperatifs.ts`). */
import { colorsOf, creatureStats, isCreature } from "../combat.js";
import { rangsDepuis } from "../effects.js";
import type { Effect } from "../effects-types.js";
import { editCardOf } from "../etat-copie.js";
import { addContinuousEffect } from "../layers.js";
import { addRevealed, announceReveal, cardName, createNamedTokens, dealDamage, drawCards, grantKeywords, log, moveCardTo, opponentsOf, plural, sacrificePermanent, spendEnergy, untap } from "../reducer.js";
import { applySpellEffects, withZoneBatch } from "../reducer-effets.js";
import { giveControl } from "../reducer-pile.js";
import { mouvementsDe } from "../reducer-sorts.js";
import { askReplacementChoice } from "../replacement.js";
import { shuffleInPlace } from "../rng.js";
import { sacrifiables, stateOf } from "../statics.js";
import type { CardInstance, CardInstanceId, PlayerState } from "../types.js";
import { choisirJoueur, noms, typeImprime, valeurDe } from "./blocs-imperatifs.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";
import { faireCommeJoueur } from "./entretien.js";
import { creerJetonsCopies } from "./jetons-copies.js";
import { attachByEffect, enchanter, peutEnchanter } from "./modifications.js";

const COULEURS = [["W", "Blanc"], ["U", "Bleu"], ["B", "Noir"], ["R", "Rouge"], ["G", "Vert"]] as const;

export function applyBlocsImperatifsSuiteEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, caster, ability, sourceName, state, targets, legal } = c;
  const porteur = ability?.sourceId ?? source.instanceId;
  const lot = (): CardInstance[] => (ability?.batch ?? (ability?.eventCardId ? [ability.eventCardId] : [])).map((id) => g.cards[id]).filter((k): k is CardInstance => k?.zone === "battlefield");
  const faire = (effets: Effect[], fois = 1): void => {
    for (let i = 0; i < fois; i++) applySpellEffects(g, source, effets, targets, legal);
  };
  /** Ces effets avec cette valeur de X. */
  const avecX = (effets: Effect[], x: number): void => applySpellEffects(g, { ...source, xValue: x }, effets, targets, legal);
  /** Les cartes encore légales visées à partir de ce rang. */
  const ciblees = (premier: number): CardInstance[] => targets.flatMap((t, i) => (i >= premier && legal[i] && t.kind === "card" && g.cards[t.id] ? [g.cards[t.id]!] : []));
  const jetonsCrees = (): CardInstance[] => [...new Set(Object.values(state.objets ?? {}).flat())].map((id) => g.cards[id]).filter((k): k is CardInstance => k?.zone === "battlefield" && !!k.isToken);

  switch (effect.type) {
    case "siMainAdverse": {
      const p = c.eventPlayer;
      if (p && opponentsOf(g, caster.id).some((x) => x.id === p.id) && p.zones.hand.length >= effect.min) faire(effect.effets);
      return true;
    }
    case "payerEnergiePuis": {
      const a = caster.counters.energy ?? 0;
      const n = a <= 0 ? 0 : parseInt(askReplacementChoice(caster.id, `${sourceName} : combien de {E} payer ? (tu en as ${a})`, Array.from({ length: Math.min(a, 99) + 1 }, (_, i) => ({ id: String(i), label: i === 0 ? "Ne pas payer" : `${i} {E}` })), String(Math.min(a, 99))), 10);
      if (n <= 0) return true;
      spendEnergy(g, caster, n);
      log(g, null, `${caster.name} paie ${plural(n, "marqueur d'énergie", "marqueurs d'énergie")} (${sourceName}).`);
      avecX(effect.effets, n);
      return true;
    }
    case "blesseSaufSacrifice": {
      const k = legal[effect.target] ? c.card(effect.target) : undefined;
      const p = k?.zone === "battlefield" ? g.players[k.controllerId] : undefined;
      if (!k || !p) return true;
      const n = valeurDe(c, k.instanceId);
      const peut = sacrifiables(g, caster.id, p.id, [k.instanceId]).length > 0;
      const nom = cardName(g, k);
      if (peut && askReplacementChoice(p.id, `${sourceName} : sacrifier ${nom} pour éviter ${plural(n, "blessure")} ?`, [{ id: "oui", label: `Sacrifier ${nom}` }, { id: "non", label: `Recevoir ${plural(n, "blessure")}` }], p.life <= n ? "oui" : "non") === "oui") {
        log(g, null, `${p.name} sacrifie ${nom} (${sourceName}).`);
        sacrificePermanent(g, k);
        return true;
      }
      // C'est l'enchantement visé qui inflige les blessures (120.7).
      if (n > 0) dealDamage(g, nom, { kind: "player", id: p.id }, n, { controllerId: k.controllerId, spell: false, combat: false, colors: colorsOf(g, k), sourceId: k.instanceId });
      return true;
    }
    case "degagerTerrainsParForce": {
      const x = Math.max(0, ...lot().filter((k) => isCreature(g, k)).map((k) => creatureStats(g, k).power));
      const engages = Object.values(g.cards).filter((k) => k.zone === "battlefield" && k.tapped && stateOf(g, k).types.includes("Land")).map((k) => k.instanceId);
      const miens = engages.filter((id) => g.cards[id]!.controllerId === caster.id);
      // Dégager tous les siens n'est pas un choix : la question ne sert que s'il en a plus que X, ou s'il en reste pour les autres.
      const pris = miens.length <= x ? miens : choisir(c, caster.id, `${sourceName} : quel terrain dégager ?`, miens, x, { min: 0 });
      if (miens.length < x) pris.push(...choisir(c, caster.id, `${sourceName} : dégager aussi le terrain d'un autre joueur ?`, engages.filter((id) => !miens.includes(id)), x - miens.length, { min: 0, arret: true }));
      for (const id of pris) untap(g, editCardOf(g, g.cards[id]!));
      if (pris.length > 0) log(g, null, `${caster.name} dégage ${plural(pris.length, "terrain")} (${sourceName}).`);
      return true;
    }
    case "exilerDessusSelonCouleur": {
      const p = legal[effect.target] ? c.player(effect.target) : undefined;
      const compte = (k: string) => (p ? [...p.zones.library, ...p.zones.graveyard].filter((id) => p.zones.graveyard.includes(id) && colorsOf(g, g.cards[id]!).includes(k)).length : 0);
      const conseil = [...COULEURS].sort((a, b) => compte(b[0]) - compte(a[0]))[0]![0];
      const couleur = askReplacementChoice(caster.id, `${sourceName} : quelle couleur ?`, COULEURS.map(([id, label]) => ({ id, label })), conseil);
      log(g, null, `${caster.name} choisit ${COULEURS.find((k) => k[0] === couleur)![1].toLowerCase()} (${sourceName}).`);
      if (!p) return true;
      const ids = p.zones.library.slice(0, Math.max(0, c.amountOf(effect.nombre)));
      const exilees: CardInstanceId[] = [];
      withZoneBatch(g, () => {
        for (const id of ids) if (moveCardTo(g, id, "exile", "top").zone === "exile") exilees.push(id);
      });
      if (exilees.length > 0) log(g, null, `${p.name} exile ${noms(c, exilees)} du dessus de sa bibliothèque.`);
      const n = exilees.filter((id) => colorsOf(g, g.cards[id]!).includes(couleur)).length;
      if (n > 0) avecX(effect.effets, n);
      return true;
    }
    case "parAdversaireEmpoisonne":
      faire(effect.effets, opponentsOf(g, caster.id).filter((p) => (p.counters.poison ?? 0) >= effect.seuil).length);
      return true;
    case "jetonsParCreaturesDes": {
      const vises = targets.flatMap((t, i) => (i >= effect.premier && legal[i] && t.kind === "player" ? [t.id] : []));
      const n = Object.values(g.cards).filter((k) => k.zone === "battlefield" && vises.includes(k.controllerId) && isCreature(g, k)).length;
      if (n > 0) avecX(effect.effets, n);
      return true;
    }
    case "equiperLesJetons": {
      const equipements = () => caster.zones.battlefield.filter((id) => stateOf(g, g.cards[id]!).subtypes.includes("Equipment"));
      const pris: CardInstanceId[] = [];
      for (const j of jetonsCrees()) {
        // Un Équipement déjà attaché à un de ces jetons peut encore bouger, mais n'est pas conseillé.
        const [id] = choisir(c, caster.id, `${sourceName} : quel Équipement attacher à ${cardName(g, j)} ?`, equipements().filter((e) => g.cards[e]!.attachedTo !== j.instanceId), 1, { min: 0, arret: equipements().every((e) => pris.includes(e)), conseil: (x) => valeurDe(c, x) - (pris.includes(x) ? 100 : 0) });
        if (!id) continue;
        pris.push(id);
        attachByEffect(g, g.cards[id]!, { kind: "card", card: g.cards[j.instanceId]! });
      }
      return true;
    }
    case "attacherCibleAuJeton": {
      const k = legal[effect.target] ? c.card(effect.target) : undefined;
      const j = jetonsCrees().at(-1);
      if (k?.zone === "battlefield" && j) attachByEffect(g, k, { kind: "card", card: j });
      return true;
    }
    case "poserArtefactsDuDessus": {
      const plafond = ability?.sacrificedStats?.manaValue ?? 0;
      const ids = caster.zones.library.slice(0, effect.nombre);
      for (const id of ids) addRevealed(g, g.cards[id]!, g.turnOrder);
      if (ids.length === 0) return true;
      announceReveal(g, caster.id, ids);
      log(g, null, `${caster.name} révèle ${noms(c, ids)} (${sourceName}).`);
      const pris: CardInstanceId[] = [];
      while (pris.length < effect.max) {
        const reste = plafond - pris.reduce((n, id) => n + valeurDe(c, id), 0);
        const [id] = choisir(c, caster.id, `${sourceName} : quel artefact mettre sur le champ de bataille ? (valeur totale restante ${reste})`, ids.filter((x) => !pris.includes(x) && /\bArtifact\b/.test(typeImprime(c, x)) && !/\bCreature\b/.test(typeImprime(c, x)) && valeurDe(c, x) <= reste), 1, { min: 0, conseil: (x) => valeurDe(c, x) });
        if (!id) break;
        pris.push(id);
      }
      withZoneBatch(g, () => {
        for (const id of pris) moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      });
      if (pris.length > 0) log(g, null, `${caster.name} met ${noms(c, pris)} sur le champ de bataille.`);
      const reste = ids.filter((id) => g.cards[id]?.zone === "library");
      g.rngState = shuffleInPlace(reste, g.rngState);
      for (const id of reste) moveCardTo(g, id, "library", "bottom");
      return true;
    }
    case "echangerLesCreatures": {
      const lui = legal[effect.target] ? c.player(effect.target) : undefined;
      const de = (p: PlayerState) => p.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
      if (!lui) return true;
      const [miennes, siennes] = [de(caster), de(lui)];
      for (const id of [...miennes, ...siennes]) if (g.cards[id]!.tapped) untap(g, editCardOf(g, g.cards[id]!));
      for (const [ids, p] of [[miennes, lui], [siennes, caster]] as const) for (const id of ids) giveControl(g, editCardOf(g, g.cards[id]!), p.id, { type: "endOfTurn" });
      for (const id of [...miennes, ...siennes]) grantKeywords(g, g.cards[id]!, ["haste"]);
      log(g, null, `${caster.name} et ${lui.name} échangent le contrôle de leurs créatures jusqu'à la fin du tour (${sourceName}).`);
      return true;
    }
    case "chercherLEcart": {
      const terrains = (p: PlayerState) => p.zones.battlefield.filter((id) => stateOf(g, g.cards[id]!).types.includes("Land")).length;
      const plus = opponentsOf(g, caster.id).filter((p) => terrains(p) > terrains(caster));
      const conseil = [...plus].sort((a, b) => terrains(b) - terrains(a))[0];
      const lui = choisirJoueur(caster, plus, `${sourceName} : quel adversaire (il contrôle plus de terrains que toi) ?`, conseil);
      if (!lui) return true;
      const n = terrains(lui) - terrains(caster);
      log(g, null, `${caster.name} choisit ${lui.name} : ${plural(n, "terrain")} d'écart (${sourceName}).`);
      faire([
        { type: "topSearch", who: "you", zones: ["library"], lots: [{ filtre: [{ mots: [effect.sousType] }], max: n }], reveal: true },
        { type: "topTake", hits: true, max: 1, to: "battlefield", tapped: true },
        { type: "topTake", hits: true, max: "all", to: "hand" },
        { type: "topShuffle" },
      ] as Effect[]);
      return true;
    }
    case "revenirEtPiocher": {
      const revenues: CardInstanceId[] = [];
      withZoneBatch(g, () => {
        for (const k of ciblees(effect.premier)) {
          const la = moveCardTo(g, k.instanceId, "battlefield", "top", { controllerId: k.ownerId, tapped: true });
          if (la.zone === "battlefield") revenues.push(la.instanceId);
        }
      });
      if (revenues.length === 0) return true;
      log(g, null, `${noms(c, revenues)} : de retour sur le champ de bataille (${sourceName}).`);
      const n = opponentsOf(g, caster.id).filter((p) => revenues.some((id) => g.cards[id]?.zone === "battlefield" && g.cards[id]!.controllerId === p.id)).length;
      if (n > 0) drawCards(g, caster, n);
      return true;
    }
    case "copierLesRevelees": {
      const revelees: CardInstanceId[] = [];
      for (const p of c.whoOf("all")) {
        const id = p.zones.library[0];
        if (!id) continue;
        addRevealed(g, g.cards[id]!, g.turnOrder);
        announceReveal(g, p.id, [id]);
        log(g, null, `${p.name} révèle ${noms(c, [id])} (${sourceName}).`);
        if (/\bCreature\b/.test(typeImprime(c, id))) revelees.push(id);
      }
      for (const id of revelees) creerJetonsCopies(c, { dataId: g.cards[id]!.cardId, faceIndex: 0 }, { except: { power: "1", toughness: "1", subtypes: ["Spirit"], keywords: ["flying"] } });
      if (revelees.length === 0) faire(effect.sinon);
      return true;
    }
    case "tailleSelonExilees": {
      const moi = g.cards[porteur];
      const n = Object.values(state.moves).flat().filter((m) => m.to === "exile").length;
      if (moi?.zone !== "battlefield" || (ability?.sourceMoves !== undefined && (moi.moves ?? 0) !== ability.sourceMoves)) return true;
      addContinuousEffect(g, { layer: "7b", duration: { type: "forever" }, affected: [porteur], mod: { kind: "basePT", power: n, toughness: n } });
      log(g, null, `${cardName(g, moi)} a une force et une endurance de base de ${n}/${n}.`);
      return true;
    }
    case "exilerOuTerrains": {
      const choisis = ciblees(effect.premier).filter((k) => k.zone === "battlefield");
      const moves = mouvementsDe(g, choisis.map((k) => k.instanceId));
      const aExiler = choisis.filter((k) => askReplacementChoice(k.controllerId, `${sourceName} : exiler ${cardName(g, k)} ? (sinon ${caster.name} cherche un terrain)`, [{ id: "oui", label: "L'exiler" }, { id: "non", label: "Le garder" }], "non") === "oui");
      if (aExiler.length > 0) log(g, null, `${noms(c, aExiler.map((k) => k.instanceId))} : exilé(s) par leur contrôleur (${sourceName}).`);
      withZoneBatch(g, () => {
        for (const k of aExiler) moveCardTo(g, k.instanceId, "exile", "top");
      });
      const n = choisis.filter((k) => g.cards[k.instanceId]?.zone === "battlefield" && (g.cards[k.instanceId]!.moves ?? 0) === moves[k.instanceId]).length;
      if (n > 0) faire([{ type: "topSearch", who: "you", zones: ["library"], lots: [{ filtre: [{ mots: ["land"] }], max: n }] }, { type: "topTake", hits: true, max: "all", to: "battlefield", tapped: true }, { type: "topShuffle" }] as Effect[]);
      return true;
    }
    case "blesserEtCompter": {
      const n = c.amountOf(effect.montant);
      let blessees = 0;
      for (const k of ciblees(effect.premier)) if (k.zone === "battlefield" && n > 0 && dealDamage(g, sourceName, { kind: "card", id: k.instanceId }, n, c.damageFrom) > 0) blessees++;
      // Comet Storm : « any target » : les joueurs visés aussi.
      for (const i of rangsDepuis(targets, effect.premier)) {
        const t = targets[i]!;
        if (t.kind === "player" && legal[i] && n > 0 && dealDamage(g, sourceName, { kind: "player", id: t.id }, n, c.damageFrom) > 0) blessees++;
      }
      faire(effect.effets, blessees);
      return true;
    }
    case "lesAutresFont": {
      const sauf = targets[effect.saufCible]?.id;
      if (!legal[effect.saufCible]) return true;
      for (const p of c.whoOf("all")) if (p.id !== sauf) faireCommeJoueur(c, p, effect.effets);
      return true;
    }
    case "revenirAttachees": {
      const hote = g.cards[porteur]?.zone === "battlefield" ? g.cards[porteur]!.attachedTo : g.cards[porteur]?.lastKnown?.attachedTo;
      const h = hote ? g.cards[hote] : undefined;
      if (h?.zone !== "battlefield") return true;
      withZoneBatch(g, () => {
        for (const k of ciblees(effect.premier)) {
          const aura = /\bAura\b/.test(typeImprime(c, k.instanceId));
          // 303.4i : une Aura qui ne peut pas enchanter cette créature reste au cimetière ; un Équipement arrive sans être attaché (301.5c).
          if (aura && !peutEnchanter(g, k, h, caster.id)) continue;
          const la = moveCardTo(g, k.instanceId, "battlefield", "top", { controllerId: caster.id });
          if (la.zone !== "battlefield") continue;
          if (aura) enchanter(g, la, h);
          else attachByEffect(g, la, { kind: "card", card: h });
        }
      });
      return true;
    }
    case "quandBlesseCeCombat": {
      const cibles = effect.target !== undefined ? ciblees(effect.target).slice(0, 1).filter((k) => k.zone === "battlefield") : lot();
      if (cibles.length === 0) return true;
      const ids = cibles.map((k) => k.instanceId);
      (g.delayedTriggers ??= []).push({ text: effect.texte, sourceId: porteur, controllerId: caster.id, cardId: ids[0]!, cardIds: ids, step: "event", playerId: caster.id, turn: g.turn.number, onlyCard: true, repeat: true, ceCombat: true, mouvements: mouvementsDe(g, ids) });
      return true;
    }
    case "tresorsSelonDecouverte": {
      const ecart = effect.ecart ?? (state.decouverte ? effect.plafond - valeurDe(c, state.decouverte) : 0);
      // 701.57a : la découverte n'est finie qu'une fois la carte lancée ou prise en main ; les Trésors viennent après.
      if (ecart > 0 && effect.ecart === undefined && g.pendingCast?.cardId === state.decouverte) {
        const ensuite = { sourceId: ability?.sourceId ?? source.instanceId, effects: [{ ...effect, ecart }] };
        Object.assign(g.pendingCast!, { onCast: ensuite, onDecline: ensuite });
      } else if (ecart > 0) createNamedTokens(g, caster, "Treasure", ecart, true);
      return true;
    }
    case "blesserParExilee": {
      const n = (ability?.batch ?? []).filter((id) => g.cards[id]?.zone === "exile").length;
      if (n > 0) for (const p of c.whoOf("opponents")) dealDamage(g, sourceName, { kind: "player", id: p.id }, effect.montant * n, c.damageFrom);
      return true;
    }
    case "retarderAvecExilees": {
      const ids = state.exiledThisWay.filter((id) => g.cards[id]?.zone === "exile");
      if (ids.length === 0) return true;
      (g.delayedTriggers ??= []).push({ text: effect.texte, sourceId: porteur, controllerId: caster.id, cardId: ids[0]!, cardIds: [...ids], step: "end", playerId: caster.id, mouvements: mouvementsDe(g, ids) });
      return true;
    }
    default:
      return false;
  }
}
