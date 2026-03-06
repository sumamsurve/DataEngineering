// scheduler/scheduler.js
// Central place to register and manage cron jobs based on Job documents.

const cron = require("node-cron");
const Job = require("../models/job.model");
const { runJobNow } = require("../services/job.service");

// Keep a map of jobId -> cron task so we can reschedule / cancel.
const scheduledTasks = new Map();

/**
 * Schedule a single job based on its cron expression and enabled flag.
 * If a job already has a scheduled task, it will be stopped and replaced.
 */
async function scheduleJob(job) {
  const id = job._id.toString();

  // Stop any existing task for this job.
  const existing = scheduledTasks.get(id);
  if (existing) {
    existing.stop();
    scheduledTasks.delete(id);
  }

  if (!job.enabled || !job.cronExpression) {
    return;
  }

  if (!cron.validate(job.cronExpression)) {
    console.warn(
      `Job "${job.name}" has invalid cron expression "${job.cronExpression}". Skipping scheduling.`
    );
    return;
  }

  const task = cron.schedule(job.cronExpression, async () => {
    console.log(`\n[Scheduler] Running job: ${job.name} (${id}) at ${new Date().toISOString()}`);
    try {
      await runJobNow(job);
    } catch (err) {
      console.error(`[Scheduler] Error running job "${job.name}":`, err.message);
    }
  });

  scheduledTasks.set(id, task);
}

/**
 * Cancel a scheduled job if it exists.
 */
function cancelScheduledJob(jobId) {
  const id = jobId.toString();
  const existing = scheduledTasks.get(id);
  if (existing) {
    existing.stop();
    scheduledTasks.delete(id);
  }
}

/**
 * Load all enabled jobs from the DB and schedule them.
 */
async function loadAndScheduleJobs() {
  const jobs = await Job.find({ enabled: true, cronExpression: { $ne: "" } });
  for (const job of jobs) {
    await scheduleJob(job);
  }
  console.log(`[Scheduler] Loaded and scheduled ${jobs.length} job(s).`);
}

module.exports = {
  scheduleJob,
  cancelScheduledJob,
  loadAndScheduleJobs,
};

