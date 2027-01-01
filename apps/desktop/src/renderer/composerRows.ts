/**
 * Puts the text of a composer card on its own row, above the buttons, once it does not fit beside
 * them. It only sets an attribute, because the editor would lose its focus and its undo history if
 * it moved in the document. A ref callback.
 */
export function watchComposerRows(card: HTMLElement | null) {
  if (!card) return undefined;
  const measure = () => {
    const text = card.querySelector<HTMLElement>(".cm-content");
    if (text) card.toggleAttribute("data-tall", needsOwnRow(card, text));
  };
  // Mutations report before the paint, so a word that wraps never shows in the wrong layout.
  const mutations = new MutationObserver(measure);
  mutations.observe(card, { childList: true, characterData: true, subtree: true });
  let frame = 0;
  const sizes = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(measure);
  });
  for (const element of [card, ...buttons(card)]) sizes.observe(element);
  measure();
  return () => {
    mutations.disconnect();
    sizes.disconnect();
    cancelAnimationFrame(frame);
  };
}

const buttons = (card: HTMLElement) =>
  card.querySelectorAll<HTMLElement>(
    '[data-slot="composer-attach"], [data-slot="composer-actions"]',
  );

function needsOwnRow(card: HTMLElement, text: HTMLElement) {
  if (card.querySelector('[data-slot="composer-images"], [data-slot="composer-files"]'))
    return true;
  const [line, more] = text.querySelectorAll(".cm-line");
  if (!line || more) return !!more;
  const range = document.createRange();
  range.selectNodeContents(line);
  const { height, width } = range.getBoundingClientRect();
  const style = getComputedStyle(line);
  if (height > parseFloat(style.lineHeight) * 1.5) return true;
  if (!card.hasAttribute("data-tall")) return false;
  // The row is wider than the place beside the buttons. Measured against that place, a text that
  // just fits cannot switch back and forth between the two layouts.
  let room = text.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  for (const { offsetWidth } of buttons(card)) room -= offsetWidth;
  return width > room - 1;
}
