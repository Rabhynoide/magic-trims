/**
 * Jetons copies (111.10, 707.2)
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`, après `copies.ts` et `jetons-marqueurs.ts` qui lisent les formes simples) :
 * « [For each X,] [who] create(s) N [tapped [and attacking]] tokens that are copies of [what][, except …][, where X is Q] ».
 * `lireSuiteJetonsCopies` lit les suites communes à tous les effets de copie : « It gains haste [until …] », « The token enters tapped and attacking ».
 * Effets produits : `jetonsCopies`.
 */
import { amount, parsePermanentFilter, permanentLabel } from "../effects-filters.js";
import { capacitesLisibles, parseCopyExcept } from "../effects-helpers.js";
import type { Effect, TargetSpec, Who } from "../effects-types.js";
import type { OrigineCopie } from "../effects-types-effets-10.js";
import { quantityOf } from "../effects-variable.js";
import type { Lecture } from "./contexte.js";

type JetonsCopies = Extract<Effect, { type: "jetonsCopies" }>;

/** [qui] create(s) N [engagés] tokens that are copies of [objet][, engagés / attaquant ce joueur][, except …][, where X is …]. */
const CREATION =
  /^(?:(.+?) )?creates? (an?|\w+) (tapped and attacking |tapped )?tokens? that(?:'s| are) (?:a )?cop(?:y|ies) of (.+?)(?: and that(?:'s| are) (tapped and attacking|tapped)| (tapped and )?attacking that (?:player|opponent))?(?:,? except (.+?))?(?:, where X is ([^"]+))?$/i;
/** « it », « that creature », « that Wizard », « that artifact or creature » : un objet déjà nommé. */
const REFERENT = /^(?:it|them|that (?:card|token|permanent|creature|artifact|enchantment|land|Aura|Equipment|[A-Z][a-z]+|artifact or creature|creature or artifact))$/;

/** Les effets qui exilent une carte. */
const EXILE = /^(?:exile|imprint$)/;

/** L'objet qu'un pronom désigne : la carte ciblée ou exilée par ce qui précède, sinon celle de l'événement. */
function objetNomme(c: Lecture, texte: string): Pick<JetonsCopies, "de" | "target"> | null {
  const { result, prev } = c;
  const i = result.targets.length - 1;
  const cible = result.targets[i];
  // Arcane Artisan : la carte que le joueur ciblé vient d'exiler de sa main.
  if (cible?.player && !cible.permanent && / card$/i.test(texte) && result.effects.some((e) => e.type === "discardPlayers" && e.exile)) return { de: "exiled" };
  if (cible) return cible.permanent || cible.graveyard ? { de: "cible", target: i } : null;
  if (prev && ["token", "namedToken", "search", "topTake"].includes(prev.type)) return null;
  if (/ card$|^it$/i.test(texte) && result.effects.some((e) => (EXILE.test(e.type) && e.type !== "exileEventCard") || (e.type === "mayPayCost" && !!e.cost.exileFromGraveyard))) return { de: "exiled" };
  return { de: "event" };
}

export function lireJetonsCopies(c: Lecture): boolean {
  const { result, sentences } = c;
  let s = c.s;
  if (!/\btokens? that(?:'s| are) (?:a )?cop(?:y|ies) of\b/i.test(s)) return false;
  // Dollhouse of Horrors : « …, except it has "…." It gains haste until end of turn. » : la phrase s'arrête au guillemet fermant (le point est à l'intérieur).
  const coupe = c.group ? undefined : [...s.matchAll(/"[^"]*"/g)].find((q) => q[0].endsWith('."') && /^ [A-Z~]/.test(s.slice(q.index + q[0].length)));
  const fin = coupe ? coupe.index + coupe[0].length : -1;
  const suite = coupe ? s.slice(fin + 1) : "";
  if (coupe) s = s.slice(0, fin);
  // « exile it. If you do, create … » : la création dépend de l'exil qui précède (`siExile`).
  const siExile = /^if you (?:do|exiled a card this way), /i.test(s) && result.effects.some((e) => EXILE.test(e.type));
  if (siExile) s = s.replace(/^if you (?:do|exiled a card this way), /i, "");
  let chaque: string | undefined;
  let m = /^(?:then )?for each ([^"]+?), (.+)$/i.exec(s);
  if (m) [chaque, s] = [m[1]!, m[2]!];
  m = CREATION.exec(s.replace(/^then /i, ""));
  if (!m) return false;
  const [, sujet, combien, engage, objet, engageFin, , exception, ouX] = m;
  const effet: JetonsCopies = { type: "jetonsCopies", de: "event" };
  const except = exception ? parseCopyExcept(exception) : undefined;
  if (except === null || (except?.abilities && !capacitesLisibles(except.abilities.filter((l) => l.includes(" "))))) return false;
  if (except) effet.except = except;

  // Qui crée les jetons.
  let qui: Who | "controleur" | undefined;
  if (sujet && !/^you$/i.test(sujet)) {
    if (/^each opponent$/i.test(sujet)) qui = "opponents";
    else if (/^each player$/i.test(sujet)) qui = "all";
    else if (/^that (?:creature|artifact|permanent)'s controller$/i.test(sujet)) qui = "eventController";
    else if (/^its controller$/i.test(sujet) && chaque) qui = "controleur";
    // Arcane Artisan : « that player creates … » : le joueur ciblé plus haut.
    else if (/^that player$/i.test(sujet) && result.targets.at(-1)?.player) qui = { target: result.targets.length - 1 };
    else if (/^target (?:player|opponent)$/i.test(sujet)) qui = { target: result.targets.length };
    else return false;
  }

  // Combien.
  if (/^X$/i.test(combien!)) {
    const q = ouX ? quantityOf(ouX, -1) : "X";
    if (!q) return false;
    effet.nombre = q;
  } else if (ouX) return false;
  else if (!/^an?$/i.test(combien!)) {
    const n = amount(combien!);
    if (typeof n !== "number") return false;
    if (n !== 1) effet.nombre = n;
  }

  const engagement = engage ?? engageFin;
  if (engagement) {
    if (/attacking/i.test(engagement)) effet.attaque = true;
    else effet.tapped = true;
  }
  const visant = / attacking that (?:player|opponent)\b/i.test(s.slice(0, exception ? s.indexOf(exception) : undefined));

  // « For each X, … »
  const cibles: TargetSpec[] = [];
  if (typeof qui === "object" && "target" in qui && qui.target === result.targets.length) cibles.push({ label: /opponent/i.test(sujet!) ? "adversaire" : "joueur", player: true, ...(/opponent/i.test(sujet!) ? { opponent: true } : {}) });
  let of: OrigineCopie | undefined;
  let g: RegExpExecArray | null;
  if (chaque) {
    const adversaires = /^(other )?opponent$/i.exec(chaque);
    if (adversaires) {
      if (!visant) return false;
      effet.attaque = { joueurs: adversaires[1] ? "otherOpponents" : "opponents" };
    } else if (REFERENT.test(objet!) && (g = /^(?:of (?:them|those (?:creatures|permanents|artifacts|tokens|cards))|of X target (.+))$/i.exec(chaque))) {
      // Twinflame, Hate Mirage : chaque cible ; Kambal : chaque objet de l'événement ; Doppelgang : « each of X target permanents ».
      const derniere = result.targets.length - 1;
      if (g[1]) {
        const filtre = parsePermanentFilter(g[1].replace(/s\b/, ""));
        if (!filtre) return false;
        of = { cibles: result.targets.length + cibles.length };
        cibles.push({ label: permanentLabel(filtre), permanent: filtre, anyNumber: true, distinct: true, maxX: true, exactX: true });
      } else if (derniere >= 0) {
        const t = result.targets[derniere]!;
        // « up to two target creatures » : autant de cibles que de créatures, toutes pareilles.
        const premiere = t.anyNumber ? derniere : result.targets.findIndex((x) => x.label === t.label && !!x.distinct);
        if (!t.permanent || premiere < 0 || (premiere === derniere && !t.anyNumber)) return false;
        of = { cibles: premiere };
      } else if (result.effects.length > 0) return false;
      else of = "lot";
    } else if (REFERENT.test(objet!) && (g = /^(creature|artifact|enchantment|permanent|land)(?: card)? (exiled|destroyed|sacrificed) this way$/i.exec(chaque))) {
      // Foggy Swamp Visions, Red Sun's Twilight : les objets que cette résolution a déplacés (608.2h : tels qu'ils étaient sur le champ de bataille).
      of = { ainsi: /exiled/i.test(g[2]!) ? "exile" : "graveyard", ...(/permanent/i.test(g[1]!) ? {} : { type: g[1]!.toLowerCase() }) };
    } else if (REFERENT.test(objet!)) {
      const chez = /^(.+?) target (player|opponent) controls$/i.exec(chaque);
      const autre = /^other /i.test(chaque);
      const filtre = parsePermanentFilter(chez ? `${chez[1]} you control` : chaque.replace(/^other /i, "").replace(/ on the battlefield$/i, ""));
      if (!filtre || (chez && (qui || autre))) return false;
      of = { each: filtre, ...(autre ? { other: true as const } : {}) };
      if (chez) {
        effet.player = result.targets.length + cibles.length;
        cibles.push({ label: /opp/i.test(chez[2]!) ? "adversaire" : "joueur", player: true, ...(/opp/i.test(chez[2]!) ? { opponent: true } : {}) });
      }
    } else {
      const q = effet.nombre === undefined ? quantityOf(`the number of ${chaque.replace(/^(\w+)/, "$1s")}`, -1) : null;
      if (!q) return false;
      effet.nombre = q;
    }
  } else if (visant) effet.attaque = { joueurs: "event" };

  // Ce qui est copié.
  let m2: RegExpExecArray | null;
  if (of) effet.de = of;
  else if (/^~$/.test(objet!)) effet.de = "self";
  else if (/^(?:enchanted|equipped) (?:creature|artifact|permanent|land|enchantment)$/i.test(objet!)) effet.de = "attached";
  else if (/^the exiled (?:card|creature)$/i.test(objet!)) effet.de = "exiled";
  else if (REFERENT.test(objet!)) {
    const o = objetNomme(c, objet!);
    if (!o) return false;
    Object.assign(effet, o);
  } else if (/^(?:up to one )?(?:another |other )?target /i.test(objet!)) {
    // La cible est lue par les lecteurs existants : « Exile target … ».
    c.readAfterOther = c.index > 0;
    const liee = /^target (creature|artifact|permanent|enchantment|land) card exiled with ~$/i.exec(objet!);
    // Feldon : « target creature card in your graveyard ».
    const lu = liee
      ? { targets: [{ label: "carte exilée avec la source", exiledWithSource: /^permanent$/i.test(liee[1]!) ? {} : { types: [liee[1]!.toLowerCase()] } }], effects: [{ type: "exile" as const, target: 0 }] }
      : c.readAlone(`exile ${objet!.replace(/ card in (your|a) graveyard/i, " card from $1 graveyard")}`, true);
    const e = lu?.effects[0];
    if (!lu || lu.targets.length !== 1 || lu.effects.length !== 1 || (e?.type !== "exile" && e?.type !== "exileGraveyardCard") || Object.keys(e).length !== 2 || !(liee || lu.targets[0]!.permanent || lu.targets[0]!.graveyard)) return false;
    effet.de = "cible";
    effet.target = result.targets.length + cibles.length;
    cibles.push(lu.targets[0]!);
  } else if (/^(?:a|the) (?:creature )?card exiled with ~$/i.test(objet!)) {
    // The Cloning of Shredder : une seule carte, choisie à la résolution si la source en a exilé plusieurs.
    effet.de = "exiled";
    if (/^a/i.test(objet!)) effet.une = true;
  } else if ((m2 = /^(another|an?) (.+)$/i.exec(objet!))) {
    const filtre = parsePermanentFilter(m2[2]!);
    if (!filtre) return false;
    effet.de = { choix: filtre, ...(/^another$/i.test(m2[1]!) ? { another: true as const } : {}) };
  } else return false;

  if (qui) effet.qui = qui;
  else if (effet.de === "cible" && cibles.length === 1 && cibles[0]!.permanent && typeof effet.attaque !== "object" && !siExile) {
    // « You create a token that's a copy of target … » : l'effet commun aux copies d'un permanent ciblé (une cible par adversaire comprise).
    result.targets.push(...cibles);
    result.effects.push({ type: "copyTarget", target: effet.target!, ...(effet.nombre !== undefined ? { count: effet.nombre } : {}), ...(except ? { except } : {}), ...(effet.attaque ? { attacking: true } : effet.tapped ? { tapped: true } : {}) });
    if (coupe) sentences.splice(c.index + 1, 0, suite);
    return true;
  }
  if (siExile) effet.siExile = true;
  if (coupe) sentences.splice(c.index + 1, 0, suite);
  result.targets.push(...cibles);
  result.effects.push(effet);
  return true;
}

const COPIES = new Set<Effect["type"]>(["copyTarget", "copyEventCard", "copySelf", "copyEquipped", "copyEach", "jetonsCopies"]);

/** Les suites communes aux effets qui créent des jetons copies : célérité (avec ou sans durée, 611.2a), entrée engagée et attaquante (508.4). */
export function lireSuiteJetonsCopies(c: Lecture): boolean {
  const { s, prev } = c;
  if (!prev || !COPIES.has(prev.type)) return false;
  let m: RegExpExecArray | null;
  if ((m = /^(?:they|it|(?:the|those|that) tokens?) gains? haste( until end of turn| until your next turn)?$/i.exec(s))) {
    if (prev.type === "copyTarget") prev.gainsHaste = true;
    else if (prev.type === "copyEventCard" || prev.type === "copySelf" || prev.type === "copyEquipped" || prev.type === "copyEach" || prev.type === "jetonsCopies") prev.haste = true;
    if (!m[1]) prev.duration = "forever";
    else if (/next turn/i.test(m[1])) prev.duration = "untilYourNextTurn";
    return true;
  }
  // Faerie Artisans : « Then exile all other tokens created with ~ » (sauf ceux que l'effet vient de créer).
  if (/^(?:then )?exile all other tokens created with ~$/i.test(s)) {
    c.result.effects.push({ type: "exileAll", filter: { types: [], notTypes: [], token: true, createdWithSource: true }, exceptLastObjects: true });
    return true;
  }
  if ((m = /^(?:they|it|(?:the|those|that) tokens?) enters? tapped and attacking( that player)?$/i.exec(s))) {
    if (prev.type === "copyTarget" && !m[1]) prev.attacking = true;
    else if (prev.type === "jetonsCopies") prev.attaque = m[1] ? { joueurs: "event" } : true;
    else return false;
    return true;
  }
  return false;
}

/** Avant la lecture des têtes conditionnelles : la condition change le nombre de jetons de la phrase d'avant. */
export function lireNombreSelonSousType(c: Lecture): boolean {
  const { s } = c;
  const prev = c.result.effects.at(-1);
  if (prev?.type !== "copyTarget") return false;
  let m: RegExpExecArray | null;
  // Hazel, Krothuss : « If that creature is a Kraken, Leviathan, Octopus, or Serpent, create two of those tokens instead » (vérifié à la résolution).
  if ((m = /^[Ii]f that (?:token|creature|permanent) is an? ([A-Z][A-Za-z, ]+?), (?:instead create (\w+) tokens that are copies of it|create (\w+) of those tokens instead)$/.exec(s))) {
    const nombre = amount(m[2] ?? m[3]!);
    const sousTypes = m[1]!.split(/,? or |, /).map((t) => t.trim()).filter(Boolean);
    if (typeof nombre !== "number" || sousTypes.some((t) => !/^[A-Z][a-z]+$/.test(t))) return false;
    prev.siSousType = { sousTypes, nombre };
    return true;
  }
  return false;
}
