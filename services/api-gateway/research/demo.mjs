import { assets } from "./build.mjs";
import { resolve } from "node:path";
import { start } from "./research.mjs";
const demo = await start({
  directory: resolve(".demo/research-db"),
  port: 5186,
  assets,
});
console.log("Research studio: " + demo.url + "/research.html");
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, async () => {
    await demo.close();
    process.exit(0);
  });
