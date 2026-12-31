// Effets sans conséquence (#845) : chaque carte « full » est vraiment jouée dans un décor fourni (sorts, capacités, combat, un tour de table),
// et l'on note les effets qui ne changent jamais rien à la partie. C'est ce qui a montré que la créature exilée par Restoration Angel ne
// revenait pas. À trier à la main : la plupart des effets muets le sont à cause du décor (X = 0, « up to » sans cible, aucun marqueur…).
// Usage : npx tsx scripts/aller-retour/effets-muets.mts <rapport.json> [motif de nom]
//   Par défaut les cartes des préconstruits (≈ 12 min sur 4 cœurs) ; TOUS=1 : les autres cartes Commander.
import { fork } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { oracleCards } from "../photo-moteur/oracle-cache.mts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const core = root + "/packages/core/";
type Etat = any;
interface Note { type: string; effet: string; oui: number; non: number }

async function tranche(rang: number, total: number, motif: RegExp | null) {
  const { applyAction } = await import(core + "test/preparation.ts");
  const { newTestGame, fakeCard } = await import(core + "test/helpers.ts");
  const { legalActions } = await import(core + "src/ia/coups.ts");
  const { chooseBotAction } = await import(core + "src/bot.ts");
  const { cardSupport } = await import(core + "src/effects.ts");
  const { observation } = await import(core + "src/reducer-effets.ts");
  const joueurs = ["p1", "p2", "p3"];
  const act = (g: Etat, p: string, action: any): Etat => {
    const r = applyAction(g, { actorId: p, action });
    if (!r.ok) throw new Error(r.error);
    return r.state;
  };
  let serie = 0;
  const poser = (g: Etat, p: string, data: any, to = "battlefield"): [Etat, string] => {
    g = structuredClone(g);
    const id = g.players[p].zones.library.at(-1);
    const cardId = `o-${serie++}`;
    g.cardData[cardId] = { ...data, id: cardId };
    g.cards[id].cardId = cardId;
    g = structuredClone(act(g, p, { type: "moveCard", cardId: id, to, force: true }));
    delete g.cards[id].summoningSick;
    return [g, id];
  };

  // Le décor : pour chaque joueur, des créatures de plusieurs types et couleurs, des permanents, un cimetière et une bibliothèque variés.
  const creature = (name: string, power: number, toughness: number, typeLine: string, color: string, mot = "", mv = 3) =>
    fakeCard(name, { typeLine, power: `${power}`, toughness: `${toughness}`, manaValue: mv, manaCost: `{${mv - 1}}{${color}}`, colors: [color], oracleText: mot, keywords: mot ? [mot] : [] });
  const carte = (name: string, typeLine: string, manaValue = 0, plus = {}) => fakeCard(name, { typeLine, manaValue, manaCost: manaValue ? `{${manaValue}}` : "", ...plus });
  let depart = act(newTestGame(3), "p1", { type: "nextStep", to: "main1" });
  for (const p of joueurs) {
    const lot: [any, string][] = [
      [creature(`Ours ${p}`, 3, 5, "Creature — Bear Human Soldier", "G"), "battlefield"],
      [creature(`Drake ${p}`, 4, 4, "Legendary Creature — Dragon Zombie", "R", "Flying", 4), "battlefield"],
      [creature(`Elfe ${p}`, 2, 2, "Creature — Elf Goblin Wizard", "B", "", 2), "battlefield"],
      [creature(`Robot ${p}`, 2, 3, "Artifact Creature — Golem", "W"), "battlefield"],
      [carte(`Roc ${p}`, "Artifact", 2), "battlefield"],
      [carte(`Enchantement ${p}`, "Enchantment", 3, { colors: ["U"] }), "battlefield"],
      [carte(`Désert ${p}`, "Land — Desert", 0, { oracleText: "{T}: Add {C}." }), "battlefield"],
      ...["Forest", "Island", "Swamp", "Mountain", "Plains"].map((t): [any, string] => [carte(t, `Basic Land — ${t}`), "battlefield"]),
      [creature(`Mort ${p}`, 3, 3, "Creature — Vampire Human", "B"), "graveyard"],
      [carte(`Éclair ${p}`, "Instant", 1, { colors: ["R"] }), "graveyard"],
      [carte(`Rite ${p}`, "Sorcery", 2, { colors: ["U"] }), "graveyard"],
      [carte(`Terre morte ${p}`, "Basic Land — Forest"), "graveyard"],
      [carte(`Bidule mort ${p}`, "Artifact", 1), "graveyard"],
    ];
    for (let k = 0; k < 3; k++) lot.push([creature(`Créature ${k} ${p}`, 2, 2, "Creature — Elf Human Dragon Zombie", "G"), "library"], [carte(`Terrain ${k} ${p}`, "Basic Land — Forest"), "library"], [carte(`Équipement ${k} ${p}`, "Artifact — Equipment", 1), "library"], [carte(`Éphémère ${k} ${p}`, "Instant", 1), "library"], [carte(`Aura ${k} ${p}`, "Enchantment — Aura", 1), "library"]);
    for (const [data, zone] of lot) [depart] = poser(depart, p, data, zone);
  }
  depart = structuredClone(depart);
  for (const c of Object.values<Etat>(depart.cards)) {
    const nom = depart.cardData[c.cardId].name;
    if (c.zone === "battlefield" && /^(?:Robot|Ours p2|Elfe p1)/.test(nom)) c.tapped = true;
    if (c.zone === "battlefield" && /^Ours/.test(nom)) c.counters = { "+1/+1": 1 };
  }
  for (const mana of "WUBRGC") for (let i = 0; i < 12; i++) depart = act(depart, "p1", { type: "adjustMana", mana, delta: 1 });

  // L'état comparé avant et après chaque effet, sans les compteurs techniques qui avancent toujours.
  let notes = new Map<string, Note>();
  let suivie = "";
  const photo = (g: Etat, resolution: Etat) => {
    const { log: _l, damageEventSeq: _d, timestampCounter: _t, ...reste } = g;
    return JSON.stringify([reste, resolution.paid, resolution.optionalDone, resolution.lastObjects, resolution.exiledThisWay]);
  };
  observation.effet = (g: Etat, resolution: Etat, source: Etat, effet: Etat, executer: () => void) => {
    if ((source.ability?.sourceId ?? source.instanceId) !== suivie) return executer();
    const avant = photo(g, resolution);
    executer();
    const cle = JSON.stringify(effet);
    const note = notes.get(cle) ?? { type: effet.type, effet: cle, oui: 0, non: 0 };
    if (photo(g, resolution) !== avant) note.oui++;
    else note.non++;
    notes.set(cle, note);
  };

  /** Vide la pile, les choix faits par le bot. */
  const resoudre = (g: Etat): Etat => {
    for (let k = 0; k < 60 && (g.stack.length || g.replacementChoice); k++) {
      let fait = false;
      for (const p of joueurs) {
        const a = chooseBotAction(g, p);
        if (!a) continue;
        const nouveau = ["castSpell", "activateAbility", "nextStep", "passTurn"].includes(a.type);
        if (nouveau && !(g.priority?.playerId === p && g.stack.length)) continue;
        g = act(g, p, nouveau ? { type: "passPriority" } : a);
        fait = true;
        break;
      }
      if (!fait) break;
    }
    return g;
  };

  const connus = JSON.parse(readFileSync(root + "/packages/app/src/renderer/src/data/precon-oracle.json", "utf8")).cards;
  const rapport: unknown[] = [];
  let i = 0;
  for (const l of readFileSync(await oracleCards(), "utf8").split("\n")) {
    if (!l) continue;
    const c = JSON.parse(l);
    if (!!connus[c.name] === (process.env.TOUS === "1") || (motif && !motif.test(c.name))) continue;
    if (["token", "art_series", "emblem"].includes(c.layout) || c.legalities?.commander !== "legal" || i++ % total !== rang) continue;
    const f = c.card_faces?.[0];
    const devant: string = (c.oracle_text === undefined && f?.type_line) || c.type_line || "";
    if (/\bLand\b/.test(devant) && !/:/.test(c.oracle_text ?? "")) continue;
    const donnees = (x: any) => ({ name: x.name, manaCost: x.mana_cost ?? "", typeLine: x.type_line ?? c.type_line, oracleText: x.oracle_text ?? "", power: x.power, toughness: x.toughness, loyalty: x.loyalty, colors: x.colors ?? c.colors ?? [] });
    const data = fakeCard(c.name, {
      ...donnees({ ...f, ...c }), manaValue: c.cmc, typeLine: c.type_line, layout: c.layout, keywords: c.keywords ?? [],
      oracleText: c.oracle_text ?? c.card_faces.map((x: any) => x.oracle_text).join("\n//\n"),
      ...(c.card_faces?.length > 1 ? { faces: c.card_faces.map(donnees) } : {}),
    });
    try { if (cardSupport(data).level !== "full") continue; } catch { continue; }
    notes = new Map();
    const erreurs = new Set<string>();
    const essayer = <T,>(quoi: string, f: () => T): T | null => {
      try { return f(); } catch (e) { erreurs.add(`${quoi} ${(e as Error).message}`.slice(0, 90)); return null; }
    };
    /** Joue une fois chaque sorte d'action de la carte (mode, kicker, face…) ; renvoie la partie où elle est arrivée sur le champ de bataille. */
    const jouer = (g: Etat, id: string, max: number): Etat | null => {
      suivie = id;
      const actions: any[] = essayer("coups", () => legalActions(g, "p1", { limit: 12 }).actions.filter((a: any) => a.cardId === id && a.type !== "tapForMana")) ?? [];
      const sortes = new Map(actions.slice().reverse().map((a) => [[a.type, a.index, JSON.stringify(a.modes), a.kicked, a.faceIndex].join("|"), a]));
      const suites = [...sortes.values()].slice(0, max).map((a) => essayer("jeu", () => resoudre(act(g, "p1", a))));
      return suites.find((s) => s?.cards[id]?.zone === "battlefield") ?? null;
    };
    essayer("carte", () => {
      let [g, id] = poser(depart, "p1", data, "hand");
      const arrivee = jouer(g, id, 8);
      if (/\b(?:Instant|Sorcery)\b/.test(devant)) return;
      if (arrivee) {
        g = structuredClone(arrivee);
        delete g.cards[id].summoningSick;
      } else {
        [g, id] = poser(depart, "p1", data);
        g = resoudre(g);
      }
      jouer(g, id, 6);
      suivie = id;
      // Combat, fin de tour, entretiens : les déclencheurs d'étape et de combat.
      essayer("tour", () => {
        const avancer = (h: Etat, but: (h: Etat) => boolean): Etat => {
          for (let k = 0; k < 80 && !but(h); k++) {
            h = resoudre(h);
            if (but(h)) break;
            let r = applyAction(h, { actorId: h.turn.activePlayerId, action: { type: "nextStep" } });
            if (!r.ok) {
              const [p, a] = joueurs.map((q) => [q, chooseBotAction(h, q)] as const).find(([, x]) => x) ?? [];
              if (!p) break;
              r = applyAction(h, { actorId: p, action: a });
              if (!r.ok) break;
            }
            h = r.state;
          }
          return h;
        };
        let h = resoudre(act(g, "p1", { type: "nextStep", to: "declareAttackers" }));
        const attaquants = Object.values<Etat>(h.cards)
          .filter((x) => x.zone === "battlefield" && x.controllerId === "p1" && !x.tapped && /Creature/.test(h.cardData[x.cardId].typeLine) && (x.instanceId === id || /Drake|Ours/.test(h.cardData[x.cardId].name)))
          .map((x) => ({ cardId: x.instanceId, defender: "p2" }));
        const r = applyAction(h, { actorId: "p1", action: { type: "declareAttackers", attackers: attaquants } });
        if (r.ok) h = resoudre(r.state);
        h = avancer(h, (x) => x.turn.activePlayerId !== "p1");
        h = avancer(h, (x) => x.turn.activePlayerId === "p1");
        avancer(h, (x) => x.turn.step === "main1");
      });
    });
    const muets = [...notes.values()].filter((n) => !n.oui).map(({ type, effet, non }) => ({ type, effet: JSON.parse(effet), fois: non }));
    if (muets.length || erreurs.size) rapport.push({ carte: c.name, texte: data.oracleText, muets, erreurs: [...erreurs] });
  }
  return rapport;
}

if (process.env.TRANCHE) {
  const [i, n] = process.env.TRANCHE.split("/").map(Number) as [number, number];
  const rapport = await tranche(i, n, process.argv[3] ? new RegExp(process.argv[3]) : null);
  process.send!(rapport, () => process.exit(0));
} else {
  if (!process.argv[2]) throw new Error("Usage : npx tsx scripts/aller-retour/effets-muets.mts <rapport.json> [motif de nom]");
  await oracleCards(); // téléchargé une seule fois
  const n = Math.max(1, availableParallelism());
  const morceaux = await Promise.all(Array.from({ length: n }, (_, i) => new Promise<unknown[]>((ok, ko) => {
    const p = fork(fileURLToPath(import.meta.url), process.argv.slice(2), { env: { ...process.env, TRANCHE: `${i}/${n}` }, execArgv: process.execArgv });
    let recu: unknown[] | null = null;
    p.on("message", (m) => { recu = m as unknown[]; });
    p.on("exit", (code) => (recu ? ok(recu) : ko(new Error(`tranche ${i} arrêtée (code ${code})`))));
  })));
  const rapport = morceaux.flat() as { carte: string; muets: unknown[] }[];
  writeFileSync(process.argv[2], JSON.stringify(rapport.sort((a, b) => a.carte.localeCompare(b.carte, "en")), null, 1));
  console.log(`${rapport.reduce((s, r) => s + r.muets.length, 0)} effets sans conséquence sur ${rapport.length} cartes`);
}
