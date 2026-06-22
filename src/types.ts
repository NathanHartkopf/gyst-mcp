export interface Contact {
  id: string;
  roles: string[];
  firstName: string;
  lastName: string;
  emails: string[];
  phones: string[];
}

export interface Repo {
  id: string;
  name: string;
  url: string;
  githubId?: number;
  owner?: string;
  fullName?: string;
  defaultBranch?: string;
  private?: boolean;
}

export interface Comment {
  id: string;
  body: string;
  createdDate: string;
  author?: string;
}

export interface TicketCommit {
  sha: string;
  message: string;
  url: string;
  repoFullName: string;
  author: string;
  committedDate: string;
  discoveredDate: string;
}

export interface TicketPullRequest {
  number: number;
  title: string;
  url: string;
  repoFullName: string;
  state: "open" | "closed";
  merged: boolean;
  author: string;
  createdDate: string;
  discoveredDate: string;
}

export interface Client {
  id: string;
  createdDate: string;
  logo?: string;
  clientName: string;
  clientDetails: string;
  clientNotes: string;
  contacts: Contact[];
  repos: Repo[];
}

export interface Project {
  id: string;
  name: string;
  description: string;
  priority: number;
  clientId: string;
  repos: Repo[];
  ticketKeyPrefix: string;
  ticketStatuses: string[];
  comments: Comment[];
  createdDate: string;
}

export interface Ticket {
  id: string;
  ticketKey: string;
  ticketNumber: number;
  title: string;
  clientId: string;
  projectId?: string;
  status: string;
  description: string;
  commits: TicketCommit[];
  pullRequests: TicketPullRequest[];
  comments: Comment[];
  createdDate: string;
}

export type TicketInput = Omit<
  Ticket,
  "id" | "createdDate" | "comments" | "ticketKey" | "ticketNumber" | "commits" | "pullRequests"
>;

export type TicketUpdateInput = Partial<TicketInput>;

export type ProjectUpdateInput = Partial<
  Omit<Project, "id" | "createdDate" | "comments">
>;
