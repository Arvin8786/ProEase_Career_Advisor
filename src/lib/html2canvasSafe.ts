import html2canvas, { Options } from 'html2canvas-pro';

export async function safeHtml2Canvas(element: HTMLElement, options?: Partial<Options>): Promise<HTMLCanvasElement> {
  return html2canvas(element, {
    ...options,
    onclone: (clonedDoc) => {
      // Call user's custom onclone if provided
      if (options && typeof options.onclone === 'function') {
        (options.onclone as any)(clonedDoc, element);
      }
    }
  });
}
