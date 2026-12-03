// Bulk « Oracle Cards » de Scryfall en cache : téléchargé seulement s'il manque (ou avec ORACLE_REFRESH=1, à chaque nouvelle extension).
// Dossier : ORACLE_DIR, sinon /mnt/project-files/donnees/ s'il existe, sinon /tmp/oracle-cache/. Le plus récent `oracle-cards-<date>.jsonl` sert.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
export async function oracleCards(arg?: string): Promise<string> {
  if (arg) return arg;
  if (process.env.ORACLE) return process.env.ORACLE;
  const dir = process.env.ORACLE_DIR ?? (existsSync("/mnt/project-files/donnees") ? "/mnt/project-files/donnees" : "/tmp/oracle-cache");
  mkdirSync(dir, { recursive: true });
  const local = readdirSync(dir).filter((f) => /^oracle-cards-\d+\.jsonl$/.test(f)).sort().at(-1);
  if (local && !process.env.ORACLE_REFRESH) return `${dir}/${local}`;
  // Scryfall demande un User-Agent et un Accept explicites ; le lien du fichier est `jsonl_download_uri` (JSON Lines, gzip), `download_uri` sur l'ancienne API.
  const headers = { "User-Agent": "magic-trims-photo-moteur/1.0", Accept: "application/json" };
  const meta = (await (await fetch("https://api.scryfall.com/bulk-data/oracle-cards", { headers })).json()) as { download_uri?: string; jsonl_download_uri?: string; updated_at: string };
  const uri = meta.jsonl_download_uri ?? meta.download_uri;
  if (!uri || !meta.updated_at) throw new Error(`Réponse inattendue de Scryfall : ${JSON.stringify(meta).slice(0, 200)}`);
  const stamp = meta.updated_at.replace(/\D/g, "").slice(0, 14);
  const file = `${dir}/oracle-cards-${stamp}.jsonl`;
  if (!existsSync(file)) {
    console.log("Téléchargement du bulk Oracle Cards", stamp);
    const buf = Buffer.from(await (await fetch(uri, { headers: { "User-Agent": headers["User-Agent"] } })).arrayBuffer());
    writeFileSync(file, uri.endsWith(".gz") ? gunzipSync(buf) : buf);
  }
  return file;
}
