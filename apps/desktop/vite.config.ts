import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * The one page the desktop app carries itself: where it asks which Agora to open. Everything else is
 * the instance's own web app, loaded in the window. Built from the web app's components (`@` is its
 * src), so it looks like the rest without a copy of anything.
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      // No organization before an Agora is chosen: its logo is the default mark (src/OrgLogo.tsx).
      { find: /^@\/components\/OrgLogo$/, replacement: fileURLToPath(new URL("./src/OrgLogo.tsx", import.meta.url)) },
      { find: "@", replacement: fileURLToPath(new URL("../web/src", import.meta.url)) },
    ],
  },
  clearScreen: false,
  server: { port: 5190, strictPort: true },
  build: { outDir: "dist", emptyOutDir: true },
});
