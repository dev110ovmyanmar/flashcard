import assert from "node:assert/strict";
import { test } from "node:test";
import { isAnnotateBusyError } from "./annotate-busy";

test("recognizes the Gemini busy annotator error", () => {
  assert.equal(isAnnotateBusyError(new Error("Gemini is busy right now. Try again in a moment.")), true);
  assert.equal(isAnnotateBusyError("Gemini is busy right now. Try again in a moment."), true);
  assert.equal(isAnnotateBusyError(new Error("This PDF has only blank pages.")), false);
  assert.equal(isAnnotateBusyError(new Error("Gemini's free quota is used up for now. Wait a minute, then try again.")), false);
});
