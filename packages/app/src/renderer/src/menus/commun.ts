import { type GameView } from "@magic-trims/core";
import { libelleEnsemble, stateFromView, counterLabel, crewCost, crewPower, engageablesMaitriseEau, graveyardLabel, manaGenerique, permanentLabel, type ActivationCost, type ManaType, type AdditionalCost, type PermanentFilter, type TargetSpec } from "@magic-trims/core";
import { creaturePT } from "../cards";
import { session } from "../session";
import { ui } from "../ui-store";

/** Types de carte à défausser pour un coût (Fauna Shaman), en français. */
export const DISCARD_TYPES_FR: Record<string, string> = { creature: "créature", land: "terrain", artifact: "artefact", enchantment: "enchantement", instant: "éphémère", sorcery: "rituel", planeswalker: "planeswalker" };

export const act = session.act.bind(session);

export const CARD_TYPE_FR: Record<string, string> = { artifact: "Artefact", creature: "Créature", enchantment: "Enchantement", instant: "Éphémère", sorcery: "Rituel", battle: "Bataille", kindred: "Tribal", land: "Terrain", planeswalker: "Planeswalker" };

/**
 * Équipage : demande les créatures à engager, une par une, jusqu'à une force
 * totale d'au moins `needed`. `null` si le joueur annule.
 */
export async function chooseCrew(view: GameView, sourceName: string, sourceId: string, printed: number): Promise<string[] | null> {
  const chosen: string[] = [];
  // Kotori (« Vehicles you control have crew 2 ») : le coût d'équipage peut être plus bas que celui imprimé.
  const state = stateFromView(view);
  const vehicle = state.cards[sourceId];
  const needed = vehicle ? crewCost(state, vehicle, printed) : printed;
  let power = 0;
  const all = Object.values(view.players).flatMap((p) => p.zones.battlefield);
  while (power < needed) {
    const filter: PermanentFilter = { types: ["creature"], notTypes: [], controller: "you", state: "untapped" };
    const picked = await ui.chooseTargets(sourceName, sourceId, [{ label: `créature pour piloter (force ${power}/${needed})`, permanent: filter, choice: true }]);
    const id = picked?.[0]?.id;
    if (!id) return null;
    if (chosen.includes(id)) continue;
    const card = all.find((c) => c.instanceId === id);
    chosen.push(id);
    const instance = state.cards[id];
    power += card ? (instance ? crewPower(state, instance, creaturePT(view, card)?.power ?? 0) : Math.max(0, creaturePT(view, card)?.power ?? 0)) : 0;
  }
  return chosen;
}

/** Demande le permanent à sacrifier pour un coût. `null` si le joueur annule. */
export async function chooseSacrifice(sourceName: string, sourceId: string, filter: PermanentFilter, verb = "sacrifier"): Promise<string | null> {
  const chosen = await ui.chooseTargets(sourceName, sourceId, [{ label: `${permanentLabel(filter)} à ${verb}`, permanent: filter, choice: true }]);
  return chosen?.[0]?.id ?? null;
}

export const COLOR_CHOICES: ManaType[] = ["W", "U", "B", "R", "G"];

const COULEUR_CARTES: Record<string, string> = { W: "blanches", U: "bleues", B: "noires", R: "rouges", G: "vertes" };

/** Un coût supplémentaire de sort, en français. */
export function extraCostLabel(cost: AdditionalCost): string {
  const n = (k: number, one: string, many: string) => (k > 1 ? `${k} ${many}` : `un(e) ${one}`);
  switch (cost.kind) {
    case "exileGraveyard":
      return `Exiler ${cost.count === "X" ? "X cartes" : n(cost.count, "carte", "cartes")} de ton cimetière`;
    case "discard":
      return `Défausser ${cost.count === "X" ? "X cartes" : cost.count > 1 ? `${cost.count} cartes` : "une carte"}${cost.random ? " au hasard" : ""}`;
    case "bounce":
      return `Renvoyer en main ${cost.count === "X" ? "X ×" : "un(e)"} ${permanentLabel(cost.filter).replace(/ que tu contrôles$/, "")}`;
    case "sacrificeMany":
      return `Sacrifier ${cost.count === "any" ? "autant que tu veux de" : cost.count === "X" ? "X ×" : cost.count > 1 ? `${cost.count} ×` : "un(e)"} ${permanentLabel(cost.filter).replace(/ que tu contrôles$/, "")}`;
    case "tapMany":
      return `Engager ${cost.count === "any" ? "autant que tu veux de" : cost.count > 1 ? `${cost.count} ×` : "un(e)"} ${permanentLabel(cost.filter).replace(/ que tu contrôles$/, "").replace(/ dégagé\(e\)$/, "")}`;
    case "exileHand":
      return `Exiler autant que tu veux de cartes${cost.color ? ` ${COULEUR_CARTES[cost.color]}` : ""} de ta main`;
    case "payLife":
      return `Payer ${cost.amount} PV`;
    case "reveal":
      return `Révéler une carte ${cost.incolore ? "de créature incolore" : cost.subtype} de ta main`;
    case "beholdExile":
      return `Exiler un(e) ${cost.subtype} (permanent que tu contrôles ou carte de ta main)`;
    case "behold":
      return `Choisir ou révéler un(e) ${cost.subtype} (permanent que tu contrôles ou carte de ta main)`;
    case "blight":
      return `Mettre ${cost.count === "X" ? "X marqueurs" : cost.count > 1 ? `${cost.count} marqueurs` : "un marqueur"} -1/-1 sur une créature que tu contrôles`;
    case "exilePermanent":
      return `Exiler un(e) ${permanentLabel(cost.filter).replace(/ que tu contrôles$/, "")}`;
    case "choice":
      return cost.options.map(extraCostLabel).join(" ou ");
    case "collectEvidence":
      if (cost.count === "targetsMv") return "Rassembler des preuves X (X = la valeur de mana totale des cibles ; exiler de ton cimetière des cartes de valeur de mana totale X ou plus)";
      return `Rassembler des preuves ${cost.count} (exiler de ton cimetière des cartes de valeur de mana totale ${cost.count} ou plus)`;
    case "tapPower":
      return `Collaboration ${cost.power} (engager des créatures dégagées de force totale ${cost.power} ou plus)`;
    case "payMana":
      return cost.waterbend ? `Maîtrise de l'eau ${cost.mana} (chaque artefact ou créature engagé paie {1})` : `Payer ${cost.mana}`;
  }
}

/** Ce qu'il faut choisir pour payer un coût supplémentaire (rien pour les PV ou une défausse au hasard). */
export function extraCostSpec(cost: AdditionalCost): TargetSpec | null {
  switch (cost.kind) {
    case "exileGraveyard":
      return { label: "carte de ton cimetière à exiler", graveyard: { types: cost.types ?? [], whose: "you", ...(cost.color ? { colors: [cost.color] } : {}) }, choice: true };
    case "exileHand":
      return { label: `cartes${cost.color ? ` ${COULEUR_CARTES[cost.color]}` : ""} de ta main à exiler${cost.less ? ` ({${cost.less}} de moins par carte)` : ""}`, hand: true, choice: true };
    case "discard":
      return cost.random ? null : { label: "carte de ta main à défausser", hand: true, choice: true };
    case "reveal":
      return { label: `carte ${cost.incolore ? "de créature incolore" : cost.subtype} de ta main à révéler`, hand: true, choice: true };
    case "beholdExile":
      return { label: `${cost.subtype} à exiler (permanent que tu contrôles ou carte de ta main)`, hand: true, permanent: { types: [], notTypes: [], subtype: cost.subtype, controller: "you" }, choice: true };
    case "bounce":
    case "sacrificeMany":
    case "tapMany":
    case "exilePermanent":
      return { label: `${permanentLabel(cost.filter)}${"less" in cost && cost.less ? ` ({${cost.less}} de moins chacun)` : ""}`, permanent: cost.filter, choice: true };
    case "behold":
      return { label: `${cost.subtype} (permanent que tu contrôles ou carte de ta main)`, hand: true, permanent: { types: [], notTypes: [], subtype: cost.subtype, controller: "you" }, choice: true };
    case "blight":
      return { label: "créature à qui mettre les marqueurs -1/-1", permanent: { types: ["creature"], notTypes: [], controller: "you" }, choice: true };
    case "collectEvidence":
      return { label: `cartes de ton cimetière à exiler (valeur de mana totale ${cost.count === "targetsMv" ? "des cibles" : cost.count} ou plus)`, graveyard: { types: [], whose: "you" }, choice: true };
    case "tapPower":
      return { label: `créatures dégagées à engager (force totale ${cost.power} ou plus)`, permanent: { types: ["creature"], notTypes: [], controller: "you", state: "untapped" }, choice: true };
    case "choice":
      return null;
    case "payLife":
    case "payMana":
      return null;
  }
}

/** Le mana du coût hors de sa partie « maîtrise de l'eau » (« {2}, Waterbend {3} » : reste {2}). */
function manaSansMaitriseEau(mana: string, eau: string): string {
  return mana.endsWith(eau) ? mana.slice(0, mana.length - eau.length) : mana === eau ? "" : mana;
}

/** Maîtrise de l'eau (701.67a) : les artefacts et créatures dégagés à engager, chacun à la place d'un mana générique de ce coût ; `null` si le joueur annule. */
export async function chooseMaitriseEau(view: GameView, name: string, id: string, cost: string, x: number | undefined, exclude?: string): Promise<string[] | null> {
  const max = Math.min(manaGenerique(cost, x), engageablesMaitriseEau(stateFromView(view), view.viewerId, exclude).length);
  return ui.chooseCards(name, id, { label: `artefact ou créature à engager (maîtrise de l'eau ${cost}, {1} chacun, facultatif)`, permanent: { types: ["artifact", "creature"], notTypes: [], controller: "you", state: "untapped" }, choice: true, allowSource: !exclude }, 0, max);
}

/** Le coût d'une capacité en français : « {2}{B}, engager, 1 PV, sacrifier ». */
export function costLabel(cost: ActivationCost): string {
  const parts = [
    cost.loyalty !== undefined ? `${cost.loyalty > 0 ? "+" : cost.loyalty < 0 ? "−" : ""}${Math.abs(cost.loyalty)} loyauté` : "",
    cost.waterbend ? [manaSansMaitriseEau(cost.mana, cost.waterbend), `maîtrise de l'eau ${cost.waterbend}`].filter(Boolean).join(", ") : cost.mana,
    cost.tap ? "engager" : "",
    cost.life > 0 ? `${cost.life} PV` : "",
    cost.lifeX ? "X PV" : "",
    cost.lifeHalf ? `la moitié de tes PV, arrondie ${cost.lifeHalf === "up" ? "au supérieur" : "à l'inférieur"}` : "",
    cost.returnSelf ? "la renvoyer en main" : "",
    cost.revealCards ? `révéler X cartes de ta main (${permanentLabel(cost.revealCards.filter)})` : "",
    cost.sacrificeSelf ? "la sacrifier" : "",
    cost.exileSelf ? (cost.fromGraveyard ? "l'exiler du cimetière" : "l'exiler") : "",
    cost.donneur?.sacrifie ? "sacrifier l'Équipement" : "",
    cost.donneur?.detache ? "détacher l'Équipement" : "",
    cost.donneur?.exile ? "exiler l'Équipement" : "",
    cost.donneur?.engage ? "engager l'Équipement" : "",
    cost.donneur?.marqueurs ? `retirer tous les marqueurs ${counterLabel(cost.donneur.marqueurs)} de l'Équipement` : "",
    cost.discardSelf ? "la défausser" : "",
    cost.revealSelf ? "la révéler de ta main" : "",
    cost.sacrifice ? `${cost.sacrificeReturn ? "renvoyer en main" : cost.sacrificeExile ? "exiler" : "sacrifier"} ${cost.sacrificeAny ? "un ou plusieurs" : cost.sacrificeX ? "X ×" : (cost.sacrificeCount ?? 1) > 1 ? `${cost.sacrificeCount} ×` : "un(e)"} ${permanentLabel(cost.sacrifice).replace(/ que tu contrôles$/, "")}${cost.sacrificeEnsemble ? ` (${libelleEnsemble(cost.sacrificeEnsemble)})` : ""}` : "",
    cost.exileToGraveyard ? "mettre une carte d'un adversaire en exil dans son cimetière" : "",
    cost.lieeAuCimetiere ? "mettre une carte exilée avec cette source dans son cimetière" : "",
    cost.exileFromGraveyard ? `${cost.exileFromGraveyard.sousBibliotheque ? "mettre sous ta bibliothèque" : "exiler"} ${cost.exileFromGraveyard.countX ? "X" : cost.exileFromGraveyard.count} × ${graveyardLabel(cost.exileFromGraveyard.filter)}` : "",
    cost.crew !== undefined ? `engager des créatures de force totale ${cost.crew}` : "",
    cost.blight ? `mettre ${cost.blight > 1 ? `${cost.blight} marqueurs` : "un marqueur"} -1/-1 sur une créature que tu contrôles` : "",
    cost.evidence ? `rassembler des preuves ${cost.evidence}` : "",
    cost.discardX ? "défausser X cartes" : "",
    cost.discardHand ? "défausser sa main" : "",
    cost.exileTopLibrary ? (cost.exileTopLibrary > 1 ? `exiler les ${cost.exileTopLibrary} cartes du dessus de ta bibliothèque` : "exiler la carte du dessus de ta bibliothèque") : "",
    cost.exileTopGraveyard ? `exiler la carte${cost.exileTopGraveyard.type ? " de créature" : ""} du dessus de ton cimetière` : "",
    cost.mill ? (cost.mill > 1 ? `meuler ${cost.mill} cartes` : "meuler une carte") : "",
    cost.discardToExile ? (cost.discardCards! > 1 ? `exiler ${cost.discardCards} cartes de ta main` : "exiler une carte de ta main") : cost.discardToTop ? "mettre une carte de ta main sur ta bibliothèque" : cost.discardCards && cost.discardRandom ? `défausser ${cost.discardCards > 1 ? `${cost.discardCards} cartes` : "une carte"} au hasard` : cost.discardCards ? (cost.discardCards > 1 ? `défausser ${cost.discardCards} cartes` : `défausser une carte${cost.discardSubtype ? ` ${cost.discardSubtype}` : cost.discardType ? ` ${DISCARD_TYPES_FR[cost.discardType] ?? cost.discardType}` : cost.discardSameName ? " du même nom" : ""}`) : "",
    cost.removeCountersAmong ? `retirer ${cost.removeCountersAmong.countX ? "X marqueurs" : cost.removeCountersAmong.count > 1 ? `${cost.removeCountersAmong.count} marqueurs` : "un marqueur"}${cost.removeCountersAmong.kind ? ` ${counterLabel(cost.removeCountersAmong.kind)}` : ""}${cost.removeCountersAmong.soi ? "" : ` de ${cost.removeCountersAmong.other ? "tes autres" : "tes"} ${permanentLabel(cost.removeCountersAmong.filter).replace(/ que tu contrôles$/, "")}`}` : "",
    cost.tapOthers ? `${cost.tapOthers.untap ? "dégager" : "engager"} ${cost.tapOthers.countX ? "X" : cost.tapOthers.count} × ${cost.tapOthers.another ? "autre " : ""}${permanentLabel(cost.tapOthers.filter).replace(/ que tu contrôles$/, "").replace(/ (?:dégagé|engagé)\(e\)$/, "")}` : "",
  ].filter(Boolean);
  return parts.join(", ") || "gratuit";
}

/** Le cadeau promis (702.174d-i), en français. */
export function giftLabel(kind: string): string {
  const k = kind.trim().toLowerCase();
  return k === "a card" ? "une carte" : k === "a tapped fish" ? "un Poisson engagé" : k === "a food" ? "un jeton Nourriture" : k === "a treasure" ? "un Trésor" : k === "an extra turn" ? "un tour supplémentaire" : k === "an octopus" ? "un Poulpe 8/8" : kind;
}
