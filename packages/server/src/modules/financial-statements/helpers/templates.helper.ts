import type { Injector } from 'graphql-modules';
import {
  readTemplateSlots,
  type TemplateSlots,
} from '../../annual-audit/helpers/template-slots.helper.js';
import { AnnualAuditProvider } from '../../annual-audit/providers/annual-audit.provider.js';
import { templateNodes } from '../../reports/helpers/dynamic-report-template.helper.js';
import { DynamicReportProvider } from '../../reports/providers/dynamic-report.provider.js';
import type { StatementTemplates } from './link-rows.helper.js';
import { STATEMENT_KEYS, type StatementsSettings } from './settings.helper.js';

/** The annual audit steps that hold a year's templates: the final ones, then the working ones. */
const TEMPLATE_STEPS = ['9', '5'] as const;

function evidenceSlots(evidence: string | null | undefined): TemplateSlots {
  if (!evidence) {
    return readTemplateSlots(null);
  }
  try {
    return readTemplateSlots(JSON.parse(evidence));
  } catch {
    return readTemplateSlots(null);
  }
}

/**
 * The dynamic report template each statement of a year is built from: the one the settings name,
 * else the year's final template (annual audit step 9), else its working one (step 5). Each
 * statement is decided on its own; null when none of the three names one.
 */
export function statementTemplateNames(
  chosen: StatementsSettings['templates'] | null | undefined,
  steps: readonly { stepId: string; evidence?: string | null }[],
): TemplateSlots {
  const names: TemplateSlots = {
    balanceSheet: chosen?.balanceSheet ?? null,
    profitAndLoss: chosen?.profitAndLoss ?? null,
  };
  for (const stepId of TEMPLATE_STEPS) {
    const slots = evidenceSlots(steps.find(step => step.stepId === stepId)?.evidence);
    for (const statement of STATEMENT_KEYS) {
      names[statement] ??= slots[statement];
    }
  }
  return names;
}

/** {@link statementTemplateNames} for a business and year, from its saved annual audit steps. */
export async function loadStatementTemplateNames(
  injector: Injector,
  ownerId: string,
  year: number,
  chosen?: StatementsSettings['templates'] | null,
): Promise<TemplateSlots> {
  const steps = await injector.get(AnnualAuditProvider).getStepStatuses(ownerId, year);
  return statementTemplateNames(chosen, steps);
}

/**
 * The nodes of the named templates of a business. A statement whose template is not chosen, or no
 * longer exists, is left out.
 */
export async function loadStatementTemplates(
  injector: Injector,
  ownerId: string,
  names: TemplateSlots,
): Promise<StatementTemplates> {
  const provider = injector.get(DynamicReportProvider);
  const templates: StatementTemplates = {};
  for (const statement of STATEMENT_KEYS) {
    const name = names[statement];
    if (!name) {
      continue;
    }
    if (statement === 'profitAndLoss' && name === names.balanceSheet) {
      templates.profitAndLoss = templates.balanceSheet;
      continue;
    }
    const report = await provider.getTemplate({ name, ownerId });
    if (report) {
      templates[statement] = await templateNodes(injector, report);
    }
  }
  return templates;
}
