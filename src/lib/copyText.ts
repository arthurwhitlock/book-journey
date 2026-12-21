/**
 * Copies text. Some browsers, and pages opened inside other apps, have no clipboard
 * access or refuse it; there the old way with a hidden field still works.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fall through to the old way.
  }
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.style.position = "fixed";
  field.style.opacity = "0";
  // In full screen, only what is inside the full-screen element can be selected.
  (document.fullscreenElement ?? document.body).appendChild(field);
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
  }
}
