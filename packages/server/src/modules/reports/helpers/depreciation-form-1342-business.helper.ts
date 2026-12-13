import type { Injector } from 'graphql-modules';
import { loadCompanyIdentity } from './company-identity.helper.js';
import {
  buildForm1342,
  type Form1342,
  type Form1342BusinessInput,
} from './depreciation-form-1342.helper.js';
import type { RoundedDepreciationReportData } from './depreciation-report-data.helper.js';

/**
 * The details form 1342 shows about the report's business: its name and Hebrew name, government ID,
 * and, from its admin settings, the assessing office and the tax representative.
 *
 * Pass the report's `ownerId` (the verified admin context owner), never the filter's
 * `financialEntityId`: the report keeps only the owner's assets (filtered by `owner_id`, on top of
 * row-level security), so the header must name the owner, and a filter naming another business
 * must not put that business's name and file number over the owner's assets. A business that is
 * not an admin business still gets a form, without those settings.
 */
async function loadForm1342Business(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<Form1342BusinessInput> {
  // the books alone: form 1342 does not apply the year's 1214 profile overrides
  const identity = await loadCompanyIdentity(injector, ownerId, year, {
    requireBusiness: true,
    apply1214Profile: false,
  });
  return {
    name: identity.name ?? '',
    hebrewName: identity.hebrewName,
    governmentId: identity.fileNumber,
    taxAssessingOffice: identity.assessingOffice,
    taxRepresentativeName: identity.taxRepresentativeName,
    taxRepresentativeLicense: identity.taxRepresentativeLicense,
  };
}

/**
 * The form 1342 of a rounded depreciation report (see `roundDepreciationReport`): loads the report
 * owner's business details and builds the form. The only way the server builds the form, so the
 * `form1342` field and the XLSX export cannot drift apart.
 *
 * Pass the operation's `context.injector`: the providers it reads are operation-scoped.
 */
export async function buildForm1342ForReport(
  injector: Injector,
  report: RoundedDepreciationReportData,
  generatedAt: Date,
): Promise<Form1342> {
  return buildForm1342(
    report,
    await loadForm1342Business(injector, report.ownerId, report.year),
    generatedAt,
  );
}
