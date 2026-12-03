-- Forint amounts are stored in whole forints, like yen (src/lib/money.ts `currencyDigits`).
CREATE OR REPLACE FUNCTION convert_minor(amount bigint, from_currency char(3), to_currency char(3), on_date date) RETURNS bigint
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN from_currency = to_currency THEN amount ELSE round(
    amount::numeric
      / power(10, CASE WHEN from_currency IN ('JPY', 'HUF') THEN 0 ELSE 2 END)
      / per_euro(from_currency, on_date)
      * per_euro(to_currency, on_date)
      * power(10, CASE WHEN to_currency IN ('JPY', 'HUF') THEN 0 ELSE 2 END)
  )::bigint END
$$;
