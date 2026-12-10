/**
 * Outil en ligne de commande du serveur central (connexion Discord seule).
 *
 * Serveur hébergé sur Cloudflare (voir docs/serveur-central.md) :
 *   npm run central -- groupes --distant https://magic-trims-central.xxx.workers.dev --cle CLE
 *   npm run central -- nouveau-groupe "Les amis" --serveur-discord ID [--role-discord ID] --distant … --cle CLE
 *   npm run central -- lier-discord "Les amis" --serveur-discord ID [--role-discord ID] --distant … --cle CLE
 *   npm run central -- reinitialiser --oui --distant … --cle CLE      efface TOUTES les données
 *   npm run central -- migrer --depuis URL --cle-depuis CLE --vers URL --cle-vers CLE [--groupe "Source=Cible"] [--essai]
 *                                                                     copie groupes, membres, decks et historique vers un autre serveur
 *
 * Essai local, sans Cloudflare (DISCORD_CLIENT_ID et DISCORD_CLIENT_SECRET exigés) :
 *   npm run central                        démarre un serveur sur ce PC (port 47475)
 *   npm run central -- groupes             groupes de la base locale
 *   npm run central -- nouveau-groupe Nom --serveur-discord ID   crée un groupe dans la base locale
 * Options locales : --port 47475, --base chemin/central.sqlite.
 */
import { homedir } from "node:os";
import { join } from "node:path";
import { CENTRAL_DEFAULT_PORT, normalizeCentralUrl } from "@magic-trims/core";
import { RESET_CONFIRMATION } from "./handler.js";
import { migrate } from "./migrer.js";
import { CentralStore, type GroupInfo } from "./store.js";

// Chargé seulement pour la base locale : `node:sqlite` affiche un avertissement inutile sinon.
const local = () => import("./server.js");

const args = process.argv.slice(2);
function option(name: string): string | undefined {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const value = args[i + 1];
  args.splice(i, 2);
  return value;
}
const remote = option("--distant") ?? process.env.MAGIC_TRIMS_CENTRAL_URL;
const adminKey = option("--cle") ?? process.env.MAGIC_TRIMS_CENTRAL_ADMIN_KEY;
const port = Number(option("--port") ?? CENTRAL_DEFAULT_PORT);
const dbPath = option("--base") ?? join(homedir(), ".magic-trims", "central.sqlite");
const guildId = option("--serveur-discord");
const roleId = option("--role-discord");
const fromUrl = option("--depuis");
const fromKey = option("--cle-depuis");
const toUrl = option("--vers");
const toKey = option("--cle-vers");
const groupArgs: string[] = [];
for (let g = option("--groupe"); g !== undefined; g = option("--groupe")) groupArgs.push(g);
const dryRun = args.includes("--essai") && (args.splice(args.indexOf("--essai"), 1), true);
const confirmed = args.includes("--oui") && (args.splice(args.indexOf("--oui"), 1), true);
const [command, ...rest] = args;

function printGroups(groups: GroupInfo[]): void {
  if (groups.length === 0) console.log("  (aucun groupe)");
  for (const g of groups) console.log(`  ${g.name}   (serveur Discord ${g.guildId}${g.roleId ? `, rôle ${g.roleId}` : ""})`);
}

async function admin<T>(method: string, body?: unknown, path = "groups"): Promise<T> {
  if (!adminKey) throw new Error("Indique la clé d'administration avec --cle.");
  const url = normalizeCentralUrl(remote!);
  const res = await fetch(`${url}/api/admin/${path}`, {
    method,
    headers: { Authorization: `Bearer ${adminKey}`, "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  }).catch(() => {
    throw new Error(`Serveur central injoignable : ${url}`);
  });
  const data = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) throw new Error(data?.error ?? `Le serveur a répondu ${res.status}.`);
  return data as T;
}

const needGuild = () => {
  if (!guildId) throw new Error("Indique le serveur Discord avec --serveur-discord <identifiant>.");
  return guildId;
};

if (command === "migrer") {
  try {
    if (!fromUrl || !fromKey || !toUrl || !toKey) {
      throw new Error("Usage : migrer --depuis URL --cle-depuis CLE --vers URL --cle-vers CLE [--groupe \"Nom source=Nom cible\"] [--essai]");
    }
    const groupMap: Record<string, string> = {};
    for (const g of groupArgs) {
      const [a, b] = g.split("=");
      if (!a || !b) throw new Error(`--groupe attend « Nom source=Nom cible » (reçu : ${g}).`);
      groupMap[a.trim()] = b.trim();
    }
    const report = await migrate({ from: { url: fromUrl, key: fromKey }, to: { url: toUrl, key: toKey }, groupMap, dryRun, log: (l) => console.log(l) });
    for (const g of report.groups) console.log(`Groupe « ${g.source} » → « ${g.target} »${g.created ? " (créé)" : ""}.`);
    for (const m of report.renamedMembers) console.log(`Membre renommé : « ${m.from} » → « ${m.to} ».`);
    console.log(dryRun ? "Essai terminé : rien n'a été écrit." : "Migration terminée. Elle peut être relancée sans risque.");
    process.exit(0);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

if (command === "groupes" || command === "nouveau-groupe" || command === "lier-discord" || command === "reinitialiser") {
  try {
    if (command === "reinitialiser") {
      if (!confirmed) {
        throw new Error("Cette commande efface TOUTES les données (groupes, joueurs, decks partagés, historique). Relance-la avec --oui pour confirmer.");
      }
      if (remote) await admin("POST", { confirm: RESET_CONFIRMATION }, "reset");
      else {
        await local().then(({ nodeSql }) => {
          const sql = nodeSql(dbPath);
          new CentralStore(sql).reset();
          sql.close();
        });
      }
      console.log("Données effacées. Recrée le groupe : nouveau-groupe \"Nom\" --serveur-discord <ID>.");
    } else if (command === "lier-discord") {
      const ref = rest.join(" ");
      if (!ref) throw new Error("Indique le groupe (nom).");
      const guild = needGuild();
      const group = remote
        ? await admin<GroupInfo>("PUT", { group: ref, guildId: guild, roleId: roleId ?? "" })
        : await local().then(({ nodeSql }) => {
            const sql = nodeSql(dbPath);
            const g = new CentralStore(sql).setGroupDiscord(ref, guild, roleId ?? null);
            sql.close();
            return g;
          });
      if (!group) throw new Error("Groupe inconnu.");
      console.log(`Groupe « ${group.name} » relié au serveur Discord ${group.guildId}${group.roleId ? ` (rôle ${group.roleId})` : ""}.`);
    } else if (command === "nouveau-groupe") {
      const name = rest.join(" ");
      const discord = { guildId: needGuild(), ...(roleId ? { roleId } : {}) };
      const group = remote
        ? await admin<GroupInfo>("POST", { name, ...discord })
        : await local().then(({ nodeSql }) => {
            const sql = nodeSql(dbPath);
            const g = new CentralStore(sql).createGroup(name, discord);
            sql.close();
            return g;
          });
      console.log(`Groupe « ${group.name} » créé : les membres du serveur Discord ${group.guildId}${group.roleId ? ` ayant le rôle ${group.roleId}` : ""} peuvent le rejoindre.`);
    } else {
      const groups = remote
        ? (await admin<{ groups: GroupInfo[] }>("GET")).groups
        : await local().then(({ nodeSql }) => {
            const sql = nodeSql(dbPath);
            const g = new CentralStore(sql).listGroups();
            sql.close();
            return g;
          });
      console.log("Groupes :");
      printGroups(groups);
    }
    process.exit(0);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
} else if (command) {
  console.error(`Commande inconnue : ${command}. Commandes : groupes, nouveau-groupe <nom>, lier-discord <groupe>, migrer, reinitialiser --oui.`);
  process.exit(1);
}

// Essai local.
const clientId = process.env.DISCORD_CLIENT_ID;
const clientSecret = process.env.DISCORD_CLIENT_SECRET;
if (!clientId || !clientSecret) {
  console.error("Le serveur central exige une application Discord : définis DISCORD_CLIENT_ID et DISCORD_CLIENT_SECRET (voir docs/serveur-central.md).");
  process.exit(1);
}
const { startCentralServer } = await local();
const server = await startCentralServer({ port, dbPath, discord: { clientId, clientSecret }, ...(process.env.DISCORD_WEBHOOK_URL ? { webhookUrl: process.env.DISCORD_WEBHOOK_URL } : {}), ...(process.env.DISCORD_RESULTS_WEBHOOK_URL ? { resultsWebhookUrl: process.env.DISCORD_RESULTS_WEBHOOK_URL } : {}), ...(process.env.DISCORD_DECKS_WEBHOOK_URL ? { decksWebhookUrl: process.env.DISCORD_DECKS_WEBHOOK_URL } : {}) });
console.log(`Serveur central d'essai lancé : http://localhost:${server.port}`);
console.log(`Données : ${dbPath}`);
if (server.store.needsReset) console.log("\nCette base vient de l'ancien système : lance d'abord « npm run central -- reinitialiser --oui ».");
else {
  console.log("\nGroupes :");
  printGroups(server.store.listGroups());
}
console.log("Redirect URI à déclarer dans l'application Discord : " + `http://localhost:${server.port}/api/auth/callback`);
console.log("Ctrl+C pour arrêter.");

const stop = async () => {
  await server.close();
  process.exit(0);
};
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
