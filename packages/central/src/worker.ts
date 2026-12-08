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
    this.handler = createHandler(store, {
      adminKey: env.ADMIN_KEY,
      discord:
        env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET
          ? { clientId: env.DISCORD_CLIENT_ID, clientSecret: env.DISCORD_CLIENT_SECRET }
          : undefined,
    });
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
