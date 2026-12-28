// Each person's own switch. A plugin is installed for the whole Pi, so nobody's page changes until they turn it on.
import { bool } from "@earendil-works/pi-roam/v1";
import { themePlugin } from "./plugin.ts";

export const Enabled = themePlugin.preference<boolean>("enabled", { version: 1, schema: bool(), default: false });
