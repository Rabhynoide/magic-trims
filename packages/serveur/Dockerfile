# Image du serveur Magic Trims hébergé chez le user (serveur central + tables de jeu).
# Construite et publiée par la CI (ghcr.io/<propriétaire>/magic-trims-serveur) ; à la main, depuis la racine du dépôt :
#   docker build -f packages/serveur/Dockerfile -t magic-trims-serveur .
# Installation : docs/serveur-maison.md.

# --- Construction : un seul fichier JavaScript (moteur, serveur central, hôte, ws) ---
FROM node:24-alpine AS construction
WORKDIR /depot
COPY . .
# Seulement les dépendances du serveur (ni Electron ni React) ; pas de scripts d'installation.
RUN npm ci --workspace @magic-trims/serveur --ignore-scripts --no-audit --no-fund \
 && node packages/serveur/build.mjs

# --- Exécution : Node seul ---
FROM node:24-alpine
ARG VERSION=dev
ARG COMMIT=inconnu
LABEL org.opencontainers.image.title="Magic Trims : serveur" \
      org.opencontainers.image.description="Serveur central (Discord, decks, historique) et tables de jeu en ligne de Magic Trims" \
      org.opencontainers.image.source="https://github.com/Rabhynoide/magic-trims" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${COMMIT}"
ENV NODE_ENV=production \
    MAGIC_TRIMS_VERSION=${VERSION} \
    MAGIC_TRIMS_PORT=47475 \
    MAGIC_TRIMS_DATA=/data \
    MAGIC_TRIMS_MAX_TABLES=2 \
    MAGIC_TRIMS_TRUST_PROXY=oui
WORKDIR /app
COPY --from=construction /depot/packages/serveur/dist/ ./
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 47475
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.MAGIC_TRIMS_PORT||47475)+'/sante').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
# SQLite de Node (`node:sqlite`) : avertissement « expérimental » masqué, l'API utilisée est celle du module stable.
CMD ["node", "--disable-warning=ExperimentalWarning", "--enable-source-maps", "serveur.mjs"]
