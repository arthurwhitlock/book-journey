/** A look chosen once for the whole site. It lives on <html data-…> and in this browser's storage. */
export type RootSetting<Value extends string> = {
  storageKey: string;
  /** Its name in `dataset`, such as "colorVision" for data-color-vision. */
  name: string;
  values: readonly Value[];
  fallback: Value;
};

/** Runs before the first paint, so nobody sees the usual look flash before their own. */
export function rootSettingScript({ storageKey, name, values, fallback }: RootSetting<string>) {
  const chosen = JSON.stringify(values.filter((value) => value !== fallback));
  return `try{var v=localStorage.getItem("${storageKey}");if(${chosen}.includes(v))document.documentElement.dataset.${name}=v}catch(e){}`;
}
