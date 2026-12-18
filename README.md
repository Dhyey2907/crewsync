# CrewSync

Your team and all your AIs, on one project. See `PLAN.md` for the build plan.

- `packages/shared`: message formats shared by every part
- `packages/relay`: the small relay (Cloudflare Worker + Durable Object); runs locally with `npm run relay`
- `packages/mcp`: the MCP server each AI connects to
- `packages/claude-plugin`: Claude Code plugin (hooks)
- `apps/desktop`: the Electron app
