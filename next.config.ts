import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // Pacote enxuto para rodar em contêiner (Google Cloud Run); a Vercel ignora.
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
  // Planilhas e fichas em Word da migração (etapa 9 do setup) chegam por server action.
  experimental: {
    serverActions: { bodySizeLimit: "30mb" },
    proxyClientMaxBodySize: "30mb",
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
