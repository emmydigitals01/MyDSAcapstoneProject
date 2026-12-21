import { changeActiveContext, checkInTicket } from "../api.js";

const form = document.querySelector("#checkin-form");
const workspaceId = document.querySelector("#workspace-id");
const eventId = document.querySelector("#event-id");
const code = document.querySelector("#ticket-code");
const status = document.querySelector("#checkin-status");
const video = document.querySelector("#scanner-video");
const scanButton = document.querySelector("#start-scan");

let cameraStream = null;
let scanTimer = null;
let scanning = false;

function stopCamera() {
  if (scanTimer !== null) window.clearInterval(scanTimer);
  scanTimer = null;
  if (cameraStream) {
    for (const track of cameraStream.getTracks()) track.stop();
  }
  cameraStream = null;
  video.srcObject = null;
  video.hidden = true;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  status.textContent = "Checking ticket...";
  try {
    await changeActiveContext(workspaceId.value.trim(), eventId.value.trim());
    const result = await checkInTicket(code.value.trim(), eventId.value.trim());
    status.textContent = `Admitted booking ${result.reference} at ${result.checkedInAt}.`;
    status.className = "status";
    code.value = "";
  } catch (error) {
    const firstUse = error.details?.checkedInAt;
    status.textContent = firstUse
      ? `Duplicate scan. This ticket was first used at ${firstUse}.`
      : error.message;
    status.className = "status error";
  }
});

scanButton.addEventListener("click", async () => {
  if (!("BarcodeDetector" in window) || !navigator.mediaDevices?.getUserMedia) {
    status.textContent = "Camera QR scanning is not supported here. Paste the ticket code instead.";
    status.className = "status error";
    return;
  }

  try {
    stopCamera();
    const detector = new BarcodeDetector({ formats: ["qr_code"] });
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
    });
    video.srcObject = cameraStream;
    video.hidden = false;
    await video.play();
    status.textContent = "Point the camera at a ticket QR code.";
    scanTimer = window.setInterval(async () => {
      if (scanning) return;
      scanning = true;
      try {
        const results = await detector.detect(video);
        if (results.length > 0) {
          code.value = results[0].rawValue;
          status.textContent = "Code captured. Select Check in ticket to validate it.";
          stopCamera();
        }
      } catch (error) {
        status.textContent = `Camera scan failed: ${error.message}`;
        status.className = "status error";
        stopCamera();
      } finally {
        scanning = false;
      }
    }, 300);
  } catch (error) {
    stopCamera();
    status.textContent = `Camera could not start: ${error.message}`;
    status.className = "status error";
  }
});

window.addEventListener("pagehide", stopCamera);
