import { Router, Request, Response } from 'express';
import { mcpAuthRouter } from '@modelcontextprotocol/sdk/server/auth/router.js';
import { AccessDeniedError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import {
  EVO_MCP_SCOPE,
  EvoMcpOAuthProvider,
  evoMcpOAuthProvider,
  getMcpOAuthUrls,
} from '../services/mcpOAuth.js';
import { getOwnerPasscode } from '../services/ownerCredentials.js';

const consentAttempts = new Map<string, { count: number; resetAt: number }>();
const CONSENT_ATTEMPT_LIMIT = 8;
const CONSENT_WINDOW_MS = 15 * 60 * 1000;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] || character);
}

function isGoogleOAuthRelay(redirectTarget: string): boolean {
  const hostname = new URL(redirectTarget).hostname.toLowerCase();
  return hostname === 'googleusercontent.com' || hostname.endsWith('.googleusercontent.com');
}

function sendAuthorizationResponse(res: Response, redirectTarget: string) {
  res.setHeader('Cache-Control', 'no-store');
  if (!isGoogleOAuthRelay(redirectTarget)) return res.redirect(302, redirectTarget);

  // A form POST's 302 redirect chain remains subject to form-action CSP in browsers.
  // Google's OAuth relay performs another redirect, which can be blocked there.
  // A top-level meta refresh starts a fresh navigation and lets Gemini receive the code.
  const safeTarget = escapeHtml(redirectTarget);
  res.setHeader('Content-Security-Policy', "default-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  return res.status(200).type('html').send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="refresh" content="0;url=${safeTarget}">
  <title>Returning to Gemini</title>
</head>
<body>
  <p>Returning to Gemini…</p>
  <p><a href="${safeTarget}">Continue to Gemini</a></p>
</body>
</html>`);
}

function consentPage(flow: string, clientName: string, backendOrigin: string, errorMessage = ''): string {
  const safeFlow = escapeHtml(flow);
  const safeClientName = escapeHtml(clientName);
  const safeError = errorMessage ? `<p class="error">${escapeHtml(errorMessage)}</p>` : '';
  const safeBackendOrigin = escapeHtml(backendOrigin);
  // Detect known client types for a friendly label
  const clientLabel = safeClientName.toLowerCase().includes('claude') ? 'Claude' :
                      safeClientName.toLowerCase().includes('gemini') ? 'Gemini' : safeClientName;
  // The consent endpoint on the backend — absolute URL to bypass any form-action CSP
  // restrictions when Claude.ai or Gemini proxies/renders this page on their own origin.
  const consentEndpoint = `${safeBackendOrigin}/oauth/consent`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Connect EVO</title>
  <style>
    :root { color-scheme: light; font-family: Inter, Segoe UI, sans-serif; background: #f5f7fb; color: #18212f; }
    body { min-height: 100vh; margin: 0; display: grid; place-items: center; }
    main { width: min(420px, calc(100% - 40px)); padding: 32px; box-sizing: border-box; border: 1px solid #e2e8f0; border-radius: 18px; background: white; box-shadow: 0 18px 55px #18212f12; }
    .brand { color: #276749; font-weight: 800; letter-spacing: .12em; font-size: 13px; }
    h1 { margin: 12px 0 8px; font-size: 25px; }
    p { color: #596579; line-height: 1.55; }
    label { display: block; margin: 24px 0 8px; font-size: 14px; font-weight: 650; }
    input[type=password] { width: 100%; box-sizing: border-box; padding: 12px 14px; border: 1px solid #cbd5e1; border-radius: 10px; font: inherit; }
    input[type=password]:focus { outline: 2px solid #276749; border-color: #276749; }
    .btn { width: 100%; margin-top: 16px; border: 0; border-radius: 10px; padding: 12px 16px; background: #276749; color: white; font: inherit; font-weight: 700; cursor: pointer; }
    .btn:hover { background: #1d4f37; }
    .btn:disabled { opacity: 0.6; cursor: not-allowed; }
    .btn-deny { margin-top: 9px; border: 1px solid #cbd5e1; background: white; color: #334155; }
    .error { color: #b42318; background: #fef2f2; padding: 10px 12px; border-radius: 8px; margin-top: 12px; }
    .scope { margin: 18px 0; padding: 12px; border-radius: 10px; background: #f5f7fb; font-size: 14px; }
    .client-badge { display: inline-block; background: #e8f1eb; color: #276749; border-radius: 6px; padding: 2px 8px; font-size: 13px; font-weight: 600; }
    #status { display: none; }
  </style>
</head>
<body>
  <main>
    <div class="brand">EVO Personal AI OS</div>
    <h1>Authorize AI Access</h1>
    <p><span class="client-badge">${clientLabel}</span> is requesting access to use EVO tools on your behalf.</p>
    <div class="scope">✓ Read and write your goals, tasks, habits, finance, and memories through EVO tools.</div>
    <div id="error-box">${safeError}</div>
    <label for="passcode">EVO owner passcode</label>
    <input id="passcode" type="password" autocomplete="current-password" placeholder="Enter your EVO passcode">
    <button class="btn" id="btn-allow">Allow access</button>
    <button class="btn btn-deny" id="btn-deny">Cancel</button>
    <p id="status"></p>
  </main>
  <script>
    // Use fetch() + top-level navigation instead of a form POST to avoid
    // form-action CSP blocking the 302 OAuth callback redirect in browsers.
    const ENDPOINT = ${JSON.stringify(consentEndpoint)};
    const FLOW     = ${JSON.stringify(safeFlow)};

    async function submit(decision) {
      const passcode = document.getElementById('passcode').value;
      const btnAllow = document.getElementById('btn-allow');
      const btnDeny = document.getElementById('btn-deny');
      const errBox = document.getElementById('error-box');
      const status = document.getElementById('status');

      btnAllow.disabled = true;
      btnDeny.disabled = true;
      if (decision === 'allow') btnAllow.textContent = 'Processing…';
      errBox.innerHTML = '';
      status.style.display = 'block';
      status.textContent = 'Verifying…';

      try {
        const res = await fetch(ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'X-Consent-Fetch': '1',
          },
          body: new URLSearchParams({ flow: FLOW, passcode, decision }),
        });

        const data = await res.json().catch(() => null);
        if (res.ok && data && data.redirectTo) {
          window.top.location.href = data.redirectTo;
          return;
        }

        const errMsg = (data && data.error) ? data.error : 'Incorrect passcode or expired request.';
        const p = document.createElement('p');
        p.className = 'error';
        p.textContent = errMsg;
        errBox.appendChild(p);
      } catch (err) {
        const p = document.createElement('p');
        p.className = 'error';
        p.textContent = 'Network error — check your connection and try again.';
        errBox.appendChild(p);
      } finally {
        btnAllow.disabled = false;
        btnDeny.disabled = false;
        btnAllow.textContent = 'Allow access';
        status.style.display = 'none';
      }
    }

    document.getElementById('btn-allow').addEventListener('click', () => submit('allow'));
    document.getElementById('btn-deny').addEventListener('click', () => submit('deny'));
    document.getElementById('passcode').addEventListener('keydown', e => {
      if (e.key === 'Enter') submit('allow');
    });
  </script>
</body>
</html>`;
}

export function createEvoMcpOAuthRouter(
  provider: EvoMcpOAuthProvider = evoMcpOAuthProvider,
  resourceUrl = getMcpOAuthUrls().resource,
  issuerUrl = getMcpOAuthUrls().issuer
) {
  const router = Router();

  const getBackendOrigin = (req: Request): string => {
    const proto = ((req.headers['x-forwarded-proto'] as string) || req.protocol || 'https').split(',')[0].trim();
    const host = ((req.headers['x-forwarded-host'] as string) || req.headers.host || '').split(',')[0].trim();
    return host ? `${proto}://${host}` : issuerUrl.origin;
  };

  router.get('/oauth/consent', async (req: Request, res: Response) => {
    const flow = typeof req.query.flow === 'string' ? req.query.flow : '';
    if (!provider.readConsentFlow(flow)) {
      return res.status(400).send('This EVO authorization request is invalid or expired. Start the connection again.');
    }
    res.setHeader('Cache-Control', 'no-store');
    const selfOrigin = getBackendOrigin(req);
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self' ${selfOrigin}; base-uri 'none'; frame-ancestors 'none'`
    );
    const clientName = await provider.getConsentClientName(flow);
    if (!getOwnerPasscode()) {
      return res.status(503).type('html').send(consentPage(flow, clientName, selfOrigin, 'EVO is missing EVO_MASTER_PASSCODE on the backend. Set it in the server environment, then restart the backend.'));
    }
    res.type('html').send(consentPage(flow, clientName, selfOrigin));
  });

  router.post('/oauth/consent', async (req: Request, res: Response) => {
    const flow = typeof req.body?.flow === 'string' ? req.body.flow : '';
    const isFetch = req.headers['x-consent-fetch'] === '1';
    const selfOrigin = getBackendOrigin(req);
    res.setHeader('Cache-Control', 'no-store');

    const sendError = (status: number, message: string, clientName = 'MCP client') => {
      if (isFetch) return res.status(status).json({ error: message });
      return res.status(status).type('html').send(consentPage(flow, clientName, selfOrigin, message));
    };

    const sendRedirect = (redirectTarget: string) => {
      if (isFetch) return res.status(200).json({ redirectTo: redirectTarget });
      return sendAuthorizationResponse(res, redirectTarget);
    };

    const consent = provider.readConsentFlow(flow);
    if (!consent) {
      if (isFetch) return res.status(400).json({ error: 'This EVO authorization request is invalid or expired. Start the connection again.' });
      return res.status(400).send('This EVO authorization request is invalid or expired. Start the connection again.');
    }
    const clientName = await provider.getConsentClientName(flow);
    if (!getOwnerPasscode()) {
      return sendError(503, 'EVO is missing EVO_MASTER_PASSCODE on the backend. Set it in the server environment, then restart the backend.', clientName);
    }

    try {
      if (req.body?.decision === 'deny') {
        return sendRedirect(provider.denyOwnerAuthorization(flow));
      }
      if (req.body?.decision !== 'allow') {
        return sendError(400, 'Choose whether to allow the connection.', clientName);
      }
      const now = Date.now();
      for (const [ip, attempt] of consentAttempts) {
        if (attempt.resetAt <= now) consentAttempts.delete(ip);
      }
      const ip = req.ip || req.socket.remoteAddress || 'unknown';
      const current = consentAttempts.get(ip);
      if (current && current.count >= CONSENT_ATTEMPT_LIMIT && current.resetAt > now) {
        res.setHeader('Retry-After', String(Math.ceil((current.resetAt - now) / 1000)));
        return sendError(429, 'Too many passcode attempts. Please wait before trying again.', clientName);
      }
      consentAttempts.set(ip, current && current.resetAt > now
        ? { ...current, count: current.count + 1 }
        : { count: 1, resetAt: now + CONSENT_WINDOW_MS });
      const authorization = await provider.authorizeOwner(flow, req.body?.passcode);
      consentAttempts.delete(ip);
      return sendRedirect(authorization);
    } catch (error) {
      if (error instanceof AccessDeniedError) {
        return sendError(401, 'That passcode was not accepted. Please try again.', clientName);
      }
      console.error('EVO MCP OAuth authorization failed:', error);
      return sendError(503, 'EVO could not complete the connection. Check that the backend database is available, then try again.', clientName);
    }
  });

  router.use(mcpAuthRouter({
    provider,
    issuerUrl,
    baseUrl: issuerUrl,
    resourceServerUrl: resourceUrl,
    scopesSupported: [EVO_MCP_SCOPE, 'offline_access'],
    resourceName: 'EVO Personal Workspace',
  }));

  return router;
}
