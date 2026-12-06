// Keep PDF bytes in the fixture so the server exercises the real text parser.
export function resumePdf(lines: string[] = []) {
  const printing = lines
    .map((line, index) => `${index ? "0 -27 Td " : ""}(${line.replace(/[()\\]/g, "\\$&")}) Tj`)
    .join("\n");
  const stream = lines.length
    ? `BT /F1 16 Tf 60 770 Td\n${printing}\nET\n`
    : "q 0.7 g 45 570 500 150 re f Q\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, index) => {
    const offset = Buffer.byteLength(pdf);
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  return Buffer.from(
    `${pdf}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
  );
}

export const sampleLines = [
  "LIN CHEN | FRONTEND ENGINEER",
  "PROFILE",
  "Frontend engineer building accessible internal tools and design systems.",
  "WORK EXPERIENCE",
  "2021 - PRESENT | Northwind Studio",
  "Built a reusable component library for two product teams.",
  "Improved dashboard page load from 2.8 seconds to 1.6 seconds.",
  "PROJECTS",
  "Field Notes: built an offline-first documentation portal.",
  "SKILLS",
  "Vue: maintained shared UI components and accessibility tests.",
  "TypeScript: developed typed application APIs.",
];

export const testProvider = {
  type: "openai-compatible",
  endpoint: "http://127.0.0.1:9/v1",
  model: "test-resume-import",
  credential: { kind: "none" },
  sendingScope: "conversation",
  capabilities: {
    streaming: "supported",
    structuredOutput: "supported",
    cancellation: "supported",
    imageInput: "supported",
  },
};
