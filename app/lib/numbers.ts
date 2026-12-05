// The numbers to call, one list for Nomor penting and the numbers sheet over a report: the emergency
// numbers with 112 first, then the information lines. The sent report's card keeps its own six.
const CALL_NOW = ["112", "110", "113", "115", "119"] as const;
export const INFORMATION = [
  { number: "117", label: "card.sent.numbers.117" },
  { number: "196", label: "numbers.row.196" },
  { number: "1500-567", label: "numbers.row.1500567" },
] as const;

export const callNowRows = () => CALL_NOW.map((number) => ({ number, label: `card.sent.numbers.${number}` }));
