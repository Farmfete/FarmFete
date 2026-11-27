/**
 * Long-running worker for local development / a small VM (PLAN.md §0: worker on a VM).
 *   npm run worker
 * On Vercel, use the cron routes instead (vercel.json → /api/cron/<job>).
 */
import "dotenv/config";
import { JOBS } from "./index";

const timers: NodeJS.Timeout[] = [];
for (const [name, job] of Object.entries(JOBS)) {
  const tick = async () => {
    const started = Date.now();
    try {
      const result = await job.run();
      console.log(`[${new Date().toISOString()}] ${name} ok in ${Date.now() - started}ms`, JSON.stringify(result));
    } catch (err) {
      console.error(`[${new Date().toISOString()}] ${name} failed`, err);
    }
  };
  void tick();
  timers.push(setInterval(tick, job.everyMinutes * 60_000));
}
console.log(`worker running: ${Object.keys(JOBS).join(", ")}`);
process.on("SIGINT", () => {
  timers.forEach(clearInterval);
  process.exit(0);
});
