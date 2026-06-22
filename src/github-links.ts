import type { Repo, TicketCommit, TicketPullRequest } from "./types.js";
import { textReferencesTicketKey } from "./ticket-keys.js";

interface GitHubCommitItem {
  sha: string;
  html_url: string;
  commit: {
    message: string;
    author: { name: string; date: string };
  };
}

interface GitHubPullItem {
  number: number;
  title: string;
  html_url: string;
  state: "open" | "closed";
  merged_at: string | null;
  user: { login: string } | null;
  created_at: string;
  body: string | null;
}

async function githubFetch(path: string, accessToken: string): Promise<Response> {
  return fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${accessToken}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
  });
}

function repoCoordinates(repo: Repo): { owner: string; name: string } | null {
  if (repo.fullName?.includes("/")) {
    const [owner, name] = repo.fullName.split("/", 2);
    if (owner && name) return { owner, name };
  }
  if (repo.owner && repo.name) return { owner: repo.owner, name: repo.name };
  return null;
}

async function listRepoCommits(
  accessToken: string,
  owner: string,
  name: string
): Promise<GitHubCommitItem[]> {
  const res = await githubFetch(`/repos/${owner}/${name}/commits?per_page=50`, accessToken);
  if (!res.ok) return [];
  return (await res.json()) as GitHubCommitItem[];
}

async function listRepoPullRequests(
  accessToken: string,
  owner: string,
  name: string
): Promise<GitHubPullItem[]> {
  const res = await githubFetch(
    `/repos/${owner}/${name}/pulls?state=all&per_page=50&sort=updated&direction=desc`,
    accessToken
  );
  if (!res.ok) return [];
  return (await res.json()) as GitHubPullItem[];
}

export interface DiscoveredDevLinks {
  commits: TicketCommit[];
  pullRequests: TicketPullRequest[];
}

export async function scanReposForTicketLinks(
  accessToken: string,
  repos: Repo[],
  ticketKey: string
): Promise<DiscoveredDevLinks> {
  const now = new Date().toISOString();
  const commits: TicketCommit[] = [];
  const pullRequests: TicketPullRequest[] = [];
  const seenShas = new Set<string>();
  const seenPrs = new Set<string>();

  for (const repo of repos) {
    const coords = repoCoordinates(repo);
    if (!coords) continue;
    const { owner, name } = coords;
    const repoFullName = repo.fullName ?? `${owner}/${name}`;

    const [repoCommits, repoPulls] = await Promise.all([
      listRepoCommits(accessToken, owner, name),
      listRepoPullRequests(accessToken, owner, name),
    ]);

    for (const commit of repoCommits) {
      if (!textReferencesTicketKey(commit.commit.message, ticketKey)) continue;
      if (seenShas.has(commit.sha)) continue;
      seenShas.add(commit.sha);
      commits.push({
        sha: commit.sha,
        message: commit.commit.message.split("\n")[0] ?? commit.commit.message,
        url: commit.html_url,
        repoFullName,
        author: commit.commit.author.name,
        committedDate: commit.commit.author.date,
        discoveredDate: now,
      });
    }

    for (const pr of repoPulls) {
      const haystack = `${pr.title}\n${pr.body ?? ""}`;
      if (!textReferencesTicketKey(haystack, ticketKey)) continue;
      const key = `${repoFullName}#${pr.number}`;
      if (seenPrs.has(key)) continue;
      seenPrs.add(key);
      pullRequests.push({
        number: pr.number,
        title: pr.title,
        url: pr.html_url,
        repoFullName,
        state: pr.state,
        merged: Boolean(pr.merged_at),
        author: pr.user?.login ?? "unknown",
        createdDate: pr.created_at,
        discoveredDate: now,
      });
    }
  }

  commits.sort((a, b) => b.committedDate.localeCompare(a.committedDate));
  pullRequests.sort((a, b) => b.createdDate.localeCompare(a.createdDate));

  return { commits, pullRequests };
}

export function mergeDevLinks(
  existingCommits: TicketCommit[],
  existingPullRequests: TicketPullRequest[],
  discovered: DiscoveredDevLinks
): { commits: TicketCommit[]; pullRequests: TicketPullRequest[] } {
  const commitMap = new Map(existingCommits.map((c) => [c.sha, c]));
  for (const commit of discovered.commits) {
    if (!commitMap.has(commit.sha)) commitMap.set(commit.sha, commit);
  }

  const prMap = new Map(
    existingPullRequests.map((pr) => [`${pr.repoFullName}#${pr.number}`, pr])
  );
  for (const pr of discovered.pullRequests) {
    const key = `${pr.repoFullName}#${pr.number}`;
    const prev = prMap.get(key);
    prMap.set(key, prev ? { ...prev, ...pr, discoveredDate: prev.discoveredDate } : pr);
  }

  return {
    commits: [...commitMap.values()].sort((a, b) => b.committedDate.localeCompare(a.committedDate)),
    pullRequests: [...prMap.values()].sort((a, b) => b.createdDate.localeCompare(a.createdDate)),
  };
}
