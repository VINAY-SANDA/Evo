import { Router, Request, Response } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createEvoMcpServer } from '../mcp/geminiEvoMcpServer.js';

const router = Router();

function setCors(req: Request, res: Response) {
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  } else {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS, HEAD');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept, x-requested-with, mcp-session-id');
  res.setHeader('Access-Control-Expose-Headers', 'mcp-session-id');
}

// OPTIONS preflight
router.options('*', (req: Request, res: Response) => {
  setCors(req, res);
  res.status(204).end();
});

// Info / Verification endpoint for health checkers & browser probes
router.get('/info', (req: Request, res: Response) => {
  setCors(req, res);
  res.json({
    status: 'online',
    server: 'EVO MCP Server',
    version: '2.0.0',
    endpoint: '/mcp',
    transports: ['Streamable HTTP (JSON + SSE)', 'SSE'],
    protocolVersion: '2024-11-05',
    clients: ['Claude Desktop', 'Claude.ai', 'Google Gemini', 'Any MCP-compatible client'],
  });
});

// Universal MCP endpoint — handles Streamable HTTP (Claude/Gemini/any MCP client)
// GET  → SSE stream for clients that use server-sent events (Claude Desktop)
// POST → JSON-RPC call, returns JSON or SSE depending on Accept header
// DELETE → session teardown (Streamable HTTP spec)
router.all(['/', '/sse'], async (req: Request, res: Response) => {
  setCors(req, res);

  const clientHint = (req.headers['user-agent'] || '').toLowerCase().includes('claude') ? '(Claude)' :
                     (req.headers['user-agent'] || '').toLowerCase().includes('gemini') ? '(Gemini)' : '';
  console.log(`📡 [MCP ${req.method}] ${req.originalUrl} ${clientHint} | Accept: ${req.headers.accept || 'none'}`);

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  // Health probe: GET without SSE accept → return JSON status
  if (req.method === 'GET' && !req.headers.accept?.includes('text/event-stream')) {
    return res.status(200).json({
      status: 'online',
      server: 'EVO MCP Server',
      version: '2.0.0',
      protocolVersion: '2024-11-05',
      endpoint: '/mcp',
    });
  }

  // Normalise Accept so the SDK transport can decide JSON vs SSE response format.
  // Claude Desktop sends Accept: application/json, text/event-stream — keep it as-is.
  // Other clients may omit it; default to accepting both.
  if (!req.headers.accept || req.headers.accept === '*/*') {
    req.headers.accept = 'application/json, text/event-stream';
  }

  try {
    // enableJsonResponse: true  → POST requests that accept only application/json get
    //                             a plain JSON response (batch-friendly for Claude.ai web).
    // sessionIdGenerator: undefined → stateless mode; each request is self-contained.
    //                                 This is correct for serverless/Render deployments.
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    const server = createEvoMcpServer();

    // Connect BEFORE handling the request so the server is ready to process tool calls.
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);

    // Clean up after the response is sent to avoid memory leaks in long-running processes.
    res.on('finish', () => { void server.close().catch(() => undefined); });
  } catch (error: any) {
    console.error('❌ [MCP] Error handling request:', error);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: `Internal server error: ${error.message}` },
        id: null,
      });
    }
  }
});

export default router;
