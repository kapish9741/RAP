CREATE TYPE "public"."document_kind" AS ENUM('ID_PROOF', 'DRIVING_LICENSE', 'VEHICLE_RC', 'SHOP_PHOTO', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."document_review_status" AS ENUM('PENDING', 'ACCEPTED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "public"."vehicle_type" AS ENUM('BIKE', 'CAR');--> statement-breakpoint
CREATE TYPE "public"."verification_status" AS ENUM('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'SUSPENDED');--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"actor_user_id" uuid,
	"actor_role" text NOT NULL,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid,
	"before" jsonb,
	"after" jsonb,
	"ip" text,
	"user_agent" text,
	"request_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customer_profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"consent_version" text NOT NULL,
	"consent_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "equipment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name_en" text NOT NULL,
	"name_hi" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "equipment_code_uq" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "mechanic_availability" (
	"id" uuid PRIMARY KEY NOT NULL,
	"mechanic_id" uuid NOT NULL,
	"day_of_week" smallint NOT NULL,
	"start_local" time NOT NULL,
	"end_local" time NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mechanic_availability_day_ck" CHECK ("mechanic_availability"."day_of_week" BETWEEN 0 AND 6),
	CONSTRAINT "mechanic_availability_window_ck" CHECK ("mechanic_availability"."start_local" < "mechanic_availability"."end_local")
);
--> statement-breakpoint
CREATE TABLE "mechanic_documents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"mechanic_id" uuid NOT NULL,
	"kind" "document_kind" NOT NULL,
	"storage_key" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"sha256" text NOT NULL,
	"review_status" "document_review_status" DEFAULT 'PENDING' NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mechanic_documents_size_ck" CHECK ("mechanic_documents"."size_bytes" > 0 AND "mechanic_documents"."size_bytes" <= 10485760)
);
--> statement-breakpoint
CREATE TABLE "mechanic_equipment" (
	"mechanic_id" uuid NOT NULL,
	"equipment_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mechanic_equipment_mechanic_id_equipment_id_pk" PRIMARY KEY("mechanic_id","equipment_id")
);
--> statement-breakpoint
CREATE TABLE "mechanic_profiles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"display_name" text NOT NULL,
	"phone_e164" text,
	"photo_key" text,
	"verification_status" "verification_status" DEFAULT 'DRAFT' NOT NULL,
	"rejection_reason" text,
	"submitted_at" timestamp with time zone,
	"reviewed_at" timestamp with time zone,
	"reviewed_by" uuid,
	"aadhaar_masked" text,
	"own_vehicle_desc" text,
	"own_vehicle_reg" text,
	"base_location" geography(Point, 4326),
	"service_radius_m" integer DEFAULT 10000 NOT NULL,
	"rating_avg" numeric(3, 2) DEFAULT '0' NOT NULL,
	"rating_count" integer DEFAULT 0 NOT NULL,
	"last_assigned_at" timestamp with time zone,
	"is_flagged" boolean DEFAULT false NOT NULL,
	"is_simulated" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mechanic_profiles_user_uq" UNIQUE("user_id"),
	CONSTRAINT "mechanic_profiles_radius_ck" CHECK ("mechanic_profiles"."service_radius_m" BETWEEN 1000 AND 30000),
	CONSTRAINT "mechanic_profiles_aadhaar_ck" CHECK ("mechanic_profiles"."aadhaar_masked" IS NULL OR "mechanic_profiles"."aadhaar_masked" ~ '^XXXX-XXXX-[0-9]{4}$'),
	CONSTRAINT "mechanic_profiles_phone_ck" CHECK ("mechanic_profiles"."phone_e164" IS NULL OR "mechanic_profiles"."phone_e164" ~ '^\+91[6-9][0-9]{9}$')
);
--> statement-breakpoint
CREATE TABLE "mechanic_skills" (
	"mechanic_id" uuid NOT NULL,
	"skill_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mechanic_skills_mechanic_id_skill_id_pk" PRIMARY KEY("mechanic_id","skill_id")
);
--> statement-breakpoint
CREATE TABLE "mechanic_vehicle_types" (
	"mechanic_id" uuid NOT NULL,
	"vehicle_type" "vehicle_type" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mechanic_vehicle_types_mechanic_id_vehicle_type_pk" PRIMARY KEY("mechanic_id","vehicle_type")
);
--> statement-breakpoint
CREATE TABLE "skills" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name_en" text NOT NULL,
	"name_hi" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "skills_code_uq" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "vehicles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"vehicle_type" "vehicle_type" NOT NULL,
	"make" text NOT NULL,
	"model" text NOT NULL,
	"reg_number" text,
	"colour" text,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mechanic_availability" ADD CONSTRAINT "mechanic_availability_mechanic_id_mechanic_profiles_id_fk" FOREIGN KEY ("mechanic_id") REFERENCES "public"."mechanic_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mechanic_documents" ADD CONSTRAINT "mechanic_documents_mechanic_id_mechanic_profiles_id_fk" FOREIGN KEY ("mechanic_id") REFERENCES "public"."mechanic_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mechanic_documents" ADD CONSTRAINT "mechanic_documents_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mechanic_equipment" ADD CONSTRAINT "mechanic_equipment_mechanic_id_mechanic_profiles_id_fk" FOREIGN KEY ("mechanic_id") REFERENCES "public"."mechanic_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mechanic_equipment" ADD CONSTRAINT "mechanic_equipment_equipment_id_equipment_id_fk" FOREIGN KEY ("equipment_id") REFERENCES "public"."equipment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mechanic_profiles" ADD CONSTRAINT "mechanic_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mechanic_profiles" ADD CONSTRAINT "mechanic_profiles_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mechanic_skills" ADD CONSTRAINT "mechanic_skills_mechanic_id_mechanic_profiles_id_fk" FOREIGN KEY ("mechanic_id") REFERENCES "public"."mechanic_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mechanic_skills" ADD CONSTRAINT "mechanic_skills_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mechanic_vehicle_types" ADD CONSTRAINT "mechanic_vehicle_types_mechanic_id_mechanic_profiles_id_fk" FOREIGN KEY ("mechanic_id") REFERENCES "public"."mechanic_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_logs_entity_ix" ON "audit_logs" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "audit_logs_actor_ix" ON "audit_logs" USING btree ("actor_user_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_created_ix" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "mechanic_availability_slot_uq" ON "mechanic_availability" USING btree ("mechanic_id","day_of_week","start_local");--> statement-breakpoint
CREATE INDEX "mechanic_documents_mechanic_ix" ON "mechanic_documents" USING btree ("mechanic_id");--> statement-breakpoint
CREATE INDEX "mechanic_profiles_status_ix" ON "mechanic_profiles" USING btree ("verification_status");--> statement-breakpoint
CREATE INDEX "vehicles_owner_ix" ON "vehicles" USING btree ("owner_user_id") WHERE "vehicles"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "mechanic_profiles_base_location_gix" ON "mechanic_profiles" USING gist ("base_location");
--> statement-breakpoint
CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
--> statement-breakpoint
CREATE TRIGGER customer_profiles_set_updated_at BEFORE UPDATE ON "customer_profiles"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER vehicles_set_updated_at BEFORE UPDATE ON "vehicles"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER skills_set_updated_at BEFORE UPDATE ON "skills"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER equipment_set_updated_at BEFORE UPDATE ON "equipment"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER mechanic_profiles_set_updated_at BEFORE UPDATE ON "mechanic_profiles"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER mechanic_documents_set_updated_at BEFORE UPDATE ON "mechanic_documents"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER mechanic_skills_set_updated_at BEFORE UPDATE ON "mechanic_skills"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER mechanic_equipment_set_updated_at BEFORE UPDATE ON "mechanic_equipment"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER mechanic_vehicle_types_set_updated_at BEFORE UPDATE ON "mechanic_vehicle_types"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER mechanic_availability_set_updated_at BEFORE UPDATE ON "mechanic_availability"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
