// Resolve the browser API only at extension entry points. Shared logic and
// tests receive the specific capabilities they use.
export const extension = typeof browser !== "undefined" ? browser : chrome;
