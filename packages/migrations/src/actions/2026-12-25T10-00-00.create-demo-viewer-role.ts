import { type MigrationExecutor } from '../pg-migrator.js';

export default {
  name: '2026-12-25T10-00-00.create-demo-viewer-role.sql',
  run: ({ sql }) => sql`
    -- A read-only role. The server refuses every mutation from it and opens its transactions
    -- READ ONLY. It has no permissions of its own and the application never grants it:
    -- a membership with this role exists only where a seed or a test wrote it.
    INSERT INTO accounter_schema.roles (id, name, description) VALUES
      ('demo_viewer', 'Demo Viewer', 'Read-only access: reads what an accountant reads and cannot change anything')
     ON CONFLICT (id) DO NOTHING;
  `,
} satisfies MigrationExecutor;
