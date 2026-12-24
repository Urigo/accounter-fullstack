import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteSavedReportViewParams,
  IDeleteSavedReportViewQuery,
  IGetSavedReportViewsParams,
  IGetSavedReportViewsQuery,
  IUpsertSavedReportViewParams,
  IUpsertSavedReportViewQuery,
} from '../types.js';

const getSavedReportViews = sql<IGetSavedReportViewsQuery>`
  SELECT *
  FROM accounter_schema.saved_report_views
  WHERE owner_id = $ownerId! AND user_id = $userId! AND report = $report!
  ORDER BY lower(name), id;`;

const upsertSavedReportView = sql<IUpsertSavedReportViewQuery>`
  INSERT INTO accounter_schema.saved_report_views (owner_id, user_id, report, name, settings)
  VALUES ($ownerId!, $userId!, $report!, $name!, $settings!)
  ON CONFLICT (owner_id, user_id, report, lower(name)) DO UPDATE
    SET name = EXCLUDED.name,
        settings = EXCLUDED.settings,
        updated_at = now()
  RETURNING *;`;

// The user is part of the WHERE, so another user's view and a missing one look the same: no row.
const deleteSavedReportView = sql<IDeleteSavedReportViewQuery>`
  DELETE FROM accounter_schema.saved_report_views
  WHERE id = $id! AND owner_id = $ownerId! AND user_id = $userId!
  RETURNING id;`;

/** The named sets of filters each user keeps for a report. Every query names the user. */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class SavedReportViewsProvider {
  constructor(private db: TenantAwareDBClient) {}

  public getViews(params: IGetSavedReportViewsParams) {
    return getSavedReportViews.run(params, this.db);
  }

  /** Saves a view, in place of the user's view of the same name when there is one. */
  public async saveView(params: IUpsertSavedReportViewParams) {
    const [view] = await upsertSavedReportView.run(params, this.db);
    if (!view) {
      throw new Error('Saving a report view returned no row');
    }
    return view;
  }

  /** Whether there was such a view of this user to delete. */
  public async deleteView(params: IDeleteSavedReportViewParams): Promise<boolean> {
    const deleted = await deleteSavedReportView.run(params, this.db);
    return deleted.length > 0;
  }
}
