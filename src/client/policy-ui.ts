import { linkFor } from "./source-links.js";
import { RequestError } from "./assistant-api.js";

export function byId<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}

export function node<T extends keyof HTMLElementTagNameMap>(
  tag: T,
  text?: string,
  className?: string,
) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

export function button(text: string, action: () => void, primary = false) {
  const element = node(
    "button",
    text,
    "button " + (primary ? "primary" : "secondary"),
  );
  element.type = "button";
  element.onclick = action;
  return element;
}

export function link(text: string, href: string, external = false) {
  if (external && !linkFor(href)) return node("span", "Source link unavailable.");
  const element = node("a", text);
  element.href = href;
  if (external) {
    element.target = "_blank";
    element.rel = "noopener noreferrer";
  }
  return element;
}

export function group(title: string, content: Node) {
  const details = node("details", undefined, "policy-disclosure");
  details.append(node("summary", title), content);
  return details;
}

export function field(
  title: string,
  input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
) {
  const label = node("label", undefined, "policy-field");
  label.append(node("span", title), input);
  return label;
}

export function input(value = "", required = false, type = "text") {
  const element = node("input");
  element.type = type;
  element.required = required;
  element.value = value;
  return element;
}

export function menu(entries: Array<[string, string]>, placeholder?: string) {
  const control = node("select");
  if (placeholder) control.add(new Option(placeholder, ""));
  for (const [value, description] of entries)
    control.add(new Option(description, value));
  return control;
}

export function facts(
  items: Array<[string, string | number | null | undefined]>,
) {
  const list = node("dl", undefined, "policy-facts");
  for (const [label, value] of items) {
    list.append(node("dt", label), node("dd", String(value ?? "Unknown")));
  }
  return list;
}

export const title = (identifier: string) =>
  identifier.replace(/[_-]/g, " ").replace(/^./, (c) => c.toUpperCase());

export function statusMessage(error: unknown) {
  return error instanceof RequestError
    ? error.message
    : "HuaRun could not finish this action. Please try again.";
}
