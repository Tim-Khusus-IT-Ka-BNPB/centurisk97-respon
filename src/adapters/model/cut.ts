// The Indonesian comes last and is long. Of one still being written its whole words are kept, with dots for the rest.
const INDONESIAN = /^,\s*"indonesian":\s*"((?:[^"\\]|\\.)*)\s/;

// What is whole of an answer that stops in the middle, as JSON of its own: the values that are finished, and in a list
// the finished items. Empty when nothing is.
export function wholeSoFar(text: string): string {
  const open: string[] = [];
  let end = 0;
  let closing = "";
  let quoted = false;
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at] as string;
    if (quoted) {
      if (char === "\\") at += 1;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === "{") open.push("}");
    else if (char === "[") open.push("]");
    else {
      const closes = char === "}" || char === "]";
      if (closes) open.pop();
      // A value of the answer itself ends with a comma, an item of a list in it with its own bracket.
      if ((closes && open.length === 2) || (char === "," && open.length === 1)) {
        end = closes ? at + 1 : at;
        closing = open.toReversed().join("");
      }
    }
  }
  if (end === 0) return "";
  const words = INDONESIAN.exec(text.slice(end))?.[1];
  return `${text.slice(0, end)}${words === undefined ? "" : `,"indonesian":"${words} ..."`}${closing}`;
}
