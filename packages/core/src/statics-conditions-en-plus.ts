/**
 * Conditions d'état lues en dernier par `parseStaticCondition` (« as long as … », « if … ») : marqueurs d'un permanent, couleur la plus
 * commune, dessus de la bibliothèque, cartes exilées avec la source, blocages, faits du tour (marqueurs, dés, regard, surveillance).
 * Tout ce qui s'écrit avec une condition ou un décompte existant y est ramené ; les autres genres sont dans `ConditionEnPlus`.
 */
import { nomDuSort } from "./statics-noms.js";
import { areTeammates } from "./modes.js";
import { blockedBy, blockersOf, creatureStats, isCreature } from "./combat.js";
import type { CardInstance, GameState } from "./types.js";
import type { CardCount, ConditionEnPlus, PermFilter, StaticCondition } from "./statics-types.js";
import { COLOR_WORDS, parseCount, parsePermanentSubject } from "./statics-filtres.js";
import { carteCorrespond, parseFiltreDecompte, parseGenreCarte } from "./statics-decomptes.js";
import { matchesFilter, stateOf } from "./statics-comptage.js";
import { hasCreatureType, isCreatureSubtype } from "./statics-couts.js";
import { battlefield } from "./statics-acces.js";
import { CARD_TYPES, numberOf } from "./statics-conditions.js";

type Lire = (text: string) => StaticCondition | null;
type Bornes = { min?: number; max?: number };

/** « three or more », « exactly one », « a », « no » : les bornes d'un nombre. */
function bornes(q: string): Bornes | null {
  const m = /^(?:(exactly|at least) )?(\w+?)(?: or (more|fewer|less))?$/i.exec(q.trim());
  if (!m) return null;
  if (/^no$/i.test(m[2]!)) return { max: 0 };
  const n = numberOf(m[2]!);
  if (n === undefined) return null;
  if (m[1]?.toLowerCase() === "exactly" || (!m[1] && !m[3] && n > 1)) return { min: n, max: n };
  return m[3] && !/^more$/i.test(m[3]) ? { max: n } : { min: n };
}
const groupe = (text: string): PermFilter | null => parsePermanentSubject(text) ?? parseFiltreDecompte(text);
const compte = (filter: PermFilter, b: Bornes): StaticCondition => ({ kind: "count", count: { kind: "permanents", filter }, ...b });
const Q = "((?:exactly |at least )?\\w+(?: or (?:more|fewer))?)";
const SOI = "(?:~|it|him|her|them)";

/** « a black card », « a creature card », « an artifact or creature card », « a Goblin card ». */
const carte = (desc: string): CardCount | null => parseGenreCarte(desc.trim());

/** « a commander that's a creature or planeswalker », « a permanent named X », « a transformed permanent », « a creature with a counter on it ». */
function permanentParticulier(t: string): StaticCondition | null {
  let m: RegExpExecArray | null;
  if ((m = /^(.+?) or (an? .+)$/i.exec(t)) && / named /i.test(m[1]!)) {
    const [a, b] = [permanentParticulier(m[1]!), permanentParticulier(m[2]!)];
    return a && b ? { kind: "any", conds: [a, b] } : null;
  }
  if (/^a transformed permanent$/i.test(t)) return { kind: "transforme" };
  if (/^a commander that's a creature or planeswalker$/i.test(t)) return compte({ types: [], anyOf: [{ types: ["creature"], whose: "you" }, { types: ["planeswalker"], whose: "you" }], commander: true, whose: "you" }, { min: 1 });
  if ((m = /^an? (creature|permanent|artifact|planeswalker) named ([^"]+)$/.exec(t))) return compte({ types: m[1] === "permanent" ? [] : [m[1]!.toLowerCase()], named: m[2]!, whose: "you" }, { min: 1 });
  if ((m = /^(\w+) or more permanents named ~$/i.exec(t)) && numberOf(m[1]!) !== undefined) return compte({ types: [], named: "~", whose: "you" }, { min: numberOf(m[1]!)! });
  if ((m = /^an? permanent with (flash)$/i.exec(t))) return compte({ types: [], withKeyword: { keywords: ["flash"] }, whose: "you" }, { min: 1 });
  if ((m = /^an? (.+?) with (an?|\w+ or more) (?:([^ ]+) )?counters? on it$/i.exec(t))) {
    const filter = groupe(`${pluriel(m[1]!)} you control`);
    const b = bornes(m[2]!);
    return filter && b?.min ? { kind: "avecMarqueurs", filter, counter: m[3]?.toLowerCase() ?? "*", min: b.min } : null;
  }
  return null;
}
const pluriel = (np: string): string => np.replace(/(\S+)$/, (w) => (/[^aeiou]y$/.test(w) ? w.replace(/y$/, "ies") : `${w}s`));

export function parseConditionEnPlus(texte: string, lire: Lire): StaticCondition | null {
  const t = texte.trim().replace(/\bthis (?:creature|artifact|enchantment|equipment|aura|vehicle|permanent)\b/gi, "~");
  if (t !== texte.trim()) return lire(t);
  let m: RegExpExecArray | null;
  const n = (w: string): number | undefined => numberOf(w);

  // --- Un adversaire comparé à toi (Timely Reinforcements, Teachings of the Archaics) ---
  const compare =
    (m = /^you have less life than an opponent$/i.exec(t))
      ? "opponents who have more life than you"
      : (m = /^you control fewer (.+?) than an opponent$/i.exec(t))
        ? `opponents who control more ${m[1]!} than you`
        : (m = /^an opponent has (at least \w+ )?more cards in hand than you$/i.exec(t))
          ? `opponents who have ${m[1] ?? ""}more cards in hand than you`
          : null;
  if (compare) {
    const count = parseCount(compare);
    return count && { kind: "count", count, min: 1 };
  }

  // --- Marqueurs ---
  if (!/^there are no /i.test(t) && ((m = new RegExp(`^${SOI} has ${Q} (?:([^ ]+) )?counters? on ${SOI}$`, "i").exec(t)) || (m = new RegExp(`^there (?:is|are) ${Q} (?:([^ ]+) )?counters? on ${SOI}$`, "i").exec(t)))) {
    const b = bornes(m[1]!);
    return b && { kind: "selfCounters", counter: m[2]?.toLowerCase() ?? "*", ...b };
  }
  if ((m = /^an? (creature) has an? ([^ ]+) counter on it$/i.exec(t))) return { kind: "avecMarqueurs", filter: { types: ["creature"], whose: "all" }, counter: m[2]!.toLowerCase(), min: 1 };
  if ((m = /^there are (\w+) or more ([^ ]+ counters among .+)$/i.exec(t)) && n(m[1]!) !== undefined) {
    const count = parseCount(m[2]!);
    return count && { kind: "count", count, min: n(m[1]!)! };
  }
  if ((m = /^there are (\w+) or more different kinds of counters among (.+)$/i.exec(t)) && n(m[1]!) !== undefined) {
    const filter = groupe(m[2]!);
    return filter && { kind: "count", count: { kind: "counterKinds", filter }, min: n(m[1]!)! };
  }

  // --- Faits du tour ---
  if (/^you(?:'ve| have) lost life this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "lifeLostThisTurn", min: 1 };
  if (/^you(?:'ve| have) cast a spell this turn$/i.test(t)) return { kind: "player", whose: "you", stat: "castThisTurn", min: 1 };
  if ((m = /^you(?:'ve| have) cast (\w+) or more (noncreature|creature|artifact|enchantment|instant|sorcery) spells this turn$/i.exec(t)) && n(m[1]!) !== undefined) {
    const type = m[2]!.toLowerCase();
    return { kind: "count", count: { kind: "spellsCast", whose: "you", ...(type.startsWith("non") ? { notTypes: [type.slice(3)] } : { types: [type] }) }, min: n(m[1]!)! };
  }
  if ((m = /^you(?:'ve| have) put one or more ([^ ]+) counters on (~|a creature) this turn$/i.exec(t)))
    return { kind: "journal", fait: "marqueur", min: 1, qui: "you", genre: m[1]!.toLowerCase(), ...(m[2] === "~" ? { source: true as const } : { filtre: { types: ["creature"], notTypes: [] } }) };
  if (/^you(?:'ve| have) scried or surveilled this turn$/i.test(t)) return { kind: "any", conds: [{ kind: "journal", fait: "regard", min: 1, qui: "you" }, { kind: "journal", fait: "surveille", min: 1, qui: "you" }] };
  if ((m = /^you(?:'ve| have) (scried|surveilled) this turn$/i.exec(t))) return { kind: "journal", fait: m[1]!.toLowerCase() === "scried" ? "regard" : "surveille", min: 1, qui: "you" };
  if ((m = /^you(?:'ve| have) rolled (\w+) or more dice this turn$/i.exec(t)) && n(m[1]!) !== undefined) return { kind: "journal", fait: "de", min: n(m[1]!)!, qui: "you" };
  if ((m = /^you(?:'ve| have) rolled an? (\d+) this turn$/i.exec(t))) return { kind: "journal", fait: "de", min: 1, qui: "you", genre: m[1]! };
  if (/^an opponent (?:was|has been) dealt noncombat damage this turn$/i.test(t)) return { kind: "blessuresHorsCombat" };
  if ((m = /^you(?:'ve| have)? attacked with (\w+) or more ([A-Z][a-z]+) this turn$/.exec(t)) && n(m[1]!) !== undefined) {
    const subtype = [m[2]!, m[2]!.replace(/s$/, "")].find((s) => isCreatureSubtype(s));
    return subtype ? { kind: "attaquantsDuTour", subtype, min: n(m[1]!)! } : null;
  }

  // --- Joueurs, bibliothèque, cimetière, exil ---
  if (/^there are no cards in your library$/i.test(t)) return { kind: "player", whose: "you", stat: "library", max: 0 };
  if ((m = /^your life total is at least (\d+) greater than your starting life total$/i.exec(t))) return { kind: "player", whose: "you", stat: "lifeAboveStart", min: parseInt(m[1]!, 10) };
  if ((m = /^the top card of your library is (?:(white|blue|black|red|green)|an? (.+?) card)$/i.exec(t))) {
    const card = m[1] ? { color: COLOR_WORDS[m[1].toLowerCase()]! } : carte(m[2]!);
    return card && { kind: "dessus", card };
  }
  if (/^an instant card and a sorcery card are in your graveyard$/i.test(t))
    return { kind: "all", conds: ["instant", "sorcery"].map((type): StaticCondition => ({ kind: "count", count: { kind: "graveyard", types: [type], whose: "you" }, min: 1 })) };
  if ((m = /^there are (\w+) or more historic cards in your graveyard$/i.exec(t)) && n(m[1]!) !== undefined)
    return { kind: "count", count: { kind: "cards", zones: ["graveyard"], whose: "you", card: { anyTypes: ["legendary", "artifact", "saga"] } }, min: n(m[1]!)! };
  if (/^an opponent owns a card in exile$/i.test(t)) return { kind: "count", count: { kind: "cards", zones: ["exile"], whose: "opponents", card: {} }, min: 1 };
  if (/^you own a card in exile that has an Adventure$/i.test(t)) return { kind: "count", count: { kind: "cards", zones: ["exile"], whose: "you", card: { anyTypes: [], orAdventure: true } }, min: 1 };
  if ((m = /^there are (\w+) or more card types among cards exiled with ~$/i.exec(t)) && n(m[1]!) !== undefined) return { kind: "typesExiles", min: n(m[1]!)! };

  // --- La source ---
  if ((m = /^~'s power is exactly (\d+)$/i.exec(t))) return { kind: "selfPower", min: parseInt(m[1]!, 10), max: parseInt(m[1]!, 10) };
  if ((m = /^~'s power is (even|odd)$/i.exec(t))) return { kind: "forceParite", paire: /^even$/i.test(m[1]!) };
  if ((m = /^(?:~|it) has mana value (\d+) or (less|greater)$/i.exec(t)))
    return { kind: "soiValeurDeMana", ...(/less/i.test(m[2]!) ? { max: parseInt(m[1]!, 10) } : { min: parseInt(m[1]!, 10) }) };
  if (/^it was cast$/i.test(t)) return { kind: "lance" };
  if (/^(?:~|it|he|she|they) (?:hasn't|haven't) dealt combat damage yet$/i.test(t)) return { kind: "sansBlessureDeCombat" };
  if (/^(?:~|it) isn't attacking$/i.test(t)) return { kind: "not", cond: { kind: "self", state: "attacking" } };
  if ((m = /^(\w+) or more creatures are blocking (?:~|it)$/i.exec(t)) && n(m[1]!) !== undefined) return { kind: "bloquee", min: n(m[1]!)! };
  if ((m = /^(?:~|it)(?:'s| is) blocking or blocked by an? ([A-Z][a-z]+)(?: or ([A-Z][a-z]+))?$/.exec(t))) {
    const face = [m[1]!, m[2]].filter((s): s is string => !!s);
    return face.every((s) => isCreatureSubtype(s)) ? { kind: "faceA", face } : null;
  }
  if ((m = new RegExp(`^${SOI}(?:'s| is) enchanted by ${Q} auras?$`, "i").exec(t))) {
    const b = bornes(m[1]!);
    return b && { kind: "count", count: { kind: "attached", subtypes: ["Aura"] }, ...b };
  }
  if ((m = new RegExp(`^(two|three|four|five) or more (Equipment|Auras) are attached to ${SOI}$`, "i").exec(t))) return { kind: "count", count: { kind: "attached", subtypes: [/^a/i.test(m[2]!) ? "Aura" : "Equipment"] }, min: n(m[1]!)! };
  // Face of Divinity : une autre Aura que la source, attachée au même permanent.
  if (/^another aura is attached to it$/i.test(t)) return { kind: "count", count: { kind: "attached", subtypes: ["Aura"] }, min: 2 };

  // --- Permanents ---
  // Sidewinder Naga : « you control a Desert or there is a Desert card in your graveyard » (deux conditions complètes).
  for (let i = t.indexOf(" or "); i >= 0; i = t.indexOf(" or ", i + 1)) {
    if (!/^(?:you|there|an? .+ (?:entered|is|died)) /i.test(t.slice(i + 4))) continue;
    const [a, b] = [lire(t.slice(0, i)), lire(t.slice(i + 4))];
    if (a && b) return { kind: "any", conds: [a, b] };
  }
  if ((m = /^(white|blue|black|red|green) is the most common color among all permanents or is tied for most common$/i.exec(t))) return { kind: "couleurCommune", color: COLOR_WORDS[m[1]!.toLowerCase()]! };
  if ((m = /^an equipment named (.+?) is attached to a creature you control$/i.exec(t))) return { kind: "attacheA", named: m[1]! };
  if (/^you control no nonartifact, nonwhite creatures$/i.test(t)) return compteSauf();
  if ((m = /^you control (.+)$/i.exec(t))) {
    const auPlus = /^(\w+) or fewer creatures named ~$/i.exec(m[1]!);
    if (auPlus && numberOf(auPlus[1]!) !== undefined) return compte({ types: ["creature"], named: "~", whose: "you" }, { max: numberOf(auPlus[1]!)! });
    const particulier = permanentParticulier(m[1]!);
    if (particulier) return particulier;
    // « an artifact or enchantment », « another Merfolk or an Island », « an artifact creature or a Plan ».
    const ou = /^(an?|another) ([^,]+?) or (?:(an?|another) )?([^,]+)$/i.exec(m[1]!);
    if (ou && !/ with | that /i.test(m[1]!)) {
      const [a, b] = [lire(`you control ${ou[1]!} ${ou[2]!}`), lire(`you control ${ou[3] ?? ou[1]!} ${ou[4]!}`)];
      if (a && b) return { kind: "any", conds: [a, b] };
    }
  }
  return null;
}

/** Angelic Voices : aucune créature qui ne soit ni artefact ni blanche. */
const compteSauf = (): StaticCondition => compte({ types: ["creature"], notTypes: ["artifact"], notColors: ["W"], whose: "you" }, { max: 0 });

/** 712.8, 701.27 : un permanent à double face transformable dont la face arrière est visible. */
export function estTransforme(g: GameState, c: CardInstance): boolean {
  if (c.faceIndex !== 1 || c.faceDown) return false;
  const faces = g.cardData[c.cardId]?.faces ?? [];
  return faces.length === 2 && faces.some((f) => /\btransform|\b(?:day|night)bound\b|^(?:disturb|craft|more than meets the eye)\b/im.test(f.oracleText ?? ""));
}

export function conditionEnPlusHolds(g: GameState, cond: ConditionEnPlus, source: CardInstance): boolean {
  const moi = source.controllerId;
  switch (cond.kind) {
    case "couleurCommune": {
      const nb: Record<string, number> = {};
      for (const c of battlefield(g)) for (const x of stateOf(g, c).colors) nb[x] = (nb[x] ?? 0) + 1;
      const ici = nb[cond.color] ?? 0;
      return ici > 0 && Object.values(nb).every((v) => v <= ici);
    }
    case "dessus": {
      const id = g.players[moi]?.zones.library[0];
      return !!id && carteCorrespond(g, g.cards[id]!, cond.card, source);
    }
    case "typesExiles": {
      const lignes = Object.values(g.cards).filter((c) => c.zone === "exile" && c.exiledWith === source.instanceId && !c.faceDown).map((c) => (g.cardData[c.cardId]?.faces?.[0] ?? g.cardData[c.cardId])?.typeLine ?? "");
      return CARD_TYPES.filter((t) => lignes.some((l) => new RegExp(`\\b${t}\\b`).test(l))).length >= cond.min;
    }
    case "avecMarqueurs":
      return battlefield(g).some((c) => (cond.counter === "*" ? Object.values(c.counters).reduce<number>((a, v) => a + (v ?? 0), 0) : (c.counters[cond.counter] ?? 0)) >= cond.min && matchesFilter(g, c, cond.filter, source));
    case "soiValeurDeMana": {
      const mv = source.faceDown ? 0 : (g.cardData[source.cardId]?.manaValue ?? 0);
      return mv >= (cond.min ?? 0) && mv <= (cond.max ?? Infinity);
    }
    case "transforme":
      return battlefield(g).some((c) => c.controllerId === moi && estTransforme(g, c));
    case "attacheA":
      return battlefield(g).some((c) => {
        const hote = c.attachedTo ? g.cards[c.attachedTo] : undefined;
        return !!hote && hote.zone === "battlefield" && hote.controllerId === moi && !c.faceDown && isCreature(g, hote) && matchesFilter(g, c, { types: [], subtype: "Equipment", named: cond.named, whose: "all" }, source);
      });
    case "lanceNomme": {
      const lances = g.players[moi]?.castHistory;
      const noms = (lances?.turn === g.turn.number ? lances.spells : []).map((r) => nomDuSort(g, { id: r.cardId, typeLine: r.typeLine }));
      return cond.noms.every((n) => noms.includes(n));
    }
    case "blessuresHorsCombat":
      return g.turnOrder.some((id) => {
        const b = g.players[id]!.damageTakenThisTurn;
        return id !== moi && !areTeammates(g, id, moi) && b?.turn === g.turn.number && b.total > (b.combat ?? 0);
      });
    case "attaquantsDuTour": {
      const vus = g.players[moi]?.attaquantsTypes;
      return vus?.turn === g.turn.number && vus.listes.filter((l) => l.includes("*") || l.includes(cond.subtype)).length >= cond.min;
    }
    case "forceParite":
      return source.zone === "battlefield" && isCreature(g, source) && (Math.abs(creatureStats(g, source).power) % 2 === 0) === cond.paire;
    case "lance":
      return source.lance === (source.moves ?? 0);
    case "sansBlessureDeCombat":
      return source.aBlesseAuCombat !== (source.moves ?? 0);
    case "bloquee":
      return !!g.combat?.attackers[source.instanceId] && blockersOf(g.combat, source.instanceId).length >= cond.min;
    case "faceA": {
      const face = [...blockersOf(g.combat, source.instanceId), ...blockedBy(g.combat, source.instanceId)].map((id) => g.cards[id]).filter((c) => c?.zone === "battlefield");
      return face.some((c) => cond.face.some((s) => hasCreatureType(g, c!, s)));
    }
  }
}
