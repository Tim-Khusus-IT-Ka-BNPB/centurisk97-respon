// Words that name a report by its ticket number: the number goes to the next line whole, never cut at its dash.
export function WithTicket({ words, ticketNumber }: { readonly words: string; readonly ticketNumber: string }) {
  const [before, after] = words.split(ticketNumber);
  return (
    <>
      {before}
      <span className="inline-block">{ticketNumber}</span>
      {after}
    </>
  );
}
