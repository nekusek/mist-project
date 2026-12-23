import polish from "./pl.json";

export type Language = "pl" | "en";
export const initialLanguage: Language = localStorage.getItem("mist_language") === "en" ? "en" : "pl";
document.documentElement.lang = initialLanguage;

const english: Record<string, string> = {
  deploy: "Deploy",
  capture: "Capture",
  multicast_deploy: "Multicast deployment",
  login: "Signed in",
  login_failed: "Failed sign-in",
  pxe_deploy: "PXE deployment",
  pxe_capture: "PXE capture",
  host_register: "Computer registered",
  settings_update: "Mist settings changed",
  pxe_settings_update: "PXE settings changed",
};

// Translate UI strings only. Names, MACs, commands and other values are inserted afterwards.
export function tr(key: string, ...args: unknown[]) {
  const dictionary: Record<string, string> = document.documentElement.lang === "pl" ? polish : english;
  const text = Object.hasOwn(dictionary, key) ? dictionary[key] : key;
  return args.length ? text.replace(/\{(\d+)\}/g, (_, index) => String(args[Number(index)])) : text;
}
