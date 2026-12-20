// The usage API's real surroundings: the Neon database and the signed-in person.

import { getDb } from "../db";
import { withServer } from "../http";
import { requireUser } from "../session";
import { handleUsageRequest, type UsageDeps } from "./handlers";

export function usageRoute(req: Request): Promise<Response> {
  return withServer(() => handleUsageRequest(req, async (): Promise<UsageDeps> => ({
    db: getDb(),
    user: await requireUser(req),
    now: new Date(),
  })));
}
