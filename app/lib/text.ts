import { createContext, useContext } from "react";
import { makeText, type Text } from "../../src/copy/text";

export const TextContext = createContext<Text>(makeText({}));

// A field's unit as the kit sets it, right after the label: with its space the two are read as words apart.
export const unitText = (words: string) => ` ${words}`;

export const useText = () => useContext(TextContext);
