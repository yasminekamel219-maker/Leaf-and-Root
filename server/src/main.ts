import { createApp } from "./create-app.js";
import { getEnv } from "./config/env.js";

const app = await createApp();
const env = getEnv();
// Hosting platforms (Render) inject PORT; local development keeps API_PORT.
await app.listen(env.PORT ?? env.API_PORT, "0.0.0.0");
