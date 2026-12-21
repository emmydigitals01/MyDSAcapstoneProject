import { cancelBooking, getRefundQuote, listBookings, listWaitlistOffers, acceptWaitlistOffer } from "../api.js";
import { getToken } from "../session.js";
import { el, formatPrice } from "../ui.js";
import { renderTicketQr } from "../qr.js";

const status = document.querySelector("#tickets-status");
const tickets = document.querySelector("#tickets");

async function render() {
  if (!getToken()) {
    status.textContent = "Please log in to view your tickets.";
    return;
  }
  status.textContent = "Loading tickets...";
  tickets.replaceChildren();
  try {
    const bookings = await listBookings();
    status.textContent = bookings.length
      ? `${bookings.length} ticket booking${bookings.length === 1 ? "" : "s"}`
      : "You have no bookings.";
    for (const booking of bookings) {
      const card = el("article", { className: "tier" }, [
        el("div", {}, [
          el("h2", { text: booking.reference }),
          el("p", { text: `${booking.quantity} ticket${booking.quantity === 1 ? "" : "s"} · ${booking.status}` }),
          el("p", { className: "price", text: formatPrice(booking.totalCents) }),
        ]),
      ]);
      if (booking.status === "pending") {
        card.append(el("button", {
          type: "button",
          className: "button",
          onClick: async () => {
            try {
              await cancelBooking(booking.reference);
              await render();
            } catch (error) {
              status.textContent = error.message;
            }
          },
        }, "Cancel"));
      }
      if (booking.status === "paid") {
        const qrContainer = el("div", {
          className: "ticket-qr",
          "aria-label": "Ticket QR code",
        });
        card.append(qrContainer);
        renderTicketQr(qrContainer, booking.reference).catch((error) => {
          qrContainer.textContent = `Ticket QR unavailable: ${error.message}`;
        });
        card.append(el("button", {
          type: "button",
          className: "button",
          onClick: async () => {
            let refundCents = 0;
            try {
              const quote = await getRefundQuote(booking.reference);
              refundCents = quote.amountCents;
            } catch (error) {
              if (error.code === "EVENT_STARTED") {
                refundCents = 0;
              } else {
                status.textContent = error.message;
                return;
              }
            }
            if (!window.confirm(`Refund amount: ${formatPrice(refundCents)}. Confirm cancellation?`)) {
              return;
            }
            try {
              await cancelBooking(booking.reference);
              await render();
            } catch (error) {
              status.textContent = error.message;
            }
          },
        }, "Cancel & refund"));
      }
      tickets.append(card);
    }
    const offers = await listWaitlistOffers();
    for (const offer of offers.filter((item) => item.status === "offered")) {
      const card = el("article", { className: "tier" }, [
        el("h2", { text: "Waitlist seat offer" }),
        el("p", { className: "hold" }),
      ]);
      const countdown = card.querySelector(".hold");
      const update = () => {
        const remaining = Date.parse(offer.expiresAt) - Date.now();
        if (remaining <= 0) {
          countdown.textContent = "Offer expired";
          acceptButton.disabled = true;
          return;
        }
        const seconds = Math.ceil(remaining / 1000);
        countdown.textContent = `Accept within ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
      };
      const acceptButton = el("button", {
        type: "button",
        className: "button",
        onClick: async () => {
          try {
            await acceptWaitlistOffer(offer.id);
            await render();
          } catch (error) {
            status.textContent = error.message;
          }
        },
      }, "Accept");
      card.append(acceptButton);
      update();
      window.setInterval(update, 1000);
      tickets.append(card);
    }
  } catch (error) {
    status.textContent = error.message;
  }
}

render();
