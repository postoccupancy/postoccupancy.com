// Preserve the historical URI-escaped JSON / base64url wire format.
export function encodeSketchPayload(value: unknown): string {
  return btoa(encodeURIComponent(JSON.stringify(value)))
    .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

export function decodeSketchPayload(value: string | null, maxLength: number): unknown {
  if (!value || value.length > maxLength) throw new Error('Invalid sketch length');
  return JSON.parse(decodeURIComponent(atob(value.replaceAll('-', '+').replaceAll('_', '/'))));
}

export function sketchUrl(href: string, encodedState: string): string {
  const url = new URL(href);
  url.searchParams.delete('savedSketch');
  url.searchParams.set('sketch', encodedState);
  return url.toString();
}

export async function copySketchLink(encodedState: string): Promise<void> {
  await navigator.clipboard.writeText(sketchUrl(location.href, encodedState));
}
