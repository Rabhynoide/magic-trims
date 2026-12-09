/**
 * Données des tranches (Brackets) officielles de Commander, à mettre à jour à
 * la main quand Wizards of the Coast modifie la liste (le plus souvent au
 * rythme d'une annonce « Commander Brackets Update »).
 *
 * Source : liste « Game Changers » vérifiée le 2026-12-09 sur deux sites
 * tiers concordants (53 cartes), qui citent la mise à jour officielle du
 * 2026-02-09 (ajouts : Farewell, Biorhythm). Page officielle :
 * https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-february-9-2026
 */
export const GAME_CHANGERS_DATE = "2026-02-09";

export const GAME_CHANGERS: readonly string[] = [
  "Ad Nauseam", "Ancient Tomb", "Aura Shards", "Biorhythm", "Bolas's Citadel", "Braids, Cabal Minion",
  "Chrome Mox", "Coalition Victory", "Consecrated Sphinx", "Crop Rotation", "Cyclonic Rift", "Demonic Tutor",
  "Drannith Magistrate", "Enlightened Tutor", "Farewell", "Field of the Dead", "Fierce Guardianship",
  "Force of Will", "Gaea's Cradle", "Gamble", "Gifts Ungiven", "Glacial Chasm", "Grand Arbiter Augustin IV",
  "Grim Monolith", "Humility", "Imperial Seal", "Intuition", "Jeska's Will", "Lion's Eye Diamond", "Mana Vault",
  "Mishra's Workshop", "Mox Diamond", "Mystical Tutor", "Narset, Parter of Veils", "Natural Order",
  "Necropotence", "Notion Thief", "Opposition Agent", "Orcish Bowmasters", "Panoptic Mirror", "Rhystic Study",
  "Seedborn Muse", "Serra's Sanctum", "Smothering Tithe", "Survival of the Fittest", "Teferi's Protection",
  "Tergrid, God of Fright", "Thassa's Oracle", "The One Ring", "The Tabernacle at Pendrell Vale",
  "Underworld Breach", "Vampiric Tutor", "Worldly Tutor",
];

/**
 * Destruction massive de terrains connue (4 terrains ou plus par joueur sans
 * remplacement). Wizards ne publie pas de liste exacte : celle-ci complète la
 * lecture du texte Oracle (voir `bracket.ts`).
 */
export const MASS_LAND_DENIAL: readonly string[] = [
  "Armageddon", "Ravages of War", "Catastrophe", "Jokulhaups", "Obliterate", "Decree of Annihilation",
  "Devastation", "Ruination", "Sunder", "Bust", "Boom // Bust", "Death Cloud", "Wildfire", "Global Ruin",
  "Thoughts of Ruin", "From the Ashes", "Burning of Xinye",
];
