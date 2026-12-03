CREATE TABLE "room_likes" (
	"photo_id" text NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "room_likes_photo_id_user_id_pk" PRIMARY KEY("photo_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "room_likes" ADD CONSTRAINT "room_likes_photo_id_room_photos_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."room_photos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_likes" ADD CONSTRAINT "room_likes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "room_likes_user_idx" ON "room_likes" USING btree ("user_id");