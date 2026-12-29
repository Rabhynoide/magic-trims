/**
 * Noms de cartes à la résolution (201.2 à 201.4) : choisir un nom, prendre celui d'un objet, et les effets qui portent sur « les cartes de ce nom ».
 *
 * Effets de `effects-types-effets-15.ts`, lus par `lecteurs/noms.ts`. `nommer` et `prendreNom` sont exécutés par `applySpellEffectsInner`, qui remplace ensuite
 * `NOM_A_VENIR` dans les effets suivants : filtres, conditions et textes de capacités retardées reçoivent tous le nom de la même façon.
 */
import type { FiltreCarte } from "../effects-types-effets-9.js";
import type { Effect } from "../effects.js";
import { editCard, editCardOf } from "../etat-copie.js";
import { matchesPermanent, resoudreTypes } from "../effects-match.js";
import { nameOf } from "../triggers-conditions.js";
import { applyJetonsMarqueursEffect } from "./jetons-marqueurs.js";
import { drawCards } from "../reducer-divers.js";
import { discardCards } from "../reducer-zones.js";
import { addRevealed, announceReveal, cardName, changeLife, dealDamage, log, moveCardTo, plural, shuffleLibrary } from "../reducer.js";
import { askReplacementChoice } from "../replacement.js";
import { nextRandom, shuffleInPlace } from "../rng.js";
import { fouillable, stateOf } from "../statics.js";
import { NOM_A_VENIR, nomsDeCarte, nomsProposes } from "../statics-noms.js";
import type { CardInstance, CardInstanceId, PlayerId, PlayerState } from "../types.js";
import { choisir } from "./chapitres.js";
import type { EffectContext } from "./context.js";
import { convient, nomsDe, nouveauDessus } from "./dessus.js";

/** Le même effet, « Nomchoisi » remplacé par le nom (aucun nom : rien ne convient). */
export function substituerNom<T extends Effect>(effect: T, nom: string): T {
  const texte = JSON.stringify(effect);
  if (!texte.includes(NOM_A_VENIR)) return effect;
  return JSON.parse(texte.replaceAll(NOM_A_VENIR, JSON.stringify(nom || "(aucun nom)").slice(1, -1))) as T;
}

const mv = (c: EffectContext, id: CardInstanceId): number => c.g.cardData[c.g.cards[id]!.cardId]?.manaValue ?? 0;
const terrainDeBase = (c: EffectContext, id: CardInstanceId): boolean => /\bBasic\b.*\bLand\b/.test(c.g.cardData[c.g.cards[id]!.cardId]?.typeLine ?? "");

/** Le nom qu'un joueur a le plus intérêt à dire, d'après ce qu'il voit : la carte qui lui est montrée la plus chère, sinon le nom le plus fréquent de la partie. */
function nomConseille(c: EffectContext, noms: string[], joueur: PlayerId): string {
  const { g } = c;
  const compte = new Map<string, number>();
  for (const x of Object.values(g.cards)) {
    if (x.isToken || (x.zone !== "library" && x.zone !== "hand")) continue;
    // Sa propre bibliothèque et les cartes montrées : jamais une main adverse cachée.
    if (x.ownerId !== joueur && !x.revealedTo.includes(joueur)) continue;
    for (const n of nomsDeCarte(g, x)) compte.set(n, (compte.get(n) ?? 0) + 1);
  }
  return noms.reduce((a, b) => ((compte.get(b) ?? 0) > (compte.get(a) ?? 0) ? b : a), noms[0]!);
}

/** « Choose a card name » (le joueur, à la résolution) ou « the same name as that card » ; rend le nom, vide s'il n'y en a pas. */
export function nommer(c: EffectContext, effect: Extract<Effect, { type: "nommer" | "prendreNom" }>): string {
  const { g, state, sourceName, whoOf, ability } = c;
  let nom = "";
  if (effect.type === "nommer") {
    const joueur = whoOf(effect.qui)[0];
    const noms = joueur ? nomsProposes(g, effect.genre, joueur.id) : [];
    if (joueur && noms.length > 0) {
      nom = askReplacementChoice(joueur.id, `${sourceName} : choisis un nom de carte`, noms.map((n) => ({ id: n, label: n })), nomConseille(c, noms, joueur.id));
      log(g, null, `${joueur.name} choisit le nom « ${nom} » (${sourceName}).`);
      const porteur = effect.garder ? g.cards[ability?.sourceId ?? ""] : undefined;
      if (porteur?.zone === "battlefield") editCardOf(g, porteur).chosenType = nom;
    }
  } else if (typeof effect.de === "object" && "main" in effect.de) {
    const { main, filtre, saufTerrainDeBase, exiler } = effect.de;
    const joueur = whoOf(main)[0];
    const cartes = (joueur?.zones.hand ?? []).filter((id) => convient(c, id, filtre) && !(saufTerrainDeBase && terrainDeBase(c, id)));
    const [id] = choisir(c, c.caster.id, `${sourceName} : choisis une carte de la main de ${joueur?.name ?? "ce joueur"}`, cartes, 1, { conseil: (x) => mv(c, x) });
    if (id) {
      nom = nomsDeCarte(g, g.cards[id])[0] ?? "";
      log(g, null, `${c.caster.name} choisit ${cardName(g, g.cards[id]!)} (${sourceName}).`);
      if (exiler) {
        const x = moveCardTo(g, id, "exile", "top");
        if (ability && x.zone === "exile") editCardOf(g, x).exiledWith = ability.sourceId;
        log(g, null, `${cardName(g, x)} est exilée.`);
      }
    }
  } else nom = nomsDe(c, effect.de)[0] ?? "";
  state.nomChoisi = nom;
  return nom;
}

/** Noms de cartes (`lecteurs/noms.ts`). Faux si l'effet n'est pas de cette famille. */
export function applyNomsEffect(c: EffectContext, effect: Effect): boolean {
  const { g, caster, ability, source, sourceName, state, whoOf, targets, legal, amountOf } = c;
  const joueurCible = (i: number): PlayerState | undefined => {
    const t = targets[i];
    return legal[i] && t?.kind === "player" ? g.players[t.id] : undefined;
  };
  const listeNoms = (ids: CardInstanceId[]) => ids.map((id) => cardName(g, g.cards[id]!)).join(", ");
  const revelerMain = (p: PlayerState): void => {
    for (const id of p.zones.hand) addRevealed(g, g.cards[id]!, g.turnOrder);
    announceReveal(g, p.id, p.zones.hand, g.turnOrder, `Main de ${p.name}`);
    log(g, null, `${p.name} révèle sa main (${sourceName}).`);
  };
  const defausser = (p: PlayerState, ids: CardInstanceId[]): void => {
    if (ids.length > 0) {
      log(g, null, `${p.name} se défausse de ${listeNoms(ids)} (${sourceName}).`);
      discardCards(g, ids);
    } else log(g, null, `${p.name} n'a aucune carte de ce nom à défausser (${sourceName}).`);
  };
  switch (effect.type) {
    case "defausserNommees": {
      state.impossible = [];
      for (const p of whoOf(effect.who)) {
        const main = effect.revelees ? p.zones.hand.filter((id) => state.top?.ids.includes(id)) : p.zones.hand;
        const ids = main.filter((id) => convient(c, id, effect.filtre));
        if (ids.length === 0) state.impossible.push(p.id);
        defausser(p, effect.une ? ids.slice(0, 1) : ids);
      }
      return true;
    }
    case "defausserDoublons": {
      for (const p of whoOf(effect.who)) {
        const noms = (id: CardInstanceId) => nomsDeCarte(g, g.cards[id]);
        const main = p.zones.hand;
        defausser(p, main.filter((id) => convient(c, id, [{ sauf: ["land"] }]) && main.some((x) => x !== id && noms(x).some((n) => noms(id).includes(n)))));
      }
      return true;
    }
    case "exilerNommees": {
      for (const p of whoOf(effect.who)) {
        revelerMain(p);
        const ids = [...p.zones.hand, ...(effect.mainSeule ? [] : p.zones.graveyard)].filter((id) => convient(c, id, effect.filtre));
        if (ids.length > 0) log(g, null, `${p.name} exile ${listeNoms(ids)} (${sourceName}).`);
        for (const id of ids) moveCardTo(g, id, "exile", "top");
      }
      return true;
    }
    case "exilerDeLaMain": {
      const p = whoOf(effect.who)[0];
      state.exiledThisWay = [];
      if (!p) return true;
      const ids = choisir(c, caster.id, `${sourceName} : exile une carte de la main de ${p.name}`, p.zones.hand.filter((id) => convient(c, id, effect.filtre)), Math.max(0, amountOf("X")), { min: 0, conseil: (x) => mv(c, x) });
      if (ids.length > 0) log(g, null, `${p.name} exile ${listeNoms(ids)} (${sourceName}).`);
      for (const id of ids) state.exiledThisWay.push(moveCardTo(g, id, "exile", "top").instanceId);
      return true;
    }
    case "chercherLeNomDessus": {
      const p = joueurCible(effect.target);
      if (!p) return true;
      const rang = p.zones.library.findIndex((id) => convient(c, id, effect.filtre));
      const vues = p.zones.library.slice(0, rang < 0 ? p.zones.library.length : rang + 1);
      for (const id of vues) addRevealed(g, g.cards[id]!, g.turnOrder);
      announceReveal(g, p.id, vues);
      log(g, null, `${p.name} révèle ${plural(vues.length, "carte")} du dessus de sa bibliothèque (${sourceName}).`);
      if (rang < 0) {
        shuffleLibrary(g, p);
        return true;
      }
      // La carte trouvée reste sur le dessus, le reste part au cimetière.
      for (const id of vues.slice(0, -1)) moveCardTo(g, id, "graveyard", "top");
      log(g, null, `${cardName(g, g.cards[vues.at(-1)!]!)} reste sur le dessus de la bibliothèque de ${p.name} (${sourceName}).`);
      return true;
    }
    case "contrerSiNomVu": {
      const sort = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (sort?.zone !== "stack") return true;
      const nom = nameOf(g, sort);
      const vu = !!nom && (g.turnOrder.some((p) => g.players[p]!.zones.graveyard.some((id) => nomsDeCarte(g, g.cards[id]).includes(nom))) || g.turnOrder.some((p) => g.players[p]!.zones.battlefield.some((id) => !g.cards[id]!.isToken && !g.cards[id]!.faceDown && stateOf(g, g.cards[id]!).name === nom)));
      if (vu) applyJetonsMarqueursEffect(c, { type: "counterTriggering" });
      return true;
    }
    case "piocherSiControle": {
      for (const p of whoOf("all")) if (p.zones.battlefield.some((id) => matchesPermanent(g, g.cards[id]!, resoudreTypes(g, effect.filtre, source, targets), p.id))) drawCards(g, p, effect.nombre);
      return true;
    }
    case "revelerAuHasard": {
      state.top = nouveauDessus([], "hand");
      for (const p of whoOf(effect.who)) {
        const ordre = [...p.zones.hand];
        g.rngState = shuffleInPlace(ordre, g.rngState);
        const vues = ordre.slice(0, Math.max(0, amountOf("X")));
        state.top.ids.push(...vues);
        for (const id of vues) addRevealed(g, g.cards[id]!, g.turnOrder);
        announceReveal(g, p.id, vues);
        log(g, null, `${p.name} révèle ${vues.length > 0 ? listeNoms(vues) : "aucune carte"} (${sourceName}).`);
      }
      return true;
    }
    case "chacunNomme": {
      const noms = nomsProposes(g, "tous");
      if (noms.length === 0) return true;
      // 101.4 : chacun choisit dans l'ordre APNAP, puis tous révèlent en même temps.
      const choix = whoOf("all").map((p) => ({ p, nom: askReplacementChoice(p.id, `${sourceName} : choisis un nom de carte`, noms.map((n) => ({ id: n, label: n })), nomConseille(c, noms, p.id)) }));
      for (const { p, nom } of choix) log(g, null, `${p.name} choisit le nom « ${nom} » (${sourceName}).`);
      const revelees = choix.flatMap(({ p, nom }) => {
        const id = p.zones.library[0];
        if (!id) return [];
        addRevealed(g, g.cards[id]!, g.turnOrder);
        announceReveal(g, p.id, [id]);
        log(g, null, `${p.name} révèle ${cardName(g, g.cards[id]!)} (${sourceName}).`);
        return [{ id, trouvee: g.cardData[g.cards[id]!.cardId]!.name.split(" // ").includes(nom) }];
      });
      for (const { id, trouvee } of revelees) moveCardTo(g, id, trouvee ? "hand" : "library", trouvee ? "top" : "bottom");
      return true;
    }
    case "compterDansBibliotheque": {
      const p = joueurCible(effect.target);
      if (!p) return true;
      // Un nombre supérieur à 0 (107.1) ; au-delà des cartes de la bibliothèque, le résultat serait le même.
      const max = Math.min(100, Math.max(1, p.zones.library.length));
      const n = Number(askReplacementChoice(caster.id, `${sourceName} : combien de cartes de ce nom ?`, Array.from({ length: max }, (_, i) => ({ id: String(i + 1), label: String(i + 1) })), "1"));
      for (const id of p.zones.library) addRevealed(g, g.cards[id]!, g.turnOrder);
      announceReveal(g, p.id, p.zones.library, g.turnOrder, `Bibliothèque de ${p.name}`);
      const trouvees = p.zones.library.filter((id) => convient(c, id, effect.filtre)).length;
      log(g, null, `${p.name} révèle sa bibliothèque : ${plural(trouvees, "carte")} de ce nom, ${caster.name} avait dit ${n} (${sourceName}).`);
      if (trouvees === n) state.dealt += dealDamage(g, sourceName, { kind: "player", id: p.id }, effect.blessures, c.damageFrom);
      return true;
    }
    case "devinerMain": {
      const p = joueurCible(effect.target);
      if (!p) return true;
      const dit = askReplacementChoice(p.id, `${sourceName} : ${caster.name} a-t-il une carte de ce nom en main ?`, [{ id: "oui", label: "Oui" }, { id: "non", label: "Non" }], "non") === "oui";
      log(g, null, `${p.name} dit que ${caster.name} ${dit ? "a" : "n'a pas"} une carte de ce nom en main (${sourceName}).`);
      const vrai = caster.zones.hand.some((id) => convient(c, id, effect.filtre));
      if (askReplacementChoice(caster.id, `${sourceName} : révéler ta main ?`, [{ id: "oui", label: "Révéler ma main" }, { id: "non", label: "Ne pas la révéler" }], vrai !== dit ? "oui" : "non", true) !== "oui") return true;
      revelerMain(caster);
      if (vrai !== dit) drawCards(g, caster, 1);
      return true;
    }
    case "revelerDeLaMain": {
      const ids = caster.zones.hand.filter((id) => convient(c, id, effect.filtre));
      const [id] = choisir(c, caster.id, `${sourceName} : révèle une carte de ta main`, ids, 1, { secret: true, conseil: (x) => mv(c, x) });
      state.top = nouveauDessus(id ? [id] : [], "hand");
      if (!id) return true;
      state.top.prises = [id];
      addRevealed(g, g.cards[id]!, g.turnOrder);
      announceReveal(g, caster.id, [id]);
      log(g, null, `${caster.name} révèle ${cardName(g, g.cards[id]!)} (${sourceName}).`);
      return true;
    }
    case "degatsParCarteEnMain": {
      const p = joueurCible(effect.target);
      const n = p?.zones.hand.filter((id) => convient(c, id, effect.filtre)).length ?? 0;
      if (p && n > 0) state.dealt += dealDamage(g, sourceName, { kind: "player", id: p.id }, effect.blessures * n, c.damageFrom);
      return true;
    }
    case "perteSiLance": {
      for (const p of whoOf("opponents")) {
        const lances = p.castHistory?.turn === g.turn.number ? p.castHistory.spells : [];
        const nomDuLance = (s: { cardId: string; typeLine: string }) => {
          const d = g.cards[s.cardId] && g.cardData[g.cards[s.cardId]!.cardId];
          return d && (d.faces?.find((f) => f.typeLine === s.typeLine)?.name ?? d.faces?.[0]?.name ?? d.name);
        };
        if (!lances.some((s) => nomDuLance(s) === effect.nom)) continue;
        changeLife(g, p.id, -effect.perte);
        log(g, null, `${p.name} perd ${effect.perte} points de vie (${sourceName}).`);
      }
      return true;
    }
    case "chercherMemesNoms": {
      const chez = whoOf(effect.chez)[0];
      if (!chez) return true;
      let modeles: CardInstance[];
      if (effect.pour === "exilees") modeles = (state.exiledThisWay ?? []).flatMap((id) => (g.cards[id] ? [g.cards[id]!] : []));
      else {
        const filtre = effect.pour;
        modeles = g.turnOrder.flatMap((p) => g.players[p]!.zones.battlefield).map((id) => g.cards[id]!).filter((x) => (effect.duJoueur === undefined || x.controllerId === joueurCible(effect.duJoueur)?.id) && matchesPermanent(g, x, filtre, caster.id));
        if (effect.choisis !== undefined) {
          const pris = choisir(c, caster.id, `${sourceName} : choisis un permanent`, modeles.map((x) => x.instanceId), effect.choisis, { conseil: (x) => mv(c, x) });
          modeles = modeles.filter((x) => pris.includes(x.instanceId));
        }
      }
      const tout = effect.to === "exile";
      const prises: CardInstanceId[] = [];
      const cartes = effect.zones.flatMap((z) => (z === "library" ? (fouillable(g, caster.id, chez.id) ?? []) : chez.zones[z]));
      for (const id of cartes) if (g.cards[id]!.zone !== "graveyard") addRevealed(g, g.cards[id]!, [caster.id]);
      const vus = new Set<string>();
      for (const x of modeles) {
        const noms = x.faceDown ? [] : x.zone === "battlefield" ? [stateOf(g, x).name ?? cardName(g, x)] : nomsDeCarte(g, x);
        // Toutes les cartes du même nom : une seule recherche par nom.
        if (noms.length === 0 || (tout && vus.has(noms[0]!))) continue;
        vus.add(noms[0]!);
        const libres = cartes.filter((id) => !prises.includes(id) && convient(c, id, effect.filtre) && g.cardData[g.cards[id]!.cardId]!.name.split(" // ").some((n) => noms.includes(n)));
        // 701.23b : dans une zone cachée, il peut ne pas trouver ; des exemplaires identiques ne se distinguent pas.
        const offertes = tout ? libres : libres.slice(0, 1);
        if (tout && offertes.length > 1 && askReplacementChoice(caster.id, `${sourceName} : exiler les ${offertes.length} cartes « ${noms[0]!} » ?`, [{ id: "toutes", label: "Toutes" }, { id: "choisir", label: "Choisir lesquelles" }], "toutes", true) === "toutes") {
          prises.push(...offertes);
          continue;
        }
        prises.push(...choisir(c, caster.id, `${sourceName} : ${tout ? "exiler" : "prendre"} (${noms[0]!})`, offertes, offertes.length, { min: 0, secret: true, conseil: () => 1 }));
      }
      state.exiledThisWay = [];
      for (const id of prises) {
        const x = moveCardTo(g, id, effect.to, "top", effect.to === "battlefield" ? { controllerId: effect.yours ? caster.id : chez.id, ...(effect.tapped ? { tapped: true } : {}) } : undefined);
        if (x.zone === "exile") state.exiledThisWay.push(x.instanceId);
      }
      log(g, null, prises.length > 0 ? `${caster.name} ${tout ? "exile" : "met sur le champ de bataille"} ${listeNoms(prises)} (${sourceName}).` : `${caster.name} ne trouve aucune carte de ces noms (${sourceName}).`);
      if (effect.zones.includes("library")) shuffleLibrary(g, chez);
      return true;
    }
    default:
      return false;
  }
}
