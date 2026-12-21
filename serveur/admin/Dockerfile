# Serveur Pousse : le serveur WebDAV (inchangé) + un petit service d'administration (comptes, invitations).
# Le service lance WebDAV lui-même et le relance quand les comptes changent : pas de socket Docker à exposer.
FROM ghcr.io/hacdias/webdav:v6.0.0 AS webdav

FROM node:22-alpine
COPY --from=webdav /bin/webdav /usr/local/bin/webdav
WORKDIR /app
COPY admin.mjs ./
USER 1000:1000
EXPOSE 6065 6066
ENTRYPOINT ["node", "/app/admin.mjs"]
