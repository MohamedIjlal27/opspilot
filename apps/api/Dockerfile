# Build from the repo root:  docker build -f apps/api/Dockerfile -t opspilot-api .
FROM node:22-alpine AS build
WORKDIR /repo
# All workspace manifests are needed so `npm ci` can validate the lockfile.
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/mock-core/package.json apps/mock-core/
COPY evals/package.json evals/
COPY e2e/package.json e2e/
RUN npm ci -w @opspilot/api
COPY apps/api apps/api
RUN npm run build -w @opspilot/api

FROM node:22-alpine
WORKDIR /repo
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/mock-core/package.json apps/mock-core/
COPY evals/package.json evals/
COPY e2e/package.json e2e/
RUN npm ci -w @opspilot/api --omit=dev
COPY --from=build /repo/apps/api/dist apps/api/dist
COPY data data
USER node
EXPOSE 4000
HEALTHCHECK CMD wget -qO- http://localhost:4000/health || exit 1
CMD ["node", "apps/api/dist/main.js"]
