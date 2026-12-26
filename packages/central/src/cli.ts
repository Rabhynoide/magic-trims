/**
 * Outil en ligne de commande du serveur central (connexion Discord seule).
 *
 * Serveur maison (voir docs/serveur-maison.md), clé d'administration ADMIN_KEY :
 *   npm run central -- groupes --distant https://mtg.trimards-island.org --cle CLE
 *   npm run central -- nouveau-groupe "Les amis" --serveur-discord ID [--role-discord ID] --distant … --cle CLE
 *   npm run central -- lier-discord "Les amis" --serveur-discord ID [--role-discord ID] --distant … --cle CLE
 *   npm run central -- reinitialiser --oui --distant … --cle CLE      efface TOUTES les données
 *   npm run central -- reinitialiser-campagne --oui --distant … --cle CLE   efface seulement la Campagne (collection, pièces, Elo, decks de Campagne)
 *
 * Essai local sur ce PC (DISCORD_CLIENT_ID et DISCORD_CLIENT_SECRET exigés) :
 *   npm run central                        démarre un serveur sur ce PC (port 47475)
 *   npm run central -- groupes             groupes de la base locale
 *   npm run central -- nouveau-groupe Nom --serveur-discord ID   crée un groupe dans la base locale
 * Options locales : --port 47475, --base chemin/central.sqlite.
 */
import { homedir } from "node:os";
import { join } from "node:path";
import { CENTRAL_DEFAULT_PORT, normalizeCentralUrl } from "@magic-trims/core";
import { RESET_CAMPAGNE_CONFIRMATION, RESET_CONFIRMATION } from "./handler.js";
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

if (command === "groupes" || command === "nouveau-groupe" || command === "lier-discord" || command === "reinitialiser" || command === "reinitialiser-campagne") {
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
    } else if (command === "reinitialiser-campagne") {
      if (!confirmed) {
        throw new Error("Cette commande efface les données de la Campagne (collection, pièces, Elo, decks de Campagne) de TOUS les joueurs. La Partie libre n'est pas touchée. Relance-la avec --oui pour confirmer.");
      }
      if (remote) await admin("POST", { confirm: RESET_CAMPAGNE_CONFIRMATION }, "reset-campagne");
      else {
        await local().then(({ nodeSql }) => {
          const sql = nodeSql(dbPath);
          new CentralStore(sql).resetCampagne();
          sql.close();
        });
      }
      console.log("Campagne remise à zéro. Les groupes, les comptes et la Partie libre n'ont pas changé.");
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
  console.error(`Commande inconnue : ${command}. Commandes : groupes, nouveau-groupe <nom>, lier-discord <groupe>, reinitialiser --oui, reinitialiser-campagne --oui.`);
  process.exit(1);
}

// Essai local.
const clientId = process.env.DISCORD_CLIENT_ID;
const clientSecret = process.env.DISCORD_CLIENT_SECRET;
if (!clientId || !clientSecret) {
  console.error("Le serveur central exige une application Discord : définis DISCORD_CLIENT_ID et DISCORD_CLIENT_SECRET (voir docs/serveur-maison.md).");
  process.exit(1);
}
const { startCentralServer } = await local();
const server = await startCentralServer({ port, dbPath, discord: { clientId, clientSecret }, ...(process.env.DISCORD_WEBHOOK_URL ? { webhookUrl: process.env.DISCORD_WEBHOOK_URL } : {}), ...(process.env.DISCORD_RESULTS_WEBHOOK_URL ? { resultsWebhookUrl: process.env.DISCORD_RESULTS_WEBHOOK_URL } : {}), ...(process.env.DISCORD_DECKS_WEBHOOK_URL ? { decksWebhookUrl: process.env.DISCORD_DECKS_WEBHOOK_URL } : {}) });
console.log(`Serveur central d'essai lancé : http://localhost:${server.port}`);
console.log(`Données : ${dbPath}`);
console.log("\nGroupes :");
printGroups(server.store.listGroups());
console.log("Redirect URI à déclarer dans l'application Discord : " + `http://localhost:${server.port}/api/auth/callback`);
console.log("Ctrl+C pour arrêter.");

const stop = async () => {
  await server.close();
  process.exit(0);
};
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
