CREATE INDEX "activity_event_transaction_id_index" ON "activity_event" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "transaction_recurring_rule_id_index" ON "transaction" USING btree ("recurring_rule_id");--> statement-breakpoint
CREATE INDEX "transaction_tag_space_id_tag_id_index" ON "transaction_tag" USING btree ("space_id","tag_id");