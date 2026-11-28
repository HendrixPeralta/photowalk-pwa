CREATE TABLE "room_ratings" (
	"photo_id" text NOT NULL,
	"user_id" text NOT NULL,
	"stars" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "room_ratings_photo_id_user_id_pk" PRIMARY KEY("photo_id","user_id"),
	CONSTRAINT "room_ratings_stars_check" CHECK ("room_ratings"."stars" between 1 and 5)
);
--> statement-breakpoint
ALTER TABLE "room_ratings" ADD CONSTRAINT "room_ratings_photo_id_room_photos_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."room_photos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_ratings" ADD CONSTRAINT "room_ratings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "room_ratings_user_idx" ON "room_ratings" USING btree ("user_id");