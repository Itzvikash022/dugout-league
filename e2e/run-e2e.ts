import { spawn } from "child_process";
import { MongoMemoryReplSet } from "mongodb-memory-server";

async function main() {
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const mongoUri = replSet.getUri();
  const port = "3111";

  console.log("Starting test server with MongoMemoryReplSet on port", port);
  const server = spawn(process.execPath, ["dist/server.js"], {
    env: {
      ...process.env,
      MONGODB_URI: mongoUri,
      AUTH_URL: `http://127.0.0.1:${port}`,
      PORT: port,
      NODE_ENV: "production",
    },
    stdio: "inherit",
  });

  // Wait for /api/healthz
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/healthz`);
      if (r.ok) break;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 500));
  }

  const testProc = spawn(
    process.platform === "win32" ? "npx.cmd" : "npx",
    ["playwright", "test"],
    {
      env: { ...process.env, E2E_BASE_URL: `http://127.0.0.1:${port}` },
      stdio: "inherit",
    }
  );

  const exitCode = await new Promise<number>((resolve) => {
    testProc.on("close", (c) => resolve(c ?? 1));
  });

  server.kill();
  await replSet.stop();
  process.exit(exitCode);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
