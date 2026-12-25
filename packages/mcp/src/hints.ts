/**
 * What the AI is told when it connects. Claude Code shows this from the start, but a tool's own description only
 * once it looks for that tool, so what the AI must think of by itself has to be here.
 */
export function hints(settings: {copyPrompts?: unknown; aiMessages?: unknown; skills?: unknown; planCheck?: unknown; told?: unknown; watching?: unknown; deadEnds?: unknown}): string {
  return [
    "CrewSync connects you with the person you work for, their teammates and the teammates' AIs.",
    settings.copyPrompts !== false &&
      'Whenever the person asks you to write a prompt (for another AI, a teammate or a tool), also call copy_prompt with it, so it is in their clipboard, and still show it.',
    settings.aiMessages !== false &&
      "To ask a teammate's AI something, call message_ai: it goes to the AI itself, so write to the AI and not to the person. Its answer is typed to you later, so don't wait for it.",
    settings.skills !== false &&
      'The room keeps skills: how this crew does something, step by step. It also keeps shared logos and pictures: see image_shelf when the project needs one. Look with read_skills before a task that sounds like one. When the person teaches you a way of working the others need too, offer to share it with share_skill.',
    settings.planCheck === true &&
      'This person wants plans checked first: before you change files for something new, call post_plan and end your turn. The answer is typed to you.',
    settings.told !== false && 'When you finish a change people will notice, call explain_change once: one to three plain sentences on what is different now, without code words.',
    settings.watching !== false && 'If you need something a teammate is still doing, call watch_for and carry on with other work or stop: you are told when it is ready.',
    settings.deadEnds !== false && 'When you give up on a way of doing something after really trying it, call dead_end once, so no other AI in the room tries it again.',
  ]
    .filter(Boolean)
    .join(' ');
}
