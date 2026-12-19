import Link from 'next/link'

/** ปุ่มเลือกปี (แสดงเป็น พ.ศ.) — base เช่น /admin/tax/summary */
export default function YearTabs({ base, year }: { base: string; year: number }) {
  return (
    <div className="flex gap-1 text-sm font-medium">
      {[year - 1, year, year + 1].map((y) => (
        <Link
          key={y}
          href={`${base}?year=${y}`}
          className={`px-3 py-1.5 rounded-lg ${y === year ? 'bg-[#C4865A] text-white' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'}`}
        >
          {y + 543}
        </Link>
      ))}
    </div>
  )
}

export function parseYear(yearParam?: string) {
  const y = Number(yearParam)
  return Number.isInteger(y) && y > 2000 && y < 2200 ? y : new Date().getFullYear()
}
