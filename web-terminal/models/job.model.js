// models/job.model.js
// Mongoose model for a scheduled job definition.

const mongoose = require("mongoose");

const JobSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
    },
    /** Which terminal to use: 'devops' or 'snowflakes' */
    workspace: {
      type: String,
      trim: true,
      enum: ["devops", "snowflakes"],
      default: "devops",
    },
    /** Command to run in the terminal (e.g. "devops.bat" or "snowflake.bat") */
    command: {
      type: String,
      trim: true,
    },
    cronExpression: {
      type: String,
      trim: true,
      // Can be empty when the job is not scheduled yet.
    },
    enabled: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model("Job", JobSchema);

