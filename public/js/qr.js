import { getTicketQr } from "./api.js";

export async function renderTicketQr(container, bookingReference) {
  const { dataUrl } = await getTicketQr(bookingReference);
  const image = document.createElement("img");
  image.src = dataUrl;
  image.alt = `QR ticket for booking ${bookingReference}`;
  image.width = 256;
  image.height = 256;
  container.replaceChildren(image);
}
