/**
 * Writes example PDFs and files from synthetic data to `examples-out/` (git-ignored):
 * `yarn workspace @accounter/israeli-payroll-forms examples`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  encodeReportFile,
  generateBituachLeumiMonthlyFile,
  generateForm126File,
  generatePensionDepositFile,
  pensionDepositFileName,
  renderForm101,
  renderForm102,
  renderForm106,
  renderForm126Summary,
  renderPayslip,
} from '../src/index.js';
import {
  exampleBituachLeumiMonthly,
  exampleForm101,
  exampleForm102,
  exampleForm106,
  exampleForm126,
  examplePayslip,
  examplePensionDeposits,
} from './example-data.js';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'examples-out');
mkdirSync(out, { recursive: true });

const files: [string, Uint8Array | string][] = [
  ['form-101.pdf', await renderForm101(exampleForm101)],
  ['form-106.pdf', await renderForm106(exampleForm106)],
  ['form-102.pdf', await renderForm102(exampleForm102)],
  ['payslip.pdf', await renderPayslip(examplePayslip)],
  ['form-126-summary.pdf', await renderForm126Summary(exampleForm126)],
  ['form-126.txt', encodeReportFile(generateForm126File(exampleForm126), 'windows-1255')],
  [
    pensionDepositFileName(examplePensionDeposits),
    generatePensionDepositFile(examplePensionDeposits),
  ],
  ['bituach-leumi-monthly.csv', generateBituachLeumiMonthlyFile(exampleBituachLeumiMonthly)],
];
for (const [name, content] of files) {
  writeFileSync(join(out, name), content);
  console.log(join(out, name));
}
