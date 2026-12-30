/**
 * Dessus de la bibliothèque : brique commune (regarder ou révéler, prendre, ranger le reste, conditions sur la carte)
 *
 * Premier lecteur de `parseSpellEffects`, actif seulement à la relecture `options.dessus` : un texte que les autres lecteurs lisent déjà entier n'arrive
 * jamais ici, et la relecture n'est gardée que si tout le texte est lu (`effects.ts`). Grammaire, une phrase à la fois :
 * - tête : « [you may] look at / reveal the top N cards of [bibliothèque] », « reveal cards from the top … until you reveal [filtre] » (`topLook`) ;
 *   « mill … » et « exile the top … » restent lues par leurs lecteurs, les suites portent aussi sur ces cartes ;
 * - prise : « [you may] reveal / put / return [nombre] [filtre] from among them … [zone] », « put it / that card [zone] » (`topTake`), « reveal it » (`topReveal`) ;
 * - reste : « put the rest [zone] » (`topRest`) ;
 * - conditions (`ifTop`) : « If it's a [filtre], … », « Otherwise, … », « If you do / don't, … », « If a [filtre] was milled this way, … », suivies d'une
 *   prise ou de n'importe quel effet lu par les autres lecteurs.
 * Effets produits : `topLook`, `topTake`, `topRest`, `topReveal`, `topGain`, `repeatProcess`.
 */
import { amount, COLORS, parsePermanentFilter, playerTarget } from "../effects-filters.js";
import { offsetTargets } from "../effects-match.js";
import type { Amount, BorneMv, Effect, Who } from "../effects-types.js";
import type { BrancheCarte, ConditionDessus, FiltreCarte, GroupeDeNoms, ZoneDessus } from "../effects-types-effets-9.js";
import { quantityOf } from "../effects-variable.js";
import { parseSpellEffects } from "../effects.js";
import { isCreatureSubtype, parseStaticCondition } from "../statics.js";
import type { Lecture } from "./contexte.js";
import { cibleHote, lireFouille, parleDeFouille } from "./fouille.js";

type Regard = Extract<Effect, { type: "topLook" }>;
type Prise = Extract<Effect, { type: "topTake" }>;

/** Test bon marché avant la relecture : le texte regarde, révèle, meule ou exile des cartes de bibliothèque. */
export function parleDuDessus(text: string): boolean {
  return parleDeFouille(text) || /\bat random from (?:their|your) hand\b|\b(?:from )?the top (?:card |\w+ cards |of )|\bcards from the top of\b|\bmills?\b/i.test(text);
}

const NOMBRE = "(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fifteen|twenty|\\d+|X)";
const TYPES = /^(?:artifact|battle|creature|enchantment|instant|land|planeswalker|sorcery|kindred|permanent|historic|legendary|basic|snow)$/;

/** Une borne : « 3 or less », « 4 or greater », « less than or equal to Q », « equal to Q », « 2 ». */
function borne(text: string, x: Amount): BorneMv | null {
  const valeur = (t: string): Amount | null => {
    if (/^X$/.test(t)) return x;
    const n = amount(t);
    return typeof n === "number" && !Number.isNaN(n) && /^\w+$/.test(t) ? n : quantityOf(t, -1);
  };
  const lire = (cmp: BorneMv["cmp"], t: string): BorneMv | null => {
    const a = valeur(t.trim());
    return a === null ? null : { cmp, amount: a };
  };
  let m: RegExpExecArray | null;
  if ((m = /^(\w+) or less$/i.exec(text))) return lire("le", m[1]!);
  if ((m = /^(\w+) or greater$/i.exec(text))) return lire("ge", m[1]!);
  if ((m = /^(?:less than or equal to|equal to or less than) (.+)$/i.exec(text))) return lire("le", m[1]!);
  if ((m = /^less than (.+)$/i.exec(text))) return lire("lt", m[1]!);
  if ((m = /^(?:equal to )(.+)$/i.exec(text))) return lire("eq", m[1]!);
  if (/^(?:\d+|X)$/.test(text)) return lire("eq", text);
  return null;
}

/** Les mots d'avant « card » : une branche par élément de la liste (« creature or land », « Klingon or Warrior creature », « noncreature, nonland »). */
function motsDe(text: string): FiltreCarte | null {
  if (text === "") return [{}];
  const parts = text.replace(/\bTime Lord\b/g, "Time_Lord").split(/,? (?:and\/or|or|and) |, /).filter(Boolean);
  const lues: BrancheCarte[] = [];
  for (const part of parts) {
    const b: BrancheCarte = {};
    for (const w of part.trim().split(/\s+/)) {
      const non = /^non-?(.+)$/i.exec(w);
      const mot = (non ? non[1]! : w).replace("_", " ");
      if (TYPES.test(mot) || /^[A-Z][A-Za-z'-]+(?: Lord)?$/.test(mot)) (non ? (b.sauf ??= []) : (b.mots ??= [])).push(mot);
      else if (COLORS[mot] && !non) (b.couleurs ??= []).push(COLORS[mot]!);
      else if (mot === "colorless" && !non) b.incolore = true;
      else if (mot === "multicolored" && !non) b.multicolore = true;
      else return null;
    }
    // « a Booster Fun card » (Collectigull) n'est pas une ligne de type ; « a Spider Hero card », si.
    const sous = b.mots?.filter((w) => /^[A-Z]/.test(w)) ?? [];
    if (sous.length > 1 && !(sous.length === 2 && sous[1] === "Hero" && isCreatureSubtype(sous[0]!))) return null;
    lues.push(b);
  }
  if (lues.length === 0) return null;
  const positif = (b: BrancheCarte) => !!b.mots || !!b.couleurs || !!b.incolore || !!b.multicolore;
  // « a noncreature, nonland card » : les deux à la fois.
  if (lues.slice(0, -1).every((b) => b.sauf && !positif(b))) return [lues.reduce((a, b) => ({ ...a, ...b, sauf: [...(a.sauf ?? []), ...(b.sauf ?? [])] }))].map((b) => (b.sauf?.length ? b : (({ sauf: _, ...r }) => r)(b)));
  if (lues.slice(0, -1).some((b) => (b.sauf && positif(b)) || (b.mots?.length ?? 1) > 1 && /^(?:legendary|basic|snow)$/.test(b.mots?.[0] ?? ""))) return null;
  // « red instant and/or sorcery cards » : la couleur vaut pour les deux types ; ailleurs, la portée de l'adjectif est ambiguë.
  if (lues.length > 1 && lues[0]!.couleurs && lues[0]!.mots && !lues[1]!.couleurs) {
    if (!lues.every((b) => b.mots?.length === 1 && /^(?:instant|sorcery)$/.test(b.mots[0]!))) return null;
    for (const b of lues) b.couleurs = lues[0]!.couleurs!;
  }
  // « a Klingon or Warrior creature card » : le type de la fin vaut pour chaque sous-type.
  const fin = lues.at(-1)!.mots ?? [];
  if (fin.length === 2 && /^[A-Z]/.test(fin[0]!) && /^[a-z]/.test(fin[1]!)) for (const b of lues.slice(0, -1)) if (b.mots?.length === 1 && /^[A-Z]/.test(b.mots[0]!)) b.mots.push(fin[1]!);
  return lues;
}

/** « a card in your graveyard », « a permanent », « a Room you control », « a Curse attached to enchanted player » : les objets dont on compare le nom. */
function groupeDeNoms(texte: string): GroupeDeNoms | null {
  const t = texte.replace(/^an? /i, "");
  if (/^card in your graveyard$/i.test(t)) return "cimetiere";
  if (/^Curse attached to enchanted player$/.test(t)) return "attachesAuJoueur";
  const f = /^(?:permanent|[A-Z][a-z]+ you control)$/.test(t) ? parsePermanentFilter(t) : null;
  return f && { permanents: f };
}

const MOT_CLE = "(?:flash|flying|cycling|flashback|disturb|defender|deathtouch|hexproof|reach|trample|haste|vigilance|lifelink|menace|first strike|double strike|indestructible)";

/** « creature card with power 2 or less », « Mount creature card or a Plains card », « card with {X} in its mana cost » → filtre ; `null` si un morceau n'est pas compris. */
export function filtreCarte(text: string, x: Amount = "X"): FiltreCarte | null {
  const out: FiltreCarte = [];
  let nomme: RegExpExecArray | null;
  for (const alt of text.trim().split(/(?<=\bcards?)(?:,? (?:or|and\/or)) (?:an? )?(?=[^ ]+(?: [^ ]+)* cards?\b|card\b)/)) {
    const m = /^(.*?)\s*\bcards?\b(.*)$/.exec(alt);
    if (!m) return null;
    const branches = motsDe(m[1]!);
    if (!branches) return null;
    let suite = m[2]!.trim();
    const plus: BrancheCarte = {};
    if ((nomme = /^(not )?named (.+)$/i.exec(suite))) {
      const noms = nomme[2]!.split(/ or (?=[A-Z~])/);
      plus[nomme[1] ? "sansNom" : "noms"] = noms;
      suite = "";
    }
    let k: RegExpExecArray | null;
    while (suite) {
      if ((k = /^with (mana value|power|toughness) (\w+ or (?:less|greater)|(?:less than or equal to|equal to|less than) .+|\d+|X)$/i.exec(suite))) {
        const b = borne(k[2]!, x);
        if (!b) return null;
        plus[k[1]!.toLowerCase() === "mana value" ? "mv" : k[1]!.toLowerCase() === "power" ? "force" : "endurance"] = b;
      } else if (/^with \{X\} in its mana cost$/i.test(suite)) plus.coutX = true;
      else if ((k = /^with mana value (\d+) or (\d+)$/i.exec(suite))) plus.mvParmi = [parseInt(k[1]!, 10), parseInt(k[2]!, 10)];
      else if ((k = /^with an (even|odd) mana value$/i.exec(suite))) plus.mvParite = /even/i.test(k[1]!) ? "pair" : "impair";
      else if ((k = /^with power or toughness (\w+ or (?:less|greater))$/i.exec(suite))) {
        const b = borne(k[1]!, x);
        if (!b) return null;
        plus.forceOuEndurance = b;
      } else if ((k = /^(?:with|that has) the same name as (.+)$/i.exec(suite)) && groupeDeNoms(k[1]!)) plus.nomParmi = groupeDeNoms(k[1]!)!;
      else if ((k = /^(?:that doesn't have the same name as|(?:and )?with a different name than each) (.+)$/i.exec(suite)) && groupeDeNoms(k[1]!)) plus.autreNomQue = groupeDeNoms(k[1]!)!;
      else if (/^with a basic land type$/i.test(suite)) plus.typeDeBase = true;
      else if (/^with no abilities$/i.test(suite)) plus.sansCapacite = true;
      else if (/^with enchant creature$/i.test(suite)) plus.motsCles = ["enchant creature"];
      else if (/^that could enchant (?:~|it|this creature)$/i.test(suite)) plus.peutEnchanter = "self";
      else if (/^that could enchant that creature$/i.test(suite)) plus.peutEnchanter = "event";
      else if (/^that shares a creature type with (?:~|this creature)$/i.test(suite)) plus.typeCreature = "self";
      else if (/^that shares a creature type with (?:it|that creature)$/i.test(suite)) plus.typeCreature = "event";
      else if (/^that shares a color with (?:~|this (?:creature|planeswalker|permanent|artifact|enchantment))$/i.test(suite)) plus.couleurCommune = "self";
      else if (/^of the chosen type$/i.test(suite)) plus.typeChoisi = true;
      else if ((k = new RegExp(`^with (${MOT_CLE}(?:, ${MOT_CLE})*(?:,? or ${MOT_CLE})?)$`, "i").exec(suite))) plus.motsCles = k[1]!.split(/,? or |, /);
      else return null;
      suite = "";
    }
    out.push(...branches.map((b) => ({ ...b, ...plus })));
  }
  return out;
}

const PARMI = "(?:from among (?:them|(?:those|the (?:revealed|milled|exiled)) cards|(?:the )?cards (?:they )?(?:revealed|milled|exiled) this way)|(?:they )?(?:revealed|milled|exiled) this way)";
const BIBLIO = "(?:(?:your|their|that player's|that|its owner's|his or her) library)";
const ZONE = `(?:(?:into|to) (?:your|their|that player's|its owner's|their owners') hands?|onto the battlefield|to the battlefield|into (?:your|their|that player's|its owner's) graveyard|(?:back )?on top(?: of ${BIBLIO})?|on the bottom(?: of ${BIBLIO})?|into ${BIBLIO})`;
const FIN = `(${ZONE})((?: tapped| and attacking| under (?:your|their|its owner's|their owners') control| in (?:any|a random) order| with (?:an?|two|three|four|five|six|seven)(?: additional)? [a-z+/0-9-]+ counters? on (?:it|them)| attached to (?:~|this (?:creature|equipment|permanent)|it|that creature|that player|target [a-z ]+?))*)`;
const RESTE = "(?:the rest(?: of (?:the revealed|the|those) cards)?|all other cards revealed this way|the other(?: cards?)?|all (?:the )?(?:cards revealed this way|revealed cards)|the revealed cards?|the remaining cards)";

type Arrivee = { to: ZoneDessus } & Pick<Prise, "tapped" | "attacking" | "yours" | "counter" | "counterCount" | "attache"> & { random?: true };

function arrivee(zone: string, options: string, etat: Etat): Arrivee | null {
  const to: ZoneDessus = /hand/i.test(zone) ? "hand" : /battlefield/i.test(zone) ? "battlefield" : /graveyard/i.test(zone) ? "graveyard" : /top/i.test(zone) ? "top" : /bottom/i.test(zone) ? "bottom" : "shuffle";
  const compteur = /with (\w+)(?: additional)? ([a-z+/0-9-]+) counters?/i.exec(options);
  const combien = compteur && !/^an?$/i.test(compteur[1]!) ? amount(compteur[1]!) : 1;
  if (typeof combien !== "number" || Number.isNaN(combien)) return null;
  const hote = / attached to (.+?)$/i.exec(options)?.[1];
  let attache: Prise["attache"];
  if (hote) {
    // « attached to it » : la source (« ~ ») seulement si rien d'autre n'est nommé ; « that creature » : celle de l'événement.
    if (to !== "battlefield") return null;
    if (/^(?:~|this |it$)/i.test(hote)) attache = "self";
    else if (/^that creature$/i.test(hote)) attache = "event";
    else if (/^that player$/i.test(hote)) attache = "eventPlayer";
    else {
      const t = etat.cible?.(hote) ?? null;
      if (t === null) return null;
      attache = { target: t };
    }
  }
  return {
    to,
    ...(/ tapped/i.test(options) ? { tapped: true as const } : {}),
    ...(/ attacking/i.test(options) ? { attacking: true as const } : {}),
    ...(/under your control/i.test(options) ? { yours: true as const } : {}),
    ...(/random order/i.test(options) ? { random: true as const } : {}),
    ...(compteur ? { counter: compteur[2]!.toLowerCase(), ...(combien > 1 ? { counterCount: combien } : {}) } : {}),
    ...(attache ? { attache } : {}),
  };
}

/** Ce que « it », « them » et X veulent dire à cette phrase. */
interface Etat {
  /** « it / that card » désigne une seule carte (la carte du dessus, celle trouvée par « until », celle qui vient d'être choisie). */
  une: boolean;
  x: Amount;
  /** Les cartes sont dans le cimetière (meulées) ou en exil : « put the rest … » n'a pas de sens. */
  regard: boolean;
  /** « reveal … from among them » sans zone juste avant : « the revealed cards » et « those cards » sont les cartes choisies. */
  choisies: boolean;
  /** Après « until you reveal … » : « those cards » sont toutes les cartes révélées, sauf si la phrase parle aussi du reste. */
  toutes: boolean;
  /** « attached to target creature » : ajoute la cible et rend son numéro. */
  cible?: (texte: string) => number | null;
}

/** Une phrase de prise, de rangement ou de révélation ; `null` si ce n'en est pas une. */
export function lirePrise(phrase: string, etat: Etat): Effect[] | null {
  let s = phrase.trim();
  let m: RegExpExecArray | null;
  if (/^repeat this process$/i.test(s)) return [{ type: "repeatProcess", from: 0 }];
  if ((m = /^(.+?),? and repeat this process$/i.exec(s))) {
    const e = lirePrise(m[1]!, etat);
    return e && [...e, { type: "repeatProcess", from: 0 }];
  }
  // « … and the rest on the bottom of your library in a random order » : la prise, puis le reste.
  if ((m = new RegExp(`^(.+?),? and (?:(?:then )?puts? )?(${RESTE} (?:into|onto|on) .+)$`, "i").exec(s)) && !/^the revealed/i.test(m[2]!)) {
    const prise = lirePrise(m[1]!, etat);
    const reste = lirePrise(`put ${m[2]!}`, etat);
    return prise && reste && [...prise, ...reste];
  }
  if ((m = /^(.+?),? and (exiles? the rest)$/i.exec(s))) {
    const prise = lirePrise(m[1]!, etat);
    const reste = lirePrise("exile the rest", etat);
    return prise && reste && [...prise, ...reste];
  }
  if (etat.choisies) s = s.replace(/^puts? the revealed cards? /i, "put those cards ").replace(/^(?:puts?|(shuffles?)) the chosen cards? (?=into )/i, "put those cards ");
  if (etat.toutes) s = s.replace(/^((?:(?:that player|they) )?puts?) (?:those cards|them) /i, "$1 the rest ");
  if ((m = new RegExp(`^(?:(?:you|that player|the player|they) )?(?:puts?|shuffles?) ${RESTE} ${FIN}$`, "i").exec(s))) {
    if (!etat.regard || !m[1]) return null;
    const a = arrivee(m[1], m[2]!, etat);
    return !a || (a.tapped && a.to !== "battlefield") || a.attacking || a.counter || a.yours ? null : [{ type: "topRest", to: a.to, ...(a.tapped ? { tapped: true } : {}), ...(a.random ? { random: true } : {}) }];
  }
  if (new RegExp(`^(?:(?:you|that player|the player|they) )?exiles? ${RESTE}$`, "i").test(s)) return etat.regard ? [{ type: "topRest", to: "exile" }] : null;

  let may = false;
  let chooser: "owner" | undefined;
  if ((m = /^(you|that player|the player|they|each player) (may )?(?=puts?\b|reveals?\b|exiles?\b|returns?\b|chooses?\b)/i.exec(s))) {
    may = !!m[2];
    if (m[1]!.toLowerCase() !== "you") chooser = "owner";
    s = s.slice(m[0].length);
  }
  const base = { ...(may ? { may: true as const } : {}), ...(chooser ? { chooser } : {}) };

  // « it », « that card », « them », « those cards ».
  if ((m = /^reveals? (?:it|that card)$/i.exec(s))) return etat.une && !chooser ? [{ type: "topReveal", ...(may ? { may: true } : {}) }] : null;
  if ((m = new RegExp(`^(?:(reveals?) (?:it|that card),? and puts? it|puts? (?:(?:it|that card)|(them|those cards))|returns? (?:it|that card)) ${FIN}$`, "i").exec(s))) {
    if (!m[2] && !etat.une) return null;
    const lue = arrivee(m[3]!, m[4]!, etat);
    if (!lue) return null;
    const { random, ...a } = lue;
    if (random && a.to !== "bottom") return null;
    return [{ type: "topTake", hits: true, max: "all", ...base, ...(m[1] ? { reveal: true } : {}), ...a, ...(random ? { random: true } : {}) }];
  }
  if (/^exiles? (?:it|that card)$/i.test(s)) return etat.une ? [{ type: "topTake", hits: true, max: "all", ...base, to: "exile" }] : null;
  if (/^exiles? (?:them|those cards)$/i.test(s)) return [{ type: "topTake", hits: true, max: "all", ...base, to: "exile" }];

  // « [reveal | put | return | exile] [nombre] [filtre] from among them [and put it] [zone] ».
  let verbe: RegExpExecArray | null;
  if (!(verbe = /^(reveals?|puts?|returns?|exiles?) /i.exec(s))) return null;
  let objet = s.slice(verbe[0].length);
  const verbeNu = verbe[1]!.toLowerCase().replace(/s$/, "");
  let fin: Arrivee | null = null;
  if (verbeNu === "exile") fin = { to: "exile" };
  else if ((m = new RegExp(`^(.+?)(?:,? (?:and )?(?:puts?|returns?) (?:it|them|that card|those cards|the revealed cards?))? ${FIN}$`, "i").exec(objet))) {
    fin = arrivee(m[2]!, m[3]!, etat);
    if (!fin) return null;
    objet = m[1]!;
  } else if (verbeNu !== "reveal") return null;
  let totalMv: Amount | undefined;
  if ((m = new RegExp(`^(.+?) with total mana value (\\w+) or less(?= |$)(.*)$`, "i").exec(objet))) {
    totalMv = m[2]!.toUpperCase() === "X" ? etat.x : amount(m[2]!);
    if (typeof totalMv === "number" && Number.isNaN(totalMv)) return null;
    objet = `${m[1]!}${m[3]!}`;
  }
  // « one of them », « up to one of those cards », « two of those cards ».
  let sansFiltre = false;
  if ((m = new RegExp(`^((?:up to )?${NOMBRE}|any number|each|all)(?: of (?:them|those cards|the (?:revealed|milled) cards))?$`, "i").exec(objet))) {
    if (!/ of /i.test(objet) && !(etat.regard && /^(?:one|two|three)$/i.test(m[1]!))) return null;
    objet = `${m[1]!} ${/^any number$/i.test(m[1]!) ? "of " : ""}cards`;
    sansFiltre = true;
  } else {
    const net = objet.replace(new RegExp(` ${PARMI}`, "i"), "");
    if (net === objet) return null;
    objet = net;
  }
  let max: Prise["max"];
  let random = false;
  if ((m = /^any number of /i.exec(objet))) max = "any";
  else if ((m = /^(?:all|each)(?: of the| the)? /i.exec(objet))) max = "all";
  else if ((m = /^a random /i.exec(objet))) {
    max = 1;
    random = true;
  } else if ((m = new RegExp(`^(up to )?(an?|${NOMBRE}) `, "i").exec(objet))) {
    max = /^an?$/i.test(m[2]!) ? 1 : m[2]!.toUpperCase() === "X" ? etat.x : amount(m[2]!);
    if (typeof max === "number" && Number.isNaN(max)) return null;
    if (m[1]) base.may = true;
  } else return null;
  if (max === "any") base.may = true;
  // « a creature card and/or a land card » : au plus une de chaque.
  const chacune = max === 1 && / cards?,? and\/or an? /i.test(objet) ? objet.slice(m[0].length).split(/ card,? and\/or an? | card, an? /i).map((t) => filtreCarte(/ card\b/.test(t) ? t : `${t} card`, etat.x)) : null;
  if (chacune?.some((f) => f?.length !== 1)) return null;
  const filtre = chacune ? chacune.map((f) => f![0]!) : filtreCarte(objet.slice(m[0].length), etat.x);
  if (!filtre) return null;
  if (chacune) max = chacune.length;
  const { random: melange, ...zone }: Partial<Arrivee> = fin ?? {};
  if (melange && zone.to !== "bottom") return null;
  // « reveal … from among them » sans zone : la carte choisie est désignée par la suite (« put it … »).
  const nu = sansFiltre || filtre.every((b) => Object.keys(b).length === 0);
  return [{
    type: "topTake",
    ...(nu ? {} : { filtre }),
    max,
    ...(chacune ? { chacune: true } : {}),
    ...base,
    ...(totalMv !== undefined ? { totalMv } : {}),
    ...(verbeNu === "reveal" ? { reveal: true } : {}),
    ...(random || melange ? { random: true } : {}),
    ...zone,
  } as Prise];
}

const dernier = (effects: Effect[], ok: (e: Effect) => boolean): Effect | undefined => [...effects].reverse().find(ok);

const estTop = (e: Effect | undefined) => !!e && (e.type === "topLook" || e.type === "topSearch" || e.type === "topShuffle" || e.type === "topTake" || e.type === "topRest" || e.type === "topReveal" || e.type === "topGain");

/** Le début de l'effet (ce que « them » désigne) : le dernier regard, la dernière meule ou le dernier exil du dessus. */
function sourceDe(c: Lecture): Effect | undefined {
  return dernier(c.result.effects, (e) => e.type === "topLook" || e.type === "topSearch" || e.type === "mill" || e.type === "exileTop" || e.type === "revelerDeLaMain");
}

function etatDe(c: Lecture): Etat | null {
  const src = sourceDe(c);
  const cible = (texte: string) => cibleHote(texte, c);
  if (src?.type === "topSearch") {
    const prises = c.result.effects.slice(c.result.effects.indexOf(src) + 1).filter((e) => e.type === "topTake" && !e.hits) as Prise[];
    const une = prises.length > 0 ? prises.at(-1)!.max === 1 : src.lots.length === 1 && src.lots[0]!.max === 1;
    // Chaque joueur dispose de ses cartes : aucune suite au singulier.
    return { une: une && src.who !== "all" && src.who !== "opponents", x: "X", regard: true, choisies: prises.length > 0 && !prises.at(-1)!.to, toutes: false, cible };
  }
  if (src?.type === "revelerDeLaMain") return { une: true, x: "X", regard: true, choisies: false, toutes: false, cible };
  if (!src || (src.type !== "topLook" && src.type !== "mill" && src.type !== "exileTop")) return null;
  const count = src.count === "theirHand" ? 0 : src.count;
  const apres = c.result.effects.slice(c.result.effects.indexOf(src) + 1);
  const choisie = dernier(apres, (e) => e.type === "topTake" && !e.hits) as Prise | undefined;
  const derniere = dernier(apres, (e) => e.type === "topTake") as Prise | undefined;
  const suite = [c.sentence, c.sentences[c.index + 1] ?? ""].join(" ");
  return { choisies: !!derniere && !derniere.to, toutes: src.type === "topLook" && !!src.until && !choisie && !/\bthe rest\b|\ball other\b/i.test(suite), une: choisie ? choisie.max === 1 : count === 1, x: typeof count === "number" ? "X" : count, regard: src.type === "topLook", cible };
}

/** Le joueur dont c'est la bibliothèque, pour relier « that player ». */
function relier(effects: Effect[], who: Who | undefined): Effect[] {
  if (!who || typeof who !== "object" || !("target" in who)) return effects;
  const lire = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(lire) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, w]) => [k, k === "who" && w === "event" ? who : lire(w)])) : v;
  return effects.map((e) => lire(e) as Effect);
}

/** Un effet quelconque après une condition : une prise, sinon une phrase lue par les autres lecteurs (« its mana value » : celle de la carte). */
function lireSuite(phrase: string, c: Lecture, etat: Etat): Effect[] | null {
  const prise = lirePrise(phrase, etat);
  if (prise) return prise;
  let m: RegExpExecArray | null;
  if ((m = /^(?:it|that creature|that permanent|that [A-Z][a-z]+) gains? ([a-z ,]+?)( until end of turn| until your next turn)?$/i.exec(phrase))) {
    const last = dernier(c.result.effects, (e) => e.type === "topTake") as Prise | undefined;
    const mots = m[1]!.split(/,? and |, /);
    if (last?.to === "battlefield" && mots.every((k) => /^(?:haste|indestructible|trample|flying|hexproof|vigilance|lifelink|menace|first strike|double strike|deathtouch|reach)$/i.test(k))) return [{ type: "topGain", keywords: mots.map((k) => k.toLowerCase()), ...(!m[2] ? { forever: true as const } : /next turn/i.test(m[2]) ? { nextTurn: true as const } : {}) }];
  }
  // « A and B » dont la première partie est une prise : « put that card into your hand and you gain 3 life ».
  for (const coupe of [...phrase.matchAll(/,? and (?!the rest\b)/gi)]) {
    const a = lirePrise(phrase.slice(0, coupe.index), etat);
    const b = a && lireAutre(phrase.slice(coupe.index! + coupe[0].length), c, etat);
    // « you may reveal it and put a quest counter on ~ » : la suite n'a lieu que s'il l'a fait.
    if (a && b) return [...a, ...(a.some((e) => "may" in e && e.may) ? b.map((e): Effect => Object.assign({}, e, { ifTop: { pris: true } })) : b)];
    const b2 = lirePrise(phrase.slice(coupe.index! + coupe[0].length), etat);
    const a2 = b2 && lireAutre(phrase.slice(0, coupe.index), c, etat);
    if (a2 && b2) return [...a2, ...b2];
  }
  return lireAutre(phrase, c, etat);
}

function lireAutre(phrase: string, c: Lecture, etat: Etat): Effect[] | null {
  const cap = `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)}.`;
  const valeur = /\b(?:its|that card's|the card's|the revealed card's|that permanent's) mana value\b/gi;
  const nue = cap.replace(valeur, "").replace(/\b(?:this creature|~)\b/gi, "").replace(/\bthat player\b/gi, "");
  // Un pronom que cette phrase, lue seule, rattacherait à autre chose (« that creature » : celle de l'événement).
  if (/\b(?:it|its|that (?:card|creature|permanent)|those (?:cards|creatures)|them|the revealed card)\b/i.test(nue.replace(/"[^"]*"/g, ""))) return null;
  const parle = valeur.test(cap);
  if (parle && !etat.une) return null;
  const texte = parle ? `Reveal the top card of your library and put that card into your hand. ${cap.replace(/\b(?:its|the card's|the revealed card's|that permanent's) mana value\b/gi, "that card's mana value")}` : cap;
  const r = parseSpellEffects(texte, c.cardName, { dessus: false });
  const extra = Object.keys(r).filter((k) => !["targets", "effects", "unknown"].includes(k));
  if (r.unknown.length > 0 || extra.length > 0) return null;
  let effects = r.effects;
  // Planeswalker's Favor : « Target creature gets +X/+X …, where X is the revealed card's mana value » : la carte révélée, pas la créature ciblée.
  if (parle && effects.length === 2 && effects[1]!.type === "pumpTarget" && JSON.stringify(effects[1]!.x?.amount) === '{"q":{"manaValueOf":0}}') effects = [effects[0]!, { ...effects[1]!, x: { ...effects[1]!.x!, amount: { q: { revealedDrawnMv: true } } } }];
  if (parle) {
    if (effects[0]?.type !== "revealTopToHand" || !JSON.stringify(effects).includes("revealedDrawnMv")) return null;
    effects = effects.slice(1);
  }
  if (effects.length === 0 || effects.some((e) => estTop(e) || (r.targets.length > 0 && e.type === "repeatProcess"))) return null;
  const base = c.result.targets.length;
  c.result.targets.push(...r.targets);
  const src = sourceDe(c);
  return relier(effects.map((e) => offsetTargets(e, base)), src?.type === "topLook" || src?.type === "mill" || src?.type === "exileTop" ? src.who : undefined);
}

/** « If it's a land card, », « If you don't put the card into your hand, », « Otherwise, » : la condition et la suite de la phrase. */
function lireCondition(s: string, c: Lecture, etat: Etat): { cond: ConditionDessus; suite: string } | null {
  let m: RegExpExecArray | null;
  const last = c.result.effects.at(-1);
  const dernierTop = dernier(c.result.effects, (e) => estTop(e));
  if ((m = /^otherwise, (.+)$/i.exec(s))) {
    const prev = last?.ifTop;
    if (!prev) return null;
    if (prev.pris !== undefined && !prev.filtre) return { cond: { pris: !prev.pris }, suite: m[1]! };
    // « If it's a land card, you may … . Otherwise, … » : seulement si la carte n'est pas un terrain ; ce « may » doit être sans suite.
    if (prev.pris === undefined && prev.filtre && !prev.non) return { cond: { ...prev, non: true }, suite: m[1]! };
    return null;
  }
  if ((m = /^if (?:it's|it is|it was|that card is|that card was|the revealed card is|the milled card (?:is|was)) (not )?(?:an? )?([^,]+(?:, [^,]+)*? cards?(?: [^,]+)?), (.+)$/i.exec(s)) || (m = /^if it (isn't) an? ([^,]+(?:, [^,]+)*? card), (.+)$/i.exec(s))) {
    if (!etat.une) return null;
    const filtre = filtreCarte(m[2]!.replace(/^an? (?=cards?\b)/i, ""), etat.x);
    return filtre && { cond: { filtre, ...(m[1] ? { non: true } : {}) }, suite: m[3]! };
  }
  // Candles of Leng : « If it has the same name as a card in your graveyard, … ».
  if ((m = /^if (?:it|that card) has the same name as ([^,]+), (.+)$/i.exec(s)) && etat.une) {
    const groupe = groupeDeNoms(m[1]!);
    return groupe && { cond: { filtre: [{ nomParmi: groupe }] }, suite: m[2]! };
  }
  if ((m = /^if it's (legendary|historic|a permanent card), (.+)$/i.exec(s)) && etat.une) return { cond: { filtre: [{ mots: [m[1]!.replace(/^a | card$/g, "").toLowerCase()] }] }, suite: m[2]! };
  if ((m = /^if (?:it|that card) shares a (creature|card) type with (~|this creature|that permanent|that creature|that spell), (.+)$/i.exec(s)) && etat.une) {
    const soi = /^(?:~|this)/i.test(m[2]!);
    if (/card/i.test(m[1]!)) return soi ? null : { cond: { filtre: [{ typeCarte: "event" }] }, suite: m[3]! };
    return { cond: { filtre: [{ typeCreature: soi ? "self" : "event" }] }, suite: m[3]! };
  }
  if ((m = /^if (?:its|that card's) mana value is (.+? or (?:less|greater)|less than or equal to [^,]+|equal to [^,]+), (.+)$/i.exec(s)) && etat.une) {
    const mv = borne(m[1]!, etat.x);
    return mv && { cond: { filtre: [{ mv }] }, suite: m[2]! };
  }
  if ((m = /^if (?:an?|at least one|one or more) ([^,]+?(?:, [^,]+)*? cards?|cards? named [^,]+?) (?:is|was|are|were) (revealed|milled|exiled) this way, (.+)$/i.exec(s))) {
    const filtre = filtreCarte(m[1]!, etat.x);
    // « You may reveal that card. If an instant card is revealed this way » : seulement s'il l'a révélée.
    const src = sourceDe(c);
    const choix = /revealed/i.test(m[2]!) && src?.type === "topLook" && src.how === "look";
    return filtre && { cond: { filtre, ...(choix ? { pris: true } : { parmi: true }) }, suite: m[3]! };
  }
  if ((m = /^if you (?:put|revealed|reveal) an? (?:([^,]+?) )?card (?:into your hand |onto the battlefield )?this way, (.+)$/i.exec(s)) && dernierTop?.type === "topTake") {
    const filtre = m[1] ? filtreCarte(`${m[1]} card`, etat.x) : undefined;
    return filtre === null ? null : { cond: { ...(filtre ? { filtre } : {}), pris: true }, suite: m[2]! };
  }
  if ((m = /^if you do, (.+)$/i.exec(s)) && estTop(last) && ("may" in last! && last.may)) return { cond: { pris: true }, suite: m[1]! };
  if ((m = /^if you (?:don't|didn't|do not|can't)(?: (?:put|reveal) (?:a|the|that|any) cards?(?: (?:into your hand|onto the battlefield))?(?: this way)?| put it (?:into your hand|onto the battlefield))?, (.+)$/i.exec(s)) && dernierTop && dernierTop.type !== "topLook" && dernierTop.type !== "topRest") return { cond: { pris: false }, suite: m[1]! };
  // Le reste a été rangé entre-temps : « Put the rest on the bottom … . If you didn't put a card into your hand this way, … ».
  if ((m = /^if you didn't put (?:a|any) cards? (?:into your hand|onto the battlefield) this way, (.+)$/i.exec(s)) && dernierTop?.type === "topRest" && c.result.effects.some((e) => e.type === "topTake")) return { cond: { pris: false }, suite: m[1]! };
  return null;
}

/**
 * Intuition, Gifts Ungiven : « Target opponent chooses one. », « An opponent chooses two of those cards. » ; Animal Magnetism : « … chooses a creature card from
 * among them. » : les cartes sont mises à part, la phrase suivante les range (« Put that card … and the rest … »).
 */
function lireChoixAdverse(s: string, c: Lecture, etat: Etat): boolean {
  const m = /^(target opponent|an opponent) chooses (.+)$/i.exec(s);
  if (!m || c.group || !etat.regard) return false;
  const lue = lirePrise(/ cards? from among /i.test(m[2]!) ? `reveal ${m[2]!}` : `reveal ${m[2]!.replace(/ of (?:them|those cards)$/i, "")} of those cards`, etat);
  const prise = lue?.length === 1 && lue[0]!.type === "topTake" ? lue[0] : null;
  if (!prise || prise.to || prise.may || prise.max === "all" || prise.max === "any") return false;
  const { reveal: _r, ...reste } = prise;
  const suite = c.sentences[c.index + 1] ?? "";
  c.result.effects.push({ ...reste, chooser: { joueur: /^target/i.test(m[1]!) ? { target: c.target(playerTarget("target opponent")) } : { choix: "adversaire" } }, ...(/^put (?:that card|the chosen cards?|those cards) (?:into your hand|onto the battlefield)\b/i.test(suite) ? { moinsChere: true as const } : {}) });
  return true;
}

/** « repeat this process » reprend au regard (ou à la meule) qui précède. */
function ajouter(c: Lecture, effets: Effect[]): void {
  const src = sourceDe(c);
  const from = src ? c.result.effects.indexOf(src) : 0;
  c.result.effects.push(...effets.map((e) => (e.type === "repeatProcess" ? { ...e, from } : e)));
}

/** Tête : « look at / reveal the top … » ou « reveal cards from the top … until … ». */
function lireTete(s0: string, c: Lecture): boolean {
  const { result } = c;
  let s = s0;
  let m: RegExpExecArray | null;
  let may = false;
  let sujet: string | undefined;
  if ((m = /^(you|target player|target opponent|that player|defending player|each player|each opponent|they) (may )?(?=reveals?\b|looks? at\b)/i.exec(s))) {
    may = !!m[2];
    sujet = m[1]!.toLowerCase();
    if (may && sujet !== "you") return false;
    s = s.slice(m[0].length);
  }
  let who: Who = "you";
  const biblio = (poss: string): Who | null => {
    const p = poss.toLowerCase();
    if (sujet && sujet !== "you") {
      if (p !== "their") return null;
      if (/^target/.test(sujet)) return { target: c.target(playerTarget(sujet)) };
      return sujet === "each player" ? "all" : sujet === "each opponent" ? "opponents" : sujet === "defending player" ? "defending" : "event";
    }
    if (p === "your") return "you";
    if (p === "target player's" || p === "target opponent's") return { target: c.target(playerTarget(p)) };
    if (p === "that player's" || p === "their") {
      const src = dernier(result.effects, (e) => "who" in e && !!e.who && typeof e.who === "object" && "target" in e.who) as { who: Who } | undefined;
      return src ? src.who : "event";
    }
    if (p === "defending player's") return "defending";
    if (p === "each opponent's") return "opponents";
    return null;
  };
  const POSS = "(your|their|that player's|target player's|target opponent's|defending player's|each opponent's)";
  const how = (v: string) => (/^reveal/i.test(v) ? ("reveal" as const) : ("look" as const));
  const quantite = (mot: string, ou: string | undefined): Amount | null => {
    if (/^X$/i.test(mot)) return ou ? quantityOf(ou, -1) : "X";
    if (/^an?$/i.test(mot)) return 1;
    const n = amount(mot);
    return typeof n === "number" && Number.isNaN(n) ? null : n;
  };
  const pousser = (e: Omit<Regard, "type">, suite?: string): boolean => {
    const avant = result.effects.length;
    const choixType = result.effects.length === 0 && c.sentences.slice(0, c.index).some((t) => /^choose a creature type\.?$/i.test(t.trim()));
    result.effects.push({ type: "topLook", ...e, ...(choixType ? { choixType: true } : {}), ...(may ? { may: true } : {}) });
    if (!suite) return true;
    const lue = lireSuite(suite, c, etatDe(c)!);
    if (!lue) {
      result.effects.splice(avant);
      return false;
    }
    result.effects.push(...lue);
    return true;
  };
  // Cursed Scroll : « reveal a card at random from your hand ».
  if (sujet === undefined && !may && /^reveal a card at random from your hand$/i.test(s)) return pousser({ who: "you", count: 1, how: "reveal", mainAuHasard: true });
  // Planeswalker's Fury, Singe-Mind Ogre : « Target opponent reveals a card at random from their hand ».
  if (sujet !== "you" && (m = /^reveals? a card at random from their hand(?:,? (?:and|then) (.+))?$/i.exec(s))) {
    const w = biblio("their");
    // « …, then loses life equal to that card's mana value » : le même joueur, sous-entendu.
    return w !== null && pousser({ who: w, count: 1, how: "reveal", mainAuHasard: true }, m[1]?.replace(/^(?=loses |discards |gains )/i, "that player "));
  }
  // « reveal cards from the top of your library until you reveal a creature card with … [, where X is …] ».
  if ((m = new RegExp(`^(reveals?) cards from the top of ${POSS} library until (?:you|they|that player) reveals? (an?|${NOMBRE}) (.+? cards?(?: (?:with|that|of) .+?)?)(?:, where X is (.+))?$`, "i").exec(s))) {
    const w = biblio(m[2]!);
    const count = quantite(m[3]!, m[5]);
    const until = filtreCarte(m[4]!);
    if (w === null || count === null || !until) return false;
    return pousser({ who: w, count, how: "reveal", until });
  }
  if ((m = new RegExp(`^(looks? at|reveals?) (?:the top (card|(${NOMBRE}) cards)|(that many) cards from the top|a number of cards from the top) of ${POSS} library(?: equal to ([^,]+))?(?:, where X is (.+?))?(?:,? and (.+))?$`, "i").exec(s))) {
    const w = biblio(m[5]!);
    if (w === null) return false;
    who = w;
    const count: Amount | null = m[4] ? { q: { eventAmount: true } } : m[6] ? quantityOf(m[6], -1) : m[2] ? (/^card$/i.test(m[2]) ? 1 : quantite(m[3]!, m[7])) : null;
    if (count === null || (m[6] && m[2])) return false;
    return pousser({ who, count, how: how(m[1]!) }, m[8]);
  }
  return false;
}

export function lireDessus(c: Lecture): boolean {
  if (!c.options.dessus) return false;
  const s = c.s.trim().replace(/^then,? /i, "");
  const etat = etatDe(c);
  const illisible = () => {
    c.result.unknown.push(c.sentence);
    return true;
  };
  if (etat) {
    // « If you do, each player discards their hand, then draws four cards » : le morceau d'après « then » garde la condition (et le sujet élidé).
    const avant = c.condDessus;
    const cond = lireCondition(s, c, etat) ?? (avant && avant.index === c.index - 1 && /^[a-z]/.test(c.sentence) ? { cond: avant.cond, suite: s } : null);
    if (cond) {
      // Une condition ne porte pas sur les autres morceaux d'un découpage : la phrase doit être lue entière.
      if (c.group) return illisible();
      // « You may A. If you do, you may B. If you do, C » : la même condition deux fois de suite ne se distinguerait pas de la première.
      const precedent = c.result.effects.at(-1);
      if (cond.cond !== avant?.cond && cond.cond.pris !== undefined && precedent && "may" in precedent && precedent.may && JSON.stringify(precedent.ifTop) === JSON.stringify(cond.cond)) return illisible();
      const sujet = /^(each (?:player|opponent)|that player|you) /i.exec(cond.suite)?.[1] ?? avant?.sujet;
      const cibles = c.result.targets.length;
      const effets = lireSuite(cond.suite, c, etat) ?? (cond.cond === avant?.cond && sujet ? lireSuite(`${sujet} ${cond.suite}`, c, etat) : null);
      if (!effets) {
        c.result.targets.splice(cibles);
        return illisible();
      }
      ajouter(c, effets.map((e): Effect => (e.ifTop ? e : ({ ...(e as object), ifTop: cond.cond } as Effect))));
      c.condDessus = { index: c.index, cond: cond.cond, ...(sujet ? { sujet } : {}) };
      return true;
    }
    // « You may cast the exiled card without paying its mana cost » : celle que cet effet vient d'exiler, pas une carte exilée plus tôt avec la source.
    const dernierePrise = dernier(c.result.effects, (e) => e.type === "topTake") as Prise | undefined;
    // Bring to Light : « Search your library for … card, exile that card, then shuffle. You may cast that card … » (une seule carte trouvée par la recherche, `hits`).
    const derniereRecherche = dernier(c.result.effects, (e) => e.type === "topSearch") as { lots: { max?: number }[] } | undefined;
    const uneSeuleTrouvee = dernierePrise?.max === 1 || (dernierePrise?.hits === true && derniereRecherche?.lots.length === 1 && derniereRecherche.lots[0]!.max === 1);
    if (/^you may cast (?:it|that card|the exiled card) without paying its mana cost$/i.test(s) && dernierePrise?.to === "exile" && uneSeuleTrouvee) {
      c.result.effects.push({ type: "castFree", from: "thisWay", filter: {} });
      return true;
    }
    // « If an opponent controls more lands than you, put it onto the battlefield tapped. Otherwise, put it into your hand » : condition de jeu, vérifiée à la
    // résolution (`ifCond`). « Otherwise » reprend la même carte trouvée : la prise ne fait rien si elle est déjà partie.
    const jeu = c.group ? null : /^if ([^,]+), (put (?:it|them|that card|those cards) .+)$/i.exec(s);
    const condJeu = jeu && !c.result.effects.at(-1)?.ifCond ? parseStaticCondition(jeu[1]!) : null;
    if (condJeu) {
      const prise = lirePrise(jeu![2]!, etat);
      if (!prise) return illisible();
      ajouter(c, prise.map((e): Effect => Object.assign({}, e, { ifCond: condJeu })));
      return true;
    }
    const avantAutrement = c.result.effects.at(-1);
    const autrement = /^otherwise, (put (?:it|them|that card|those cards) .+)$/i.exec(s);
    if (autrement && avantAutrement?.type === "topTake" && avantAutrement.hits && avantAutrement.ifCond) {
      const prise = lirePrise(autrement[1]!, etat);
      if (!prise) return illisible();
      ajouter(c, prise);
      return true;
    }
    if (lireFouille(s, c) || lireChoixAdverse(s, c, etat)) return true;
    const prise = lirePrise(s, etat);
    if (prise) {
      ajouter(c, prise);
      return true;
    }
    if (/\bmana value\b|^(?:it|that creature|that permanent|that [A-Z][a-z]+) gains? /i.test(s) && /^top(?:Look|Search)$/.test(sourceDe(c)?.type ?? "")) {
      const suite = lireSuite(s, c, etat);
      if (suite) {
        ajouter(c, suite);
        return true;
      }
    }
  }
  return lireFouille(s, c) || lireTete(s, c);
}

/**
 * Corps d'une capacité déclenchée relu avec la brique : chaque « may » doit être porté par un effet de la brique (la capacité n'est pas facultative,
 * « If you don't, … » a lieu quand le joueur renonce) ; `null` sinon.
 */
export function corpsDessus(text: string) {
  if (!parleDuDessus(text)) return null;
  // « For as long as that card remains exiled, you may cast it » (Durnan) est une permission, pas un choix à la résolution.
  const nu = text.replace(/"[^"]*"/g, "").replace(/for as long as that card remains exiled, you may cast it\b/gi, "");
  const portes = nu.match(/\b(?:you|they|that player|the player|its controller|that [a-z]+'s controller|each (?:player|opponent)) may (?:search\b|cast (?:it|that card|the exiled card) without|look at|reveal (?:it|that|an?|any|up|the top|cards)|(?:put|return|exile) (?:it|that card|them|those|one|any number|up to|an? [^.]*?from among|an? [^.]*? this way))\b/gi) ?? [];
  if (portes.length !== (nu.match(/\bmay\b/gi) ?? []).length) return null;
  const r = parseSpellEffects(`${text.charAt(0).toUpperCase()}${text.slice(1)}`, "~", { dessus: true });
  return r.unknown.length === 0 && r.effects.some(estTop) ? r : null;
}
