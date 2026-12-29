import type { Recap } from '@rere/core';
import { recapHtml } from '@rere/core';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { BrowserWindow } from 'electron';

export async function recapDocx(recap: Recap): Promise<Buffer> {
  const lines = (text: string) => text.split('\n').map((line, index) => new TextRun({ text: line, ...(index ? { break: 1 } : {}) }));
  const document = new Document({
    creator: 'Rere',
    title: recap.title,
    styles: {
      default: {
        document: { run: { font: 'Arial', size: 22 } },
        heading1: { run: { size: 34, bold: true, color: '14202B' }, paragraph: { spacing: { after: 80 } } },
        heading2: { run: { size: 25, bold: true, color: '17456B' }, paragraph: { spacing: { before: 280, after: 80 } } },
        listParagraph: { paragraph: { spacing: { after: 60 } } },
      },
    },
    sections: [
      {
        children: [
          new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(`Recap: ${recap.title}`)] }),
          ...recap.facts.map((fact) => new Paragraph({ children: [new TextRun(fact)] })),
          new Paragraph({
            spacing: { before: 160 },
            children: [new TextRun({ text: 'Outcome: ', bold: true }), ...lines(recap.outcome)],
          }),
          new Paragraph({ children: [new TextRun({ text: recap.result, italics: true })] }),
          ...recap.sections.flatMap((section) => [
            new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(section.title)] }),
            ...section.lines.map((line) => new Paragraph({ bullet: { level: 0 }, children: lines(line.text) })),
          ]),
          ...(recap.note
            ? [
                new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun('Ghi chú thêm')] }),
                new Paragraph({ children: lines(recap.note) }),
              ]
            : []),
        ],
      },
    ],
  });
  return Packer.toBuffer(document);
}

export async function recapPdf(recap: Recap): Promise<Buffer> {
  const page = `<!doctype html><html lang="vi"><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <style>
      body { font: 11pt/1.5 "Segoe UI", -apple-system, "Helvetica Neue", Arial, sans-serif; color: #14202b; margin: 0 }
      h2 { font-size: 18pt; margin: 0 0 8pt } h3 { font-size: 12.5pt; margin: 16pt 0 4pt; break-after: avoid }
      p { margin: 0 0 6pt } ul { margin: 0; padding-left: 16pt } li { margin-bottom: 3pt; break-inside: avoid }
    </style><body>${recapHtml(recap)}</body></html>`;
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`);
    return await window.webContents.printToPDF({ pageSize: 'A4', margins: { top: 0.8, bottom: 0.8, left: 0.8, right: 0.8 } });
  } finally {
    window.destroy();
  }
}
