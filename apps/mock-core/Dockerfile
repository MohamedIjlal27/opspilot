# Build from the repo root:  docker build -f apps/mock-core/Dockerfile -t opspilot-mock-core .
FROM node:22-alpine AS build
WORKDIR /repo
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/mock-core/package.json apps/mock-core/
COPY evals/package.json evals/
COPY e2e/package.json e2e/
RUN npm ci -w @opspilot/mock-core
COPY apps/mock-core apps/mock-core
RUN npm run build -w @opspilot/mock-core

FROM node:22-alpine
WORKDIR /repo
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/mock-core/package.json apps/mock-core/
COPY evals/package.json evals/
COPY e2e/package.json e2e/
RUN npm ci -w @opspilot/mock-core --omit=dev
COPY --from=build /repo/apps/mock-core/dist apps/mock-core/dist
USER node
EXPOSE 4100
CMD ["node", "apps/mock-core/dist/main.js"]
