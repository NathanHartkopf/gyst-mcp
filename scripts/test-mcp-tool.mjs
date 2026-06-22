import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverPath = resolve(__dirname, "../dist/index.js");
const envFile = resolve(__dirname, "../../.env.mcp");
const workspace = resolve(__dirname, "../..");

const transport = new StdioClientTransport({
  command: "node",
  args: [serverPath],
  env: {
    ...process.env,
    GYST_ENV_FILE: envFile,
    GYST_WORKSPACE: workspace,
  },
});

const client = new Client({ name: "gyst-mcp-test", version: "1.0.0" });
await client.connect(transport);

const tools = await client.listTools();
const toolNames = tools.tools.map((t) => t.name);
if (!toolNames.includes("get_projects_for_current_repo")) {
  console.error("FAIL: get_projects_for_current_repo not registered");
  console.error("Tools:", toolNames.join(", "));
  process.exit(1);
}
console.log("PASS: tool registered");

const result = await client.callTool({
  name: "get_projects_for_current_repo",
  arguments: { workspacePath: workspace },
});

const text = result.content?.find((c) => c.type === "text")?.text;
if (!text) {
  console.error("FAIL: no text content in tool result");
  process.exit(1);
}

const data = JSON.parse(text);
if (data.currentRepo?.fullName !== "NathanHartkopf/gyst") {
  console.error("FAIL: unexpected repo", data);
  process.exit(1);
}

const project = data.projects?.find((p) => p.ticketKeyPrefix === "GYST");
if (!project) {
  console.error("FAIL: GYST project not found", data);
  process.exit(1);
}

console.log(
  `PASS: ${data.currentRepo.fullName} -> ${project.name} (${project.matchType})`
);

await client.close();
process.exit(0);
