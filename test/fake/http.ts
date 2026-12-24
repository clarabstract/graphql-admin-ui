import { createServer, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface LoggedRequest {
  readonly method: string;
  /** As sent, query string included. */
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
  /** Milliseconds since the epoch, when the request arrived. */
  readonly time: number;
}

export interface Listening {
  /** Such as `http://127.0.0.1:52011`, or the address given in its place. */
  readonly origin: string;
  readonly port: number;
  close(): Promise<void>;
}

export type Handler = (req: IncomingMessage, res: ServerResponse, logged: LoggedRequest) => Promise<void>;

/**
 * An HTTP server on 127.0.0.1 that logs every request before handling it.
 * `reachedAt` is the origin browsers use when something forwards to it.
 */
export async function listen(port: number, log: LoggedRequest[], handler: Handler, reachedAt?: string): Promise<Listening> {
  const server = createServer((req, res) => {
    const time = Date.now();
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('error', () => {});
    res.on('error', () => {});
    req.on('end', () => {
      const logged: LoggedRequest = {
        method: req.method ?? '',
        path: req.url ?? '',
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
        time,
      };
      log.push(logged);
      handler(req, res, logged).catch((error: unknown) => {
        console.error('fake server failed', error);
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  const actual = (server.address() as AddressInfo).port;
  return {
    origin: reachedAt ?? `http://127.0.0.1:${actual}`,
    port: actual,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

/** Sends the start of an answer and cuts the connection, so that no client takes it as never sent and retries. */
export function breakConnection(res: ServerResponse): void {
  if (res.destroyed) return;
  res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': '1000', Connection: 'close' });
  res.write('{', () => res.socket?.destroy());
}
