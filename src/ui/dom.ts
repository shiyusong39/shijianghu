/** 极简 DOM 构造工具，避免引入框架。 */
type Child = Node | string | null | undefined | false | Array<Child>;

export interface HProps {
  class?: string;
  text?: string;
  attrs?: Record<string, string | number | boolean | undefined>;
  dataset?: Record<string, string>;
  onClick?: (event: MouseEvent) => void;
}

export function h(tag: string, props: HProps = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  if (props.class) el.className = props.class;
  if (props.text !== undefined) el.textContent = props.text;
  for (const [key, value] of Object.entries(props.attrs ?? {})) {
    if (value === undefined || value === false) continue;
    el.setAttribute(key, value === true ? "" : String(value));
  }
  for (const [key, value] of Object.entries(props.dataset ?? {})) {
    el.dataset[key] = value;
  }
  if (props.onClick) el.addEventListener("click", props.onClick);
  append(el, children);
  return el;
}

function append(el: Node, children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) {
      append(el, child);
    } else if (typeof child === "string") {
      el.appendChild(document.createTextNode(child));
    } else {
      el.appendChild(child);
    }
  }
}

export function clear(el: HTMLElement): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

export function render(el: HTMLElement, ...children: Child[]): void {
  clear(el);
  append(el, children);
}

export function stars(count: number, total = 3): HTMLElement {
  return h(
    "span",
    { class: "stars", attrs: { "aria-label": `${count} 星（满分 ${total} 星）` } },
    ...Array.from({ length: total }, (_, i) =>
      h("span", { class: i < count ? "star on" : "star", text: "★" }),
    ),
  );
}

export function percent(x: number): string {
  return `${Math.round(x * 100)}%`;
}
