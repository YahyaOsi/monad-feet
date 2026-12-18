import test from "node:test";
import assert from "node:assert/strict";
import { resolveMintAddress, MintWalletError } from "./mintWallet";

const appWallet = `0x${"1".repeat(40)}`;
test("mint wallet defaults to the app wallet only for blank or omitted input", () => {
  assert.equal(resolveMintAddress(undefined, appWallet), appWallet);
  assert.equal(resolveMintAddress("", appWallet), appWallet);
  assert.equal(resolveMintAddress("   ", appWallet), appWallet);
  assert.equal(resolveMintAddress(` 0x${"a".repeat(40)} `, appWallet), `0x${"a".repeat(40)}`);
});
test("invalid and zero mint wallets fail instead of silently selecting the app wallet", () => {
  for (const address of ["0x123", "wallet.eth", "0x" + "0".repeat(40), "0x" + "g".repeat(40)]) {
    assert.throws(() => resolveMintAddress(address, appWallet), error => error instanceof MintWalletError && error.status === 400);
  }
});
