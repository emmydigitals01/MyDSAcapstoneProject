import { login, signup } from "../api.js";
import { setSession } from "../session.js";

const form = document.querySelector("#auth-form");
const status = document.querySelector("#auth-status");

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  status.textContent = "Please wait...";
  const submitter = event.submitter;
  const data = new FormData(form);
  const input = {
    email: data.get("email"),
    password: data.get("password"),
  };
  if (submitter?.value === "signup") input.username = data.get("username");

  try {
    const result = submitter?.value === "signup"
      ? await signup(input)
      : await login(input);
    setSession(result);
    status.textContent = "Signed in successfully.";
    window.setTimeout(() => {
      window.location.href = "/tickets.html";
    }, 300);
  } catch (error) {
    status.textContent = error.message;
  }
});
