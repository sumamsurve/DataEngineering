// app.js
// Entry point for the CLI-based Job Scheduler.
//
// Usage:
//   node app.js
//
// Dependencies you need to install:
//   npm install mongoose inquirer@8 node-cron
//
// This file wires together:
// - MongoDB connection
// - Job models/services
// - Scheduler (node-cron)
// - Inquirer-based CLI menu

const mongoose = require("mongoose");
const inquirer = require("inquirer");

const {
  createJob,
  updateJob,
  deleteJob,
  getAllJobs,
  getJobById,
  runJobNow,
} = require("./services/job.service");
const { scheduleJob, cancelScheduledJob, loadAndScheduleJobs } = require("./scheduler/scheduler");

// Connection string for local MongoDB. Adjust if needed.
const MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/job_scheduler_cli";

async function connectToMongo() {
  await mongoose.connect(MONGO_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
  });
  console.log("Connected to MongoDB.");
}

async function mainMenu() {
  const answer = await inquirer.prompt([
    {
      type: "list",
      name: "action",
      message: "Select an action:",
      choices: [
        { name: "1. Add Job", value: "add" },
        { name: "2. Edit Job", value: "edit" },
        { name: "3. Delete Job", value: "delete" },
        { name: "4. View All Jobs", value: "view" },
        { name: "5. Manually Run Job", value: "run" },
        { name: "6. Exit", value: "exit" },
      ],
    },
  ]);

  switch (answer.action) {
    case "add":
      await handleAddJob();
      break;
    case "edit":
      await handleEditJob();
      break;
    case "delete":
      await handleDeleteJob();
      break;
    case "view":
      await handleViewJobs();
      break;
    case "run":
      await handleRunJob();
      break;
    case "exit":
      console.log("Goodbye.");
      process.exit(0);
  }
}

async function handleAddJob() {
  const { name, description, cronExpression, enabled } = await inquirer.prompt([
    {
      type: "input",
      name: "name",
      message: "Job name:",
      validate: (v) => (v ? true : "Name is required"),
    },
    {
      type: "input",
      name: "description",
      message: "Description (or batch file path):",
    },
    {
      type: "input",
      name: "cronExpression",
      message: "Cron expression (leave empty for no schedule):",
    },
    {
      type: "confirm",
      name: "enabled",
      message: "Enable job?",
      default: true,
    },
  ]);

  const job = await createJob({ name, description, cronExpression, enabled });
  console.log(`Created job with id: ${job._id}`);

  // Schedule immediately if applicable.
  await scheduleJob(job);
}

async function pickJob(promptMessage) {
  const jobs = await getAllJobs();
  if (!jobs.length) {
    console.log("No jobs found.");
    return null;
  }

  const { jobId } = await inquirer.prompt([
    {
      type: "list",
      name: "jobId",
      message: promptMessage,
      choices: jobs.map((job) => ({
        name: `${job.name} (${job._id})`,
        value: job._id.toString(),
      })),
    },
  ]);

  return await getJobById(jobId);
}

async function handleEditJob() {
  const job = await pickJob("Select a job to edit:");
  if (!job) return;

  const answers = await inquirer.prompt([
    {
      type: "input",
      name: "name",
      message: `Job name [${job.name}]:`,
      default: job.name,
    },
    {
      type: "input",
      name: "description",
      message: `Description / script [${job.description || ""}]:`,
      default: job.description,
    },
    {
      type: "input",
      name: "cronExpression",
      message: `Cron expression [${job.cronExpression || "(none)"}]:`,
      default: job.cronExpression,
    },
    {
      type: "confirm",
      name: "enabled",
      message: "Enable job?",
      default: job.enabled,
    },
  ]);

  const updated = await updateJob(job._id, answers);
  console.log("Job updated.");

  // Reschedule based on new data.
  await scheduleJob(updated);
}

async function handleDeleteJob() {
  const job = await pickJob("Select a job to delete:");
  if (!job) return;

  const { confirm } = await inquirer.prompt([
    {
      type: "confirm",
      name: "confirm",
      message: `Are you sure you want to delete "${job.name}"?`,
      default: false,
    },
  ]);

  if (!confirm) {
    console.log("Delete cancelled.");
    return;
  }

  // Cancel future schedules and delete from DB.
  const id = job._id.toString();
  cancelScheduledJob(id);
  await deleteJob(id);
  console.log("Job deleted.");
}

async function handleViewJobs() {
  const jobs = await getAllJobs();
  if (!jobs.length) {
    console.log("No jobs found.");
    return;
  }

  console.log("\nJobs:");
  for (const job of jobs) {
    console.log(
      `- ${job._id}: ${job.name} | enabled=${job.enabled} | cron="${job.cronExpression || ""}"`
    );
  }
  console.log("");
}

async function handleRunJob() {
  const job = await pickJob("Select a job to run now:");
  if (!job) return;

  console.log(`Running job "${job.name}"...`);
  const result = await runJobNow(job);
  console.log(result.message);
}

async function run() {
  try {
    await connectToMongo();
    await loadAndScheduleJobs();

    // Simple loop for the CLI menu.
    // The process exits when the user chooses "Exit".
    // eslint-disable-next-line no-constant-condition
    while (true) {
      await mainMenu();
    }
  } catch (err) {
    console.error("Fatal error:", err);
    process.exit(1);
  }
}

run();

