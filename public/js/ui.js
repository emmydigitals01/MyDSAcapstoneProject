export function formatPrice(priceCents) {
  if (!Number.isInteger(priceCents)) {
    throw new TypeError("priceCents must be a whole number");
  }
  return `₦${(priceCents / 100).toLocaleString("en-NG", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);

  for (const [name, value] of Object.entries(props)) {
    if (name === "className") {
      node.className = value;
    } else if (name === "text") {
      node.textContent = value;
    } else if (name === "style" && value && typeof value === "object") {
      Object.assign(node.style, value);
    } else if (name.startsWith("on") && typeof value === "function") {
      node.addEventListener(name.slice(2).toLowerCase(), value);
    } else if (value !== false && value !== undefined && value !== null) {
      node.setAttribute(name, value === true ? "" : String(value));
    }
  }

  const items = Array.isArray(children) ? children : [children];
  for (const child of items) {
    if (child instanceof Node) {
      node.append(child);
    } else if (child !== undefined && child !== null) {
      node.append(document.createTextNode(String(child)));
    }
  }

  return node;
}
