import { DomainError } from "../domain/errors.js";
import { newId } from "../domain/ids.js";
import { hashPassword, verifyPassword } from "../lib/password.js";
import { signToken } from "../lib/token.js";

const VALID_ROLES = new Set(["attendee", "organizer", "staff"]);

export function createAuthService(repository) {
  async function createUser(input = {}) {
    if (input === null || typeof input !== "object" || Array.isArray(input)) {
      throw new DomainError("Signup input must be an object");
    }
    if (typeof input.email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
      throw new DomainError("Email must be valid", "VALIDATION");
    }
    if (typeof input.password !== "string" || input.password.length < 8) {
      throw new DomainError("Password must be at least 8 characters", "VALIDATION");
    }
    if (!VALID_ROLES.has(input.role)) {
      throw new DomainError("Role must be attendee, organizer or staff", "VALIDATION");
    }

    const email = input.email.trim().toLowerCase();
    if (await repository.getUserByEmail(email)) {
      throw new DomainError("An account with that email already exists", "EMAIL_TAKEN");
    }

    const passwordHash = await hashPassword(input.password);
    const user = await repository.createUser({
      id: newId(),
      email,
      passwordHash,
      role: input.role,
      name: email,
    });
    const token = signToken({ sub: user.id, email: user.email, role: user.role });
    return { token, user: { id: user.id, email: user.email, role: user.role } };
  }

  async function login(input = {}) {
    const invalidCredentials = () =>
      new DomainError("Email or password is incorrect", "INVALID_CREDENTIALS");
    if (input === null || typeof input !== "object" || Array.isArray(input)) {
      throw invalidCredentials();
    }
    if (typeof input.email !== "string" || typeof input.password !== "string") {
      throw invalidCredentials();
    }
    const user = await repository.getUserByEmail(input.email.trim().toLowerCase());
    if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
      throw invalidCredentials();
    }
    const token = signToken({ sub: user.id, email: user.email, role: user.role });
    return { token, user: { id: user.id, email: user.email, role: user.role } };
  }

  return { signup: createUser, login };
}
