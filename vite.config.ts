import { defineConfig } from "vite";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
    root: path.resolve(__dirname, "src/ui"),
    base: "./",

    server: {
        host: "localhost",
        port: 5175,
        strictPort: true,
    },

    build: {
        outDir: path.resolve(__dirname, "dist"),
        emptyOutDir: true,
    },

    resolve: {
        alias: {
            "@": path.resolve(__dirname, "src/ui"),
        },
    },
});

// Max DOM elements: 36K | Low: 1K | AVG: 1 - 6K
