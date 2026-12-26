import { AsyncLocalStorage } from "async_hooks";
import type { NextFunction, Request, Response } from "express";
import config from "../../config";

const visitors = new AsyncLocalStorage<Record<string, string>>();
const LONGEST_DEVICE = 500;
const PLACES = ["city", "country-region", "country"];

/** A header can't have every letter, so they go as in an address. */
function encode(text: string): string {
  try {
    return encodeURIComponent(text);
  } catch {
    return "";
  }
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return "";
  }
}

/**
 * Who is asking, for the SSO to say in the email about a new account: it only sees this
 * service. Only what the proxy in front of here says is trusted.
 */
export function headersOf({ headers, socket }: Request): Record<string, string> {
  const proxy = config.CLIENT_ADDRESS_HEADER;
  const address = proxy ? headers[proxy] : socket?.remoteAddress;
  const place = proxy
    ? PLACES.map((name) => decode(String(headers[`x-vercel-ip-${name}`] ?? "")))
    : [];
  const known = {
    "X-Person-IP": encode(String(address ?? "")),
    "X-Person-Location": encode(place.filter(Boolean).join(", ")),
    "X-Person-Device": encode((headers["user-agent"] ?? "").slice(0, LONGEST_DEVICE)),
  };
  return Object.fromEntries(Object.entries(known).filter(([, value]) => value));
}

/** Everything that this request causes knows who is asking. */
export function rememberVisitor(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  visitors.run(headersOf(req), next);
}

export const visitorHeaders = (): Record<string, string> =>
  visitors.getStore() ?? {};
