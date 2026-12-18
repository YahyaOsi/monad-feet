// Manual/interactive entry: serves the isolated post-share fixture on 127.0.0.1 until killed.
// Usage: node scripts/testing/post-share-card/serve.mjs [port]   (default: ephemeral, printed)
import { startPostShareFixture } from "./fixture.mjs";

const port = Number(process.argv[2] ?? 0);
const fixture = await startPostShareFixture({ port });
console.log(`post-share fixture listening at ${fixture.origin}`);
process.on("SIGTERM", () => fixture.close().then(() => process.exit(0)));
process.on("SIGINT", () => fixture.close().then(() => process.exit(0)));
