import { randomBytes } from "crypto";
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
    EDGE_SIM_PY_ORCHESTRATOR_BYPASS_SECRET: joi
      .string()
      .empty("")
      .description(
        "Opens Vercel's protection of the orchestrator. Only needed on Vercel"
      ),
    ARTA_SSO_URL: joi
      .string()
      .default("http://localhost:3001")
      .uri()
      .description("URL of the ARTA SSO service"),
    ARTA_SSO_API_KEY: joi
      .string()
      .allow("")
      .default("")
      .description("Says to the SSO that it is this project"),
    ARTA_SSO_BYPASS_SECRET: joi
      .string()
      .empty("")
      .description(
        "Opens Vercel's protection of the SSO. Only needed on Vercel"
      ),
    ARTA_FLAGS_URL: joi
      .string()
      .uri()
      .empty("")
      .description("URL of ARTA.Flags. Without it, every feature is off"),
    ARTA_FLAGS_API_KEY: joi
      .string()
      .allow("")
      .default("")
      .description("Key of this project in ARTA.Flags"),
    ARTA_FLAGS_BYPASS_SECRET: joi
      .string()
      .empty("")
      .description(
        "Opens Vercel's protection of ARTA.Flags. Only needed on Vercel"
      ),
    STORAGE_PROVIDER: joi
      .string()
      .valid("vercel", "local")
      .default(process.env.VERCEL ? "vercel" : "local")
      .description("Where scenario and result files are stored"),
    PUBLIC_URL: joi
      .string()
      .uri()
      .default((parent: { PORT: string }) => `http://localhost:${parent.PORT}`)
      .description("Address the app uses to reach this service"),
    INTERNAL_URL: joi
      .string()
      .uri()
      .default(joi.ref("PUBLIC_URL"))
      .description("Address the other services use to reach this service"),
    LOCAL_STORAGE_DIRECTORY: joi.string().default("./storage"),
    LOCAL_STORAGE_SECRET: joi
      .string()
      .min(16)
      .empty("")
      .default(() => randomBytes(32).toString("hex"))
      .description(
        "Signs the links of locally stored files. By default a new one each time"
      ),
    REDIS_URL: joi
      .string()
      .uri()
      .empty("")
      .description("Where requests are counted, shared by all instances"),
    LIMITS_MULTIPLIER: joi
      .number()
      .min(1)
      .default(1)
      .description(
        "Allows this many times more requests, only to attack it in tests. It does nothing on Vercel"
      ),
    CLIENT_ADDRESS_HEADER: joi
      .string()
      .lowercase()
      .allow("")
      .default(process.env.VERCEL ? "x-real-ip" : "")
      .description("Header with the client's address, set by a trusted proxy"),
    ALLOWED_ORIGINS: joi
      .string()
      .allow("")
      .default("http://localhost:5173,http://localhost:8081")
      .description("Sites whose pages can use this service"),
    ADMIN_USER_IDS: joi
      .string()
      .allow("")
      .default("")
      .description("Ids of the SSO accounts without limits"),
    OWNER_CONTACT: joi
      .string()
      .empty("")
      .default("the owner of the system")
      .description("Who to talk to for an account or higher limits"),
    OWNER_EMAIL: joi
      .string()
      .email({ tlds: false })
      .empty("")
      .description("Where to write for an account or higher limits"),
    ADMIN_EMAILS: joi
      .string()
      .allow("")
      .default("")
      .description(
        "Who gets an email when someone wants to publish something. By default the owner"
      ),
    NOTIFICATIONS_URL: joi
      .string()
      .uri()
      .allow("")
      .default("")
      .description(
        "ARTA.Notifications, to tell people by email. Without it, only in the app"
      ),
    NOTIFICATIONS_API_KEY: joi.string().allow("").default(""),
    NOTIFICATIONS_BYPASS_SECRET: joi.string().allow("").default(""),
    APP_URL: joi
      .string()
      .uri()
      .allow("")
      .default("")
      .description("Address of the app, for the links in the emails"),
    MCP_URL: joi
      .string()
      .uri()
      .empty("")
      .description(
        "Address where assistants find /mcp. By default the one of the app, which sends it here"
      ),
    DONATION_URL: joi
      .string()
      .uri({ scheme: "https" })
      .empty("")
      .description("Where people who want more can donate"),
  })
  .unknown();
