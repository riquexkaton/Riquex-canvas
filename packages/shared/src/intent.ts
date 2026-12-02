import { IMPECCABLE_COMMANDS, type ImpeccableCommand } from "./index.js";

export type PromptIntentMode = "auto" | "edit" | "create";

export const IMPECCABLE_READONLY_COMMANDS = new Set<ImpeccableCommand>([
  "audit",
  "critique",
  "fix-slop"
]);

export function isReadOnlyImpeccableCommand(command: ImpeccableCommand): boolean {
  return IMPECCABLE_READONLY_COMMANDS.has(command);
}

export function detectImpeccableSlashCommand(
  text: string
): { command: ImpeccableCommand; rest: string } | null {
  const trimmed = text.trimStart();
  if (!trimmed.startsWith("/")) return null;
  const firstToken = trimmed.slice(1).split(/\s+/)[0]?.toLowerCase() ?? "";
  if (!firstToken) return null;
  const exact = IMPECCABLE_COMMANDS.find((c) => c.id === firstToken);
  if (!exact) return null;
  const rest = trimmed.slice(1 + firstToken.length).trim();
  return { command: exact.id, rest };
}
