/**
 * 浏览器端的 base64 编解码。样本音频可能有几 MB，所以编码按块拼接，
 * 避免一次性 String.fromCharCode.apply 几百万个参数而栈溢出。
 */
const CHUNK_SIZE = 0x8000;

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + CHUNK_SIZE));
  }
  return btoa(binary);
}

/** 兼容带 `data:<mime>;base64,` 前缀的输入，并忽略换行等空白。 */
export function base64ToBytes(base64: string): Uint8Array {
  const comma = base64.indexOf(',');
  const payload = (base64.slice(0, 5) === 'data:' && comma >= 0 ? base64.slice(comma + 1) : base64).replace(/\s+/g, '');
  const binary = atob(payload);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
