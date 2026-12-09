CREATE TYPE "public"."billing_mode" AS ENUM('STANDARD', 'VISIT_FEE_ONLY');--> statement-breakpoint
CREATE TYPE "public"."complaint_status" AS ENUM('OPEN', 'IN_REVIEW', 'RESOLVED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "public"."ledger_kind" AS ENUM('COMMISSION_DUE', 'CANCELLATION_FEE_SHARE', 'SETTLEMENT', 'ADJUSTMENT');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('CASH', 'UPI', 'ONLINE');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('PENDING', 'RECORDED_BY_MECHANIC', 'CONFIRMED_BY_CUSTOMER', 'SETTLED', 'DISPUTED', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'REFUNDED');--> statement-breakpoint
CREATE TYPE "public"."quotation_item_kind" AS ENUM('PART', 'LABOUR', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."quotation_status" AS ENUM('SUBMITTED', 'APPROVED', 'REJECTED', 'EXPIRED', 'WITHDRAWN');--> statement-breakpoint
CREATE TYPE "public"."rejection_outcome" AS ENUM('VISIT_FEE_ONLY', 'CONVERT_TO_TOWING');--> statement-breakpoint
CREATE TABLE "complaints" (
	"id" uuid PRIMARY KEY NOT NULL,
	"booking_id" uuid,
	"raised_by_user_id" uuid,
	"raised_by_guest_id" uuid,
	"category" text NOT NULL,
	"description" text NOT NULL,
	"status" "complaint_status" DEFAULT 'OPEN' NOT NULL,
	"assigned_admin_id" uuid,
	"resolution" text,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "complaints_author_ck" CHECK (num_nonnulls("complaints"."raised_by_user_id", "complaints"."raised_by_guest_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "mechanic_ledger_entries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"mechanic_id" uuid NOT NULL,
	"booking_id" uuid,
	"payment_id" uuid,
	"kind" "ledger_kind" NOT NULL,
	"amount_paise" bigint NOT NULL,
	"memo" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"payment_id" uuid NOT NULL,
	"from_status" "payment_status",
	"to_status" "payment_status" NOT NULL,
	"actor_type" "actor_type" NOT NULL,
	"actor_id" uuid,
	"reason" text,
	"payload" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"booking_id" uuid NOT NULL,
	"method" "payment_method",
	"status" "payment_status" DEFAULT 'PENDING' NOT NULL,
	"amount_paise" bigint NOT NULL,
	"recorded_amount_paise" bigint,
	"breakdown" jsonb NOT NULL,
	"upi_reference" text,
	"recorded_at" timestamp with time zone,
	"confirmed_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	"auto_confirmed" boolean DEFAULT false NOT NULL,
	"provider" text,
	"provider_payment_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_amount_ck" CHECK ("payments"."amount_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "quotation_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"quotation_id" uuid NOT NULL,
	"kind" "quotation_item_kind" NOT NULL,
	"description" text NOT NULL,
	"quantity" integer NOT NULL,
	"unit_price_paise" bigint NOT NULL,
	"line_total_paise" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quotation_items_qty_ck" CHECK ("quotation_items"."quantity" > 0 AND "quotation_items"."unit_price_paise" >= 0),
	CONSTRAINT "quotation_items_total_ck" CHECK ("quotation_items"."line_total_paise" = "quotation_items"."quantity" * "quotation_items"."unit_price_paise")
);
--> statement-breakpoint
CREATE TABLE "quotations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"booking_id" uuid NOT NULL,
	"version_no" smallint NOT NULL,
	"status" "quotation_status" DEFAULT 'SUBMITTED' NOT NULL,
	"subtotal_paise" bigint NOT NULL,
	"total_paise" bigint NOT NULL,
	"note" text,
	"expires_at" timestamp with time zone NOT NULL,
	"responded_at" timestamp with time zone,
	"rejection_outcome" "rejection_outcome",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quotations_total_ck" CHECK ("quotations"."total_paise" >= 0 AND "quotations"."subtotal_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "reviews" (
	"id" uuid PRIMARY KEY NOT NULL,
	"booking_id" uuid NOT NULL,
	"mechanic_id" uuid NOT NULL,
	"author_user_id" uuid,
	"author_guest_id" uuid,
	"rating" smallint NOT NULL,
	"comment" text,
	"hidden_at" timestamp with time zone,
	"hidden_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reviews_booking_uq" UNIQUE("booking_id"),
	CONSTRAINT "reviews_rating_ck" CHECK ("reviews"."rating" BETWEEN 1 AND 5),
	CONSTRAINT "reviews_author_ck" CHECK (num_nonnulls("reviews"."author_user_id", "reviews"."author_guest_id") = 1)
);
--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "billing_mode" "billing_mode" DEFAULT 'STANDARD' NOT NULL;--> statement-breakpoint
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_raised_by_user_id_users_id_fk" FOREIGN KEY ("raised_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_raised_by_guest_id_guest_contacts_id_fk" FOREIGN KEY ("raised_by_guest_id") REFERENCES "public"."guest_contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_assigned_admin_id_users_id_fk" FOREIGN KEY ("assigned_admin_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mechanic_ledger_entries" ADD CONSTRAINT "mechanic_ledger_entries_mechanic_id_mechanic_profiles_id_fk" FOREIGN KEY ("mechanic_id") REFERENCES "public"."mechanic_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mechanic_ledger_entries" ADD CONSTRAINT "mechanic_ledger_entries_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mechanic_ledger_entries" ADD CONSTRAINT "mechanic_ledger_entries_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mechanic_ledger_entries" ADD CONSTRAINT "mechanic_ledger_entries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_quotation_id_quotations_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "public"."quotations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_mechanic_id_mechanic_profiles_id_fk" FOREIGN KEY ("mechanic_id") REFERENCES "public"."mechanic_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_author_user_id_users_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_author_guest_id_guest_contacts_id_fk" FOREIGN KEY ("author_guest_id") REFERENCES "public"."guest_contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_hidden_by_users_id_fk" FOREIGN KEY ("hidden_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "complaints_status_ix" ON "complaints" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_commission_once_uq" ON "mechanic_ledger_entries" USING btree ("payment_id","kind") WHERE "mechanic_ledger_entries"."kind" = 'COMMISSION_DUE';--> statement-breakpoint
CREATE INDEX "ledger_mechanic_ix" ON "mechanic_ledger_entries" USING btree ("mechanic_id","created_at");--> statement-breakpoint
CREATE INDEX "payment_events_payment_ix" ON "payment_events" USING btree ("payment_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_one_live_uq" ON "payments" USING btree ("booking_id") WHERE "payments"."status" NOT IN ('FAILED', 'REFUNDED');--> statement-breakpoint
CREATE UNIQUE INDEX "payments_provider_uq" ON "payments" USING btree ("provider","provider_payment_id");--> statement-breakpoint
CREATE INDEX "payments_status_ix" ON "payments" USING btree ("status");--> statement-breakpoint
CREATE INDEX "quotation_items_quote_ix" ON "quotation_items" USING btree ("quotation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "quotations_version_uq" ON "quotations" USING btree ("booking_id","version_no");--> statement-breakpoint
CREATE UNIQUE INDEX "quotations_one_open_uq" ON "quotations" USING btree ("booking_id") WHERE "quotations"."status" = 'SUBMITTED';--> statement-breakpoint
CREATE INDEX "reviews_mechanic_ix" ON "reviews" USING btree ("mechanic_id");--> statement-breakpoint
CREATE TRIGGER quotations_set_updated_at BEFORE UPDATE ON "quotations"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER quotation_items_set_updated_at BEFORE UPDATE ON "quotation_items"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER payments_set_updated_at BEFORE UPDATE ON "payments"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER reviews_set_updated_at BEFORE UPDATE ON "reviews"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER complaints_set_updated_at BEFORE UPDATE ON "complaints"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER payment_events_append_only BEFORE UPDATE OR DELETE ON "payment_events"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER mechanic_ledger_entries_append_only BEFORE UPDATE OR DELETE ON "mechanic_ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
