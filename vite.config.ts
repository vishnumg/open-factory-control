/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development the app calls `/v1` on its own origin, and this proxy hands
// it to ofrd's Unix socket. So the app can be built without ofrd's TCP
// listener. OFR_SOCKET overrides the default socket path.
function ofrdSocket(): string {
  if (process.env.OFR_SOCKET) return process.env.OFR_SOCKET;
  const runtime = process.env.XDG_RUNTIME_DIR;
  return runtime ? `${runtime}/ofr/ofrd.sock` : `/tmp/ofr-${process.env.USER}/ofrd.sock`;
}

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/v1": { target: { socketPath: ofrdSocket() } as never, changeOrigin: false },
    },
  },
  test: {
    environment: "jsdom",
  },
});
