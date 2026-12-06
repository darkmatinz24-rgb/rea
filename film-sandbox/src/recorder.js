import { saveTake, listTakes, deleteTake } from "./storage.js";

export class TakeRecorder {
  constructor(canvas, audioContext, destination, onState = () => {}) {
    this.canvas = canvas;
    this.audioContext = audioContext;
    this.destination = destination;
    this.onState = onState;
    this.recorder = null;
    this.chunks = [];
    this.started = 0;
    this.dataEvents = 0;
    this.totalBytes = 0;
    this.videoTrack = null;
    this.captureCanvas = null;
    this.captureContext = null;
    this.capturedFrames = 0;
  }
  async start() {
    if (!window.MediaRecorder)
      throw new Error("This browser does not support MediaRecorder.");
    const candidates = [
      "video/webm;codecs=vp8,opus",
      "video/webm",
      "video/webm;codecs=vp9,opus",
    ];
    const mimeType =
      candidates.find((type) => MediaRecorder.isTypeSupported?.(type)) || "";
    this.captureCanvas = document.createElement("canvas");
    const scale = Math.min(1, 960 / this.canvas.width);
    this.captureCanvas.width = Math.round(this.canvas.width * scale);
    this.captureCanvas.height = Math.round(this.canvas.height * scale);
    this.captureContext = this.captureCanvas.getContext("2d");
    if (!this.captureContext)
      throw new Error("The browser could not create a recording canvas.");
    this.captureContext.drawImage(
      this.canvas,
      0,
      0,
      this.captureCanvas.width,
      this.captureCanvas.height,
    );
    const video = this.captureCanvas.captureStream(24);
    this.videoTrack = video.getVideoTracks()[0] || null;
    const tracks = [
      ...video.getVideoTracks(),
      ...this.destination.stream.getAudioTracks(),
    ];
    if (!tracks.some((track) => track.kind === "video"))
      throw new Error("The canvas did not provide a video track.");
    if (!tracks.some((track) => track.kind === "audio"))
      throw new Error("The audio destination did not provide an audio track.");
    this.stream = new MediaStream(tracks);
    this.chunks = [];
    this.dataEvents = 0;
    this.totalBytes = 0;
    this.capturedFrames = 0;
    const options = { videoBitsPerSecond: 3500000, audioBitsPerSecond: 128000 };
    if (mimeType) options.mimeType = mimeType;
    this.recorder = new MediaRecorder(this.stream, options);
    this.recorder.ondataavailable = (event) => {
      this.dataEvents += 1;
      this.totalBytes += event.data.size;
      if (event.data.size > 0) this.chunks.push(event.data);
    };
    this.recorder.onerror = (event) => {
      this.onState(
        "error",
        event.error?.message ||
          "The browser failed while encoding the recording.",
      );
    };
    this.recorder.onstop = async () => {
      try {
        const blob = new Blob(this.chunks, {
          type: this.recorder.mimeType || "video/webm",
        });
        if (!blob.size) {
          throw new Error(
            "Empty WebM: " +
              this.dataEvents +
              " data events, " +
              this.capturedFrames +
              " copied frames, " +
              this.totalBytes +
              " bytes (" +
              (this.recorder.mimeType || "browser default") +
              "); video " +
              (tracks.find((track) => track.kind === "video")?.readyState ||
                "missing") +
              " " +
              JSON.stringify(this.videoTrack?.getSettings?.() || {}) +
              ", audio " +
              (tracks.find((track) => track.kind === "audio")?.readyState ||
                "missing") +
              ".",
          );
        }
        await saveTake(blob, (Date.now() - this.started) / 1000);
        this.onState("saved");
      } catch (error) {
        this.onState("error", error.message);
      } finally {
        this.stream.getTracks().forEach((track) => track.stop());
        this.videoTrack = null;
        this.captureCanvas = null;
        this.captureContext = null;
      }
    };
    this.started = Date.now();
    this.recorder.start(1000);
    this.onState("recording");
  }
  captureFrame() {
    if (this.recorder?.state !== "recording" || !this.captureCanvas) return;
    const scale = Math.min(1, 960 / this.canvas.width);
    const width = Math.round(this.canvas.width * scale);
    const height = Math.round(this.canvas.height * scale);
    if (
      this.captureCanvas.width !== width ||
      this.captureCanvas.height !== height
    ) {
      this.captureCanvas.width = width;
      this.captureCanvas.height = height;
      this.captureContext = this.captureCanvas.getContext("2d");
    }
    this.captureContext?.drawImage(
      this.canvas,
      0,
      0,
      this.captureCanvas.width,
      this.captureCanvas.height,
    );
    this.capturedFrames += 1;
  }
  stop() {
    if (this.recorder?.state === "recording") this.recorder.stop();
  }
}

export async function renderTakes() {
  const list = document.querySelector("#take-list"),
    takes = await listTakes();
  list.replaceChildren();
  for (const take of takes) {
    const row = document.createElement("div");
    row.className = "take";
    const label = document.createElement("span");
    label.textContent =
      new Date(take.createdAt).toLocaleString() +
      " · " +
      take.duration.toFixed(1) +
      "s";
    row.append(label);
    const addButton = (name, handler) => {
      const button = document.createElement("button");
      button.textContent = name;
      button.onclick = handler;
      row.append(button);
    };
    const url = URL.createObjectURL(take.blob);
    addButton("Play", () => {
      const win = window.open("", "_blank");
      if (win) {
        const video = win.document.createElement("video");
        video.src = url;
        video.controls = true;
        video.autoplay = true;
        video.style = "width:100%";
        win.document.body.append(video);
      }
    });
    addButton("Save", () =>
      download(
        take.blob,
        "take-" +
          new Date(take.createdAt).toISOString().replace(/[:.]/g, "-") +
          ".webm",
      ),
    );
    addButton("Share", async () => {
      const file = new File([take.blob], "take-01.webm", {
        type: "video/webm",
      });
      if (navigator.canShare?.({ files: [file] }) && navigator.share) {
        try {
          await navigator.share({ files: [file] });
        } catch (error) {
          if (error.name !== "AbortError") download(take.blob, "take-01.webm");
        }
      } else download(take.blob, "take-01.webm");
    });
    addButton("Delete", async () => {
      await deleteTake(take.id);
      URL.revokeObjectURL(url);
      await renderTakes();
    });
    list.append(row);
  }
}
function download(blob, name) {
  const anchor = document.createElement("a"),
    url = URL.createObjectURL(blob);
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function downloadAll() {
  const { default: JSZip } =
    await import("https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm");
  const zip = new JSZip();
  (await listTakes()).forEach((take, index) =>
    zip.file("take-" + String(index + 1).padStart(2, "0") + ".webm", take.blob),
  );
  download(await zip.generateAsync({ type: "blob" }), "film-sandbox-takes.zip");
}
