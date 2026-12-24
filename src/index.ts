import express from "express";
import config from "./config";
import apolloServer from "./graphql";
import {
  allowOnlyTheApp,
  limitAddress,
} from "./services/protection/middlewares";
import { checkServices } from "./services/readiness";
import { localStorage } from "./services/storage";

const { PORT } = config;

const app = express();
app.disable("x-powered-by");

const start = async (port: number): Promise<void> => {
  app.get("/health", (_req, res) => {
    res.json({ healthy: true });
  });
  app.get("/ready", limitAddress, async (_req, res) => {
    const services = await checkServices();
    const ready = Object.values(services).every(Boolean);
    res.status(ready ? 200 : 503).json({ ready, services });
  });
  app.use(allowOnlyTheApp);
  if (localStorage) app.use("/storage", localStorage.router());

  app.use("/graphql", limitAddress);

  const apolloServerInstance = await apolloServer();
  await apolloServerInstance.start();
  apolloServerInstance.applyMiddleware({
    app,
    path: "/graphql",
    // Already done above, for every path
    cors: false,
    // An algorithm has up to 100 thousand characters, some of them of many bytes
    bodyParserConfig: { limit: "450kb" },
  });

  return new Promise<void>((resolve) => {
    app.listen(port, async () => {
      console.log(`Application listening on http://localhost:${port}`);
      resolve();
    });
  });
};

start(PORT);
