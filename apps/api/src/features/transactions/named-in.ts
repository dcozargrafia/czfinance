import { normalize } from './suggest-key.ts';

/** Whole words, so "Luz" is not found inside "Andaluza". */
const words = (text: string) =>
  ` ${normalize(text)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;

/** Whether a text has a name in it, whatever its case, its accents and its punctuation. */
export const namedIn = (text: string, name: string) => words(name).trim() !== '' && words(text).includes(words(name));
