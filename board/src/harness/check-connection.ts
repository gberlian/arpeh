import { testConnection } from "./provider.ts";

if (import.meta.main) console.log(JSON.stringify(await testConnection(JSON.parse(process.argv[2]!), 20_000, process.argv[3])));
