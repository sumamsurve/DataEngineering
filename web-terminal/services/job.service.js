// services/job.service.js
// All business logic for creating, updating, deleting and running jobs.

const { spawn } = require("child_process");
const Job = require("../models/job.model");
const Log = require("../models/log.model");

/**
 * Create a new job.
 */
async function createJob({ name, description, workspace, command, cronExpression, enabled }) {
  const job = new Job({
    name,
    description,
    workspace: workspace || "devops",
    command: command || "",
    cronExpression: cronExpression || "",
    enabled: enabled !== undefined ? enabled : true,
  });
  await job.save();
  return job;
}

/**
 * Update an existing job by ID.
 */
async function updateJob(id, updates) {
  const job = await Job.findByIdAndUpdate(id, updates, {
    new: true,
    runValidators: true,
  });
  return job;
}

/**
 * Delete a job by ID.
 */
async function deleteJob(id) {
  await Job.findByIdAndDelete(id);
}

/**
 * Get all jobs from the database.
 */
async function getAllJobs() {
  return Job.find().sort({ createdAt: -1 });
}

/**
 * Get one job by ID.
 */
async function getJobById(id) {
  return Job.findById(id);
}

/**
 * Execute a job "task".
 * For this CLI scheduler we assume the job's "script" is a batch file or command
 * stored in the description, or for now we just echo the job name.
 *
 * In a real system, you would store a command path or script location on the job
 * document and execute that here.
 */
async function runJobNow(job) {
  const startTime = new Date();

  return new Promise((resolve) => {
    // Example implementation:
    // - if description looks like a path ending with .bat, run it
    // - otherwise just echo the job name as a placeholder

    let command = "cmd.exe";
    let args;

    if (job.description && job.description.toLowerCase().endsWith(".bat")) {
      args = ["/c", job.description];
    } else {
      args = ["/c", `echo Running job: ${job.name}`];
    }

    const child = spawn(command, args, {
      shell: false,
    });

    let output = "";
    let errorOutput = "";

    child.stdout.on("data", (data) => {
      output += data.toString();
      process.stdout.write(data.toString());
    });

    child.stderr.on("data", (data) => {
      errorOutput += data.toString();
      process.stderr.write(data.toString());
    });

    child.on("close", async (code) => {
      const success = code === 0;
      const message = success
        ? output || "Job finished successfully."
        : errorOutput || `Job exited with code ${code}`;

      await Log.create({
        jobId: job._id,
        runAt: startTime,
        status: success ? "success" : "failed",
        message,
      });

      resolve({ success, message });
    });
  });
}

module.exports = {
  createJob,
  updateJob,
  deleteJob,
  getAllJobs,
  getJobById,
  runJobNow,
};

