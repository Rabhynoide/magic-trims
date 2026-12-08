/**
 * Serveur central sur Cloudflare (offre gratuite, sans carte bancaire) :
 * un Worker reçoit les requêtes et les passe à un unique Durable Object, qui
 * garde les données dans son SQLite intégré. Déploiement : voir
 * docs/serveur-central.md (`npm run central:deploy`).
 */
import { DurableObject } from "cloudflare:workers";
import { createHandler, type CentralHandler } from "./handler.js";
import { CentralStore } from "./store.js";

export interface Env {
  CENTRAL: DurableObjectNamespace<CentralObject>;
  /** Secret défini avec `wrangler secret put ADMIN_KEY`. */
  ADMIN_KEY?: string;
  /** Application Discord : identifiant (variable) et secret (`wrangler secret put DISCORD_CLIENT_SECRET`). */
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  /** Facultatif : webhook d'un salon Discord, prévenu à l'ouverture d'une salle (`wrangler secret put DISCORD_WEBHOOK_URL`). */
  DISCORD_WEBHOOK_URL?: string;
  /** Facultatif : webhook du salon des résultats de partie (`wrangler secret put DISCORD_RESULTS_WEBHOOK_URL`). */
  DISCORD_RESULTS_WEBHOOK_URL?: string;
  /** Facultatif : webhook du salon des decks partagés (`wrangler secret put DISCORD_DECKS_WEBHOOK_URL`). */
  DISCORD_DECKS_WEBHOOK_URL?: string;
}

export class CentralObject extends DurableObject<Env> {
  private readonly handler: CentralHandler;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    const store = new CentralStore({
      script: (query) => void sql.exec(query),
      all: <T>(query: string, ...params: (string | number | null)[]) =>
        sql.exec(query, ...params).toArray() as unknown as T[],
      run: (query, ...params) => void sql.exec(query, ...params),
    });
    // Sans application Discord, le serveur refuse tout (Discord est la seule façon d'entrer).
    this.handler =
      env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET
        ? createHandler(store, {
            adminKey: env.ADMIN_KEY,
            webhookUrl: env.DISCORD_WEBHOOK_URL,
            resultsWebhookUrl: env.DISCORD_RESULTS_WEBHOOK_URL,
            decksWebhookUrl: env.DISCORD_DECKS_WEBHOOK_URL,
            discord: { clientId: env.DISCORD_CLIENT_ID, clientSecret: env.DISCORD_CLIENT_SECRET },
          })
        : async () =>
            Response.json(
              { error: "Discord n'est pas configuré sur ce serveur (DISCORD_CLIENT_ID et DISCORD_CLIENT_SECRET) : voir docs/serveur-central.md." },
              { status: 503 },
            );
  }

  override fetch(request: Request): Promise<Response> {
    return this.handler(request, request.headers.get("CF-Connecting-IP") ?? "?");
  }
}

export default {
  fetch(request, env) {
    // Un seul Durable Object pour tous les groupes : le trafic entre amis est minime.
    return env.CENTRAL.get(env.CENTRAL.idFromName("central")).fetch(request);
  },
} satisfies ExportedHandler<Env>;
