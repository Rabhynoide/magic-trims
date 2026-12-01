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
  const meta = (await (await fetch("https://api.scryfall.com/bulk-data/oracle-cards")).json()) as { download_uri: string; updated_at: string };
  const stamp = meta.updated_at.replace(/\D/g, "").slice(0, 14);
  const file = `${dir}/oracle-cards-${stamp}.jsonl`;
  if (!existsSync(file)) {
    console.log("Téléchargement du bulk Oracle Cards", stamp);
    const buf = Buffer.from(await (await fetch(meta.download_uri)).arrayBuffer());
    writeFileSync(file, meta.download_uri.endsWith(".gz") ? gunzipSync(buf) : buf);
  }
  return file;
}
