// Give or take a role: bun scripts/role.ts grant|revoke <email> [admin]
// Reads MONGO_URI / MONGO_DB from the environment (source ~/.c4c-api.env first).
import { MongoClient } from "mongodb";
const [action, email, role = "admin"] = process.argv.slice(2);
if (!["grant", "revoke"].includes(action ?? "") || !email) throw new Error("usage: bun scripts/role.ts grant|revoke <email> [admin]");
const mongo = await new MongoClient(process.env.MONGO_URI!).connect();
const db = mongo.db(process.env.MONGO_DB ?? "c4c");
const user = await db.collection<any>("users").findOne({ email: email.toLowerCase() });
if (!user) throw new Error(`No account for ${email}. They need to sign up on the site first.`);
if (action === "grant") await db.collection("user_roles").updateOne({ user_id: user._id, role }, { $setOnInsert: { user_id: user._id, role, created_at: new Date() } }, { upsert: true });
else await db.collection("user_roles").deleteOne({ user_id: user._id, role });
console.log(`${action === "grant" ? "granted" : "revoked"} ${role} for ${email}`);
await mongo.close();
