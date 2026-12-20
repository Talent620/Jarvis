import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

// Konfiguracja pragmatyczna: łapiemy REALNE błędy (hooki Reacta, nieosiągalny kod,
// puste bloki bez intencji), a stylowe drobiazgi to ostrzeżenia — żeby `lint` był
// bramką na bugi, nie na estetykę. `tsc` pilnuje typów.
export default tseslint.config(
  {
    ignores: [
      "dist",
      "dist-studio",
      "release-desktop",
      "node_modules",
      "**/node_modules/**",
      "node_modules_incomplete/**",
      "server",
      "*.config.*",
      "public",
      "ios",
      "android",
      ".jarvis-forge",
      ".jarvis-live",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}", "tests/**/*.ts"],
    plugins: { "react-hooks": reactHooks },
    languageOptions: {
      globals: { ...globals.browser, ...globals.worker },
    },
    rules: {
      // Realne bugi:
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "no-constant-condition": ["error", { checkLoops: false }],
      // Polski format liczb używa NBSP (np. „15 000 zł") — celowy w stringach/regexach.
      "no-irregular-whitespace": ["error", { skipStrings: true, skipTemplates: true, skipRegExps: true }],
      // Tolerancja dla wzorców tego repo:
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-empty-object-type": "off",
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }],
      "@typescript-eslint/no-this-alias": "off",
      "no-empty": ["warn", { allowEmptyCatch: true }],
      "prefer-const": "warn",
    },
  },
  // --- Node (CommonJS): powłoka desktopowa Electron + skrypty .cjs ---
  {
    files: ["electron/**/*.cjs", "scripts/**/*.cjs"],
    languageOptions: { sourceType: "commonjs", globals: { ...globals.node } },
    rules: {
      "@typescript-eslint/no-require-imports": "off",
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }],
      "no-empty": ["warn", { allowEmptyCatch: true }],
      "no-constant-condition": ["error", { checkLoops: false }],
      "prefer-const": "warn",
    },
  },
  // --- Node (ESM): skrypty .mjs/.js + setup proxy + rdzeń Portable Omni-Owner (system Node >=22.5) ---
  {
    files: ["scripts/**/*.{mjs,js}", "proxy/setup.mjs", "portable/**/*.mjs", "launcher/**/*.mjs"],
    languageOptions: { sourceType: "module", globals: { ...globals.node } },
    rules: {
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }],
      "no-empty": ["warn", { allowEmptyCatch: true }],
      "prefer-const": "warn",
    },
  },
  // --- Site OS: osobny lokalny serwer + aplikacja przeglądarkowa bez bundlera ---
  {
    files: ["site-os/public/**/*.js"],
    languageOptions: { sourceType: "script", globals: { ...globals.browser } },
  },
  // --- BrowserBridge WebExtension (MV3 Chrome / Firefox) ---
  {
    files: ["extension/**/*.js"],
    languageOptions: { sourceType: "module", globals: { ...globals.browser, ...globals.webextensions } },
    rules: {
      "no-empty": ["warn", { allowEmptyCatch: true }],
    },
  },
  // --- Jarvis Forge & Jarvis Live: autonomiczne silniki lokalne (Node ESM) ---
  {
    files: ["forge/**/*.mjs", "live-voice/**/*.mjs", "tests/jarvis_live_20_pl_scenarios/**/*.mjs"],
    languageOptions: { sourceType: "module", globals: { ...globals.node } },
    rules: {
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }],
      "no-empty": ["warn", { allowEmptyCatch: true }],
      "no-constant-condition": ["error", { checkLoops: false }],
      "prefer-const": "warn",
    },
  },
  {
    files: ["site-os/server.mjs", "site-os/scripts/**/*.mjs"],
    languageOptions: { sourceType: "module", globals: { ...globals.node } },
    rules: {
      // Serwer usuwa znaki sterujące z wejścia użytkownika przed zapisem pliku.
      "no-control-regex": "off",
    },
  },
  {
    files: ["site-os/scripts/**/*.cjs"],
    languageOptions: { sourceType: "commonjs", globals: { ...globals.node } },
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  // --- Cloudflare Worker (BFF): środowisko service-worker + Web API ---
  {
    files: ["proxy/worker.js", "proxy/lib/**/*.js"],
    languageOptions: {
      sourceType: "module",
      globals: { ...globals.serviceworker, ...globals.worker, ...globals.browser },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }],
      "no-empty": ["warn", { allowEmptyCatch: true }],
      "no-constant-condition": ["error", { checkLoops: false }],
      "prefer-const": "warn",
    },
  },
);
