import {
  CELL_H, CELL_W, COLS, PER_SHEET, ROWS, SAFE, SHEET_H, SHEET_W,
  cellOrigin, encodeSkuQr, qrOffset,
} from '@/lib/skuLabel'

export interface SkuLabel {
  name: string
  sku: string
  price: number
}

/**
 * แผ่นฉลาก QR 100 × 150 มม. แผ่นละ 10 ชิ้น — แยกจากหน้าแก้ไข ให้ทดสอบเรนเดอร์ได้โดยไม่ต้องล็อกอิน
 *
 * วางทุกอย่างด้วยมม. แบบ absolute เทียบกับมุมแผ่น ไม่ใช้ grid/flex ของทั้งแผ่น
 * เส้นตัดกับตำแหน่ง QR จะได้อยู่ที่เดิมเป๊ะทุกแผ่นไม่ว่าชื่อสินค้ายาวแค่ไหน
 */
export default function SkuLabelSheets({ labels, showPrice }: { labels: SkuLabel[]; showPrice: boolean }) {
  const sheets: SkuLabel[][] = []
  for (let i = 0; i < labels.length; i += PER_SHEET) sheets.push(labels.slice(i, i + PER_SHEET))

  return (
    <>
      <style>{SHEET_CSS}</style>
      <div className="sku-sheets">
        {sheets.map((sheet, s) => (
          <div key={s} className="sku-sheet">
            {sheet.map((label, i) => (
              <Cell key={i} label={label} index={i} showPrice={showPrice} />
            ))}
            <CutLines />
          </div>
        ))}
      </div>
    </>
  )
}

function Cell({ label, index, showPrice }: { label: SkuLabel; index: number; showPrice: boolean }) {
  const qr = encodeSkuQr(label.sku)
  if (!qr) return null
  const cell = cellOrigin(index)
  const at = qrOffset(qr)
  // ข้อความเริ่มหลัง QR ทันที — quiet zone 4 โมดูลของ QR เป็นช่องไฟให้อยู่แล้ว
  const textLeft = at.x + qr.sizeMm
  const textWidth = CELL_W - SAFE - textLeft
  const total = qr.modules + 8
  // SKU ยาวมากต้องขึ้นสองบรรทัด ชื่อจึงเหลือสองบรรทัด ไม่งั้นราคาตกขอบล่าง
  const longSku = label.sku.length > 16

  return (
    <div className="sku-cell" style={{ left: `${cell.x}mm`, top: `${cell.y}mm` }}>
      <svg
        className="sku-qr"
        viewBox={`0 0 ${total} ${total}`}
        width={`${qr.sizeMm}mm`}
        height={`${qr.sizeMm}mm`}
        style={{ left: `${at.x}mm`, top: `${at.y}mm` }}
        shapeRendering="crispEdges"
        aria-label={label.sku}
      >
        <path d={qr.path} fill="#000" />
      </svg>
      <div
        className="sku-text"
        style={{ left: `${textLeft}mm`, width: `${textWidth}mm`, top: `${SAFE}mm`, height: `${CELL_H - SAFE * 2}mm` }}
      >
        <p className="sku-name" style={{ WebkitLineClamp: longSku ? 2 : 3 }}>{label.name}</p>
        <p className="sku-code">{label.sku}</p>
        {showPrice && <p className="sku-price">฿{label.price.toLocaleString('th-TH', { maximumFractionDigits: 2 })}</p>}
      </div>
    </div>
  )
}

/** เส้นประตัด — วาดเต็มแผ่นทุกแผ่น รวมช่องที่ว่าง ตำแหน่งจึงตรงกันเมื่อซ้อนตัด */
function CutLines() {
  const v = Array.from({ length: COLS - 1 }, (_, i) => (i + 1) * CELL_W)
  const h = Array.from({ length: ROWS - 1 }, (_, i) => (i + 1) * CELL_H)
  return (
    <svg
      className="sku-cuts"
      viewBox={`0 0 ${SHEET_W} ${SHEET_H}`}
      width={`${SHEET_W}mm`}
      height={`${SHEET_H}mm`}
      shapeRendering="crispEdges"
      aria-hidden
    >
      {/* 0.3 มม. ≈ 2–3 จุดหัวพิมพ์ — เส้น 1 จุดบนกระดาษความร้อนจางจนมองแทบไม่เห็น */}
      <g stroke="#000" strokeWidth={0.3} strokeDasharray="1.5 1.5" fill="none">
        {v.map((x) => <line key={`v${x}`} x1={x} y1={0} x2={x} y2={SHEET_H} />)}
        {h.map((y) => <line key={`h${y}`} x1={0} y1={y} x2={SHEET_W} y2={y} />)}
      </g>
    </svg>
  )
}

const SHEET_CSS = `
  @page { size: 100mm 150mm; margin: 0; }

  .sku-sheet {
    position: relative;
    width: ${SHEET_W}mm;
    height: ${SHEET_H}mm;
    overflow: hidden;
    background: #fff;
    color: #000;
  }
  .sku-cell { position: absolute; width: ${CELL_W}mm; height: ${CELL_H}mm; }
  .sku-qr, .sku-cuts { position: absolute; display: block; }
  .sku-cuts { left: 0; top: 0; pointer-events: none; }
  .sku-text {
    position: absolute;
    display: flex; flex-direction: column; justify-content: center;
    overflow: hidden;
    color: #000;
    /* line-height 1.7 กันหัววรรณยุกต์ซ้อนสระบนโดนตัด (Sarabun ต้อง >= 1.66 ที่ตัวหนา)
       — ตัวเลขเดียวกับฉลากยา ดูคำอธิบายใน print/label */
    line-height: 1.7;
  }
  .sku-text p { margin: 0; color: #000; }
  .sku-name {
    font-size: 7.5pt; font-weight: 700;
    display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden;
    overflow-wrap: anywhere;
  }
  .sku-code {
    font-size: 7.5pt; font-weight: 500; letter-spacing: 0.02em;
    word-break: break-all;
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
  }
  .sku-price { font-size: 10pt; font-weight: 700; }

  @media screen {
    /* กลางจอ ให้ตรงกับคอลัมน์ฟอร์มด้านบน (ตอนพิมพ์เป็น block ชิดมุมกระดาษเสมอ ไม่โดนกฎนี้) */
    .sku-sheets { display: flex; flex-wrap: wrap; justify-content: center; gap: 16px; }
    .sku-sheet { box-shadow: 0 0 0 1px #d1d5db, 0 1px 3px rgba(0,0,0,.08); }
  }
  @media print {
    html, body {
      margin: 0 !important; padding: 0 !important;
      background: #fff !important;
      height: auto !important; min-height: 0 !important;
    }
    /* body ของ root layout เป็น flex — ต้องเลิกก่อน ไม่งั้น Chrome ไม่สนการแบ่งหน้าของลูก */
    body { display: block !important; }
    .no-print { display: none !important; }
    .sku-sheets { display: block !important; padding: 0 !important; margin: 0 !important; }
    /* ขึ้นหน้าใหม่ "ก่อน" แผ่นที่สองเป็นต้นไป ไม่ใช่ "หลัง" ทุกแผ่น — ท้ายงานจะไม่มีหน้าว่าง */
    .sku-sheet { break-inside: avoid; }
    .sku-sheet + .sku-sheet { break-before: page; }
  }
`
