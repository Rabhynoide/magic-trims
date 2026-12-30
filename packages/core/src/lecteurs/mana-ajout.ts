import { NUM } from "../text.js";
/**
 * Ajout de mana que les lecteurs d'avant ne lisent pas : qui l'ajoute, combien, de quelles couleurs, à quel usage, jusqu'à quand.
 *
 * Lecteur de `parseSpellEffects` (juste avant le dernier recours : ne lit que ce qu'aucun autre ne lit) : « that player adds {G}{G} »,
 * « each player adds … », « choose a player. That player adds … », « {B}{B} or {G}{G} », « X mana in any combination of colors »,
 * « … of the chosen color », et les phrases de suite « Spend this mana only … » (106.6), « you don't lose this mana … » (106.4).
 * Effets produits : `mana`, `manaPer`, `manaCombo`, avec `who`, `regle`, `persist`, `persistCombat`.
 */
import { amount, playerTarget } from "../effects-filters.js";
import type { Amount, Effect, Who } from "../effects-types.js";
import { countOf, quantityOf } from "../effects-variable.js";
import { parseSpellEffects } from "../effects.js";
import { lireRemplacementMana, manaTapEffect } from "../mana-engage.js";
import { lireRegleMana } from "../mana-regle.js";
import type { Lecture } from "./contexte.js";

type EffetMana = Extract<Effect, { type: "mana" | "manaAny" | "manaPer" | "manaCombo" }>;
const estMana = (e: Effect | undefined): e is EffetMana => e?.type === "mana" || e?.type === "manaAny" || e?.type === "manaPer" || e?.type === "manaCombo";
const COULEURS = ["W", "U", "B", "R", "G"];
const NB = NUM.slice(1, -1);
const symboles = (t: string) => [...t.toUpperCase().matchAll(/\{([WUBRGC])\}/g)].map((x) => x[1]!);

const SUJETS: [RegExp, Who][] = [
  [/^you$/i, "you"],
  [/^(?:that player|they)$/i, "event"],
  [/^the active player$/i, "attacking"],
  [/^each player$/i, "all"],
  [/^each opponent$/i, "opponents"],
  [/^a player of your choice$/i, { choix: "joueur" }],
];

/** « two mana of any one color », « that much {G} », « {C} for each … » : le mana ajouté (sans son sujet), ou `null`. */
function quoi(t: string, derniereCible: number): EffetMana[] | null {
  let m: RegExpExecArray | null;
  const nombre = (w: string): Amount | null => (/^that much$/i.test(w) ? { q: { eventAmount: true } } : /^X$/i.test(w) ? "X" : /^an? additional$/i.test(w) ? 1 : amount(w));
  // Cadaverous Bloom : « {B}{B} or {G}{G} » : un paquet d'une seule couleur, au choix.
  if ((m = /^((?:\{[WUBRGC]\})+)(?:, ((?:\{[WUBRGC]\})+))*,? or ((?:\{[WUBRGC]\})+)$/i.exec(t))) {
    const paquets = t.split(/,? or |, /).map(symboles);
    const n = paquets[0]!.length;
    if (paquets.every((p) => p.length === n && new Set(p).size === 1)) return [{ type: "manaCombo", count: n, allowed: paquets.map((p) => p[0]!), sameColor: true }];
    return null;
  }
  if ((m = /^that much \{([WUBRGC])\}$/i.exec(t))) return [{ type: "manaPer", mana: m[1]!.toUpperCase(), amount: { q: { eventAmount: true } } }];
  // Kyren Toy : « an amount of {C} equal to X plus one ».
  if ((m = /^an amount of \{([WUBRGC])\} equal to X plus (\w+)$/i.exec(t))) {
    const plus = amount(m[2]!);
    return typeof plus === "number" ? [{ type: "manaPer", mana: m[1]!.toUpperCase(), amount: { q: { xPaid: true }, plus } }] : null;
  }
  if ((m = /^X \{([WUBRGC])\}$/i.exec(t))) return [{ type: "manaPer", mana: m[1]!.toUpperCase(), amount: "X" }];
  if ((m = new RegExp(`^(${NB}|X|that much) mana (.+)$`, "i").exec(t))) {
    // « …, where X is the total power of attacking creatures » : la quantité est dite après.
    const ou = /^(.+), where X is (.+)$/i.exec(m[2]!);
    const count = ou ? (/^X$/i.test(m[1]!) ? quantityOf(ou[2]!, derniereCible) : null) : nombre(m[1]!);
    if (count === null) return null;
    const forme = (ou ? ou[1]! : m[2]!).toLowerCase();
    if (/^in any combination of colors$/.test(forme)) return [{ type: "manaCombo", count, allowed: COULEURS }];
    if (/^of any (?:one )?color(?: they choose)?$/.test(forme) && (forme.includes("one color") || count === 1)) return [{ type: "manaCombo", count, allowed: COULEURS, sameColor: true }];
    if (/^of different colors$/.test(forme)) return [{ type: "manaCombo", count, allowed: COULEURS, distinct: true }];
    if (/^of the chosen color$/.test(forme)) return [{ type: "manaCombo", count, allowed: COULEURS, sameColor: true, couleurs: "choisie" }];
    if (/^of any of (?:this creature's|~'s) colors$/.test(forme)) return [{ type: "manaCombo", count, allowed: COULEURS, sameColor: true, couleurs: "source" }];
    if (/^of any of the exiled cards' colors$/.test(forme)) return [{ type: "manaCombo", count, allowed: COULEURS, sameColor: true, couleurs: "exilees" }];
    const parmi = /^in any combination of ((?:\{[wubrgc]\}(?:,? and\/or |, )?)+)$/.exec(forme);
    if (parmi) return [{ type: "manaCombo", count, allowed: symboles(parmi[1]!) }];
    // Open the Omenpaths : « two mana of any one color and two mana of any other color ».
    if (/^of any one color and (\w+) mana of any other color$/.exec(forme)?.[1] === m[1]!.toLowerCase()) return [{ type: "manaCombo", count, allowed: COULEURS, fois: 2 }];
  }
  return null;
}

/** L'ajout sans sujet (« add » ôté), lu ici ou par les autres lecteurs. */
function ajout(t: string, derniereCible: number, relire: boolean): EffetMana[] | null {
  const direct = quoi(t, derniereCible);
  if (direct || !relire) return direct;
  const lu = parseSpellEffects(`Add ${t}.`, "~");
  return lu.unknown.length === 0 && lu.targets.length === 0 && lu.effects.length > 0 && lu.effects.every(estMana) ? (lu.effects as EffetMana[]) : null;
}

/** Les effets de mana de la phrase d'avant, en fin de lecture (« Add {R}{R}{R}. Spend this mana only … »). */
function derniers(effets: Effect[]): EffetMana[] {
  const out: EffetMana[] = [];
  for (let i = effets.length - 1; i >= 0; i--) {
    const e = effets[i]!;
    if (!estMana(e)) break;
    out.push(e);
  }
  return out;
}

export function lireManaAjout(c: Lecture): boolean {
  const { result, sentences, followUps } = c;
  const s = c.s;
  if (!/\bmana\b|\badds?\b|\{[WUBRGC]\}|\b(?:chooses? a (?:player|color))/i.test(s)) return false;
  let m: RegExpExecArray | null;
  if (/^(?:spend (?:this|that) mana only|this mana can't be spent) /i.test(s)) {
    const cibles = derniers(result.effects);
    // Sunken Citadel, Throne of Eldraine : « … spells of that color » : la couleur du mana ajouté n'est connue qu'à l'activation.
    const regle = lireRegleMana(s);
    if (!regle || cibles.length === 0) return false;
    for (const e of cibles) e.regle = regle;
    return true;
  }
  // Crypt Rats, Consume Spirit : la phrase est appliquée au paiement (`coutAPayer`, reducer-pile.ts).
  if (/^spend only (?:white|blue|black|red|green) mana on X$/i.test(s) || /^spend only mana of the chosen color to activate this ability$/i.test(s)) return true;
  if ((m = /^until end of (turn|combat), (?:you|they) don't lose this mana as steps(?: and phases)? end$/i.exec(s))) {
    const cibles = derniers(result.effects);
    if (cibles.length === 0) return false;
    for (const e of cibles) if (/^combat$/i.test(m[1]!)) e.persistCombat = true; else e.persist = true;
    return true;
  }
  // Deep Water, Pale Moon, Harvest Mage (remplacement), Molten Tide (mana en plus) : jusqu'à la fin du tour.
  if ((m = /^until end of turn, (.+)$/i.exec(s))) {
    const texte = `${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)}.`;
    const effect = manaTapEffect(texte);
    const remplace = effect ? [] : lireRemplacementMana(texte);
    if (!effect && remplace.length !== 1) return false;
    const choisie = remplace[0]?.par === "choisie";
    // Hall of Gemstone : « that player chooses a color. Until end of turn, lands tapped for mana produce mana of the chosen color … ».
    if (choisie && !/^that player chooses a color\.?$/i.test(sentences[sentences.indexOf(c.sentence) - 1] ?? "")) return false;
    result.effects.push({ type: "manaEngageCeTour", ...(effect ? { effect } : { remplace: remplace[0]! }), ...(choisie ? { choisirCouleur: true } : {}) });
    return true;
  }
  if (/^that player chooses a color$/i.test(s) && /^until end of turn, lands tapped for mana produce mana of the chosen color /i.test(sentences[sentences.indexOf(c.sentence) + 1] ?? "")) return true;
  const suivante = (sentences[sentences.indexOf(c.sentence) + 1] ?? "").replace(/\.$/, "");
  const avaler = () => followUps.push(new RegExp(`^${suivante.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"));
  // « Choose a player. That player adds two mana of any one color they choose. » (Stadium Vendors, Spectral Searchlight, Valleymaker)
  if (/^choose a player$/i.test(s) && (m = /^that player adds (.+)$/i.exec(suivante))) {
    const e = ajout(m[1]!, -1, true);
    if (!e) return false;
    result.effects.push(...e.map((x) => ({ ...x, who: { choix: "joueur" as const } })));
    avaler();
    return true;
  }
  // « Choose a color of a permanent you control. Add one mana of that color. » (Meteor Crater), « … of a card in your graveyard » (Corrupted Grafstone),
  // « Choose a color. Add one mana of that color for each charge counter on ~. » (Queen's Diamond)
  if ((m = /^choose a color(?: of a (permanent you control|card in your graveyard))?$/i.exec(s))) {
    const a = new RegExp(`^add ${NUM} mana of that color(?: for each (.+))?$`, "i").exec(suivante);
    const n = a && amount(a[1]!);
    if (!a || typeof n !== "number") return false;
    const count = a[2] ? countOf(a[2]) : n;
    if (count === null || (a[2] && n !== 1)) return false;
    result.effects.push({ type: "manaCombo", count, allowed: COULEURS, sameColor: true, ...(m[1] ? { couleurs: /^perm/i.test(m[1]) ? ("permanents" as const) : ("cimetiere" as const) } : {}) });
    avaler();
    return true;
  }
  if ((m = /^(?:(.+?) )?adds? (.+)$/i.exec(s))) {
    const sujet = m[1];
    let who: Who | undefined;
    if (sujet && /^target (?:player|opponent)$/i.test(sujet)) {
      if (!ajout(m[2]!, -1, true)) return false;
      who = { target: c.target(playerTarget(sujet)) };
    } else if (sujet) {
      who = SUJETS.find(([re]) => re.test(sujet))?.[1];
      if (who === undefined) return false;
      if (who === "event" && result.targets.at(-1)?.player) who = { target: result.targets.length - 1 };
    }
    const e = ajout(m[2]!, result.targets.length - 1, !!sujet);
    if (!e || (e.some((x) => x.who !== undefined))) return false;
    // Neheb : « discard any number of cards. If you do, draw that many cards and add that much {R} » : « that much » compte les cartes défaussées
    // (608.2c), pas la quantité de l'événement. (« Sacrifice any number of lands, then add that much » : `sacrificedCount` la remplace déjà.)
    if (/^that much /i.test(m[2]!) && result.effects.some((x) => x.type === "discardChoose")) {
      const n = countOf("cards discarded this way");
      if (n === null) return false;
      for (const x of e) if (x.type === "manaPer") x.amount = n; else if (x.type === "manaCombo") x.count = n; else return false;
    }
    // Plusieurs joueurs qui choisissent chacun une couleur : une seule question à la fois est possible (`pendingMana`).
    if ((who === "all" || who === "opponents") && e.some((x) => x.type !== "mana")) return false;
    result.effects.push(...e.map((x) => ({ ...x, ...(who !== undefined && who !== "you" ? { who } : {}) })));
    return true;
  }
  return false;
}
