import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "net.serwer256.jarvis",
  appName: "JARVIS",
  webDir: "dist",
  server: {
    androidScheme: "https",
  },
  android: {
    allowMixedContent: true,
  },
  plugins: {
    // Nie włączamy globalnego patcha window.fetch (psuł ReadableStream / SSE streaming LLM i Live Audio).
    // Natywne zapytania bez CORS wykonują bezpośrednio `CapacitorHttp.request(...)` z `@capacitor/core`.
    CapacitorHttp: {
      enabled: false,
    },
    // Aktualizacje OTA (sam web-bundle ~1–2 MB, nie cały APK). autoUpdate=false → NIE łączymy się
    // z chmurą Capgo; sami sprawdzamy/pobieramy paczkę z GitHub Releases (lib/liveUpdate.ts).
    CapacitorUpdater: {
      autoUpdate: false,
    },
  },
};

export default config;
