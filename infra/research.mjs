import {start} from "./research/research.mjs";
const service = await start({port: Number(process.env.PORT || 10000), assets:"/srv/public"});
for (const signal of ["SIGTERM","SIGINT"]) process.once(signal,async()=>{
  await service.close();
  process.exit(0);
});
