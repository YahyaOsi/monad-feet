import express, { type Express } from "express";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { protectApi } from "./lib/walletAuth";
import { privateResponses } from "./lib/contentPrivacy";
import { requestCapacity } from "./lib/requestCapacity";

const app: Express = express();
app.disable("x-powered-by");
app.use("/api", (_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "DENY");
  next();
});

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
// Liveness must not depend on sessions, full-table privacy scans or RPC.
app.get(["/api", "/api/healthz"], (_req, res) => { res.json({ status: "ok" }); });
app.use("/api/posts/recover", requestCapacity(4));
app.use("/api", requestCapacity());
app.use("/api", (_req, res, next) => {
  // Include authentication failures in the no-cache policy.
  res.setHeader("Cache-Control", "private, no-store");
  res.vary("Cookie");
  next();
},
// Browser same-origin clients do not need permissive cross-origin access.
express.json(), express.urlencoded({ extended: true }),
protectApi, privateResponses, router);

export default app;
