import { listEvents } from "../api.js";
import { el, formatPrice } from "../ui.js";

const filterForm = document.querySelector("#filters");
const citySelect = document.querySelector("#city");
const eventGrid = document.querySelector("#event-grid");
const status = document.querySelector("#status");

async function render() {
  const formData = new FormData(filterForm);
  const maxPrice = formData.get("maxPrice");
  status.textContent = "Loading events...";
  eventGrid.replaceChildren();

  try {
    const events = await listEvents({
      q: formData.get("q"),
      city: formData.get("city"),
      maxPriceCents: maxPrice === "" ? undefined : Number(maxPrice) * 100,
      sort: formData.get("sort"),
    });

    status.textContent = `${events.length} event${events.length === 1 ? "" : "s"} found`;
    for (const event of events) {
      const lowestPrice = Math.min(...event.tiers.map((tier) => tier.priceCents));
      const seatsLeft = event.tiers.reduce((sum, tier) => sum + tier.seatsLeft, 0);
      const card = el("article", { className: "event-card" }, [
        el("h2", { text: event.title }),
        el("p", { className: "muted", text: `${event.city} · ${event.venue}` }),
        el("p", { text: new Date(event.date).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" }) }),
        el("p", { className: "price", text: `From ${formatPrice(lowestPrice)}` }),
        el("p", { text: `${seatsLeft} seat${seatsLeft === 1 ? "" : "s"} left` }),
        el("a", { className: "button", href: `/event.html?id=${encodeURIComponent(event.id)}` }, "View event"),
      ]);
      eventGrid.append(card);
    }

    if (events.length === 0) {
      eventGrid.append(el("p", { className: "empty", text: "No events match your filters." }));
    }
  } catch (error) {
    status.textContent = error.message;
  }
}

async function initializeCities() {
  const events = await listEvents({ sort: "date" });
  const cities = [...new Set(events.map((event) => event.city))].sort();
  for (const city of cities) {
    citySelect.append(el("option", { value: city, text: city }));
  }
  await render();
}

filterForm.addEventListener("input", render);
filterForm.addEventListener("submit", (event) => {
  event.preventDefault();
  render();
});

initializeCities().catch((error) => {
  status.textContent = error.message;
});
