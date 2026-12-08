CREATE TYPE "public"."actor_type" AS ENUM('USER', 'GUEST', 'SYSTEM', 'ADMIN');--> statement-breakpoint
CREATE TYPE "public"."booking_kind" AS ENUM('ROADSIDE', 'TOWING');--> statement-breakpoint
CREATE TYPE "public"."booking_status" AS ENUM('ASSIGNED', 'EN_ROUTE', 'ARRIVED', 'IN_SERVICE', 'VEHICLE_LOADED', 'IN_TRANSIT_TO_GARAGE', 'DELIVERED', 'COMPLETED', 'CLOSED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_MECHANIC', 'CANCELLED_BY_ADMIN', 'CUSTOMER_UNREACHABLE', 'DISPUTED');--> statement-breakpoint
CREATE TYPE "public"."eta_source" AS ENUM('ROUTED', 'APPROX');--> statement-breakpoint
CREATE TYPE "public"."idempotency_status" AS ENUM('IN_PROGRESS', 'DONE');--> statement-breakpoint
CREATE TYPE "public"."offer_status" AS ENUM('PENDING', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'SUPERSEDED');--> statement-breakpoint
CREATE TYPE "public"."request_status" AS ENUM('CREATED', 'SEARCHING', 'ASSIGNED', 'NO_MECHANIC_FOUND', 'CANCELLED_BY_CUSTOMER');--> statement-breakpoint
CREATE TABLE "category_required_equipment" (
	"category_id" uuid NOT NULL,
	"equipment_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "category_required_equipment_category_id_equipment_id_pk" PRIMARY KEY("category_id","equipment_id")
);
--> statement-breakpoint
CREATE TABLE "category_required_skills" (
	"category_id" uuid NOT NULL,
	"skill_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "category_required_skills_category_id_skill_id_pk" PRIMARY KEY("category_id","skill_id")
);
--> statement-breakpoint
CREATE TABLE "category_vehicle_types" (
	"category_id" uuid NOT NULL,
	"vehicle_type" "vehicle_type" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "category_vehicle_types_category_id_vehicle_type_pk" PRIMARY KEY("category_id","vehicle_type")
);
--> statement-breakpoint
CREATE TABLE "platform_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pricing_rules" (
	"id" uuid PRIMARY KEY NOT NULL,
	"category_id" uuid NOT NULL,
	"vehicle_type" "vehicle_type" NOT NULL,
	"base_fee_paise" bigint NOT NULL,
	"visit_fee_paise" bigint NOT NULL,
	"per_km_paise" bigint DEFAULT 0 NOT NULL,
	"included_km" integer DEFAULT 0 NOT NULL,
	"night_surcharge_bps" integer DEFAULT 0 NOT NULL,
	"night_start_local" text DEFAULT '22:00' NOT NULL,
	"night_end_local" text DEFAULT '06:00' NOT NULL,
	"cancellation_fee_paise" bigint DEFAULT 0 NOT NULL,
	"cancellation_grace_s" integer DEFAULT 120 NOT NULL,
	"commission_bps" integer DEFAULT 0 NOT NULL,
	"effective_from" timestamp with time zone DEFAULT now() NOT NULL,
	"effective_to" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pricing_rules_amounts_ck" CHECK ("pricing_rules"."base_fee_paise" >= 0 AND "pricing_rules"."visit_fee_paise" >= 0 AND "pricing_rules"."per_km_paise" >= 0 AND "pricing_rules"."cancellation_fee_paise" >= 0 AND "pricing_rules"."included_km" >= 0),
	CONSTRAINT "pricing_rules_visit_ck" CHECK ("pricing_rules"."visit_fee_paise" <= "pricing_rules"."base_fee_paise"),
	CONSTRAINT "pricing_rules_bps_ck" CHECK ("pricing_rules"."night_surcharge_bps" BETWEEN 0 AND 10000 AND "pricing_rules"."commission_bps" BETWEEN 0 AND 5000),
	CONSTRAINT "pricing_rules_night_ck" CHECK ("pricing_rules"."night_start_local" ~ '^[0-2][0-9]:[0-5][0-9]$' AND "pricing_rules"."night_end_local" ~ '^[0-2][0-9]:[0-5][0-9]$')
);
--> statement-breakpoint
CREATE TABLE "service_categories" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name_en" text NOT NULL,
	"name_hi" text NOT NULL,
	"description_en" text NOT NULL,
	"description_hi" text NOT NULL,
	"is_roadside_completable" boolean NOT NULL,
	"requires_towing" boolean NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_categories_code_uq" UNIQUE("code"),
	CONSTRAINT "service_categories_kind_ck" CHECK (NOT ("service_categories"."is_roadside_completable" AND "service_categories"."requires_towing"))
);
--> statement-breakpoint
CREATE TABLE "booking_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"booking_id" uuid NOT NULL,
	"from_status" "booking_status",
	"to_status" "booking_status" NOT NULL,
	"actor_type" "actor_type" NOT NULL,
	"actor_id" uuid,
	"reason" text,
	"payload" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bookings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"service_request_id" uuid NOT NULL,
	"accepted_offer_id" uuid,
	"mechanic_id" uuid NOT NULL,
	"customer_user_id" uuid,
	"guest_contact_id" uuid,
	"kind" "booking_kind" NOT NULL,
	"status" "booking_status" DEFAULT 'ASSIGNED' NOT NULL,
	"start_pin" char(4) NOT NULL,
	"pin_attempts" smallint DEFAULT 0 NOT NULL,
	"pin_locked_at" timestamp with time zone,
	"pin_verified_at" timestamp with time zone,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	"en_route_at" timestamp with time zone,
	"arrived_at" timestamp with time zone,
	"service_started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"cancellation_fee_paise" bigint DEFAULT 0 NOT NULL,
	"geo_unverified" boolean DEFAULT false NOT NULL,
	"is_simulated" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bookings_accepted_offer_uq" UNIQUE("accepted_offer_id"),
	CONSTRAINT "bookings_owner_ck" CHECK (num_nonnulls("bookings"."customer_user_id", "bookings"."guest_contact_id") = 1),
	CONSTRAINT "bookings_pin_ck" CHECK ("bookings"."start_pin" ~ '^[0-9]{4}$')
);
--> statement-breakpoint
CREATE TABLE "dispatch_offers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"service_request_id" uuid NOT NULL,
	"dispatch_round_id" uuid,
	"mechanic_id" uuid NOT NULL,
	"dispatch_attempt" smallint NOT NULL,
	"status" "offer_status" DEFAULT 'PENDING' NOT NULL,
	"rank" smallint NOT NULL,
	"score" real NOT NULL,
	"distance_m" integer NOT NULL,
	"eta_s" integer NOT NULL,
	"eta_source" "eta_source" NOT NULL,
	"est_earnings_paise" bigint NOT NULL,
	"offered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"responded_at" timestamp with time zone,
	"reject_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dispatch_rounds" (
	"id" uuid PRIMARY KEY NOT NULL,
	"service_request_id" uuid NOT NULL,
	"dispatch_attempt" smallint NOT NULL,
	"round_no" smallint NOT NULL,
	"radius_m" integer NOT NULL,
	"candidates_found" integer NOT NULL,
	"offers_made" integer NOT NULL,
	"outcome" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"id" uuid PRIMARY KEY NOT NULL,
	"scope" text NOT NULL,
	"key" text NOT NULL,
	"request_hash" text NOT NULL,
	"status" "idempotency_status" DEFAULT 'IN_PROGRESS' NOT NULL,
	"response_status" integer,
	"response_body" jsonb,
	"expires_at" timestamp with time zone DEFAULT now() + interval '24 hours' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_request_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"service_request_id" uuid NOT NULL,
	"from_status" "request_status",
	"to_status" "request_status" NOT NULL,
	"actor_type" "actor_type" NOT NULL,
	"actor_id" uuid,
	"reason" text,
	"payload" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"customer_user_id" uuid,
	"guest_contact_id" uuid,
	"contact_name" text NOT NULL,
	"contact_phone_e164" text NOT NULL,
	"vehicle_type" "vehicle_type" NOT NULL,
	"vehicle_id" uuid,
	"category_id" uuid NOT NULL,
	"description" text,
	"pickup_location" geography(Point, 4326) NOT NULL,
	"pickup_accuracy_m" integer,
	"landmark" text,
	"dropoff_location" geography(Point, 4326),
	"dropoff_label" text,
	"status" "request_status" DEFAULT 'CREATED' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"dispatch_attempt" smallint DEFAULT 1 NOT NULL,
	"current_radius_m" integer,
	"pricing_rule_id" uuid NOT NULL,
	"price_estimate" jsonb NOT NULL,
	"parent_booking_id" uuid,
	"search_started_at" timestamp with time zone,
	"assigned_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"is_simulated" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_requests_owner_ck" CHECK (num_nonnulls("service_requests"."customer_user_id", "service_requests"."guest_contact_id") = 1),
	CONSTRAINT "service_requests_phone_ck" CHECK ("service_requests"."contact_phone_e164" ~ '^\+91[6-9][0-9]{9}$')
);
--> statement-breakpoint
ALTER TABLE "category_required_equipment" ADD CONSTRAINT "category_required_equipment_category_id_service_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."service_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_required_equipment" ADD CONSTRAINT "category_required_equipment_equipment_id_equipment_id_fk" FOREIGN KEY ("equipment_id") REFERENCES "public"."equipment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_required_skills" ADD CONSTRAINT "category_required_skills_category_id_service_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."service_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_required_skills" ADD CONSTRAINT "category_required_skills_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_vehicle_types" ADD CONSTRAINT "category_vehicle_types_category_id_service_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."service_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD CONSTRAINT "platform_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pricing_rules" ADD CONSTRAINT "pricing_rules_category_id_service_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."service_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pricing_rules" ADD CONSTRAINT "pricing_rules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_events" ADD CONSTRAINT "booking_events_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_service_request_id_service_requests_id_fk" FOREIGN KEY ("service_request_id") REFERENCES "public"."service_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_accepted_offer_id_dispatch_offers_id_fk" FOREIGN KEY ("accepted_offer_id") REFERENCES "public"."dispatch_offers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_mechanic_id_mechanic_profiles_id_fk" FOREIGN KEY ("mechanic_id") REFERENCES "public"."mechanic_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_customer_user_id_users_id_fk" FOREIGN KEY ("customer_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_guest_contact_id_guest_contacts_id_fk" FOREIGN KEY ("guest_contact_id") REFERENCES "public"."guest_contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dispatch_offers" ADD CONSTRAINT "dispatch_offers_service_request_id_service_requests_id_fk" FOREIGN KEY ("service_request_id") REFERENCES "public"."service_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dispatch_offers" ADD CONSTRAINT "dispatch_offers_dispatch_round_id_dispatch_rounds_id_fk" FOREIGN KEY ("dispatch_round_id") REFERENCES "public"."dispatch_rounds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dispatch_offers" ADD CONSTRAINT "dispatch_offers_mechanic_id_mechanic_profiles_id_fk" FOREIGN KEY ("mechanic_id") REFERENCES "public"."mechanic_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dispatch_rounds" ADD CONSTRAINT "dispatch_rounds_service_request_id_service_requests_id_fk" FOREIGN KEY ("service_request_id") REFERENCES "public"."service_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_request_events" ADD CONSTRAINT "service_request_events_service_request_id_service_requests_id_fk" FOREIGN KEY ("service_request_id") REFERENCES "public"."service_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_customer_user_id_users_id_fk" FOREIGN KEY ("customer_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_guest_contact_id_guest_contacts_id_fk" FOREIGN KEY ("guest_contact_id") REFERENCES "public"."guest_contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_category_id_service_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."service_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_pricing_rule_id_pricing_rules_id_fk" FOREIGN KEY ("pricing_rule_id") REFERENCES "public"."pricing_rules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pricing_rules_live_uq" ON "pricing_rules" USING btree ("category_id","vehicle_type") WHERE "pricing_rules"."effective_to" IS NULL;--> statement-breakpoint
CREATE INDEX "booking_events_booking_ix" ON "booking_events" USING btree ("booking_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "bookings_active_request_uq" ON "bookings" USING btree ("service_request_id") WHERE "bookings"."status" IN ('ASSIGNED', 'EN_ROUTE', 'ARRIVED', 'IN_SERVICE', 'VEHICLE_LOADED', 'IN_TRANSIT_TO_GARAGE', 'DELIVERED');--> statement-breakpoint
CREATE UNIQUE INDEX "bookings_active_mechanic_uq" ON "bookings" USING btree ("mechanic_id") WHERE "bookings"."status" IN ('ASSIGNED', 'EN_ROUTE', 'ARRIVED', 'IN_SERVICE', 'VEHICLE_LOADED', 'IN_TRANSIT_TO_GARAGE', 'DELIVERED');--> statement-breakpoint
CREATE INDEX "bookings_mechanic_ix" ON "bookings" USING btree ("mechanic_id","created_at");--> statement-breakpoint
CREATE INDEX "bookings_status_ix" ON "bookings" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "dispatch_offers_once_uq" ON "dispatch_offers" USING btree ("service_request_id","dispatch_attempt","mechanic_id");--> statement-breakpoint
CREATE UNIQUE INDEX "dispatch_offers_one_pending_uq" ON "dispatch_offers" USING btree ("mechanic_id") WHERE "dispatch_offers"."status" = 'PENDING';--> statement-breakpoint
CREATE UNIQUE INDEX "dispatch_offers_one_accepted_uq" ON "dispatch_offers" USING btree ("service_request_id","dispatch_attempt") WHERE "dispatch_offers"."status" = 'ACCEPTED';--> statement-breakpoint
CREATE INDEX "dispatch_offers_status_expiry_ix" ON "dispatch_offers" USING btree ("status","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "dispatch_rounds_uq" ON "dispatch_rounds" USING btree ("service_request_id","dispatch_attempt","round_no");--> statement-breakpoint
CREATE UNIQUE INDEX "idempotency_keys_uq" ON "idempotency_keys" USING btree ("scope","key");--> statement-breakpoint
CREATE INDEX "idempotency_keys_expiry_ix" ON "idempotency_keys" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "service_request_events_request_ix" ON "service_request_events" USING btree ("service_request_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "service_requests_active_phone_uq" ON "service_requests" USING btree ("contact_phone_e164") WHERE "service_requests"."is_active";--> statement-breakpoint
CREATE UNIQUE INDEX "service_requests_active_customer_uq" ON "service_requests" USING btree ("customer_user_id") WHERE "service_requests"."is_active";--> statement-breakpoint
CREATE INDEX "service_requests_status_ix" ON "service_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "service_requests_created_ix" ON "service_requests" USING btree ("created_at");--> statement-breakpoint
CREATE TRIGGER service_categories_set_updated_at BEFORE UPDATE ON "service_categories"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER category_vehicle_types_set_updated_at BEFORE UPDATE ON "category_vehicle_types"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER category_required_skills_set_updated_at BEFORE UPDATE ON "category_required_skills"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER category_required_equipment_set_updated_at BEFORE UPDATE ON "category_required_equipment"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER pricing_rules_set_updated_at BEFORE UPDATE ON "pricing_rules"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER platform_settings_set_updated_at BEFORE UPDATE ON "platform_settings"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER service_requests_set_updated_at BEFORE UPDATE ON "service_requests"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER dispatch_rounds_set_updated_at BEFORE UPDATE ON "dispatch_rounds"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER dispatch_offers_set_updated_at BEFORE UPDATE ON "dispatch_offers"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER bookings_set_updated_at BEFORE UPDATE ON "bookings"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER idempotency_keys_set_updated_at BEFORE UPDATE ON "idempotency_keys"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER service_request_events_append_only BEFORE UPDATE OR DELETE ON "service_request_events"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER booking_events_append_only BEFORE UPDATE OR DELETE ON "booking_events"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
--> statement-breakpoint
CREATE INDEX "service_requests_pickup_gix" ON "service_requests" USING gist ("pickup_location");
--> statement-breakpoint
-- Foreign keys deferred from earlier phases until their target tables existed.
ALTER TABLE "guest_access_tokens" ADD CONSTRAINT "guest_access_tokens_service_request_id_fk"
  FOREIGN KEY ("service_request_id") REFERENCES "service_requests"("id");
--> statement-breakpoint
ALTER TABLE "mechanic_locations" ADD CONSTRAINT "mechanic_locations_booking_id_fk"
  FOREIGN KEY ("booking_id") REFERENCES "bookings"("id");
--> statement-breakpoint
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_parent_booking_id_fk"
  FOREIGN KEY ("parent_booking_id") REFERENCES "bookings"("id");
