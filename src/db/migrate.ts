import { runMigrations } from "./migrate-lib";

if (require.main === module) {
  runMigrations()
    .then(() => {
      console.log("[migrate] Done");
      process.exit(0);
    })
    .catch((err) => {
      console.error("[migrate] Failed:", err);
      process.exit(1);
    });
}

