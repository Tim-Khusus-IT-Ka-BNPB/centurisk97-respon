// The client address as a limit bucket: an IPv4 address whole, an IPv6 address by its /64
// prefix. Only x-client-address is read: Caddy sets it to the connection's own address on the server,
// and the Node server to the socket's on one's own machine. x-forwarded-for is the client's to write.
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const MAPPED_IPV4 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/;
const HEXTET = /^[0-9a-f]{1,4}$/;
const IPV6_GROUPS = 8;
const PREFIX_GROUPS = 4;

function ipv4(text: string): string | null {
  const match = IPV4.exec(text);
  if (!match) return null;
  const octets = match.slice(1).map(Number);
  return octets.every((octet) => octet <= 255) ? octets.join(".") : null;
}

function groupsOf(part: string | undefined): string[] {
  return part === undefined || part === "" ? [] : part.split(":");
}

function ipv6Prefix(text: string): string | null {
  const mapped = MAPPED_IPV4.exec(text);
  if (mapped) return ipv4(mapped[1] as string);
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = groupsOf(halves[0]);
  const tail = groupsOf(halves[1]);
  const compressed = halves.length === 2;
  const missing = IPV6_GROUPS - head.length - tail.length;
  if (compressed ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...Array<string>(missing).fill("0"), ...tail];
  if (!groups.every((group) => HEXTET.test(group))) return null;
  const prefix = groups.slice(0, PREFIX_GROUPS).map((group) => Number.parseInt(group, 16).toString(16));
  return `${prefix.join(":")}::/64`;
}

export function addressBucket(text: string): string | null {
  const lower = text.toLowerCase();
  return lower.includes(":") ? ipv6Prefix(lower) : ipv4(lower);
}

const LOOPBACK_BUCKET = "loopback";

// Null means the request carries no usable address and is refused.
export function clientAddress(headers: Headers, fallback: "loopback" | null): string | null {
  const value = headers.get("x-client-address")?.trim() ?? "";
  if (value === "") return fallback === null ? null : LOOPBACK_BUCKET;
  return addressBucket(value);
}

// The address a request is counted under on one's own machine (local and test): its socket's. In the
// browser tests each test names its own (e2e/support.ts), so one run's per-address limits never meet
// another test's; a name is kept only in test, and only from this machine.
export function ownMachineAddress(appEnv: string, named: string | null, socket: string | undefined): string {
  const own = (socket ?? "").replace(/^::ffff:/, "");
  const loopback = own === "127.0.0.1" || own === "::1";
  return appEnv === "test" && loopback && named !== null && addressBucket(named) !== null ? named : own;
}
