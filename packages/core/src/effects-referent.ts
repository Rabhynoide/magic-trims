/**
 * Quantités qui renvoient à la résolution en cours : la valeur d'un objet désigné plus tôt (« that card's mana value » après « Return target
 * card … », « the exiled card's power », « the revealed card's mana value » d'un coût), ou ce que l'effet précédent a fait (« excess damage
 * dealt this way », « each creature tapped this way », « cards revealed this way »).
 *
 * `parseFactoredSentence` (effects-quantities.ts) relit une phrase seule ; ici, elle est relue **à la suite des précédentes** (`relire`), sa
 * quantité remplacée par X : l'objet désigné est alors cherché parmi les cibles et les effets déjà lus.
 */
import type { Amount, Effect, Quantity, TargetSpec } from "./effects-types.js";
import { amount } from "./effects-filters.js";
import { negate, thisWayOf } from "./effects-variable.js";
import { equalToAsX, hasSpellX, scalePump, slots, times } from "./effects-quantities.js";
import { parseChezJoueur } from "./statics-decomptes.js";

type Lecture = { effects: Effect[]; targets: TargetSpec[] };
type Objet = Extract<Quantity, { objet: unknown }>["objet"];
type Valeur = Objet["value"];

/** Ce qui précède la phrase (`avant`, nombre de cibles et d'effets) dans la lecture complète. */
type Contexte = { lu: Lecture; ciblesAvant: number; effetsAvant: number; phrase: string };

const VALEUR = "(power|toughness|mana value)";
const valeur = (v: string): Valeur => (v.toLowerCase() === "mana value" ? "manaValue" : (v.toLowerCase() as Valeur));

/** « that artifact », « that creature card » : une cible d'objet (permanent ou carte) de ce genre parmi `specs`, si une seule convient. */
function cibleDe(nom: string, specs: TargetSpec[], from = 0): number | null {
  const objets = specs.map((spec, i) => ({ spec, i })).filter(({ spec, i }) => i >= from && (!!spec.permanent || !!spec.graveyard));
  if (objets.length === 1) return objets[0]!.i;
  const type = /\b(creature|artifact|enchantment|land|planeswalker)\b/i.exec(nom)?.[1]?.toLowerCase();
  const cartes = /\bcard\b/i.test(nom) ? objets.filter(({ spec }) => spec.graveyard) : objets.filter(({ spec }) => spec.permanent);
  const bons = type && cartes.length !== 1 ? cartes.filter(({ spec }) => (spec.permanent?.types ?? spec.graveyard?.types ?? []).includes(type)) : cartes;
  return bons.length === 1 ? bons[0]!.i : null;
}

/** L'objet d'une valeur : « that card », « it », « the exiled card », « the permanent exiled this way ». */
function objetDe(texte: string, c: Contexte): Omit<Objet, "value"> | "cost" | "exile" | null {
  const { lu, ciblesAvant } = c;
  const o = texte.trim().replace(/^the card you exiled$/i, "the exiled card");
  const avant = lu.targets.slice(0, ciblesAvant);
  // Felothar : « Draw cards equal to the sacrificed creature's toughness, then discard cards equal to its power ».
  if (/^it$/i.test(o) && /^(?:then )?(?:draw|discard|you)\b/i.test(c.phrase) && c.ciblesAvant === 0 && JSON.stringify(lu.effects.slice(0, c.effetsAvant)).includes('"sacrificed"')) return "cost";
  if (/^the amassed Army$/i.test(o)) return lu.effects.some((e) => e.type === "amass") ? { ref: "army" } : null;
  const verbe =
    /^the (revealed|exiled|tapped|discarded|milled|returned|destroyed) (?:\w+ )?(?:card|creature|permanent|artifact|enchantment)$/i.exec(o)?.[1] ??
    /^the (?:\w+ )?(?:card|creature|permanent|artifact|enchantment) (exiled|tapped|discarded|milled|returned|destroyed) this way$/i.exec(o)?.[1];
  if (verbe) {
    const v = verbe.toLowerCase();
    if (v === "exiled" || v === "returned" || v === "destroyed") {
      const t = cibleDe(o, avant) ?? (lu.targets.length === 1 && !c.phrase.includes("X target") ? cibleDe(o, lu.targets) : null);
      // La cible n'est celle du verbe que si un effet avant la quantité l'a touchée.
      if (t !== null && lu.effects.some((e) => (e as { target?: unknown }).target === t && /exile|return|bounce|destroy|reanimate|graveyard/i.test(e.type))) return { ref: t };
    }
    if (v === "milled") return lu.effects.some((e) => e.type === "mill" && e.count === 1) ? { ref: "moved", way: { from: "library", to: "graveyard" } } : null;
    if (v === "exiled" && c.effetsAvant === 0) return "exile";
    // Mercurial Chemister, Slumbering Tora : la carte défaussée, par un effet d'avant ou pour payer le coût (`moves[-1]`).
    if (v === "discarded") return { ref: "moved", way: { from: "hand", discarded: true } };
    // Sans effet avant la phrase : la carte révélée, exilée, engagée ou défaussée pour payer le coût.
    return c.effetsAvant === 0 ? "cost" : null;
  }
  const dem = /^that ((?:\w+ )?(?:card|creature|permanent|artifact|enchantment|land|planeswalker))$/i.exec(o);
  if (dem) {
    // « That card » n'est jamais un permanent ciblé (Erratic Mutation : la carte révélée, pas la créature).
    const t = cibleDe(dem[1]!, /card$/i.test(dem[1]!) ? avant.map((spec) => (spec.graveyard ? spec : { label: "" })) : avant);
    if (t !== null) return { ref: t };
    if (avant.some((s) => s.permanent || s.graveyard)) return null;
    const prec = lu.effects.slice(0, Math.max(c.effetsAvant, lu.effects.length - 1)).at(-1);
    if (/card$/i.test(dem[1]!) && prec && ((prec.type === "exileTop" && prec.count === 1) || (prec.type === "mill" && prec.count === 1))) return { ref: "moved", way: prec.type === "mill" ? { from: "library", to: "graveyard" } : { from: "library", to: "exile" } };
    if (/creature$/i.test(dem[1]!) && prec?.type === "bounceOwnChoose" && !(prec.count && prec.count > 1)) return { ref: "moved", way: { from: "battlefield", to: "hand" } };
    if (/creature$/i.test(dem[1]!) && lu.effects.some((e) => /^(?:maySacrifice|sacrificeChoose|mayPayCost|sacrificeMany)$/.test(e.type) && JSON.stringify(e).includes('"creature"'))) return { ref: "moved", way: { from: "battlefield", to: "graveyard" } };
    return null;
  }
  if (/^it$/i.test(o)) {
    // « That creature gets +0/+X …, where X is its mana value » ; « Target creature gets +2/+2 for each of its colors ».
    if (/^(?:until end of turn, )?target\b/i.test(c.phrase)) return lu.targets.length === ciblesAvant + 1 && (lu.targets[ciblesAvant]!.permanent || lu.targets[ciblesAvant]!.graveyard) ? { ref: ciblesAvant } : null;
    if (!/\bthat (?:creature|permanent|card)\b/i.test(c.phrase) && !/^you gain\b[^.]*\bcolors$/i.test(c.phrase)) return null;
    const t = cibleDe("", avant);
    return t !== null ? { ref: t } : null;
  }
  return null;
}

const enQuantite = (o: Omit<Objet, "value"> | "cost" | "exile" | null, value: Valeur): Amount | null =>
  !o ? null : typeof o === "string" ? (value === "power" || value === "toughness" || value === "manaValue" ? { q: { sacrificed: value, ...(o === "exile" ? { linked: true as const } : {}) } } : null) : { q: { objet: { ...o, value } } };

/** La quantité qui renvoie à la résolution, ou `null`. */
export function lireReferent(texte: string, c: Contexte): Amount | null {
  const t = texte.trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  if ((m = /^twice (.+)$/i.exec(t))) {
    const q = lireReferent(m[1]!, c);
    return q ? times(q, 2) : null;
  }
  if ((m = /^half (.+), rounded (up|down)$/i.exec(t))) {
    const q = lireReferent(m[1]!, c);
    return q && typeof q === "object" && "q" in q ? { ...q, half: m[2]!.toLowerCase() as "up" | "down" } : null;
  }
  if ((m = /^(\w+) plus (.+)$/i.exec(t)) && typeof amount(m[1]!) === "number" && !Number.isNaN(amount(m[1]!))) {
    const q = lireReferent(m[2]!, c);
    return q && typeof q === "object" && "q" in q && !q.plus ? { ...q, plus: amount(m[1]!) as number } : null;
  }
  // Profane Transfusion : l'écart entre les points de vie des deux joueurs ciblés.
  if (/^the difference between those players' life totals$/i.test(t)) {
    const joueurs = c.lu.targets.slice(0, c.ciblesAvant).flatMap((s, i) => (s.player && !s.permanent ? [i] : []));
    return joueurs.length === 2 ? { q: { lifeDifference: [joueurs[0]!, joueurs[1]!] } } : null;
  }
  if (/^the result minus 1$/i.test(t)) return { q: { dieRoll: true }, plus: -1 };
  // Blessures en excès (120.4a).
  if (/^the (?:amount of )?excess damage dealt (?:to that creature )?this way$/i.test(t)) return c.lu.effects.some((e) => /^(?:damage|bite|fight)/.test(e.type)) ? { q: { excessDamage: true } } : null;
  if (/^(?:the number of )?cards? revealed this way$/i.test(t)) return c.lu.effects.some((e) => e.type === "revealUntil" || e.type === "revealHandChoose") ? { q: { revealedCount: true } } : null;
  // Torture Chamber, Essence Bottle, Geometric Nexus : « the number of pain counters removed this way » : le X du coût « Remove all … counters from ~ » ;
  // Nexus Mentality, Thief of Blood : les marqueurs retirés par un effet précédent de la même résolution.
  if (/^(?:the number of )?(?:\+1\/\+1|-1\/-1|\w+ )?counters? removed this way$/i.test(t) || /^(?:the number of )?(?:\+1\/\+1|-1\/-1|\w+) counters? removed this way$/i.test(t)) {
    return { q: { countersRemoved: true } };
  }
  if (/^(?:\w+ )?tapped this way$/i.test(t)) return c.lu.effects.some((e) => e.type === "tapUntappedX") ? { q: { tappedThisWay: true } } : null;
  // Predator's Rapport : « that creature's power plus its toughness » ; Jaws of Defeat : « the difference between … ».
  if ((m = /^(?:the difference between )?(that creature)'s power (plus|and) its toughness$/i.exec(t))) return enQuantite(objetDe(m[1]!, c), /plus/i.test(m[2]!) ? "sum" : "difference");
  if ((m = new RegExp(`^(.+?)(?:'s) ${VALEUR}$`, "i").exec(t))) return enQuantite(objetDe(m[1]!, c), valeur(m[2]!));
  if ((m = new RegExp(`^its ${VALEUR}$`, "i").exec(t))) return enQuantite(objetDe("it", c), valeur(m[1]!));
  if (/^of its colors$/i.test(t)) return enQuantite(objetDe("it", c), "colors");
  // « the greatest power among creature cards put into your graveyard this way » (avant « the power of … »).
  if ((m = new RegExp(`^the greatest ${VALEUR} among (.+)$`, "i").exec(t))) {
    const way = thisWayOf(m[2]!);
    return way && c.lu.effects.length > 0 ? { q: { objet: { ref: "moved", way, value: valeur(m[1]!) } } } : null;
  }
  if ((m = /^card types? among (.+)$/i.exec(t))) {
    const way = thisWayOf(m[1]!);
    return way && c.lu.effects.length > 0 ? { q: { objet: { ref: "moved", way, value: "cardTypes" } } } : null;
  }
  if ((m = new RegExp(`^the ${VALEUR} of (.+)$`, "i").exec(t))) return enQuantite(objetDe(m[2]!, c), valeur(m[1]!));
  // Weight of Spires, Flunk : un décompte chez le contrôleur de la cible de la phrase.
  if (/\bthat (?:creature|permanent)'s controller\b/i.test(t)) {
    const of = cibleDe("creature", c.lu.targets, c.ciblesAvant) ?? cibleDe("creature", c.lu.targets.slice(0, c.ciblesAvant));
    const count = of === null ? null : parseChezJoueur(t.replace(/\bthat (?:creature|permanent)'s controller\b/gi, "that player"));
    return of !== null && count ? { q: { playerCount: { of: { controllerOf: of }, count } } } : null;
  }
  const way = thisWayOf(t.replace(/^the number of /i, ""));
  return way && c.lu.effects.length > 0 ? { q: { thisWay: way } } : null;
}

/** Le nombre écrit à la place du X quand la phrase ne se lit qu'avec un nombre (aucune carte ne l'écrit). */
const REPERE = 9973;

/** Une quantité qui peut renvoyer à la résolution (test bon marché, avant de relire toutes les phrases). */
const RENVOI = /\b(?:this way|that (?:\w+ )?(?:card|creature|permanent|artifact|enchantment|land|planeswalker)'s|the (?:revealed|exiled|tapped|discarded|milled|returned) \w+(?: \w+)?'s|its (?:power|toughness|mana value|colors)|the amassed Army|the card you exiled|the (?:revealed|exiled|discarded|milled) card|the result minus|those players' life totals)\b/i;

/**
 * La phrase relue à la suite des précédentes, sa quantité remplacée par X (« where X is Q », « equal to Q ») ou retirée (« for each Q »).
 * `relire` : la lecture de tout le texte jusqu'à cette phrase, ou `null` si elle n'est pas lue entière. Renvoie la lecture complète.
 */
export function parseReferentSentence(sentence: string, ciblesAvant: number, effetsAvant: number, relire: (phrase: string) => Lecture | null): Lecture | null {
  const s = sentence.trim().replace(/\.$/, "").replace(/^[A-Z][\w' ]*? — /, "");
  if (!RENVOI.test(s)) return null;
  // Hunter's Edge : « that creature deals damage equal to its power » : c'est elle qui les inflige (lu ailleurs, `bite`), jamais la source.
  if (/\b(?:that|target|each|chosen|enchanted|equipped) (?:\w+ )?(?:creature|permanent|planeswalker)(?: you control| an opponent controls)? deals\b/i.test(s)) return null;
  const x = /, where X is /i.test(s) ? s : equalToAsX(s);
  let m: RegExpExecArray | null;
  if (x && (m = /^(.+?),? where X is (.+)$/i.exec(x)) && /\bX\b/.test(m[1]!)) {
    // « That creature gets +0/+X », « discard X cards » : des phrases qui ne se lisent qu'avec un nombre fixe : un nombre repère à la place du X.
    const direct = relire(m[1]!);
    const repere = direct?.effects.slice(effetsAvant).some((e) => slots(e).some((slot) => slot.value === "X" || slot.value === "-X")) ? null : REPERE;
    const lu = relire(repere ? m[1]!.replace(/\bX\b/g, String(repere)) : m[1]!);
    const q = lu && lireReferent(m[2]!, { lu, ciblesAvant, effetsAvant, phrase: m[1]! });
    if (!lu || !q) return null;
    const nouveaux = lu.effects.slice(effetsAvant);
    let n = 0;
    for (const e of nouveaux) {
      if (repere && (e.type === "pumpTarget" || e.type === "pumpSelf") && !e.x && (Math.abs(e.power) === repere || Math.abs(e.toughness) === repere)) {
        const moins = Math.min(e.power, e.toughness) === -repere;
        const montant = moins ? negate(q) : q;
        if (!montant) return null;
        e.x = { amount: montant, power: Math.abs(e.power) === repere, toughness: Math.abs(e.toughness) === repere };
        if (e.x.power) e.power = 0;
        if (e.x.toughness) e.toughness = 0;
        n++;
        continue;
      }
      for (const slot of slots(e)) {
        const v = slot.value === (repere ?? "X") ? q : slot.value === "-X" ? negate(q) : null;
        if (v && slot.set(v)) n++;
      }
    }
    return n > 0 && !hasSpellX(nouveaux) ? lu : null;
  }
  const each = /^(?:then )?for each (.+?), (.+)$/i.exec(s) ?? ((m = /^(.+?) for each (.+)$/i.exec(s)) ? ([s, m[2]!, m[1]!] as unknown as RegExpExecArray) : null);
  if (!each || /\bfor each\b/i.test(each[2]!) || /\bX\b/.test(s)) return null;
  // Terastodon : « For each permanent put into a graveyard this way, its controller creates … » : chaque joueur, pour ceux qu'il contrôlait.
  const maitre = /^its controller ((?:creates|draws|gains|loses) .+)$/i.exec(each[2]!);
  if (!maitre && /\b(?:its|their) controllers?\b/i.test(each[2]!)) return null;
  const chacun = maitre ? thisWayOf(each[1]!) : null;
  if (maitre && !chacun) return null;
  if (maitre && chacun) {
    const lu = relire(`Each player ${maitre[1]!}`);
    const nombres = slots(lu?.effects.slice(effetsAvant).at(-1) ?? ({ type: "shuffle" } as Effect)).filter((slot) => typeof slot.value === "number" && slot.value > 0);
    const n = nombres.length === 1 ? (nombres[0]!.value as number) : 0;
    return lu && n > 0 && nombres[0]!.set({ perPlayer: { thisWay: { ...chacun, controlled: true } }, ...(n > 1 ? { times: n } : {}) }) ? lu : null;
  }
  const lu = relire(each[2]!);
  const per = lu && lireReferent(each[1]!, { lu, ciblesAvant, effetsAvant, phrase: s });
  if (!lu || !per || lu.effects.length <= effetsAvant) return null;
  // Graveyard Glutton : « each opponent loses 1 life and you gain 1 life » : chaque effet de la phrase est multiplié.
  for (const e of lu.effects.slice(effetsAvant)) {
    if (scalePump(e, per)) continue;
    const nombres = slots(e).filter((slot) => typeof slot.value === "number" && slot.value !== 0);
    const n = nombres.length === 1 ? (nombres[0]!.value as number) : 0;
    const total = n !== 0 ? times(per, Math.abs(n)) : null;
    const signe = total && n < 0 ? negate(total) : total;
    if (!signe || !nombres[0]!.set(signe)) return null;
  }
  return lu;
}
