/**
 * Effets visibles sur un permanent (affichage) : ce qui modifie la carte en ce moment, avec la source et la durée.
 * Effets temporaires (sorts et capacités résolus : « gains flying until end of turn », « +2/+2 until end of turn »)
 * et mots-clés conférés par un effet statique d'un autre permanent. Lecture seule : rien ici ne change la partie.
 */
import { interditObjetFr } from "./interdits-objet.js";
import { restrictionsDeGroupe } from "./combat.js";
import { restrictionFr } from "./restrictions-combat.js";
import { characteristics } from "./layers.js";
import { ATTACKS_THAT_PLAYER, BLOCKS_EACH_ATTACKER, CAN_BLOCK_ANY, extraBlocksOf, CANT_BE_BLOCKED_EXCEPT_TYPE_PREFIX, CANT_ATTACK_ONLY_PLAYER, CANT_ATTACK_PLAYER, CANT_BE_BLOCKED, CANT_ATTACK, CANT_BLOCK, CANT_BLOCK_PREFIX, CANT_BLOCK_THIS, DETAINED, GOADED_BY, OPPONENT_UNTARGETABLE } from "./text.js";
import type { CardInstance, ContinuousEffect, EffectDuration, GameState, TantQue } from "./types.js";

/** Un effet affiché sur une carte. */
export interface CardEffectInfo {
  /** `true` : effet de sort ou de capacité résolu, qui prend fin ; `false` : effet statique d'un autre permanent (ou définitif). */
  temporary: boolean;
  /** Sorte d'effet, pour l'icône : mot-clé gagné ou perdu, bonus de force et d'endurance, capacité, type, autre. */
  kind: "gain" | "lose" | "pt" | "ability" | "type" | "other";
  /** Mot-clé gagné (nom anglais), quand l'effet en est un : les vignettes le montrent en icône. */
  keyword?: string;
  /** Court texte du badge sur la carte (« Vol », « +2/+2 »). */
  badge: string;
  /** Phrase de la liste au survol (« Gagne vol »). */
  label: string;
  /** Nom du permanent ou du sort à l'origine, quand il est connu. */
  source?: string;
  /** Durée en français (« jusqu'à la fin du tour »). */
  duration: string;
}

const KEYWORDS_FR: Record<string, string> = {
  flying: "Vol",
  haste: "Célérité",
  trample: "Piétinement",
  lifelink: "Lien de vie",
  deathtouch: "Contact mortel",
  vigilance: "Vigilance",
  menace: "Menace",
  reach: "Portée",
  hexproof: "Défense talismanique",
  indestructible: "Indestructible",
  "first strike": "Initiative",
  "double strike": "Double initiative",
  flash: "Flash",
  defender: "Défenseur",
  shroud: "Linceul",
  infect: "Infection",
  wither: "Flétrissement",
  fear: "Peur",
  intimidate: "Intimidation",
  skulk: "Furtivité",
  ward: "Garde",
  persist: "Persistance",
  undying: "Éternel",
  prowess: "Prouesse",
  [CANT_BE_BLOCKED]: "Ne peut pas être bloquée",
  [CANT_ATTACK]: "Ne peut pas attaquer",
  [CAN_BLOCK_ANY]: "Bloque autant de créatures que voulu",
  [BLOCKS_EACH_ATTACKER]: "Bloque chaque attaquant si possible",
  [CANT_BLOCK]: "Ne peut pas bloquer",
  [CANT_BLOCK_THIS]: "Ne peut pas bloquer cette créature",
  [DETAINED]: "Détenue",
};

/** Libellé français d'un mot-clé, y compris les mots-clés internes (« can't block #… »). */
function keywordLabelFr(keyword: string): string {
  const k = keyword.toLowerCase();
  if (KEYWORDS_FR[k]) return KEYWORDS_FR[k]!;
  const plus = extraBlocksOf(k);
  if (plus > 0) return `Bloque ${plus} créature${plus > 1 ? "s" : ""} de plus`;
  const restriction = restrictionFr(k);
  if (restriction) return restriction;
  const interdit = interditObjetFr(k);
  if (interdit) return interdit;
  if (k.startsWith(GOADED_BY)) return "Provoquée";
  if (k.startsWith(ATTACKS_THAT_PLAYER)) return "Attaque un joueur désigné à chaque combat";
  if (k.startsWith(CANT_ATTACK_ONLY_PLAYER)) return "Ne peut pas attaquer un certain joueur (le contrôleur de l'Aura ou son propriétaire)";
  if (k.startsWith(CANT_ATTACK_PLAYER)) return "Ne peut pas attaquer le contrôleur de l'Aura ni ses planeswalkers";
  if (k.startsWith(OPPONENT_UNTARGETABLE)) return "Ne peut pas être ciblée par ses adversaires";
  if (k.startsWith(CANT_BLOCK_PREFIX)) return "Ne peut pas bloquer une créature précise";
  if (k.startsWith(CANT_BE_BLOCKED_EXCEPT_TYPE_PREFIX)) return `Imblocable sauf par ${k.slice(CANT_BE_BLOCKED_EXCEPT_TYPE_PREFIX.length)}`;
  const protection = /^protection from (.+)$/.exec(k);
  if (protection) return `Protection contre ${protection[1]}`;
  if (k === "hexproof from each of its colors") return "Défense talismanique contre chacune de ses couleurs";
  const hexproof = /^hexproof from (.+)$/.exec(k);
  if (hexproof) return `Défense talismanique contre ${hexproof[1]}`;
  return k.charAt(0).toUpperCase() + k.slice(1);
}

const sign = (n: number) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);

/** « tant que Seasinger reste engagé(e) » : une durée « for as long as … » en français (journal et infobulle). */
export function dureeTantQueFr(d: { conditions: TantQue[] }, joueur: string, source: string): string {
  const une = (c: TantQue): string => {
    if (typeof c === "object") return `qu'il porte un marqueur ${c.marqueur}`;
    switch (c) {
      case "control":
        return `que ${joueur} contrôle ${source}`;
      case "battlefield":
        return `que ${source} reste sur le champ de bataille`;
      case "tapped":
        return `que ${source} reste engagé(e)`;
      case "pasLancee":
        return `que ${source} n'est pas lancé(e) depuis l'exil`;
      case "engagee":
        return "qu'il reste engagé";
      case "enchantee":
        return "que la créature est enchantée";
      case "forceMax":
        return `que sa force ne dépasse pas celle de ${source}`;
      case "monarque":
        return "que ce joueur est le monarque";
    }
  };
  return `tant ${d.conditions.map(une).join(" et ")}`;
}

function durationLabel(g: GameState, d: EffectDuration, sourceName?: string): string {
  switch (d.type) {
    case "endOfTurn":
      return "jusqu'à la fin du tour";
    case "endOfCombat":
      return "jusqu'à la fin du combat";
    case "untilTurnOf":
      return `jusqu'au début du prochain tour de ${g.players[d.playerId]?.name ?? "ce joueur"}`;
    case "finDuTourDe":
      return `jusqu'à la fin du prochain tour de ${g.players[d.playerId]?.name ?? "ce joueur"}`;
    case "entretienDe":
      return `jusqu'au prochain entretien de ${g.players[d.playerId]?.name ?? "ce joueur"}`;
    case "source":
      return `tant que ${sourceName ?? "la source"} reste attachée`;
    case "sourceOnBattlefield":
      return `tant que ${sourceName ?? "la source"} reste sur le champ de bataille`;
    case "sourceControlled":
      return `tant que ${g.players[d.playerId]?.name ?? "ce joueur"} contrôle ${sourceName ?? "la source"}`;
    case "marqueur":
      return `tant qu'il porte un marqueur ${d.counter}`;
    case "tantQue":
      return dureeTantQueFr(d, g.players[d.joueur]?.name ?? "ce joueur", sourceName ?? "la source");
    default:
      return "sans limite de durée";
  }
}

function fromContinuous(g: GameState, e: ContinuousEffect): CardEffectInfo[] {
  const sourceName = e.sourceName ?? (e.sourceId ? g.cardData[g.cards[e.sourceId]?.cardId ?? ""]?.name : undefined);
  const duration = durationLabel(g, e.duration, sourceName);
  const base = { temporary: e.duration.type !== "forever", duration, ...(sourceName ? { source: sourceName } : {}) };
  switch (e.mod.kind) {
    case "keywords":
      return e.mod.keywords.map((k) => ({ ...base, kind: "gain" as const, keyword: k, badge: keywordLabelFr(k), label: `Gagne : ${keywordLabelFr(k)}` }));
    case "loseKeywords":
      return e.mod.keywords.map((k) => ({ ...base, kind: "lose" as const, badge: `✕ ${keywordLabelFr(k)}`, label: `Perd : ${keywordLabelFr(k)}` }));
    case "ability":
      return [{ ...base, kind: "ability", badge: "Capacité", label: `Gagne la capacité : ${e.mod.text}` }];
    case "typesTerrain":
      return [{ ...base, kind: "type", badge: e.mod.types.join(" "), label: `Devient : ${e.mod.types.join(" ")}` }];
    case "addSubtypes":
      if (e.mod.allCreatureTypes) return [{ ...base, kind: "type", badge: "Tous les types", label: "Tous les types de créature" }];
      if (e.mod.subtypes.length === 0) return [{ ...base, kind: "type", badge: "Aucun type", label: "Aucun type de créature" }];
      return [{ ...base, kind: "type", badge: e.mod.subtypes.join(" "), label: `Devient aussi : ${e.mod.subtypes.join(" ")}` }];
    case "addCardTypes": {
      const noms: Record<string, string> = { Artifact: "Artefact", Creature: "Créature", Enchantment: "Enchantement", Land: "Terrain" };
      const types = e.mod.types.map((t) => noms[t] ?? t).join(" ");
      return types ? [{ ...base, kind: "type", badge: types, label: `Devient aussi : ${types}` }] : [];
    }
    case "bonus":
      return [{ ...base, kind: "pt", badge: `${sign(e.mod.power)}/${sign(e.mod.toughness)}`, label: `${sign(e.mod.power)}/${sign(e.mod.toughness)}` }];
    case "pasDegager":
      return [{ ...base, kind: "other", badge: "Ne se dégage pas", label: e.mod.jamais ? "Ne peut pas se dégager" : "Ne se dégage pas pendant l'étape de dégagement" }];
    default:
      return [];
  }
}

/** Les effets qui modifient ce permanent en ce moment (vide hors du champ de bataille). */
export function cardEffects(g: GameState, card: CardInstance): CardEffectInfo[] {
  if (card.zone !== "battlefield" || card.faceDown) return [];
  const out: CardEffectInfo[] = [];
  const tempKeywords = new Set<string>();
  for (const e of g.continuousEffects ?? []) {
    if (!e.affected.includes(card.instanceId)) continue;
    if (e.mod.kind === "keywords") for (const k of e.mod.keywords) tempKeywords.add(k);
    out.push(...fromContinuous(g, e));
  }
  const boost = card.ptBoost;
  if (boost && (boost.power !== 0 || boost.toughness !== 0)) {
    const source = card.ptBoostFrom?.length ? [...new Set(card.ptBoostFrom)].join(", ") : undefined;
    out.push({ temporary: true, kind: "pt", badge: `${sign(boost.power)}/${sign(boost.toughness)}`, label: `${sign(boost.power)}/${sign(boost.toughness)}`, ...(source ? { source } : {}), duration: "jusqu'à la fin du tour" });
  }
  if ((card.ptSwitches ?? 0) % 2 === 1) out.push({ temporary: true, kind: "pt", badge: "⇄ F/E", label: "Force et endurance échangées", duration: "jusqu'à la fin du tour" });
  if (card.animated && !card.animated.forever) out.push({ temporary: true, kind: "type", badge: "Créature", label: "Devient une créature", duration: card.animated.untilTurnOf ? `jusqu'au prochain tour de ${g.players[card.animated.untilTurnOf]?.name ?? "son lanceur"}` : "jusqu'à la fin du tour" });
  if (card.crewed) out.push({ temporary: true, kind: "type", badge: "Pilotée", label: "Pilotée : est une créature", duration: "jusqu'à la fin du tour" });
  // Mots-clés conférés par un effet statique (seigneur, Aura, Équipement) : ceux qu'aucun effet temporaire n'explique.
  for (const k of new Set([...characteristics(g, card).keywords, ...restrictionsDeGroupe(g, card, undefined, true)])) {
    if (tempKeywords.has(k) || card.counters[k]) continue;
    out.push({ temporary: false, kind: "gain", keyword: k, badge: keywordLabelFr(k), label: `Gagne : ${keywordLabelFr(k)}`, duration: "tant que l'effet statique d'un autre permanent s'applique" });
  }
  return out;
}
