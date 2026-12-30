/** Text for use inside an HTML string. Names and addresses can come from the public registration form. */
export const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
