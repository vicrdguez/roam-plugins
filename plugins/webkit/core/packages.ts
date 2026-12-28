/** Loads each npm package at its first use. See packages.js for why the core is handed it and never imports it. */
export type Packages = typeof import("../packages.js");
