import { defaultLang, languages, ui, type Lang, type UIKey } from "./ui";

export function getLangFromUrl(url: URL): Lang {
  const [, first] = url.pathname.split("/");
  if (first && first in languages) return first as Lang;
  return defaultLang;
}

export function t(lang: Lang) {
  return (key: UIKey): string => ui[lang][key] ?? ui[defaultLang][key];
}

/** Prefix a root-absolute path for the given locale. EN is unprefixed. */
export function localizePath(path: string, lang: Lang): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  const stripped = clean.replace(/^\/es(?=\/|$)/, "") || "/";
  if (lang === defaultLang) return stripped;
  return stripped === "/" ? "/es/" : `/es${stripped}`;
}

/** Same path in the other locale. */
export function alternatePath(path: string, lang: Lang): string {
  const other: Lang = lang === "en" ? "es" : "en";
  return localizePath(path, other);
}
