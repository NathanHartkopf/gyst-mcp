import { Redis } from "@upstash/redis";
import { randomUUID } from "crypto";
import { AI_DEV_AUTHOR } from "./constants.js";
import { detectCurrentRepo, type CurrentRepo } from "./current-repo.js";
import { mergeDevLinks, scanReposForTicketLinks } from "./github-links.js";
import { normalizeProject, normalizeTicket } from "./normalize.js";
import { findProjectsForRepo, type ProjectForRepo } from "./repo-match.js";
import {
  DEFAULT_TICKET_KEY_PREFIX,
  deriveTicketKeyPrefix,
  formatTicketKey,
} from "./ticket-keys.js";
import type {
  Comment,
  Client,
  Project,
  ProjectUpdateInput,
  Repo,
  Ticket,
  TicketInput,
  TicketUpdateInput,
} from "./types.js";

function userPrefix(userId: string): string {
  return `gyst:${userId}`;
}

function getReadRedis(): Redis {
  const url = process.env.KV_REST_API_URL;
  const token =
    process.env.KV_REST_API_READ_ONLY_TOKEN ?? process.env.KV_REST_API_TOKEN;

  if (!url || !token) {
    throw new Error(
      "Missing KV_REST_API_URL and KV_REST_API_READ_ONLY_TOKEN (or KV_REST_API_TOKEN)"
    );
  }

  return new Redis({ url, token });
}

function getWriteRedis(): Redis {
  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;

  if (!url || !token) {
    throw new Error(
      "Missing KV_REST_API_URL and KV_REST_API_TOKEN (write token required for mutations)"
    );
  }

  return new Redis({ url, token });
}

async function get<T>(redis: Redis, key: string): Promise<T | null> {
  return (await redis.get<T>(key)) ?? null;
}

async function set(redis: Redis, key: string, value: unknown): Promise<void> {
  await redis.set(key, value);
}

async function getIds(redis: Redis, userId: string, entity: string): Promise<string[]> {
  return (await get<string[]>(redis, `${userPrefix(userId)}:${entity}`)) ?? [];
}

async function setIds(redis: Redis, userId: string, entity: string, ids: string[]): Promise<void> {
  await set(redis, `${userPrefix(userId)}:${entity}`, ids);
}

async function allocateTicketNumber(
  redis: Redis,
  userId: string,
  prefix: string
): Promise<number> {
  return redis.incr(`${userPrefix(userId)}:ticket_seq:${prefix.toUpperCase()}`);
}

async function resolveTicketKeyPrefix(
  redis: Redis,
  userId: string,
  projectId?: string
): Promise<string> {
  if (projectId) {
    const project = await get<Project>(redis, `${userPrefix(userId)}:project:${projectId}`);
    if (project?.ticketKeyPrefix) return project.ticketKeyPrefix;
  }
  return DEFAULT_TICKET_KEY_PREFIX;
}

function filterReposFromClient(repos: Repo[], client: Client | null): Repo[] {
  if (!client) return [];
  const clientRepoIds = new Set(client.repos.map((r) => r.id));
  return repos.filter((r) => clientRepoIds.has(r.id));
}

export function getUserId(): string {
  const userId = process.env.ADMIN_EMAIL;
  if (!userId) {
    throw new Error("Missing ADMIN_EMAIL environment variable");
  }
  return userId;
}

export async function listClients(userId: string): Promise<Client[]> {
  const redis = getReadRedis();
  const ids = await getIds(redis, userId, "clients");
  const clients = await Promise.all(
    ids.map((id) => get<Client>(redis, `${userPrefix(userId)}:client:${id}`))
  );
  return clients.filter((c): c is Client => c !== null);
}

export async function getClient(userId: string, id: string): Promise<Client | null> {
  const redis = getReadRedis();
  return get<Client>(redis, `${userPrefix(userId)}:client:${id}`);
}

export async function listProjects(userId: string): Promise<Project[]> {
  const redis = getReadRedis();
  const ids = await getIds(redis, userId, "projects");
  const projects = await Promise.all(
    ids.map((id) => get<Project>(redis, `${userPrefix(userId)}:project:${id}`))
  );
  return projects.filter((p): p is Project => p !== null).map(normalizeProject);
}

export async function getProject(userId: string, id: string): Promise<Project | null> {
  const redis = getReadRedis();
  const project = await get<Project>(redis, `${userPrefix(userId)}:project:${id}`);
  return project ? normalizeProject(project) : null;
}

export interface ProjectsForCurrentRepoResult {
  currentRepo: CurrentRepo | null;
  projects: ProjectForRepo[];
}

export async function listProjectsForCurrentRepo(
  userId: string,
  searchPaths: string[]
): Promise<ProjectsForCurrentRepoResult> {
  const currentRepo = detectCurrentRepo(searchPaths);
  if (!currentRepo) {
    return { currentRepo: null, projects: [] };
  }

  const [projects, clients] = await Promise.all([listProjects(userId), listClients(userId)]);
  return {
    currentRepo,
    projects: findProjectsForRepo(projects, clients, currentRepo),
  };
}

export async function listTickets(userId: string): Promise<Ticket[]> {
  const redis = getReadRedis();
  const ids = await getIds(redis, userId, "tickets");
  const projectIds = await getIds(redis, userId, "projects");
  const projects = await Promise.all(
    projectIds.map((id) => get<Project>(redis, `${userPrefix(userId)}:project:${id}`))
  );
  const projectMap = Object.fromEntries(
    projects
      .filter((p): p is Project => p !== null)
      .map((p) => [p.id, normalizeProject(p)])
  );
  const tickets = await Promise.all(
    ids.map((id) => get<Ticket>(redis, `${userPrefix(userId)}:ticket:${id}`))
  );
  return tickets
    .filter((t): t is Ticket => t !== null)
    .map((t) => normalizeTicket(t, t.projectId ? projectMap[t.projectId] : null));
}

export async function getTicket(userId: string, id: string): Promise<Ticket | null> {
  const redis = getReadRedis();
  const ticket = await get<Ticket>(redis, `${userPrefix(userId)}:ticket:${id}`);
  if (!ticket) return null;
  const project = ticket.projectId ? await getProject(userId, ticket.projectId) : null;
  return normalizeTicket(ticket, project);
}

export async function getTicketByKey(userId: string, ticketKey: string): Promise<Ticket | null> {
  const normalizedKey = ticketKey.trim().toUpperCase();
  const tickets = await listTickets(userId);
  return tickets.find((t) => t.ticketKey.toUpperCase() === normalizedKey) ?? null;
}

export async function createTicket(userId: string, input: TicketInput): Promise<Ticket> {
  const redis = getWriteRedis();
  const project = input.projectId ? await getProject(userId, input.projectId) : null;
  if (project?.ticketStatuses?.length && !project.ticketStatuses.includes(input.status)) {
    throw new Error(
      `Invalid status "${input.status}". Allowed: ${project.ticketStatuses.join(", ")}`
    );
  }
  const prefix = project
    ? project.ticketKeyPrefix
    : await resolveTicketKeyPrefix(redis, userId, input.projectId);
  const ticketNumber = await allocateTicketNumber(redis, userId, prefix);
  const id = randomUUID();
  const ticket = normalizeTicket(
    {
      ...input,
      ticketKey: formatTicketKey(prefix, ticketNumber),
      ticketNumber,
      commits: [],
      pullRequests: [],
      comments: [],
      id,
      createdDate: new Date().toISOString(),
    },
    project
  );
  const ids = await getIds(redis, userId, "tickets");
  ids.push(id);
  await setIds(redis, userId, "tickets", ids);
  await set(redis, `${userPrefix(userId)}:ticket:${id}`, ticket);
  return ticket;
}

export async function updateTicket(
  userId: string,
  id: string,
  input: TicketUpdateInput
): Promise<Ticket | null> {
  const existing = await getTicket(userId, id);
  if (!existing) return null;

  const projectId = input.projectId !== undefined ? input.projectId : existing.projectId;
  const project = projectId ? await getProject(userId, projectId) : null;

  if (input.status && project?.ticketStatuses?.length && !project.ticketStatuses.includes(input.status)) {
    throw new Error(
      `Invalid status "${input.status}". Allowed: ${project.ticketStatuses.join(", ")}`
    );
  }

  const redis = getWriteRedis();
  const updated = normalizeTicket(
    {
      ...existing,
      ...input,
      ticketKey: existing.ticketKey,
      ticketNumber: existing.ticketNumber,
      commits: existing.commits,
      pullRequests: existing.pullRequests,
      comments: existing.comments,
      id,
      createdDate: existing.createdDate,
    },
    project
  );
  await set(redis, `${userPrefix(userId)}:ticket:${id}`, updated);
  return updated;
}

export async function updateProject(
  userId: string,
  id: string,
  input: ProjectUpdateInput
): Promise<Project | null> {
  const existing = await getProject(userId, id);
  if (!existing) return null;

  const clientId = input.clientId ?? existing.clientId;
  const client = clientId ? await getClient(userId, clientId) : null;
  const repos = input.repos
    ? filterReposFromClient(input.repos, client)
    : filterReposFromClient(existing.repos, client);

  const redis = getWriteRedis();
  const updated = normalizeProject({
    ...existing,
    ...input,
    repos,
    ticketKeyPrefix:
      input.ticketKeyPrefix?.trim() ||
      existing.ticketKeyPrefix ||
      deriveTicketKeyPrefix(input.name ?? existing.name),
    comments: existing.comments,
    id,
    createdDate: existing.createdDate,
  });
  await set(redis, `${userPrefix(userId)}:project:${id}`, updated);
  return updated;
}

export async function updateProjectTicketStatuses(
  userId: string,
  id: string,
  statuses: string[]
): Promise<Project | null> {
  const redis = getWriteRedis();
  const existing = await get<Project>(redis, `${userPrefix(userId)}:project:${id}`);
  if (!existing) return null;

  const ticketStatuses = statuses.map((s) => s.trim()).filter(Boolean);
  if (ticketStatuses.length === 0) {
    throw new Error("At least one ticket status is required");
  }

  const updated = normalizeProject({ ...existing, ticketStatuses });
  await set(redis, `${userPrefix(userId)}:project:${id}`, updated);
  return updated;
}

export async function updateTicketStatus(
  userId: string,
  id: string,
  status: string
): Promise<Ticket | null> {
  const redis = getWriteRedis();
  const existing = await get<Ticket>(redis, `${userPrefix(userId)}:ticket:${id}`);
  if (!existing) return null;

  const rawProject = existing.projectId
    ? await get<Project>(redis, `${userPrefix(userId)}:project:${existing.projectId}`)
    : null;
  const project = rawProject ? normalizeProject(rawProject) : null;
  const allowed =
    project?.ticketStatuses?.length ? project.ticketStatuses : undefined;
  if (allowed && !allowed.includes(status)) {
    throw new Error(`Invalid status "${status}". Allowed: ${allowed.join(", ")}`);
  }

  const updated = normalizeTicket({ ...existing, status }, project);
  await set(redis, `${userPrefix(userId)}:ticket:${id}`, updated);
  return updated;
}

function makeComment(body: string, author: string): Comment {
  return {
    id: randomUUID(),
    body: body.trim(),
    createdDate: new Date().toISOString(),
    author,
  };
}

export async function addProjectAiDevComment(
  userId: string,
  id: string,
  body: string
): Promise<Project | null> {
  if (!body.trim()) throw new Error("Comment body is required");

  const redis = getWriteRedis();
  const existing = await get<Project>(redis, `${userPrefix(userId)}:project:${id}`);
  if (!existing) return null;

  const updated = normalizeProject({
    ...existing,
    comments: [...(existing.comments ?? []), makeComment(body, AI_DEV_AUTHOR)],
  });
  await set(redis, `${userPrefix(userId)}:project:${id}`, updated);
  return updated;
}

export async function addTicketAiDevComment(
  userId: string,
  id: string,
  body: string
): Promise<Ticket | null> {
  if (!body.trim()) throw new Error("Comment body is required");

  const redis = getWriteRedis();
  const existing = await get<Ticket>(redis, `${userPrefix(userId)}:ticket:${id}`);
  if (!existing) return null;

  const rawProject = existing.projectId
    ? await get<Project>(redis, `${userPrefix(userId)}:project:${existing.projectId}`)
    : null;
  const project = rawProject ? normalizeProject(rawProject) : null;
  const updated = normalizeTicket(
    {
      ...existing,
      comments: [...(existing.comments ?? []), makeComment(body, AI_DEV_AUTHOR)],
    },
    project
  );
  await set(redis, `${userPrefix(userId)}:ticket:${id}`, updated);
  return updated;
}

async function getGitHubToken(userId: string): Promise<string | null> {
  const redis = getReadRedis();
  return get<string>(redis, `${userPrefix(userId)}:github_token`);
}

export async function syncTicketDevLinks(userId: string, id: string): Promise<Ticket | null> {
  const ticket = await getTicket(userId, id);
  if (!ticket?.ticketKey) return ticket;

  const token = await getGitHubToken(userId);
  if (!token) {
    throw new Error("Connect GitHub to sync commits and pull requests.");
  }

  const project = ticket.projectId ? await getProject(userId, ticket.projectId) : null;
  const client = await getClient(userId, ticket.clientId);
  const repos = project?.repos?.length ? project.repos : (client?.repos ?? []);
  if (!repos.length) return ticket;

  const discovered = await scanReposForTicketLinks(token, repos, ticket.ticketKey);
  const merged = mergeDevLinks(ticket.commits ?? [], ticket.pullRequests ?? [], discovered);
  const updated = { ...ticket, commits: merged.commits, pullRequests: merged.pullRequests };

  const redis = getWriteRedis();
  await set(redis, `${userPrefix(userId)}:ticket:${id}`, updated);
  return updated;
}
