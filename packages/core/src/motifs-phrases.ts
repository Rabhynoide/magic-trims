/**
 * Phrases Oracle entières (ou fragments très courants) lues à l'identique par plusieurs lecteurs.
 * Une seule définition par phrase : un lecteur ne peut plus dériver de l'autre.
 * Sans drapeau `g` ni `y` : `.test` / `.exec` / `.split` sont sans état. Ce module n'importe rien.
 */

/** Libellé français d'un filtre de permanents, sans son suffixe « que tu contrôles » (messages d'erreur et de choix). */
export const RE_SUFFIXE_QUE_TU_CONTROLES = / que tu contrôles$/;
export const RE_SACRIFIER_AU_PROCHAIN_ENTRETIEN_FIN = /^sacrifice it at the beginning of the next end step$/i;
export const RE_JUSQU_A_LA_FIN_DU_TOUR_VIRGULE = /^until end of turn, /i;
export const RE_JUSQU_A_TON_PROCHAIN_TOUR = /^until your next turn, (.+)$/i;
/** Séparateur d'une liste Oracle « A, B, and C ». */
export const RE_SEPARATEUR_LISTE = /,\s*and\s+|,\s*|\s+and\s+/;
export const RE_DEFAUSSER_SA_MAIN = /^discard your hand$/i;
export const RE_EXILER_DESSUS_BIBLIOTHEQUE = /^exile the top card of your library$/i;
export const RE_LA_TENTATION_DE_LANNEAU = /^the ring tempts you$/i;
export const RE_METTRE_CETTE_CARTE_SUR_LE_CHAMP = /^put that card onto the battlefield$/i;
export const RE_CHOISIR_GAUCHE_OU_DROITE = /^choose left or right$/i;
export const RE_TANT_QUE_SI = /^as long as ([^,]+), (if .+)$/i;
export const RE_SORTIE_DU_CHAMP_DE_BATAILLE = /^~ leaves the battlefield$/i;
export const RE_BONUS_DE_COUT_ET_EFFET = /^\+\s*((?:\{[^}]+\})+)\s*—\s*(.+)$/;
/** Fin d'un groupe : « … you control » / « … your opponents control ». */
export const RE_SUFFIXE_QUI_CONTROLE = / (?:you control|your opponents control|an opponent controls|you don't control)$/i;

/** Le texte qui donne tous les types de créature à une carte, dans toutes les zones : Changelin (702.73a), Mistform Ultimus. */
export const RE_CHANGELIN = /^(?:Changeling\b|[^\n"]+ is every creature type \(even if)/m;
/** Marque ajoutée à la ligne de type d'une carte hors du champ de bataille qui a tous les types de créature (Changelin, Maskwood Nexus) : `typeLineHasCreatureType` la lit. */
export const TOUS_LES_TYPES = "∗";
/** Burakos, Tajuru Paragon : « ~ is also a Cleric, Rogue, Warrior, and Wizard » : types de créature en plus, dans toutes les zones (604.3). */
export const RE_TYPES_AUSSI = /^[^\n".]+ is also an? ((?:[A-Z][a-z]+(?:, and |, | and )?)+)\./m;
/** « … in addition to its other colors and types » (205.1b, 105.3). */
export const RE_EN_PLUS = /\bin addition to (?:its|their|his|her) other (?:creature |land )?(?:colors and types|types|colors)\b/i;

/** Endless Ranks of HYDRA : une capacité déclenchée d'un éphémère ou d'un rituel qui fonctionne depuis le cimetière (113.6b), pas un effet du sort. */
export const RE_DECLENCHEE_D_UN_SORT = /^Whenever [^.]+, you may pay (?:\{[^}]+\})+\. If you do, return (?:this card|~) from your graveyard to your hand\.?$/i;

/** « When you cycle this card, … » : capacité déclenchée d'une carte recyclée (702.29d). */
export const RE_DECLENCHEE_DE_RECYCLAGE = /^When you cycle (?:this card|~)(?=[ ,])/i;

/**
 * Une ligne d'éphémère ou de rituel qui est une capacité activée depuis la main ou le cimetière (Hammer of Bogardan, Magma Opus, Startled Awake), pas un
 * effet du sort (112.3b, 113.6) : lue comme celle d'un permanent.
 */
export const RE_ACTIVEE_D_UN_SORT = /^(?:[A-Z][A-Za-z' ]+ — )?(?=[^":•(]*: )(?:[^":•(]*\b(?:Discard (?:this card|~)|Exile (?:this card|~) from your graveyard): |(?:\{|Sacrifice|Tap|Discard|Pay|Exile)[^":•(]*: (?:Return|Put) (?:this card|~) from your graveyard\b)/i;
