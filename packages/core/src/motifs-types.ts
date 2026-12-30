/**
 * Motifs de lignes de types (« Instant », « Creature »…) partagés par plusieurs fichiers du moteur.
 * Un seul endroit pour chaque expression : aucune n'a de drapeau `g` ni `y`, donc `.test` est sans état et sans risque à partager.
 * Ce module n'importe rien (pas de cycle possible).
 */

/** Texte Oracle d'une capacité de recyclage (702.29), recyclages de type compris (702.29e). */
export const RE_RECYCLAGE = /(?:^|\n|, )(?:Basic land|[A-Za-z]+)?cycling ?(?:\{|—)/i;

/** Ligne de types d'un éphémère ou d'un rituel (sensible à la casse : les lignes de types Oracle ont des majuscules). */
export const RE_EPHEMERE_RITUEL = /\b(?:Instant|Sorcery)\b/;
/** Même chose, en minuscules (types cités dans un texte Oracle). */
export const RE_EPHEMERE_RITUEL_MIN = /\b(?:instant|sorcery)\b/;
/** Ligne de types d'une créature (ou d'un Kindred/Tribal, qui porte des types de créature). */
export const RE_CREATURE_KINDRED = /\b(Creature|Kindred|Tribal)\b/;
/** Un type de permanent, sans les terrains. */
export const RE_TYPE_PERMANENT_NON_TERRAIN = /\b(Creature|Artifact|Enchantment|Planeswalker|Battle)\b/;
/** Un type de permanent, terrains compris. */
export const RE_TYPE_PERMANENT = /\b(?:Artifact|Creature|Enchantment|Land|Planeswalker|Battle)\b/;
/** Types qui comptent pour « Artifact, Legendary ou Saga » (lignes de types de permanents). */
export const RE_ARTEFACT_LEGENDAIRE_SAGA = /\b(Artifact|Legendary|Saga)\b/;
