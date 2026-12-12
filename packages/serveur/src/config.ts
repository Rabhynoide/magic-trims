import { CARD_LANGUAGES, CENTRAL_DEFAULT_PORT } from "@magic-trims/core";

/**
 * Réglages du serveur, lus dans les variables d'environnement (fichier
 * `docker-compose.yml` ou pile Portainer). Liste et exemples :
 * docs/serveur-maison.md.
 */
export interface ServeurConfig {
  /** Port d'écoute HTTP et WebSocket (47475 par défaut ; 0 = n'importe quel port libre, tests). */
  port: number;
  /** Adresse d'écoute (toutes les interfaces par défaut). */
  hostname?: string;
  /** Dossier des données, à monter sur un volume : base SQLite et tables en cours. */
  dataDir: string;
  /** Tables de jeu en même temps (2 par défaut, de 1 à 10). */
  maxTables: number;
  /**
   * Connexion à la page `/admin` par Discord : comptes ayant l'un de ces rôles sur ce serveur Discord
   * (identifiants, mode développeur de Discord → clic droit → Copier l'identifiant).
   */
  adminDiscord?: { serveur: string; roles: string[] };
  /** Clé des commandes d'administration (`npm run central -- … --distant … --cle …`). Absente : administration fermée. */
  adminKey?: string;
  discord: { clientId: string; clientSecret: string; fetch?: typeof fetch };
  webhookUrl?: string;
  resultsWebhookUrl?: string;
  decksWebhookUrl?: string;
  /** Webhook du forum Discord des bugs : bouton « Signaler un bug » de l'appli (`DISCORD_BUGS_WEBHOOK_URL`). */
  bugsWebhookUrl?: string;
  /** Lance le workflow « Forum Discord vers issues » par l'API GitHub (`MAGIC_TRIMS_RELAIS_GITHUB_JETON`, permission Actions : écriture). */
  relaisGithub?: { jeton: string; depot: string; intervalleMin: number };
  /** Étiquettes du forum posées sur chaque post de bug (`DISCORD_BUGS_TAG_IDS`, identifiants séparés par des virgules). */
  bugsTagIds?: string[];
  /**
   * Derrière un mandataire inverse (BunkerWeb) : l'adresse du joueur est lue dans `X-Forwarded-For`
   * (limite de débit du serveur central). À laisser faux si le port est ouvert directement sur internet.
   */
  trustProxy: boolean;
  /** Langues dont le serveur cherche toutes les traductions de cartes en tâche de fond (`fr` par défaut ; les langues demandées par les applis s'y ajoutent). */
  languesCartes: string[];
  /** Tâche de fond des traductions (`MAGIC_TRIMS_TRADUCTIONS=non` pour la couper). */
  traductionsDeFond: boolean;
  /** Version affichée (numéro de l'appli `0.1.<n>` de l'image, ou « dev »). */
  version: string;
  /** Mises à jour après les parties (lot 6) : registre de l'image et Watchtower. */
  miseAJour?: {
    /** Image publiée par la CI (`ghcr.io/rabhynoide/magic-trims-serveur`). */
    image: string;
    /** Jeton GitHub `read:packages` pour lire les versions publiées (paquet privé). */
    jeton?: string;
    /** Recherche des nouvelles versions (`MAGIC_TRIMS_MAJ_RECHERCHE=non` pour la couper). */
    recherche: boolean;
    /** Minutes entre deux recherches (60 par défaut ; 0 = seulement depuis la page d'administration). */
    intervalleMin: number;
    /** Mise à jour lancée seule après les parties quand une nouvelle version est publiée (oui par défaut). */
    auto: boolean;
    /** Watchtower (API HTTP) : adresse dans le réseau Docker et jeton. Absent : le serveur ne fait que signaler. */
    watchtower?: { url: string; jeton: string };
  };
}

export class ConfigError extends Error {}

type Env = Record<string, string | undefined>;

const oui = (v: string | undefined) => v !== undefined && /^(1|oui|yes|true|vrai)$/i.test(v.trim());

/** Lit la configuration ; une erreur liste tout ce qui manque ou est faux. */
export function configFromEnv(env: Env = process.env): ServeurConfig {
  const problemes: string[] = [];
  const texte = (nom: string) => {
    const v = env[nom]?.trim();
    return v ? v : undefined;
  };
  const entier = (nom: string, defaut: number, min: number, max: number) => {
    const brut = texte(nom);
    if (brut === undefined) return defaut;
    const n = Number(brut);
    if (!Number.isInteger(n) || n < min || n > max) {
      problemes.push(`${nom} doit être un nombre entier de ${min} à ${max} (reçu « ${brut} »).`);
      return defaut;
    }
    return n;
  };

  const clientId = texte("DISCORD_CLIENT_ID");
  const clientSecret = texte("DISCORD_CLIENT_SECRET");
  if (!clientId) problemes.push("DISCORD_CLIENT_ID manque (identifiant de l'application Discord).");
  if (!clientSecret) problemes.push("DISCORD_CLIENT_SECRET manque (secret de l'application Discord).");
  const webhooks = {
    webhookUrl: texte("DISCORD_WEBHOOK_URL"),
    resultsWebhookUrl: texte("DISCORD_RESULTS_WEBHOOK_URL"),
    decksWebhookUrl: texte("DISCORD_DECKS_WEBHOOK_URL"),
    bugsWebhookUrl: texte("DISCORD_BUGS_WEBHOOK_URL"),
  };
  for (const nom of ["DISCORD_WEBHOOK_URL", "DISCORD_RESULTS_WEBHOOK_URL", "DISCORD_DECKS_WEBHOOK_URL", "DISCORD_BUGS_WEBHOOK_URL"]) {
    const url = texte(nom);
    if (url && !/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(url)) {
      problemes.push(`${nom} n'est pas une adresse de webhook Discord (https://discord.com/api/webhooks/…).`);
    }
  }

  const langues = (texte("MAGIC_TRIMS_LANGUES_CARTES") ?? "fr")
    .split(",")
    .map((l) => l.trim().toLowerCase())
    .filter(Boolean);
  for (const l of langues) {
    if (l === "en" || !CARD_LANGUAGES.some((c) => c.code === l)) {
      problemes.push(`MAGIC_TRIMS_LANGUES_CARTES : langue « ${l} » inconnue ou inutile (codes : ${CARD_LANGUAGES.filter((c) => c.code !== "en").map((c) => c.code).join(", ")}).`);
    }
  }

  const config: ServeurConfig = {
    port: entier("MAGIC_TRIMS_PORT", CENTRAL_DEFAULT_PORT, 0, 65535),
    dataDir: texte("MAGIC_TRIMS_DATA") ?? "/data",
    maxTables: entier("MAGIC_TRIMS_MAX_TABLES", 2, 1, 10),
    discord: { clientId: clientId ?? "", clientSecret: clientSecret ?? "" },
    trustProxy: oui(env.MAGIC_TRIMS_TRUST_PROXY),
    version: texte("MAGIC_TRIMS_VERSION") ?? "dev",
    languesCartes: langues,
    traductionsDeFond: !/^(0|non|no|false|faux)$/i.test(texte("MAGIC_TRIMS_TRADUCTIONS") ?? ""),
    miseAJour: { image: "", recherche: false, intervalleMin: 60, auto: true },
  };
  const watchtowerUrl = texte("MAGIC_TRIMS_WATCHTOWER_URL");
  const watchtowerJeton = texte("MAGIC_TRIMS_WATCHTOWER_JETON");
  if (watchtowerUrl && !/^https?:\/\/[^\s/]+/.test(watchtowerUrl)) problemes.push(`MAGIC_TRIMS_WATCHTOWER_URL doit être une adresse http:// (exemple : http://watchtower:8080 ; reçu « ${watchtowerUrl} »).`);
  if (!!watchtowerUrl !== !!watchtowerJeton) problemes.push("MAGIC_TRIMS_WATCHTOWER_URL et MAGIC_TRIMS_WATCHTOWER_JETON vont ensemble : régler les deux, ou aucun.");
  if (watchtowerJeton && watchtowerJeton.length < 24) problemes.push("MAGIC_TRIMS_WATCHTOWER_JETON est trop court (24 caractères au moins : `openssl rand -hex 32`).");
  const image = texte("MAGIC_TRIMS_IMAGE") ?? "ghcr.io/rabhynoide/magic-trims-serveur";
  if (!/^[a-z0-9.-]+(:\d+)?\/[a-z0-9._/-]+$/.test(image)) problemes.push(`MAGIC_TRIMS_IMAGE doit être un nom d'image sans étiquette (exemple : ghcr.io/rabhynoide/magic-trims-serveur ; reçu « ${image} »).`);
  config.miseAJour = {
    image,
    recherche: !/^(0|non|no|false|faux)$/i.test(texte("MAGIC_TRIMS_MAJ_RECHERCHE") ?? ""),
    intervalleMin: entier("MAGIC_TRIMS_MAJ_INTERVALLE", 60, 0, 10_080),
    auto: !/^(0|non|no|false|faux)$/i.test(texte("MAGIC_TRIMS_MAJ_AUTO") ?? ""),
  };
  const jeton = texte("MAGIC_TRIMS_REGISTRE_JETON");
  if (jeton) config.miseAJour.jeton = jeton;
  if (watchtowerUrl && watchtowerJeton) config.miseAJour.watchtower = { url: watchtowerUrl, jeton: watchtowerJeton };
  const relaisJeton = texte("MAGIC_TRIMS_RELAIS_GITHUB_JETON");
  if (relaisJeton) {
    const depot = texte("MAGIC_TRIMS_RELAIS_GITHUB_DEPOT") ?? "Rabhynoide/magic-trims";
    if (!/^[\w.-]+\/[\w.-]+$/.test(depot)) problemes.push(`MAGIC_TRIMS_RELAIS_GITHUB_DEPOT doit être de la forme proprietaire/depot (reçu « ${depot} »).`);
    config.relaisGithub = { jeton: relaisJeton, depot, intervalleMin: entier("MAGIC_TRIMS_RELAIS_GITHUB_INTERVALLE", 15, 5, 1440) };
  }
  const adminServeur = texte("MAGIC_TRIMS_ADMIN_DISCORD_SERVEUR");
  const adminRoles = (texte("MAGIC_TRIMS_ADMIN_DISCORD_ROLES") ?? "").split(",").map((r) => r.trim()).filter(Boolean);
  if (!!adminServeur !== adminRoles.length > 0) problemes.push("MAGIC_TRIMS_ADMIN_DISCORD_SERVEUR et MAGIC_TRIMS_ADMIN_DISCORD_ROLES vont ensemble : régler les deux, ou aucun.");
  for (const id of [adminServeur, ...adminRoles]) {
    if (id && !/^\d{15,22}$/.test(id)) problemes.push(`Identifiant Discord invalide dans MAGIC_TRIMS_ADMIN_DISCORD_* : « ${id} » (un nombre de 17 à 20 chiffres, pas un nom).`);
  }
  if (adminServeur && adminRoles.length) config.adminDiscord = { serveur: adminServeur, roles: adminRoles };
  const hostname = texte("MAGIC_TRIMS_HOSTNAME");
  if (hostname) config.hostname = hostname;
  const adminKey = texte("ADMIN_KEY");
  if (adminKey) {
    if (adminKey.length < 24) problemes.push("ADMIN_KEY est trop courte (24 caractères au moins : `openssl rand -hex 32`).");
    config.adminKey = adminKey;
  }
  if (webhooks.webhookUrl) config.webhookUrl = webhooks.webhookUrl;
  if (webhooks.resultsWebhookUrl) config.resultsWebhookUrl = webhooks.resultsWebhookUrl;
  if (webhooks.decksWebhookUrl) config.decksWebhookUrl = webhooks.decksWebhookUrl;
  if (webhooks.bugsWebhookUrl) config.bugsWebhookUrl = webhooks.bugsWebhookUrl;
  const bugsTags = (texte("DISCORD_BUGS_TAG_IDS") ?? "").split(",").map((t) => t.trim()).filter(Boolean);
  for (const id of bugsTags) {
    if (!/^\d{15,22}$/.test(id)) problemes.push(`Identifiant d'étiquette invalide dans DISCORD_BUGS_TAG_IDS : « ${id} » (un nombre de 17 à 20 chiffres, pas un nom).`);
  }
  if (bugsTags.length) config.bugsTagIds = bugsTags;

  if (problemes.length) throw new ConfigError(`Configuration du serveur incomplète :\n- ${problemes.join("\n- ")}`);
  return config;
}
