CREATE TABLE "room_walk_ticks" (
	"walk_id" text NOT NULL,
	"user_id" text NOT NULL,
	"done" boolean[] NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "room_walk_ticks_walk_id_user_id_pk" PRIMARY KEY("walk_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "room_walks" (
	"id" text PRIMARY KEY NOT NULL,
	"room_id" text NOT NULL,
	"starter_id" text NOT NULL,
	"theme_id" text NOT NULL,
	"title" text NOT NULL,
	"brief" text DEFAULT '' NOT NULL,
	"challenges" text[] NOT NULL,
	"picks" integer[] NOT NULL,
	"duration_min" integer NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "room_walks_room_id_unique" UNIQUE("room_id")
);
--> statement-breakpoint
ALTER TABLE "room_walk_ticks" ADD CONSTRAINT "room_walk_ticks_walk_id_room_walks_id_fk" FOREIGN KEY ("walk_id") REFERENCES "public"."room_walks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_walk_ticks" ADD CONSTRAINT "room_walk_ticks_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_walks" ADD CONSTRAINT "room_walks_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_walks" ADD CONSTRAINT "room_walks_starter_id_user_id_fk" FOREIGN KEY ("starter_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "room_walk_ticks_user_idx" ON "room_walk_ticks" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "room_walks_starter_idx" ON "room_walks" USING btree ("starter_id");