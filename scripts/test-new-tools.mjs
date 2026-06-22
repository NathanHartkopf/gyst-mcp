import { config } from "dotenv";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";
import {
  createTicket,
  getTicketByKey,
  getUserId,
  listTickets,
  updateProject,
  updateTicket,
} from "../dist/db.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: process.env.GYST_ENV_FILE ?? resolve(__dirname, "../../.env.mcp") });

const userId = getUserId();
const projectId = "600b1207-8437-4aa8-a83d-0e7c0ee5c058";
const clientId = "b4f634b2-3610-40a2-af6a-dca8c6c09917";

const results = [];

function pass(name, detail) {
  results.push({ name, ok: true, detail });
  console.log(`PASS ${name}: ${detail}`);
}

function fail(name, detail) {
  results.push({ name, ok: false, detail });
  console.error(`FAIL ${name}: ${detail}`);
}

const byKey = await getTicketByKey(userId, "GYST-4");
if (byKey?.ticketKey === "GYST-4") pass("getTicketByKey", byKey.id);
else fail("getTicketByKey", "GYST-4 not found");

const inProgress = (await listTickets(userId)).filter((t) => t.status === "In Progress");
if (inProgress.some((t) => t.ticketKey === "GYST-4")) {
  pass("list filter status", `${inProgress.length} in progress`);
} else {
  fail("list filter status", "GYST-4 not in In Progress list");
}

const created = await createTicket(userId, {
  title: "MCP test ticket",
  description: "Temporary ticket for MCP tool smoke test",
  clientId,
  projectId,
  status: "Idea",
});
if (created.ticketKey?.startsWith("GYST-")) pass("createTicket", created.ticketKey);
else fail("createTicket", "missing key");

const fetched = await getTicketByKey(userId, created.ticketKey);
if (fetched?.id === created.id) pass("getTicketByKey new", created.ticketKey);
else fail("getTicketByKey new", "mismatch");

const updated = await updateTicket(userId, created.id, {
  title: "MCP test ticket (updated)",
});
if (updated?.title.includes("updated")) pass("updateTicket", updated.title);
else fail("updateTicket", "title not updated");

const project = await updateProject(userId, projectId, {
  description: "The goal is to have a project management platform that fits my needs and is optimized for my workflow.",
});
if (project?.id === projectId) pass("updateProject", "round-trip ok");
else fail("updateProject", "project not found");

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
