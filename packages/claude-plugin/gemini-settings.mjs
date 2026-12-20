// Builds the Gemini CLI settings CrewSync gives one Gemini session: the CrewSync MCP server plus
// the same hooks the Claude Code plugin uses, in Gemini's format. CrewSync writes this to
// .crewsync/gemini-settings.json and points Gemini at it with GEMINI_CLI_SYSTEM_SETTINGS_PATH,
// so nothing in the person's own Gemini setup changes.
import {join} from 'node:path';

/**
 * @param {{pluginDir: string, mcpCommand: string, mcpArgs: string[], env: Record<string,string>}} o
 */
export function geminiSettings({pluginDir, mcpCommand, mcpArgs, env}) {
  const hook = name => ({type: 'command', command: `node "${join(pluginDir, 'hooks', name).replace(/\\/g, '/')}" --for=gemini`, timeout: 10000});
  return {
    mcpServers: {
      // trust: CrewSync's own tools run without asking each time, like Claude Code's allowed tools.
      crewsync: {command: mcpCommand, args: mcpArgs, env, trust: true},
    },
    hooks: {
      BeforeTool: [{matcher: 'write_file|replace', hooks: [hook('guard.mjs')]}],
      AfterTool: [{matcher: 'write_file|replace|run_shell_command', hooks: [hook('activity.mjs')]}],
      BeforeAgent: [{hooks: [hook('remind.mjs')]}],
    },
  };
}
