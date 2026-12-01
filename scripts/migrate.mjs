// Applies migrations/*.sql to DATABASE_URL. Statements are split on ";" at line ends.
// Usage: DATABASE_URL=postgres://... node scripts/migrate.mjs
import { readdirSync, readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL");
const sql = neon(url);
for (const file of readdirSync(new URL("../migrations/", import.meta.url)).filter((f) => f.endsWith(".sql")).sort()) {
  const text = readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8").replace(/^--.*$/gm, "");
  const statements = text.split(/;\s*$/m).map((s) => s.trim()).filter(Boolean);
  for (const st of statements) await sql.query(st);
  console.log(`applied ${file} (${statements.length} statements)`);
}
