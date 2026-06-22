import type { CurrentRepo } from "./current-repo.js";
import type { Client, Project, Repo } from "./types.js";

export type ProjectRepoMatchType = "project_repo" | "client_repo";

export interface ProjectForRepo extends Project {
  matchType: ProjectRepoMatchType;
}

export function repoMatchesCurrent(repo: Repo, current: CurrentRepo): boolean {
  if (repo.fullName?.toLowerCase() === current.fullName.toLowerCase()) return true;

  if (
    repo.owner?.toLowerCase() === current.owner.toLowerCase() &&
    repo.name?.toLowerCase() === current.name.toLowerCase()
  ) {
    return true;
  }

  const normalizeUrl = (url: string) => url.trim().replace(/\.git$/, "").replace(/\/$/, "").toLowerCase();
  const repoUrl = normalizeUrl(repo.url);
  const currentUrl = normalizeUrl(current.remoteUrl);
  if (repoUrl === currentUrl) return true;
  if (repoUrl.endsWith(`/${current.fullName.toLowerCase()}`)) return true;

  return false;
}

export function findProjectsForRepo(
  projects: Project[],
  clients: Client[],
  current: CurrentRepo
): ProjectForRepo[] {
  const clientMap = Object.fromEntries(clients.map((c) => [c.id, c]));
  const matched: ProjectForRepo[] = [];

  for (const project of projects) {
    if (project.repos.some((repo) => repoMatchesCurrent(repo, current))) {
      matched.push({ ...project, matchType: "project_repo" });
      continue;
    }

    const client = clientMap[project.clientId];
    if (!client || project.repos.length > 0) continue;

    if (client.repos.some((repo) => repoMatchesCurrent(repo, current))) {
      matched.push({ ...project, matchType: "client_repo" });
    }
  }

  return matched;
}
