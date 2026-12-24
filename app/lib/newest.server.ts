import type { ApiCall } from "../../src/api/bridge";
import type { Newest } from "../../src/contract/publicFeed";
import { inTime } from "./inTime";

// The newest events of the public feed for the home; none when the answer is late or fails, as when there are none.
export const loadNewest = (api: ApiCall): Promise<Newest["entries"]> =>
  inTime(async () => {
    const response = await api("GET", "/feed/newest");
    return response.ok ? ((await response.json()) as Newest).entries : [];
  }, []);
