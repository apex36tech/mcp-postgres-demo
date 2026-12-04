/** Entry for the Vercel functions in api/. One bootstrap per instance, reused while it stays warm. */
import { bootstrap } from "./bootstrap.js";
import { createWebHandler, lazy } from "./web.js";

export const handle = createWebHandler(lazy(bootstrap));
