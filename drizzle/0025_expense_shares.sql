ALTER TABLE "settlement" DROP CONSTRAINT "settlement_from_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "settlement" DROP CONSTRAINT "settlement_to_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "transaction" DROP CONSTRAINT "transaction_paid_by_user_id_fk";
--> statement-breakpoint
ALTER TABLE "settlement" ADD COLUMN "ignored" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "transaction" ADD COLUMN "shared_by" text[];--> statement-breakpoint
-- Existing expenses get the members of today, in the order the balances use, which is how they
-- were shared out until now. One whose payer has left counted for nobody: an empty list.
UPDATE "transaction" SET "shared_by" = CASE
  WHEN EXISTS (
    SELECT 1 FROM "space_member"
    WHERE "space_member"."space_id" = "transaction"."space_id" AND "space_member"."user_id" = "transaction"."paid_by"
  ) THEN ARRAY(
    SELECT "space_member"."user_id" FROM "space_member"
    WHERE "space_member"."space_id" = "transaction"."space_id"
    ORDER BY "space_member"."created_at", "space_member"."user_id"
  )
  ELSE '{}'::text[]
END
WHERE "type" = 'expense' AND "paid_by" IS NOT NULL;
--> statement-breakpoint
-- Payments to or from someone who has left did not count either.
UPDATE "settlement" SET "ignored" = true
WHERE (
  SELECT count(*) FROM "space_member"
  WHERE "space_member"."space_id" = "settlement"."space_id"
    AND "space_member"."user_id" IN ("settlement"."from_user_id", "settlement"."to_user_id")
) < 2;
