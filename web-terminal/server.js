const express = require("express");
const http = require("http");
const socketIo = require("socket.io");
const pty = require("node-pty");
const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");

const {
  createJob,
  updateJob,
  deleteJob,
  getAllJobs,
  getJobById,
  runJobNow,
} = require("./services/job.service");
const {
  scheduleJob,
  cancelScheduledJob,
  loadAndScheduleJobs,
} = require("./scheduler/scheduler");

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

app.use(express.static("public"));
app.use(express.json());

// Base directories for command prompt sessions and automation scripts.
// DevOps uses C:\MCP Fabric\devops, Snowflakes uses C:\snowflakes\snowflakes.
const DEVOPS_ROOT = path.join("C:", "MCP Fabric");
const SNOWFLAKE_ROOT = path.join("C:", "snowflakes");
const DEVOPS_DIR = path.join(DEVOPS_ROOT, "devops");
const SNOWFLAKE_DIR = path.join(SNOWFLAKE_ROOT, "snowflakes");
const DEVOPS_ROOT_BAT = path.join(DEVOPS_ROOT, "devopscommand.bat");
const DEVOPS_LOCAL_BAT = path.join(DEVOPS_DIR, "devops.bat");

function ensureWorkspace() {
  try {
    // DevOps structure
    if (!fs.existsSync(DEVOPS_ROOT)) {
      fs.mkdirSync(DEVOPS_ROOT, { recursive: true });
    }

    if (!fs.existsSync(DEVOPS_DIR)) {
      fs.mkdirSync(DEVOPS_DIR, { recursive: true });
    }

    // Snowflakes structure
    if (!fs.existsSync(SNOWFLAKE_ROOT)) {
      fs.mkdirSync(SNOWFLAKE_ROOT, { recursive: true });
    }
    if (!fs.existsSync(SNOWFLAKE_DIR)) {
      fs.mkdirSync(SNOWFLAKE_DIR, { recursive: true });
    }

    // Root-level DevOps script (optional)
    if (!fs.existsSync(DEVOPS_ROOT_BAT)) {
      fs.writeFileSync(
        DEVOPS_ROOT_BAT,
        `@echo off\r\n` +
          `echo DevOps automation script placeholder.\r\n` +
          `echo Configure this file (devopscommand.bat) with your real commands.\r\n`
      );
    }

    // devops.bat inside MCP Fabric\devops - simple placeholder
    if (!fs.existsSync(DEVOPS_LOCAL_BAT)) {
      fs.writeFileSync(
        DEVOPS_LOCAL_BAT,
        `@echo off\r\n` + `rem Add your DevOps commands here.\r\n`
      );
    }

    const SNOWFLAKE_BAT = path.join(SNOWFLAKE_DIR, "snowflake.bat");
    if (!fs.existsSync(SNOWFLAKE_BAT)) {
      fs.writeFileSync(
        SNOWFLAKE_BAT,
        `@echo off\r\n` + `rem Add your Snowflake commands here.\r\n`
      );
    }
  } catch (err) {
    console.error("Failed to prepare DevOps/Snowflakes workspace:", err);
  }
}

// -------- REST API for Job management (Mongo + Scheduler) ----------

// Get all jobs
app.get("/api/jobs", async (_req, res) => {
  try {
    const jobs = await getAllJobs();
    res.json(jobs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get job by name (helper for UI)
app.get("/api/jobs/by-name/:name", async (req, res) => {
  try {
    const name = req.params.name;
    const jobs = await getAllJobs();
    const job = jobs.find((j) => j.name === name);
    if (!job) {
      return res.status(404).json({ error: "Job not found" });
    }
    res.json(job);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create job
app.post("/api/jobs", async (req, res) => {
  try {
    const job = await createJob(req.body);
    await scheduleJob(job);
    res.status(201).json(job);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Update job
app.put("/api/jobs/:id", async (req, res) => {
  try {
    const job = await updateJob(req.params.id, req.body);
    if (!job) {
      return res.status(404).json({ error: "Job not found" });
    }
    await scheduleJob(job);
    res.json(job);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Delete job
app.delete("/api/jobs/:id", async (req, res) => {
  try {
    const id = req.params.id;
    cancelScheduledJob(id);
    await deleteJob(id);
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Run job now
app.post("/api/jobs/:id/run", async (req, res) => {
  try {
    const job = await getJobById(req.params.id);
    if (!job) {
      return res.status(404).json({ error: "Job not found" });
    }
    const result = await runJobNow(job);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

io.on("connection", (socket) => {
  // Ensure MCP Fabric workspace exists each time a client connects
  ensureWorkspace();

  // Decide which workspace this terminal should use (devops or snowflakes)
  const workspace =
    (socket.handshake && socket.handshake.query && socket.handshake.query.workspace) ||
    "devops";

  let cwd = DEVOPS_DIR;
  if (workspace === "snowflakes") {
    cwd = SNOWFLAKE_DIR;
  }

  // Use Windows Command Prompt with working directory rooted in the chosen workspace
  const shell = pty.spawn("cmd.exe", [], {
    name: "xterm-color",
    cwd,
    env: process.env,
  });

  // Prefill " cd.." directly after the prompt (same line)
  setTimeout(() => {
    try {
      shell.write(" cd..");
    } catch (e) {
      // ignore if shell is already closed
    }
  }, 700);

  shell.onData((data) => {
    socket.emit("output", data);
  });

  socket.on("input", (data) => {
    shell.write(data);
  });

  socket.on("disconnect", () => {
    shell.kill();
  });

});

// -------- Start Mongo + Scheduler + HTTP server ----------

const MONGO_URI =
  process.env.MONGO_URI ||
  "mongodb+srv://sheyinsivadasan_db_user:eOt7Ip3WodR0O08Q@cluster0.julmtm7.mongodb.net/job_scheduler_cli?retryWrites=true&w=majority&appName=Cluster0";

/** Create default DevOps and Snowflakes jobs when no jobs exist (new user/machine). */
async function ensureDefaultJobs() {
  const jobs = await getAllJobs();
  if (jobs.length > 0) return;

  await createJob({
    name: "DevOps",
    description: "DevOps job pipeline",
    workspace: "devops",
    command: "devops.bat",
    cronExpression: "",
    enabled: true,
  });
  await createJob({
    name: "Snowflakes",
    description: "Snowflake data loads",
    workspace: "snowflakes",
    command: "snowflake.bat",
    cronExpression: "",
    enabled: true,
  });
  console.log("[Server] Created default jobs for new user/machine: DevOps, Snowflakes.");
}

async function start() {
  try {
    await mongoose.connect(MONGO_URI);
    console.log("Connected to MongoDB.");

    await ensureDefaultJobs();
    await loadAndScheduleJobs();

    const PORT = 3001;
    server.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error("Failed to start server:", err);
    process.exit(1);
  }
}

start();