import type { Effect } from "../effects.js";
import type { Duration } from "../effects-types-condition.js";
import { addContinuousEffect, ligneHorsChamp } from "../layers.js";
import { askReplacementChoice } from "../replacement.js";
import { cardName, log } from "../reducer.js";
import { creatureTypesInGame } from "../reducer-effets.js";
import { mostCommonCreatureType, typeLineHasCreatureType, typesDeCreature } from "../statics.js";
import type { CardInstance, ContinuousEffect, GameState, PlayerId } from "../types.js";
import type { EffectContext } from "./context.js";

const TERRAINS_DE_BASE = [
  { id: "Plains", label: "Plaine" },
  { id: "Island", label: "Île" },
  { id: "Swamp", label: "Marais" },
  { id: "Mountain", label: "Montagne" },
  { id: "Forest", label: "Forêt" },
];

/** Le type conseillé : celui où l'écart entre ses créatures et celles des adversaires est le plus favorable (`contre` : le plus défavorable aux adversaires). */
function typeConseille(g: GameState, moi: PlayerId, types: string[], contre: boolean): string {
  const compte = new Map<string, number>();
  for (const p of Object.values(g.players)) {
    for (const id of p.zones.battlefield) {
      for (const t of typesDeCreature(g, g.cards[id]!)) compte.set(t, (compte.get(t) ?? 0) + (p.id === moi ? 1 : -1));
    }
  }
  const classes = types.filter((t) => compte.has(t)).sort((a, b) => (compte.get(b)! - compte.get(a)!) * (contre ? -1 : 1));
  const courant = mostCommonCreatureType(g, moi);
  return classes[0] ?? (types.includes(courant) ? courant : types[0]!);
}

/** Patriarch's Bidding : le type le plus présent parmi les cartes de créature du cimetière du joueur (conseil par défaut), s'il y en a un. */
function typeConseilleCimetiere(g: GameState, moi: PlayerId, types: string[]): string | undefined {
  const compte = (t: string) => g.players[moi]!.zones.graveyard.filter((id) => {
    const d = g.cardData[g.cards[id]!.cardId];
    return typeLineHasCreatureType(ligneHorsChamp(g, g.cards[id]!), d?.faces?.[0]?.oracleText ?? d?.oracleText ?? "", t);
  }).length;
  const [mieux] = types.map((t) => ({ t, n: compte(t) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  return mieux?.t;
}

type ObjetTouche = { target?: number; each?: boolean; filter?: Extract<Effect, { type: "changerTypes" }>["filter"]; player?: number; sur?: string };

/** Les permanents touchés, fixés à la résolution (611.2c). */
export function permanentsTouches(c: EffectContext, e: ObjetTouche): CardInstance[] {
  const { g, source, ability, targets, card, player, allMatching } = c;
  const src = ability ? g.cards[ability.sourceId] : source;
  let list: (CardInstance | undefined)[];
  if (e.target !== undefined) list = e.each ? targets.slice(e.target).map((_, i) => card(e.target! + i)) : [card(e.target)];
  else if (e.sur === "source") list = [src];
  else if (e.sur === "hote") {
    const id = src?.zone === "battlefield" ? src.attachedTo : src?.lastKnown?.attachedTo;
    list = [id ? g.cards[id] : undefined];
  } else if (e.sur === "event") {
    // Loki, God of Lies : « a spell that targets only a single creature, gain control of that creature » : la cible du sort.
    const id = ability?.eventCibleId ?? ability?.eventCardId;
    list = [id ? g.cards[id] : undefined];
  }
  else {
    const joueur = e.player !== undefined ? player(e.player) : undefined;
    list = e.player !== undefined && !joueur ? [] : allMatching(e.filter!).filter((x) => !joueur || x.controllerId === joueur.id);
  }
  // Wickerwing Effigy : « Whenever you cast a creature spell …, it becomes … » : l'effet suit le sort devenu permanent (400.7a).
  return list.filter((x): x is CardInstance => !!x && (x.zone === "battlefield" || (e.sur === "event" && x.zone === "stack")));
}

/** Types de créature et de terrain choisis, gagnés ou perdus (couche 4). Retourne faux si l'effet n'est pas de cette famille. */
export function applyTypesCreatureEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, caster, ability, sourceName } = c;
  const objets = (e: ObjetTouche) => permanentsTouches(c, e);
  const dureeDe = (d: Duration | undefined): ContinuousEffect["duration"] =>
    d === "forever" ? { type: "forever" } : d === "untilYourNextTurn" ? { type: "untilTurnOf", playerId: caster.id } : { type: "endOfTurn" };
  const jusqua = (d: Duration | undefined) => (d === "forever" ? "" : d ? ` jusqu'au prochain tour de ${caster.name}` : " jusqu'à la fin du tour");
  const noms = (list: CardInstance[]) => list.map((x) => cardName(g, x)).join(", ");
  switch (effect.type) {
    case "choixType": {
      if (effect.chacun) {
        // 101.4 : dans l'ordre du tour, chaque joueur connaît les choix déjà faits.
        const types = creatureTypesInGame(g);
        if (types.length === 0) return true;
        const choisis: string[] = [];
        for (const p of c.whoOf("all")) {
          const t = askReplacementChoice(p.id, `${sourceName} : choisis un type de créature`, types.map((id) => ({ id, label: id })), typeConseilleCimetiere(g, p.id, types) ?? typeConseille(g, p.id, types, false));
          choisis.push(t);
          log(g, null, `${p.name} choisit le type ${t} (${sourceName}).`);
        }
        source.chosenTypes = choisis;
        return true;
      }
      // Le type d'un sort qui commence par « Choose a creature type. » a été choisi en le lançant (écart connu : 608.2d).
      if (!ability && source.chosenType && !effect.terrain) return true;
      const options = effect.terrain ? TERRAINS_DE_BASE : creatureTypesInGame(g).filter((t) => t !== effect.sauf).map((t) => ({ id: t, label: t }));
      if (options.length === 0) return true;
      const conseil = effect.terrain ? options[0]!.id : typeConseille(g, caster.id, options.map((o) => o.id), !!effect.contre);
      const choisi = askReplacementChoice(caster.id, `${sourceName} : choisis un type de ${effect.terrain ? "terrain de base" : "créature"}`, options, conseil);
      source.chosenType = choisi;
      log(g, null, `${caster.name} choisit le type ${options.find((o) => o.id === choisi)?.label ?? choisi} (${sourceName}).`);
      return true;
    }
    case "changerTypes": {
      const list = objets(effect).filter((x) => !x.faceDown || effect.mode !== "aucun");
      const choisi = effect.mode === "choisi" ? source.chosenType : undefined;
      if (list.length === 0 || (effect.mode === "choisi" && !choisi)) return true;
      addContinuousEffect(g, {
        layer: 4,
        duration: dureeDe(effect.duration),
        affected: list.map((x) => x.instanceId),
        mod: { kind: "addSubtypes", subtypes: choisi ? [choisi] : [], ...(effect.mode === "tous" ? { allCreatureTypes: true } : effect.enPlus ? {} : { replaceCreatureTypes: true }) },
      });
      const s = list.length > 1;
      log(g, null, effect.mode === "choisi" ? `${noms(list)} ${s ? "deviennent" : "devient"} du type ${choisi}${effect.enPlus ? " en plus de ses autres types" : ""}${jusqua(effect.duration)}.` : `${noms(list)} ${effect.mode === "tous" ? (s ? "gagnent" : "gagne") : s ? "perdent" : "perd"} tous les types de créature${jusqua(effect.duration)}.`);
      return true;
    }
    case "changerTerrain": {
      const list = objets(effect);
      const choisi = source.chosenType;
      if (list.length === 0 || !choisi) return true;
      addContinuousEffect(g, { layer: 4, duration: dureeDe(effect.duration), affected: list.map((x) => x.instanceId), mod: { kind: "typesTerrain", types: [choisi], ...(effect.enPlus ? { enPlus: true } : {}) } });
      log(g, null, `${noms(list)} ${list.length > 1 ? "deviennent" : "devient"} ${TERRAINS_DE_BASE.find((t) => t.id === choisi)?.label ?? choisi}${effect.enPlus ? " en plus de ses autres types" : ""}${jusqua(effect.duration)}.`);
      return true;
    }
    default:
      return false;
  }
}
