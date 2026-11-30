// The masked message travels to the model inside these tags, and the recorded model finds it there.
export const MESSAGE_OPEN = "<reporter_message>";
export const MESSAGE_CLOSE = "</reporter_message>";

// The reporter's messages read together for the guided steps travel inside their own tags, so the
// recorded model tells that read apart from a single message.
export const STORY_OPEN = "<reporter_messages>";
export const STORY_CLOSE = "</reporter_messages>";

// The fence tags of every model call, wherever the reporter typed them, are taken out of their words:
// words never close the data they travel in.
const FENCES = /<\s*\/?\s*(?:reporter_messages?|report|comment)\s*>/gi;
export const unfenced = (text: string): string => text.replace(FENCES, " ");

const TAGGED = new RegExp(`${MESSAGE_OPEN}([\\s\\S]*)${MESSAGE_CLOSE}`);

export function messageOf(user: string): string | null {
  return TAGGED.exec(user)?.[1] ?? null;
}
