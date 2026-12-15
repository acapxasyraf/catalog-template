import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { CfWorkerJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/cfworker';
import { getSettings } from './settings';
import type { Env, Settings } from './types';
import { TEMPLATE_VERSION } from '../version';

/**
 * The MCP server at /mcp (template 1.12). The OAuth library (src/index.tsx) calls this only with a
 * valid access token, and puts what /authorize stored with the connection in ctx.props.
 * Stateless: a fresh server for every request, answering in plain JSON.
 */

/** What /authorize stores with a connection (src/routes/authorize.tsx). */
export type GrantProps = { gid: string; userId: number; role: 'owner' | 'sales' };

export function buildServer(_env: Env, s: Settings): McpServer {
  return new McpServer(
    { name: `Catalogger: ${s.storeName}`, version: TEMPLATE_VERSION },
    { capabilities: { tools: {} }, jsonSchemaValidator: new CfWorkerJsonSchemaValidator() },
  );
}

export const mcpHandler = {
  async fetch(req: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const s = await getSettings(env.DB);
    const server = buildServer(env, s);
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(req);
  },
};
