import * as jwt from "jsonwebtoken";

/**
 * Login check for the routes that return stored logs.
 *
 * - "own":   a signed-in user reads their own logs. An admin may read any user's.
 * - "admin": the route covers every user, so only an admin may call it.
 *
 * Admins are the user ids listed in LOG_ADMIN_USER_IDS (comma separated).
 *
 * LOG_READ_AUTH=report lets every request through and only prints the ones that
 * would be refused, so callers without a token can be found and fixed first.
 * Any other value, or none, enforces the check.
 */
type Scope = "own" | "admin";

// 998 holds all anonymous logs and 999 is the system user: nobody signs in as them.
const SHARED_USER_IDS = [998, 999];
const EMPTY_USER_IDS = ["", "null", "undefined"];

function readCallerId(req: any): number | null {
  const token = req.header("authorization")?.trim()?.split(" ")?.pop();
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
    const id = typeof decoded === "string" ? NaN : Number(decoded.unique_name);
    return Number.isInteger(id) && id > 0 && !SHARED_USER_IDS.includes(id) ? id : null;
  } catch {
    return null;
  }
}

function isAdmin(userId: number): boolean {
  return (process.env.LOG_ADMIN_USER_IDS || "")
    .split(",")
    .map((id) => id.trim())
    .includes(String(userId));
}

const requireLogReader = (scope: Scope) => (req: any, res: any, next: any) => {
  const callerId = readCallerId(req);
  const asked = req.query.userId;
  const askedNobody = asked === undefined || EMPTY_USER_IDS.includes(asked);

  let refusal: { status: number; message: string } | null = null;
  if (callerId === null) {
    refusal = { status: 401, message: "Please sign in to read logs." };
  } else if (!isAdmin(callerId)) {
    if (scope === "admin") {
      refusal = { status: 403, message: "Only an admin can read these logs." };
    } else if (!askedNobody && asked !== String(callerId)) {
      refusal = { status: 403, message: "You can only read your own logs." };
    }
  }

  if (refusal) {
    if (process.env.LOG_READ_AUTH === "report") {
      const origin = String(req.header("origin") || "none").replace(/[^\w.:/-]/g, "").slice(0, 100);
      console.warn(`[log-read-auth] would refuse ${refusal.status} ${req.method} ${req.path} origin=${origin}`);
      return next();
    }
    return res.status(refusal.status).json({ message: refusal.message });
  }

  // A signed-in caller who names no user gets their own logs, not the shared anonymous ones.
  if (scope === "own" && askedNobody) req.query.userId = String(callerId);
  next();
};

export default requireLogReader;
