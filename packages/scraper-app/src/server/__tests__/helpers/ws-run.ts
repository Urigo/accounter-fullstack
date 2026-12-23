import '@fastify/websocket'; // type augmentation for app.injectWS
import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import type { ClientMessage, ServerMessage } from '../../../shared/ws-protocol.js';
import { getServerToken } from '../../access-control.js';

/** A run in progress: what it sent so far, a way to wait for a message, and a way to answer. */
export async function startRun(app: FastifyInstance, sourceIds: string[]) {
  const messages: ServerMessage[] = [];
  // Messages up to here were already handed to a `next` call.
  let cursor = 0;
  let wake = () => {};
  const socket = await app.injectWS('/ws', { headers: { host: 'localhost:4001' } }, {
    onInit: (ws: WebSocket) =>
      ws.on('message', data => {
        messages.push(JSON.parse(data.toString()) as ServerMessage);
        wake();
      }),
  });
  socket.send(JSON.stringify({ type: 'auth', token: getServerToken() }));
  const send = (msg: ClientMessage) => socket.send(JSON.stringify(msg));
  /** The first message of that type after the last one `next` returned, waiting if need be. */
  const next = async <T extends ServerMessage['type']>(
    type: T,
  ): Promise<Extract<ServerMessage, { type: T }>> => {
    const deadline = Date.now() + 4000;
    for (;;) {
      const index = messages.findIndex((m, i) => i >= cursor && m.type === type);
      if (index !== -1) {
        cursor = index + 1;
        return messages[index] as Extract<ServerMessage, { type: T }>;
      }
      if (Date.now() > deadline) {
        throw new Error(`no ${type}; got ${messages.map(m => m.type).join(', ')}`);
      }
      await new Promise<void>(resolve => {
        wake = resolve;
        setTimeout(resolve, 50);
      });
    }
  };
  send({ type: 'run-start', sourceIds });
  return { messages, send, next, close: () => socket.close() };
}
