import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgres://athleteos:athleteos@localhost:5432/athleteos";

const client = postgres(databaseUrl, { max: 5, prepare: false });

export const db = drizzle(client, { schema });
export type Db = typeof db;
