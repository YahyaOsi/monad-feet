import test from "node:test";
import assert from "node:assert/strict";
import { mintEligibility } from "./mintChecklist";

const complete = { verifiedMember: true, checkinDays: 2, publicPosts: 1, subscriberPosts: 1, qualifiedReferrals: 1 };
test("the minimum verified evidence completes the single checklist", () => {
  assert.equal(mintEligibility(complete).eligible, true);
  assert.equal(mintEligibility(complete).reviewRequired, true);
});
test("all five tasks are mandatory and cannot substitute for each other", () => {
  for (const missing of [{ verifiedMember: false }, { checkinDays: 1 }, { publicPosts: 0 },
    { subscriberPosts: 0 }, { qualifiedReferrals: 0 }]) {
    assert.equal(mintEligibility({ ...complete, ...missing }).eligible, false);
  }
});
