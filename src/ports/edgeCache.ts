// Answers that are the same for many readers, kept a short while in this process, so a busy page does not
// read the database and work them out again for each of them.
export type EdgeCache = {
  // What is kept under the key, or else what make answers, kept for its seconds. While one make of a key is
  // under way, every other reader of the key waits for its answer.
  keep<T>(key: string, seconds: number, make: () => Promise<T>): Promise<T>;
  // Drops what is kept under every key that starts so, and keeps nothing a make of them under way answers.
  forget(prefix: string): void;
};
