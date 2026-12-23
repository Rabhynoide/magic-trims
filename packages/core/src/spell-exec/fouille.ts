import type { Effect } from "../effects.js";
import type { LotFouille, ZoneFouille } from "../effects-types-effets-9.js";
import { addRevealed, announceReveal, cardName, emit, log, moveCardTo, plural, shuffleLibrary } from "../reducer.js";
import { askReplacementChoice } from "../replacement.js";
import { fouillable, searchHijacker } from "../statics.js";
import { nameOf } from "../triggers-conditions.js";
import type { CardInstanceId, PlayerState } from "../types.js";
import type { EffectContext } from "./context.js";
import { convient, nouveauDessus } from "./dessus.js";

type Fouille = Extract<Effect, { type: "topSearch" }>;

/** Recherche dans la bibliothèque (701.23) : brique commune `topSearch` / `topShuffle`, dont les suites sont celles de `dessus.ts`. */
export function applyFouilleEffect(c: EffectContext, effect: Effect): boolean {
  const { g, state, effects } = c;
  if (effect.type === "topShuffle") {
    const top = state.top;
    for (const pid of top?.fouillees ?? []) {
      const p = g.players[pid]!;
      // 701.24d : « shuffle and put that card on top » : les cartes trouvées sont mises de côté pendant le mélange.
      const aPart = effects.slice(state.current + 1).some((e) => e.type === "topTake" && e.hits) ? top!.hits.filter((id) => p.zones.library.includes(id)) : [];
      p.zones.library = p.zones.library.filter((id) => !aPart.includes(id));
      shuffleLibrary(g, p);
      p.zones.library = [...aPart, ...p.zones.library];
      log(g, null, `${p.name} mélange sa bibliothèque.`);
    }
    if (top) top.fouillees = [];
    return true;
  }
  if (effect.type === "noSearchTurn") {
    g.noSearchTurn = g.turn.number;
    log(g, null, "Les joueurs ne peuvent pas chercher dans les bibliothèques ce tour-ci.");
    return true;
  }
  if (effect.type !== "topSearch") return false;
  // Une bibliothèque fouillée par une recherche précédente et pas encore mélangée le reste (« Then shuffle » vaut pour toutes).
  const aMelanger = state.top?.fouillees ?? [];
  const top = (state.top = nouveauDessus([], "library"));
  top.zoneDe = {};
  top.fouillees = [];
  delete state.drawnRevealed;
  // 101.4 : dans l'ordre APNAP.
  for (const p of c.whoOf(effect.who)) chercher(c, effect, p);
  top.fait = top.fouillees.length > 0 || top.ids.length > 0;
  top.fouillees = [...new Set([...aMelanger, ...top.fouillees])];
  top.hits = [...top.ids];
  top.prises = [...top.ids];
  if (top.hits.length === 1) state.drawnRevealed = top.hits[0]!;
  return true;
}

function chercher(c: EffectContext, effect: Fouille, chercheur: PlayerState): void {
  const { g, sourceName, amountOf } = c;
  const top = c.state.top!;
  const chez = effect.chez !== undefined ? c.whoOf(effect.chez)[0] : chercheur;
  if (!chez) return;
  const biblio = chez.id === chercheur.id ? "ta bibliothèque" : `la bibliothèque de ${chez.name}`;
  if (effect.may && askReplacementChoice(chercheur.id, `${sourceName} : chercher dans ${biblio} ?`, [{ id: "oui", label: "Chercher" }, { id: "non", label: "Ne pas chercher" }], "oui") !== "oui") {
    log(g, null, `${chercheur.name} ne cherche pas (${sourceName}).`);
    return;
  }
  let zones: ZoneFouille[] = effect.zones;
  // « library and/or graveyard » : la seule zone dont le choix change quelque chose est la bibliothèque (elle est alors mélangée).
  if (effect.auChoix && zones.includes("library") && zones.length > 1) {
    const autres = zones.filter((z) => z !== "library").map((z) => (z === "hand" ? "ta main" : "ton cimetière")).join(" et ");
    if (askReplacementChoice(chercheur.id, `${sourceName} : chercher aussi dans ${biblio} (elle sera mélangée) ?`, [{ id: "oui", label: `Bibliothèque, ${autres}` }, { id: "non", label: `Seulement ${autres}` }], "oui") !== "oui") zones = zones.filter((z) => z !== "library");
  }
  const cartes: { id: CardInstanceId; zone: ZoneFouille }[] = [];
  let pirate: string | undefined;
  if (zones.includes("library")) {
    top.fouillees!.push(chez.id);
    const vues = fouillable(g, chercheur.id, chez.id);
    if (vues) {
      // Opposition Agent : un adversaire fait les choix du joueur qui cherche dans sa propre bibliothèque.
      if (chez.id === chercheur.id) {
        pirate = searchHijacker(g, chercheur.id);
        emit(g, { type: "searched", playerId: chercheur.id });
      }
      cartes.push(...vues.map((id) => ({ id, zone: "library" as const })));
    }
  }
  for (const z of ["graveyard", "hand"] as const) if (zones.includes(z)) cartes.push(...chez.zones[z].map((id) => ({ id, zone: z })));
  const choix = pirate ? g.players[pirate]! : chercheur;
  // 701.23a : celui qui cherche regarde toutes les cartes de la zone.
  for (const { id } of cartes) if (!g.cards[id]!.revealedTo.includes(choix.id)) addRevealed(g, g.cards[id]!, [choix.id]);

  const nom = (id: CardInstanceId) => cardName(g, g.cards[id]!);
  const noms = (id: CardInstanceId) => (nameOf(g, g.cards[id]!) ?? id).split(" // ");
  const mv = (id: CardInstanceId) => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
  const zoneDe = new Map(cartes.map((x) => [x.id, x.zone]));
  const prises: CardInstanceId[] = [];
  let budget = effect.totalMv !== undefined ? amountOf(effect.totalMv) : Infinity;

  const lot = (l: LotFouille): void => {
    const pool = cartes.map((x) => x.id).filter((id) => convient(c, id, l.filtre));
    const max = l.max === "any" ? pool.length : Math.max(0, amountOf(l.max, chercheur));
    let pris = 0;
    if (l.toutes) {
      // « all cards with the same name » : obligatoire dans une zone publique, au choix dans une zone cachée (701.23b).
      const publiques = pool.filter((id) => zoneDe.get(id) === "graveyard");
      prises.push(...publiques);
      pris = publiques.length;
    }
    while (pris < max) {
      const possibles = pool.filter((id) => !prises.includes(id) && mv(id) <= budget && (!effect.nomsDifferents || !prises.some((q) => noms(q).some((n) => noms(id).includes(n)))));
      if (possibles.length === 0) break;
      // Des exemplaires identiques dans la même zone cachée ne se distinguent pas : un seul est proposé.
      const vus = new Set<string>();
      const uniques = possibles.filter((id) => {
        const cle = `${zoneDe.get(id)}|${g.cards[id]!.cardId}|${nom(id)}`;
        return !vus.has(cle) && !!vus.add(cle);
      });
      const tri = uniques.sort((a, b) => mv(b) - mv(a) || (nom(a) < nom(b) ? -1 : 1));
      // 701.23d : une simple quantité de cartes doit être trouvée ; 701.23b : une carte décrite peut ne pas l'être.
      const obligatoire = !l.filtre && l.max !== "any";
      const tout = l.max === "any" && effect.totalMv === undefined && !effect.nomsDifferents && possibles.length > 1;
      const rep = askReplacementChoice(
        choix.id,
        `${sourceName} : quelle carte prendre${zones.includes("library") ? ` dans ${choix.id === chercheur.id ? biblio : `la bibliothèque de ${chez!.name}`}` : ""}${max > 1 ? ` (${pris} choisie${pris > 1 ? "s" : ""}${l.max === "any" ? "" : ` sur ${max}`})` : ""} ?`,
        [
          ...(tout ? [{ id: "toutes", label: `Toutes (${possibles.length})` }] : []),
          ...tri.map((id) => ({ id, cardId: id, label: `${nom(id)}${zoneDe.get(id) === "graveyard" ? " (cimetière)" : zoneDe.get(id) === "hand" ? " (main)" : ""}` })),
          ...(obligatoire ? [] : [{ id: "stop", label: pris > 0 ? "Terminé" : "Aucune" }]),
        ],
        tout ? "toutes" : tri[0]!,
        true,
      );
      if (rep === "stop") break;
      if (rep === "toutes") {
        prises.push(...possibles);
        break;
      }
      prises.push(rep);
      budget -= mv(rep);
      pris++;
    }
  };
  for (const l of effect.lots) lot(l);

  // Opposition Agent : « they exile each card they find ».
  const siennes = pirate ? prises.filter((id) => zoneDe.get(id) === "library") : [];
  for (const id of siennes) {
    const x = moveCardTo(g, id, "exile", "top");
    addRevealed(g, x, g.turnOrder);
    x.castPermission = { free: false, turn: g.turn.number, lasting: true, ignoreTiming: false, lands: true, anyColor: true, caster: choix.id, reason: "Opposition Agent" };
    log(g, null, `${choix.name} contrôle ${chercheur.name} pendant sa recherche : ${cardName(g, x)} est exilée, ${choix.name} peut la jouer en dépensant du mana comme s'il était de n'importe quelle couleur.`);
  }
  const trouvees = prises.filter((id) => !siennes.includes(id));
  top.ids.push(...trouvees);
  for (const id of trouvees) if (zoneDe.get(id) !== "library") top.zoneDe![id] = zoneDe.get(id)!;
  if (effect.reveal && trouvees.length > 0) {
    for (const id of trouvees) addRevealed(g, g.cards[id]!, g.turnOrder);
    announceReveal(g, choix.id, trouvees);
    log(g, null, `${chercheur.name} révèle ${trouvees.map(nom).join(", ")} (${sourceName}).`);
  } else if (siennes.length === 0) log(g, null, trouvees.length > 0 ? `${chercheur.name} trouve ${plural(trouvees.length, "carte")} (${sourceName}).` : `${chercheur.name} ne trouve aucune carte (${sourceName}).`);
}
