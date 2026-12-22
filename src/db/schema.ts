import { pgTable, uuid, text, integer, timestamp } from "drizzle-orm/pg-core";
export const jobs = pgTable("swap_jobs", {
  id: uuid("id").primaryKey(),
  state: text("state").notNull(),
  frame: integer("frame").notNull(),
  total: integer("total").notNull(),
  updated: timestamp("updated").notNull().defaultNow(),
});
