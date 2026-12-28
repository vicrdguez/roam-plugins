// The npm packages the web core needs, each loaded at its first use.
// Roam's plugin build has no dynamic import and refuses import.meta, which undici, linkedom and unpdf use. So this file
// is never bundled: worker.ts loads it from the plugin's folder as a real ES module, and Node resolves the packages from
// the plugin's own node_modules. A session that never uses the web loads none of them (undici alone takes 25 MB).
export const undici = () => import("undici");
export const linkedom = () => import("linkedom");
export const readability = () => import("@mozilla/readability");
export const turndown = () => import("turndown");
export const defuddle = () => import("defuddle/node");
export const unpdf = () => import("unpdf");
export const pdfjs = () => import("unpdf/pdfjs");
