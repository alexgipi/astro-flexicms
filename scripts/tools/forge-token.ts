import config from "../../flexicms.config";
import { getCollection, getDb, ensureSchema } from "@flexicms/core/collections";
import { signToken } from "@flexicms/core/auth/jwt";
import { normalizeAuth } from "@flexicms/core/auth/fields";
import { ensureSessionsTable, createSession } from "@flexicms/core/auth/sessions";
import { randomUUID } from "node:crypto";

await ensureSchema();
const adminCol = getCollection("users");
if (!adminCol?.auth) throw new Error("users collection con auth no encontrada");
const db = getDb();
const list = await db.list(adminCol.slug, { limit: 1, where: {} });
if (list.length === 0) throw new Error("no hay usuarios");
const user = list[0];
const auth = normalizeAuth(adminCol.auth);

const sid = randomUUID();
await ensureSessionsTable(db);
await createSession(db, {
  userId: String(user.id),
  collection: adminCol.slug,
  sid,
  expiration: new Date(Date.now() + auth.tokenExpiration * 1000),
});

const token = await signToken({
  collection: adminCol,
  user,
  tokenExpiration: auth.tokenExpiration,
  sid,
  config,
});
console.log(JSON.stringify({ id: user.id, sid, token }));
process.exit(0);