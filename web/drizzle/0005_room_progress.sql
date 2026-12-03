CREATE TABLE "room_progress" (
	"room_id" text NOT NULL,
	"user_id" text NOT NULL,
	"theme_id" text NOT NULL,
	"title" text NOT NULL,
	"challenges" text[] NOT NULL,
	"done" boolean[] NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "room_progress_room_id_user_id_pk" PRIMARY KEY("room_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "room_progress" ADD CONSTRAINT "room_progress_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_progress" ADD CONSTRAINT "room_progress_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "room_progress_user_idx" ON "room_progress" USING btree ("user_id");