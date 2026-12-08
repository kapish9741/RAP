CREATE TABLE "push_subscriptions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid,
	"guest_contact_id" uuid,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"user_agent" text,
	"locale" "locale" DEFAULT 'en' NOT NULL,
	"last_success_at" timestamp with time zone,
	"failure_count" integer DEFAULT 0 NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_subscriptions_endpoint_uq" UNIQUE("endpoint"),
	CONSTRAINT "push_subscriptions_owner_ck" CHECK (num_nonnulls("push_subscriptions"."user_id", "push_subscriptions"."guest_contact_id") = 1)
);
--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_guest_contact_id_guest_contacts_id_fk" FOREIGN KEY ("guest_contact_id") REFERENCES "public"."guest_contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "push_subscriptions_user_ix" ON "push_subscriptions" USING btree ("user_id") WHERE "push_subscriptions"."revoked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "push_subscriptions_guest_ix" ON "push_subscriptions" USING btree ("guest_contact_id") WHERE "push_subscriptions"."revoked_at" IS NULL;--> statement-breakpoint
CREATE TRIGGER push_subscriptions_set_updated_at BEFORE UPDATE ON "push_subscriptions"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
