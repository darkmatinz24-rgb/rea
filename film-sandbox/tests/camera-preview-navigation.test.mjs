import test from "node:test";
import assert from "node:assert/strict";
import { getCameraPreviewNavigation } from "../src/camera-preview-navigation.js";

const shots = [
  { start: 0, end: 4 },
  { start: 4, end: 8 },
  { start: 8, end: 12 },
];

test("selects the active shot and adjacent navigation targets", () => {
  assert.deepEqual(getCameraPreviewNavigation(shots, 5), {
    index: 1, previousIndex: 0, nextIndex: 2,
  });
});

test("uses the preceding shot in a gap and the first shot before sequence start", () => {
  const gapped = [{ start: 2, end: 4 }, { start: 6, end: 9 }];
  assert.deepEqual(getCameraPreviewNavigation(gapped, 5), {
    index: 0, previousIndex: -1, nextIndex: 1,
  });
  assert.deepEqual(getCameraPreviewNavigation(gapped, 0), {
    index: 0, previousIndex: -1, nextIndex: 1,
  });
});

test("disables navigation at either end of the sequence", () => {
  assert.deepEqual(getCameraPreviewNavigation(shots, 1), {
    index: 0, previousIndex: -1, nextIndex: 1,
  });
  assert.deepEqual(getCameraPreviewNavigation(shots, 11), {
    index: 2, previousIndex: 1, nextIndex: -1,
  });
});

test("returns an empty selection for missing or invalid shots", () => {
  assert.deepEqual(getCameraPreviewNavigation([], 0), {
    index: -1, previousIndex: -1, nextIndex: -1,
  });
  assert.deepEqual(getCameraPreviewNavigation([{ start: 3, end: 2 }], 0), {
    index: -1, previousIndex: -1, nextIndex: -1,
  });
});
