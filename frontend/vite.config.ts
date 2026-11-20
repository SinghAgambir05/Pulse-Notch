import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The host serves dist/ from an embedded resource at https://pulsenotch.app/ (virtual host mapping).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: "./",
  build: {
    outDir: "dist",
    assetsInlineLimit: 0,
    sourcemap: false,
    target: "chrome120",
    // Two pages: the app (notch/settings/taskbar/wallpaper/clock/tiles) and the phone trackpad,
    // which the LAN server hands to the phone from the same embedded build.
    rolldownOptions: { input: { main: "index.html", trackpad: "trackpad.html" } },
  },
  server: { port: 5173, strictPort: true },
});
