export function download(filename: string, content: string, mimeType: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  // firefox cancels a download whose address is revoked before it has started
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
