import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Resolves @material/web/labs/gb/ CSS imports (`with { type: 'css' }`)
 * to their official sibling `*.cssresult.js` CSSStyleSheet modules in both
 * Vite dev server and production builds.
 */
function resolveGbCssResult(source: string, importer?: string): string | null {
  if (!importer) return null;
  const cleanSource = source.split("?")[0];
  if (!cleanSource.endsWith(".css")) return null;
  const normalized = importer.replace(/\\/g, "/");
  if (!normalized.includes("@material/web/labs/gb/")) return null;
  const cleanImporter = importer.split("?")[0].replace(/^\/@fs\//, "");
  const absCss = path.resolve(path.dirname(cleanImporter), cleanSource);
  const cssResultPath = absCss.replace(/\.css$/, ".cssresult.js");
  if (fs.existsSync(cssResultPath)) {
    return cssResultPath;
  }
  return null;
}

function materialGbCssPlugin(): Plugin {
  return {
    name: "material-gb-css-result",
    enforce: "pre",
    resolveId(source, importer) {
      return resolveGbCssResult(source, importer);
    },
  };
}

export default defineConfig({
  plugins: [materialGbCssPlugin(), react()],
  optimizeDeps: {
    exclude: ["@material/web"],
    esbuildOptions: {
      plugins: [
        {
          name: "material-gb-css-result-esbuild",
          setup(build) {
            build.onResolve({ filter: /\.css$/ }, (args) => {
              const resolved = resolveGbCssResult(args.path, args.importer);
              if (resolved) {
                return { path: resolved };
              }
              return null;
            });
          },
        },
      ],
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
    },
  },
});
