// Rapport du benchmark de bots (benchmark.mts) : regroupe les parties par famille de problème, par deck et par carte.
export interface Enregistrement {
  cle: string;
  deck: string;
  siege: number;
  adversaires: string[];
  graine: number;
  fin: string;
  vainqueurs: string[];
  tours: number;
  actions: number;
  detail?: string;
  crash?: string;
  incoherences?: string[];
  refus: Record<string, number>;
  manuel: Record<string, number>;
  vues: string[];
  jouees: string[];
  replay?: string;
  secondes: number;
}

/** Parties finies mais lentes (secondes) : même seuil que `--seuil-lente` de benchmark.mts. */
const SEUIL_LENTE = 60;
/** Objets du jeu qui ne sont pas des cartes de deck (donjons, Anneau, Initiative, emblèmes et effets de planeswalkers) : jamais « lancés », donc pas des cartes à signaler. */
const PSEUDO_CARTE = /^(Lost Mine of Phandelver|Undercity|Tomb of Annihilation|Dungeon of the Mad Mage|Tales of the Initiative|L'Anneau|The Ring|The Initiative|Emblème de |Effet de |Emblem |Effect of )/;

interface Groupe { famille: string; gravite: number; signature: string; parties: number; occurrences: number; decks: Set<string>; exemples: Enregistrement[] }

const norm = (s: string): string => s.replace(/\(c[a-z0-9]{6,}\)/g, "(id)").replace(/\d+/g, "N").replace(/\s+/g, " ").trim();
const FAMILLES = {
  plantage: { gravite: 1, titre: "Plantages (exception dans le moteur)" },
  gel: { gravite: 1, titre: "Gels (partie sans réponse)" },
  incoherence: { gravite: 2, titre: "États impossibles (invariants)" },
  blocage: { gravite: 2, titre: "Blocages (personne ne peut agir)" },
  "sans-fin": { gravite: 3, titre: "Parties sans fin (limite de tours ou d'actions)" },
  refus: { gravite: 4, titre: "Actions refusées par le moteur (le bot a tenté un coup illégal)" },
  manuel: { gravite: 5, titre: "Effets laissés à la main (non gérés par le moteur)" },
} as const;
type Famille = keyof typeof FAMILLES;

/** Première cause d'un plantage : message normalisé + première ligne de pile dans le moteur. */
function signaturePlantage(crash: string): string {
  const lignes = crash.split("\n");
  const msg = (lignes.find((l) => /^\S*Error|^[A-Za-z]+Error|: /.test(l)) ?? lignes[0] ?? "").replace(/^.* : /, "").slice(0, 160);
  const frame = lignes.find((l) => /packages[\\/]core[\\/]src[\\/]/.test(l));
  const lieu = frame ? /packages[\\/]core[\\/]src[\\/]([^:)]+)/.exec(frame)?.[1]?.replace(/\\/g, "/") : undefined;
  return `${norm(msg)}${lieu ? ` @ ${lieu}` : ""}`;
}

export function construireRapport(recs: Enregistrement[], moteur?: { version: string; commit?: string }): { markdown: string; problemesCsv: string; decksCsv: string; cartesCsv: string; resume: string } {
  const groupes = new Map<string, Groupe>();
  const ajouter = (famille: Famille, signature: string, r: Enregistrement, occurrences = 1) => {
    const cle = `${famille}|${signature}`;
    let g = groupes.get(cle);
    if (!g) groupes.set(cle, (g = { famille, gravite: FAMILLES[famille].gravite, signature, parties: 0, occurrences: 0, decks: new Set(), exemples: [] }));
    g.parties++;
    g.occurrences += occurrences;
    g.decks.add(r.deck);
    if (g.exemples.length < 3) g.exemples.push(r);
  };
  const fins: Record<string, number> = {};
  for (const r of recs) {
    fins[r.fin] = (fins[r.fin] ?? 0) + 1;
    if (r.fin === "plantage") ajouter("plantage", signaturePlantage(r.crash ?? "plantage"), r);
    else if (r.fin === "gel") ajouter("gel", r.deck, r);
    else if (r.fin === "incoherence") ajouter("incoherence", norm((r.incoherences?.[0] ?? r.detail ?? "incohérence").replace(/ \([^()]*\)$/, "")), r);
    else if (r.fin === "blocage") ajouter("blocage", norm(r.detail ?? "blocage"), r);
    else if (r.fin === "limite") ajouter("sans-fin", r.deck, r);
    for (const [k, n] of Object.entries(r.refus)) ajouter("refus", norm(k), r, n);
    for (const [k, n] of Object.entries(r.manuel)) ajouter("manuel", norm(k), r, n);
  }
  const liste = [...groupes.values()].sort((a, b) => a.gravite - b.gravite || b.parties - a.parties);

  // Decks
  const parDeck = new Map<string, Enregistrement[]>();
  for (const r of recs) parDeck.set(r.deck, [...(parDeck.get(r.deck) ?? []), r]);
  const compte = (rs: Enregistrement[], f: string) => rs.filter((r) => r.fin === f).length;
  const decksLignes = [...parDeck.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([deck, rs]) => ({
    deck, parties: rs.length,
    victoires: rs.filter((r) => r.vainqueurs.includes(deck)).length,
    tours: rs.reduce((s, r) => s + r.tours, 0) / rs.length,
    actions: rs.reduce((s, r) => s + r.actions, 0) / rs.length,
    plantages: compte(rs, "plantage"), gels: compte(rs, "gel"), blocages: compte(rs, "blocage"), incoherences: compte(rs, "incoherence"), sansFin: compte(rs, "limite"),
    avecRefus: rs.filter((r) => Object.keys(r.refus).length).length, avecManuel: rs.filter((r) => Object.keys(r.manuel).length).length,
    secondes: rs.reduce((s, r) => s + r.secondes, 0) / rs.length,
  }));

  // Cartes
  const cartes = new Map<string, { vue: number; jouee: number }>();
  for (const r of recs) {
    const jouees = new Set(r.jouees);
    for (const n of r.vues) {
      const c = cartes.get(n) ?? { vue: 0, jouee: 0 };
      c.vue++;
      if (jouees.has(n)) c.jouee++;
      cartes.set(n, c);
    }
  }
  const pseudo = [...cartes.keys()].filter((n) => PSEUDO_CARTE.test(n)).length;
  const jamais = [...cartes.entries()].filter(([n, c]) => !PSEUDO_CARTE.test(n) && c.vue >= 10 && c.jouee === 0).sort((a, b) => b[1].vue - a[1].vue);

  const csv = (rows: (string | number)[][]) => "﻿" + rows.map((r) => r.map((v) => (typeof v === "number" ? String(v).replace(".", ",") : `"${v.replace(/"/g, '""')}"`)).join(";")).join("\r\n") + "\r\n";
  const problemesCsv = csv([
    ["gravité", "famille", "signature", "parties touchées", "occurrences", "decks distincts", "decks", "exemple (clé)", "graine", "replay"],
    ...liste.map((g) => [g.gravite, g.famille, g.signature, g.parties, g.occurrences, g.decks.size, [...g.decks].slice(0, 8).join(" | "), g.exemples[0]!.cle, g.exemples[0]!.graine, g.exemples[0]!.replay ?? ""]),
  ]);
  const decksCsv = csv([
    ["deck", "parties", "victoires", "taux de victoire %", "tours moyens", "actions moyennes", "plantages", "gels", "blocages", "incohérences", "sans fin", "parties avec refus", "parties avec effets à la main", "secondes moyennes"],
    ...decksLignes.map((d) => [d.deck, d.parties, d.victoires, Math.round((1000 * d.victoires) / d.parties) / 10, Math.round(d.tours * 10) / 10, Math.round(d.actions), d.plantages, d.gels, d.blocages, d.incoherences, d.sansFin, d.avecRefus, d.avecManuel, Math.round(d.secondes * 10) / 10]),
  ]);
  const cartesCsv = csv([["carte", "parties où elle est sortie", "parties où elle a été jouée", "taux %"], ...[...cartes.entries()].sort((a, b) => a[1].jouee / a[1].vue - b[1].jouee / b[1].vue || b[1].vue - a[1].vue).map(([n, c]) => [n, c.vue, c.jouee, Math.round((1000 * c.jouee) / c.vue) / 10])]);

  // Markdown
  const L: string[] = [];
  const total = recs.length;
  L.push("# Rapport de benchmark de bots", "");
  if (moteur) L.push(`Version du moteur : **${moteur.version}**${moteur.commit ? ` (code ${moteur.commit})` : ""}. À citer dans chaque issue : un bug n'existe que pour cette version du moteur.`, "");
  L.push(`${total} parties, ${parDeck.size} decks. Fins : ${Object.entries(fins).map(([k, v]) => `${k} ${v}`).join(" · ")}.`, "");
  L.push("Pour revoir un cas : `npx tsx scripts/bots/benchmark.mts --sortie <dossier> --refaire \"<clé>\"` (mêmes graine et decks : mêmes actions). Les parties fautives ont aussi un fichier dans `replays/` (`parties.mts --rejouer`).", "");
  for (const f of Object.keys(FAMILLES) as Famille[]) {
    const gs = liste.filter((g) => g.famille === f);
    L.push(`## ${FAMILLES[f].titre}`, "");
    if (!gs.length) { L.push("Aucun.", ""); continue; }
    const max = f === "manuel" ? 40 : 15;
    L.push(`${gs.length} signature(s), ${gs.reduce((s, g) => s + g.parties, 0)} partie(s) touchée(s).`, "");
    for (const g of gs.slice(0, max)) {
      L.push(`- **${g.signature}** : ${g.parties} partie(s)${g.occurrences !== g.parties ? `, ${g.occurrences} fois` : ""}, ${g.decks.size} deck(s) (${[...g.decks].slice(0, 4).join(", ")}${g.decks.size > 4 ? "…" : ""}). Exemple : \`${g.exemples[0]!.cle}\`${g.exemples[0]!.replay ? ` (${g.exemples[0]!.replay})` : ""}`);
    }
    if (gs.length > max) L.push(`- … ${gs.length - max} autres dans problemes.csv`);
    L.push("");
  }
  const lentes = recs.filter((r) => r.fin !== "gel" && r.secondes >= SEUIL_LENTE).sort((a, b) => b.secondes - a.secondes);
  L.push(`## Parties lentes (finies, mais plus de ${SEUIL_LENTE} s)`, "");
  if (!lentes.length) L.push("Aucune.", "");
  else {
    L.push(`${lentes.length} partie(s) : une action trop lente est le même défaut qu'un gel (#848), mais sous la limite de durée. Rejouer avec \`--refaire "<clé>"\` ou le replay.`, "");
    for (const r of lentes.slice(0, 15)) L.push(`- \`${r.cle}\` : ${Math.round(r.secondes)} s, ${r.actions} actions, tour ${r.tours} (fin : ${r.fin})${r.replay ? ` (${r.replay})` : ""}`);
    if (lentes.length > 15) L.push(`- … ${lentes.length - 15} autres (colonne « secondes » de benchmark.jsonl)`);
    L.push("");
  }
  L.push("## Cartes jamais jouées malgré plusieurs apparitions", "");
  L.push("Une carte sortie de la bibliothèque au moins 10 parties sans jamais être lancée, posée ou activée : le bot ne sait pas la jouer, ou le moteur la refuse. Voir `cartes.csv` pour toutes les cartes.", "");
  const nonJouees = [...cartes.entries()].filter(([n, c]) => !PSEUDO_CARTE.test(n) && c.jouee === 0).length;
  L.push(`${cartes.size - pseudo} cartes différentes sorties (${pseudo} donjons, Anneau, Initiative et emblèmes écartés, toujours visibles dans cartes.csv), dont ${nonJouees} jamais jouées (${jamais.length} avec au moins 10 apparitions). Avec le bot « test » (\`--ia test\`, défaut) les éphémères, rituels et capacités activées sont lancés au hasard ; une carte qui reste ici est donc refusée par le moteur ou sans coup légal (voir les actions refusées plus haut).`, "");
  L.push(jamais.length ? jamais.slice(0, 60).map(([n, c]) => `${n} (${c.vue})`).join(", ") + (jamais.length > 60 ? `… (+${jamais.length - 60})` : "") : "Aucune.", "");
  L.push("## Decks", "", "| Deck | Parties | Victoires | Tours | Plantages | Gels | Blocages | Incohérences | Sans fin |", "|---|---|---|---|---|---|---|---|---|");
  for (const d of decksLignes) L.push(`| ${d.deck} | ${d.parties} | ${d.victoires} | ${d.tours.toFixed(1)} | ${d.plantages} | ${d.gels} | ${d.blocages} | ${d.incoherences} | ${d.sansFin} |`);
  L.push("");
  const graves = liste.filter((g) => g.gravite <= 3);
  const resume = `${total} parties ; ${graves.length} signature(s) de problème grave (plantages ${liste.filter((g) => g.famille === "plantage").length}, gels ${liste.filter((g) => g.famille === "gel").length}, incohérences ${liste.filter((g) => g.famille === "incoherence").length}, blocages ${liste.filter((g) => g.famille === "blocage").length}, sans fin ${liste.filter((g) => g.famille === "sans-fin").length}).`;
  return { markdown: L.join("\n"), problemesCsv, decksCsv, cartesCsv, resume };
}
