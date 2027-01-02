import { defineConfig } from 'vite';
import { attachMultiplayerRelay } from './server/multiplayerServer.js';

function fruitpsMultiplayerPlugin() {
  return {
    name: 'fruitps-multiplayer-relay',
    configureServer(server) {
      if (server.httpServer) {
        attachMultiplayerRelay(server.httpServer, { path: '/fruitps-ws' });
      }
    },
    configurePreviewServer(server) {
      if (server.httpServer) {
        attachMultiplayerRelay(server.httpServer, { path: '/fruitps-ws' });
      }
    }
  };
}

export default defineConfig({
  base: './',
  plugins: [fruitpsMultiplayerPlugin()],
  server: {
    host: true,
    port: 5173,
    open: true
  },
  preview: {
    host: true,
    port: 4173
  }
});
