import {
  NextFunction,
  Request,
  Response,
  Router,
  json,
  urlencoded,
} from "express";
import config from "../config";
import { ApolloError } from "../errors";
import {
  OAuthProblem,
  Tokens,
  askToConnect,
  redeem,
  register,
  renew,
  revoke,
} from "../services/authentication/connections.service";
import { addressOf } from "../services/protection/middlewares";
import {
  TooManyRequestsError,
  consume,
} from "../services/protection/rate-limits";
import { ISSUER, READ, RESOURCE, SCOPES, WRITE } from "./addresses";

type Handler = (req: Request, res: Response) => Promise<void> | void;

/**
 * OAuth 2.1, as MCP asks: the assistant says who it is, the person decides in a page of
 * the app, and the assistant changes a code for its tokens. The SSO keeps everything.
 */
export function oauth(): Router {
  const router = Router();
  router.use("/oauth", limit);
  const form = urlencoded({ extended: false, limit: "10kb" });

  router.get(
    /^\/\.well-known\/oauth-protected-resource(\/mcp)?$/,
    (_req, res) => {
      res.json({
        resource: RESOURCE,
        resource_name: "EdgeSimPy.Web",
        authorization_servers: [ISSUER],
        scopes_supported: SCOPES,
        bearer_methods_supported: ["header"],
      });
    }
  );
  router.get("/.well-known/oauth-authorization-server", (_req, res) => {
    res.json({
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/oauth/authorize`,
      token_endpoint: `${ISSUER}/oauth/token`,
      registration_endpoint: `${ISSUER}/oauth/register`,
      revocation_endpoint: `${ISSUER}/oauth/revoke`,
      scopes_supported: SCOPES,
      response_types_supported: ["code"],
      response_modes_supported: ["query"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      token_endpoint_auth_methods_supported: ["none"],
      revocation_endpoint_auth_methods_supported: ["none"],
      code_challenge_methods_supported: ["S256"],
      authorization_response_iss_parameter_supported: true,
    });
  });

  router.post(
    "/oauth/register",
    json({ limit: "10kb" }),
    answer(registerProgram)
  );
  router.get("/oauth/authorize", authorize);
  router.post("/oauth/token", form, answer(giveTokens));
  router.post("/oauth/revoke", form, answer(endIt));
  router.use("/oauth", explain);
  return router;
}

const text = (value: unknown): string =>
  typeof value === "string" ? value : "";

async function registerProgram(req: Request, res: Response): Promise<void> {
  const { client_name: name, redirect_uris: addresses } = req.body ?? {};
  if (
    !Array.isArray(addresses) ||
    !addresses.every((one) => typeof one === "string")
  ) {
    throw new OAuthProblem("invalid_redirect_uri");
  }
  const program = await register(text(name).slice(0, 200), addresses).catch(
    (error) => {
      if (error instanceof OAuthProblem) {
        throw new OAuthProblem("invalid_redirect_uri");
      }
      throw error;
    }
  );
  res.status(201).json({
    client_id: program.client_id,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: program.name,
    redirect_uris: program.redirect_uris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    scope: SCOPES.join(" "),
  });
}

/**
 * The browser of the person comes here. Whatever is wrong ends in the page of the app,
 * and never in an address that nobody checked.
 */
async function authorize(req: Request, res: Response): Promise<void> {
  const page = `${config.APP_URL}/connect`;
  try {
    const given = req.query;
    const scopes = text(given.scope).split(" ").filter(Boolean);
    const resource = text(given.resource).replace(/\/$/, "");
    const isRight =
      given.response_type === "code" &&
      given.code_challenge_method === "S256" &&
      (!resource || resource === RESOURCE) &&
      Object.values(given).every((value) => typeof value === "string");
    if (!isRight) throw new OAuthProblem("invalid_request");
    const request = await askToConnect({
      client_id: text(given.client_id),
      redirect_uri: text(given.redirect_uri),
      code_challenge: text(given.code_challenge),
      // One that doesn't say wants everything
      can_change: !scopes.length || scopes.includes(WRITE),
      ...(typeof given.state === "string" && { state: given.state }),
    });
    // After the #, so that it stays in the browser
    res.redirect(303, `${page}#request=${encodeURIComponent(request)}`);
  } catch (error) {
    if (!(error instanceof OAuthProblem) && !(error instanceof ApolloError)) {
      console.error("[OAuth] Failed:", error);
    }
    res.redirect(303, page);
  }
}

async function giveTokens(req: Request, res: Response): Promise<void> {
  const given = req.body ?? {};
  const resource = text(given.resource).replace(/\/$/, "");
  if (resource && resource !== RESOURCE)
    throw new OAuthProblem("invalid_target");
  const client_id = text(given.client_id);
  if (given.grant_type === "authorization_code") {
    const tokens = await redeem({
      client_id,
      code: text(given.code),
      code_verifier: text(given.code_verifier),
      redirect_uri: text(given.redirect_uri),
    });
    res.json(toAnswer(tokens));
  } else if (given.grant_type === "refresh_token") {
    const refresh_token = text(given.refresh_token);
    res.json(toAnswer(await renew({ client_id, refresh_token })));
  } else throw new OAuthProblem("unsupported_grant_type");
}

const toAnswer = (tokens: Tokens) => ({
  access_token: tokens.access_token,
  token_type: "Bearer",
  expires_in: tokens.expires_in,
  refresh_token: tokens.refresh_token,
  scope: (tokens.can_change ? SCOPES : [READ]).join(" "),
});

/** The answer is the same when the token didn't work anyway (RFC 7009). */
async function endIt(req: Request, res: Response): Promise<void> {
  const token = text(req.body?.token);
  await revoke(token).catch((error) => {
    if (!(error instanceof OAuthProblem)) throw error;
  });
  res.status(200).end();
}

const answer =
  (handler: Handler) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await handler(req, res);
    } catch (error) {
      next(error);
    }
  };

function limit(req: Request, _res: Response, next: NextFunction): void {
  consume("oauth", addressOf(req)).then(() => next(), next);
}

function explain(
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (error instanceof TooManyRequestsError) {
    res.set("Retry-After", String(error.seconds));
    res.status(429).json({ error: "temporarily_unavailable" });
  } else if (error instanceof OAuthProblem) {
    res.status(error.status).json({ error: error.error });
  } else if (error instanceof ApolloError) {
    const isBusy = error.extensions.code === "TOO_MANY_REQUESTS";
    res.status(isBusy ? 429 : 503).json({ error: "temporarily_unavailable" });
  } else {
    const status = (error as { status?: number })?.status ?? 500;
    if (status >= 500) console.error("[OAuth] Failed:", error);
    res
      .status(status)
      .json({ error: status >= 500 ? "server_error" : "invalid_request" });
  }
}
