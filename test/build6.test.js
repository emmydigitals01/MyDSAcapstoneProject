import test from "node:test";
import assert from "node:assert/strict";
import { listEvents, getEvent, createBooking, pay, ApiError } from "../public/js/api.js";

test("listEvents filters by city and maximum price", async () => {
  const lagos = await listEvents({ city: "lagos", maxPriceCents: 300000, sort: "price" });
  assert.ok(lagos.some((event) => event.id === "lagos-tech-meetup"));
  assert.ok(lagos.some((event) => event.id === "lagos-food-festival"));
});

test("createBooking rejects quantities above 10 and sold-out tiers", async () => {
  await assert.rejects(
    createBooking({ eventId: "lagos-tech-meetup", tierId: "lagos-general", quantity: 11 }),
    (error) => error instanceof ApiError && error.code === "VALIDATION",
  );
  await assert.rejects(
    createBooking({ eventId: "lagos-food-festival", tierId: "food-vip", quantity: 1 }),
    (error) => error instanceof ApiError && error.code === "SOLD_OUT",
  );
});

test("a declined payment stays pending and can be retried successfully", async () => {
  const event = await getEvent("abuja-jazz-night");
  const tier = event.tiers[0];
  const booking = await createBooking({ eventId: event.id, tierId: tier.id, quantity: 2 });
  await assert.rejects(
    pay(booking.reference, { decline: true }),
    (error) => error instanceof ApiError && error.code === "PAYMENT_DECLINED",
  );
  const paid = await pay(booking.reference, { decline: false });
  assert.equal(paid.status, "paid");
  assert.equal(paid.reference, booking.reference);
});
