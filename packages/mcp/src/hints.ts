/**
 * What the AI is told when it connects. Claude Code shows this from the start, but a tool's own description only
 * once it looks for that tool, so what the AI must think of by itself has to be here.
 */
export function hints(settings: {copyPrompts?: unknown; aiMessages?: unknown}): string {
  return [
    "CrewSync connects you with the person you work for, their teammates and the teammates' AIs.",
    settings.copyPrompts !== false &&
      'Whenever the person asks you to write a prompt (for another AI, a teammate or a tool), also call copy_prompt with it, so it is in their clipboard, and still show it.',
    settings.aiMessages !== false &&
      "To ask a teammate's AI something, call message_ai: it goes to the AI itself, so write to the AI and not to the person. Its answer is typed to you later, so don't wait for it.",
  ]
    .filter(Boolean)
    .join(' ');
}
