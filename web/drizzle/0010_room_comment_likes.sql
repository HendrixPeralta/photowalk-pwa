CREATE TABLE "room_comment_likes" (
	"comment_id" text NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "room_comment_likes_comment_id_user_id_pk" PRIMARY KEY("comment_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "room_comment_likes" ADD CONSTRAINT "room_comment_likes_comment_id_room_comments_id_fk" FOREIGN KEY ("comment_id") REFERENCES "public"."room_comments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_comment_likes" ADD CONSTRAINT "room_comment_likes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "room_comment_likes_user_idx" ON "room_comment_likes" USING btree ("user_id");