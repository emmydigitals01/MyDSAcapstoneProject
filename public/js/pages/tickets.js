import { cancelBooking, listBookings } from "../api.js";
import { getToken } from "../session.js";
import { el, formatPrice } from "../ui.js";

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
      tickets.append(card);
    }
  } catch (error) {
    status.textContent = error.message;
  }
}

render();
