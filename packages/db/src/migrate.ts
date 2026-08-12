import { migrate } from "drizzle-orm/postgres-js/migrator";
import { closeDb, getDb } from "./index";

await migrate(getDb(), { migrationsFolder: new URL("../migrations", import.meta.url).pathname });
await closeDb();

