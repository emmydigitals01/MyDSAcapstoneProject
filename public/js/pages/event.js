import { createBooking, getEvent, joinWaitlist, pay } from "../api.js";
import { el, formatPrice } from "../ui.js";

const eventId = new URLSearchParams(window.location.search).get("id");
const eventRoot = document.querySelector("#event");
const checkoutRoot = document.querySelector("#checkout");

function setMessage(element, message, isError = false) {
  element.textContent = message;
  element.className = isError ? "status error" : "status";
}

async function renderEvent() {
  if (!eventId) {
    eventRoot.append(el("p", { className: "status error", text: "Missing event id." }));
    return;
  }

  try {
    const event = await getEvent(eventId);
    eventRoot.replaceChildren(
      el("p", { className: "muted", text: `${event.city} · ${event.venue}` }),
      el("h1", { text: event.title }),
      el("p", { text: new Date(event.date).toLocaleString("en-NG", { dateStyle: "full", timeStyle: "short" }) }),
      el("h2", { text: "Ticket tiers" }),
    );

    const tiers = el("div", { className: "tier-list" });
    for (const tier of event.tiers) {
      const soldOut = tier.seatsLeft === 0;
      const maximum = Math.min(10, tier.seatsLeft);
      const quantityId = `quantity-${tier.id}`;
      const quantity = el("select", { id: quantityId, name: quantityId });
      for (let value = 1; value <= maximum; value += 1) {
        quantity.append(el("option", { value: String(value), text: String(value) }));
      }

      const card = el("article", { className: soldOut ? "tier sold-out" : "tier" });
      card.append(el("div", {}, [
        el("h3", { text: tier.name }),
        el("p", { className: "price", text: formatPrice(tier.priceCents) }),
        el("p", { text: soldOut ? "Sold out" : `${tier.seatsLeft} seats left` }),
      ]));

      if (!soldOut) {
        card.append(el("div", { className: "field" }, [
          el("label", { for: quantityId }, "Quantity"),
          quantity,
        ]));
        card.append(el("button", {
          type: "button",
          className: "button",
          onClick: () => startCheckout(event, tier, quantity),
        }, "Choose tickets"));
      } else {
        card.append(el("button", {
          type: "button",
          className: "button",
          onClick: async () => {
            try {
              await joinWaitlist(event.id, tier.id);
              setMessage(card.querySelector(".status") ?? card, "Joined waitlist");
            } catch (error) {
              setMessage(card, error.message, true);
            }
          },
        }, "Join waitlist"));
      }
      tiers.append(card);
    }
    eventRoot.append(tiers);
  } catch (error) {
    eventRoot.append(el("p", { className: "status error", text: error.message }));
  }
}

let countdownTimer = null;

async function startCheckout(event, tier, quantityControl) {
  const quantity = Number(quantityControl.value);
  checkoutRoot.hidden = false;
  const existingMessage = checkoutRoot.querySelector("#checkout-message");
  setMessage(existingMessage, "Holding seats...");

  try {
    const booking = await createBooking({
      eventId: event.id,
      tierId: tier.id,
      quantity,
    });
    booking.expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    renderCheckout(booking, event, tier);
  } catch (error) {
    setMessage(existingMessage, error.message, true);
  }
}

function renderCheckout(booking, event, tier) {
  checkoutRoot.replaceChildren(
    el("h2", { text: "Checkout" }),
    el("p", { text: `${booking.quantity} × ${tier.name} for ${event.title}` }),
    el("p", { className: "price", text: `Total: ${formatPrice(booking.totalCents)}` }),
    el("p", { id: "hold-countdown", className: "hold" }),
    el("form", { id: "payment-form" }, [
      el("div", { className: "field" }, [
        el("label", { for: "mock-card-status" }, "Mock card"),
        el("select", { id: "mock-card-status", name: "cardStatus" }, [
          el("option", { value: "approved", text: "Approved card" }),
          el("option", { value: "declined", text: "Declined card" }),
        ]),
      ]),
      el("button", { type: "submit", className: "button" }, "Pay now"),
    ]),
    el("p", { id: "payment-message", className: "status", "aria-live": "polite" }),
  );

  const countdown = checkoutRoot.querySelector("#hold-countdown");
  if (countdownTimer) window.clearInterval(countdownTimer);
  function updateCountdown() {
    const remaining = new Date(booking.expiresAt).getTime() - Date.now();
    if (remaining <= 0) {
      countdown.textContent = "Seats hold expired";
      checkoutRoot.querySelector("#payment-form").querySelector("button").disabled = true;
      return;
    }
    const minutes = Math.floor(remaining / 60000);
    const seconds = Math.floor((remaining % 60000) / 1000);
    countdown.textContent = `Seats held for ${minutes}:${String(seconds).padStart(2, "0")}`;
  }
  updateCountdown();
  countdownTimer = window.setInterval(updateCountdown, 1000);

  checkoutRoot.querySelector("#payment-form").addEventListener("submit", async (paymentEvent) => {
    paymentEvent.preventDefault();
    const paymentMessage = document.querySelector("#payment-message");
    const statusControl = document.querySelector("#mock-card-status");
    setMessage(paymentMessage, "Processing payment...");
    try {
      await pay(booking.reference, { decline: statusControl.value === "declined" });
      setMessage(paymentMessage, `Payment confirmed. Reference: ${booking.reference}`);
    } catch (error) {
      setMessage(paymentMessage, error.message, true);
    }
  });
}

renderEvent();
