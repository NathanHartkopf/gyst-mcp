#!/usr/bin/env node
import { config } from "dotenv";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { invokeRemoteTool, isApiMode } from "./api-client.js";
import { detectCurrentRepo } from "./current-repo.js";
import {
  addProjectAiDevComment,
  addTicketAiDevComment,
  createTicket,
  getClient,
  getProject,
  getTicket,
  getTicketByKey,
  getUserId,
  listClients,
  listProjects,
  listProjectsForCurrentRepo,
  listTickets,
  syncTicketDevLinks,
  updateProject,
  updateProjectTicketStatuses,
  updateTicket,
  updateTicketStatus,
} from "./db.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
if (!isApiMode()) {
  config({
    path: process.env.GYST_ENV_FILE ?? resolve(__dirname, "../../.env.mcp"),
  });
}

const server = new McpServer({
  name: "gyst",
  version: "2.0.0",
});

async function collectWorkspaceSearchPaths(explicitPath?: string): Promise<string[]> {
  const paths: string[] = [];
  if (explicitPath?.trim()) paths.push(explicitPath.trim());
  if (process.env.GYST_WORKSPACE?.trim()) paths.push(process.env.GYST_WORKSPACE.trim());

  try {
    const { roots } = await server.server.listRoots();
    for (const root of roots) {
      if (root.uri.startsWith("file://")) {
        paths.push(fileURLToPath(root.uri));
      }
    }
  } catch {
    // Client may not support roots.
  }

  paths.push(process.cwd());
  return paths;
}

function jsonResult(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

function errorResult(message: string) {
  return { content: [{ type: "text" as const, text: message }], isError: true as const };
}

async function runTool(
  tool: string,
  args: Record<string, unknown>,
  local: () => Promise<unknown>
) {
  try {
    if (isApiMode()) {
      if (tool === "get_projects_for_current_repo") {
        const workspacePath = args.workspacePath as string | undefined;
        const searchPaths = await collectWorkspaceSearchPaths(workspacePath);
        const currentRepo = detectCurrentRepo(searchPaths);
        if (!currentRepo) {
          return errorResult(
            "Could not detect a GitHub repository. Set GYST_WORKSPACE, pass workspacePath, or run from a git checkout with origin remote."
          );
        }
        return jsonResult(await invokeRemoteTool(tool, { currentRepo }));
      }
      return jsonResult(await invokeRemoteTool(tool, args));
    }
    return jsonResult(await local());
  } catch (err) {
    return errorResult(err instanceof Error ? err.message : "Request failed");
  }
}

server.tool(
  "list_clients",
  "List all Gyst clients with summary fields",
  {},
  async () =>
    runTool("list_clients", {}, async () => {
      const userId = getUserId();
      const clients = await listClients(userId);
      return clients.map((c) => ({
        id: c.id,
        clientName: c.clientName,
        clientDetails: c.clientDetails,
        contactCount: c.contacts.length,
        repoCount: c.repos.length,
        createdDate: c.createdDate,
      }));
    })
);

server.tool(
  "get_client",
  "Get full details for a Gyst client by ID",
  { id: z.string().describe("Client UUID") },
  async ({ id }) =>
    runTool("get_client", { id }, async () => {
      const userId = getUserId();
      const client = await getClient(userId, id);
      if (!client) throw new Error(`Client not found: ${id}`);
      return client;
    })
);

server.tool(
  "list_projects",
  "List all Gyst projects; optionally filter by clientId",
  {
    clientId: z.string().optional().describe("Filter by client UUID"),
  },
  async ({ clientId }) =>
    runTool("list_projects", { clientId }, async () => {
      const userId = getUserId();
      let projects = await listProjects(userId);
      if (clientId) projects = projects.filter((p) => p.clientId === clientId);
      return projects;
    })
);

server.tool(
  "get_project",
  "Get full details for a Gyst project by ID",
  { id: z.string().describe("Project UUID") },
  async ({ id }) =>
    runTool("get_project", { id }, async () => {
      const userId = getUserId();
      const project = await getProject(userId, id);
      if (!project) throw new Error(`Project not found: ${id}`);
      return project;
    })
);

server.tool(
  "get_projects_for_current_repo",
  "Find Gyst projects linked to the GitHub repo for the workspace the MCP is running in. Detects repo from optional workspacePath, GYST_WORKSPACE, MCP workspace roots, or process cwd.",
  {
    workspacePath: z
      .string()
      .optional()
      .describe("Override workspace path to detect git remote from"),
  },
  async ({ workspacePath }) =>
    runTool("get_projects_for_current_repo", { workspacePath }, async () => {
      const userId = getUserId();
      const searchPaths = await collectWorkspaceSearchPaths(workspacePath);
      const result = await listProjectsForCurrentRepo(userId, searchPaths);
      if (!result.currentRepo) {
        throw new Error(
          "Could not detect a GitHub repository. Set GYST_WORKSPACE, pass workspacePath, or run from a git checkout with origin remote."
        );
      }
      return result;
    })
);

server.tool(
  "list_tickets",
  "List all Gyst tickets; optionally filter by clientId, projectId, status, or ticketKey",
  {
    clientId: z.string().optional().describe("Filter by client UUID"),
    projectId: z.string().optional().describe("Filter by project UUID"),
    status: z.string().optional().describe("Filter by exact status name"),
    ticketKey: z.string().optional().describe("Filter by ticket key (e.g. GYST-4)"),
  },
  async ({ clientId, projectId, status, ticketKey }) =>
    runTool("list_tickets", { clientId, projectId, status, ticketKey }, async () => {
      const userId = getUserId();
      let tickets = await listTickets(userId);
      if (clientId) tickets = tickets.filter((t) => t.clientId === clientId);
      if (projectId) tickets = tickets.filter((t) => t.projectId === projectId);
      if (status) tickets = tickets.filter((t) => t.status === status);
      if (ticketKey) {
        const key = ticketKey.trim().toUpperCase();
        tickets = tickets.filter((t) => t.ticketKey.toUpperCase() === key);
      }
      return tickets;
    })
);

server.tool(
  "get_ticket",
  "Get full details for a Gyst ticket by ID",
  { id: z.string().describe("Ticket UUID") },
  async ({ id }) =>
    runTool("get_ticket", { id }, async () => {
      const userId = getUserId();
      const ticket = await getTicket(userId, id);
      if (!ticket) throw new Error(`Ticket not found: ${id}`);
      return ticket;
    })
);

const repoSchema = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string(),
  githubId: z.number().optional(),
  owner: z.string().optional(),
  fullName: z.string().optional(),
  defaultBranch: z.string().optional(),
  private: z.boolean().optional(),
});

server.tool(
  "get_ticket_by_key",
  "Get full details for a Gyst ticket by human-readable key (e.g. GYST-4)",
  { ticketKey: z.string().describe("Ticket key such as GYST-4") },
  async ({ ticketKey }) =>
    runTool("get_ticket_by_key", { ticketKey }, async () => {
      const userId = getUserId();
      const ticket = await getTicketByKey(userId, ticketKey);
      if (!ticket) throw new Error(`Ticket not found: ${ticketKey}`);
      return ticket;
    })
);

server.tool(
  "create_ticket",
  "Create a new ticket; assigns the next key for the project's prefix",
  {
    title: z.string().describe("Ticket title"),
    description: z.string().describe("Ticket description"),
    clientId: z.string().describe("Client UUID"),
    projectId: z.string().optional().describe("Project UUID"),
    status: z.string().describe("Initial status (must be valid for the project)"),
  },
  async ({ title, description, clientId, projectId, status }) =>
    runTool("create_ticket", { title, description, clientId, projectId, status }, async () => {
      const userId = getUserId();
      return createTicket(userId, { title, description, clientId, projectId, status });
    })
);

server.tool(
  "update_ticket",
  "Update ticket fields (title, description, clientId, projectId, status)",
  {
    ticketId: z.string().describe("Ticket UUID"),
    title: z.string().optional().describe("New title"),
    description: z.string().optional().describe("New description"),
    clientId: z.string().optional().describe("New client UUID"),
    projectId: z.string().optional().describe("New project UUID"),
    status: z.string().optional().describe("New status"),
  },
  async ({ ticketId, title, description, clientId, projectId, status }) =>
    runTool(
      "update_ticket",
      { ticketId, title, description, clientId, projectId, status },
      async () => {
        const userId = getUserId();
        const input: Record<string, string> = {};
        if (title !== undefined) input.title = title;
        if (description !== undefined) input.description = description;
        if (clientId !== undefined) input.clientId = clientId;
        if (projectId !== undefined) input.projectId = projectId;
        if (status !== undefined) input.status = status;
        const ticket = await updateTicket(userId, ticketId, input);
        if (!ticket) throw new Error(`Ticket not found: ${ticketId}`);
        return ticket;
      }
    )
);

server.tool(
  "update_project",
  "Update project fields (name, description, priority, clientId, repos, ticketKeyPrefix, ticketStatuses)",
  {
    projectId: z.string().describe("Project UUID"),
    name: z.string().optional().describe("Project name"),
    description: z.string().optional().describe("Project description"),
    priority: z.number().optional().describe("Project priority"),
    clientId: z.string().optional().describe("Client UUID"),
    repos: z.array(repoSchema).optional().describe("Linked repos (must exist on client)"),
    ticketKeyPrefix: z.string().optional().describe("Prefix for ticket keys"),
    ticketStatuses: z.array(z.string()).optional().describe("Ordered ticket status list"),
  },
  async ({
    projectId,
    name,
    description,
    priority,
    clientId,
    repos,
    ticketKeyPrefix,
    ticketStatuses,
  }) =>
    runTool(
      "update_project",
      { projectId, name, description, priority, clientId, repos, ticketKeyPrefix, ticketStatuses },
      async () => {
        const userId = getUserId();
        const input: Record<string, unknown> = {};
        if (name !== undefined) input.name = name;
        if (description !== undefined) input.description = description;
        if (priority !== undefined) input.priority = priority;
        if (clientId !== undefined) input.clientId = clientId;
        if (repos !== undefined) input.repos = repos;
        if (ticketKeyPrefix !== undefined) input.ticketKeyPrefix = ticketKeyPrefix;
        if (ticketStatuses !== undefined) {
          const statuses = ticketStatuses.map((s) => s.trim()).filter(Boolean);
          if (statuses.length === 0) throw new Error("At least one ticket status is required");
          input.ticketStatuses = statuses;
        }
        const project = await updateProject(userId, projectId, input);
        if (!project) throw new Error(`Project not found: ${projectId}`);
        return project;
      }
    )
);

server.tool(
  "update_project_ticket_statuses",
  "Set the configurable ticket status list for a project",
  {
    projectId: z.string().describe("Project UUID"),
    statuses: z.array(z.string()).min(1).describe("Ordered list of status names"),
  },
  async ({ projectId, statuses }) =>
    runTool("update_project_ticket_statuses", { projectId, statuses }, async () => {
      const userId = getUserId();
      const project = await updateProjectTicketStatuses(userId, projectId, statuses);
      if (!project) throw new Error(`Project not found: ${projectId}`);
      return project;
    })
);

server.tool(
  "update_ticket_status",
  "Change a ticket's status (must be valid for its project)",
  {
    ticketId: z.string().describe("Ticket UUID"),
    status: z.string().describe("New status value"),
  },
  async ({ ticketId, status }) =>
    runTool("update_ticket_status", { ticketId, status }, async () => {
      const userId = getUserId();
      const ticket = await updateTicketStatus(userId, ticketId, status);
      if (!ticket) throw new Error(`Ticket not found: ${ticketId}`);
      return ticket;
    })
);

server.tool(
  "add_project_ai_dev_comment",
  'Post an "AI Dev" comment on a project thread',
  {
    projectId: z.string().describe("Project UUID"),
    body: z.string().describe("Comment text"),
  },
  async ({ projectId, body }) =>
    runTool("add_project_ai_dev_comment", { projectId, body }, async () => {
      const userId = getUserId();
      const project = await addProjectAiDevComment(userId, projectId, body);
      if (!project) throw new Error(`Project not found: ${projectId}`);
      return project;
    })
);

server.tool(
  "add_ticket_ai_dev_comment",
  'Post an "AI Dev" comment on a ticket thread',
  {
    ticketId: z.string().describe("Ticket UUID"),
    body: z.string().describe("Comment text"),
  },
  async ({ ticketId, body }) =>
    runTool("add_ticket_ai_dev_comment", { ticketId, body }, async () => {
      const userId = getUserId();
      const ticket = await addTicketAiDevComment(userId, ticketId, body);
      if (!ticket) throw new Error(`Ticket not found: ${ticketId}`);
      return ticket;
    })
);

server.tool(
  "sync_ticket_dev_links",
  "Scan linked GitHub repos for commits and PRs referencing a ticket key, then attach them",
  {
    ticketId: z.string().describe("Ticket UUID"),
  },
  async ({ ticketId }) =>
    runTool("sync_ticket_dev_links", { ticketId }, async () => {
      const userId = getUserId();
      const ticket = await syncTicketDevLinks(userId, ticketId);
      if (!ticket) throw new Error(`Ticket not found: ${ticketId}`);
      return ticket;
    })
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
