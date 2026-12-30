/**
 * « [Until …, ][you may have] [sujet] become(s) a copy of [modèle] [until …][, except …] » (707.2)
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`, après `suspension-revelation.ts` qui lit les formes simples) : un groupe,
 * une cible, l'objet de l'événement ou le permanent enchanté devient une copie ; le modèle peut être choisi à la résolution, exilé, ou la source elle-même.
 * Effets produits : `devientCopie`.
 */
import { escapeRe, parsePermanentFilter } from "../effects-filters.js";
import { parseCopyExcept } from "../effects-helpers.js";
import type { Effect, TargetSpec } from "../effects-types.js";
import type { ModeleCopie, SujetCopie } from "../effects-types-effets-10.js";
import type { Lecture } from "./contexte.js";

const PHRASE = /^(?:then )?(until end of turn, |until your next turn, )?(you may have )?([^"]+?) (?:each )?becomes? (?:a copy|copies) of ([^"]+?)( until end of turn| until your next turn)?(?:, except (.+))?$/i;
/** « it », « that creature », « that artifact », « the chosen creature » : un objet déjà nommé. */
const REFERENT = /^(?:it|(?:that|the chosen) (?:creature|artifact|permanent|card|enchantment|token|land))$/i;

/** « target nonlegendary creature », « up to one other target creature you control » : la cible telle que la lisent les lecteurs communs (« Exile … »). */
function cibleDe(c: Lecture, texte: string): TargetSpec | null {
  c.readAfterOther = c.index > 0;
  const lu = c.readAlone(`exile ${texte.replace(/^a second target /i, "target ")}`, true);
  const e = lu?.effects[0];
  if (!lu || lu.targets.length !== 1 || lu.effects.length !== 1 || !e || (e.type !== "exile" && e.type !== "exileGraveyardCard")) return null;
  const t = lu.targets[0]!;
  return t.permanent || t.graveyard ? t : null;
}

export function lireDevientCopie(c: Lecture): boolean {
  const { result, sentences, followUps } = c;
  let s = c.s;
  // Cytoshape, Polymorphous Rush : « Choose a creature on the battlefield. [Sujet] becomes a copy of that creature … » : un choix à la résolution, pas une cible (608.2d).
  let choisi: ModeleCopie | undefined;
  let suite = "";
  const choix = /^choose an? ([^"]+?)(?: on the battlefield)?$/i.exec(s);
  if (choix) {
    suite = (sentences[c.index + 1] ?? "").replace(/\.$/, "");
    const filtre = parsePermanentFilter(choix[1]!);
    if (!filtre || !/ becomes? a copy of that (?:creature|artifact|permanent)\b/i.test(suite)) return false;
    choisi = { choix: filtre };
    s = suite;
  }
  const m = PHRASE.exec(s);
  if (!m) return false;
  const [, tete, may, qui, quoi, fin, exception] = m;
  // Une durée que cette phrase ne sait pas tenir (« until ~ leaves the battlefield ») n'est pas perdue en silence.
  if (/\buntil\b/i.test(quoi!)) return false;
  // « Then you may have it become … » : la source, si aucune cible n'a été nommée avant.
  const derniere = result.targets.length - 1;
  const permanentVise = derniere >= 0 && (result.targets[derniere]!.permanent || result.targets[derniere]!.graveyard);
  const cibles: TargetSpec[] = [];
  const nouvelle = (t: TargetSpec) => result.targets.push(t) - 1;
  const base = result.targets.length;

  let sujet: SujetCopie;
  let g: RegExpExecArray | null;
  if (/^~$/.test(qui!)) sujet = "source";
  else if (/^(?:enchanted|equipped) (?:creature|permanent|artifact)$/i.test(qui!)) sujet = "hote";
  else if (REFERENT.test(qui!)) {
    if (choisi) return false;
    if (permanentVise && result.targets[derniere]!.permanent) sujet = { cible: derniere };
    else if (derniere >= 0) return false;
    // « ~ explores. Then you may have it become … » : la source, déjà nommée ; « that creature » : l'objet de l'événement.
    else sujet = /^it$/i.test(qui!) ? (result.effects.length > 0 ? "source" : "event") : "event";
  } else if (/^any number of target /i.test(qui!)) {
    const filtre = parsePermanentFilter(qui!.replace(/^any number of target /i, ""));
    if (!filtre) return false;
    cibles.push({ label: "permanent à changer en copie", permanent: filtre, anyNumber: true, distinct: true });
    sujet = { cible: base, each: true };
  } else if (/^target /i.test(qui!)) {
    const t = cibleDe(c, qui!);
    if (!t?.permanent || t.graveyard) return false;
    cibles.push(t);
    sujet = { cible: base };
  } else if ((g = /^(each (?:other )?)?([^"]+?)(?: other than (?:the chosen creature|that creature|~))?$/i.exec(qui!)) && (g[1] || /s\b/.test(g[2]!))) {
    // Le groupe est fixé à la résolution (611.2c) ; « other » : autre que le modèle, qui ne peut de toute façon pas devenir une copie de lui-même.
    if (/ other than ~$/.test(qui!) && !/^~$/.test(quoi!)) return false;
    const filtre = parsePermanentFilter(g[2]!);
    if (!filtre) return false;
    sujet = { groupe: filtre };
  } else return false;

  let modele: ModeleCopie;
  let k: RegExpExecArray | null;
  if (choisi) modele = choisi;
  else if (/^~$/.test(quoi!)) modele = "source";
  else if (/^(?:enchanted|equipped) (?:creature|permanent|artifact)$/i.test(quoi!)) modele = "hote";
  // The Ever-Changing 'Dane : la créature sacrifiée pour le coût (sa dernière information connue).
  else if (/^the sacrificed creature$/i.test(quoi!)) modele = "event";
  else if (REFERENT.test(quoi!)) {
    if (typeof sujet === "object" && "cible" in sujet && sujet.cible === derniere) return false;
    modele = permanentVise ? { cible: derniere } : derniere < 0 && sujet !== "event" ? (c.prev && /^exile/.test(c.prev.type) ? "exileeAinsi" : "event") : "source";
    if (modele === "source") return false;
  } else if (/^(?:up to one )?(?:another |other |a second )?target /i.test(quoi!)) {
    const t = cibleDe(c, quoi!);
    if (!t) return false;
    // « another target », « a second target » après une première cible : un autre objet que celle-ci (115.3) ; sinon, un autre que la source.
    if (typeof sujet === "object" && "cible" in sujet && !/^(?:up to one )?target /i.test(quoi!)) {
      delete t.another;
      t.distinct = true;
      const premiere = cibles[0] ?? result.targets[sujet.cible]!;
      premiere.distinct = true;
    }
    modele = { cible: base + cibles.length };
    cibles.push(t);
  } else if ((k = /^an? (creature|artifact|artifact or creature) card exiled with (?:~|it)$/i.exec(quoi!))) modele = { exileeAvec: k[1]!.toLowerCase().split(" or ") };
  else if ((k = /^(another|an?) (.+)$/i.exec(quoi!)) && !/\b(?:card|sacrificed|exiled|chosen)\b/i.test(k[2]!)) {
    const filtre = parsePermanentFilter(k[2]!);
    if (!filtre) return false;
    modele = { choix: filtre, ...(/^another$/i.test(k[1]!) ? { another: true as const } : {}) };
  } else return false;

  const except = exception ? parseCopyExcept(exception.replace(/\bthose (?:creature|artifact|permanent)s (?=are|have)/gi, "the tokens ")) : undefined;
  if (except === null) return false;
  cibles.forEach(nouvelle);
  const quand = `${tete ?? ""}${fin ?? ""}`;
  result.effects.push({ type: "devientCopie", sujet, modele, ...(may ? { optional: true as const } : {}), ...(except ? { except } : {}), ...(!quand ? { duration: "forever" as const } : /next/i.test(quand) ? { duration: "untilYourNextTurn" as const } : {}) } satisfies Effect);
  if (choix) followUps.push(new RegExp(`^${escapeRe(suite)}$`, "i"));
  return true;
}
