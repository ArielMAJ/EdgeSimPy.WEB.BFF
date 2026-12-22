import express from "express";
import config from "./config";
import apolloServer from "./graphql";
import { localStorage } from "./services/storage";

const { PORT } = config;

const app = express();

const start = async (port: number): Promise<void> => {
  app.get("/health", (_req, res) => {
    res.json({ healthy: true });
  });
  if (localStorage) app.use("/storage", localStorage.router());

  const apolloServerInstance = await apolloServer();
  await apolloServerInstance.start();
  apolloServerInstance.applyMiddleware({ app, path: "/graphql" });

  return new Promise<void>((resolve) => {
    app.listen(port, async () => {
      console.log(`Application listening on http://localhost:${port}`);
      resolve();
    });
  });
};

start(PORT);
