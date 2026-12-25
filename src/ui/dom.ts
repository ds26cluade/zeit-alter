export const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
export const dialog = (id: string): HTMLDialogElement => $<HTMLDialogElement>(id);

/** Element mit Text und Klasse. Inhalte landen nie als HTML in der Seite. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function button(label: string, onClick: () => void, options: { sub?: string; className?: string; disabled?: boolean } = {}): HTMLButtonElement {
  const b = el('button', label, options.className);
  if (options.sub) b.append(el('small', options.sub));
  b.disabled = options.disabled ?? false;
  b.addEventListener('click', onClick);
  return b;
}

/** Rückfrage vor Schritten, die etwas verwerfen. */
export function ask(title: string, text: string, yes: string, onYes: () => void): void {
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  $('confirm-yes').textContent = yes;
  $('confirm-yes').onclick = () => {
    dialog('confirm').close();
    onYes();
  };
  if (!dialog('confirm').open) dialog('confirm').showModal();
}
