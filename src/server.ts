import { app } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./database/prisma.js";

const server = app.listen(env.PORT, () => {
  console.log(`🚀 Prawn Farm Backend API listening on port ${env.PORT} in ${env.NODE_ENV} mode`);
  console.log(`   Health check available at http://localhost:${env.PORT}/health`);
});

// Graceful shutdown handling
const shutdown = async (signal: string) => {
  console.log(`\n🛑 Received ${signal}, closing server and disconnecting database...`);
  server.close(async () => {
    try {
      await prisma.$disconnect();
      console.log("✅ Database disconnected cleanly. Server terminated.");
      process.exit(0);
    } catch (err) {
      console.error("❌ Error disconnecting database during shutdown:", err);
      process.exit(1);
    }
  });

  // Force close if graceful shutdown takes longer than 10s
  setTimeout(() => {
    console.error("⚠️ Forcefully shutting down after timeout");
    process.exit(1);
  }, 10000).unref();
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
