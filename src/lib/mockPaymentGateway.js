export class MockPaymentGateway {
  async charge(options = {}) {
    if (
      typeof options === "object" &&
      options !== null &&
      Object.prototype.hasOwnProperty.call(options, "cardNumber")
    ) {
      throw new TypeError("The payment gateway must not receive cardNumber");
    }

    const decline =
      options === true ||
      (typeof options === "object" &&
        options !== null &&
        (options.decline === true || options.declined === true));

    if (decline) {
      return { success: false, status: "declined" };
    }
    return { success: true, status: "paid" };
  }

  async refund(options = {}) {
    if (!Number.isInteger(options.amountCents) || options.amountCents < 0) {
      throw new TypeError("refund amountCents must be a whole number");
    }
    return {
      success: true,
      status: "refunded",
      amountCents: options.amountCents,
      refundReference: `RF-${Date.now()}-${Math.floor(Math.random() * 1000000)}`,
    };
  }
}

export async function charge(options = {}) {
  return new MockPaymentGateway().charge(options);
}

export async function refund(options = {}) {
  return new MockPaymentGateway().refund(options);
}

export default MockPaymentGateway;
