import { NextFunction, Request, Response } from "express";
import { isIPv6 } from "net";
import config from "../../config";
import { TooManyRequestsError, consume } from "./rate-limits";

/** This is not a site: nothing it answers can be shown, framed or kept as a page. */
export function protect(_req: Request, res: Response, next: NextFunction): void {
  res.set({
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
  });
  next();
}

/** Null characters and halves of emojis, which databases refuse */
const STRANGE = /\0|\p{Surrogate}/u;

/** No keyboard writes these. They are for finding what breaks. */
export function refuseStrangeText(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (isStrange(req.body)) {
    refuse(res, 400, "The text has a character that can't be used.", "BAD_TEXT");
  } else next();
}

const isStrange = (value: unknown): boolean =>
  typeof value === "string"
    ? STRANGE.test(value)
    : !!value &&
      typeof value === "object" &&
      Object.entries(value).some((pair) => pair.some(isStrange));

/** Only what the app sends. The library would answer the rest with its own name. */
export function acceptOnlyQueries(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const isQuery =
    req.method === "POST" &&
    req.is("application/json") &&
    typeof req.body?.query === "string";
  if (isQuery) next();
  else refuse(res, 400, "This request is not valid.", "BAD_REQUEST");
}

/** Any other address */
export function answerNotFound(_req: Request, res: Response): void {
  refuse(res, 404, "There is nothing here.", "NOT_FOUND");
}

/** Too large, or not JSON. Without the details of the error. */
export function answerWrongRequests(
  error: { status?: number },
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  if (res.headersSent) {
    next(error);
    return;
  }
  const status = error.status ?? 500;
  if (status >= 500) console.error("[Request] Failed:", error);
  refuse(
    res,
    status,
    status === 413 ? "This is too large." : "This request is not valid.",
    "BAD_REQUEST"
  );
}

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
    // It is one of the exact addresses allowed above
    // nosemgrep: javascript.express.security.cors-misconfiguration.cors-misconfiguration
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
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
