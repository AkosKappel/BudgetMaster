-- Archiving a wallet pauses its recurring rules (src/server/wallets.ts); wallets archived
-- before that still have running ones.
UPDATE "recurring_rule" SET "paused" = true
FROM "wallet"
WHERE "wallet"."id" IN ("recurring_rule"."wallet_id", "recurring_rule"."to_wallet_id")
  AND "wallet"."archived_at" IS NOT NULL
  AND "recurring_rule"."next_date" IS NOT NULL;
