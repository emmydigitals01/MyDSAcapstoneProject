export class Clock {
  constructor(now = () => Date.now()) {
    if (typeof now !== "function") {
      throw new TypeError("Clock now must be a function");
    }
    this._now = now;
  }

  now() {
    return this._now();
  }

  setNow(value) {
    if (value instanceof Date) {
      const timestamp = value.getTime();
      this._now = () => timestamp;
      return;
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      this._now = () => value;
      return;
    }
    if (typeof value === "string") {
      const timestamp = Date.parse(value);
      if (Number.isFinite(timestamp)) {
        this._now = () => timestamp;
        return;
      }
    }
    throw new TypeError("Clock time must be a Date, timestamp, or ISO string");
  }

  advance(milliseconds) {
    if (!Number.isFinite(milliseconds)) {
      throw new TypeError("Clock advance must be a finite number");
    }
    const current = this.now();
    this._now = () => current + milliseconds;
  }
}

export function createClock(now) {
  if (now && typeof now === "object" && typeof now.now === "function") {
    return now;
  }
  if (now && typeof now === "object" && Object.prototype.hasOwnProperty.call(now, "now")) {
    return new Clock(typeof now.now === "function" ? now.now : () => now.now);
  }
  return new Clock(now);
}

export const systemClock = new Clock();
export default systemClock;
