FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY public ./public
COPY scripts/copy-pdfjs.mjs ./scripts/copy-pdfjs.mjs
RUN npm ci
COPY . .
ARG NEXT_PUBLIC_DESMOS_API_KEY
ENV SAT_RAILWAY_BUILD=1
RUN npm run build && if [ -f release-sha.txt ]; then cp release-sha.txt dist/release-sha.txt; fi

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/deploy/frontend-server.mjs ./deploy/frontend-server.mjs
USER node
CMD ["node", "deploy/frontend-server.mjs"]
