import joi from "joi";

export default joi
  .object({
    PORT: joi.string().default("5000"),
    EDGE_SIM_PY_ORCHESTRATOR_URL: joi
      .string()
      .default("http://localhost:3004")
      .uri()
      .description("URL of the EdgeSimPy orchestrator service"),
    EDGE_SIM_PY_ORCHESTRATOR_KEY: joi
      .string()
      .allow("")
      .default("")
      .description("Key the orchestrator requires"),
    ARTA_SSO_URL: joi
      .string()
      .default("http://localhost:3001")
      .uri()
      .description("URL of the ARTA SSO service"),
    STORAGE_PROVIDER: joi
      .string()
      .valid("vercel", "local")
      .default(process.env.VERCEL ? "vercel" : "local")
      .description("Where scenario and result files are stored"),
    PUBLIC_URL: joi
      .string()
      .uri()
      .default("http://localhost:5001")
      .description("Address the app uses to reach this service"),
    INTERNAL_URL: joi
      .string()
      .uri()
      .default(joi.ref("PUBLIC_URL"))
      .description("Address the other services use to reach this service"),
    LOCAL_STORAGE_DIRECTORY: joi.string().default("./storage"),
    LOCAL_STORAGE_SECRET: joi
      .string()
      .when("STORAGE_PROVIDER", {
        is: "local",
        then: joi.string().min(16).required(),
      })
      .description("Signs the links of locally stored files"),
  })
  .unknown();
