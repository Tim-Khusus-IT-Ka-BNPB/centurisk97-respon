// WebKit on iOS 26.5 and later sends an empty body for a file the page read from disk (WebKit bug 319985),
// so every picked file is sent as a copy held in memory.
export async function inMemory(file: Blob): Promise<Blob> {
  return new Blob([await file.arrayBuffer()], { type: file.type });
}

export async function withFilesInMemory(form: FormData): Promise<FormData> {
  const copy = new FormData();
  for (const [name, value] of form) {
    copy.append(
      name,
      typeof value === "string"
        ? value
        : new File([await value.arrayBuffer()], value.name, { type: value.type, lastModified: value.lastModified }),
    );
  }
  return copy;
}
