import { NextFunction, Request, Response } from "express";
import { isIPv6 } from "net";
import config from "../../config";
import { TooManyRequestsError, consume } from "./rate-limits";

/** Who is on the other side, as far as the network can tell. */
export function addressOf(req: Request): string {
  // Vercel sets this one and replaces what the client sends. Elsewhere it is a lie
  // anyone can tell.
  const header = config.CLIENT_ADDRESS_HEADER
    ? req.headers[config.CLIENT_ADDRESS_HEADER]
    : undefined;
  const address = String(header || req.socket.remoteAddress || "unknown");
  // One connection usually owns a whole /64 of IPv6
  return isIPv6(address) && !address.startsWith("::ffff:")
    ? address.split(":").slice(0, 4).join(":")
    : address;
}

/**
 * Only the pages of the app can call this from a browser. Phones and scripts send no
 * origin, so they are not stopped here: what they can do depends on the login and on
 * the limits.
 */
export function allowOnlyTheApp(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const { origin } = req.headers;
  res.vary("Origin");
  if (!origin) {
    next();
    return;
  }
  if (!config.ALLOWED_ORIGINS.includes(origin)) {
    refuse(res, 403, "This site can't use this service.", "FORBIDDEN_ORIGIN");
    return;
  }
  res.set({
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    // The last one opens Vercel's protection, when this service is behind it
    "Access-Control-Allow-Headers":
      "Authorization, Content-Type, x-vercel-protection-bypass",
    "Access-Control-Max-Age": "7200",
  });
  if (req.method === "OPTIONS") res.sendStatus(204);
  else next();
}

export async function limitAddress(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    await consume("address", addressOf(req));
    next();
  } catch (error) {
    if (!(error instanceof TooManyRequestsError)) {
      next(error);
      return;
    }
    res.set("Retry-After", String(error.seconds));
    refuse(res, 429, error.message, "TOO_MANY_REQUESTS");
  }
}

/** In the format of GraphQL, so the app shows it like any other error. */
function refuse(res: Response, status: number, message: string, code: string) {
  res.status(status).json({ errors: [{ message, code }] });
}
