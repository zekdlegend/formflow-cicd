const express = require("express");
const { Pool } = require("pg");

const app = express();
app.use(express.json());

const pool = new Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

async function initDb(retries = 20) {
  for (let i = 0; i < retries; i++) {
    try {
      await pool.query(`CREATE TABLE IF NOT EXISTS submissions (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT now()
      )`);
      console.log("Database ready");
      return;
    } catch (e) {
      console.log(`DB not ready (${i + 1}/${retries}): ${e.message}`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error("Database never became ready");
}

// Health check: really talks to the database
app.get("/api/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", database: "reachable" });
  } catch (e) {
    res.status(503).json({ status: "error", database: "unreachable" });
  }
});

// Answers: "what exact version is running right now?"
app.get("/api/version", (req, res) => {
  res.json({ version: process.env.APP_VERSION || "unknown" });
});

app.get("/api/submissions", async (req, res) => {
  const r = await pool.query("SELECT * FROM submissions ORDER BY id DESC LIMIT 20");
  res.json(r.rows);
});

app.post("/api/submissions", async (req, res) => {
  const { name, message } = req.body || {};
  if (!name || !message) return res.status(400).json({ error: "name and message required" });
  const r = await pool.query(
    "INSERT INTO submissions (name, message) VALUES ($1, $2) RETURNING *",
    [name, message]
  );
  res.status(201).json(r.rows[0]);
});

initDb()
  .then(() => app.listen(3000, () => console.log("Backend listening on 3000")))
  .catch((e) => { console.error(e); process.exit(1); });
