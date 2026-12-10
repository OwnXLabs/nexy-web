/** On a phone, the CSS `bottom` that puts a note 10px above the message box (measured from `floor`, the bottom
 *  edge of whatever the note is placed in); "" elsewhere or when the box is not on screen, so the stylesheet rules. */
export function aboveComposer(floor: number): string {
  const r = innerWidth <= 820 ? document.querySelector<HTMLElement>(".composer")?.getBoundingClientRect() : undefined;
  return r && r.height > 0 && r.top > 0 && r.top < innerHeight ? `${Math.round(floor - r.top + 10)}px` : "";
}
