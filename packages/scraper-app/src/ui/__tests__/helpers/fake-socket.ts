import { act } from '@testing-library/react';
import { vi } from 'vitest';
import type { ClientMessage, ServerMessage } from '../../../shared/ws-protocol.js';

/** Stands in for the socket a run is followed on: what the page sent, and what it is told. */
export function fakeSocket() {
  const sent: ClientMessage[] = [];
  const sockets: FakeSocket[] = [];

  class FakeSocket {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSING = 2;
    static readonly CLOSED = 3;
    readyState = FakeSocket.OPEN;
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;

    constructor() {
      sockets.push(this);
    }

    send(data: string) {
      sent.push(JSON.parse(data) as ClientMessage);
    }

    close() {}
  }
  vi.stubGlobal('WebSocket', FakeSocket);

  return {
    sent,
    /** The server's messages, one after another. */
    push(...messages: ServerMessage[]) {
      for (const message of messages) {
        act(() => sockets.at(-1)!.onmessage?.({ data: JSON.stringify(message) }));
      }
    },
    /** The app was closed, or the connection to it broke. */
    lose() {
      act(() => sockets.at(-1)!.onclose?.());
    },
  };
}
