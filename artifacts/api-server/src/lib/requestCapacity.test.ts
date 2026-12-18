import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { completeCapacityWork, requestCapacity } from "./requestCapacity";

test("bounds active work and retains capacity after a client disconnect", () => {
  const gate = requestCapacity(1);
  function response() {
    return Object.assign(new EventEmitter(), {
      statusCode: 200, headers: {} as Record<string, string>, body: null as unknown,
      setHeader(k: string, v: string) { this.headers[k] = v; },
      status(code: number) { this.statusCode = code; return this; },
      json(body: unknown) { this.body = body; return this; },
      send(body: unknown) { this.body = body; return this; },
      end() { return this; },
    });
  }
  let admitted = 0;
  const enter = (res: ReturnType<typeof response>) => gate({} as never, res as never, () => { admitted++; });
  const first = response(); enter(first);
  const busy = response(); enter(busy);
  assert.equal(busy.statusCode, 503);
  assert.equal(busy.headers["Retry-After"], "3");
  first.emit("close");
  const disconnected = response(); enter(disconnected);
  assert.equal(disconnected.statusCode, 503, "disconnected work remains counted");
  first.json({ done: true });
  const second = response(); enter(second);
  assert.equal(admitted, 2);
  second.emit("close");
  const ongoing = response(); enter(ongoing);
  assert.equal(ongoing.statusCode, 503);
  completeCapacityWork(second as never);
  enter(response());
  assert.equal(admitted, 3);
});
