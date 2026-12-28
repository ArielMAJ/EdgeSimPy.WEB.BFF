import Joi from "joi";

const asList = (value: string): string[] =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

const loadConfig = (schema: Joi.ObjectSchema, envs: NodeJS.ProcessEnv) => {
  const { error, value: envVars } = schema.validate(envs, {
    abortEarly: true,
  });

  if (error) {
    throw new Error(`Environment variables validation error: ${error.message}`);
  }

  return {
    PORT: envVars.PORT,
    ARTA_SSO_URL: envVars.ARTA_SSO_URL,
    ARTA_SSO_API_KEY: envVars.ARTA_SSO_API_KEY,
    ARTA_SSO_BYPASS_SECRET: envVars.ARTA_SSO_BYPASS_SECRET,
    ARTA_FLAGS_URL: envVars.ARTA_FLAGS_URL,
    ARTA_FLAGS_API_KEY: envVars.ARTA_FLAGS_API_KEY,
    ARTA_FLAGS_BYPASS_SECRET: envVars.ARTA_FLAGS_BYPASS_SECRET,
    EDGE_SIM_PY_ORCHESTRATOR_URL: envVars.EDGE_SIM_PY_ORCHESTRATOR_URL,
    EDGE_SIM_PY_ORCHESTRATOR_KEY: envVars.EDGE_SIM_PY_ORCHESTRATOR_KEY,
    EDGE_SIM_PY_ORCHESTRATOR_BYPASS_SECRET:
      envVars.EDGE_SIM_PY_ORCHESTRATOR_BYPASS_SECRET,
    STORAGE_PROVIDER: envVars.STORAGE_PROVIDER,
    PUBLIC_URL: envVars.PUBLIC_URL,
    INTERNAL_URL: envVars.INTERNAL_URL,
    LOCAL_STORAGE_DIRECTORY: envVars.LOCAL_STORAGE_DIRECTORY,
    LOCAL_STORAGE_SECRET: envVars.LOCAL_STORAGE_SECRET,
    REDIS_URL: envVars.REDIS_URL,
    LIMITS_MULTIPLIER: envs.VERCEL ? 1 : envVars.LIMITS_MULTIPLIER,
    CLIENT_ADDRESS_HEADER: envVars.CLIENT_ADDRESS_HEADER,
    ALLOWED_ORIGINS: asList(envVars.ALLOWED_ORIGINS).map((origin) =>
      origin.replace(/\/$/, "")
    ),
    ADMIN_USER_IDS: asList(envVars.ADMIN_USER_IDS),
    OWNER_CONTACT: envVars.OWNER_CONTACT,
    OWNER_EMAIL: envVars.OWNER_EMAIL,
    /** Who approves what people want to publish */
    ADMIN_EMAILS: asList(envVars.ADMIN_EMAILS || envVars.OWNER_EMAIL || "").map(
      (email: string) => email.toLowerCase()
    ),
    NOTIFICATIONS_URL: envVars.NOTIFICATIONS_URL,
    NOTIFICATIONS_API_KEY: envVars.NOTIFICATIONS_API_KEY,
    NOTIFICATIONS_BYPASS_SECRET: envVars.NOTIFICATIONS_BYPASS_SECRET,
    APP_URL: envVars.APP_URL.replace(/\/$/, ""),
    /** Also in the tokens, so it has to be the address that people write */
    MCP_URL: (
      envVars.MCP_URL ?? `${envVars.APP_URL.replace(/\/$/, "") || envVars.PUBLIC_URL}/mcp`
    ).replace(/\/$/, ""),
    DONATION_URL: envVars.DONATION_URL,
  };
};

export default loadConfig;
