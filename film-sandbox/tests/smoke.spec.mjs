import { test, expect } from "@playwright/test";

function minimalGlb() {
  const positions = Buffer.alloc(36);
  [0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((value, index) =>
    positions.writeFloatLE(value, index * 4),
  );
  const document = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: "PersistentTestMesh", mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: positions.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positions.length }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: "VEC3",
        min: [0, 0, 0],
        max: [1, 1, 0],
      },
    ],
  };
  const json = Buffer.from(JSON.stringify(document));
  const jsonPadding = (4 - (json.length % 4)) % 4;
  const paddedJson = Buffer.concat([json, Buffer.alloc(jsonPadding, 0x20)]);
  const totalLength = 12 + 8 + paddedJson.length + 8 + positions.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(paddedJson.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(positions.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jsonHeader, paddedJson, binHeader, positions]);
}

test.use({
  launchOptions: {
    channel: "chromium",
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
    ],
  },
});

test("workflow studio controls, atmosphere, free look and WebM recording", async ({
  page,
}) => {
  test.setTimeout(90000);
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.addInitScript(() => {
    const NativeRecorder = window.MediaRecorder;
    window.__recordedTrackKinds = [];
    window.MediaRecorder = new Proxy(NativeRecorder, {
      construct(target, args) {
        window.__recordedTrackKinds = args[0]
          .getTracks()
          .map((track) => track.kind);
        return Reflect.construct(target, args);
      },
    });
  });

  await page.goto("http://127.0.0.1:4173/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  await expect(page.locator("[data-tab]")).toHaveCount(5);

  await page.locator('[data-tab="stage"]').click();
  await expect(page.locator("#panel-stage")).toBeVisible();
  await page.locator('[data-weather="rain"]').click();
  await expect(page.locator('[data-weather="rain"]')).toHaveClass(/active/);
  await page.locator('[data-lighting="golden"]').click();
  await page.locator("#fog-density").fill("55");
  await expect(page.locator("#fog-value")).toHaveText("55%");

  await page.locator('[data-tab="actors"]').click();
  await expect(page.locator("#actor-list .actor-choice")).toHaveCount(2);
  await expect(page.locator("#actor-list .actor-remove")).toHaveCount(2);
  await expect(page.locator("#animation-actions button")).toHaveCount(4);
  await expect(
    page.getByRole("button", { name: /Import Custom Character/ }),
  ).toBeVisible();
  await expect(page.locator("#auto-forward")).not.toBeChecked();
  await page.locator("label.switch-row:has(#auto-forward)").click();
  await expect(page.locator("#auto-forward")).toBeChecked();
  await page.locator("#movement-speed").evaluate((el) => {
    el.value = "3.4";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(page.locator("#movement-speed-value")).toHaveText("3.4 u/s");
  await page.locator("label.switch-row:has(#auto-forward)").click();
  await page.locator("#import-character").click();
  await expect(page.locator("#character-file")).toHaveAttribute(
    "accept",
    ".glb",
  );
  await page.route("https://three.ws/animations/clips/**", (route) =>
    route.fulfill({
      status: 404,
      body: "Animation fixture disabled in smoke test",
    }),
  );
  await page.locator("#character-file").setInputFiles({
    name: "persistent-character.glb",
    mimeType: "model/gltf-binary",
    buffer: minimalGlb(),
  });
  await expect(page.locator("#actor-list .actor-choice")).toHaveCount(3, {
    timeout: 15000,
  });
  await page.locator('[data-tab="stage"]').click();
  await expect(page.locator("[data-ground]")).toHaveCount(3);
  await page.locator('[data-ground="concrete"]').click();
  await expect(page.locator('[data-ground="concrete"]')).toHaveClass(/active/);
  await page.locator("#import-background").click();
  await expect(page.locator("#background-file")).toHaveAttribute(
    "accept",
    "image/*",
  );

  await page.locator('[data-tab="world"]').click();
  await expect(page.getByRole("button", { name: /Import Prop/ })).toBeVisible();
  await expect(page.locator("#spawn-crate")).toBeVisible();
  await expect(page.locator("#spawn-barrel")).toBeVisible();
  await expect(page.locator("#spawn-wall")).toBeVisible();
  await page.locator("#spawn-crate").click();
  await expect(page.locator("#world-props .asset-item")).toHaveCount(1);
  await expect(page.locator("#attach-prop")).toBeVisible();
  await page.locator("#import-prop").click();
  await expect(page.locator("#prop-file")).toHaveAttribute("accept", ".glb");
  await page.locator("#prop-file").setInputFiles({
    name: "persistent-prop.glb",
    mimeType: "model/gltf-binary",
    buffer: minimalGlb(),
  });
  await expect(page.locator("#world-props .asset-item")).toHaveCount(2, {
    timeout: 15000,
  });

  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  await expect(page.locator("#actor-list .actor-choice")).toHaveCount(3, {
    timeout: 15000,
  });
  await expect(page.locator("#world-props .asset-item")).toHaveCount(1, {
    timeout: 15000,
  });
  await page.locator('[data-tab="actors"]').click();
  await page
    .locator("#actor-list .actor-row")
    .filter({ hasText: "persistent-character" })
    .locator(".actor-remove")
    .click();
  await expect(page.locator("#actor-list .actor-choice")).toHaveCount(2);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  await expect(page.locator("#actor-list .actor-choice")).toHaveCount(2, {
    timeout: 15000,
  });

  await page.locator('[data-tab="camera"]').click();
  await expect(page.locator("[data-camera]")).toHaveCount(5);
  await page.locator("label.switch-row:has(#free-look)").click();
  await expect(page.locator("#free-look")).toBeChecked();
  await page.locator("label.switch-row:has(#free-look)").click();
  await expect(page.locator("#free-look")).not.toBeChecked();
  await page.locator("label.switch-row:has(#camera-shake)").click();
  await expect(page.locator("#camera-shake")).toBeChecked();

  await page.locator('[data-tab="director"]').click();
  await page.locator("label.switch-row:has(#slow-mo)").click();
  await expect(page.locator("#slow-mo")).toBeChecked();
  await page.locator("#timeline").evaluate((el) => {
    el.value = "2.5";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(page.locator("#timeline-time")).toContainText("2.5s");

  await page.locator("#play").click();
  await expect(page.locator("#status")).toHaveText("Playing");
  await page.locator("#pause").click();
  await expect(page.locator("#status")).toHaveText("Paused");

  await page.locator("#rec").click();
  await expect(page.locator("#rec")).toHaveText(/STOP/, { timeout: 15000 });
  await expect(page.locator("#recording-dot")).toBeVisible();
  await expect(page.locator(".bottom-nav")).toBeHidden();
  await expect
    .poll(async () => page.evaluate(() => window.__recordedTrackKinds), {
      timeout: 5000,
    })
    .toEqual(expect.arrayContaining(["video", "audio"]));

  await page.waitForTimeout(3500);
  await page.locator("#recording-dot").click();
  await expect(page.locator("#status")).toHaveText("Take saved locally", {
    timeout: 15000,
  });
  await expect(page.locator(".bottom-nav")).toBeVisible();
  await expect(page.locator("#take-list .take")).toHaveCount(1);

  const take = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("film-sandbox-takes", 1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return new Promise((resolve, reject) => {
      const req = db.transaction("takes").objectStore("takes").getAll();
      req.onsuccess = () => {
        const item = req.result[0];
        resolve(
          item && {
            type: item.blob.type,
            size: item.blob.size,
            duration: item.duration,
          },
        );
      };
      req.onerror = () => reject(req.error);
    });
  });

  expect(take).toBeTruthy();
  expect(take.type).toContain("video/webm");
  expect(take.size).toBeGreaterThan(10000);
  expect(take.duration).toBeGreaterThan(0);

  const assetPersistence = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("film-sandbox-assets", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const blob = new Blob(["phase-four-glb-payload"], {
      type: "model/gltf-binary",
    });
    const saved = await new Promise((resolve, reject) => {
      const transaction = db.transaction("assets", "readwrite");
      const store = transaction.objectStore("assets");
      store.put({
        id: "smoke-test-prop",
        type: "prop",
        name: "smoke-test.glb",
        blob,
        updatedAt: Date.now(),
      });
      const request = store.get("smoke-test-prop");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const transaction = db.transaction("assets", "readwrite");
      transaction.objectStore("assets").delete("smoke-test-prop");
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
    return (
      saved && {
        name: saved.name,
        type: saved.type,
        blobType: saved.blob.type,
        blobSize: saved.blob.size,
      }
    );
  });
  expect(assetPersistence).toEqual({
    name: "smoke-test.glb",
    type: "prop",
    blobType: "model/gltf-binary",
    blobSize: 22,
  });
  expect(pageErrors).toEqual([]);
});
