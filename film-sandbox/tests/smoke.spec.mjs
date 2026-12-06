import { test, expect } from "@playwright/test";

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

test("scene, director controls, and real WebM audio/video recording", async ({
  page,
}) => {
  test.setTimeout(90000);
  const pageErrors = [];
  const requestFailures = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("requestfailed", (request) =>
    requestFailures.push({
      url: request.url(),
      error: request.failure()?.errorText,
    }),
  );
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
  try {
    await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  } catch {
    throw new Error(
      "Scene did not initialize. Loading text: " +
        (await page.locator("#loading").textContent()) +
        "; page errors: " +
        JSON.stringify(pageErrors) +
        "; failed requests: " +
        JSON.stringify(requestFailures),
    );
  }
  await expect(page.locator("#status")).toContainText("Ready");

  const encoderProbe = await page.evaluate(async () => {
    const source = document.querySelector("#stage");
    const canvas = document.createElement("canvas");
    canvas.width = source.width;
    canvas.height = source.height;
    const context = canvas.getContext("2d");
    const audio = new AudioContext();
    await audio.resume();
    const destination = audio.createMediaStreamDestination();
    const oscillator = audio.createOscillator();
    oscillator.connect(destination);
    oscillator.start();
    const stream = new MediaStream([
      ...canvas.captureStream(30).getVideoTracks(),
      ...destination.stream.getAudioTracks(),
    ]);
    const recorder = new MediaRecorder(stream, {
      mimeType: "video/webm;codecs=vp8,opus",
      videoBitsPerSecond: 8000000,
    });
    const chunks = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    const draw = () => {
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
    };
    recorder.start(250);
    const frameTimer = setInterval(draw, 33);
    await new Promise((resolve) => setTimeout(resolve, 1800));
    clearInterval(frameTimer);
    await new Promise((resolve) => {
      recorder.addEventListener("stop", resolve, { once: true });
      recorder.stop();
    });
    oscillator.stop();
    stream.getTracks().forEach((track) => track.stop());
    await audio.close();
    return {
      bytes: chunks.reduce((total, chunk) => total + chunk.size, 0),
      events: chunks.length,
      mimeType: recorder.mimeType,
      width: canvas.width,
      height: canvas.height,
    };
  });
  console.log("WebGL-to-2D canvas/audio encoder probe:", encoderProbe);
  const silentAudioProbe = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 180;
    const context = canvas.getContext("2d");
    const audio = new AudioContext();
    await audio.resume();
    const destination = audio.createMediaStreamDestination();
    const noiseBuffer = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
    const noiseSource = audio.createBufferSource();
    const gain = audio.createGain();
    const noiseSamples = noiseBuffer.getChannelData(0);
    for (let i = 0; i < noiseSamples.length; i++)
      noiseSamples[i] = Math.random() * 2 - 1;
    noiseSource.buffer = noiseBuffer;
    noiseSource.loop = true;
    gain.gain.value = 0.01;
    noiseSource.connect(gain);
    gain.connect(destination);
    noiseSource.start();
    const stream = new MediaStream([
      ...canvas.captureStream(15).getVideoTracks(),
      ...destination.stream.getAudioTracks(),
    ]);
    const recorder = new MediaRecorder(stream, {
      mimeType: "video/webm;codecs=vp8,opus",
    });
    const chunks = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    recorder.start(250);
    const timer = setInterval(() => {
      context.fillStyle =
        "#" +
        Math.floor(Math.random() * 0xffffff)
          .toString(16)
          .padStart(6, "0");
      context.fillRect(0, 0, canvas.width, canvas.height);
    }, 50);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    clearInterval(timer);
    await new Promise((resolve) => {
      recorder.addEventListener("stop", resolve, { once: true });
      recorder.stop();
    });
    noiseSource.stop();
    stream.getTracks().forEach((track) => track.stop());
    await audio.close();
    return chunks.reduce((total, chunk) => total + chunk.size, 0);
  });
  console.log("Quiet-noise audio-track encoder probe:", silentAudioProbe);
  expect(silentAudioProbe).toBeGreaterThan(1000);
  expect(encoderProbe.bytes).toBeGreaterThan(1000);

  // The scene must expose both cast members, animation overrides, and camera presets.
  await expect(page.locator("#actor-buttons button")).toHaveCount(2);
  await expect(page.locator("#animation-buttons button").first()).toBeVisible();
  await expect(page.locator("#camera-buttons button")).toHaveCount(6);

  await page.getByRole("button", { name: "Enemy" }).click();
  await expect(page.locator("#actor-buttons button.active")).toHaveText(
    "Enemy",
  );
  await page.locator("#animation-buttons button").first().click();
  await expect(page.locator("#status")).toContainText("override");
  await page.getByRole("button", { name: "close", exact: true }).click();
  await page.getByRole("button", { name: "▶ Play" }).click();
  await expect(page.locator("#status")).toHaveText("Playing");
  await page.getByRole("button", { name: "Ⅱ Pause" }).click();
  await expect(page.locator("#status")).toHaveText("Paused");

  // Record long enough to produce non-empty encoded media, then stop from the UI.
  await page.locator("#rec").click();
  await expect(page.locator("#rec")).toHaveText("■ STOP", { timeout: 15000 });
  await expect
    .poll(async () => page.evaluate(() => window.__recordedTrackKinds), {
      timeout: 5000,
    })
    .toEqual(expect.arrayContaining(["video", "audio"]));
  // Capture a real media segment before stopping through the dedicated stop button.
  await page.waitForTimeout(4000);
  await expect(page.locator("#recording-dot")).toBeVisible();
  await page.locator("#recording-dot").click();
  await expect(page.locator("#status")).toHaveText("Take saved locally", {
    timeout: 15000,
  });
  await expect(page.locator("#take-list .take")).toHaveCount(1);

  const take = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("film-sandbox-takes", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return await new Promise((resolve, reject) => {
      const request = db.transaction("takes").objectStore("takes").getAll();
      request.onsuccess = () => {
        const item = request.result[0];
        resolve(
          item && {
            type: item.blob.type,
            size: item.blob.size,
            duration: item.duration,
          },
        );
      };
      request.onerror = () => reject(request.error);
    });
  });
  expect(take).toBeTruthy();
  expect(take.type).toContain("video/webm");
  expect(take.size).toBeGreaterThan(10000);
  expect(take.duration).toBeGreaterThan(0);
  expect(pageErrors).toEqual([]);
});
