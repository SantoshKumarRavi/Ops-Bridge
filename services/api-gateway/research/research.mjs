import express from "express";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { MongoClient } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { mkdir } from "node:fs/promises";

const roles = ["Engineering", "Design", "Product"];
const panel = Array.from({ length: 10000 }, (_, i) => ({
  id: "P" + String(i + 1).padStart(5, "0"),
  role: roles[i % 3],
  years: (i * 7 + 8) % 16,
  optedIn: i % 17 !== 16,
}));

// A tiny nearest-centroid text classifier. Each training phrase has unit weight.
const examples = {
  Performance: [
    "slow loading time wait delay lag",
    "speed fast response load faster seconds timeout",
  ],
  Usability: [
    "confusing navigation hard find menu buttons",
    "easy simple layout clear steps interface search",
  ],
  Reliability: [
    "crash failed error retry broken bug",
    "lost data duplicate save failure crashes",
  ],
  Pricing: [
    "expensive price subscription budget cost",
    "cheap pricing affordable fees paid plan",
  ],
};
function vector(text) {
  const terms = new Map();
  for (const word of text.toLowerCase().match(/[a-z]+/g) ?? [])
    terms.set(word, (terms.get(word) ?? 0) + 1);
  const length = Math.hypot(...terms.values()) || 1;
  return new Map([...terms].map(([word, n]) => [word, n / length]));
}
const model = Object.entries(examples).map(([theme, phrases]) => {
  const centroid = new Map();
  for (const phrase of phrases)
    for (const [word, n] of vector(phrase))
      centroid.set(word, (centroid.get(word) ?? 0) + n);
  const length = Math.hypot(...centroid.values());
  return { theme, centroid, length };
});
function classify(text) {
  const words = vector(text);
  let best = 0,
    label = "Other";
  for (const { theme, centroid, length } of model) {
    let score = 0;
    for (const [word, n] of words)
      score += (n * (centroid.get(word) ?? 0)) / length;
    if (score > best) {
      best = score;
      label = theme;
    }
  }
  return label;
}
const probes = {
  Performance: "Where did you notice a delay or a change in speed?",
  Usability: "Which step felt most or least intuitive, and why?",
  Reliability: "What happened to your work after that?",
  Pricing: "What would make the price feel fair?",
  Other: "Can you describe a specific example and its impact?",
};
const valid = (v, min, max) =>
  typeof v === "string" && v.trim().length >= min && v.length <= max;
const integer = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const filter = (s) => ({
  role: s.role,
  years: { $gte: s.years },
  optedIn: true,
});
async function migrateHostedStudies(db, password) {
  const marker = db.collection("deployment_migrations");
  const existing = await marker.findOne({ _id: "render-research-v1" });
  if (existing) return;
  const headers = { Authorization: "Basic " + Buffer.from("demo:" + password).toString("base64") };
  const origin = "https://opsbridge-research.onrender.com";
  async function get(path) {
    const response = await fetch(origin + path, { headers, redirect: "error", signal: AbortSignal.timeout(90000) });
    if (!response.ok) throw new Error("Previous Research Studio is unavailable for migration");
    return response.json();
  }
  const previous = await get("/health");
  if (previous.storage !== "temporary-mongodb") {
    throw new Error("Expected the previous Research Studio container before migrating");
  }
  const listed = await get("/research-api/studies");
  if (!Array.isArray(listed) || listed.length > 1000) throw new Error("Unexpected study list");
  let count = 0;
  for (const item of listed) {
    if (!/^[0-9a-f-]{36}$/.test(item._id)) throw new Error("Unexpected study ID");
    const { candidates, ...study } = await get("/research-api/studies/" + item._id);
    if (study._id !== item._id || !Array.isArray(study.members)) throw new Error("Unexpected study document");
    study.created = new Date(study.created);
    for (const member of study.members) {
      for (const key of ["joined", "submitted"]) if (member[key]) member[key] = new Date(member[key]);
      if (member.credit?.at) member.credit.at = new Date(member.credit.at);
    }
    await db.collection("studies").replaceOne({ _id: study._id }, study, { upsert: true });
    const restored = await db.collection("studies").findOne({ _id: study._id });
    if (JSON.stringify(restored) !== JSON.stringify(study)) {
      throw new Error("Research study contents differ after copy");
    }
    count += 1;
  }
  const latest = await get("/research-api/studies");
  if (listed.map(s => s._id).sort().join() !== latest.map(s => s._id).sort().join()) {
    throw new Error("The previous study list changed during migration");
  }
  const copied = await db.collection("studies").countDocuments({ _id: { $in: listed.map(s => s._id) } });
  if (copied !== count) throw new Error("Research migration count mismatch");
  await marker.insertOne({ _id: "render-research-v1", count, copiedAt: new Date() });
  console.log("Managed research migration verified", count, "studies");
}

export async function start({ directory, port = 0, assets } = {}) {
  if (directory) await mkdir(directory, { recursive: true });
  const hosted = process.env.HOSTED_RESEARCH === "true";
  const remote = hosted && process.env.RESEARCH_MONGODB_URI;
  const password = process.env.PORTFOLIO_PASSWORD;
  const hostname = process.env.RENDER_EXTERNAL_HOSTNAME;
  if (hosted && (!hostname || !password || password.length < 16)) {
    throw new Error("The hosted research service requires a hostname and password.");
  }
  const mongo = remote ? null : await MongoMemoryServer.create({
    instance: {
      launchTimeout: 90000,
      ...(hosted ? {args:["--wiredTigerCacheSizeGB","0.25","--setParameter","diagnosticDataCollectionEnabled=false"]} : {}),
      dbPath: directory,
      storageEngine: "wiredTiger",
      ip: "127.0.0.1",
    },
  });
  const client = new MongoClient(remote || mongo.getUri(), {maxPoolSize: 6});
  let server;
  async function close() {
    if (server) await new Promise((resolve) => server.close(resolve));
    await client.close();
    await mongo?.stop({ doCleanup: !directory });
  }
  try {
    const db = client.db("research");
    const people = db.collection("panel"),
      studies = db.collection("studies");
    if (remote && process.env.RESEARCH_MIGRATE_FROM_LEGACY === "true") await migrateHostedStudies(db, password);
    await people.createIndex({ id: 1 }, { unique: true });
    await people.createIndex({ role: 1, optedIn: 1, years: 1, id: 1 });
    if ((await people.countDocuments()) !== panel.length) {
      await people.bulkWrite(
        panel.map((p) => ({
          updateOne: {
            filter: { id: p.id },
            update: { $set: p },
            upsert: true,
          },
        })),
      );
    }
    const app = express();
    app.disable("x-powered-by");
    if (hosted) {
      const expected = Buffer.from("Basic " + Buffer.from("demo:" + password).toString("base64"));
      app.get("/health", async (_req,res) => {
        await db.command({ping:1});
        res.json({status:"ok",storage:remote ? "managed-mongodb" : "temporary-mongodb"});
      });
      app.use((req,res,next) => {
        const auth = Buffer.from(req.get("authorization") || "");
        if (auth.length !== expected.length || !timingSafeEqual(auth, expected)) {
          return res.set("WWW-Authenticate",'Basic realm="OpsBridge research"').sendStatus(401);
        }
        if (req.method === "POST" && req.headers.origin !== "https://" + hostname) return res.sendStatus(403);
        res.set("Content-Security-Policy","default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'");
        res.set("X-Content-Type-Options","nosniff");
        next();
      });
      app.get("/", (_req,res)=>res.redirect("/research.html"));
    }
    app.use((req, res, next) => {
      if (
        req.hostname !== (hosted ? hostname : "127.0.0.1") ||
        (req.headers.origin &&
          req.headers.origin !== (hosted ? "https://" + hostname : "http://" + req.headers.host))
      )
        return res.sendStatus(403);
      if (req.method === "POST" && !req.is("application/json"))
        return res.sendStatus(415);
      res.set("Cache-Control", "no-store");
      next();
    });
    app.use(express.json({ limit: "12kb" }));
    const api = express.Router();
    app.use("/research-api", api);
    api.get("/studies", async (req, res) =>
      res.json(
        await studies
          .find({}, { projection: { members: 0 } })
          .sort({ created: -1 })
          .toArray(),
      ),
    );
    api.post("/studies", async (req, res) => {
      const { title, role, years, limit, reward, question, screen } =
        req.body ?? {};
      if (
        !valid(title, 3, 90) ||
        !roles.includes(role) ||
        !integer(years, 0, 15) ||
        !integer(limit, 1, 100) ||
        !integer(reward, 1, 500) ||
        !valid(question, 5, 300) ||
        !valid(screen, 5, 200)
      )
        return res
          .status(400)
          .json({ error: "Check the study criteria and questions." });
      const study = {
        _id: randomUUID(),
        created: new Date(),
        title,
        role,
        years,
        limit,
        reward,
        question,
        screen,
        members: [],
      };
      study.matches = await people.countDocuments(filter(study));
      await studies.insertOne(study);
      res.status(201).json(study);
    });
    api.use("/studies/:id", async (req, res, next) => {
      const s = await studies.findOne({ _id: req.params.id });
      if (!s) return res.status(404).json({ error: "Study not found." });
      res.locals.study = s;
      next();
    });
    api.get("/studies/:id", async (req, res) => {
      const s = res.locals.study;
      const candidates = await people
        .find(
          { ...filter(s), id: { $nin: s.members.map((m) => m.id) } },
          { projection: { _id: 0 } },
        )
        .sort({ years: -1, id: -1 })
        .limit(12)
        .toArray();
      res.json({ ...s, candidates });
    });
    api.post("/studies/:id/:action", async (req, res) => {
      const s = res.locals.study,
        key = { _id: s._id },
        action = req.params.action;
      const { id, answer, eligible } = req.body ?? {};
      if (!/^P\d{5}$/.test(typeof id === "string" ? id : ""))
        return res.status(400).json({ error: "Invalid panel ID." });
      const conflict = (error) => res.status(409).json({ error });
      let updated;
      if (action === "enroll") {
        if (eligible !== true || !(await people.findOne({ ...filter(s), id })))
          return res
            .status(422)
            .json({ error: "Screened out. No seat reserved." });
        // The membership and quota predicates are checked inside the same atomic write.
        updated = await studies.updateOne(
          {
            ...key,
            "members.id": { $ne: id },
            $expr: { $lt: [{ $size: "$members" }, "$limit"] },
          },
          { $push: { members: { id, stage: "enrolled", joined: new Date() } } },
        );
      } else {
        const m = s.members.find((p) => p.id === id);
        if (!m) return conflict("Enroll this participant first.");
        let from, changes;
        if (action === "approve") {
          from = "review";
          changes = {
            stage: "credited",
            credit: {
              reference: s._id + "/" + id,
              usd: s.reward,
              at: new Date(),
            },
          };
        } else if (action === "answer" || action === "follow") {
          if (!valid(answer, 10, 1000))
            return res
              .status(400)
              .json({ error: "Use 10 to 1,000 characters." });
          if (action === "answer") {
            from = "enrolled";
            changes = {
              stage: "follow",
              answer,
              probe: probes[classify(answer)],
            };
          } else {
            from = "follow";
            changes = {
              stage: "review",
              follow: answer,
              theme: classify(m.answer + " " + answer),
              submitted: new Date(),
            };
          }
        } else return res.status(404).json({ error: "Unknown action." });
        updated = await studies.updateOne(
          { ...key, members: { $elemMatch: { id, stage: from } } },
          {
            $set: Object.fromEntries(
              Object.entries(changes).map(([k, v]) => ["members.$." + k, v]),
            ),
          },
        );
      }
      const current = await studies.findOne(key, {
        projection: { members: { $elemMatch: { id } } },
      });
      const member = current.members?.[0];
      if (!updated.modifiedCount) {
        if (!member) return conflict("Study full. No seats left.");
        if (
          (action === "approve" && !member.credit) ||
          (["answer", "follow"].includes(action) && member[action] !== answer)
        )
          return conflict(
            "This step is unavailable or already has a different response.",
          );
      }
      res.json({ member, replayed: !updated.modifiedCount });
    });
    api.use((req, res) => res.sendStatus(404));
    if (assets) app.use(express.static(assets));
    app.use((err, req, res, next) =>
      res
        .status(err.status ?? 500)
        .json({
          error: err.status ? "Invalid request." : "Database operation failed.",
        }),
    );
    server = await new Promise((resolve, reject) => {
      const listener = app
        .listen(port, hosted ? "0.0.0.0" : "127.0.0.1", () => resolve(listener))
        .on("error", reject);
    });
    return { close, url: "http://127.0.0.1:" + server.address().port };
  } catch (err) {
    await close();
    throw err;
  }
}
