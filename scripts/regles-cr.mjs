// Télécharge les Comprehensive Rules officielles (texte) et les découpe en
// petits fichiers dans docs/cr/ : une section de trois chiffres par fichier
// (docs/cr/603.md), plus INDEX.md et glossaire.md.
//
// Usage :
//   node scripts/regles-cr.mjs                 # cherche le .txt courant sur le site de Wizards
//   node scripts/regles-cr.mjs <url ou fichier.txt>
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const racine = join(dirname(fileURLToPath(import.meta.url)), "..");
const sortie = join(racine, "docs", "cr");
const PAGE = "https://magic.wizards.com/en/rules";

async function lire(source) {
  if (source && existsSync(source)) return readFileSync(source, "utf8");
  let url = source;
  if (!url) {
    const html = await (await fetch(PAGE)).text();
    const m = html.match(/https:\/\/media\.wizards\.com\/[^"'\s]*MagicCompRules[^"'\s]*\.txt/i);
    if (!m) throw new Error(`Lien .txt introuvable sur ${PAGE} : passer l'URL en argument.`);
    url = m[0];
  }
  url = url.replace(/ /g, "%20");
  console.log("Téléchargement :", url);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status} pour ${url}`);
  return await r.text();
}

const brut = (await lire(process.argv[2])).replace(/^﻿/, "").replace(/\r\n?/g, "\n");
const lignes = brut.split("\n");
const date = (brut.match(/effective as of ([^.\n]+)\./i) ?? [])[1] ?? "date inconnue";

// Le texte contient la table des matières, puis le corps (deuxième « 1. Game Concepts »),
// puis « Glossary » et « Credits » (deuxième occurrence de chacun).
const nthIndex = (re, n) => {
  let k = 0;
  for (let i = 0; i < lignes.length; i++) if (re.test(lignes[i]) && ++k === n) return i;
  throw new Error(`Repère introuvable : ${re}`);
};
const debutCorps = nthIndex(/^1\. Game Concepts$/, 2);
const debutGloss = nthIndex(/^Glossary$/, 2);
const debutCredits = nthIndex(/^Credits$/, 2);
const intro = lignes.slice(0, nthIndex(/^Contents$/, 1)).join("\n").trim();

const entete = (titre) =>
  `<!-- Généré par scripts/regles-cr.mjs : ne pas modifier à la main. -->\n# ${titre}\n\n` +
  `> Comprehensive Rules de Magic: The Gathering (anglais), en vigueur le ${date}. © Wizards of the Coast.\n\n`;

// Découpage du corps : « 100. General » ouvre la section 100 ; « 1. Game Concepts » ouvre le chapitre 1.
const sections = new Map(); // "603" -> { titre, chapitre, lignes[] }
const chapitres = new Map(); // "6" -> titre
let courante = null;
let chapitre = "";
for (const l of lignes.slice(debutCorps, debutGloss)) {
  let m;
  if ((m = l.match(/^(\d)\. (.+)$/))) {
    chapitre = m[1];
    chapitres.set(m[1], m[2]);
    courante = null;
  } else if ((m = l.match(/^(\d{3})\. (.+)$/))) {
    courante = { num: m[1], titre: m[2], chapitre, lignes: [] };
    sections.set(m[1], courante);
  } else if (courante) {
    courante.lignes.push(l);
  }
}

rmSync(sortie, { recursive: true, force: true });
mkdirSync(sortie, { recursive: true });

for (const s of sections.values()) {
  const corps = s.lignes.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  writeFileSync(
    join(sortie, `${s.num}.md`),
    entete(`${s.num}. ${s.titre}`) + `Chapitre ${s.chapitre} : ${chapitres.get(s.chapitre)}\n\n${corps}\n`,
  );
}

// Glossaire : entrées séparées par des lignes vides.
const gloss = lignes.slice(debutGloss + 1, debutCredits).join("\n").replace(/\n{3,}/g, "\n\n").trim();
writeFileSync(join(sortie, "glossaire.md"), entete("Glossaire") + gloss + "\n");

// Index : chapitres, sections et nombre de lignes (pour estimer le coût de lecture).
let idx = entete("Index des règles") +
  "Lire seulement la section utile : `docs/cr/<numéro à trois chiffres>.md` (la règle 603.7 est dans `603.md`). " +
  "Chercher un numéro : `grep -n \"^603.7\" docs/cr/603.md`. Mots-clés : `glossaire.md`.\n" +
  "Mise à jour : `node scripts/regles-cr.mjs [url]` (voir docs/cr/README.md).\n";
let dernier = "";
for (const s of sections.values()) {
  if (s.chapitre !== dernier) {
    dernier = s.chapitre;
    idx += `\n## ${s.chapitre}. ${chapitres.get(s.chapitre)}\n\n`;
  }
  idx += `- [${s.num}](${s.num}.md) ${s.titre} (${s.lignes.filter((x) => x.trim()).length} lignes)\n`;
}
idx += `\n## Divers\n\n- [glossaire](glossaire.md)\n`;
writeFileSync(join(sortie, "INDEX.md"), idx);

writeFileSync(
  join(sortie, "README.md"),
  `# Comprehensive Rules en local\n\nVersion : ${date}.\n\n` +
  `Source : fichier texte officiel publié par Wizards of the Coast (${PAGE}). ` +
  `Les fichiers de ce dossier sont **générés** : ne pas les modifier à la main, relancer \`node scripts/regles-cr.mjs\` ` +
  `(ou avec l'URL / le chemin du .txt) à chaque nouvelle extension, puis committer le résultat.\n\n` +
  `## Usage pour les fils de travail\n\n` +
  `1. Ouvrir \`INDEX.md\` (une ligne par section), puis seulement \`<section>.md\` concernée.\n` +
  `2. Ou \`grep -rn "^616.1" docs/cr/\` pour une règle précise.\n` +
  `3. Les définitions de termes sont dans \`glossaire.md\`.\n` +
  `4. Citer la règle par son numéro dans les commentaires et dans \`docs/regles.md\`.\n\n` +
  `## Licence\n\nTexte © Wizards of the Coast LLC, reproduit pour référence interne (usage privé, non commercial). ` +
  `Magic: The Gathering est une marque de Wizards of the Coast. Magic Trims n'est ni affilié ni approuvé par Wizards.\n\n` +
  `## Introduction officielle\n\n${intro.replace(/^[^\n]*\n+/, "")}\n`,
);
console.log(`${sections.size} sections, version ${date}, écrit dans ${sortie}`);
