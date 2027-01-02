import { colorsOf, creatureStats, isCreature } from "../combat.js";
import { type Effect, matchesPermanent } from "../effects.js";
import { editCard } from "../etat-copie.js";
import { addCounters, addRevealed, announceReveal, cardName, changeLife, currentTypeLine, drawCards, log, moveCardTo, opponentsOf, sacrificePermanent } from "../reducer.js";
import { transformPermanent } from "../reducer-divers.js";
import { shuffleZone } from "../reducer-instances.js";
import { askReplacementChoice } from "../replacement.js";
import type { GameState, PlayerId, PlayerState } from "../types.js";
import { creatureDamage } from "../reducer-degats.js";
import { applySpellEffects, withZoneBatch } from "../reducer-effets.js";
import type { CardInstanceId } from "../types.js";
import { choisir } from "./chapitres.js";
import { attachByEffect } from "./modifications.js";
import type { EffectContext } from "./context.js";

/** Effets de `lecteurs/manquantes-s1.ts`. Retourne faux si l'effet n'est pas de cette famille. */
export function applyManquantesS1(c: EffectContext, effect: Effect): boolean {
  if (effect.type !== "manquantesS1") return false;
  const { g, caster, source, ability, sourceName, targets, legal, state } = c;
  const op = effect.op;
  const enJeu = () => Object.values(g.cards).filter((k) => k.zone === "battlefield");
  const nom = (id: CardInstanceId) => cardName(g, g.cards[id]!);
  const mv = (id: CardInstanceId) => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
  const ligne = (id: CardInstanceId) => {
    const d = g.cardData[g.cards[id]!.cardId];
    return d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "";
  };
  const creaturesDuCimetiere = () => caster.zones.graveyard.filter((id) => /\bCreature\b/.test(ligne(id)));
  const revenir = (ids: CardInstanceId[]) =>
    withZoneBatch(g, () => {
      for (const id of ids) {
        const n = nom(id);
        if (moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id }).zone === "battlefield") log(g, null, `${n} revient sur le champ de bataille (${sourceName}).`);
      }
    });

  switch (op.op) {
    case "ramenerParTotal": {
      let reste = op.total;
      const choisies: CardInstanceId[] = [];
      while (choisies.length < op.max) {
        const possibles = creaturesDuCimetiere().filter((id) => !choisies.includes(id) && mv(id) <= reste);
        const [id] = choisir(c, caster.id, `${sourceName} : quelle carte de créature remettre (valeur de mana totale ${reste} au plus) ?`, possibles, 1, { min: 0, conseil: mv, arret: false });
        if (!id) break;
        choisies.push(id);
        reste -= mv(id);
      }
      revenir(choisies);
      return true;
    }
    case "autoDestruction": {
      const a = legal[op.a] ? c.card(op.a) : undefined;
      if (!a || a.zone !== "battlefield" || !isCreature(g, a)) return true;
      const force = Math.max(0, creatureStats(g, a).power);
      const t = targets[op.b];
      withZoneBatch(g, () => {
        if (legal[op.b] && t) creatureDamage(g, a, t, force);
        creatureDamage(g, a, { kind: "card", id: a.instanceId }, force);
      });
      return true;
    }
    case "chacunMord": {
      const cible = legal[op.cible] ? c.card(op.cible) : undefined;
      if (!cible || cible.zone !== "battlefield") return true;
      const eux = enJeu().filter((k) => k.instanceId !== (ability?.sourceId ?? source.instanceId) && matchesPermanent(g, k, op.filtre, caster.id));
      // Les blessures sont simultanées (120.4) : forces lues d'abord.
      const forces = eux.map((k) => [k, Math.max(0, creatureStats(g, k).power)] as const);
      withZoneBatch(g, () => {
        for (const [k, f] of forces) creatureDamage(g, k, { kind: "card", id: cible.instanceId }, f);
      });
      return true;
    }
    case "piocherPuissanceDeux": {
      const p = legal[op.cible] ? c.player(op.cible) : undefined;
      // Au-delà de la bibliothèque, piocher ne change plus rien : borne pour les très grands X.
      if (p) drawCards(g, p, Math.min(2 ** (c.amountOf("X")), p.zones.library.length + 1));
      return true;
    }
    case "ramenerAutantQueSacrifies": {
      const n = state.sacrificedCount ?? 0;
      if (n <= 0) return true;
      revenir(choisir(c, caster.id, `${sourceName} : quelles cartes de créature remettre ?`, creaturesDuCimetiere(), n, { conseil: mv }));
      return true;
    }
    case "reveler2EtPerdre": {
      const joueurs = [op.a, op.b].map((i) => (legal[i] ? c.player(i) : undefined));
      const cartes = joueurs.map((p) => p?.zones.library[0]);
      cartes.forEach((id, i) => {
        if (id && joueurs[i]) {
          addRevealed(g, editCard(g, id), g.turnOrder);
          announceReveal(g, joueurs[i]!.id, [id]);
          log(g, null, `${joueurs[i]!.name} révèle ${nom(id)}.`);
        }
      });
      const valeurs = cartes.map((id) => (id ? mv(id) : 0));
      joueurs.forEach((p, i) => {
        if (p && cartes[1 - i]) changeLife(g, p.id, -valeurs[1 - i]!);
      });
      cartes.forEach((id) => {
        if (id) moveCardTo(g, id, "hand", "top");
      });
      return true;
    }
    case "piocherSiAutreMorte": {
      const morts = g.deathsThisTurn?.turn === g.turn.number ? g.deathsThisTurn.list.length : 0;
      const t = targets[op.cible];
      // La créature détruite par le sort ne compte pas.
      const cible = t?.kind === "card" ? g.cards[t.id] : undefined;
      if (morts > (cible && cible.zone !== "battlefield" ? 1 : 0)) drawCards(g, caster, 1);
      return true;
    }
    case "attacherEquipements": {
      const hote = legal[op.cible] ? c.card(op.cible) : undefined;
      if (!hote || hote.zone !== "battlefield" || !g.combat?.attackers[hote.instanceId]) return true;
      const miens = enJeu().filter((k) => k.controllerId === caster.id && /\bEquipment\b/.test(currentTypeLine(g, k)) && k.attachedTo !== hote.instanceId).map((k) => k.instanceId);
      for (const id of choisir(c, caster.id, `${sourceName} : quels Équipements attacher à ${nom(hote.instanceId)} ?`, miens, miens.length, { min: 0, arret: false })) attachByEffect(g, g.cards[id]!, { kind: "card", card: g.cards[hote.instanceId]! });
      return true;
    }
    case "renvoyerPuisLancer": {
      const t = targets[op.cible];
      const k = legal[op.cible] && t?.kind === "card" ? g.cards[t.id] : undefined;
      if (!k) return true;
      const valeur = mv(k.instanceId) + (k.zone === "stack" ? (k.xValue ?? 0) : 0);
      applySpellEffects(g, source, [{ type: "bounce", target: op.cible }], targets, legal);
      applySpellEffects(g, source, [{ type: "castFree", from: "hand", filter: { types: ["instant", "sorcery"], mv: { cmp: "le", amount: valeur } } }], targets, legal);
      return true;
    }
    case "detruireSiPlusForte": {
      const k = legal[op.cible] ? c.card(op.cible) : undefined;
      if (!k || k.zone !== "battlefield" || !isCreature(g, k)) return true;
      const force = creatureStats(g, k).power;
      if (enJeu().some((o) => o.instanceId !== k.instanceId && isCreature(g, o) && creatureStats(g, o).power > force)) log(g, null, `${nom(k.instanceId)} n'est pas détruite : une autre créature a une force plus grande.`);
      else applySpellEffects(g, source, [{ type: "destroy", target: op.cible }], targets, legal);
      return true;
    }
    case "tripler": {
      const k = legal[op.cible] ? c.card(op.cible) : undefined;
      if (!k || k.zone !== "battlefield" || !isCreature(g, k)) return true;
      // 701.10c : tripler, c'est ajouter deux fois la valeur actuelle (négative comprise).
      const { power, toughness } = creatureStats(g, k);
      applySpellEffects(g, source, [{ type: "pumpTarget", target: op.cible, power: power * 2, toughness: toughness * 2, keywords: [] }], targets, legal);
      return true;
    }
    case "piocherParAdversaireSansMain": {
      const n = opponentsOf(g, caster.id).filter((p) => p.zones.hand.length <= 1).length;
      if (n > 0) drawCards(g, caster, n);
      return true;
    }
    case "reveler1EtPerdre": {
      const id = caster.zones.library[0];
      if (!id) return true;
      addRevealed(g, editCard(g, id), g.turnOrder);
      announceReveal(g, caster.id, [id]);
      log(g, null, `${caster.name} révèle ${nom(id)} et la prend en main (${sourceName}).`);
      const valeur = mv(id);
      moveCardTo(g, id, "hand", "top");
      // « Saddled » se lit à la résolution (dernière information connue si la source est partie).
      const self = g.cards[ability?.sourceId ?? source.instanceId];
      const selle = self?.zone === "battlefield" ? self.saddled : (self?.saddledGone?.length ?? 0) > 0;
      if (selle) for (const p of opponentsOf(g, caster.id)) changeLife(g, p.id, -valeur);
      else changeLife(g, caster.id, -valeur);
      return true;
    }
    case "poserDeMainOuCimetiere": {
      const re = new RegExp(`\\b${op.sousType}\\b`, "i");
      const possibles = [...caster.zones.hand, ...caster.zones.graveyard].filter((id) => /\bCreature\b/.test(ligne(id)) && re.test(ligne(id)));
      const [id] = choisir(c, caster.id, `${sourceName} : mettre une carte de créature ${op.sousType} sur le champ de bataille ?`, possibles, 1, { min: 0, conseil: mv, arret: false });
      if (!id) return true;
      const n = nom(id);
      const k = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      if (k.zone === "battlefield") {
        addCounters(g, k, "finality", 1);
        log(g, null, `${n} arrive avec un marqueur « final » (${sourceName}).`);
      }
      return true;
    }
    case "meulerPuisReprendre": {
      if (caster.zones.library.length < op.n) return true;
      const oui = askReplacementChoice(caster.id, `${sourceName} : meuler ${op.n} cartes ?`, [{ id: "oui", label: "Oui" }, { id: "non", label: "Non" }], "oui");
      if (oui !== "oui") return true;
      applySpellEffects(g, source, [{ type: "mill", who: "you", count: op.n }], targets, legal);
      const re = new RegExp(`\\b${op.sousType}\\b`, "i");
      const possibles = caster.zones.graveyard.filter((id) => /\bCreature\b/.test(ligne(id)) && re.test(ligne(id)));
      for (const id of choisir(c, caster.id, `${sourceName} : quelles cartes reprendre en main ?`, possibles, op.max, { min: 0, conseil: mv, arret: false })) {
        log(g, null, `${caster.name} reprend ${nom(id)}.`);
        moveCardTo(g, id, "hand", "top");
      }
      return true;
    }
    case "poserAttaquantSelonAttaquants": {
      const n = enJeu().filter((k) => k.controllerId === caster.id && g.combat?.attackers[k.instanceId]).length;
      applySpellEffects(g, source, [{ type: "putFromHand", filter: { types: ["creature"], notTypes: [], maxManaValue: n }, haste: false, sacrificeAtEnd: false, attacking: true }], targets, legal);
      return true;
    }
    case "sacrifierToutPuisRamener": {
      const moi = ability?.sourceId ?? source.instanceId;
      const sacrifiees = enJeu().filter((k) => isCreature(g, k) && !(k.instanceId === moi)).map((k) => k.instanceId);
      withZoneBatch(g, () => {
        for (const id of sacrifiees) sacrificePermanent(g, g.cards[id]!);
      });
      // Les cartes arrivées au cimetière par ce sacrifice ne reviennent pas.
      const exclues = new Set(sacrifiees);
      const revenantes: [PlayerId, CardInstanceId][] = [];
      for (const pid of g.turnOrder) {
        const p = g.players[pid]!;
        if (p.hasConceded) continue;
        for (const id of p.zones.graveyard) if (!exclues.has(id) && /\bCreature\b/.test(ligne(id))) revenantes.push([pid, id]);
      }
      withZoneBatch(g, () => {
        for (const [pid, id] of revenantes) {
          const n = nom(id);
          if (moveCardTo(g, id, "battlefield", "top", { controllerId: pid }).zone === "battlefield") log(g, null, `${n} revient sur le champ de bataille (${sourceName}).`);
        }
      });
      return true;
    }
    case "sacrifierPiocherPoser": {
      const moi = ability?.sourceId ?? source.instanceId;
      const autres = enJeu().filter((k) => k.controllerId === caster.id && k.instanceId !== moi && isCreature(g, k)).map((k) => k.instanceId);
      const [id] = choisir(c, caster.id, `${sourceName} : sacrifier une autre créature ?`, autres, 1, { min: 0, conseil: (x) => -mv(x), arret: true });
      if (!id) return true;
      const x = mv(id);
      sacrificePermanent(g, g.cards[id]!);
      if (x > 0) drawCards(g, caster, x);
      applySpellEffects(g, source, [{ type: "putFromHand", filter: { types: ["creature", "artifact", "enchantment", "land", "planeswalker", "battle"], notTypes: [], maxManaValue: x }, haste: false, sacrificeAtEnd: false }], targets, legal);
      return true;
    }
    case "incuberFois": {
      const fois = Math.max(0, c.amountOf("X"));
      for (let i = 0; i < fois; i++) applySpellEffects(g, source, [{ type: "incubate", counters: op.n }], targets, legal);
      return true;
    }
    case "ramenerPuisReprendre": {
      const [premiere] = choisir(c, caster.id, `${sourceName} : quelle carte de créature remettre sur le champ de bataille ?`, creaturesDuCimetiere(), 1, { conseil: mv });
      if (premiere) revenir([premiere]);
      const [seconde] = choisir(c, caster.id, `${sourceName} : quelle autre carte de créature reprendre en main ?`, creaturesDuCimetiere().filter((id) => id !== premiere), 1, { conseil: mv });
      if (seconde) {
        log(g, null, `${caster.name} reprend ${nom(seconde)}.`);
        moveCardTo(g, seconde, "hand", "top");
      }
      return true;
    }
    case "revelerPermanentsVivid": {
      const couleurs = new Set<string>();
      for (const k of enJeu()) if (k.controllerId === caster.id) for (const col of colorsOf(g, k)) couleurs.add(col);
      const reveles: CardInstanceId[] = [];
      const permanents: CardInstanceId[] = [];
      for (const id of [...caster.zones.library]) {
        if (permanents.length >= couleurs.size) break;
        reveles.push(id);
        if (!/\b(?:Instant|Sorcery)\b/.test(ligne(id))) permanents.push(id);
      }
      for (const id of reveles) addRevealed(g, editCard(g, id), g.turnOrder);
      announceReveal(g, caster.id, reveles);
      log(g, null, `${caster.name} révèle ${reveles.map(nom).join(", ") || "aucune carte"} (${sourceName}).`);
      const poses = choisir(c, caster.id, `${sourceName} : quelles cartes de permanent mettre sur le champ de bataille ?`, permanents, permanents.length, { min: 0, arret: false });
      withZoneBatch(g, () => {
        for (const id of poses) moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      });
      // Le reste au fond, dans un ordre aléatoire.
      const reste = reveles.filter((id) => !poses.includes(id));
      sousLaBibliothequeAuHasard(g, caster, reste);
      return true;
    }
    case "exilerPourTresors": {
      const k = legal[op.cible] ? c.card(op.cible) : undefined;
      if (!k || k.zone !== "graveyard") return true;
      const d = g.cardData[k.cardId];
      const force = Math.max(0, parseInt(d?.faces?.[0]?.power ?? d?.power ?? "0", 10) || 0);
      if (moveCardTo(g, k.instanceId, "exile", "top").zone === "exile") log(g, null, `${nom(k.instanceId)} est exilée (${sourceName}).`);
      if (force > 0) applySpellEffects(g, source, [{ type: "namedToken", name: "Treasure", count: force, tapped: false }], targets, legal);
      return true;
    }
    case "renvoyerMemeType": {
      const evenement = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (!evenement) return true;
      const types = (l: string) => ["Artifact", "Battle", "Creature", "Enchantment", "Land", "Planeswalker"].filter((t) => new RegExp(`\\b${t}\\b`).test(l));
      const partages = types(evenement.zone === "battlefield" ? currentTypeLine(g, evenement) : ligne(evenement.instanceId));
      const possibles = enJeu().filter((k) => k.controllerId === caster.id && k.instanceId !== evenement.instanceId && types(currentTypeLine(g, k)).some((t) => partages.includes(t))).map((k) => k.instanceId);
      const [id] = choisir(c, caster.id, `${sourceName} : renvoyer un autre permanent dans la main de son propriétaire ?`, possibles, 1, { min: 0, arret: true });
      if (id) {
        log(g, null, `${nom(id)} retourne dans la main (${sourceName}).`);
        moveCardTo(g, id, "hand", "top");
      }
      return true;
    }
    case "armeeFrappe": {
      const armee = state.amassed ? g.cards[state.amassed] : undefined;
      if (!armee || armee.zone !== "battlefield") return true;
      const force = Math.max(0, creatureStats(g, armee).power);
      const cibles = enJeu().filter((k) => isCreature(g, k) && !/\bArmy\b/.test(currentTypeLine(g, k)));
      withZoneBatch(g, () => {
        for (const k of cibles) creatureDamage(g, armee, { kind: "card", id: k.instanceId }, force);
      });
      return true;
    }
    case "transformerHumains": {
      for (const k of enJeu().filter((x) => /\bHuman\b/.test(currentTypeLine(g, x)))) transformPermanent(g, k);
      return true;
    }
    case "blesserSaufMesJetons": {
      const src = g.cards[ability?.sourceId ?? source.instanceId] ?? source;
      const cibles = enJeu().filter((k) => isCreature(g, k) && !(k.isToken && k.controllerId === caster.id));
      withZoneBatch(g, () => {
        for (const k of cibles) creatureDamage(g, src, { kind: "card", id: k.instanceId }, op.n);
      });
      return true;
    }
    case "revenirAvecMarqueursSiCreature": {
      const k = legal[op.cible] ? c.card(op.cible) : undefined;
      if (!k || k.zone !== "graveyard") return true;
      applySpellEffects(g, source, [{ type: "fromGraveyard", target: op.cible, to: "battlefield", ...(/\bCreature\b/.test(ligne(k.instanceId)) ? { counters: { kind: "+1/+1", n: op.n } } : {}) }], targets, legal);
      return true;
    }
    case "chercherAuraPourSource": {
      const porteur = ability?.sourceId ?? source.instanceId;
      const arrivante = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (!arrivante || g.cards[porteur]?.zone !== "battlefield") return true;
      applySpellEffects(g, source, [
        { type: "topSearch", who: "you", may: true, zones: ["library"], lots: [{ filtre: [{ mots: ["Aura"], mv: { cmp: "le", amount: mv(arrivante.instanceId) }, autreNomQue: { permanents: { types: ["enchantment"], notTypes: [], subtype: "Aura", controller: "you" } }, peutEnchanter: "self" }], max: 1 }] },
        { type: "topTake", hits: true, max: "all", to: "battlefield", attache: "self" },
        { type: "topShuffle" },
      ] as Effect[], targets, legal);
      return true;
    }
    case "poserArtefactEtAttacher": {
      const [id] = choisir(c, caster.id, `${sourceName} : mettre une carte d'artefact sur le champ de bataille ?`, caster.zones.hand.filter((x) => /\bArtifact\b/.test(ligne(x))), 1, { min: 0, conseil: mv, arret: false });
      if (!id) return true;
      const k = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id });
      const porteur = g.cards[ability?.sourceId ?? source.instanceId];
      if (k.zone === "battlefield" && /\bEquipment\b/.test(currentTypeLine(g, k)) && porteur?.zone === "battlefield") attachByEffect(g, k, { kind: "card", card: porteur });
      return true;
    }
    case "chercherCouleurLegendaire": {
      const couleurs = new Set<string>();
      for (const k of enJeu()) {
        if (k.controllerId === caster.id && isCreature(g, k) && /\bLegendary\b/.test(currentTypeLine(g, k))) for (const col of colorsOf(g, k)) couleurs.add(col);
      }
      applySpellEffects(g, source, [
        { type: "topSearch", who: "you", zones: ["library"], lots: couleurs.size > 0 ? [{ filtre: [{ couleurs: [...couleurs] }], max: 1 }] : [], reveal: true },
        { type: "topTake", hits: true, max: "all", to: "hand" },
        { type: "topShuffle" },
      ] as Effect[], targets, legal);
      return true;
    }
  }
}

/** « … on the bottom of your library in a random order » : sous la bibliothèque, puis mélangées entre elles (nouveaux identifiants : personne ne les suit). */
export function sousLaBibliothequeAuHasard(g: GameState, joueur: PlayerState, ids: CardInstanceId[]): void {
  for (const id of ids) moveCardTo(g, id, "library", "bottom");
  const bibliotheque = joueur.zones.library;
  const dessous = bibliotheque.splice(bibliotheque.length - ids.length);
  shuffleZone(g, dessous);
  bibliotheque.push(...dessous);
}
