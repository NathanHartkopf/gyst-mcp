const DEFAULT_API_URL = "https://gyst.nathanh.app";

function getApiUrl(): string {
  return (process.env.GYST_API_URL ?? DEFAULT_API_URL).replace(/\/$/, "");
}

function getApiToken(): string {
  const token = process.env.GYST_API_TOKEN?.trim();
  if (!token) {
    throw new Error("Missing GYST_API_TOKEN environment variable");
  }
  return token;
}

export function isApiMode(): boolean {
  return Boolean(process.env.GYST_API_TOKEN?.trim());
}

export async function invokeRemoteTool(
  tool: string,
  args: Record<string, unknown> = {}
): Promise<unknown> {
  const res = await fetch(`${getApiUrl()}/api/mcp/invoke`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${getApiToken()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ tool, args }),
  });

  const data = (await res.json()) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? `API request failed (${res.status})`);
  }

  return data;
}
