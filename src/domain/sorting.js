export function mergeSort(items, compare) {
  if (!Array.isArray(items)) {
    throw new TypeError("items must be an array");
  }
  if (typeof compare !== "function") {
    throw new TypeError("compare must be a function");
  }

  function merge(left, right) {
    const merged = [];
    let leftIndex = 0;
    let rightIndex = 0;

    while (leftIndex < left.length && rightIndex < right.length) {
      if (compare(left[leftIndex], right[rightIndex]) <= 0) {
        merged.push(left[leftIndex]);
        leftIndex += 1;
      } else {
        merged.push(right[rightIndex]);
        rightIndex += 1;
      }
    }

    while (leftIndex < left.length) {
      merged.push(left[leftIndex]);
      leftIndex += 1;
    }
    while (rightIndex < right.length) {
      merged.push(right[rightIndex]);
      rightIndex += 1;
    }
    return merged;
  }

  function sort(values) {
    if (values.length <= 1) {
      return values.slice();
    }

    const middle = Math.floor(values.length / 2);
    return merge(sort(values.slice(0, middle)), sort(values.slice(middle)));
  }

  return sort(items);
}
