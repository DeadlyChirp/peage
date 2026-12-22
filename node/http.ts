import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const MAX_BODY = 256_000;

/** Serves a `Request => Response` function with node:http, so the gateway stays the same code as in the Worker. */
export async function listen(handle: (request: Request) => Promise<Response>, port: number, host: string): Promise<{ server: Server; port: number }> {
  const server = createServer(async (incoming, outgoing) => {
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of incoming as AsyncIterable<Buffer>) {
        size += chunk.length;
        if (size > MAX_BODY) {
          outgoing.writeHead(413, { connection: 'close' }).end();
          return;
        }
        chunks.push(chunk);
      }
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headersDistinct)) for (const v of value ?? []) headers.append(name, v);
      const method = incoming.method ?? 'GET';
      const response = await handle(new Request(new URL(incoming.url ?? '/', 'http://localhost'), {
        method, headers, ...(method === 'GET' || method === 'HEAD' ? {} : { body: Buffer.concat(chunks) }),
      }));
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      console.error(error);
      if (!outgoing.headersSent) outgoing.writeHead(500);
      outgoing.end();
    }
  });
  await new Promise<void>((ready) => { server.listen(port, host, ready); });
  return { server, port: (server.address() as AddressInfo).port };
}
