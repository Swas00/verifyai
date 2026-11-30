process.env.JWT_SECRET = "test-secret";
process.env.LOGIN_RATE_LIMIT = "1000";
const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const bcrypt = require("bcrypt");
const { startMongo } = require("./helpers");

let mongo, app, adminTok, officerTok;

test.before(async () => {
  mongo = await startMongo();
  app = require("../app");
  const Officer = require("../models/Officer");
  const hash = await bcrypt.hash("pw12345", 4);
  await Officer.create([
    { name: "A", email: "a@x.io", passwordHash: hash, role: "admin" },
    { name: "O", email: "o@x.io", passwordHash: hash, role: "officer" },
  ]);
  const login = async (email) => (await request(app).post("/api/auth/login").send({ email, password: "pw12345" })).body.token;
  adminTok = await login("a@x.io");
  officerTok = await login("o@x.io");
});
test.after(() => mongo.stop());

const as = (tok) => ({ Authorization: `Bearer ${tok}` });

test("non-admins and anonymous callers are blocked", async () => {
  await request(app).get("/api/blacklist").expect(401);
  await request(app).get("/api/blacklist").set(as(officerTok)).expect(403);
  await request(app).post("/api/blacklist").set(as(officerTok)).send({ surname: "X", date_of_birth: "900101" }).expect(403);
});

test("create normalises surname + DOB; validation and duplicates are rejected", async () => {
  const r = await request(app).post("/api/blacklist").set(as(adminTok))
    .send({ surname: " baldwin ", date_of_birth: "1990-03-23", reason: "r" }).expect(201);
  assert.strictEqual(r.body.surname, "BALDWIN");
  assert.strictEqual(r.body.date_of_birth, "900323");
  await request(app).post("/api/blacklist").set(as(adminTok)).send({ surname: "", date_of_birth: "900323" }).expect(400);
  await request(app).post("/api/blacklist").set(as(adminTok)).send({ surname: "A", date_of_birth: "901345" }).expect(400);
  await request(app).post("/api/blacklist").set(as(adminTok)).send({ surname: "A", date_of_birth: "nope" }).expect(400);
  await request(app).post("/api/blacklist").set(as(adminTok)).send({ surname: "baldwin", date_of_birth: "900323" }).expect(409);
});

test("list, search, update, delete", async () => {
  await request(app).post("/api/blacklist").set(as(adminTok)).send({ surname: "SMITH", date_of_birth: "850505" }).expect(201);
  let list = await request(app).get("/api/blacklist").set(as(adminTok)).expect(200);
  assert.strictEqual(list.body.total, 2);
  list = await request(app).get("/api/blacklist?q=smi").set(as(adminTok)).expect(200);
  assert.deepStrictEqual(list.body.entries.map((e) => e.surname), ["SMITH"]);
  await request(app).get("/api/blacklist?q=.*").set(as(adminTok)).expect(200).expect((r) => assert.strictEqual(r.body.total, 0));

  const id = list.body.entries[0]._id;
  const upd = await request(app).put(`/api/blacklist/${id}`).set(as(adminTok))
    .send({ surname: "SMYTH", date_of_birth: "850505", reason: "x" }).expect(200);
  assert.strictEqual(upd.body.surname, "SMYTH");
  // moving onto an existing entry's identity is a conflict
  await request(app).put(`/api/blacklist/${id}`).set(as(adminTok)).send({ surname: "BALDWIN", date_of_birth: "900323" }).expect(409);

  await request(app).delete(`/api/blacklist/${id}`).set(as(adminTok)).expect(204);
  await request(app).delete(`/api/blacklist/${id}`).set(as(adminTok)).expect(404);
  await request(app).put("/api/blacklist/not-an-id").set(as(adminTok)).send({ surname: "A", date_of_birth: "900101" }).expect(404);
});
