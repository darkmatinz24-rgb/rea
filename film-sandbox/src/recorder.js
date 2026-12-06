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
    this.videoTrack = null;
  }
  async start() {
    if (!window.MediaRecorder)
      throw new Error("This browser does not support MediaRecorder.");
    const candidates = [
      "video/webm;codecs=vp9,opus",
      "video/webm;codecs=vp8,opus",
      "video/webm",
    ];
    const mimeType =
      candidates.find((type) => MediaRecorder.isTypeSupported?.(type)) || "";
    let video = this.canvas.captureStream(0);
    this.videoTrack = video.getVideoTracks()[0] || null;
    if (typeof this.videoTrack?.requestFrame !== "function") {
      video.getTracks().forEach((track) => track.stop());
      video = this.canvas.captureStream(30);
      this.videoTrack = video.getVideoTracks()[0] || null;
    }
    const tracks = [
      ...video.getVideoTracks(),
      ...this.destination.stream.getAudioTracks(),
    ];
    this.stream = new MediaStream(tracks);
    this.chunks = [];
    const options = { videoBitsPerSecond: 8000000 };
    if (mimeType) options.mimeType = mimeType;
    this.recorder = new MediaRecorder(this.stream, options);
    this.recorder.ondataavailable = (e) => {
      if (e.data.size) this.chunks.push(e.data);
    };
    this.recorder.onstop = async () => {
      try {
        const blob = new Blob(this.chunks, {
          type: this.recorder.mimeType || "video/webm",
        });
        if (!blob.size) throw new Error("The browser produced an empty recording. Try another browser.");
        await saveTake(blob, (Date.now() - this.started) / 1000);
        this.onState("saved");
      } catch (error) {
        this.onState("error", error.message);
      } finally {
        this.stream.getTracks().forEach((track) => track.stop());
        this.videoTrack = null;
      }
    };
    this.started = Date.now();
    this.recorder.start(1000);
    this.captureFrame();
    this.onState("recording");
  }
  captureFrame() {
    if (this.recorder?.state === "recording") this.videoTrack?.requestFrame?.();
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
