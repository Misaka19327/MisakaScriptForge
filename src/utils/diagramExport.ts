/**
 * Appends a static Mermaid flowchart block to the end of a Markdown document.
 * Intentionally does not insert auto-refresh sentinel comments so subsequent
 * sidebar refreshes never overwrite the appended diagram.
 */
export function appendMermaidToDocumentEnd(
  docContent: string,
  mermaidCode: string
): string {
  const trimmedDoc = docContent.replace(/\s+$/, "");
  const block = ["```mermaid", mermaidCode.trim(), "```"].join("\n");
  if (!trimmedDoc) {
    return `${block}\n`;
  }
  return `${trimmedDoc}\n\n${block}\n`;
}

/**
 * Wraps a JPEG byte stream into a valid single-page PDF 1.4 document.
 * Uses pure ASCII + binary stream offsets so it works offline in Obsidian
 * without external PDF libraries.
 */
export function buildSingleImagePdf(
  jpegBytes: Uint8Array,
  widthPx: number,
  heightPx: number
): Uint8Array {
  const safeW = Math.max(1, Math.round(widthPx));
  const safeH = Math.max(1, Math.round(heightPx));
  // Convert px to PDF points (72 pt/in at 96 dpi -> 0.75 pt/px), capped cleanly
  const ptW = Math.max(72, Math.round(safeW * 0.75 * 100) / 100);
  const ptH = Math.max(72, Math.round(safeH * 0.75 * 100) / 100);

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let byteOffset = 0;
  const offsets: number[] = [0]; // object 0 is always free

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    byteOffset += bytes.length;
  };
  const pushStr = (s: string) => {
    pushBytes(encoder.encode(s));
  };

  pushStr("%PDF-1.4\n%\xFF\xFF\xFF\xFF\n");

  // 1: Catalog
  offsets.push(byteOffset);
  pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  // 2: Pages
  offsets.push(byteOffset);
  pushStr("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

  // 3: Page
  offsets.push(byteOffset);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ptW} ${ptH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  // 4: Image XObject (JPEG /DCTDecode)
  offsets.push(byteOffset);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${safeW} /Height ${safeH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr("\nendstream\nendobj\n");

  // 5: Page Content Stream
  const contentStream = `q\n${ptW} 0 0 ${ptH} 0 0 cm\n/Im0 Do\nQ\n`;
  const contentBytes = encoder.encode(contentStream);
  offsets.push(byteOffset);
  pushStr(
    `5 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`
  );
  pushBytes(contentBytes);
  pushStr("endstream\nendobj\n");

  // Cross-reference table
  const xrefOffset = byteOffset;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr("0000000000 65535 f \n");
  for (let i = 1; i < offsets.length; i++) {
    const offStr = String(offsets[i]).padStart(10, "0");
    pushStr(`${offStr} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const out = new Uint8Array(byteOffset);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

/**
 * Renders an SVG element to high-DPI JPEG bytes via an offscreen canvas.
 */
export async function svgElementToJpegBytes(
  svgEl: SVGSVGElement,
  scale = 2
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  const bbox = svgEl.getBoundingClientRect();
  const viewBox = svgEl.viewBox?.baseVal;
  const rawW =
    Math.ceil(bbox.width) ||
    Math.ceil(viewBox?.width ?? 0) ||
    Number(svgEl.getAttribute("width")) ||
    800;
  const rawH =
    Math.ceil(bbox.height) ||
    Math.ceil(viewBox?.height ?? 0) ||
    Number(svgEl.getAttribute("height")) ||
    600;

  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("xmlns:xhtml", "http://www.w3.org/1999/xhtml");
  clone.setAttribute("width", String(rawW));
  clone.setAttribute("height", String(rawH));

  const svgString = new XMLSerializer().serializeToString(clone);
  const svgBase64 = btoa(unescape(encodeURIComponent(svgString)));
  const dataUrl = `data:image/svg+xml;base64,${svgBase64}`;

  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("SVG 图像解码失败，请尝试切换浅色主题或改用 Markdown 导出。"));
    img.src = dataUrl;
  });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(rawW * scale));
  canvas.height = Math.max(1, Math.round(rawH * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("无法创建 Canvas 2D 上下文。");
  }

  // Fill solid background because JPEG has no alpha channel
  const bg =
    getComputedStyle(document.body).getPropertyValue("--background-primary").trim() ||
    "#ffffff";
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0, rawW, rawH);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error("Canvas 导出 JPEG 失败。"));
      },
      "image/jpeg",
      0.95
    );
  });

  const buf = await blob.arrayBuffer();
  return {
    bytes: new Uint8Array(buf),
    width: canvas.width,
    height: canvas.height,
  };
}

export function triggerBinaryDownload(
  bytes: Uint8Array | string,
  filename: string,
  mimeType: string
): void {
  const blobPart: BlobPart =
    typeof bytes === "string"
      ? bytes
      : bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength
        ) as ArrayBuffer;
  const blob = new Blob([blobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
