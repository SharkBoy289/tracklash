import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const server = "http://127.0.0.1:3100";
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/socket.io": { target: server, ws: true }, "/api": server } },
});
