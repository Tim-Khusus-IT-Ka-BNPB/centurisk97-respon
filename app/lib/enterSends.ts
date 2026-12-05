type Key = {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly isComposing: boolean;
  readonly keyCode: number;
};

// On a device with a mouse or trackpad Enter sends the message and Shift and Enter adds a line; while
// the keyboard's input method is still composing a word, Enter finishes the word and sends nothing. On
// a touch phone Enter adds a line and the send button sends.
export const sendsOnEnter = (event: Key, finePointer: boolean): boolean =>
  finePointer && event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229;

export const hasFinePointer = () =>
  typeof matchMedia === "function" && matchMedia("(hover: hover) and (pointer: fine)").matches;
