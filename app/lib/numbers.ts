import type { Contact } from "../../src/contract/tracking";
import type { Text } from "../../src/copy/text";

// The numbers to call, one list for Nomor penting and the numbers sheet over a report: the emergency
// numbers with 112 first, then the information lines. The sent report's card keeps its own six.
const CALL_NOW = ["112", "110", "113", "115", "119"] as const;
export const INFORMATION = [
  { number: "117", label: "card.sent.numbers.117" },
  { number: "196", label: "numbers.row.196" },
  { number: "1500-567", label: "numbers.row.1500567" },
] as const;

export const callNowRows = () => CALL_NOW.map((number) => ({ number, label: `card.sent.numbers.${number}` }));

// A chat with an Indonesian number, however it is written: with its 0, its country's code or both.
export const whatsappLink = (number: string) => `https://wa.me/62${number.replace(/\D/g, "").replace(/^(62)?0?/, "")}`;

// The rows a BPBD adds to the numbers to call: the one to ring, and the one for WhatsApp.
export function bpbdRows(t: Text, contact: Contact) {
  if (contact.level === "national") return [];
  const { name, phone, whatsapp, messagesOnly } = contact;
  const label = t("emergency.callBpbd", { name });
  return [
    ...(messagesOnly ? [] : [{ number: phone, label }]),
    ...(whatsapp
      ? [{ number: t("card.sent.contact.whatsapp", { phone: whatsapp }), label, chat: whatsappLink(whatsapp) }]
      : []),
  ];
}
