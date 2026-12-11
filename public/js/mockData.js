export const mockEvents = [
  {
    id: "lagos-tech-meetup",
    title: "Lagos Tech Meetup",
    city: "Lagos",
    venue: "Tech Centre",
    date: "2026-12-05T17:00:00Z",
    published: true,
    tiers: [
      { id: "lagos-general", eventId: "lagos-tech-meetup", name: "General", priceCents: 250000, capacity: 100, seatsLeft: 72 },
      { id: "lagos-vip", eventId: "lagos-tech-meetup", name: "VIP", priceCents: 500000, capacity: 30, seatsLeft: 12 },
    ],
  },
  {
    id: "abuja-jazz-night",
    title: "Abuja Jazz Night",
    city: "Abuja",
    venue: "The Jazz Garden",
    date: "2026-12-12T19:30:00Z",
    published: true,
    tiers: [
      { id: "jazz-standard", eventId: "abuja-jazz-night", name: "Standard", priceCents: 180000, capacity: 80, seatsLeft: 35 },
      { id: "jazz-premium", eventId: "abuja-jazz-night", name: "Premium", priceCents: 350000, capacity: 20, seatsLeft: 4 },
    ],
  },
  {
    id: "lagos-food-festival",
    title: "Lagos Food and Arts Festival",
    city: "Lagos",
    venue: "Freedom Park",
    date: "2026-12-19T12:00:00Z",
    published: true,
    tiers: [
      { id: "food-day-pass", eventId: "lagos-food-festival", name: "Day Pass", priceCents: 120000, capacity: 150, seatsLeft: 150 },
      { id: "food-vip", eventId: "lagos-food-festival", name: "VIP", priceCents: 400000, capacity: 40, seatsLeft: 0 },
    ],
  },
];

export const mockBookings = [];
