/** Read when the app is imported, so this has to be imported before it */
Object.assign(process.env, {
  ARTA_SSO_URL: "http://sso.test",
  EDGE_SIM_PY_ORCHESTRATOR_URL: "http://orchestrator.test",
  ARTA_FLAGS_URL: "http://flags.test",
  ADMIN_USER_IDS: "",
  OWNER_CONTACT: "Ada",
  OWNER_EMAIL: "ada@example.com",
  REDIS_URL: "",
  APP_URL: "https://app.test",
  MCP_URL: "",
  LIMITS_MULTIPLIER: "100",
});
