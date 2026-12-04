// Mesure avant / après d'une PR du moteur, en une commande :
//   node scripts/photo-moteur/mesure.mjs [référence]       (référence par défaut : origin/main)
// « Avant » = la référence, extraite dans un worktree temporaire (aucun stash, la copie de travail n'est pas touchée).
// « Après » = la copie de travail actuelle, modifications non commitées comprises.
// Photos dans MESURE_DIR (par défaut <tmp>/photo-moteur/), puis comparaison par cmp.mjs.
// Code de sortie 1 s'il y a une baisse ou une carte en erreur (régression), 0 sinon.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const ref = process.argv[2] ?? "origin/main";
const dir = process.env.MESURE_DIR ?? join(tmpdir(), "photo-moteur");
const avant = join(dir, "avant.json");
const apres = join(dir, "apres.json");
const wt = join(dir, "worktree-avant");
mkdirSync(dir, { recursive: true });

const run = (cmd, args, env = {}) => execFileSync(cmd, args, { cwd: root, stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, ...env }, encoding: "utf8" });
const snap = (out, from) => {
  console.log(`Photo ${from === root ? "après (copie de travail)" : `avant (${ref})`}…`);
  process.stdout.write(run("npx", ["--yes", "tsx", "scripts/photo-moteur/snap.mts", out], { ROOT: from }));
};

if (ref.startsWith("origin/")) {
  try { run("git", ["fetch", "--quiet", "origin", ref.slice("origin/".length)]); } catch { console.log(`(fetch de ${ref} impossible : référence locale utilisée)`); }
}
if (existsSync(wt)) { try { run("git", ["worktree", "remove", "--force", wt]); } catch { rmSync(wt, { recursive: true, force: true }); } }
run("git", ["worktree", "add", "--quiet", "--detach", wt, ref]);
try {
  snap(avant, wt);
} finally {
  run("git", ["worktree", "remove", "--force", wt]);
}
snap(apres, root);

const out = run("node", ["scripts/photo-moteur/cmp.mjs", avant, apres]);
process.stdout.write(out);
const baisses = Number(/baisses (\d+)/.exec(out)?.[1] ?? 0);
const erreurs = out.split("\n").filter((l) => l.startsWith("ERR")).length;
if (baisses || erreurs) {
  console.log(`\nRÉGRESSION : ${baisses} baisse(s), ${erreurs} erreur(s). Corriger le motif (ou son rang) avant de pousser.`);
  process.exit(1);
}
console.log("\nAucune régression. Vérifier les « lectures changées » restantes avant de pousser.");
