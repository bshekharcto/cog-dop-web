import { Page, Request, WebSocket } from '@playwright/test';

export interface CapturedRequest {
  method: string;
  url: string;
  host: string;
  resourceType: string;
  context?: string;
}

export interface CapturedWebSocket {
  url: string;
  host: string;
  context?: string;
}

export interface NetworkEvidence {
  backendApiRequests: CapturedRequest[];
  bosonWebSockets: CapturedWebSocket[];
  devServerWebSockets: CapturedWebSocket[];
  thirdPartyRequests: CapturedRequest[];
  thirdPartyHosts: Record<string, number>;
  localAppRequestCount: number;
  consoleErrors: string[];
  pageErrors: string[];
}

export class NetworkGuard {
  private currentContext = 'init';
  private backendApiRequests: CapturedRequest[] = [];
  private bosonWebSockets: CapturedWebSocket[] = [];
  private devServerWebSockets: CapturedWebSocket[] = [];
  private thirdPartyRequests: CapturedRequest[] = [];
  private localAppRequestCount = 0;
  private consoleErrors: string[] = [];
  private pageErrors: string[] = [];

  constructor(private readonly page: Page) {
    this.page.on('request', (req: Request) => this.onRequest(req));
    this.page.on('websocket', (ws: WebSocket) => this.onWebSocket(ws));
    this.page.on('console', msg => {
      if (msg.type() === 'error') {
        this.consoleErrors.push(`[${this.currentContext}] ${msg.text()}`);
      }
    });
    this.page.on('pageerror', err => {
      this.pageErrors.push(`[${this.currentContext}] ${err.message}`);
    });
  }

  setContext(ctx: string): void {
    this.currentContext = ctx;
  }

  reset(): void {
    this.backendApiRequests = [];
    this.bosonWebSockets = [];
    this.devServerWebSockets = [];
    this.thirdPartyRequests = [];
    this.localAppRequestCount = 0;
    this.consoleErrors = [];
    this.pageErrors = [];
  }

  private onRequest(req: Request): void {
    const rawUrl = req.url();
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return;
    }

    if (parsed.protocol === 'data:' || parsed.protocol === 'blob:') {
      return;
    }

    const host = parsed.host;
    const isFrontendOrigin = parsed.hostname === 'localhost' && parsed.port === '4300';
    const isApiTarget =
      (parsed.hostname === 'localhost' && parsed.port === '8080') ||
      parsed.hostname === 'api.cognecto.com' ||
      parsed.pathname.startsWith('/api/');

    if (isApiTarget) {
      this.backendApiRequests.push({
        method: req.method(),
        url: rawUrl,
        host,
        resourceType: req.resourceType(),
        context: this.currentContext,
      });
      return;
    }

    if (isFrontendOrigin) {
      this.localAppRequestCount += 1;
      return;
    }

    this.thirdPartyRequests.push({
      method: req.method(),
      url: rawUrl,
      host,
      resourceType: req.resourceType(),
      context: this.currentContext,
    });
  }

  private onWebSocket(ws: WebSocket): void {
    const rawUrl = ws.url();
    let host = rawUrl;
    let isDevServer = false;
    try {
      const parsed = new URL(rawUrl);
      host = parsed.host;
      isDevServer = (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') && parsed.port === '4300';
    } catch {
      // keep rawUrl
    }

    if (isDevServer) {
      this.devServerWebSockets.push({ url: rawUrl, host, context: this.currentContext });
    } else {
      this.bosonWebSockets.push({ url: rawUrl, host, context: this.currentContext });
    }
  }

  snapshot(): NetworkEvidence {
    const thirdPartyHosts: Record<string, number> = {};
    for (const r of this.thirdPartyRequests) {
      thirdPartyHosts[r.host] = (thirdPartyHosts[r.host] ?? 0) + 1;
    }
    return {
      backendApiRequests: [...this.backendApiRequests],
      bosonWebSockets: [...this.bosonWebSockets],
      devServerWebSockets: [...this.devServerWebSockets],
      thirdPartyRequests: [...this.thirdPartyRequests],
      thirdPartyHosts,
      localAppRequestCount: this.localAppRequestCount,
      consoleErrors: [...this.consoleErrors],
      pageErrors: [...this.pageErrors],
    };
  }
}
