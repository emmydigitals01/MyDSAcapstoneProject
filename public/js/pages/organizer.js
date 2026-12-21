import { addTier, createEvent, publishEvent, me } from "../api.js";
import { getSessionUser, getToken } from "../session.js";

const status = document.querySelector("#organizer-status");
let activeWorkspaceId = null;

async function requireOrganizer() {
  if (!getToken()) {
    status.textContent = "Please log in as an organizer.";
    return false;
  }
  try {
    const profile = await me();
    const membership = profile.workspaces.find((item) =>
      item.workspaceId === profile.session.activeWorkspaceId &&
      item.eventId === null &&
      ["owner", "co_organizer"].includes(item.role),
    );
    if (!membership) {
      status.textContent = "Workspace organizer access is required.";
      return false;
    }
    activeWorkspaceId = membership.id;
    return true;
  } catch (error) {
    status.textContent = error.message;
    return false;
  }
}

document.querySelector("#event-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!(await requireOrganizer())) return;
  const data = new FormData(event.currentTarget);
  status.textContent = "Creating event...";
  try {
    const created = await createEvent({
      title: data.get("title"),
      city: data.get("city"),
      venue: data.get("venue"),
      date: data.get("date"),
      workspaceId: activeWorkspaceId,
    });
    status.textContent = `Event created. Id: ${created.id}`;
    event.currentTarget.reset();
  } catch (error) {
    status.textContent = error.message;
  }
});

document.querySelector("#tier-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!(await requireOrganizer())) return;
  const data = new FormData(event.currentTarget);
  status.textContent = "Adding tier...";
  try {
    await addTier(data.get("eventId"), {
      name: data.get("name"),
      priceCents: Number(data.get("price")) * 100,
      capacity: Number(data.get("capacity")),
    });
    status.textContent = "Ticket tier added.";
  } catch (error) {
    status.textContent = error.message;
  }
});

document.querySelector("#publish-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!(await requireOrganizer())) return;
  const data = new FormData(event.currentTarget);
  status.textContent = "Publishing event...";
  try {
    await publishEvent(data.get("eventId"));
    status.textContent = "Event published.";
  } catch (error) {
    status.textContent = error.message;
  }
});

if (!getSessionUser()) status.textContent = "Please log in as an organizer.";
