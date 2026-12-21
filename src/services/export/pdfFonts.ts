import boldUrl from './fonts/NotoSans-Bold.ttf?url';
import regularUrl from './fonts/NotoSans-Regular.ttf?url';
import type { PdfFonts } from './pdf';

/**
 * The PDF font files ship with the app (Noto Sans, SIL Open Font License) and
 * are read from the app's own files: no font service is contacted.
 */
export async function loadPdfFonts(): Promise<PdfFonts> {
  const read = async (url: string) => new Uint8Array(await (await fetch(url)).arrayBuffer());
  const [regular, bold] = await Promise.all([read(regularUrl), read(boldUrl)]);
  return { regular, bold };
}
