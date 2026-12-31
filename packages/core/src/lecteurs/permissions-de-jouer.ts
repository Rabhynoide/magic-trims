/**
 * Permissions de jouer des cartes hors de la main (601.3, 305.1), lues en morceaux : quand (« Once during each of your turns », « During your turn »), quoi
 * (« play lands », « cast Aura and Equipment spells »), d'où (dessus de la bibliothèque, cimetière, cartes exilées avec la source) et à quel prix en plus
 * (« by sacrificing a creature in addition to paying their other costs »). Et la carte qui se lance elle-même du cimetière ou de l'exil.
 * Exécution : `permissions-de-jouer.ts` (à côté de `topPlayOption` / `graveyardPlayOption`), `castAltGrant` pour « without paying its mana cost ».
 */
import { isCreatureSubtype } from "../statics-couts.js";
import { parseStaticCondition } from "../statics-conditions.js";
import { parseNombre } from "../statics-decomptes.js";
import { parseCount, singularSubtype } from "../statics-filtres.js";
import { NUMBER_WORDS } from "../text.js";
import { filterHooks, type AvecPermission, type SortPermis, type StaticAbility } from "../statics-types.js";
import type { AdditionalCost } from "../effects-types-sorts.js";

type Permission = Extract<StaticAbility, { kind: "permissionDeJouer" }>;

const TYPES = /^(?:artifact|creature|enchantment|instant|sorcery|planeswalker|battle|land)$/i;
/** « three » → 3 ; « 4 » → 4. */
const nombre = (t: string): number => NUMBER_WORDS[t.toLowerCase()] ?? (parseInt(t, 10) || 0);

const SOUS_TYPES = /^(?:Aura|Equipment|Vehicle|Saga|Forest|Island|Swamp|Mountain|Plains|Cave|Gate|Desert)$/;

/** Un mot : « Dinosaur », « noncreature », « historic », « permanent », « artifact ». */
function mot(m: string): SortPermis | null {
  if (/^permanent$/i.test(m)) return { permanent: true };
  if (/^historic$/i.test(m)) return { historique: true };
  if (/^colorless$/i.test(m)) return { incolore: true };
  if (/^non[a-z]+$/i.test(m) && TYPES.test(m.slice(3))) return { sans: [m.slice(3).toLowerCase()] };
  if (TYPES.test(m)) return { types: [m.toLowerCase()] };
  const nom = singularSubtype(m);
  return /^[A-Z]/.test(m) && (SOUS_TYPES.test(m) || isCreatureSubtype(nom)) ? { sousType: SOUS_TYPES.test(m) ? m : nom } : null;
}

const reunir = (a: SortPermis, b: SortPermis): SortPermis => ({ ...a, ...b, ...(a.types || b.types ? { types: [...(a.types ?? []), ...(b.types ?? [])] } : {}) });

/** « Dinosaur creature » : tous ces mots ; « Cleric, Rogue, Warrior, and Wizard » : l'un d'eux. */
function classes(texte: string): SortPermis[] | null {
  if (!texte) return [{}];
  const lus = texte.split(/,? (?:and|or) |, /).map((p) => p.trim().split(/ /).map(mot).reduce<SortPermis | null>((a, b) => (a && b ? reunir(a, b) : null), {}));
  return lus.every((s) => !!s) ? (lus as SortPermis[]) : null;
}

/** « an Aura or Equipment spell », « Angel spells and Human spells », « spells with flash or flying », « a spell with mana value less than or equal to … ». */
function lireSortsPermis(texte: string): SortPermis[] | null {
  let t = texte.trim().replace(/^an? /i, "");
  let suite: SortPermis = {};
  let m: RegExpExecArray | null;
  let motsCles: string[] | undefined;
  if ((m = /^(.*?spells?) (?:with|that ha(?:ve|s)) a cycling ability$/i.exec(t))) {
    t = m[1]!;
    suite = { recyclage: true };
  } else if ((m = /^(.*?spells?) with (.+)$/i.exec(t))) {
    t = m[1]!;
    const w = m[2]!;
    let v: RegExpExecArray | null;
    if ((v = /^mana value (\d+) or (less|greater)$/i.exec(w))) suite = /less/i.test(v[2]!) ? { mvMax: parseInt(v[1]!, 10) } : { mvMin: parseInt(v[1]!, 10) };
    else if ((v = /^mana value less than or equal to (.+)$/i.exec(w))) {
      const count = parseCount(v[1]!) ?? parseNombre(v[1]!) ?? parseCount(v[1]!.replace(/^the number of /i, ""));
      if (!count) return null;
      suite = { mvMaxCompte: count };
    } else if (/^(?:flash|flying)(?: or (?:flash|flying))?$/i.test(w)) motsCles = w.toLowerCase().split(" or ");
    else return null;
  }
  // « Angel spells and Human spells » se lit « Angel and Human spells ».
  t = t.replace(/ spells(?= and )/gi, "");
  if (!/(?:^| )spells?$/i.test(t)) return null;
  const lus = classes(t.replace(/ ?spells?$/i, ""));
  if (!lus) return null;
  return lus.flatMap((s) => (motsCles ? motsCles.map((k) => ({ ...s, motCle: k })) : [{ ...s, ...suite }]));
}

/** « lands », « Forests », « historic lands », « a land » : les terrains qu'on peut jouer. */
function lireTerrains(texte: string): SortPermis[] | null {
  const t = texte.trim().replace(/^an? /i, "");
  if (/^lands?$/i.test(t)) return [{}];
  if (/^historic lands?$/i.test(t)) return [{ historique: true }];
  const nom = t.replace(/ lands?$/, "").replace(/(?<!Plain)s$/, "");
  return /^(?:Forest|Island|Swamp|Mountain|Cave|Gate|Desert)$/.test(nom) ? [{ sousType: nom }] : /^Plains$/.test(t) ? [{ sousType: "Plains" }] : null;
}

const INFINITIF: Record<string, string> = { sacrificing: "sacrifice", paying: "pay", discarding: "discard", exiling: "exile", removing: "remove", tapping: "tap" };

/** « sacrificing a creature », « paying 3 life and discarding a card », « removing three counters from among creatures you control ». */
function lireCoutsEnPlus(texte: string): { extra?: AdditionalCost[]; marqueurs?: number } | null {
  const extra: AdditionalCost[] = [];
  let marqueurs: number | undefined;
  for (const brut of texte.split(/ and (?=(?:sacrificing|paying|discarding|exiling|removing|tapping) )/i)) {
    // « four other cards from your graveyard » : la carte lancée n'est jamais exilée pour son propre coût (elle est déjà sur la pile, 601.2a).
    const t = brut.trim().replace(/^(\w+)/, (v) => INFINITIF[v.toLowerCase()] ?? v).replace(/^exile another /i, "exile a ").replace(/^(exile \w+) other /i, "$1 ");
    const retire = /^remove (an?|\w+) counters? from (?:a creature|among creatures) you control$/i.exec(t);
    if (retire) {
      marqueurs = nombre(retire[1]!);
      if (!marqueurs) return null;
      continue;
    }
    const eph = /^exile (\w+) instant and\/or sorcery cards from your graveyard$/i.exec(t);
    if (eph && nombre(eph[1]!)) {
      extra.push({ kind: "exileGraveyard", count: nombre(eph[1]!), types: ["instant", "sorcery"] });
      continue;
    }
    const cout: AdditionalCost | null = /^discard a card$/i.test(t) ? { kind: "discard", count: 1 } : (filterHooks.parseExtraCost?.(t) ?? null);
    if (!cout || cout.orMana) return null;
    extra.push(cout);
  }
  return { ...(extra.length > 0 ? { extra } : {}), ...(marqueurs ? { marqueurs } : {}) };
}

const QUAND: [RegExp, Pick<Permission, "quand" | "chacun">][] = [
  [/^once during each of your turns, /i, { quand: "unParTonTour" }],
  [/^once each turn, /i, { quand: "unParTour" }],
  [/^during your turn, /i, { quand: "tonTour" }],
  [/^during each player's turn, that player may /i, { quand: "tonTour", chacun: true }],
];

const LIEUX: [RegExp, Pick<Permission, "zone" | "arrivee" | "possede">][] = [
  [/^from the top of your library$/i, { zone: "dessus" }],
  [/^from your graveyard$/i, { zone: "cimetiere" }],
  [/^from among cards in your graveyard that were put there from your library this turn$/i, { zone: "cimetiere", arrivee: "bibliotheque" }],
  [/^from among cards in your graveyard that were put there from anywhere other than the battlefield this turn$/i, { zone: "cimetiere", arrivee: "pasDuChamp" }],
  [/^from among cards in your graveyard you've surveilled this turn$/i, { zone: "cimetiere", arrivee: "surveillee" }],
  [/^from among (?:the )?cards exiled with ~$/i, { zone: "exilAvec" }],
  [/^from among (?:the )?cards you own exiled with ~$/i, { zone: "exilAvec", possede: "toi" }],
  [/^from among (?:the )?cards they don't own exiled with ~$/i, { zone: "exilAvec", possede: "autre" }],
];

export function lirePermissionDeJouer(ligne: string): StaticAbility[] | null {
  const l = ligne.replace(/\.$/, "").trim();
  const soi = lireCarteElleMeme(l);
  if (soi) return soi;
  let m: RegExpExecArray | null;
  // Radha, Heart of Keld, Null Summoner : « you may look at the top card of your library any time, and you may … ».
  if ((m = /^(you may look at the top card of your library any time), and (you may .+)$/i.exec(l))) {
    const suite = lirePermissionDeJouer(m[2]!);
    return suite && [{ kind: "lookTop" }, ...suite];
  }
  // Aluren, Dracogenesis, Omnipresence, Zaffai, Vision : sans payer le coût de mana (118.9).
  if ((m = /^(once during each of your turns, |once each turn, )?(you|any player) may cast (.+?)( from your hand)?( from among (?:the )?cards exiled with ~ this turn)? without paying (?:its|their) mana costs?( and as though they had flash)?$/i.exec(l))) {
    const sorts = lireSortsPermis(m[3]!);
    if (sorts && m[5]) {
      if (m[4] || m[6] || /^any/i.test(m[2]!)) return null;
      // Maralen : la carte exilée ce tour avec la source, sans payer son coût de mana.
      return [{ kind: "permissionDeJouer", zone: "exilAvec", exileeCeTour: true, mana: "{0}", sorts, ...(m[1] ? { quand: /^once each/i.test(m[1]) ? "unParTour" : "unParTonTour" } : {}) }];
    }
    if (!sorts) return null;
    return [{ kind: "castAltGrant", cost: "free", zones: m[4] ? ["hand"] : "any", sorts, ...(m[1] ? { oncePerTurn: true, ...(/^once each/i.test(m[1]) ? { anyTurn: true } : {}) } : {}), ...(/^any/i.test(m[2]!) ? { chacun: true as const } : {}), ...(m[6] ? { flash: true as const } : {}) }];
  }
  // Cramped Vents : « … a spell from your hand by paying life equal to its mana value rather than paying its mana cost ».
  if ((m = /^once during each of your turns, you may cast (.+?) from your hand by paying life equal to its mana value rather than paying its mana cost$/i.exec(l))) {
    const sorts = lireSortsPermis(m[1]!);
    return sorts && [{ kind: "castAltGrant", cost: "lifeForMv", zones: ["hand"], sorts, oncePerTurn: true }];
  }
  let reste = l;
  let quand: Pick<Permission, "quand" | "chacun"> = {};
  for (const [re, q] of QUAND) {
    if (!re.test(reste)) continue;
    quand = q;
    reste = reste.replace(re, q.chacun ? "you may " : "");
    break;
  }
  // Theater of Horrors : « During your turn, if an opponent lost life this turn, you may … ».
  let when: Permission["when"];
  if ((m = /^if (.+?), (you may .+)$/i.exec(reste))) {
    const cond = parseStaticCondition(m[1]!);
    if (!cond) return null;
    when = cond;
    reste = m[2]!;
  }
  if (!(m = /^you may (.+)$/i.exec(reste))) return null;
  reste = m[1]!;
  const extras: Partial<Permission> = {};
  // Hedonist's Trove : la limite du tour, dite à part.
  if ((m = /^(cast .+?)\. you can't cast more than one spell this way each turn$/i.exec(reste))) {
    if (quand.quand) return null;
    quand = { quand: "unParTour" };
    reste = m[1]!;
  }
  // Ce que la permission ajoute au sort, puis le prix en plus.
  if ((m = /^(.+?)\. if a spell cast this way would be put into your graveyard, exile it instead$/i.exec(reste))) {
    extras.exileSpell = true;
    reste = m[1]!;
  }
  if ((m = /^(.+?)\. if you cast a spell this way, (?:you )?pay life equal to its mana value rather than pay(?:ing)? its mana cost$/i.exec(reste))) {
    extras.vie = true;
    reste = m[1]!;
  }
  if ((m = /^(.+?)\. if you cast a spell this way, that creature enters with an? ([a-z]+) counter on it$/i.exec(reste))) {
    extras.avec = { marqueur: m[2]!.toLowerCase() } satisfies AvecPermission;
    reste = m[1]!;
  }
  if ((m = /^(.+?),? and (?:they may spend )?(?:mana of any type can be spent to cast (?:it|that spell|those spells)|you may spend mana as though it were mana of any type to cast (?:it|that spell|those spells))$/i.exec(reste))) {
    extras.toutMana = "type";
    reste = m[1]!;
  }
  if ((m = /^(.+?) by (.+?) in addition to (?:paying )?(?:its|their) other costs$/i.exec(reste))) {
    const couts = lireCoutsEnPlus(m[2]!);
    if (!couts) return null;
    Object.assign(extras, couts);
    reste = m[1]!;
  }
  // Cemetery Illuminator : « … if it shares a card type with a card exiled with ~ ».
  if ((m = /^(.+?) if it shares a card type with a card exiled with ~$/i.exec(reste))) {
    extras.partageTypeExile = true;
    reste = m[1]!;
  }
  // Arcade Gannon : « … from your graveyard with mana value less than or equal to … » : la limite suit le lieu.
  if ((m = /^(.+?spells?) (from your graveyard|from the top of your library) (with .+)$/i.exec(reste))) reste = `${m[1]!} ${m[3]!} ${m[2]!}`;
  if (!(m = /^(.+?) (from (?:the top of your library|your graveyard|among .+))$/i.exec(reste))) return null;
  const lieu = LIEUX.find(([re]) => re.test(m![2]!))?.[1];
  if (!lieu) return null;
  const base = { kind: "permissionDeJouer" as const, ...lieu, ...quand, ...extras, ...(when ? { when } : {}) };
  const quoi = m[1]!;
  if (/^play cards$/i.test(quoi)) return [{ ...base, terrains: [{}], sorts: [{}] }];
  if ((m = /^play (.+?)(?: (?:and|or) cast (.+))?$/i.exec(quoi))) {
    const terrains = lireTerrains(m[1]!);
    const sorts = m[2] ? lireSortsPermis(m[2]) : undefined;
    return terrains && sorts !== null ? [{ ...base, terrains, ...(sorts ? { sorts } : {}) }] : null;
  }
  if (!(m = /^cast (.+)$/i.exec(quoi))) return null;
  const sorts = lireSortsPermis(m[1]!);
  return sorts && [{ ...base, sorts }];
}

/** « You may cast this card from your graveyard [or from exile] [by … | if …][. If you do, it enters with …] » : la permission vient de la carte elle-même (113.6b). */
function lireCarteElleMeme(l: string): StaticAbility[] | null {
  let m = /^you may cast (?:this card|this creature|~) from (your graveyard or from exile|your graveyard|exile)(?: (.+?))?(?:\. if you do, (?:it|~) enters with (\w+) \+1\/\+1 counters? on it)?$/i.exec(l);
  if (!m) return null;
  const zones: ("graveyard" | "exile")[] = [...(/graveyard/i.test(m[1]!) ? ["graveyard" as const] : []), ...(/exile/i.test(m[1]!) ? ["exile" as const] : [])];
  const suite: StaticAbility[] = [];
  if (m[3]) {
    const n = nombre(m[3]);
    if (!n || zones.includes("exile")) return null;
    suite.push({ kind: "entersWithCounters", counter: "+1/+1", count: n, condition: "lanceDuCimetiere" });
  }
  const base = { kind: "lancableDuCimetiere" as const, zones };
  const reste = m[2];
  if (!reste) return [base, ...suite];
  if ((m = /^if you pay \{1\} more to cast it for each (.+)$/i.exec(reste))) {
    const plusCher = parseCount(m[1]!) ?? parseCount(`the number of ${m[1]!.replace(/\bcard\b/, "cards")}`);
    return plusCher && [{ ...base, plusCher }, ...suite];
  }
  if ((m = /^if (.+)$/i.exec(reste))) {
    const si = parseStaticCondition(m[1]!);
    return si && [{ ...base, si }, ...suite];
  }
  if ((m = /^by (.+?) in addition to paying its other costs$/i.exec(reste))) {
    // « by discarding a card » et « by removing N counters » gardent leur action d'origine (`graveyardCastOption`).
    if (/^(?:discarding a card|removing \w+ counters from among creatures you control)$/i.test(m[1]!)) return null;
    const couts = lireCoutsEnPlus(m[1]!);
    return couts?.extra && !couts.marqueurs ? [{ ...base, extra: couts.extra }, ...suite] : null;
  }
  // Un coût alternatif (118.9) : « by paying {3}{R} and exiling four other cards from your graveyard rather than paying its mana cost ».
  if ((m = /^by paying ((?:\{[^}]+\})+)(?: and (.+?))? rather than paying its mana cost$/i.exec(reste))) {
    const couts = m[2] ? lireCoutsEnPlus(m[2]) : {};
    return couts && !couts.marqueurs ? [{ ...base, mana: m[1]!, ...(couts.extra ? { extra: couts.extra } : {}) }, ...suite] : null;
  }
  return null;
}
