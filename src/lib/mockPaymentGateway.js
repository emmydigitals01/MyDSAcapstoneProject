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
}

export async function charge(options = {}) {
  return new MockPaymentGateway().charge(options);
}

export default MockPaymentGateway;
