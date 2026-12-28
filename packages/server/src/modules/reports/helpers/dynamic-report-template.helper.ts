import type { Injector } from 'graphql-modules';
import { errorSimplifier } from '../../../shared/errors.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import {
  isLegacyTemplate,
  migrateLegacyTemplate,
  parseTemplate,
  type DynamicReportNodeType,
} from './dynamic-report.helper.js';

/** The nodes of a saved template. One in the legacy format is migrated on the way, not saved. */
export async function templateNodes(
  injector: Injector,
  report: { name: string; template: string },
): Promise<DynamicReportNodeType[]> {
  try {
    return parseTemplate(report.template);
  } catch (error) {
    // Legacy template: attempt in-place migration before returning
    try {
      const raw: unknown[] = JSON.parse(report.template);
      if (isLegacyTemplate(raw)) {
        const entityBySortCode = await injector
          .get(FinancialEntitiesProvider)
          .getEntityBySortCodeMap();
        return migrateLegacyTemplate(
          raw as Parameters<typeof migrateLegacyTemplate>[0],
          entityBySortCode,
        );
      }
    } catch {
      // fall through to the original error
    }
    throw errorSimplifier(`Failed to parse template for report ${report.name}`, error);
  }
}
