// A page's words never wait longer than this for what is an extra on it, as its map.
const WAIT_MS = 500;

// What a page reads beside its words: the answer, or what stands in its place when it is late or fails.
export async function inTime<T>(read: () => Promise<T>, instead: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(resolve, WAIT_MS, instead);
  });
  return Promise.race([read().catch(() => instead), late]).finally(() => clearTimeout(timer));
}
