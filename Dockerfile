# Contêiner do sistema para o Google Cloud Run (ou qualquer serviço que rode Docker).
# Ao iniciar, aplica as migrações pendentes do banco e sobe o servidor na porta 8080.

FROM node:22-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY scripts ./scripts
RUN npm ci
COPY . .
RUN npx prisma generate && npx next build

# Só o necessário para aplicar as migrações ao iniciar.
FROM node:22-slim AS migrate
WORKDIR /migrate
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY package.json ./package.full.json
RUN node -e 'const p=require("./package.full.json");const d={...p.dependencies,...p.devDependencies};require("fs").writeFileSync("package.json",JSON.stringify({private:true,dependencies:{prisma:d.prisma,dotenv:d.dotenv}}))' \
  && npm install --omit=dev --no-audit --no-fund && rm package.full.json
COPY prisma ./prisma
COPY prisma.config.ts ./

FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production PORT=8080 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=migrate /migrate /migrate
WORKDIR /app
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
USER node
EXPOSE 8080
CMD ["sh", "-c", "cd /migrate && node node_modules/prisma/build/index.js migrate deploy && cd /app && exec node server.js"]
