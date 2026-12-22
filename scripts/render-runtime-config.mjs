import { writeFileSync } from "node:fs";

const ENV_KEYS = {
  supabaseUrl: "VITE_SUPABASE_URL",
  supabasePublishableKey: "VITE_SB_PUBLISHABLE_KEY",
  isDemo: "VITE_IS_DEMO",
  inboundEmail: "VITE_INBOUND_EMAIL",
  attachmentsBucket: "VITE_ATTACHMENTS_BUCKET",
  googleWorkplaceDomain: "VITE_GOOGLE_WORKPLACE_DOMAIN",
  disableEmailPasswordAuthentication:
    "VITE_DISABLE_EMAIL_PASSWORD_AUTHENTICATION",
};

const BOOLEAN_KEYS = new Set(["isDemo", "disableEmailPasswordAuthentication"]);

const config = Object.fromEntries(
  Object.entries(ENV_KEYS)
    .filter(([, envName]) => process.env[envName])
    .map(([key, envName]) => [
      key,
      BOOLEAN_KEYS.has(key)
        ? process.env[envName] === "true"
        : process.env[envName],
    ]),
);

const outFile = process.argv[2] || "dist/config.js";
writeFileSync(
  outFile,
  `window._atomicCrmConfig = ${JSON.stringify(config, null, 2)};\n`,
);
// eslint-disable-next-line no-console
console.log(`Wrote ${outFile}`);
