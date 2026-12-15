# syntax=docker/dockerfile:1.7
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# O segredo "npmca" é opcional: só existe em redes com proxy TLS corporativo.
RUN --mount=type=secret,id=npmca,required=false \
    if [ -s /run/secrets/npmca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npmca; fi; \
    npm ci --no-audit --no-fund

FROM deps AS gates
COPY tsconfig.json tsconfig.test.json ./
COPY src ./src
COPY migrations ./migrations
COPY tests ./tests
ENV NODE_ENV=test
CMD ["npm", "run", "check:all"]

FROM deps AS build
COPY tsconfig.json ./
COPY src ./src
RUN npx tsc -p tsconfig.json

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production TZ=America/Sao_Paulo
COPY package.json package-lock.json ./
COPY --from=deps /app/node_modules ./node_modules
RUN npm prune --omit=dev --no-audit --no-fund
COPY --from=build /app/dist ./dist
COPY migrations ./migrations
EXPOSE 3000
USER node
CMD ["node", "dist/main.js"]
