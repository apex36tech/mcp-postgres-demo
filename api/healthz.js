// Vercel function for GET /healthz (see vercel.json). The code lives in src/web.ts, compiled to dist/.
import { handle } from "../dist/vercel.js";

export const GET = handle;
export const OPTIONS = handle;
