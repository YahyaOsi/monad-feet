import type { RequestHandler, Response } from "express";
const completeWorkKey = Symbol.for("mofeet.requestCapacity.completeWork");

type CapacityResponse = Response & { [completeWorkKey]?: () => void };

/** Use in async routes that may finish work after the client has disconnected. */
export function completeCapacityWork(res: Response): void {
  (res as CapacityResponse)[completeWorkKey]?.();
}

// Bound in-flight work without trusting spoofable forwarded IP headers or
// applying one shared rate quota to every user behind the deployment proxy.
export function requestCapacity(limit = 64): RequestHandler {
  let active = 0;
  return (_req, res, next) => {
    if (active >= limit) {
      res.setHeader("Retry-After", "3");
      res.status(503).json({ error: "The service is busy. Please retry shortly." });
      return;
    }
    active++;
    let released = false, clientClosed = false, workComplete = false;
    const release = () => {
      if (!released && (workComplete || res.writableFinished)) { released = true; active--; }
    };
    const complete = () => { workComplete = true; release(); };
    const capacity = res as CapacityResponse;
    const previous = capacity[completeWorkKey];
    capacity[completeWorkKey] = () => { complete(); previous?.(); };
    res.once("finish", complete);
    res.once("close", () => {
      clientClosed = true;
      if (workComplete) release();
    });
    const json = res.json.bind(res);
    res.json = ((body: unknown) => {
      try { return json(body); }
      finally { if (clientClosed) complete(); }
    }) as typeof res.json;
    const send = res.send.bind(res);
    res.send = ((body?: unknown) => {
      try { return send(body as never); }
      finally { if (clientClosed) complete(); }
    }) as typeof res.send;
    const end = res.end.bind(res);
    res.end = ((...args: Parameters<typeof res.end>) => {
      try { return end(...args); }
      finally { if (clientClosed) complete(); }
    }) as typeof res.end;
    next();
  };
}
