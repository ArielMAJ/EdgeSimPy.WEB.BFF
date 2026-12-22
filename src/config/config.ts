import Joi from "joi";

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
    EDGE_SIM_PY_ORCHESTRATOR_URL: envVars.EDGE_SIM_PY_ORCHESTRATOR_URL,
    EDGE_SIM_PY_ORCHESTRATOR_KEY: envVars.EDGE_SIM_PY_ORCHESTRATOR_KEY,
    STORAGE_PROVIDER: envVars.STORAGE_PROVIDER,
    PUBLIC_URL: envVars.PUBLIC_URL,
    INTERNAL_URL: envVars.INTERNAL_URL,
    LOCAL_STORAGE_DIRECTORY: envVars.LOCAL_STORAGE_DIRECTORY,
    LOCAL_STORAGE_SECRET: envVars.LOCAL_STORAGE_SECRET,
  };
};

export default loadConfig;
