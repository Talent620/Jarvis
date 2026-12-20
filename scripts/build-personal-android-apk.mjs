#!/usr/bin/env node
/**
 * JARVIS 7.0 — Generator i signer prywatnego APK Android (AES-256-GCM personal seed).
 *
 * - Czyta aktywne darmowe klucze z `~/.config/jarvis/.env` (bez wpisywania sekretów w Git!).
 * - Tworzy tymczasowe pliki `jarvis-personal-seed.dat` i `jarvis-seed.salt` w `android/app/src/main/assets/`
 *   i ZAWSZE usuwa je w bloku `finally` po zakończeniu budowania APK.
 * - Buduje `app-release-unsigned.apk` (--no-daemon, niski RAM), wyrównuje `zipalign -p -f 4`,
 *   podpisuje `apksigner` (V1+V2+V3) prywatnym keystore `~/.config/jarvis/jarvis-android-personal.jks`
 *   i weryfikuje twardą bramką `apksigner verify`.
 */
import nodeCrypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_APP_ID = "net.serwer256.jarvis";
const ASSETS_DIR = path.join(REPO_ROOT, "android", "app", "src", "main", "assets");
const SEED_PATH = path.join(ASSETS_DIR, "jarvis-personal-seed.dat");
const SALT_PATH = path.join(ASSETS_DIR, "jarvis-seed.salt");

export function deriveSeedKey(packageName, saltHex) {
  return nodeCrypto
    .createHash("sha256")
    .update(`JARVIS7_ANDROID_SEED::${String(packageName || DEFAULT_APP_ID)}::${String(saltHex || "")}`, "utf8")
    .digest();
}

/**
 * Szyfruje obiekt konfiguracyjny do binarnego formatu "JVS1" + 12B IV + AES-256-GCM(ciphertext + 16B tag).
 */
export function encryptPersonalSeed(payloadObj, packageName = DEFAULT_APP_ID, saltHex) {
  const salt = saltHex || nodeCrypto.randomBytes(32).toString("hex");
  const key = deriveSeedKey(packageName, salt);
  const iv = nodeCrypto.randomBytes(12);
  const plaintext = Buffer.from(JSON.stringify(payloadObj || {}), "utf8");
  const cipher = nodeCrypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const magic = Buffer.from("JVS1", "ascii");
  return {
    saltHex: salt,
    buffer: Buffer.concat([magic, iv, encrypted, authTag]),
  };
}

/**
 * Wyciąga z treści `.env` aktywne darmowe klucze API (pomija puste oraz opcjonalnie nieopłacone).
 */
export function collectSafePersonalKeysFromEnv(envText, opts = {}) {
  const map = {};
  const lines = String(envText || "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const k = line.slice(0, eq).trim();
    const v = line.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (v) map[k] = v;
  }

  const nvidiaList = [];
  if (map.NVIDIA_API_KEYS) {
    for (const part of map.NVIDIA_API_KEYS.split(/[,;\n\s]+/)) {
      const clean = part.trim();
      if (clean && !nvidiaList.includes(clean)) nvidiaList.push(clean);
    }
  }
  if (map.NVIDIA_API_KEY && !nvidiaList.includes(map.NVIDIA_API_KEY)) {
    nvidiaList.push(map.NVIDIA_API_KEY);
  }

  const keys = {};
  if (nvidiaList.length > 0) keys.nvidia = nvidiaList.join("\n");
  if (map.COHERE_API_KEY) keys.cohere = map.COHERE_API_KEY;
  if (map.GEMINI_API_KEY) keys.gemini = map.GEMINI_API_KEY;
  if (map.OPENROUTER_API_KEY) keys.openrouter = map.OPENROUTER_API_KEY;
  if (map.GROQ_API_KEY) keys.groq = map.GROQ_API_KEY;
  if (opts.allKeys) {
    if (map.XAI_API_KEY) keys.xai = map.XAI_API_KEY;
    if (map.CEREBRAS_API_KEY) keys.cerebras = map.CEREBRAS_API_KEY;
    if (map.MISTRAL_API_KEY) keys.mistral = map.MISTRAL_API_KEY;
  }

  return {
    v: 1,
    keys,
    nvidiaKeys: nvidiaList,
    defaultProvider: "auto",
    autonomyProfile: "FULL",
    speak: true,
    wakeWord: true,
  };
}

function findJavaHome() {
  const candidates = [
    process.env.JAVA_HOME || "",
    path.join(os.homedir(), ".local", "jdk-17"),
    "/usr/lib/jvm/java-17-openjdk-amd64",
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, "bin", "java")) && fs.existsSync(path.join(c, "bin", "keytool"))) {
      return c;
    }
  }
  return "";
}

function findAndroidHome() {
  const candidates = [
    process.env.ANDROID_HOME || "",
    process.env.ANDROID_SDK_ROOT || "",
    path.join(os.homedir(), "Android", "Sdk"),
    "/usr/local/lib/android/sdk",
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, "build-tools"))) return c;
  }
  return "";
}

function findLatestBuildTools(androidHome) {
  const btDir = path.join(androidHome, "build-tools");
  const versions = fs.readdirSync(btDir).filter((d) => fs.existsSync(path.join(btDir, d, "apksigner"))).sort();
  if (!versions.length) throw new Error(`Brak build-tools z apksigner w ${btDir}`);
  return path.join(btDir, versions[versions.length - 1]);
}

function ensurePersonalKeystore(javaHome) {
  const jarvisCfg = path.join(os.homedir(), ".config", "jarvis");
  fs.mkdirSync(jarvisCfg, { recursive: true, mode: 0o700 });
  const ksPath = path.join(jarvisCfg, "jarvis-android-personal.jks");
  const passPath = path.join(jarvisCfg, "jarvis-android-personal.pass");
  const alias = "jarvis-personal";

  let pass = "";
  if (fs.existsSync(ksPath) && fs.existsSync(passPath)) {
    pass = fs.readFileSync(passPath, "utf8").trim();
    return { ksPath, pass, alias };
  }

  pass = nodeCrypto.randomBytes(20).toString("hex");
  const keytool = path.join(javaHome, "bin", "keytool");
  execFileSync(
    keytool,
    [
      "-genkeypair", "-v",
      "-keystore", ksPath,
      "-alias", alias,
      "-keyalg", "RSA",
      "-keysize", "2048",
      "-validity", "10000",
      "-storepass", pass,
      "-keypass", pass,
      "-dname", "CN=JARVIS Personal,O=JarvisLocal,C=PL",
    ],
    { stdio: "inherit" },
  );
  fs.chmodSync(ksPath, 0o600);
  fs.writeFileSync(passPath, pass, { mode: 0o600 });
  return { ksPath, pass, alias };
}

function runMain() {
  const allKeys = process.argv.includes("--all-keys");
  const javaHome = findJavaHome();
  const androidHome = findAndroidHome();
  if (!javaHome) throw new Error("Nie znaleziono JDK 17 (ustaw JAVA_HOME lub zainstaluj w ~/.local/jdk-17).");
  if (!androidHome) throw new Error("Nie znaleziono Android SDK (ustaw ANDROID_HOME lub zainstaluj w ~/Android/Sdk).");
  const buildTools = findLatestBuildTools(androidHome);

  const envPath = path.join(os.homedir(), ".config", "jarvis", ".env");
  const envText = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";
  const seedPayload = collectSafePersonalKeysFromEnv(envText, { allKeys });
  const keyCount = Object.keys(seedPayload.keys).length;
  console.log(`🔐 Przygotowuję zaszyfrowany seed AES-256-GCM (dostawców kluczy: ${keyCount}, NVIDIA slotów: ${seedPayload.nvidiaKeys.length})…`);

  const { saltHex, buffer } = encryptPersonalSeed(seedPayload, DEFAULT_APP_ID);
  const childEnv = {
    ...process.env,
    JAVA_HOME: javaHome,
    ANDROID_HOME: androidHome,
    ANDROID_SDK_ROOT: androidHome,
    PATH: `${path.join(javaHome, "bin")}:${path.join(androidHome, "platform-tools")}:${process.env.PATH || ""}`,
    JARVIS_LICENSE_REQUIRED: "false",
    JARVIS_UNSIGNED_FOR_APKSIGNER: "true",
    CI: "true",
    CAPACITOR_TELEMETRY: "0",
    GRADLE_OPTS: "-Xmx1280m -XX:MaxMetaspaceSize=320m",
  };

  try {
    fs.mkdirSync(ASSETS_DIR, { recursive: true });
    fs.writeFileSync(SEED_PATH, buffer, { mode: 0o600 });
    fs.writeFileSync(SALT_PATH, saltHex, { mode: 0o600 });

    console.log("1/5) Buduję frontend web (JARVIS_LICENSE_REQUIRED=false)...");
    execFileSync("npm", ["run", "build"], { cwd: REPO_ROOT, env: childEnv, stdio: "inherit" });

    console.log("2/5) Synchronizuję Capacitor Android...");
    execFileSync("npx", ["cap", "sync", "android"], { cwd: REPO_ROOT, env: childEnv, stdio: "inherit" });

    // Upewnij się, że zaszyfrowany seed trafił do android/app/src/main/assets po cap sync
    fs.mkdirSync(ASSETS_DIR, { recursive: true });
    fs.writeFileSync(SEED_PATH, buffer, { mode: 0o600 });
    fs.writeFileSync(SALT_PATH, saltHex, { mode: 0o600 });

    console.log("3/5) Kompiluję APK (Gradle assembleRelease --no-daemon)...");
    const gradleDir = path.join(REPO_ROOT, "android");
    execFileSync(
      path.join(gradleDir, "gradlew"),
      ["assembleRelease", "--no-daemon", "--max-workers=1", "-Dorg.gradle.jvmargs=-Xmx1280m -XX:MaxMetaspaceSize=320m"],
      { cwd: gradleDir, env: childEnv, stdio: "inherit" },
    );

    const unsignedApk = path.join(gradleDir, "app", "build", "outputs", "apk", "release", "app-release-unsigned.apk");
    if (!fs.existsSync(unsignedApk)) throw new Error(`Brak pliku ${unsignedApk}`);

    console.log("4/5) Wyrównuję (zipalign) i podpisuję (apksigner V1+V2+V3)...");
    const ks = ensurePersonalKeystore(javaHome);
    const alignedApk = path.join(os.tmpdir(), `jarvis-aligned-${Date.now()}.apk`);
    const outDir = path.join(os.homedir(), "Pulpit");
    fs.mkdirSync(outDir, { recursive: true });
    const finalApk = path.join(outDir, "JARVIS-7.0-Personal-Android.apk");

    execFileSync(path.join(buildTools, "zipalign"), ["-p", "-f", "4", unsignedApk, alignedApk], { stdio: "inherit" });
    execFileSync(
      path.join(buildTools, "apksigner"),
      [
        "sign",
        "--ks", ks.ksPath,
        "--ks-pass", `pass:${ks.pass}`,
        "--ks-key-alias", ks.alias,
        "--key-pass", `pass:${ks.pass}`,
        "--v1-signing-enabled", "true",
        "--v2-signing-enabled", "true",
        "--v3-signing-enabled", "true",
        "--out", finalApk,
        alignedApk,
      ],
      { stdio: "inherit", env: childEnv },
    );
    try { fs.unlinkSync(alignedApk); } catch { /* ignore */ }

    console.log("5/5) Weryfikuję podpis (apksigner verify)...");
    const verifyOut = execFileSync(
      path.join(buildTools, "apksigner"),
      ["verify", "--verbose", "--print-certs", finalApk],
      { encoding: "utf8", env: childEnv },
    );
    if (!verifyOut.includes("Verified using v2 scheme (APK Signature Scheme v2): true")) {
      throw new Error("Brak poprawnego podpisu APK v2!");
    }
    if (!verifyOut.includes("Verified using v3 scheme (APK Signature Scheme v3): true")) {
      throw new Error("Brak poprawnego podpisu APK v3!");
    }
    fs.chmodSync(finalApk, 0o600);
    const sha256 = nodeCrypto.createHash("sha256").update(fs.readFileSync(finalApk)).digest("hex");
    const sizeMb = (fs.statSync(finalApk).size / (1024 * 1024)).toFixed(2);
    console.log(`✅ GOTOWE APK: ${finalApk}`);
    console.log(`   Rozmiar: ${sizeMb} MB · SHA-256: ${sha256}`);
  } finally {
    // ZAWSZE czyść tymczasowe pliki seeda z drzewa repozytorium!
    for (const p of [SEED_PATH, SALT_PATH]) {
      try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch { /* ignore */ }
    }
    console.log("🧹 Wyczyszczono tymczasowe pliki seeda z drzewa projektu.");
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  runMain();
}
