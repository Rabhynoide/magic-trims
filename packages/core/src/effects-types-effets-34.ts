/** Préconstruits, lot 2 (lancer et jouer autrement, quantités, destruction, blessures) : effets de `lecteurs/precons-lot2.ts`, exécutés par `spell-exec/precons-lot2.ts`. */
export type EffectPart34 = { type: "preconsLot2"; op: OpLot2 };

/** Les opérations de `preconsLot2` (un seul membre dans `EffectBase`, comme `preconsBiblio`). */
export type OpLot2 =
  /** Duneblast : « Choose up to one creature. Destroy the rest. » (choisie à la résolution, pas ciblée). */
  | { op: "detruireSaufUne" }
  /** Magus of the Balance : terrains, puis cartes en main, puis créatures ramenés au plus petit nombre. */
  | { op: "equilibre" }
  /** Phthisis : le contrôleur de la créature détruite perd des PV égaux à sa force plus son endurance. */
  | { op: "perteForceEtEndurance"; target: number }
  /** Swarmyard Massacre : chaque créature d'aucun de ces types a -1/-1 pour chaque créature de l'un d'eux que tu contrôles. */
  | { op: "affaiblirHorsTypes"; types: string[] }
  /** Tales of the Ancestors : chaque joueur pioche la différence avec la main la plus fournie. */
  | { op: "piocherDifference" }
  /** Summary Dismissal : exiler tous les autres sorts et contrer toutes les capacités. */
  | { op: "exilerSortsContrerCapacites" }
  /** Incite Rebellion : pour chaque joueur, blessures à lui et à chacune de ses créatures égales au nombre de ses créatures. */
  | { op: "blessuresParSesCreatures" }
  /** Scrap Mastery : les artefacts des cimetières s'échangent avec ceux du champ de bataille. */
  | { op: "echangeArtefacts" }
  /** Creeping Renaissance : un type de permanent choisi, ses cartes du cimetière reviennent en main. */
  | { op: "reprendreUnType" }
  /** Celestial Judgment : une créature par force différente survit. */
  | { op: "jugementParForce" }
  /** Mandate of Abaddon : détruire les créatures moins fortes que la cible. */
  | { op: "detruireMoinsFortes"; target: number }
  /** Let the Galaxy Burn : X plus `plus` blessures à chaque créature non arrivée ce tour. */
  | { op: "blessuresAuxAnciennes"; plus: number }
  /** Imposing Grandeur : chaque joueur peut se défausser de sa main et piocher la valeur de mana de son commandant. */
  | { op: "rouletteDuCommandant" }
  /** Sinister Waltz : deux des trois cartes ciblées reviennent, la troisième va sous la bibliothèque. */
  | { op: "valseSinistre" }
  /** Curious Herd : X jetons Bête, X = artefacts de l'adversaire ciblé. */
  | { op: "troupeauCurieux"; target: number }
  /** Chaos Defiler : pour chaque adversaire, un permanent non-terrain choisi, un seul détruit au hasard. */
  | { op: "canonDeBataille" }
  /** Knight Rampager : des blessures à un adversaire au hasard. */
  | { op: "blessuresAdversaireAuHasard"; amount: number }
  /** Cait : vous et le joueur défenseur piochez et défaussez ; des marqueurs si vous avez défaussé la plus grande valeur de mana. */
  | { op: "duelDeDefausse"; counters: number }
  /** Ian the Reckless : la créature inflige sa force à toi et à n'importe quelle cible, si tu veux. */
  | { op: "frapperSoiEtCible"; target: number }
  /** Fandaniel : chaque adversaire peut sacrifier une créature non-jeton, sinon perd 2 PV par éphémère et rituel de ton cimetière. */
  | { op: "sacrifierOuPerdre"; parCarte: number }
  /** Papalymo Totolymo : les adversaires ayant perdu des PV ce tour sacrifient leur plus forte créature. */
  | { op: "sacrificePlusForteDesBlesses" }
  /** Gollum : les adversaires blessés au combat par cette créature pendant la partie perdent les PV que tu as gagnés ce tour. */
  | { op: "perteDesTouchesParNom" }
  /** Counterflux (surcharge) : contrer chaque sort que tu ne contrôles pas. */
  | { op: "contrerSortsAdverses" }
  /** Currency Converter : une carte exilée avec la source va au cimetière de son propriétaire ; un jeton selon qu'il s'agit d'un terrain. */
  | { op: "rendreCarteExilee" }
  /** Pollen Lullaby : après un affrontement gagné, les créatures de l'adversaire ne se dégagent pas à sa prochaine étape de dégagement. */
  | { op: "figerCreaturesAffrontement" }
  /** Martyr's Bond : chaque adversaire sacrifie un permanent partageant un type de carte avec l'objet parti. */
  | { op: "sacrificeTypeCommun" }
  /** Riveteers Charm : l'adversaire ciblé sacrifie la créature ou le planeswalker de plus grande valeur de mana. */
  | { op: "sacrificePlusGrandeValeur"; target: number }
  /** Observed Stasis : la créature enchantée quitte le combat, puis une carte par créature engagée de son contrôleur. */
  | { op: "piocherParEngagees" }
  /** Nightshade Assassin : révéler des cartes noires de sa main, la cible a -X/-X. */
  | { op: "revelerCartesNoires"; target: number }
  /** Sigardian Zealot : des créatures de forces différentes gagnent +X/+X et la vigilance. */
  | { op: "zeloteForces" }
  /** Ethereal Valkyrie : exiler une carte de sa main face cachée, présagée avec son coût réduit de {2}. */
  | { op: "presagerDeLaMain"; reduction: number }
  /** Yuna's Decision : sacrifier une créature ; alors piocher et poser une créature et/ou un terrain de la main. */
  | { op: "decisionDeYuna" }
  /** Lt. Arex, Chief : mettre jusqu'à `count` cartes de terrain de la main sur le champ de bataille engagées. */
  | { op: "terrainsDeLaMain"; count: number }
  /** Hithlain Rope et autres : effet sans conséquence hors d'une partie avec plans (701.31). */
  | { op: "transplanerSansPlans" };

