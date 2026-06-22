export const DEFAULT_TICKET_KEY_PREFIX = "TKT";

export function formatTicketKey(prefix: string, number: number): string {
  return `${prefix.toUpperCase()}-${number}`;
}

export function deriveTicketKeyPrefix(projectName: string): string {
  const words = projectName.match(/[A-Za-z0-9]+/g);
  if (!words?.length) return DEFAULT_TICKET_KEY_PREFIX;
  return words[0].toUpperCase().slice(0, 10) || DEFAULT_TICKET_KEY_PREFIX;
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function textReferencesTicketKey(text: string, ticketKey: string): boolean {
  if (!text.trim() || !ticketKey.trim()) return false;
  return new RegExp(`\\b${escapeRegExp(ticketKey)}\\b`, "i").test(text);
}
