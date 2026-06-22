const { PrismaClient } = require("@prisma/client");

// Singleton pattern: reuse a single PrismaClient instance across the app.
// This prevents connection pool exhaustion, especially important in long-running
// Node.js processes and serverless environments.
const prisma = new PrismaClient({
  log:
    process.env.NODE_ENV === "development"
      ? ["query", "warn", "error"]
      : ["warn", "error"],
});

module.exports = prisma;
