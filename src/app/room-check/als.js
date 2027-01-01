/** Stands in for Node's AsyncLocalStorage; right as long as one call runs at a time. */
export class AsyncLocalStorage {
  getStore() { return this.store; }
  run(store, callback, ...args) {
    const before = this.store;
    this.store = store;
    let result;
    try { result = callback(...args); } catch (error) { this.store = before; throw error; }
    if (result && typeof result.then === "function") {
      return Promise.resolve(result).finally(() => { this.store = before; });
    }
    this.store = before;
    return result;
  }
}
