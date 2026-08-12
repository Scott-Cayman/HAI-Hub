import { sql } from "drizzle-orm";
import { closeDb, getDb } from "./index";

await getDb().execute(sql`select 1`);
await closeDb();

