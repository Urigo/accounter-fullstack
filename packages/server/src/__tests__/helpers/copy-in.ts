import { once } from 'node:events';
import { Query, type PoolClient } from 'pg';

/** What `pg` calls when Postgres is ready for the data of a `COPY … FROM STDIN`. */
type CopyConnection = { sendCopyFromChunk(chunk: Buffer): void; endCopyFrom(): void };

class CopyInQuery extends Query {
  constructor(
    text: string,
    private readonly data: Buffer,
  ) {
    super(text);
  }

  handleCopyInResponse(connection: CopyConnection): void {
    connection.sendCopyFromChunk(this.data);
    connection.endCopyFrom();
  }
}

/** Runs a `COPY … FROM STDIN` with this data. */
export async function copyIn(client: PoolClient, text: string, data: Uint8Array): Promise<void> {
  await once(client.query(new CopyInQuery(text, Buffer.from(data))), 'end');
}
