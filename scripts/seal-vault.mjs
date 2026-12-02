// Seals the vault.
//
// Reads every .html file in vault-src/ (kept out of git), encrypts them together
// with the password in .env (VAULT_PASSWORD=...), and writes the result to
// public/vault/vault.json, which is the only part that gets committed.
//
//   node scripts/seal-vault.mjs
//
// Run it again after editing anything in vault-src/ or changing the password.
// Each file can start with <!-- title: something --> to name its tab.

import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, basename } from "node:path";
import { webcrypto as crypto } from "node:crypto";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const SRC = join(ROOT, "vault-src");
const OUT_DIR = join(ROOT, "public", "vault");
const ITERATIONS = 600000;

function readPassword() {
  if (process.env.VAULT_PASSWORD) return process.env.VAULT_PASSWORD;
  const envPath = join(ROOT, ".env");
  if (!existsSync(envPath)) return "";
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*VAULT_PASSWORD\s*=\s*(.*)\s*$/);
    if (m) return m[1].replace(/^["']|["']$/g, "");
  }
  return "";
}

const password = readPassword();
if (!password) {
  console.error("Set VAULT_PASSWORD in .env first.");
  process.exit(1);
}
if (!existsSync(SRC)) {
  console.error("No vault-src/ folder found.");
  process.exit(1);
}

const items = readdirSync(SRC)
  .filter((f) => f.endsWith(".html"))
  .sort()
  .map((f) => {
    const html = readFileSync(join(SRC, f), "utf8");
    const title = html.match(/<!--\s*title:\s*(.*?)\s*-->/)?.[1] ?? basename(f, ".html").replace(/^\d+-/, "");
    const id = basename(f, ".html").replace(/^\d+-/, "");
    return { id, title, html: html.replace(/<!--\s*title:.*?-->\s*/, "") };
  });

const enc = new TextEncoder();
const salt = crypto.getRandomValues(new Uint8Array(16));
const iv = crypto.getRandomValues(new Uint8Array(12));
const baseKey = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
const key = await crypto.subtle.deriveKey(
  { name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS },
  baseKey,
  { name: "AES-GCM", length: 256 },
  false,
  ["encrypt"],
);
const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify({ items })));

const b64 = (buf) => Buffer.from(buf).toString("base64");
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(
  join(OUT_DIR, "vault.json"),
  JSON.stringify({ v: 1, kdf: "PBKDF2-SHA256", iterations: ITERATIONS, salt: b64(salt), iv: b64(iv), data: b64(data) }) + "\n",
);
console.log(`Sealed ${items.length} item(s): ${items.map((i) => i.title).join(", ")}`);
