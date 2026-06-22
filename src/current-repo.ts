import { execSync } from "child_process";
import { existsSync } from "fs";
import { join, resolve } from "path";

export interface CurrentRepo {
  workspacePath: string;
  fullName: string;
  owner: string;
  name: string;
  remoteUrl: string;
}

function parseGitHubRemote(url: string): { owner: string; name: string; fullName: string } | null {
  const trimmed = url.trim().replace(/\.git$/, "");
  const match = trimmed.match(/github\.com[/:]([^/]+)\/([^/]+?)$/i);
  if (!match) return null;
  const owner = match[1];
  const name = match[2];
  return { owner, name, fullName: `${owner}/${name}` };
}

function findGitRoot(start: string): string | null {
  let dir = resolve(start);
  while (true) {
    if (existsSync(join(dir, ".git"))) return dir;
    const parent = resolve(dir, "..");
    if (parent === dir) return null;
    dir = parent;
  }
}

function detectFromPath(workspacePath: string): CurrentRepo | null {
  const gitRoot = findGitRoot(workspacePath);
  if (!gitRoot) return null;

  let remoteUrl: string;
  try {
    remoteUrl = execSync("git remote get-url origin", {
      cwd: gitRoot,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
    }).trim();
  } catch {
    return null;
  }

  const parsed = parseGitHubRemote(remoteUrl);
  if (!parsed) return null;

  return {
    workspacePath: gitRoot,
    remoteUrl,
    ...parsed,
  };
}

export function detectCurrentRepo(searchPaths: string[]): CurrentRepo | null {
  const seen = new Set<string>();
  for (const rawPath of searchPaths) {
    const path = rawPath.trim();
    if (!path || seen.has(path)) continue;
    seen.add(path);
    const repo = detectFromPath(path);
    if (repo) return repo;
  }
  return null;
}
