/**
 * Conditions des capacités de fin de tour (« At the beginning of your end step, if … ») que `parseStaticCondition` ne lisait pas : ce qui s'est passé pendant le
 * tour (blessures infligées par une source, marqueurs mis, recyclage, cartes jouées d'ailleurs que de la main, régénération) et quelques états de la partie.
 * Lues en tout dernier par `parseStaticCondition` ; les faits viennent du journal du tour (`GameState.journalTour`), noté par `noteEvenement`.
 */
import { creatureStats, isCreature } from "./combat.js";
import { areTeammates } from "./modes.js";
import { numberOf } from "./statics-conditions.js";
import { filterHooks, type ConditionFinDeTour, type StaticCondition } from "./statics-types.js";
import { stateOf } from "./statics-comptage.js";
import type { CardInstance, FaitDuTour, GameState } from "./types.js";

type Lire = (text: string) => StaticCondition | null;

const singulier = (np: string): string => np.replace(/(\S+)$/, (w) => (/ies$/.test(w) ? w.replace(/ies$/, "y") : w.replace(/s$/, "")));
const non = (cond: StaticCondition): StaticCondition => ({ kind: "not", cond });
const tous = (...conds: (StaticCondition | null)[]): StaticCondition | null => (conds.every((c) => c !== null) ? { kind: "all", conds: conds as StaticCondition[] } : null);

export function parseConditionFinDeTour(texte: string, lire: Lire): StaticCondition | null {
  const t = texte.trim().replace(/\bthis (?:creature|artifact|enchantment|equipment|aura|vehicle|land|permanent)\b/gi, "~");
  let m: RegExpExecArray | null;
  const n = (w: string | undefined): number | undefined => (w === undefined ? undefined : numberOf(w));

  // --- La source ---
  // Mad Dog (302.6) ; Skizzik (702.33d) ; Kaito Shizuki ; Wall of Resistance ; Spiny Starfish (701.19).
  if (/^~ didn't attack or come under your control this turn$/i.test(t)) return tous(lire("~ didn't attack this turn"), non({ kind: "self", state: "controleCeTour" }));
  if ((m = /^~ (was|wasn't) kicked$/i.exec(t))) return /n't$/i.test(m[1]!) ? non({ kind: "sourceCeTour", quoi: "kicke" }) : { kind: "sourceCeTour", quoi: "kicke" };
  if (/^~ came under your control this turn$/i.test(t)) return { kind: "self", state: "controleCeTour" };
  if (/^~ was dealt damage this turn$/i.test(t)) return { kind: "sourceCeTour", quoi: "blessee" };
  if (/^~ regenerated this turn$/i.test(t)) return { kind: "sourceCeTour", quoi: "regeneree" };
  // Wolverine, Best There Is : « ~ dealt damage to another creature this turn » ; Thirsting Axe : « equipped creature didn't deal combat damage to a creature this turn ».
  if (/^~ dealt damage to another creature this turn$/i.test(t)) return { kind: "aBlesse", qui: "soi", autre: true };
  if ((m = /^(?:equipped|enchanted) creature (dealt|didn't deal) (combat )?damage to a creature this turn$/i.exec(t))) {
    const c: StaticCondition = { kind: "aBlesse", qui: "hote", ...(m[2] ? { combat: true as const } : {}) };
    return /^dealt$/i.test(m[1]!) ? c : non(c);
  }

  // --- Blessures ---
  // Dragon Cultist : « a source you controlled dealt 5 or more damage this turn » ; Rith, Liberated Primeval (120.10).
  if ((m = /^a source you controlled dealt (\w+) or more damage this turn$/i.exec(t)) && n(m[1])) return { kind: "sourceABlesse", min: n(m[1])! };
  if (/^a creature or planeswalker an opponent controlled was dealt excess damage this turn$/i.test(t)) return { kind: "excesAdverse" };
  if ((m = /^you were dealt (\w+) or more damage this turn$/i.exec(t)) && n(m[1])) return { kind: "player", whose: "you", stat: "damageTakenThisTurn", min: n(m[1])! };

  // --- Points de vie, pioche ---
  if ((m = /^you(?:'ve| have)? lost (\w+) or more life this turn$/i.exec(t)) && n(m[1])) return { kind: "player", whose: "you", stat: "lifeLostThisTurn", min: n(m[1])! };
  if ((m = /^you(?:'ve| have)? (?:drew|drawn) (\w+) or more cards this turn$/i.exec(t)) && n(m[1])) return { kind: "player", whose: "you", stat: "drawnThisTurn", min: n(m[1])! };
  if (/^a player other than you lost life this turn$/i.test(t)) return { kind: "autrePerteDeVie" };

  // --- Sorts et terrains ---
  // Spider-Man 2099 ; Visions of Phyrexia (305.1 : jouer une carte, c'est jouer un terrain ou lancer un sort).
  if (/^you(?:'ve| have)? played a land or cast a spell this turn from anywhere other than your hand$/i.test(t)) return { kind: "jouee", horsMain: true };
  if ((m = /^you (didn't play|played) a card from exile this turn$/i.exec(t))) return /^played$/i.test(m[1]!) ? { kind: "jouee", depuis: "exile" } : non({ kind: "jouee", depuis: "exile" });
  if (/^you(?:'ve| have) cast a spell from a graveyard or activated an ability of a card in a graveyard this turn$/i.test(t))
    return { kind: "any", conds: [{ kind: "sortDepuis", zone: "graveyard" }, { kind: "journal", fait: "activeCimetiere", min: 1, qui: "you" }] };
  if (/^you(?:'ve| have)? cast both a creature spell and a noncreature spell this turn$/i.test(t)) return tous(lire("you've cast a creature spell this turn"), lire("you've cast a noncreature spell this turn"));
  // Spellpyre Phoenix (702.29).
  if ((m = /^you(?:'ve| have)? cycled (an?|\w+ or more) cards? this turn$/i.exec(t))) {
    const min = n(m[1]!.replace(/ or more$/i, ""));
    return min ? { kind: "journal", fait: "recycle", min, qui: "you" } : null;
  }

  // --- Marqueurs ---
  if ((m = /^an? ([^ ]+) counter was put on a permanent under your control this turn$/i.exec(t))) return { kind: "journal", fait: "marqueur", min: 1, chez: "you", genre: m[1]!.toLowerCase() };
  if (/^you(?:'ve| have)? put a counter on ~ this turn$/i.test(t)) return { kind: "journal", fait: "marqueur", min: 1, qui: "you", source: true };

  // --- Départs, cimetière ---
  // The Lady of Otaria : « a land you controlled was put into a graveyard from the battlefield this turn ».
  if ((m = /^(an?|\w+ or more) (.+?) you controlled (?:was|were) put into a graveyard from the battlefield this turn$/i.exec(t))) return lire(`${m[1]!} ${m[2]!} died under your control this turn`);
  if (/^a modified creature died under your control this turn$/i.test(t)) return { kind: "journal", fait: "part", min: 1, qui: "you", vers: "graveyard", filtre: { types: ["creature"], notTypes: [] }, modifie: true };
  if ((m = /^an? (\w+) card left your graveyard this turn$/i.exec(t)) && /^(?:creature|artifact|enchantment|land|instant|sorcery|planeswalker)$/i.test(m[1]!)) return { kind: "journal", fait: "cimetiere", min: 1, qui: "you", filtre: { types: [m[1]!.toLowerCase()], notTypes: [] } };
  if ((m = /^(\w+) or more cards were put into your graveyard from anywhere other than the battlefield this turn$/i.exec(t)) && n(m[1])) return { kind: "cimetiereHorsJeu", min: n(m[1])! };
  if ((m = /^(\w+) or more cards have been exiled with ~$/i.exec(t)) && n(m[1])) return { kind: "count", count: { kind: "exiledWith" }, min: n(m[1])! };

  // --- Permanents ---
  if (/^it(?:'s| is) an opponent's turn$/i.test(t)) return { kind: "self", state: "opponentTurn" };
  // Agent of Treachery (108.3).
  if ((m = /^you control (an?|\w+ or more) permanents? you don't own$/i.exec(t))) {
    const min = n(m[1]!.replace(/ or more$/i, ""));
    return min ? { kind: "count", count: { kind: "permanents", filter: { types: [], whose: "you", notOwned: true } }, min } : null;
  }
  // Biovisionary : « you control four or more creatures named ~ » (201.5b : toutes celles qui portent ce nom).
  if ((m = /^you control (\w+) or more creatures named ~$/i.exec(t)) && n(m[1])) return { kind: "count", count: { kind: "permanents", filter: { types: ["creature"], named: "~", whose: "you" } }, min: n(m[1])! };
  if ((m = /^a player controls no (.+)$/i.exec(t))) {
    const filtre = filterHooks.parse?.(singulier(m[1]!)) ?? null;
    return filtre && { kind: "joueurSans", filtre };
  }
  if ((m = /^all lands on the battlefield are (\w+)s$/i.exec(t))) return { kind: "terrainsTous", sousType: m[1]! };
  // Thickest in the Thicket, High Score.
  if (/^you control (?:the creature with the greatest power or tied for the greatest power|a creature with the greatest power among creatures on the battlefield)$/i.test(t)) return { kind: "laPlusForte" };
  // Stensia Uprising.
  if (/^you control exactly thirteen permanents$/i.test(t)) return { kind: "count", count: { kind: "permanents", filter: { types: [], whose: "you" } }, min: 13, max: 13 };
  return null;
}

export function conditionFinDeTourHolds(g: GameState, cond: ConditionFinDeTour, source: CardInstance): boolean {
  const moi = source.controllerId;
  const adverse = (id: string | undefined): boolean => !!id && id !== moi && !areTeammates(g, id, moi);
  const blessures = (): FaitDuTour[] => (g.journalTour?.turn === g.turn.number ? g.journalTour.faits.filter((f) => f.k === "blesse") : []);
  const enJeu = () => Object.values(g.cards).filter((c) => c.zone === "battlefield");
  switch (cond.kind) {
    case "sourceCeTour":
      if (cond.quoi === "kicke") return !!source.kicked;
      if (cond.quoi === "horsMain") return !source.castFromHand && !source.spellCopy;
      if (cond.quoi === "presagee") return !!source.foretold;
      if (cond.quoi === "blessee") return source.lastDamagedTurn === g.turn.number;
      return source.regeneree?.turn === g.turn.number && source.regeneree.n > 0;
    case "cibleViseTonCommandant": {
      const t = source.targets?.[0];
      const sort = t?.kind === "card" ? g.cards[t.id] : undefined;
      return !!sort?.targets?.some((x) => x.kind === "card" && g.cards[x.id]?.zone === "battlefield" && !!g.cards[x.id]!.isCommander && g.cards[x.id]!.controllerId === moi);
    }
    case "aBlesse": {
      const id = cond.qui === "soi" ? source.instanceId : source.attachedTo;
      const objet = id ? g.cards[id] : undefined;
      // 400.7 : le même objet, pas une carte repartie puis revenue.
      return !!objet && blessures().some((f) => f.id === id && f.objet === (objet.moves ?? 0) && !!f.face && /\bCreature\b/.test(f.face.types ?? "") && (!cond.combat || f.genre === "combat") && (!cond.autre || f.face.id !== id));
    }
    case "sourceABlesse": {
      const totaux = new Map<string, number>();
      for (const f of blessures()) if (f.p === moi) totaux.set(`${f.id}:${f.objet}`, (totaux.get(`${f.id}:${f.objet}`) ?? 0) + (f.montant ?? 0));
      return [...totaux.values()].some((total) => total >= cond.min);
    }
    case "excesAdverse":
      return blessures().some((f) => !!f.exces && adverse(f.face?.p));
    case "autrePerteDeVie":
      return g.turnOrder.some((id) => id !== moi && g.players[id]!.lifeLost?.turn === g.turn.number && g.players[id]!.lifeLost!.amount > 0);
    case "sortDepuis":
      return g.players[moi]!.castHistory?.turn === g.turn.number && g.players[moi]!.castHistory!.spells.some((r) => r.zone === cond.zone);
    case "jouee": {
      const h = g.players[moi]!.castHistory;
      if (h?.turn === g.turn.number && h.spells.some((r) => (cond.horsMain ? !r.fromHand : r.zone === cond.depuis))) return true;
      return g.journalTour?.turn === g.turn.number && g.journalTour.faits.some((f) => f.k === "terrain" && f.p === moi && !!f.genre && (cond.horsMain ? f.genre !== "hand" : f.genre === cond.depuis));
    }
    case "cimetiereHorsJeu": {
      const total = g.players[moi]!.cardsToGraveyardThisTurn;
      if (total?.turn !== g.turn.number) return false;
      const duJeu = g.journalTour?.turn === g.turn.number ? g.journalTour.faits.filter((f) => f.k === "part" && f.prop === moi && f.vers === "graveyard" && !f.jeton).length : 0;
      return total.count - duJeu >= cond.min;
    }
    case "joueurSans":
      return g.turnOrder.some((id) => !g.players[id]!.hasConceded && !g.players[id]!.zones.battlefield.some((x) => filterHooks.match?.(g, g.cards[x]!, cond.filtre, id)));
    case "terrainsTous":
      return enJeu().every((c) => {
        const { types, subtypes } = stateOf(g, c);
        return !types.some((x) => /^land$/i.test(x)) || subtypes.includes(cond.sousType);
      });
    case "laPlusForte": {
      const creatures = enJeu().filter((c) => isCreature(g, c));
      const forces = creatures.map((c) => creatureStats(g, c).power);
      const max = Math.max(...forces);
      return creatures.some((c, i) => c.controllerId === moi && forces[i] === max);
    }
  }
}
