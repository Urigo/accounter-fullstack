-- Invented books for the tenant of a local `yarn stack`: a loss of 100,000.50 in 2023 and a profit
-- of 40,000 in 2024, a tax rate and a file number. `yarn stack up` leaves these empty, and without
-- them every annual form is empty or fails. Two values are chosen to show mistakes: the half shekel
-- (rule R8) and an English name that ends with a dot (rule R10).
--
--   psql postgresql://postgres:postgres@localhost:5432/accounter_stack_<name> \
--     -v ON_ERROR_STOP=1 -f .claude/skills/tax-report/scripts/invented-books.sql
--
-- It refuses any database that is not a stack's. Add what the reviewed form reads.
DO $$
DECLARE
  biz uuid;
  charge constant uuid := '00000000-0000-4000-8000-000000000001';
  revenue constant uuid := '00000000-0000-4000-8000-000000000011';
  customer constant uuid := '00000000-0000-4000-8000-000000000012';
BEGIN
  IF left(current_database(), 16) <> 'accounter_stack_' THEN
    RAISE EXCEPTION 'Refused: % is not the database of a local stack', current_database();
  END IF;
  SET LOCAL search_path = accounter_schema;
  SELECT id INTO STRICT biz FROM businesses_admin;
  PERFORM set_config('app.current_business_id', biz::text, true);

  INSERT INTO corporate_tax_variables (corporate_id, date, tax_rate, original_tax_rate, owner_id)
  VALUES (biz, '2000-01-01', 23, 23, biz) ON CONFLICT DO NOTHING;
  UPDATE businesses SET vat_number = '514000009' WHERE id = biz;
  UPDATE financial_entities SET name = 'Invented Company (2020) Ltd.' WHERE id = biz;

  INSERT INTO sort_codes (key, name, owner_id)
  VALUES (810, 'Revenue', biz) ON CONFLICT DO NOTHING;
  INSERT INTO charges (id, owner_id, user_description) VALUES (charge, biz, 'invented books');
  INSERT INTO financial_entities (id, name, type, owner_id, sort_code, irs_code)
  VALUES (revenue, 'Invented revenue', 'tax_category', biz, 810, 1010),
         (customer, 'Invented customer', 'tax_category', biz, NULL, NULL);
  -- A tax category is a row in both tables: without this one the tax adjustment, profit and loss and
  -- trial balance reports fail.
  INSERT INTO tax_categories (id, owner_id) VALUES (revenue, biz), (customer, biz);
  INSERT INTO ledger_records (owner_id, charge_id, currency, invoice_date, value_date,
    debit_entity1, debit_local_amount1, credit_entity1, credit_local_amount1)
  VALUES (biz, charge, 'ILS', '2023-04-10', '2023-04-10', revenue, 100000.5, customer, 100000.5),
         (biz, charge, 'ILS', '2024-04-10', '2024-04-10', customer, 40000, revenue, 40000);
END
$$;
