export const MAX_IMAGE = 5 * 1024 * 1024

/** ดูชนิดรูปจากเนื้อไฟล์จริง — file.type มาจากฝั่งผู้ส่ง ปลอมได้ */
export function imageExt(b: Uint8Array): { ext: string; mime: string } | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' }
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { ext: 'png', mime: 'image/png' }
  const s = String.fromCharCode(...b.slice(0, 12))
  if (s.startsWith('RIFF') && s.endsWith('WEBP')) return { ext: 'webp', mime: 'image/webp' }
  return null
}
