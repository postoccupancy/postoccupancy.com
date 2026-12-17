// The controller owns all audio, MIDI, router subscriptions and rendering.
export function openDashboardPresentation(surface: HTMLElement, title: string) {
  const popup = window.open('', '_blank', 'popup,width=1200,height=800');
  if (!popup) return;
  const doc = popup.document;
  doc.title = title + ' — Presentation';
  doc.documentElement.lang = document.documentElement.lang;
  doc.body.style.cssText = 'margin:0;padding:24px;box-sizing:border-box;min-height:100vh;';
  const output = doc.createElement('main');
  doc.body.replaceChildren(output);
  for (const style of document.querySelectorAll('style,link[rel="stylesheet"]')) {
    doc.head.appendChild(doc.importNode(style, true));
  }
  function refresh() {
    if (popup!.closed || !surface.isConnected) { window.clearInterval(timer); return; }
    const background = getComputedStyle(document.body);
    doc.body.style.backgroundColor = background.backgroundColor;
    doc.body.style.color = background.color;
    doc.body.style.fontFamily = background.fontFamily;
    const next = doc.createDocumentFragment();
    for (const source of surface.querySelectorAll<HTMLElement>('[data-presentation-output]')) {
      const copy = doc.importNode(source, true);
      const originals = source.querySelectorAll('canvas');
      const canvases = copy.querySelectorAll('canvas');
      function draw(from: HTMLCanvasElement, to: HTMLCanvasElement) {
        to.width = from.width; to.height = from.height;
        if (from.width && from.height) to.getContext('2d')?.drawImage(from, 0, 0);
      }
      if (source instanceof HTMLCanvasElement) draw(source, copy as HTMLCanvasElement);
      originals.forEach((canvas, i) => draw(canvas, canvases[i]));
      copy.querySelectorAll('button,input,select,textarea,label,[data-presentation-hide],script,iframe,object,embed').forEach(el => el.remove());
      copy.querySelectorAll('a').forEach(el => el.replaceWith(doc.createTextNode(el.textContent || '')));
      for (const el of [copy, ...copy.querySelectorAll('*')]) {
        for (const attr of Array.from(el.attributes)) if (attr.name.startsWith('on')) el.removeAttribute(attr.name);
      }
      copy.style.pointerEvents = 'none';
      next.appendChild(copy);
    }
    output.replaceChildren(next);
  }
  const timer = window.setInterval(refresh, 100);
  refresh();
}
