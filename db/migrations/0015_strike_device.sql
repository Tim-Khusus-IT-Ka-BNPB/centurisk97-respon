-- What the desk is told of a strike's sender: the browser and phone it named, and roughly where its address is and on whose network.
ALTER TABLE "strike" ADD COLUMN "device" text;--> statement-breakpoint
ALTER TABLE "strike" ADD COLUMN "area" text;--> statement-breakpoint
ALTER TABLE "strike" ADD COLUMN "network" text;