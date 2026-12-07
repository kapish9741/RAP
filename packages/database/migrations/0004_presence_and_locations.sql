CREATE TYPE "public"."location_flag_kind" AS ENUM('TELEPORT', 'LOW_ACCURACY', 'OUT_OF_REGION', 'CLOCK_SKEW');--> statement-breakpoint
CREATE TYPE "public"."presence_end_reason" AS ENUM('MANUAL', 'TTL_EXPIRED', 'ADMIN', 'SUSPENDED');--> statement-breakpoint
CREATE TABLE "mechanic_location_flags" (
	"id" uuid PRIMARY KEY NOT NULL,
	"mechanic_id" uuid NOT NULL,
	"kind" "location_flag_kind" NOT NULL,
	"details" jsonb NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mechanic_locations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"mechanic_id" uuid NOT NULL,
	"booking_id" uuid,
	"location" geography(Point, 4326) NOT NULL,
	"accuracy_m" integer NOT NULL,
	"speed_mps" real,
	"heading" real,
	"recorded_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mechanic_presence_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"mechanic_id" uuid NOT NULL,
	"online_at" timestamp with time zone DEFAULT now() NOT NULL,
	"offline_at" timestamp with time zone,
	"offline_reason" "presence_end_reason",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mechanic_profiles" ADD COLUMN "last_location" geography(Point, 4326);--> statement-breakpoint
ALTER TABLE "mechanic_profiles" ADD COLUMN "last_location_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "mechanic_profiles" ADD COLUMN "last_location_accuracy_m" integer;--> statement-breakpoint
ALTER TABLE "mechanic_location_flags" ADD CONSTRAINT "mechanic_location_flags_mechanic_id_mechanic_profiles_id_fk" FOREIGN KEY ("mechanic_id") REFERENCES "public"."mechanic_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mechanic_location_flags" ADD CONSTRAINT "mechanic_location_flags_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mechanic_locations" ADD CONSTRAINT "mechanic_locations_mechanic_id_mechanic_profiles_id_fk" FOREIGN KEY ("mechanic_id") REFERENCES "public"."mechanic_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mechanic_presence_sessions" ADD CONSTRAINT "mechanic_presence_sessions_mechanic_id_mechanic_profiles_id_fk" FOREIGN KEY ("mechanic_id") REFERENCES "public"."mechanic_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mechanic_location_flags_mechanic_ix" ON "mechanic_location_flags" USING btree ("mechanic_id","created_at");--> statement-breakpoint
CREATE INDEX "mechanic_locations_booking_ix" ON "mechanic_locations" USING btree ("booking_id","recorded_at");--> statement-breakpoint
CREATE INDEX "mechanic_locations_received_ix" ON "mechanic_locations" USING btree ("received_at");--> statement-breakpoint
CREATE UNIQUE INDEX "mechanic_presence_open_uq" ON "mechanic_presence_sessions" USING btree ("mechanic_id") WHERE "mechanic_presence_sessions"."offline_at" IS NULL;--> statement-breakpoint
CREATE INDEX "mechanic_presence_online_ix" ON "mechanic_presence_sessions" USING btree ("online_at");--> statement-breakpoint
-- Proximity search only ever looks at approved mechanics (architecture §6.4).
CREATE INDEX "mechanic_profiles_last_location_gix" ON "mechanic_profiles" USING gist ("last_location") WHERE "verification_status" = 'APPROVED';
--> statement-breakpoint
CREATE TRIGGER mechanic_presence_sessions_set_updated_at BEFORE UPDATE ON "mechanic_presence_sessions"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER mechanic_location_flags_set_updated_at BEFORE UPDATE ON "mechanic_location_flags"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
