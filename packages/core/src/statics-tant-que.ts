/**
 * Effets permanents conditionnels « … as long as … » (611.3a : appliqués en continu tant que la condition est vraie), dernier recours après
 * `parseStaticPair` et `parseStaticLine`.
 *
 * La phrase est coupée en trois morceaux, lus chacun par une brique commune : le sujet (la source, son hôte, un groupe), les prédicats
 * (« gets +2/+2, has trample, and is black » : un effet statique par prédicat, chacun dans sa couche) et la condition. « Otherwise », « instead »,
 * « an additional » et « The same is true for … » se ramènent à la même forme.
 *
 * La condition porte sur la partie (`parseStaticCondition`), ou sur l'objet lui-même (« as long as it's red ») : dans ce cas elle devient un filtre
 * lu dans l'état laissé par les couches précédentes (`ifHost.filtres`, `conditionalSelf.siSoi`), jamais l'état imprimé.
 */
import { filterHooks, type PermFilter, type StaticAbility, type StaticCondition } from "./statics-types.js";
import { parseStaticCondition } from "./statics-conditions.js";
import { parsePermanentGroup, quotedGrants } from "./statics-filtres.js";
import { isCreatureSubtype } from "./statics-couts.js";
import { stripAbilityWord } from "./text.js";

type Attachee = Extract<StaticAbility, { kind: "attached" }>;
type Soi = Extract<StaticAbility, { kind: "conditionalSelf" }>;
type Lire = (ligne: string) => StaticAbility | null;

/** Ce que demande une condition : l'état de la partie vu de la source, vu de l'hôte (« its controller »), et des filtres sur l'objet (chaque groupe : l'un des filtres). */
interface Garde {
  partie: StaticCondition[];
  hote: StaticCondition[];
  objet: { filtres: PermFilter[]; not?: true }[];
}
const TOUJOURS: StaticCondition = { kind: "all", conds: [] };
const toutes = (conds: StaticCondition[]): StaticCondition => (conds.length === 1 ? conds[0]! : { kind: "all", conds });

const COULEUR = "white|blue|black|red|green|colorless|multicolored";
const pluriel = (np: string): string => np.replace(/(\S+)$/, (w) => (/[^aeiou]y$/.test(w) ? w.replace(/y$/, "ies") : /s$/.test(w) ? w : `${w}s`));

/** « red », « untapped », « a Human or an Angel », « an artifact creature » : l'un de ces filtres. */
function filtresDe(desc: string): PermFilter[] | null {
  const d = desc.trim();
  if (/^face[ -]down$/i.test(d)) return [{ types: [], whose: "all", faceDown: true }];
  if (/^blocking$/i.test(d)) return [{ types: [], whose: "all", blocking: true }];
  if (/^(?:enchanted|equipped|modified|attacking|tapped|untapped|legendary)$/i.test(d)) return un(`${d} permanents`, "all");
  if (new RegExp(`^(?:${COULEUR})(?:,? or (?:${COULEUR}))*$`, "i").test(d)) return plusieurs(d.split(/,? or /i).map((c) => un(`${c} permanents`, "all")));
  const chez = / you control$/i.test(d) ? "you" : "all";
  const noms = d.replace(/ you control$/i, "").split(/,? or /i);
  if (!/^an? /i.test(noms[0]!)) return null;
  return plusieurs(noms.map((n) => un(pluriel(n.replace(/^an? /i, "")), chez)));
}
const un = (groupe: string, whose: "you" | "all"): PermFilter[] | null => {
  const f = parsePermanentGroup(groupe, whose);
  return f ? [f] : null;
};
const plusieurs = (l: (PermFilter[] | null)[]): PermFilter[] | null => (l.every((x): x is PermFilter[] => !!x) ? l.flat() : null);

const MOTS_CLES_D_ETAT = /^(?:flying|reach|trample|haste|vigilance|menace|deathtouch|lifelink|first strike|double strike|defender|hexproof|indestructible|shadow|fear|intimidate)$/i;

/** Une condition simple. `sujet` : l'objet que désignent « it » et « ~ » (la source elle-même, ou son hôte : « ~ » reste alors la source). */
function lireSimple(texte: string, sujet: "soi" | "hote"): Garde | null {
  const vide: Garde = { partie: [], hote: [], objet: [] };
  let t = texte.trim();
  // « enchanted creature », « equipped creature » : l'hôte ; « its controller controls … » : vu de lui.
  if (sujet === "hote") {
    if (/^it(?:'s| is) (?:not )?your turn$/i.test(t)) return { ...vide, partie: [parseStaticCondition(t)!] };
    let m: RegExpExecArray | null;
    if ((m = /^(you|another player) controls? (?:enchanted|equipped) (?:creature|permanent|artifact|land)$/i.exec(t))) return { ...vide, objet: [{ filtres: [{ types: [], whose: "you" }], ...(/^you$/i.test(m[1]!) ? {} : { not: true as const }) }] };
    t = t.replace(/^(?:enchanted|equipped) (?:creature|permanent|artifact|land)\b/i, "it").replace(/ (?:enchanted|equipped) (?:creature|permanent|artifact|land)$/i, " it").replace(/^this (?:aura|equipment)\b/i, "~");
    if (/^its controller (?:controls|has) /i.test(t)) {
      const c = parseStaticCondition(t.replace(/^its controller controls /i, "you control ").replace(/^its controller has /i, "you have ").replace(/\btheir\b/i, "your"));
      return c ? { ...vide, hote: [c] } : null;
    }
    if (!/\bit\b|^it's /i.test(t) || /^(?:~|there)\b/i.test(t)) {
      const c = parseStaticCondition(t.replace(/^~ entered this turn$/i, "it entered this turn"));
      return c ? { ...vide, partie: [c] } : null;
    }
  } else t = t.replace(/^(?:~|he|she|this (?:creature|permanent|vehicle|artifact|enchantment))(?='s | is | isn't | has | entered | attacked )/i, "it");
  const etat = /^it(?:'s| is) (not )?(.+)$/i.exec(t) ?? /^it (isn't) (.+)$/i.exec(t);
  if (etat) {
    const filtres = filtresDe(etat[2]!);
    if (filtres) return { ...vide, objet: [{ filtres, ...(etat[1] ? { not: true as const } : {}) }] };
  }
  const a = /^it has ([a-z ]+)$/i.exec(t);
  if (a && MOTS_CLES_D_ETAT.test(a[1]!)) return { ...vide, objet: [{ filtres: [{ types: [], whose: "all", withKeyword: { keywords: [a[1]!.toLowerCase()] } }] }] };
  const c = parseStaticCondition(t) ?? parseStaticCondition(t.replace(/^it\b/i, "~"));
  return c ? (sujet === "hote" ? { ...vide, hote: [c] } : { ...vide, partie: [c] }) : null;
}

/** Une condition, ou plusieurs reliées par « and » (« it's blocking and you control a snow land », « ~ is enchanted, equipped, and has a counter on it »). */
function lireGarde(texte: string, sujet: "soi" | "hote"): Garde | null {
  const seule = lireSimple(texte, sujet);
  if (seule) return seule;
  const t = texte.trim().replace(/^(~|it) is ([a-z]+), ([a-z]+), and has /i, "$1 is $2 and $1 is $3 and $1 has ");
  for (let i = t.indexOf(" and "); i >= 0; i = t.indexOf(" and ", i + 1)) {
    const x = lireSimple(t.slice(0, i), sujet);
    const y = x && lireGarde(t.slice(i + 5), sujet);
    if (x && y) return { partie: [...x.partie, ...y.partie], hote: [...x.hote, ...y.hote], objet: [...x.objet, ...y.objet] };
  }
  return null;
}

/** La négation (« Otherwise, … ») : seulement d'une condition faite d'un seul morceau. */
function nier(g: Garde): Garde | null {
  if (g.partie.length + g.hote.length + g.objet.length !== 1) return null;
  const non = (l: StaticCondition[]) => l.map((cond): StaticCondition => ({ kind: "not", cond }));
  return { partie: non(g.partie), hote: non(g.hote), objet: g.objet.map((o) => (o.not ? { filtres: o.filtres } : { filtres: o.filtres, not: true as const })) };
}

const surSoi = (st: Soi, g: Garde): Soi => ({ ...st, condition: toutes([...g.partie, ...g.hote]), ...(g.objet.length > 0 ? { siSoi: g.objet } : {}) });
const surHote = (st: Attachee, g: Garde): Attachee | null =>
  g.partie.length + g.hote.length + g.objet.length === 0 ? st : st.ifHost ? null : { ...st, ifHost: { ...(g.partie.length > 0 ? { cond: toutes(g.partie) } : {}), ...(g.hote.length > 0 ? { condHote: toutes(g.hote) } : {}), ...(g.objet.length > 0 ? { filtres: g.objet } : {}) } };

const VERBE = "gets?|ha(?:s|ve)|is|are|loses?|can(?:'t)?|attacks|blocks|doesn't|must|assigns";
const COUPE = new RegExp(`,? and (?:it )?(?=(?:${VERBE}) )|, (?:it )?(?=(?:${VERBE}) )`, "i");

/** « gets +2/+2, has trample, and is black » : un texte par prédicat ; les capacités entre guillemets restent entières. */
export function predicats(texte: string): string[] {
  const cites: string[] = [];
  const masque = texte.replace(/"[^"]*"/g, (q) => `§${cites.push(q) - 1}§`);
  // Timber Paladin : « has base power and toughness 10/10, vigilance, and trample ».
  return masque.replace(/^(has base power and toughness \d+\/\d+)(?:, | and )(?!has |is |gets |loses )/i, "$1, has ").split(COUPE).map((p) => p.replace(/§(\d+)§/g, (_, i: string) => cites[Number(i)]!).trim()).filter(Boolean);
}

/** « a Dragon with base power and toughness 4/4, flying, and "…" », « a 7/7 Dragon God creature with flying » : les types de créature sont remplacés (205.1a). */
function devientCreature(p: string): Partial<Soi> | null {
  const m = /^is an? (?:(\d+)\/(\d+) )?((?:[A-Z][a-z]+ ?)+?)(?: ?(creature))?(?: with (?:base power and toughness (\d+)\/(\d+)(?:,? and |, |$))?(.*))?$/.exec(p);
  if (!m) return null;
  const subtypes = m[3]!.trim().split(" ");
  if (!subtypes.every((s) => isCreatureSubtype(s)) || (m[4] === undefined && m[5] === undefined)) return null;
  const suite = m[7] ? filterHooks.formeEnPlus?.(`has ${m[7]}`, true) : {};
  if (!suite) return null;
  const pt = m[1] ? [m[1], m[2]!] : m[5] ? [m[5], m[6]!] : null;
  return {
    setTypes: { types: ["Creature"], subtypes, ...(m[4] ? {} : { typesDeCreature: true as const }) },
    ...(pt ? { basePT: { power: parseInt(pt[0]!, 10), toughness: parseInt(pt[1]!, 10) } } : {}),
    keywords: suite.keywords ?? [],
    ...(suite.abilities ? { grantText: suite.abilities } : {}),
  };
}

const LETTRES: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
/** « ward {1} », « firebending 2 » : une capacité donnée en texte. */
const enTexte = (p: string): string | null => {
  const m = /^ha(?:s|ve) (ward (?:\{[^}]+\})+|firebending \d+)$/i.exec(p);
  return m ? m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1) : null;
};

/** Un prédicat de la source, sans sa condition. */
function predicatDeSoi(p: string, lire: Lire): Soi[] | null {
  const nu: Soi = { kind: "conditionalSelf", condition: TOUJOURS, power: 0, toughness: 0, keywords: [] };
  const couleur = /^is (white|blue|black|red|green)$/i.exec(p);
  if (couleur) return [{ ...nu, colors: [LETTRES[couleur[1]!.toLowerCase()]!] }];
  // Un Véhicule, un artefact : « it's an artifact creature » garde ses autres types (205.1b).
  const objet = /^is an artifact creature(?: with power and toughness each equal to its mana value)?$/i.exec(p);
  if (objet) return / with /.test(p) ? null : [{ ...nu, addCardTypes: ["Artifact", "Creature"] }];
  // Rusted Relic : « is a 5/5 Golem artifact creature » (205.1b).
  const relique = /^is an? (\d+)\/(\d+) ([A-Z][a-z]+) artifact creature$/.exec(p);
  if (relique) return isCreatureSubtype(relique[3]!) ? [{ ...nu, basePT: { power: parseInt(relique[1]!, 10), toughness: parseInt(relique[2]!, 10) }, addCardTypes: ["Artifact", "Creature"], addTypes: [relique[3]!] }] : null;
  // Pristine Angel : « has protection from artifacts and from each color ».
  const protege = /^has protection from ([a-z]+) and from ([a-z ]+)$/i.exec(p);
  if (protege) return [{ ...nu, keywords: [protege[1]!, protege[2]!].map((x) => `protection from ${x.toLowerCase()}`) }];
  const texte = enTexte(p);
  if (texte) return [{ ...nu, grantText: [texte] }];
  const forme = devientCreature(p);
  if (forme) return [{ ...nu, ...forme }];
  // « gets +X/+0, where X is … », « gets +1/+1 for each … » : le bonus d'un décompte.
  if (/^gets? /i.test(p) && (/\bX\b/.test(p) || / for each /i.test(p))) {
    const st = lire(`~ ${p}`);
    return st?.kind === "selfPump" ? [{ ...nu, power: st.power, toughness: st.toughness, perCount: st.count }] : attributsDe(lire(`Enchanted creature ${p}`), nu);
  }
  const st = lire(`As long as it's your turn, ~ ${p}`);
  if (st?.kind === "conditionalSelf") return [st];
  return attributsDe(lire(`Enchanted creature ${p}`), nu) ?? enFormeEnPlus(p, nu);
}

/** Les champs qu'un prédicat lu pour un hôte partage avec la source. */
function attributsDe(st: StaticAbility | null, nu: Soi): Soi[] | null {
  if (st?.kind !== "attached" || st.ifHost || st.loseAll || st.lose || st.ifCreature || st.everyCreatureType || st.chosenNameType) return null;
  const { power, toughness, keywords, perCount, basePT, addTypes, addCardTypes, grantText } = st;
  return [{ ...nu, power, toughness, keywords, ...(perCount ? { perCount } : {}), ...(basePT ? { basePT } : {}), ...(addTypes ? { addTypes } : {}), ...(addCardTypes ? { addCardTypes } : {}), ...(grantText ? { grantText } : {}) }];
}

function enFormeEnPlus<T extends Soi | Attachee>(p: string, nu: T): T[] | null {
  const f = filterHooks.formeEnPlus?.(p, true);
  if (!f || f.terrain || f.auChoix || f.sansTypes || f.remplace || (f.perdTout && nu.kind !== "attached")) return null;
  if (f.base && ("compte" in f.base || typeof f.base.power !== "number" || typeof f.base.toughness !== "number")) return null;
  return [
    {
      ...nu,
      keywords: f.keywords ?? [],
      power: f.bonus?.power ?? 0,
      toughness: f.bonus?.toughness ?? 0,
      ...(f.subtypes ? { addTypes: f.subtypes } : {}),
      ...(f.types ? { addCardTypes: f.types } : {}),
      ...(f.legendary ? { legendary: true as const } : {}),
      ...(f.addColors ? { addColors: f.addColors } : {}),
      ...(f.setColors ? { setColors: f.setColors } : {}),
      ...(f.base ? { basePT: f.base as { power: number; toughness: number } } : {}),
      ...(f.perdTout ? { loseAll: true } : {}),
      ...(f.abilities ? { grantText: f.abilities } : {}),
    },
  ];
}

/** Un prédicat de l'hôte, sans sa condition. */
function predicatDeLHote(p: string, lire: Lire): StaticAbility[] | null {
  const nu: Attachee = { kind: "attached", keywords: [], power: 0, toughness: 0 };
  const texte = enTexte(p);
  if (texte) return [{ ...nu, grantText: [texte] }];
  // Rune of Might : « it has "Equipped creature gets +1/+1 and has trample." » : le bonus va au porteur de l'Équipement enchanté.
  const q = /"$/.test(p) ? quotedGrants(p) : null;
  if (q && !q.rest && q.quotes.length === 1) {
    const cite = q.quotes[0]!.replace(/\.$/, "");
    if (/^equipped creature /i.test(cite)) {
      const st = lire(cite);
      return st?.kind === "attached" && !st.ifHost ? [{ ...st, viaEquipement: true }] : null;
    }
    // Giant's Amulet : « "This creature has hexproof as long as it's untapped" » : la même condition, sur l'hôte.
    if (/^(?:this creature|~) .+ as long as /i.test(cite)) return lirePhrase(cite.replace(/^(?:this creature|~) /i, "Equipped creature "), lire);
  }
  if (/^(?:enchanted|equipped) creature doesn't untap/i.test(`enchanted creature ${p}`)) return null;
  const st = lire(`Enchanted creature ${p}`);
  if (st?.kind === "attached") return [st];
  if (st) return null;
  return enFormeEnPlus(p, nu);
}

/** Tous les prédicats d'un sujet, avec leur condition. */
function poser(sujet: "soi" | "hote", texte: string, g: Garde, lire: Lire): StaticAbility[] | null {
  const lireUn = (p: string): StaticAbility[] | null => {
    const lus: StaticAbility[] | null = sujet === "soi" ? predicatDeSoi(p, lire) : predicatDeLHote(p, lire);
    if (!lus) return null;
    const out = lus.map((st) => (st.kind === "conditionalSelf" ? surSoi(st, g) : st.kind === "attached" ? surHote(st, g) : null));
    return out.every((x): x is Soi | Attachee => !!x) ? out : null;
  };
  const entier = lireUn(texte);
  if (entier) return entier;
  const parts = predicats(texte);
  if (parts.length < 2) return null;
  const lus = parts.map(lireUn);
  return lus.every((x): x is StaticAbility[] => !!x) ? lus.flat() : null;
}

const SOI = /^(?:~|it|he|she|this (?:creature|vehicle|permanent|artifact|enchantment))(?='s | )/i;
const HOTE = /^(?:enchanted|equipped) (?:creature|permanent|artifact|land)(?='s | )/i;
const etre = (p: string): string => p.trim().replace(/^'s /i, "is ");

/** Un corps complet (« ~ gets +1/+0 and other Zombies you control have menace ») sous une condition. `it` : l'objet que désigne « it ». */
function corpsSous(corps: string, texteCondition: string, it: "soi" | "hote", lire: Lire): StaticAbility[] | null {
  const c = corps.trim();
  const sujet = HOTE.test(c) ? "hote" : SOI.test(c) ? (/^(?:it|he|she)\b/i.test(c) ? it : "soi") : null;
  if (sujet) {
    const pred = etre(c.replace(sujet === "hote" && HOTE.test(c) ? HOTE : SOI, ""));
    const g = lireGarde(texteCondition, sujet);
    const lus = g && !/^and /i.test(pred) ? poser(sujet, pred.replace(/\ban additional (?=[+-]\d)/i, ""), g, lire) : null;
    if (lus) return lus;
    // Vampire Nocturnus, Tsagan : la source, puis un groupe.
    const et = /^and ((?:other )?.+? you control) (.+)$/i.exec(pred);
    if (et) return deux(corpsSous(`~ ${et[2]!.replace(/\bget\b/i, "gets").replace(/\bhave\b/gi, "has")}`, texteCondition, it, lire), corpsSous(`${et[1]!} ${et[2]!}`, texteCondition, it, lire));
    const puis = /^(.+?),? and ((?:other |each )?[A-Za-z ]+? you control (?:gets?|ha(?:s|ve)) .+)$/i.exec(pred);
    return puis ? deux(corpsSous(`~ ${puis[1]!}`, texteCondition, it, lire), corpsSous(puis[2]!, texteCondition, it, lire)) : null;
  }
  // Homicidal Seclusion : « As long as you control exactly one creature, that creature gets … » : toutes tes créatures, puisqu'il n'y en a qu'une.
  const seule = /^you control exactly one creature$/i.test(texteCondition) && /^that creature (.+)$/i.exec(c);
  if (seule) return corpsSous(`creatures you control ${seule[1]!.replace(/\bgets\b/i, "get").replace(/\bhas\b/gi, "have")}`, texteCondition, it, lire);
  // Thorin : « artifacts and creatures you control have ward {1} » (un permanent des deux types ne l'a qu'une fois : le même groupe).
  const paire = /^(artifacts) and (creatures) you control (.+)$/i.exec(c);
  // Earth Surge : « Each land gets +2/+2 as long as it's a creature » : le groupe, réduit à ceux qui le sont.
  const quiEst = /^it's a creature$/i.test(texteCondition.trim()) ? /^each ([a-z]+)((?: you control)?) gets ([+-]\d+\/[+-]\d+)$/i.exec(c) : null;
  if (quiEst) {
    const st = lire(`${quiEst[1]!.charAt(0).toUpperCase()}${quiEst[1]!.slice(1)} creatures${quiEst[2]!} get ${quiEst[3]!}`);
    return st?.kind === "anthem" ? [st] : null;
  }
  let st = lire(paire ? `Creatures you control ${paire[3]!}` : dessusDeBibliotheque(c.charAt(0).toUpperCase() + c.slice(1)));
  if (!st) return null;
  if (paire) {
    const [creature] = st.kind === "anthem" ? st.filters : [];
    if (st.kind !== "anthem" || !creature || st.filters.length !== 1) return null;
    st = { ...st, filters: [{ types: [], anyOf: [{ types: ["artifact"], whose: "you" }, { types: ["creature"], whose: "you" }], whose: "you" }] };
  }
  const g = lireGarde(texteCondition, "soi");
  if (!g) return null;
  // Une condition sur la source elle-même (« as long as ~ is untapped ») : vue de la partie.
  const conds = [...g.partie, ...g.hote];
  if (g.objet.length > 0) {
    const etat = parseStaticCondition(texteCondition);
    if (!etat || etat.kind === "selfSubtype") return null;
    conds.splice(0, conds.length, etat);
  }
  if (st.kind === "anthem") return st.when || st.condition ? null : [{ ...st, when: toutes(conds) }];
  if (st.kind === "layered") return st.when ? null : [{ ...st, when: toutes(conds) }];
  return sousCondition(st, toutes(conds));
}
/** « play the top card of your library », « play cards from the top of your library » : jouer un terrain ou lancer un sort de là. */
const dessusDeBibliotheque = (c: string): string => c.replace(/^You may play (?:the top card|cards from the top) of your library$/i, "You may play lands and cast spells from the top of your library");

/** Les autres effets statiques qui savent porter une condition : elle est vérifiée là où ils s'appliquent. */
function sousCondition(st: StaticAbility, when: StaticCondition): StaticAbility[] | null {
  switch (st.kind) {
    case "triggerDoubler":
    case "equipCost":
    case "flashFor":
    case "playFromTop":
    case "extraLandPlays":
    case "othersEnterWithCounters":
    case "opponentsCantCastOnYourTurn":
    case "costReduction":
    case "attackTax":
    case "blockTax":
    case "damageModify":
    case "lifeGainReplace":
    case "drawReplace":
      return st.when ? null : [{ ...st, when }];
    default:
      return null;
  }
}
const deux = (a: StaticAbility[] | null, b: StaticAbility[] | null): StaticAbility[] | null => (a && b ? [...a, ...b] : null);

/** « As long as C, B » : la virgule qui sépare la condition du corps est la première pour laquelle les deux se lisent. */
function conditionDevant(phrase: string, it: "soi" | "hote", lire: Lire): { lus: StaticAbility[]; condition: string } | null {
  const m = /^(during your turn, )?as long as (.+)$/i.exec(phrase);
  if (!m) return null;
  const reste = m[2]!;
  for (let i = reste.indexOf(", "); i >= 0; i = reste.indexOf(", ", i + 1)) {
    const condition = reste.slice(0, i);
    if ((condition.match(/"/g) ?? []).length % 2) return null;
    const hote = /\b(?:enchanted|equipped) (?:creature|permanent|artifact|land)\b/i.test(condition) ? "hote" : it;
    const lus = corpsSous(reste.slice(i + 2), m[1] ? `${condition} and it's your turn` : condition, hote, lire);
    if (lus) return { lus, condition };
  }
  return null;
}

/** « B as long as C » : aussi une suite de morceaux qui ont chacun leur condition (Tek, Tribal Golem). */
function conditionDerriere(phrase: string, it: "soi" | "hote", lire: Lire): { lus: StaticAbility[]; condition: string } | null {
  const morceaux = phrase.split(/ as long as /i);
  if (morceaux.length < 2) return null;
  if (morceaux.length === 2) {
    const lus = corpsSous(morceaux[0]!, morceaux[1]!, HOTE.test(morceaux[0]!) ? "hote" : it, lire);
    return lus && { lus, condition: morceaux[1]! };
  }
  const sujet = HOTE.exec(phrase)?.[0] ?? SOI.exec(phrase)?.[0];
  if (!sujet) return null;
  const lus: StaticAbility[] = [];
  let corps = morceaux[0]!.slice(sujet.length).trim();
  let verbe = "";
  for (const m of morceaux.slice(1)) {
    const suite = m === morceaux.at(-1) ? null : /^(.+?), (?:and )?(.+)$/.exec(m);
    if (!suite && m !== morceaux.at(-1)) return null;
    verbe = /^(gets?|ha(?:s|ve)|is|can't) /i.exec(corps)?.[0] ?? verbe;
    if (!new RegExp(`^(?:${VERBE}) `, "i").test(corps)) corps = `${verbe}${corps}`;
    const st = corpsSous(`${sujet} ${corps}`, suite ? suite[1]! : m, HOTE.test(sujet) ? "hote" : "soi", lire);
    if (!st) return null;
    lus.push(...st);
    if (suite) corps = suite[2]!;
  }
  return { lus, condition: "" };
}

const lirePhrase = (phrase: string, lire: Lire): StaticAbility[] | null => conditionDerriere(phrase, "soi", lire)?.lus ?? null;

/** « The same is true for first strike, …, and vigilance » : les mots-clés que portent des cartes ou des créatures (Cairn Wanderer, Rayami, Escaped Shapeshifter). */
function memeChosePour(l: string): StaticAbility[] | null {
  const m = /^(.+)\. the same is true for (.+)$/i.exec(l);
  if (!m) return null;
  const devant = /^as long as (.+?) (?:has|with) flying(.*?), (~|it|he|she|equipped creature) has flying$/i.exec(m[1]!);
  const derriere = devant ? null : /^(~|equipped creature) has flying as long as (.+?) (?:has|with) flying(.*)$/i.exec(m[1]!);
  const [sujet, quoi] = devant ? [devant[3]!, `${devant[1]!}§${devant[2]!}`] : derriere ? [derriere[1]!, `${derriere[2]!}§${derriere[3]!}`] : [undefined, ""];
  if (!sujet) return null;
  const motsCles = ["flying", ...m[2]!.toLowerCase().split(/, and |, | and /).map((k) => k.trim()).filter(Boolean)];
  if (!motsCles.every((k) => MOTS_CLES_D_ETAT.test(k) || /^(?:landwalk|shroud|protection(?: from any color)?)$/.test(k))) return null;
  const de = /^a card exiled with (?:~|it)§$/i.test(quoi)
    ? ({ zone: "exileAvecElle" } as const)
    : /^a creature card§ is in a graveyard$/i.test(quoi)
      ? ({ zone: "cimetieres" } as const)
      : /^an exiled creature card with a blood counter on it§$/i.test(quoi)
        ? ({ zone: "exil", marqueur: "blood" } as const)
        : /^an opponent controls a creature§ not named ~$/i.test(quoi)
          ? ({ zone: "adversaires" } as const)
          : null;
  return de ? [{ kind: "motsClesDe", de, motsCles, ...(/^equipped/i.test(sujet) ? { hote: true as const } : {}) }] : null;
}

/** « ~ has all activated abilities of all creature cards in all graveyards », « … of that card » (le dessus de la bibliothèque). */
function capacitesDesCartes(l: string): StaticAbility[] | null {
  let m = /^as long as ~ is on the battlefield, it has all activated abilities of all (creature|artifact|land|enchantment) cards in (all graveyards|your graveyard)$/i.exec(l);
  if (m) return [{ kind: "imprintAbilities", activees: { zone: /^all/i.test(m[2]!) ? "cimetieres" : "tonCimetiere", type: m[1]!.toLowerCase() } }];
  m = /^as long as (the top card of your library is .+?), ~ has all activated abilities of that card$/i.exec(l);
  const when = m ? parseStaticCondition(m[1]!) : null;
  return when ? [{ kind: "imprintAbilities", activees: { zone: "dessus" }, when }] : null;
}

/** Eminence (The Ur-Dragon) : le corps est lu sans condition, et joue aussi depuis la zone de commandement. */
function eminence(l: string, lire: Lire): StaticAbility[] | null {
  const m = /^as long as ~ is in the command zone or on the battlefield, (?:other )(.+)$/i.exec(l);
  const st = m ? lire(m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1)) : null;
  return st?.kind === "costReduction" ? [{ ...st, eminence: true }] : null;
}

/** Une ligne « … as long as … » : ses effets statiques, ou `null` si un seul de ses morceaux n'est pas compris. */
export function parseTantQue(ligne: string, lire: Lire): StaticAbility[] | null {
  const l = stripAbilityWord(ligne.trim()).trim().replace(/\.$/, "").replace(/\.("?)$/, "$1");
  if (!/\bas long as\b/i.test(l) || /\bfor as long as\b/i.test(l) || /^(?:when|whenever|at|you|if|•)\b/i.test(l) || /^[^"]*:/.test(l)) return null;
  const direct = memeChosePour(l) ?? capacitesDesCartes(l) ?? eminence(l, lire);
  if (direct) return direct;
  // Les phrases, hors des guillemets.
  const phrases = l.replace(/"[^"]*"/g, (q) => q.replace(/\. /g, "\u0001")).split(/\. |(?<=\.") /).map((p) => p.replace(/\u0001/g, ". ").trim());
  const out: StaticAbility[] = [];
  let it: "soi" | "hote" = "soi";
  let avant: { condition: string; sujet: "soi" | "hote" } | null = null;
  for (const phrase of phrases) {
    if (HOTE.test(phrase) || / controls? (?:enchanted|equipped) (?:creature|permanent)\b/i.test(phrase) || /^as long as (?:enchanted|equipped) /i.test(phrase)) it = "hote";
    // Giant's Amulet : la condition est dans la capacité citée.
    if (HOTE.test(phrase) && !/ as long as /i.test(phrase.replace(/"[^"]*"/g, ""))) {
      const lus = poser("hote", etre(phrase.replace(HOTE, "")), { partie: [], hote: [], objet: [] }, lire);
      if (!lus) return null;
      out.push(...lus);
      continue;
    }
    const sinon: RegExpExecArray | null = /^otherwise, (.+)$/i.exec(phrase);
    if (sinon) {
      const g: Garde | null = avant ? lireGarde(avant.condition, avant.sujet) : null;
      const non = g && nier(g);
      const corps = sinon[1]!;
      // Dog Umbra : « Otherwise, this Aura has … » ne parle pas de l'hôte.
      if (!non || !SOI.test(corps) || (it === "hote" && !/^it\b/i.test(corps))) return null;
      const lus = poser(it, etre(corps.replace(SOI, "")), non, lire);
      if (!lus) return null;
      out.push(...lus);
      continue;
    }
    // So Tiny : « Enchanted creature gets -2/-0. It gets -6/-0 instead as long as C » : l'un ou l'autre.
    const plutot: RegExpExecArray | null = /^(?:it|~) (.+?) instead as long as (.+)$/i.exec(phrase);
    if (plutot) {
      const g = lireGarde(plutot[2]!, it);
      const non = g && nier(g);
      const lus = g && poser(it, plutot[1]!, g, lire);
      const premier = out.pop();
      if (!lus || !non || out.length > 0) return null;
      const nie = premier?.kind === "attached" ? surHote(premier, non) : null;
      if (!nie) return null;
      out.push(nie, ...lus);
      continue;
    }
    const lu: { lus: StaticAbility[]; condition: string } | null = conditionDevant(phrase, it, lire) ?? conditionDerriere(phrase, it, lire);
    if (lu) {
      avant = { condition: lu.condition, sujet: it };
      out.push(...lu.lus);
      continue;
    }
    // Une première phrase sans condition (« Equipped creature gets +1/+1. As long as it's red, … »).
    const st: StaticAbility | null = / as long as |^as long as /i.test(phrase) ? null : lire(phrase);
    if (!st || (st.kind !== "attached" && st.kind !== "anthem")) return null;
    out.push(st);
  }
  return out.length > 0 ? out : null;
}
