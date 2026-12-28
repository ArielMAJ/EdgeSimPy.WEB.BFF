import { expressMiddleware } from "@as-integrations/express4";
import express from "express";
import config from "./config";
import apolloServer from "./graphql";
import { rememberVisitor } from "./services/authentication/visitors";
import {
  acceptOnlyQueries,
  allowOnlyTheApp,
  answerNotFound,
  answerWrongRequests,
  limitAddress,
  protect,
  refuseStrangeText,
} from "./services/protection/middlewares";
import { assistants } from "./mcp";
import { sendPreview } from "./services/previews/previews.service";
import { checkServices } from "./services/readiness";
import { localStorage } from "./services/storage";

const { PORT } = config;

const app = express();
app.disable("x-powered-by");
app.use(protect);

const start = async (port: number): Promise<void> => {
  app.get("/health", (_req, res) => {
    res.json({ healthy: true });
  });
  app.get("/ready", limitAddress, async (_req, res) => {
    const services = await checkServices();
    const ready = Object.values(services).every(Boolean);
    res.status(ready ? 200 : 503).json({ ready, services });
  });
  // The site sends here only the chats that show what a link is about
  app.get("/preview/:kind/:id", limitAddress, sendPreview);
  // Only with a login of their own, never the one of a browser
  app.use(assistants());
  app.use(allowOnlyTheApp);
  if (localStorage) app.use("/storage", localStorage.router());

  app.use("/graphql", limitAddress);

  const apolloServerInstance = await apolloServer();
  await apolloServerInstance.start();
  app.use(
    "/graphql",
    // An algorithm has up to 100 thousand characters, some of them of many bytes
    express.json({ limit: "450kb" }),
    acceptOnlyQueries,
    refuseStrangeText,
    rememberVisitor,
    expressMiddleware(apolloServerInstance, {
      context: async ({ req }) => ({ req }),
    })
  );
  app.use(answerNotFound);
  app.use(answerWrongRequests);

  return new Promise<void>((resolve) => {
    app.listen(port, async () => {
      console.log(`Application listening on http://localhost:${port}`);
      resolve();
    });
  });
};

start(PORT);
