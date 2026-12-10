CREATE TABLE "activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"actor" text NOT NULL,
	"verb" text NOT NULL,
	"summary" text NOT NULL,
	"why" text,
	"source" text,
	"entity_type" text,
	"entity_id" text,
	"application_id" uuid,
	"data" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"question" text NOT NULL,
	"answer" text,
	"application_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"search_id" uuid,
	"status" text DEFAULT 'new' NOT NULL,
	"status_reason" text,
	"status_at" timestamp with time zone DEFAULT now(),
	"score" integer,
	"fit" jsonb,
	"commute_min" integer,
	"resume_doc_id" uuid,
	"cover_letter_doc_id" uuid,
	"cover_letter" text,
	"method" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"applied_at" timestamp with time zone,
	"apply_log" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"form_answers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"last_email_at" timestamp with time zone,
	"next_step" text,
	"notes" text,
	"forced" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "blocklist" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"domain" text,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "boards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"platform" text NOT NULL,
	"slug" text NOT NULL,
	"company_name" text NOT NULL,
	"domain" text,
	"countries" text[] DEFAULT '{}' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"last_fetched_at" timestamp with time zone,
	"last_error" text,
	"job_count" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"domain" text,
	"website" text,
	"linkedin_url" text,
	"logo_url" text,
	"industry" text,
	"headcount" integer,
	"description" text,
	"is_agency" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "companies_domain_unique" UNIQUE("domain")
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"application_id" uuid,
	"kind" text NOT NULL,
	"filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"size" integer NOT NULL,
	"data" "bytea" NOT NULL,
	"text_content" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "emails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"message_id" text NOT NULL,
	"thread_id" text,
	"from_addr" text,
	"from_name" text,
	"subject" text,
	"snippet" text,
	"body" text,
	"received_at" timestamp with time zone,
	"kind" text,
	"summary" text,
	"application_id" uuid,
	"labelled" boolean DEFAULT false NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"needs_reply" boolean DEFAULT false NOT NULL,
	"details" jsonb,
	"handled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "interviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"application_id" uuid,
	"title" text NOT NULL,
	"kind" text DEFAULT 'interview' NOT NULL,
	"start_at" timestamp with time zone,
	"end_at" timestamp with time zone,
	"location" text,
	"join_url" text,
	"with_whom" text,
	"prep" text,
	"notes" text,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"company_id" uuid,
	"company_name" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"location" text,
	"latitude" real,
	"longitude" real,
	"workplace" text,
	"employment" text[] DEFAULT '{}' NOT NULL,
	"seniority" text,
	"salary_min" integer,
	"salary_max" integer,
	"salary_currency" text,
	"salary_text" text,
	"url" text,
	"apply_url" text,
	"platform" text,
	"easy_apply" boolean,
	"skills" text[] DEFAULT '{}' NOT NULL,
	"posted_at" timestamp with time zone,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"raw" jsonb
);
--> statement-breakpoint
CREATE TABLE "profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"first_name" text,
	"last_name" text,
	"email" text,
	"phone" text,
	"city" text,
	"postcode" text,
	"country" text,
	"linkedin_url" text,
	"github_url" text,
	"portfolio_url" text,
	"headline" text,
	"right_to_work" text,
	"needs_sponsorship" boolean,
	"notice_period" text,
	"available_from" text,
	"salary_expectation" text,
	"day_rate" text,
	"permanent_ok" boolean DEFAULT true NOT NULL,
	"contract_ok" boolean DEFAULT false NOT NULL,
	"temp_ok" boolean DEFAULT false NOT NULL,
	"eeo" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"resume" jsonb,
	"resume_doc_id" uuid,
	"extra_facts" text,
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "searches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"priority" integer DEFAULT 1 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"titles" text[] DEFAULT '{}' NOT NULL,
	"exclude_titles" text[] DEFAULT '{}' NOT NULL,
	"must_mention" text[] DEFAULT '{}' NOT NULL,
	"exclude_mentions" text[] DEFAULT '{}' NOT NULL,
	"workplace" text[] DEFAULT '{"remote"}' NOT NULL,
	"country" text DEFAULT 'US' NOT NULL,
	"locations" text[] DEFAULT '{}' NOT NULL,
	"max_commute_min" integer,
	"min_salary" integer,
	"min_day_rate" integer,
	"min_score" integer,
	"employment" text[] DEFAULT '{}' NOT NULL,
	"seniority" text[] DEFAULT '{}' NOT NULL,
	"max_age_days" integer DEFAULT 30 NOT NULL,
	"per_run" integer DEFAULT 40 NOT NULL,
	"notes" text,
	"resume" jsonb,
	"last_run_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"assignee" text DEFAULT 'human' NOT NULL,
	"kind" text DEFAULT 'todo' NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"status" text DEFAULT 'todo' NOT NULL,
	"priority" integer DEFAULT 2 NOT NULL,
	"application_id" uuid,
	"answer_id" uuid,
	"email_id" uuid,
	"due_at" timestamp with time zone,
	"result" text,
	"done_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_settings" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"auto_apply" boolean DEFAULT false NOT NULL,
	"daily_cap" integer,
	"company_cooldown_days" integer DEFAULT 30 NOT NULL,
	"min_score" integer DEFAULT 60 NOT NULL,
	"apply_from" integer DEFAULT 8 NOT NULL,
	"apply_to" integer DEFAULT 20 NOT NULL,
	"timezone" text,
	"search_every_hours" integer DEFAULT 6 NOT NULL,
	"review_companies" text[] DEFAULT '{}' NOT NULL,
	"cover_letter" text DEFAULT 'when_asked' NOT NULL,
	"tailor_resume" boolean DEFAULT true NOT NULL,
	"email_label" text DEFAULT 'Job Applications' NOT NULL,
	"email_archive" boolean DEFAULT true NOT NULL,
	"keep_important_in_inbox" boolean DEFAULT true NOT NULL,
	"agencies_ok" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"role" text DEFAULT 'owner' NOT NULL,
	"disabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "answers" ADD CONSTRAINT "answers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_search_id_searches_id_fk" FOREIGN KEY ("search_id") REFERENCES "public"."searches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocklist" ADD CONSTRAINT "blocklist_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emails" ADD CONSTRAINT "emails_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interviews" ADD CONSTRAINT "interviews_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "searches" ADD CONSTRAINT "searches_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activities_user_created" ON "activities" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "answers_user" ON "answers" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "applications_user_job" ON "applications" USING btree ("user_id","job_id");--> statement-breakpoint
CREATE INDEX "applications_user_status" ON "applications" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "blocklist_user" ON "blocklist" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "boards_platform_slug" ON "boards" USING btree ("platform","slug");--> statement-breakpoint
CREATE INDEX "documents_user" ON "documents" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "documents_app" ON "documents" USING btree ("application_id");--> statement-breakpoint
CREATE UNIQUE INDEX "emails_user_message" ON "emails" USING btree ("user_id","message_id");--> statement-breakpoint
CREATE INDEX "interviews_user" ON "interviews" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_source_ext" ON "jobs" USING btree ("source","external_id");--> statement-breakpoint
CREATE INDEX "jobs_company" ON "jobs" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "searches_user" ON "searches" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "tasks_user_status" ON "tasks" USING btree ("user_id","status");