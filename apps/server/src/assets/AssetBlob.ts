export function assetBlob(bytes: Buffer, type: string): Blob {
  const view =
    bytes.buffer instanceof ArrayBuffer
      ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      : Uint8Array.from(bytes);
  return new Blob([view], { type });
}
