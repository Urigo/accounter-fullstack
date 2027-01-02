import { type DatabasePool } from 'slonik';
import migration_2024_01_29T13_15_23_initial from './actions/2024-01-29T13-15-23.initial.js';
import migration_2024_02_22T21_37_11_charge_year_of_relevance from './actions/2024-02-22T21-37-11.charge-year-of-relevance.js';
import migration_2024_02_26T11_01_45_centralize_financial_entities_shared_columns from './actions/2024-02-26T11-01-45.centralize-financial-entities-shared-columns.js';
import migration_2024_03_17T23_10_10_filter_distinct_transactions_currencies_on_charge from './actions/2024-03-17T23-10-10.filter-distinct-transactions-currencies-on-charge.js';
import migration_2024_03_18T17_29_15_convert_charges_year_to_years_of_relevance from './actions/2024-03-18T17-29-15.convert-charges-year-to-years-of-relevance.js';
import migration_2024_03_21T11_54_00_exempt_dealers_business_flag from './actions/2024-03-21T11-54-00.exempt-dealers-business-flag.js';
import migration_2024_03_21T15_33_43_transactions_extension_tables from './actions/2024-03-21T15-33-43.transactions-extension-tables.js';
import migration_2024_03_31T11_01_12_flight_class_type from './actions/2024-03-31T11-01-12.flight-class-type.js';
import migration_2024_04_01T17_36_20_extend_charges_business_array_with_ledger from './actions/2024-04-01T17-36-20.extend-charges-business-array-with-ledger.js';
import migration_2024_04_10T15_04_24_business_trips_attendees_dates from './actions/2024-04-10T15-04-24.business-trips-attendees-dates.js';
import migration_2024_05_15T10_23_55_creditcard_trigger_better_filtering from './actions/2024-05-15T10-23-55.creditcard-trigger-better-filtering.js';
import migration_2024_05_15T21_55_55_creditcard_trigger_better_filtering2 from './actions/2024-05-15T21-55-55.creditcard-trigger-better-filtering2.js';
import migration_2024_05_19T13_36_34_fix_updated_at_triggers from './actions/2024-05-19T13-36-34.fix-updated-at-triggers.js';
import migration_2024_05_21T19_06_42_refactor_financial_accounts from './actions/2024-05-21T19-06-42.refactor-financial-accounts.js';
import migration_2024_05_27T16_21_23_better_handle_credit_invoices from './actions/2024-05-27T16-21-23.better-handle-credit-invoices.js';
import migration_2024_05_28T15_33_03_add_currency_diff_flag_to_charges from './actions/2024-05-28T15-33-03.add-currency-diff-flag-to-charges.js';
import migration_2024_06_14T10_42_35_onboarding_new_user_adjustments from './actions/2024-06-14T10-42-35.onboarding-new-user-adjustments.js';
import migration_2024_06_19T17_41_45_drop_balance_cancellation_limitation from './actions/2024-06-19T17-41-45.drop-balance-cancellation-limitation.js';
import migration_2024_06_19T21_28_12_improve_credit_invoice_document_handling from './actions/2024-06-19T21-28-12.improve-credit-invoice-document-handling.js';
import migration_2024_06_26T09_03_58_ignore_zero_amount_isracard_transactions from './actions/2024-06-26T09-03-58.ignore-zero-amount-isracard-transactions.js';
import migration_2024_06_26T16_19_27_charge_type_column from './actions/2024-06-26T16-19-27.charge-type-column.js';
import migration_2024_06_26T16_19_27_transactions_debit_date_override from './actions/2024-06-26T16-19-27.transactions-debit-date-override.js';
import migration_2024_06_29T17_52_10_refactor_tags from './actions/2024-06-29T17-52-10.refactor-tags.js';
import migration_2024_07_02T15_31_30_extended_charges_include_ledger_dates from './actions/2024-07-02T15-31-30.extended-charges-include-ledger-dates.js';
import migration_2024_07_03T17_09_04_extended_charge_type_enum from './actions/2024-07-03T17-09-04.extended-charge-type-enum.js';
import migration_2024_07_08T17_37_01_authorities_misc_expenses from './actions/2024-07-08T17-37-01.authorities-misc-expenses.js';
import migration_2024_07_15T16_22_59_documents_table_reorder from './actions/2024-07-15T16-22-59.documents-table-reorder.js';
import migration_2024_07_18T13_43_02_enhance_charge_spreading from './actions/2024-07-18T13-43-02.enhance-charge-spreading.js';
import migration_2024_07_23T12_58_43_edit_charge_type_enum1 from './actions/2024-07-23T12-58-43.edit-charge-type-enum1.js';
import migration_2024_07_23T12_58_43_edit_charge_type_enum2 from './actions/2024-07-23T12-58-43.edit-charge-type-enum2.js';
import migration_2024_07_25T14_10_36_enhance_view_tables from './actions/2024-07-25T14-10-36.enhance-view-tables.js';
import migration_2024_07_25T22_38_12_charge_type_fixes from './actions/2024-07-25T22-38-12.charge-type-fixes.js';
import migration_2024_07_29T12_40_02_enhance_business_trip_employee_payments from './actions/2024-07-29T12-40-02.enhance-business-trip-employee-payments.js';
import migration_2024_08_01T09_01_35_transaction_view_debit_date_fix from './actions/2024-08-01T09-01-35.transaction-view-debit-date-fix.js';
import migration_2024_08_04T12_37_14_add_document_type_other from './actions/2024-08-04T12-37-14.add-document-type-other.js';
import migration_2024_08_06T08_47_51_business_trip_accountant_approval from './actions/2024-08-06T08-47-51.business-trip-accountant-approval.js';
import migration_2024_08_06T14_00_00_add_description_to_business_trip_other_transaction from './actions/2024-08-06T14-00-00.add-description-to-business-trip-other-transaction.js';
import migration_2024_08_06T15_00_00_enhance_business_trip_transactions_matching from './actions/2024-08-06T15-00-00.enhance-business-trip-transactions-matching.js';
import migration_2024_08_12T09_53_52_fix_business_trip_transactions_view from './actions/2024-08-12T09-53-52.fix-business-trip-transactions-view.js';
import migration_2024_08_12T17_21_10_optional_vat_flag from './actions/2024-08-12T17-21-10.optional-vat-flag.js';
import migration_2024_08_13T12_57_25_attendees_info_for_trip_accommodation_flights_expenses from './actions/2024-08-13T12-57-25.attendees-info-for-trip-accommodation-flights-expenses.js';
import migration_2024_08_19T18_05_19_enhance_accountant_approval from './actions/2024-08-19T18-05-19.enhance-accountant-approval.js';
import migration_2024_08_20T13_14_01_business_trip_transaction_match_amount_fix from './actions/2024-08-20T13-14-01.business-trip-transaction-match-amount-fix.js';
import migration_2024_08_25T12_46_25_add_owner_to_extended_transactions from './actions/2024-08-25T12-46-25.add-owner-to-extended-transactions.js';
import migration_2024_08_25T15_11_15_business_trip_tax_variables from './actions/2024-08-25T15-11-15.business-trip-tax-variables.js';
import migration_2024_08_27T14_53_58_update_misc_transactions_amount_type from './actions/2024-08-27T14-53-58.update-misc-transactions-amount-type.js';
import migration_2024_08_28T12_03_04_business_trip_car_rental_category from './actions/2024-08-28T12-03-04.business-trip-car-rental-category.js';
import migration_2024_08_28T16_07_43_deprecation from './actions/2024-08-28T16-07-43.deprecation.js';
import migration_2024_09_01T13_30_24_business_trip_transactions_view_fix from './actions/2024-09-01T13-30-24.business-trip-transactions-view-fix.js';
import migration_2024_09_04T15_37_43_corporate_taxes from './actions/2024-09-04T15-37-43.corporate-taxes.js';
import migration_2024_09_04T18_34_03_vat_report_date_override from './actions/2024-09-04T18-34-03.vat-report-date-override.js';
import migration_2024_09_05T15_51_41_depreciation from './actions/2024-09-05T15-51-41.depreciation.js';
import migration_2024_10_01T12_37_42_refactor_misc_expenses from './actions/2024-10-01T12-37-42.refactor-misc-expenses.js';
import migration_2024_10_10T15_56_41_recovery_reserve from './actions/2024-10-10T15-56-41.recovery-reserve.js';
import migration_2024_11_03T14_42_42_green_invoice_business_match from './actions/2024-11-03T14-42-42.green-invoice-business-match.js';
import migration_2024_11_11T09_54_23_financial_accounts_enum_type from './actions/2024-11-11T09-54-23.financial-accounts-enum-type.js';
import migration_2024_11_14T17_52_14_add_job_percentage_to_salaries from './actions/2024-11-14T17-52-14.add-job-percentage-to-salaries.js';
import migration_2024_11_145T12_15_43_origin_scraper_tables_adjustments from './actions/2024-11-145T12-15-43.origin-scraper-tables-adjustments.js';
import migration_2024_12_10T10_07_15_business_trips_cleanups from './actions/2024-12-10T10-07-15.business-trips-cleanups.js';
import migration_2024_12_12T12_15_43_visa_cal from './actions/2024-12-12T12-15-43.visa-cal.js';
import migration_2024_12_12T12_48_58_add_countries_table from './actions/2024-12-12T12-48-58.add-countries-table.js';
import migration_2024_12_12T19_03_37_enhance_business_trips_flights_path from './actions/2024-12-12T19-03-37.enhance-business-trips-flights-path.js';
import migration_2024_12_15T13_09_27_enhance_business_trips_transactions_view from './actions/2024-12-15T13-09-27.enhance-business-trips-transactions-view.js';
import migration_2024_12_16T09_31_25_amex_scraper_completion from './actions/2024-12-16T09-31-25.amex-scraper-completion.js';
import migration_2024_12_20T08_23_25_use_businesses_for_foreign_keys from './actions/2024-12-20T08-23-25.use-businesses-for-foreign-keys.js';
import migration_2024_12_26T12_15_43_bank_discount from './actions/2024-12-26T12-15-43.bank-discount.js';
import migration_2025_01_05T18_20_42_vat_table from './actions/2025-01-05T18-20-42.vat-table.js';
import migration_2025_01_07T18_54_54_poalim_foreign_event_details_column_update from './actions/2025-01-07T18-54-54.poalim-foreign-event-details-column-update.js';
import migration_2025_01_12T11_47_46_support_cad_currency from './actions/2025-01-12T11-47-46.support-cad-currency.js';
import migration_2025_01_14T18_59_26_add_user_context_table from './actions/2025-01-14T18-59-26.add-user-context-table.js';
import migration_2025_01_21T13_37_41_add_poalim_cad from './actions/2025-01-21T13-37-41.add-poalim-cad.js';
import migration_2025_01_21T21_50_26_add_max_creditcard_source from './actions/2025-01-21T21-50-26.add-max-creditcard-source.js';
import migration_2025_01_29T17_31_52_add_counter_account_to_extended_transaction from './actions/2025-01-29T17-31-52.add-counter-account-to-extended-transaction.js';
import migration_2025_01_30T11_50_54_max_transactions_trigger_fix from './actions/2025-01-30T11-50-54.max-transactions-trigger-fix.js';
import migration_2025_02_14T11_50_44_dynamic_report_templates_table from './actions/2025-02-12T11-50-44.dynamic-report-templates-table.js';
import migration_2025_02_13T14_40_22_update_poalim_column_length_restriction from './actions/2025-02-13T14-40-22.update-poalim-column-length-restriction.js';
import migration_2025_02_19T15_12_33_add_to_context_salary_excess_expenses from './actions/2025-02-19T15-12-33.add-to-context-salary-excess-expenses.js';
import migration_2025_02_26T19_27_56_add_to_context_ledger_lock from './actions/2025-02-26T19-27-56.add-to-context-ledger-lock.js';
import migration_2025_03_04T16_29_18_update_charges_view_add_no_doc_req_flag from './actions/2025-03-04T16-29-18.update-charges-view-add-no-doc-req-flag.js';
import migration_2025_03_10T16_21_31_charge_no_docs_flag from './actions/2025-03-10T16-21-31.charge-no-docs-flag.js';
import migration_2025_03_13T13_24_43_deel_data from './actions/2025-03-13T13-24-43.deel-data.js';
import migration_2025_03_19T12_05_43_deel_api_tables from './actions/2025-03-19T12-05-43.deel-api-tables.js';
import migration_2025_03_24T18_35_56_add_to_context_ledger_lock2 from './actions/2025-03-24T18-35-56.add-to-context-ledger-lock2.js';
import migration_2025_03_27T11_33_29_documents_allocation_numbers from './actions/2025-03-27T11-33-29.documents-allocation-numbers.js';
import migration_2025_03_30T18_56_00_add_salary_tns_property from './actions/2025-03-30T18-56-00.add-salary-tns-property.js';
import migration_2025_04_08T09_16_45_static_extend_transactions from './actions/2025-04-08T09-16-45.static-extend-transactions.js';
import migration_2025_04_08T14_28_54_drop_extended_transactions_view from './actions/2025-04-08T14-28-54.drop-extended-transactions-view.js';
import migration_2025_04_09T14_39_52_drop_extended_transactions_additions from './actions/2025-04-09T14-39-52.drop-extended-transactions-additions.js';
import migration_2025_04_10T15_44_07_tax_excluded_flag from './actions/2025-04-10T15-44-07.tax-excluded-flag.js';
import migration_2025_04_15T17_27_28_pcn874 from './actions/2025-04-15T17-27-28.pcn874.js';
import migration_2025_05_13T12_28_00_corporate_special_tax_rate from './actions/2025-05-13T12-28-00.corporate-special-tax-rate.js';
import migration_2025_05_18T13_02_20_override_documents_exchange_rate from './actions/2025-05-18T13-02-20.override-documents-exchange-rate.js';
import migration_2025_05_19T15_45_46_override_pcn874_record_type from './actions/2025-05-19T15-45-46.override-pcn874-record-type.js';
import migration_2025_05_22T12_13_40_shaam_6111_adjustments from './actions/2025-05-22T12-13-40.shaam-6111-adjustments.js';
import migration_2025_05_26T12_23_36_convert_irs_code_column_to_array from './actions/2025-05-26T12-23-36.convert-irs-code-column-to-array.js';
import migration_2025_05_26T12_23_36_convert_irs_code_column_to_array2 from './actions/2025-05-26T12-23-36.convert-irs-code-column-to-array2.js';
import migration_2025_06_08T12_23_53_poalim_foreign_less_strict from './actions/2025-06-08T12-23-53.poalim-foreign-less-strict.js';
import migration_2025_06_09T18_11_34_convert_irs_codes_array_column_to_single from './actions/2025-06-09T18-11-34.convert-irs-codes-array-column-to-single.js';
import migration_2025_06_10T10_45_37_convert_irs_codes_array_column_to_single2 from './actions/2025-06-10T10-45-37.convert-irs-codes-array-column-to-single2.js';
import migration_2025_06_26T20_52_26_migrate_from_multiple_tables_to_single_poalim_foreign_table from './actions/2025-06-26T20-52-26.migrate-from-multiple-tables-to-single-poalim-foreign-table.js';
import migration_2025_06_28T13_12_45_fix_poalim_swift_trigger_function from './actions/2025-06-28T13-12-45.fix-poalim-swift-trigger-function.js';
import migration_2025_06_29T12_27_18_support_jpy_currency from './actions/2025-06-29T12-27-18.support-jpy-currency.js';
import migration_2025_06_29T15_28_00_currency_fix from './actions/2025-06-29T15-28-00.currency-fix.js';
import migration_2025_06_30T16_20_19_deel_data_update from './actions/2025-06-30T16-20-19.deel-data-update.js';
import migration_2025_07_03T10_47_48_move_admin_businesses_info_to_designated_table from './actions/2025-07-03T10-47-48.move-admin-businesses-info-to-designated-table.js';
import migration_2025_07_07T10_30_32_support_aud_currency from './actions/2025-07-07T10-30-32.support-aud-currency.js';
import migration_2025_07_10T14_13_43_swift_table_extension from './actions/2025-07-10T14-13-43.swift-table-extension.js';
import migration_2025_07_14T14_35_02_swift_multiple_currencies_handle from './actions/2025-07-14T14-35-02.swift-multiple-currencies-handle.js';
import migration_2025_07_23T11_00_24_support_sek_currency from './actions/2025-07-23T11-00-24.support-sek-currency.js';
import migration_2025_07_24T11_27_13_enhance_charges_doc_dates_calc from './actions/2025-07-24T11-27-13.enhance-charges-doc-dates-calc.js';
import migration_2025_07_25T11_55_52_self_issued_documents_table from './actions/2025-07-25T11-55-52.self-issued-documents-table.js';
import migration_2025_07_30T19_01_04_jpy_rate_fix from './actions/2025-07-30T19-01-04.jpy-rate-fix.js';
import migration_2025_08_03T15_08_25_add_charge_open_docs_flag from './actions/2025-08-03T15-08-25.add-charge-open-docs-flag.js';
import migration_2025_08_11T11_45_42_clients_contracts_table from './actions/2025-08-11T11-45-42.clients-contracts-table.js';
import migration_2025_08_12T18_50_12_extend_isracard_table from './actions/2025-08-12T18-50-12.extend-isracard-table.js';
import migration_2025_08_13T20_05_23_foreign_securities_support from './actions/2025-08-13T20-05-23.foreign-securities-support.js';
import migration_2025_09_16T10_16_35_enhance_poalim_fees_recognition from './actions/2025-09-16T10-16-35.enhance-poalim-fees-recognition.js';
import migration_2025_09_17T19_45_12_swift_info_even_if_0_fee from './actions/2025-09-17T19-45-12.swift-info-even-if-0-fee.js';
import migration_2025_09_19T10_06_24_add_documents_hash from './actions/2025-09-19T10-06-24.add-documents-hash.js';
import migration_2025_10_09T15_50_45_deel_invoices_adjustments from './actions/2025-10-09T15-50-45.deel-invoices-adjustments.js';
import migration_2025_10_20T09_04_56_link_countries_table_with_business_country from './actions/2025-10-20T09-04-56.link-countries-table-with-business-country.js';
import migration_2025_10_21T12_45_26_add_financial_entity_activity_flag from './actions/2025-10-21T12-45-26.add-financial-entity-activity-flag.js';
import migration_2025_10_27T17_17_23_multiple_pos_per_contract_2 from './actions/2025-10-27T17-17-23.multiple-pos-per-contract-2.js';
import migration_2025_10_27T17_17_23_multiple_pos_per_contract from './actions/2025-10-27T17-17-23.multiple-pos-per-contract.js';
import migration_2025_10_27T18_11_45_add_operations_count_per_contract from './actions/2025-10-27T18-11-45.add-operations-count-per-contract.js';
import migration_2025_10_29T17_39_47_update_deel_invoices_amounts from './actions/2025-10-29T17-39-47.update-deel-invoices-amounts.js';
import migration_2025_10_29T17_59_09_refactor_admin_business from './actions/2025-10-29T17-59-09.refactor-admin-business.js';
import migration_2025_10_30T18_57_58_client_integrations from './actions/2025-10-30T18-57-58.client-integrations.js';
import migration_2025_11_09T10_03_45_financial_accounts_refactor_by_type from './actions/2025-11-09T10-03-45.financial-accounts-refactor-by-type.js';
import migration_2025_11_09T17_03_45_financial_accounts_name from './actions/2025-11-09T17-03-45.financial-accounts-name.js';
import migration_2025_11_12T18_21_06_bank_deposits_accounts from './actions/2025-11-12T18-21-06.bank-deposits-accounts.js';
import migration_2025_11_27T10_39_53_user_roles from './actions/2025-11-27T10-39-53.user-roles.js';
import migration_2025_11_27T18_45_21_deel_cleanup from './actions/2025-11-27T18-45-21.deel-cleanup.js';
import migration_2025_12_09T18_28_13_bank_account_iban from './actions/2025-12-09T18-28-13.bank-account-iban.js';
import migration_2025_12_21T17_04_14_enrich_document_with_description_remarks from './actions/2025-12-21T17-04-14.enrich-document-with-description-remarks.js';
import migration_2025_12_22T13_41_41_rename_documents_modified_column from './actions/2025-12-22T13-41-41.rename-documents-modified-column.js';
import migration_2025_12_22T13_49_25_enrich_business_with_city_zip from './actions/2025-12-22T13-49-25.enrich-business-with-city-zip.js';
import migration_2025_12_25T13_29_15_charge_bank_deposits_table from './actions/2025-12-25T13-29-15.charge-bank-deposits-table.js';
import migration_2026_01_13T12_00_49_add_property_vat_to_user_context from './actions/2026-01-13T12-00-49.add-property-vat-to-user-context.js';
import migration_2026_01_21T12_17_15_enrich_charges_types from './actions/2026-01-21T12-17-15.enrich-charges-types.js';
import migration_2026_01_21T18_29_15_enhance_poalim_fees_recognition_foreign_securities from './actions/2026-01-21T18-29-15.enhance-poalim-fees-recognition-foreign-securities.js';
import migration_2026_01_25T10_00_00_rename_users_to_legacy_business_users from './actions/2026-01-25T10-00-00.rename-users-to-legacy-business-users.js';
import migration_2026_01_25T11_00_00_create_core_user_tables from './actions/2026-01-25T11-00-00.create-core-user-tables.js';
import migration_2026_01_26T12_00_00_create_invitations_apikeys_tables from './actions/2026-01-26T12-00-00.create-invitations-apikeys-tables.js';
import migration_2026_02_04T15_16_41_swift_code_for_bank_accounts from './actions/2026-02-04T15-16-41.swift-code-for-bank-accounts.js';
import migration_2026_02_10T12_05_00_create_rls_helper_function from './actions/2026-02-10T12-05-00.create-rls-helper-function.js';
import migration_2026_02_10T12_10_00_enable_rls_charges_pilot from './actions/2026-02-10T12-10-00.enable-rls-charges-pilot.js';
import migration_2026_02_15T12_00_00_enrich_deel_invoice_with_receipt_legal_entity from './actions/2026-02-15T12-00-00.enrich-deel-invoice-with-receipt-legal-entity.js';
import migration_2026_02_16T11_00_00_enhance_poalim_fees_recognition_foreign_securities_fix from './actions/2026-02-16T11-00-00.enhance-poalim-fees-recognition-foreign-securities-fix.js';
import migration_2026_02_16T19_00_00_enrich_extended_charges_with_text_search from './actions/2026-02-16T19-00-00.enrich-extended-charges-with-text-search.js';
import migration_2026_02_18T10_00_00_add_owner_id_nullable from './actions/2026-02-18T10-00-00.add-owner-id-nullable.js';
import migration_2026_02_18T15_00_00_make_ledger_owner_non_nullable from './actions/2026-02-18T15-00-00.make-ledger-owner-non-nullable.js';
import migration_2026_02_18T16_00_00_owner_id_not_null from './actions/2026-02-18T16-00-00.owner-id-not-null.js';
import migration_2026_02_19T14_00_00_add_owner_id_indexes from './actions/2026-02-19T14-00-00.add-owner-id-indexes.js';
import migration_2026_02_19T17_00_00_update_scraper_triggers_according_to_rls_restrictions from './actions/2026-02-19T17-00-00.update-scraper-triggers-according-to-rls-restrictions.js';
import migration_2026_02_22T19_00_00_fix_overlapping_parallel_function_updates from './actions/2026-02-22T19-00-00.fix-overlapping-parallel-function-updates.js';
import migration_2026_03_09T10_00_00_hash_invitation_tokens from './actions/2026-03-09T10-00-00.hash-invitation-tokens.js';
import migration_2026_03_10T15_00_00_add_user_id_to_invitations from './actions/2026-03-10T15-00-00.add-user-id-to-invitations.js';
import migration_2026_03_16T18_00_00_create_gmail_listener_role from './actions/2026-03-16T18-00-00.create-gmail-listener-role.js';
import migration_2026_03_23T12_00_00_index_search_strings from './actions/2026-03-23T12-00-00.index-search-strings.js';
import migration_2026_04_13T10_00_00_add_business_dates_to_user_context from './actions/2026-04-13T10-00-00.add-business-dates-to-user-context.js';
import migration_2026_04_13T12_00_00_annual_audit_step_status from './actions/2026-04-13T12-00-00.annual-audit-step-status.js';
import migration_2026_04_13T13_00_00_dynamic_report_templates_lock from './actions/2026-04-13T13-00-00.dynamic-report-templates-lock.js';
import migration_2026_04_14T10_00_00_bank_deposits_table from './actions/2026-04-14T10-00-00.bank-deposits-table.js';
import migration_2026_04_29T12_00_00_add_scraper_ingestion_unique_constraints from './actions/2026-04-29T12-00-00.add-scraper-ingestion-unique-constraints.js';
import migration_2026_05_04T12_00_00_update_scraper_ingestion_unique_constraints from './actions/2026-05-04T12-00-00.update-scraper-ingestion-unique-constraints.js';
import migration_2026_05_06T14_00_00_update_scraper_ingestion_poalim_unique_constraints from './actions/2026-05-06T14-00-00.update-scraper-ingestion-poalim-unique-constraints.js';
import migration_2026_05_12T09_00_00_enable_rls_all_tables from './actions/2026-05-12T09-00-00.enable-rls-all-tables.js';
import migration_2026_05_12T12_00_00_drop_legacy_business_users from './actions/2026-05-12T12-00-00.drop-legacy-business-users.js';
import migration_2026_05_12T14_00_00_create_super_admins_table from './actions/2026-05-12T14-00-00.create-super-admins-table.js';
import migration_2026_05_12T16_30_00_rls_allow_bootstrap_null_owner from './actions/2026-05-12T16-30-00.rls-allow-bootstrap-null-owner.js';
import migration_2026_05_12T17_00_00_rls_fix_bootstrap_root_policy from './actions/2026-05-12T17-00-00.rls-fix-bootstrap-root-policy.js';
import migration_2026_05_12T17_30_00_rls_super_admins_read_only from './actions/2026-05-12T17-30-00.rls-super-admins-read-only.js';
import migration_2026_05_13T10_00_00_fix_invitations_unique_index from './actions/2026-05-13T10-00-00.fix-invitations-unique-index.js';
import migration_2026_05_13T12_00_00_add_provider_credentials_table from './actions/2026-05-13T12-00-00.add-provider-credentials-table.js';
import migration_2026_05_18T12_00_00_add_otsar_hahayal_tables from './actions/2026-05-18T12-00-00.add-otsar-hahayal-tables.js';
import migration_2026_05_24T10_00_00_support_uah_currency from './actions/2026-05-24T10-00-00.support-uah-currency.js';
import migration_2026_05_24T11_00_00_revert_uah_currency from './actions/2026-05-24T11-00-00.revert-uah-currency.js';
import migration_2026_05_24T12_00_00_add_otsar_hahayal_creditcard_transactions from './actions/2026-05-24T12-00-00.add-otsar-hahayal-creditcard-transactions.js';
import migration_2026_05_24T13_00_00_update_otsar_hahayal_handlers from './actions/2026-05-24T13-00-00.update-otsar-hahayal-handlers.js';
import migration_2026_05_25T10_00_00_rls_multi_business_scope from './actions/2026-05-25T10-00-00.rls-multi-business-scope.js';
import migration_2026_05_26T10_00_00_rls_delete_write_target from './actions/2026-05-26T10-00-00.rls-delete-write-target.js';
import migration_2026_05_27T10_00_00_sort_codes_composite_pk from './actions/2026-05-27T10-00-00.sort-codes-composite-pk.js';
import migration_2026_05_28T10_00_00_add_otsar_hahayal_to_user_context from './actions/2026-05-28T10-00-00.add-otsar-hahayal-to-user-context.js';
import migration_2026_06_02T10_00_00_otsar_hahayal_fee_flagging from './actions/2026-06-02T10-00-00.otsar-hahayal-fee-flagging.js';
import migration_2026_06_10T10_00_00_add_email_ingestion_alias_routing from './actions/2026-06-10T10-00-00.add-email-ingestion-alias-routing.js';
import migration_2026_06_10T11_00_00_add_email_ingestion_grants from './actions/2026-06-10T11-00-00.add-email-ingestion-grants.js';
import migration_2026_06_10T12_00_00_add_email_ingestion_replay_nonces from './actions/2026-06-10T12-00-00.add-email-ingestion-replay-nonces.js';
import migration_2026_06_10T13_00_00_add_email_ingestion_quarantine from './actions/2026-06-10T13-00-00.add-email-ingestion-quarantine.js';
import migration_2026_06_11T10_00_00_add_email_ingestion_idempotency from './actions/2026-06-11T10-00-00.add-email-ingestion-idempotency.js';
import migration_2026_06_22T10_00_00_add_email_ingestion_grant_business_id from './actions/2026-06-22T10-00-00.add-email-ingestion-grant-business-id.js';
import migration_2026_07_06T17_00_00_enhance_conversion_recognition from './actions/2026-07-06T17-00-00.enhance-conversion-recognition.js';
import migration_2026_07_07T13_00_00_extend_deel_table from './actions/2026-07-07T13-00-00.extend-deel-table.js';
import migration_2026_07_08T17_00_00_poalim_ils_trigger_fix from './actions/2026-07-08T17-00-00.poalim-ils-trigger-fix.js';
import migration_2026_08_01T10_00_00_extended_tags_owner_id from './actions/2026-08-01T10-00-00.extended-tags-owner-id.js';
import migration_2026_08_11T10_00_00_add_email_ingestion_grant_classification from './actions/2026-08-11T10-00-00.add-email-ingestion-grant-classification.js';
import migration_2026_08_11T12_00_00_add_poalim_securities_table from './actions/2026-08-11T12-00-00.add-poalim-securities-table.js';
import migration_2026_08_12T10_00_00_poalim_securities_tenant_scoped_dedup from './actions/2026-08-12T10-00-00.poalim-securities-tenant-scoped-dedup.js';
import migration_2026_08_13T12_00_00_add_poalim_securities_transactions_table from './actions/2026-08-13T12-00-00.add-poalim-securities-transactions-table.js';
import migration_2026_08_14T10_00_00_poalim_securities_transactions_calendar_dates from './actions/2026-08-14T10-00-00.poalim-securities-transactions-calendar-dates.js';
import migration_2026_08_20T10_00_00_add_security_businesses from './actions/2026-08-20T10-00-00.add-security-businesses.js';
import migration_2026_08_23T10_00_00_rls_scope_securities_tables from './actions/2026-08-23T10-00-00.rls-scope-securities-tables.js';
import migration_2026_08_31T10_00_00_add_tenant_scoped_date_indexes from './actions/2026-08-31T10-00-00.add-tenant-scoped-date-indexes.js';
import migration_2026_08_31T11_00_00_index_financial_entity_names from './actions/2026-08-31T11-00-00.index-financial-entity-names.js';
import migration_2026_08_31T12_00_00_rls_reassert_salaries from './actions/2026-08-31T12-00-00.rls-reassert-salaries.js';
import migration_2026_09_02T10_00_00_dynamic_report_template_snapshots from './actions/2026-09-02T10-00-00.dynamic-report-template-snapshots.js';
import migration_2026_09_02T10_30_00_rls_dynamic_report_template_snapshots from './actions/2026-09-02T10-30-00.rls-dynamic-report-template-snapshots.js';
import migration_2026_09_09T10_00_00_uuidv7_id_defaults from './actions/2026-09-09T10-00-00.uuidv7-id-defaults.js';
import migration_2026_09_23T10_00_00_dynamic_report_snapshot_approvals from './actions/2026-09-23T10-00-00.dynamic-report-snapshot-approvals.js';
import migration_2026_09_28T10_00_00_dynamic_report_comments from './actions/2026-09-28T10-00-00.dynamic-report-comments.js';
import migration_2026_09_28T10_30_00_rls_dynamic_report_comments from './actions/2026-09-28T10-30-00.rls-dynamic-report-comments.js';
import migration_2026_10_11T12_00_00_add_securities_context_to_user_context from './actions/2026-10-11T12-00-00.add-securities-context-to-user-context.js';
import migration_2026_10_11T13_00_00_deprecate_legacy_foreign_securities_columns from './actions/2026-10-11T13-00-00.deprecate-legacy-foreign-securities-columns.js';
import migration_2026_10_15T12_00_00_split_securities_withholding_tax_categories from './actions/2026-10-15T12-00-00.split-securities-withholding-tax-categories.js';
import migration_2026_10_15T14_00_00_poalim_securities_transactions_restatable_dedup from './actions/2026-10-15T14-00-00.poalim-securities-transactions-restatable-dedup.js';
import migration_2026_10_19T12_00_00_security_businesses_is_foreign_by_issuer from './actions/2026-10-19T12-00-00.security-businesses-is-foreign-by-issuer.js';
import migration_2026_10_21T12_00_00_price_indexes from './actions/2026-10-21T12-00-00.price-indexes.js';
import migration_2026_10_21T14_00_00_charges_securities_executions from './actions/2026-10-21T14-00-00.charges-securities-executions.js';
import migration_2026_10_25T12_00_00_provider_credentials_business_id from './actions/2026-10-25T12-00-00.provider-credentials-business-id.js';
import migration_2026_11_14T12_00_00_rls_scope_otsar_hahayal_tables from './actions/2026-11-14T12-00-00.rls-scope-otsar-hahayal-tables.js';
import migration_2026_11_18T12_00_00_poalim_swift_document_type_code from './actions/2026-11-18T12-00-00.poalim-swift-document-type-code.js';
import migration_2026_11_22T12_00_00_add_poalim_deposit_tax_events_table from './actions/2026-11-22T12-00-00.add-poalim-deposit-tax-events-table.js';
import migration_2026_11_22T13_00_00_bank_deposit_withholding_tax_category from './actions/2026-11-22T13-00-00.bank-deposit-withholding-tax-category.js';
import migration_2026_11_22T14_00_00_depreciation_disposals from './actions/2026-11-22T14-00-00.depreciation-disposals.js';
import migration_2026_11_22T14_30_00_rls_depreciation_disposals from './actions/2026-11-22T14-30-00.rls-depreciation-disposals.js';
import migration_2026_11_24T10_00_00_depreciation_refund_mode_and_correction_category from './actions/2026-11-24T10-00-00.depreciation-refund-mode-and-correction-category.js';
import migration_2026_11_24T10_30_00_depreciation_category_percentage_100 from './actions/2026-11-24T10-30-00.depreciation-category-percentage-100.js';
import migration_2026_11_24T11_00_00_depreciation_local_amount from './actions/2026-11-24T11-00-00.depreciation-local-amount.js';
import migration_2026_11_24T11_30_00_depreciation_disposal_original_amount from './actions/2026-11-24T11-30-00.depreciation-disposal-original-amount.js';
import migration_2026_11_24T12_00_00_depreciation_asset_tax_category from './actions/2026-11-24T12-00-00.depreciation-asset-tax-category.js';
import migration_2026_11_25T12_00_00_report_1214_profile_and_shareholders from './actions/2026-11-25T12-00-00.report-1214-profile-and-shareholders.js';
import migration_2026_11_26T12_00_00_add_leumi_tables from './actions/2026-11-26T12-00-00.add-leumi-tables.js';
import migration_2026_11_29T12_00_00_admin_business_tax_representative from './actions/2026-11-29T12-00-00.admin-business-tax-representative.js';
import migration_2026_12_02T12_00_00_clients_green_invoice_id_nullable from './actions/2026-12-02T12-00-00.clients-green-invoice-id-nullable.js';
import migration_2026_12_02T14_00_00_rls_scope_leumi_tables from './actions/2026-12-02T14-00-00.rls-scope-leumi-tables.js';
import migration_2026_12_03T12_00_00_add_payoneer_transactions from './actions/2026-12-03T12-00-00.add-payoneer-transactions.js';
import migration_2026_12_05T18_00_00_ledger_records_charge_id_index from './actions/2026-12-05T18-00-00.ledger-records-charge-id-index.js';
import migration_2026_12_06T12_00_00_otsar_hahayal_creditcard_restatement_sync from './actions/2026-12-06T12-00-00.otsar-hahayal-creditcard-restatement-sync.js';
import migration_2026_12_07T12_00_00_tax_incentive_regimes from './actions/2026-12-07T12-00-00.tax-incentive-regimes.js';
import migration_2026_12_07T18_00_00_tax_incentive_regimes_overlap_trigger from './actions/2026-12-07T18-00-00.tax-incentive-regimes-overlap-trigger.js';
import migration_2026_12_07T21_00_00_provider_credentials_tax_categories from './actions/2026-12-07T21-00-00.provider-credentials-tax-categories.js';
import migration_2026_12_07T22_00_00_admin_business_1214_company_details from './actions/2026-12-07T22-00-00.admin-business-1214-company-details.js';
import migration_2026_12_08T09_00_00_agent_feedback from './actions/2026-12-08T09-00-00.agent-feedback.js';
import migration_2026_12_08T12_00_00_poalim_foreign_transfer_orders from './actions/2026-12-08T12-00-00.poalim-foreign-transfer-orders.js';
import migration_2026_12_09T12_00_00_poalim_foreign_transfer_beneficiaries from './actions/2026-12-09T12-00-00.poalim-foreign-transfer-beneficiaries.js';
import migration_2026_12_10T12_00_00_poalim_swift_latest_beneficiary_address from './actions/2026-12-10T12-00-00.poalim-swift-latest-beneficiary-address.js';
import migration_2026_12_10T18_00_00_securities_tradability from './actions/2026-12-10T18-00-00.securities-tradability.js';
import migration_2026_12_11T12_00_00_charges_missing_info_function from './actions/2026-12-11T12-00-00.charges-missing-info-function.js';
import migration_2026_12_12T10_00_00_add_email_ingestion_sender_tag_rules from './actions/2026-12-12T10-00-00.add-email-ingestion-sender-tag-rules.js';
import migration_2026_12_12T12_00_00_one_business_start_date from './actions/2026-12-12T12-00-00.one-business-start-date.js';
import migration_2026_12_12T18_00_00_business_address_suggestion_dismissals from './actions/2026-12-12T18-00-00.business-address-suggestion-dismissals.js';
import migration_2026_12_13T12_00_00_documents_allocation_status_function from './actions/2026-12-13T12-00-00.documents-allocation-status-function.js';
import migration_2026_12_14T12_00_00_admin_context_on_businesses_admin from './actions/2026-12-14T12-00-00.admin-context-on-businesses-admin.js';
import migration_2026_12_15T10_00_00_add_poalim_security_prices_table from './actions/2026-12-15T10-00-00.add-poalim-security-prices-table.js';
import migration_2026_12_15T11_00_00_add_poalim_security_balances_table from './actions/2026-12-15T11-00-00.add-poalim-security-balances-table.js';
import migration_2026_12_15T12_00_00_drop_user_context from './actions/2026-12-15T12-00-00.drop-user-context.js';
import migration_2026_12_15T14_00_00_add_email_ingestion_log from './actions/2026-12-15T14-00-00.add-email-ingestion-log.js';
import migration_2026_12_16T09_00_00_index_scraped_row_lookups from './actions/2026-12-16T09-00-00.index-scraped-row-lookups.js';
import migration_2026_12_16T11_00_00_add_bank_value_date_restatements from './actions/2026-12-16T11-00-00.add-bank-value-date-restatements.js';
import migration_2026_12_16T12_00_00_index_scrape_trigger_lookups from './actions/2026-12-16T12-00-00.index-scrape-trigger-lookups.js';
import migration_2026_12_17T09_59_00_employees_worker_kinds_under_force_rls from './actions/2026-12-17T09-59-00.employees-worker-kinds-under-force-rls.js';
import migration_2026_12_17T10_00_00_employees_worker_kinds from './actions/2026-12-17T10-00-00.employees-worker-kinds.js';
import migration_2026_12_17T11_00_00_payroll_tables from './actions/2026-12-17T11-00-00.payroll-tables.js';
import migration_2026_12_17T12_00_00_payroll_employer_settings from './actions/2026-12-17T12-00-00.payroll-employer-settings.js';
import migration_2026_12_18T10_00_00_tax_incentive_regimes_form_973 from './actions/2026-12-18T10-00-00.tax-incentive-regimes-form-973.js';
import migration_2026_12_18T11_00_00_report_973_profiles from './actions/2026-12-18T11-00-00.report-973-profiles.js';
import migration_2026_12_18T12_00_00_security_prices from './actions/2026-12-18T12-00-00.security-prices.js';
import migration_2026_12_18T13_00_00_benefited_intangible_assets from './actions/2026-12-18T13-00-00.benefited-intangible-assets.js';
import migration_2026_12_18T14_00_00_form_973_part_b_inputs from './actions/2026-12-18T14-00-00.form-973-part-b-inputs.js';
import migration_2026_12_18T15_00_00_form_973_part_d_classification from './actions/2026-12-18T15-00-00.form-973-part-d-classification.js';
import migration_2026_12_18T16_00_00_salary_reimbursements from './actions/2026-12-18T16-00-00.salary-reimbursements.js';
import migration_2026_12_18T17_00_00_salary_reserve_duty_and_deductions from './actions/2026-12-18T17-00-00.salary-reserve-duty-and-deductions.js';
import migration_2026_12_18T23_00_00_tax_category_revalue_at_year_end from './actions/2026-12-18T23-00-00.tax-category-revalue-at-year-end.js';
import migration_2026_12_19T09_00_00_index_transactions_latest_import from './actions/2026-12-19T09-00-00.index-transactions-latest-import.js';
import migration_2026_12_19T10_00_00_deferred_tax_tax_categories from './actions/2026-12-19T10-00-00.deferred-tax-tax-categories.js';
import migration_2026_12_20T10_00_00_index_owner_id_on_discussed_items from './actions/2026-12-20T10-00-00.index-owner-id-on-discussed-items.js';
import migration_2026_12_20T10_01_00_discussion_tables from './actions/2026-12-20T10-01-00.discussion-tables.js';
import migration_2026_12_20T10_02_00_rls_discussion_tables from './actions/2026-12-20T10-02-00.rls-discussion-tables.js';
import migration_2026_12_20T11_00_00_security_eod_prices from './actions/2026-12-20T11-00-00.security-eod-prices.js';
import migration_2026_12_21T12_00_00_salaries_leave_days from './actions/2026-12-21T12-00-00.salaries-leave-days.js';
import migration_2026_12_21T12_30_00_vacation_reserve_employer_costs_opt_in from './actions/2026-12-21T12-30-00.vacation-reserve-employer-costs-opt-in.js';
import migration_2026_12_22T10_00_00_sort_code_tax_treatment from './actions/2026-12-22T10-00-00.sort-code-tax-treatment.js';
import migration_2026_12_22T12_00_00_shaam_6111_settings from './actions/2026-12-22T12-00-00.shaam-6111-settings.js';
import migration_2026_12_22T14_00_00_payroll_leave_days from './actions/2026-12-22T14-00-00.payroll-leave-days.js';
import migration_2026_12_22T15_00_00_security_execution_event_date_overrides from './actions/2026-12-22T15-00-00.security-execution-event-date-overrides.js';
import migration_2026_12_22T16_00_00_year_end_financial_charges from './actions/2026-12-22T16-00-00.year-end-financial-charges.js';
import migration_2026_12_23T10_00_00_swift_fee_per_transfer from './actions/2026-12-23T10-00-00.swift-fee-per-transfer.js';
import migration_2026_12_24T10_00_00_saved_report_views from './actions/2026-12-24T10-00-00.saved-report-views.js';
import migration_2026_12_24T12_00_00_workspace_requests from './actions/2026-12-24T12-00-00.workspace-requests.js';
import migration_2026_12_24T14_00_00_user_accounts_merge_split_identities from './actions/2026-12-24T14-00-00.user-accounts-merge-split-identities.js';
import migration_2026_12_24T15_00_00_own_sign_in from './actions/2026-12-24T15-00-00.own-sign-in.js';
import migration_2026_12_24T15_10_00_access_tokens from './actions/2026-12-24T15-10-00.access-tokens.js';
import migration_2026_12_24T15_20_00_oauth_server from './actions/2026-12-24T15-20-00.oauth-server.js';
import migration_2026_12_24T15_30_00_people_by_account from './actions/2026-12-24T15-30-00.people-by-account.js';
import migration_2026_12_26T10_00_00_classification_history from './actions/2026-12-26T10-00-00.classification-history.js';
import migration_2026_12_27T10_00_00_ledger_records_locked_trigger from './actions/2026-12-27T10-00-00.ledger-records-locked-trigger.js';
import migration_2026_12_27T12_00_00_retained_earnings_tax_category from './actions/2026-12-27T12-00-00.retained-earnings-tax-category.js';
import migration_2026_12_27T14_00_00_financial_statements from './actions/2026-12-27T14-00-00.financial-statements.js';
import migration_2026_12_27T16_00_00_otsar_hahayal_conversions from './actions/2026-12-27T16-00-00.otsar-hahayal-conversions.js';
import migration_2026_12_27T17_35_00_ledger_year_end_balances from './actions/2026-12-27T17-35-00.ledger-year-end-balances.js';
import migration_2026_12_27T18_00_00_financial_statements_replaced_finals from './actions/2026-12-27T18-00-00.financial-statements-replaced-finals.js';
import migration_2026_12_28T10_00_00_form_973_tools_in_israel from './actions/2026-12-28T10-00-00.form-973-tools-in-israel.js';
import migration_2026_12_28T12_00_00_depreciation_category_accounts from './actions/2026-12-28T12-00-00.depreciation-category-accounts.js';
import migration_2026_12_28T14_00_00_poalim_securities_commissions_are_fees from './actions/2026-12-28T14-00-00.poalim-securities-commissions-are-fees.js';
import migration_2026_12_28T20_00_00_tax_adjustment_documents from './actions/2026-12-28T20-00-00.tax-adjustment-documents.js';
import migration_2026_12_29T10_00_00_drop_business_users_auth0_user_id from './actions/2026-12-29T10-00-00.drop-business-users-auth0-user-id.js';
import migration_2026_12_29T12_00_00_depreciation_categories_official_rates from './actions/2026-12-29T12-00-00.depreciation-categories-official-rates.js';
import migration_2026_12_29T18_00_00_bank_fees_import_and_financial_charge_check from './actions/2026-12-29T18-00-00.bank-fees-import-and-financial-charge-check.js';
import migration_2026_12_29T18_15_00_tax_profile_credit_point_facts from './actions/2026-12-29T18-15-00.tax-profile-credit-point-facts.js';
import migration_2026_12_29T20_00_00_create_demo_viewer_role from './actions/2026-12-29T20-00-00.create-demo-viewer-role.js';
import migration_2026_12_29T22_00_00_report_1344_profiles from './actions/2026-12-29T22-00-00.report-1344-profiles.js';
import migration_2026_12_29T23_00_00_report_1322 from './actions/2026-12-29T23-00-00.report-1322.js';
import migration_2026_12_31T09_00_00_fund_account_section_14_from from './actions/2026-12-31T09-00-00.fund-account-section-14-from.js';
import migration_2026_12_31T10_30_00_report_1323 from './actions/2026-12-31T10-30-00.report-1323.js';
import migration_2026_12_31T12_00_00_provider_key_netsuite from './actions/2026-12-31T12-00-00.provider-key-netsuite.js';
import migration_2026_12_31T12_10_00_business_trip_names_per_owner from './actions/2026-12-31T12-10-00.business-trip-names-per-owner.js';
import migration_2026_12_31T12_20_00_netsuite_bank_feed_role from './actions/2026-12-31T12-20-00.netsuite-bank-feed-role.js';
import migration_2026_12_31T12_30_00_netsuite_links from './actions/2026-12-31T12-30-00.netsuite-links.js';
import migration_2026_12_31T12_40_00_business_trip_travellers from './actions/2026-12-31T12-40-00.business-trip-travellers.js';
import migration_2026_12_31T12_50_00_employee_expenses from './actions/2026-12-31T12-50-00.employee-expenses.js';
import migration_2026_12_31T13_00_00_netsuite_two_way_sync from './actions/2026-12-31T13-00-00.netsuite-two-way-sync.js';
import migration_2026_12_31T13_10_00_employee_expense_charges_complete from './actions/2026-12-31T13-10-00.employee-expense-charges-complete.js';
import migration_2026_12_31T14_30_00_charge_prior_period_adjustments from './actions/2026-12-31T14-30-00.charge-prior-period-adjustments.js';
import migration_2027_01_01T16_00_00_index_documents_duplicate_keys from './actions/2027-01-01T16-00-00.index-documents-duplicate-keys.js';
import migration_2027_01_01T17_00_00_second_step from './actions/2027-01-01T17-00-00.second-step.js';
import migration_2027_01_01T18_00_00_document_issue_attempts from './actions/2027-01-01T18-00-00.document-issue-attempts.js';
import migration_2027_01_01T20_00_00_files from './actions/2027-01-01T20-00-00.files.js';
import migration_2027_01_01T22_00_00_files_own_storage from './actions/2027-01-01T22-00-00.files-own-storage.js';
import migration_2027_01_02T08_00_00_files_moved_from from './actions/2027-01-02T08-00-00.files-moved-from.js';
import { runMigrations } from './pg-migrator.js';

export const MIGRATIONS = [
  migration_2024_01_29T13_15_23_initial,
  migration_2024_02_22T21_37_11_charge_year_of_relevance,
  migration_2024_02_26T11_01_45_centralize_financial_entities_shared_columns,
  migration_2024_03_17T23_10_10_filter_distinct_transactions_currencies_on_charge,
  migration_2024_03_18T17_29_15_convert_charges_year_to_years_of_relevance,
  migration_2024_03_21T11_54_00_exempt_dealers_business_flag,
  migration_2024_03_21T15_33_43_transactions_extension_tables,
  migration_2024_03_31T11_01_12_flight_class_type,
  migration_2024_04_01T17_36_20_extend_charges_business_array_with_ledger,
  migration_2024_04_10T15_04_24_business_trips_attendees_dates,
  migration_2024_05_15T10_23_55_creditcard_trigger_better_filtering,
  migration_2024_05_15T21_55_55_creditcard_trigger_better_filtering2,
  migration_2024_05_19T13_36_34_fix_updated_at_triggers,
  migration_2024_05_21T19_06_42_refactor_financial_accounts,
  migration_2024_05_27T16_21_23_better_handle_credit_invoices,
  migration_2024_05_28T15_33_03_add_currency_diff_flag_to_charges,
  migration_2024_06_14T10_42_35_onboarding_new_user_adjustments,
  migration_2024_06_19T17_41_45_drop_balance_cancellation_limitation,
  migration_2024_06_19T21_28_12_improve_credit_invoice_document_handling,
  migration_2024_06_26T09_03_58_ignore_zero_amount_isracard_transactions,
  migration_2024_06_26T16_19_27_transactions_debit_date_override,
  migration_2024_06_26T16_19_27_charge_type_column,
  migration_2024_06_29T17_52_10_refactor_tags,
  migration_2024_07_02T15_31_30_extended_charges_include_ledger_dates,
  migration_2024_07_03T17_09_04_extended_charge_type_enum,
  migration_2024_07_08T17_37_01_authorities_misc_expenses,
  migration_2024_07_15T16_22_59_documents_table_reorder,
  migration_2024_07_18T13_43_02_enhance_charge_spreading,
  migration_2024_07_23T12_58_43_edit_charge_type_enum1,
  migration_2024_07_23T12_58_43_edit_charge_type_enum2,
  migration_2024_07_25T14_10_36_enhance_view_tables,
  migration_2024_07_25T22_38_12_charge_type_fixes,
  migration_2024_07_29T12_40_02_enhance_business_trip_employee_payments,
  migration_2024_08_01T09_01_35_transaction_view_debit_date_fix,
  migration_2024_08_04T12_37_14_add_document_type_other,
  migration_2024_08_06T08_47_51_business_trip_accountant_approval,
  migration_2024_08_06T14_00_00_add_description_to_business_trip_other_transaction,
  migration_2024_08_06T15_00_00_enhance_business_trip_transactions_matching,
  migration_2024_08_12T09_53_52_fix_business_trip_transactions_view,
  migration_2024_08_12T17_21_10_optional_vat_flag,
  migration_2024_08_13T12_57_25_attendees_info_for_trip_accommodation_flights_expenses,
  migration_2024_08_19T18_05_19_enhance_accountant_approval,
  migration_2024_08_20T13_14_01_business_trip_transaction_match_amount_fix,
  migration_2024_08_25T12_46_25_add_owner_to_extended_transactions,
  migration_2024_08_25T15_11_15_business_trip_tax_variables,
  migration_2024_08_27T14_53_58_update_misc_transactions_amount_type,
  migration_2024_08_28T12_03_04_business_trip_car_rental_category,
  migration_2024_08_28T16_07_43_deprecation,
  migration_2024_09_01T13_30_24_business_trip_transactions_view_fix,
  migration_2024_09_04T15_37_43_corporate_taxes,
  migration_2024_09_04T18_34_03_vat_report_date_override,
  migration_2024_09_05T15_51_41_depreciation,
  migration_2024_10_01T12_37_42_refactor_misc_expenses,
  migration_2024_10_10T15_56_41_recovery_reserve,
  migration_2024_11_03T14_42_42_green_invoice_business_match,
  migration_2024_11_11T09_54_23_financial_accounts_enum_type,
  migration_2024_11_14T17_52_14_add_job_percentage_to_salaries,
  migration_2024_11_145T12_15_43_origin_scraper_tables_adjustments,
  migration_2024_12_10T10_07_15_business_trips_cleanups,
  migration_2024_12_12T12_15_43_visa_cal,
  migration_2024_12_12T12_48_58_add_countries_table,
  migration_2024_12_12T19_03_37_enhance_business_trips_flights_path,
  migration_2024_12_15T13_09_27_enhance_business_trips_transactions_view,
  migration_2024_12_16T09_31_25_amex_scraper_completion,
  migration_2024_12_20T08_23_25_use_businesses_for_foreign_keys,
  migration_2024_12_26T12_15_43_bank_discount,
  migration_2025_01_05T18_20_42_vat_table,
  migration_2025_01_07T18_54_54_poalim_foreign_event_details_column_update,
  migration_2025_01_12T11_47_46_support_cad_currency,
  migration_2025_01_14T18_59_26_add_user_context_table,
  migration_2025_01_21T13_37_41_add_poalim_cad,
  migration_2025_01_21T21_50_26_add_max_creditcard_source,
  migration_2025_01_29T17_31_52_add_counter_account_to_extended_transaction,
  migration_2025_01_30T11_50_54_max_transactions_trigger_fix,
  migration_2025_02_13T14_40_22_update_poalim_column_length_restriction,
  migration_2025_02_14T11_50_44_dynamic_report_templates_table,
  migration_2025_02_19T15_12_33_add_to_context_salary_excess_expenses,
  migration_2025_02_26T19_27_56_add_to_context_ledger_lock,
  migration_2025_03_04T16_29_18_update_charges_view_add_no_doc_req_flag,
  migration_2025_03_10T16_21_31_charge_no_docs_flag,
  migration_2025_03_13T13_24_43_deel_data,
  migration_2025_03_19T12_05_43_deel_api_tables,
  migration_2025_03_24T18_35_56_add_to_context_ledger_lock2,
  migration_2025_03_27T11_33_29_documents_allocation_numbers,
  migration_2025_03_30T18_56_00_add_salary_tns_property,
  migration_2025_04_08T09_16_45_static_extend_transactions,
  migration_2025_04_08T14_28_54_drop_extended_transactions_view,
  migration_2025_04_09T14_39_52_drop_extended_transactions_additions,
  migration_2025_04_10T15_44_07_tax_excluded_flag,
  migration_2025_04_15T17_27_28_pcn874,
  migration_2025_05_13T12_28_00_corporate_special_tax_rate,
  migration_2025_05_18T13_02_20_override_documents_exchange_rate,
  migration_2025_05_19T15_45_46_override_pcn874_record_type,
  migration_2025_05_22T12_13_40_shaam_6111_adjustments,
  migration_2025_05_26T12_23_36_convert_irs_code_column_to_array,
  migration_2025_05_26T12_23_36_convert_irs_code_column_to_array2,
  migration_2025_06_08T12_23_53_poalim_foreign_less_strict,
  migration_2025_06_09T18_11_34_convert_irs_codes_array_column_to_single,
  migration_2025_06_10T10_45_37_convert_irs_codes_array_column_to_single2,
  migration_2025_06_26T20_52_26_migrate_from_multiple_tables_to_single_poalim_foreign_table,
  migration_2025_06_28T13_12_45_fix_poalim_swift_trigger_function,
  migration_2025_06_29T12_27_18_support_jpy_currency,
  migration_2025_06_29T15_28_00_currency_fix,
  migration_2025_06_30T16_20_19_deel_data_update,
  migration_2025_07_07T10_30_32_support_aud_currency,
  migration_2025_07_10T14_13_43_swift_table_extension,
  migration_2025_07_14T14_35_02_swift_multiple_currencies_handle,
  migration_2025_07_03T10_47_48_move_admin_businesses_info_to_designated_table,
  migration_2025_07_23T11_00_24_support_sek_currency,
  migration_2025_07_24T11_27_13_enhance_charges_doc_dates_calc,
  migration_2025_07_30T19_01_04_jpy_rate_fix,
  migration_2025_07_25T11_55_52_self_issued_documents_table,
  migration_2025_08_03T15_08_25_add_charge_open_docs_flag,
  migration_2025_08_11T11_45_42_clients_contracts_table,
  migration_2025_08_12T18_50_12_extend_isracard_table,
  migration_2025_08_13T20_05_23_foreign_securities_support,
  migration_2025_09_16T10_16_35_enhance_poalim_fees_recognition,
  migration_2025_09_17T19_45_12_swift_info_even_if_0_fee,
  migration_2025_09_19T10_06_24_add_documents_hash,
  migration_2025_10_09T15_50_45_deel_invoices_adjustments,
  migration_2025_10_20T09_04_56_link_countries_table_with_business_country,
  migration_2025_10_21T12_45_26_add_financial_entity_activity_flag,
  migration_2025_10_27T17_17_23_multiple_pos_per_contract,
  migration_2025_10_27T18_11_45_add_operations_count_per_contract,
  migration_2025_10_27T17_17_23_multiple_pos_per_contract_2,
  migration_2025_10_29T17_59_09_refactor_admin_business,
  migration_2025_10_29T17_39_47_update_deel_invoices_amounts,
  migration_2025_10_30T18_57_58_client_integrations,
  migration_2025_11_09T10_03_45_financial_accounts_refactor_by_type,
  migration_2025_11_09T17_03_45_financial_accounts_name,
  migration_2025_11_12T18_21_06_bank_deposits_accounts,
  migration_2025_11_27T10_39_53_user_roles,
  migration_2025_11_27T18_45_21_deel_cleanup,
  migration_2025_12_09T18_28_13_bank_account_iban,
  migration_2025_12_21T17_04_14_enrich_document_with_description_remarks,
  migration_2025_12_22T13_41_41_rename_documents_modified_column,
  migration_2025_12_22T13_49_25_enrich_business_with_city_zip,
  migration_2025_12_25T13_29_15_charge_bank_deposits_table,
  migration_2026_01_13T12_00_49_add_property_vat_to_user_context,
  migration_2026_01_21T12_17_15_enrich_charges_types,
  migration_2026_01_21T18_29_15_enhance_poalim_fees_recognition_foreign_securities,
  migration_2026_01_25T10_00_00_rename_users_to_legacy_business_users,
  migration_2026_01_25T11_00_00_create_core_user_tables,
  migration_2026_01_26T12_00_00_create_invitations_apikeys_tables,
  migration_2026_02_04T15_16_41_swift_code_for_bank_accounts,
  migration_2026_02_10T12_05_00_create_rls_helper_function,
  migration_2026_02_10T12_10_00_enable_rls_charges_pilot,
  migration_2026_02_15T12_00_00_enrich_deel_invoice_with_receipt_legal_entity,
  migration_2026_02_16T11_00_00_enhance_poalim_fees_recognition_foreign_securities_fix,
  migration_2026_02_16T19_00_00_enrich_extended_charges_with_text_search,
  migration_2026_02_18T10_00_00_add_owner_id_nullable,
  migration_2026_02_18T15_00_00_make_ledger_owner_non_nullable,
  migration_2026_02_18T16_00_00_owner_id_not_null,
  migration_2026_02_19T14_00_00_add_owner_id_indexes,
  migration_2026_02_19T17_00_00_update_scraper_triggers_according_to_rls_restrictions,
  migration_2026_02_22T19_00_00_fix_overlapping_parallel_function_updates,
  migration_2026_03_09T10_00_00_hash_invitation_tokens,
  migration_2026_03_10T15_00_00_add_user_id_to_invitations,
  migration_2026_03_16T18_00_00_create_gmail_listener_role,
  migration_2026_03_23T12_00_00_index_search_strings,
  migration_2026_04_13T10_00_00_add_business_dates_to_user_context,
  migration_2026_04_13T12_00_00_annual_audit_step_status,
  migration_2026_04_13T13_00_00_dynamic_report_templates_lock,
  migration_2026_04_14T10_00_00_bank_deposits_table,
  migration_2026_04_29T12_00_00_add_scraper_ingestion_unique_constraints,
  migration_2026_05_04T12_00_00_update_scraper_ingestion_unique_constraints,
  migration_2026_05_06T14_00_00_update_scraper_ingestion_poalim_unique_constraints,
  migration_2026_05_12T09_00_00_enable_rls_all_tables,
  migration_2026_05_12T12_00_00_drop_legacy_business_users,
  migration_2026_05_13T12_00_00_add_provider_credentials_table,
  migration_2026_05_12T14_00_00_create_super_admins_table,
  migration_2026_05_12T16_30_00_rls_allow_bootstrap_null_owner,
  migration_2026_05_12T17_00_00_rls_fix_bootstrap_root_policy,
  migration_2026_05_12T17_30_00_rls_super_admins_read_only,
  migration_2026_05_13T10_00_00_fix_invitations_unique_index,
  migration_2026_05_18T12_00_00_add_otsar_hahayal_tables,
  migration_2026_05_24T10_00_00_support_uah_currency,
  migration_2026_05_24T11_00_00_revert_uah_currency,
  migration_2026_05_24T12_00_00_add_otsar_hahayal_creditcard_transactions,
  migration_2026_05_24T13_00_00_update_otsar_hahayal_handlers,
  migration_2026_05_25T10_00_00_rls_multi_business_scope,
  migration_2026_05_26T10_00_00_rls_delete_write_target,
  migration_2026_05_27T10_00_00_sort_codes_composite_pk,
  migration_2026_05_28T10_00_00_add_otsar_hahayal_to_user_context,
  migration_2026_06_02T10_00_00_otsar_hahayal_fee_flagging,
  migration_2026_06_10T10_00_00_add_email_ingestion_alias_routing,
  migration_2026_06_10T11_00_00_add_email_ingestion_grants,
  migration_2026_06_10T12_00_00_add_email_ingestion_replay_nonces,
  migration_2026_06_10T13_00_00_add_email_ingestion_quarantine,
  migration_2026_06_11T10_00_00_add_email_ingestion_idempotency,
  migration_2026_06_22T10_00_00_add_email_ingestion_grant_business_id,
  migration_2026_07_06T17_00_00_enhance_conversion_recognition,
  migration_2026_07_07T13_00_00_extend_deel_table,
  migration_2026_07_08T17_00_00_poalim_ils_trigger_fix,
  migration_2026_08_01T10_00_00_extended_tags_owner_id,
  migration_2026_08_11T10_00_00_add_email_ingestion_grant_classification,
  migration_2026_08_11T12_00_00_add_poalim_securities_table,
  migration_2026_08_12T10_00_00_poalim_securities_tenant_scoped_dedup,
  migration_2026_08_13T12_00_00_add_poalim_securities_transactions_table,
  migration_2026_08_14T10_00_00_poalim_securities_transactions_calendar_dates,
  migration_2026_08_20T10_00_00_add_security_businesses,
  migration_2026_08_23T10_00_00_rls_scope_securities_tables,
  migration_2026_08_31T10_00_00_add_tenant_scoped_date_indexes,
  migration_2026_08_31T11_00_00_index_financial_entity_names,
  migration_2026_08_31T12_00_00_rls_reassert_salaries,
  migration_2026_09_02T10_00_00_dynamic_report_template_snapshots,
  migration_2026_09_02T10_30_00_rls_dynamic_report_template_snapshots,
  migration_2026_09_09T10_00_00_uuidv7_id_defaults,
  migration_2026_09_23T10_00_00_dynamic_report_snapshot_approvals,
  migration_2026_09_28T10_00_00_dynamic_report_comments,
  migration_2026_09_28T10_30_00_rls_dynamic_report_comments,
  migration_2026_10_11T12_00_00_add_securities_context_to_user_context,
  migration_2026_10_11T13_00_00_deprecate_legacy_foreign_securities_columns,
  migration_2026_10_15T12_00_00_split_securities_withholding_tax_categories,
  migration_2026_10_15T14_00_00_poalim_securities_transactions_restatable_dedup,
  migration_2026_10_19T12_00_00_security_businesses_is_foreign_by_issuer,
  migration_2026_10_21T12_00_00_price_indexes,
  migration_2026_10_21T14_00_00_charges_securities_executions,
  migration_2026_10_25T12_00_00_provider_credentials_business_id,
  migration_2026_11_18T12_00_00_poalim_swift_document_type_code,
  migration_2026_11_22T12_00_00_add_poalim_deposit_tax_events_table,
  migration_2026_11_22T13_00_00_bank_deposit_withholding_tax_category,
  migration_2026_11_22T14_00_00_depreciation_disposals,
  migration_2026_11_22T14_30_00_rls_depreciation_disposals,
  migration_2026_11_24T10_00_00_depreciation_refund_mode_and_correction_category,
  migration_2026_11_24T10_30_00_depreciation_category_percentage_100,
  migration_2026_11_24T11_00_00_depreciation_local_amount,
  migration_2026_11_24T11_30_00_depreciation_disposal_original_amount,
  migration_2026_11_24T12_00_00_depreciation_asset_tax_category,
  migration_2026_11_25T12_00_00_report_1214_profile_and_shareholders,
  migration_2026_11_29T12_00_00_admin_business_tax_representative,
  migration_2026_12_02T12_00_00_clients_green_invoice_id_nullable,
  migration_2026_11_26T12_00_00_add_leumi_tables,
  migration_2026_11_14T12_00_00_rls_scope_otsar_hahayal_tables,
  migration_2026_12_02T14_00_00_rls_scope_leumi_tables,
  migration_2026_12_03T12_00_00_add_payoneer_transactions,
  migration_2026_12_05T18_00_00_ledger_records_charge_id_index,
  migration_2026_12_06T12_00_00_otsar_hahayal_creditcard_restatement_sync,
  migration_2026_12_07T12_00_00_tax_incentive_regimes,
  migration_2026_12_07T18_00_00_tax_incentive_regimes_overlap_trigger,
  migration_2026_12_07T21_00_00_provider_credentials_tax_categories,
  migration_2026_12_08T09_00_00_agent_feedback,
  migration_2026_12_08T12_00_00_poalim_foreign_transfer_orders,
  migration_2026_12_09T12_00_00_poalim_foreign_transfer_beneficiaries,
  migration_2026_12_10T12_00_00_poalim_swift_latest_beneficiary_address,
  migration_2026_12_10T18_00_00_securities_tradability,
  migration_2026_12_11T12_00_00_charges_missing_info_function,
  migration_2026_12_12T10_00_00_add_email_ingestion_sender_tag_rules,
  migration_2026_12_12T12_00_00_one_business_start_date,
  migration_2026_12_12T18_00_00_business_address_suggestion_dismissals,
  migration_2026_12_13T12_00_00_documents_allocation_status_function,
  migration_2026_12_14T12_00_00_admin_context_on_businesses_admin,
  migration_2026_12_15T10_00_00_add_poalim_security_prices_table,
  migration_2026_12_15T11_00_00_add_poalim_security_balances_table,
  migration_2026_12_15T14_00_00_add_email_ingestion_log,
  migration_2026_12_16T09_00_00_index_scraped_row_lookups,
  migration_2026_12_16T11_00_00_add_bank_value_date_restatements,
  migration_2026_12_16T12_00_00_index_scrape_trigger_lookups,
  migration_2026_12_17T09_59_00_employees_worker_kinds_under_force_rls,
  migration_2026_12_17T10_00_00_employees_worker_kinds,
  migration_2026_12_17T11_00_00_payroll_tables,
  migration_2026_12_17T12_00_00_payroll_employer_settings,
  migration_2026_12_15T12_00_00_drop_user_context,
  migration_2026_12_18T12_00_00_security_prices,
  migration_2026_12_18T10_00_00_tax_incentive_regimes_form_973,
  migration_2026_12_18T11_00_00_report_973_profiles,
  migration_2026_12_18T13_00_00_benefited_intangible_assets,
  migration_2026_12_18T14_00_00_form_973_part_b_inputs,
  migration_2026_12_18T15_00_00_form_973_part_d_classification,
  migration_2026_12_18T16_00_00_salary_reimbursements,
  migration_2026_12_18T17_00_00_salary_reserve_duty_and_deductions,
  migration_2026_12_18T23_00_00_tax_category_revalue_at_year_end,
  migration_2026_12_19T09_00_00_index_transactions_latest_import,
  migration_2026_12_19T10_00_00_deferred_tax_tax_categories,
  migration_2026_12_20T10_00_00_index_owner_id_on_discussed_items,
  migration_2026_12_20T10_01_00_discussion_tables,
  migration_2026_12_20T10_02_00_rls_discussion_tables,
  migration_2026_12_20T11_00_00_security_eod_prices,
  migration_2026_12_07T22_00_00_admin_business_1214_company_details,
  migration_2026_12_21T12_00_00_salaries_leave_days,
  migration_2026_12_21T12_30_00_vacation_reserve_employer_costs_opt_in,
  migration_2026_12_22T10_00_00_sort_code_tax_treatment,
  migration_2026_12_22T12_00_00_shaam_6111_settings,
  migration_2026_12_22T14_00_00_payroll_leave_days,
  migration_2026_12_22T15_00_00_security_execution_event_date_overrides,
  migration_2026_12_22T16_00_00_year_end_financial_charges,
  migration_2026_12_23T10_00_00_swift_fee_per_transfer,
  migration_2026_12_24T10_00_00_saved_report_views,
  migration_2026_12_24T12_00_00_workspace_requests,
  migration_2026_12_26T10_00_00_classification_history,
  migration_2026_12_27T10_00_00_ledger_records_locked_trigger,
  migration_2026_12_27T12_00_00_retained_earnings_tax_category,
  migration_2026_12_27T14_00_00_financial_statements,
  migration_2026_12_27T16_00_00_otsar_hahayal_conversions,
  migration_2026_12_27T17_35_00_ledger_year_end_balances,
  migration_2026_12_27T18_00_00_financial_statements_replaced_finals,
  migration_2026_12_28T10_00_00_form_973_tools_in_israel,
  migration_2026_12_28T12_00_00_depreciation_category_accounts,
  migration_2026_12_28T14_00_00_poalim_securities_commissions_are_fees,
  migration_2026_12_24T14_00_00_user_accounts_merge_split_identities,
  migration_2026_12_24T15_00_00_own_sign_in,
  migration_2026_12_24T15_10_00_access_tokens,
  migration_2026_12_24T15_20_00_oauth_server,
  migration_2026_12_24T15_30_00_people_by_account,
  migration_2026_12_28T20_00_00_tax_adjustment_documents,
  migration_2026_12_29T10_00_00_drop_business_users_auth0_user_id,
  migration_2026_12_29T12_00_00_depreciation_categories_official_rates,
  migration_2026_12_29T18_00_00_bank_fees_import_and_financial_charge_check,
  migration_2026_12_29T18_15_00_tax_profile_credit_point_facts,
  migration_2026_12_29T20_00_00_create_demo_viewer_role,
  migration_2026_12_29T22_00_00_report_1344_profiles,
  migration_2026_12_29T23_00_00_report_1322,
  migration_2026_12_31T09_00_00_fund_account_section_14_from,
  migration_2026_12_31T10_30_00_report_1323,
  migration_2026_12_31T12_00_00_provider_key_netsuite,
  migration_2026_12_31T12_10_00_business_trip_names_per_owner,
  migration_2026_12_31T12_20_00_netsuite_bank_feed_role,
  migration_2026_12_31T12_30_00_netsuite_links,
  migration_2026_12_31T12_40_00_business_trip_travellers,
  migration_2026_12_31T12_50_00_employee_expenses,
  migration_2026_12_31T13_00_00_netsuite_two_way_sync,
  migration_2026_12_31T13_10_00_employee_expense_charges_complete,
  migration_2026_12_31T14_30_00_charge_prior_period_adjustments,
  migration_2027_01_01T16_00_00_index_documents_duplicate_keys,
  migration_2027_01_01T17_00_00_second_step,
  migration_2027_01_01T18_00_00_document_issue_attempts,
  migration_2027_01_01T20_00_00_files,
  migration_2027_01_01T22_00_00_files_own_storage,
  migration_2027_01_02T08_00_00_files_moved_from,
] as const;

export const LATEST_MIGRATION_NAME = MIGRATIONS[MIGRATIONS.length - 1]?.name;

export const runPGMigrations = (args: { slonik: DatabasePool }) =>
  runMigrations({
    slonik: args.slonik,
    migrations: [...MIGRATIONS],
  });
