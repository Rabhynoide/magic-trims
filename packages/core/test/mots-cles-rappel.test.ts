import { describe, expect, it } from "vitest";
import { MOTS_CLES_RAPPEL, rappelsMotsCles, type CardData } from "../src/index.js";

const carte = (oracleText: string, keywords: string[] = []) => ({ name: "Test", oracleText, keywords }) as unknown as CardData;

describe("rappel des mots-clés au survol", () => {
  it("ne rappelle que des mots-clés du glossaire officiel (docs/cr/glossaire.md)", () => {
    // Liste vérifiée contre les titres du glossaire ; un ajout à MOTS_CLES_RAPPEL doit y figurer aussi.
    const glossaire = ["Flying", "Reach", "Trample", "Deathtouch", "Lifelink", "Haste", "Vigilance", "Menace", "Defender", "Flash", "Hexproof", "Shroud", "Indestructible", "First Strike", "Double Strike", "Ward", "Prowess", "Myriad", "Cascade", "Convoke", "Equip", "Flashback", "Kicker", "Infect", "Undying", "Persist", "Annihilator", "Afterlife", "Toxic", "Fear", "Intimidate", "Skulk", "Decayed", "Extort", "Evolve", "Exalted", "Changeling", "Crew", "Mentor", "Melee", "Training", "Ninjutsu", "Unearth", "Delve", "Storm", "Cycling", "Escape", "Mutate", "Bestow", "Overload", "Madness", "Surveil", "Scry", "Proliferate", "Goad", "Investigate", "Amass", "Connive", "Backup", "Boast", "Blitz", "Dash", "Evoke", "Casualty", "Squad", "Disturb", "Bushido", "Flanking", "Rampage", "Dredge", "Echo", "Fading", "Vanishing", "Cumulative Upkeep", "Rebound", "Suspend", "Replicate", "Emerge", "Spectacle", "Improvise", "Soulbond", "Haunt", "Hideaway", "Prototype", "Encore", "Embalm", "Eternalize", "Living Weapon", "Provoke", "Entwine", "Buyback", "Cloak", "Impending", "Bloodthirst", "Unleash", "Ravenous", "Cipher", "Partner", "Devour", "Offspring", "Sneak", "Mayhem", "Freerunning", "Web-slinging", "Banding", "Level Up", "Amplify", "Tribute", "Cleave", "Recover", "Ripple", "Gravestorm", "Epic", "Increment", "Phasing", "Firebending", "Reinforce"];
    expect(Object.keys(MOTS_CLES_RAPPEL).sort()).toEqual([...glossaire].sort());
  });

  it("repère Ward et Myriad avec leur définition française", () => {
    const r = rappelsMotsCles(carte("Flying\nWard {2} (Whenever this becomes the target...)\nMyriad", ["Flying", "Ward", "Myriad"]));
    expect(r.map((x) => x.motCle).sort()).toEqual(["Flying", "Myriad", "Ward"]);
    expect(r.find((x) => x.motCle === "Ward")!.definition).toContain("contré");
  });

  it("ignore le texte de rappel et les mots collés à d'autres", () => {
    expect(rappelsMotsCles(carte("Target creature gains flying until end of turn. (It can't be blocked except by flyers.)"))).toEqual([]);
    expect(rappelsMotsCles(carte("Lifelinker"))).toEqual([]);
  });
});
