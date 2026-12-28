import config from "../config";

/** What the tokens open */
export const RESOURCE = config.MCP_URL;
/** Who gives them. The login of assistants is in the same address, under /oauth */
export const ISSUER = new URL(config.MCP_URL).origin;

export const READ = "edgesimpy:read";
export const WRITE = "edgesimpy:write";
export const SCOPES = [READ, WRITE];

const { pathname } = new URL(config.MCP_URL);
export const ABOUT_RESOURCE = `${ISSUER}/.well-known/oauth-protected-resource${pathname}`;

/** What an assistant hears when it has no login, to know where to begin one */
export const challenge = (error?: string): string =>
  [
    `Bearer resource_metadata="${ABOUT_RESOURCE}"`,
    `scope="${SCOPES.join(" ")}"`,
    ...(error ? [`error="${error}"`] : []),
  ].join(", ");
