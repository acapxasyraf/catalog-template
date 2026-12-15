import type { Env } from './types';

/** The MCP server at /mcp (template 1.12). Reached only with a valid access token (see src/index.tsx). */
export const mcpHandler = {
  async fetch(_req: Request, _env: Env, _ctx: ExecutionContext): Promise<Response> {
    return new Response('Not ready', { status: 503 });
  },
};
