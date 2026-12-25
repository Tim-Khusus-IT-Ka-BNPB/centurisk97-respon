import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";

// The kit breaks a line after a slash with a lookbehind, which Safari before 16.4 cannot read: it stops the whole
// script there. The same split without one, until the kit has its own; a kit without that line fails the build.
const LOOKBEHIND = "text.split(AFTER_SLASH)";
const kitForOldSafari: Plugin = {
  name: "kit-for-old-safari",
  apply: "build",
  transform(code, id) {
    if (!/platform\/dist\/kit\/slash\.js$/.test(id)) return null;
    if (!code.includes(LOOKBEHIND)) throw new Error("the kit's slash.js changed: is kitForOldSafari still needed?");
    return code
      .replace(/^const AFTER_SLASH = .*$/m, "")
      .replace(LOOKBEHIND, 'text.replace(/(\\p{L}\\/)(?=\\p{L})/gu, "$1\\n").split("\\n")');
  },
};

export default defineConfig({
  plugins: [tailwindcss(), reactRouter(), kitForOldSafari],
  build: {
    rollupOptions: {
      onwarn(warning, warn) {
        // zod places its pure annotations where the bundler cannot read them; they are dropped harmlessly.
        if (warning.code === "INVALID_ANNOTATION" && warning.id?.includes("/node_modules/zod/")) return;
        warn(warning);
      },
    },
  },
});
