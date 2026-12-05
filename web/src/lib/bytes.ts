// TypeScript 5.7 起 TypedArray 带缓冲区泛型，裸的 Uint8Array 不能直接当 BlobPart，统一在这里转换。

export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
    return bytes.buffer as ArrayBuffer;
  }
  // 只是大缓冲区里的一段视图时，复制出独立的缓冲区
  return bytes.slice().buffer;
}

export function toBlob(parts: Uint8Array[], type: string): Blob {
  return new Blob(parts.map((part) => toArrayBuffer(part)), { type });
}

export async function readBytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}
