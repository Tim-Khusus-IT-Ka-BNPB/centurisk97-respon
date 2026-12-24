import type { ApiCall } from "../../src/api/bridge";
import type { Newest } from "../../src/contract/publicFeed";

// What the home waits for them: they are an extra there, and its report button waits for nothing.
const WAIT_MS = 300;

// The newest events of the public feed; none when the answer is late or fails, as when there are none.
export async function loadNewest(api: ApiCall): Promise<Newest["entries"]> {
  const read = async () => {
    const response = await api("GET", "/feed/newest");
    return response.ok ? ((await response.json()) as Newest).entries : [];
  };
  const late = new Promise<[]>((settle) => setTimeout(settle, WAIT_MS, []));
  return Promise.race([read().catch(() => []), late]);
}
