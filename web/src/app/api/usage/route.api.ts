// What people do in the app (see src/server/usage/handlers.ts). Server build
// only (see pageExtensions in next.config.ts).

import { usageRoute } from "@/server/usage/live";

export const dynamic = "force-dynamic";

export { usageRoute as POST };
