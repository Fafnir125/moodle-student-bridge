// Prüft die Syntax aller Dateien in src/ (die Tests laden index.js nicht, weil es den Server startet).
import { readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
const archivos = readdirSync("src").filter((f) => f.endsWith(".js"));
for (const f of archivos) execFileSync(process.execPath, ["--check", `src/${f}`], { stdio: "inherit" });
console.log(`Syntax in Ordnung: ${archivos.length} Dateien`);
