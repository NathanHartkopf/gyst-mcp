import { DEFAULT_TICKET_STATUSES } from "./constants.js";
import { DEFAULT_TICKET_KEY_PREFIX, deriveTicketKeyPrefix } from "./ticket-keys.js";
import type { Project, Ticket } from "./types.js";

export function normalizeProject(project: Project): Project {
  return {
    ...project,
    repos: project.repos ?? [],
    ticketKeyPrefix:
      project.ticketKeyPrefix?.trim() ||
      deriveTicketKeyPrefix(project.name || DEFAULT_TICKET_KEY_PREFIX),
    ticketStatuses:
      project.ticketStatuses?.length > 0
        ? project.ticketStatuses
        : [...DEFAULT_TICKET_STATUSES],
    comments: project.comments ?? [],
  };
}

export function normalizeTicket(ticket: Ticket, project?: Project | null): Ticket {
  const statuses =
    project?.ticketStatuses?.length ? project.ticketStatuses : [...DEFAULT_TICKET_STATUSES];
  const status =
    ticket.status && statuses.includes(ticket.status) ? ticket.status : statuses[0];

  return {
    ...ticket,
    status,
    commits: ticket.commits ?? [],
    pullRequests: ticket.pullRequests ?? [],
    comments: ticket.comments ?? [],
  };
}
