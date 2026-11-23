// A first-in-first-out linked-list queue for sold-out ticket-tier waitlists.
export class Queue {
  // Private fields keep the linked-list structure outside direct mutation.
  #head = null;
  #tail = null;
  #length = 0;

  // Add a value to the back of the line.
  enqueue(value) {
    if (arguments.length === 0) {
      throw new TypeError("Queue.enqueue requires a value");
    }

    const node = { value, next: null };
    if (this.#tail === null) {
      // The new node is both the head and tail in an empty queue.
      this.#head = node;
      this.#tail = node;
    } else {
      // Link the previous tail to the new tail.
      this.#tail.next = node;
      this.#tail = node;
    }
    this.#length += 1;
  }

  // Remove and return the value from the front of the line.
  dequeue() {
    if (this.#head === null) {
      return undefined;
    }

    const node = this.#head;
    this.#head = node.next;
    if (this.#head === null) {
      // The queue is empty, so it no longer has a tail.
      this.#tail = null;
    }
    node.next = null;
    this.#length -= 1;
    return node.value;
  }

  // Return the next value without removing it.
  peek() {
    return this.#head === null ? undefined : this.#head.value;
  }

  // Maintain the size separately so reading it is always O(1).
  get size() {
    return this.#length;
  }
}
