import { config } from "dotenv";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { getUserId, listProjectsForCurrentRepo } from "../dist/db.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: process.env.GYST_ENV_FILE ?? resolve(__dirname, "../../.env.mcp") });

const userId = getUserId();
const repoRoot = resolve(__dirname, "../..");
const result = await listProjectsForCurrentRepo(userId, [repoRoot]);

if (!result.currentRepo) {
  console.error("FAIL: could not detect current repo");
  process.exit(1);
}

if (result.currentRepo.fullName !== "NathanHartkopf/gyst") {
  console.error(`FAIL: unexpected repo ${result.currentRepo.fullName}`);
  process.exit(1);
}

const initProject = result.projects.find((p) => p.ticketKeyPrefix === "GYST");
if (!initProject) {
  console.error("FAIL: expected GYST init project");
  process.exit(1);
}

console.log(`PASS: ${result.currentRepo.fullName} -> ${initProject.name} (${initProject.matchType})`);
