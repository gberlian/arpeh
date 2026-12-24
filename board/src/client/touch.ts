/** Owner 23 Dec: where the main input is touch (a phone or tablet), Enter adds a line and only the button sends. The
 * window's width does not matter, so a narrow window on a computer still sends on Enter. */
export const enterAddsLine = () => matchMedia('(pointer: coarse)').matches;
