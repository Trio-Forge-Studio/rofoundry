interface Disposable {
  dispose(): void;
}

/** Remembers what a scene created for itself, to free it from the graphics card at the end. */
export class Owned {
  readonly #things: Disposable[] = [];

  add<T extends Disposable>(thing: T): T {
    this.#things.push(thing);
    return thing;
  }

  addAll(...things: Disposable[]): void {
    this.#things.push(...things);
  }

  dispose(): void {
    for (const thing of this.#things) thing.dispose();
    this.#things.length = 0;
  }
}
