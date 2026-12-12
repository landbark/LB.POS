'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Plus } from 'lucide-react'
import toast from 'react-hot-toast'
import type { Category, Product, Supplier, Unit } from '@/lib/types'
import ImageInput from '@/components/ImageInput'
import BarcodeField from '@/components/BarcodeField'

interface Props {
  categories: Category[]
  units: Unit[]
  suppliers: Supplier[]
  product?: Product
}

export default function ProductForm({ categories, units, suppliers, product }: Props) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [form, setForm] = useState({
    name: product?.name ?? '',
    sku: product?.sku ?? '',
    barcode: product?.barcode ?? '',
    category_id: product?.category_id ?? '',
    supplier_id: product?.supplier_id ?? '',
    price: product?.price?.toString() ?? '',
    booth_price: product?.booth_price?.toString() ?? '',
    cost: product?.cost?.toString() ?? '',
    unit: product?.unit ?? (units[0]?.name ?? 'ชิ้น'),
    min_stock: product?.min_stock?.toString() ?? '5',
    // '' = ตามหมวดหมู่, 'yes'/'no' = ตั้งแยกเฉพาะสินค้าตัวนี้
    vat: product?.vat_applicable === true ? 'yes' : product?.vat_applicable === false ? 'no' : '',
    clinic: product?.clinic_only === true ? 'yes' : product?.clinic_only === false ? 'no' : '',
    vaccine: product?.is_vaccine === true ? 'yes' : product?.is_vaccine === false ? 'no' : '',
    points: product?.earns_points === true ? 'yes' : product?.earns_points === false ? 'no' : '',
    boosterType: product?.booster_type ?? '',
    booster: product?.booster_interval_days?.toString() ?? '',
    is_service: product?.is_service ?? false,
    weight_grams: product?.weight_grams?.toString() ?? '',
    online_available: product?.online_available ?? false,
    on_shopee: product?.on_shopee ?? false,
    discontinued: product ? !product.active : false,
    online_description: product?.online_description ?? '',
    label_name: product?.label_name ?? '',
    label_name_en: product?.label_name_en ?? '',
    indication: product?.indication ?? '',
    indication_en: product?.indication_en ?? '',
    brand: product?.brand ?? '',
    drug_form: product?.drug_form ?? '',
    search_keywords: product?.search_keywords ?? '',
  })

  // รูปใหม่ที่ crop/บีบอัดแล้วรออัปโหลด; preview = URL เดิมหรือ object URL ของรูปใหม่
  const [imageBlob, setImageBlob] = useState<Blob | null>(null)
  const [imagePreview, setImagePreview] = useState<string | null>(product?.image_url ?? null)

  const [unitList, setUnitList] = useState(units)
  const [catList, setCatList] = useState(categories)
  const [addingUnit, setAddingUnit] = useState(false)
  const [addingCat, setAddingCat] = useState(false)
  const [newUnit, setNewUnit] = useState('')
  const [newCat, setNewCat] = useState('')

  function set(key: string, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  async function addUnit() {
    const name = newUnit.trim()
    if (!name) return
    const supabase = createClient()
    const { data, error } = await supabase
      .from('units')
      .insert({ name })
      .select()
      .single()
    if (error) {
      toast.error(error.code === '23505' ? 'มีหน่วยนี้อยู่แล้ว' : 'เพิ่มหน่วยไม่สำเร็จ')
      return
    }
    setUnitList([...unitList, data])
    set('unit', data.name)
    setNewUnit('')
    setAddingUnit(false)
    toast.success(`เพิ่มหน่วย "${data.name}" แล้ว`)
  }

  async function addCategory() {
    const name = newCat.trim()
    if (!name) return
    const supabase = createClient()
    const { data, error } = await supabase
      .from('categories')
      .insert({ name })
      .select()
      .single()
    if (error) {
      toast.error(error.code === '23505' ? 'มีหมวดหมู่นี้อยู่แล้ว' : 'เพิ่มหมวดหมู่ไม่สำเร็จ')
      return
    }
    setCatList([...catList, data])
    set('category_id', data.id)
    setNewCat('')
    setAddingCat(false)
    toast.success(`เพิ่มหมวดหมู่ "${data.name}" แล้ว`)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()

    // ขายบนเว็บแล้วต้องมีน้ำหนัก ไม่งั้นคิดค่าส่งไม่ได้ (ยกเว้นค่าบริการที่ไม่ได้ส่งของ)
    if (form.online_available && !form.is_service && !form.weight_grams.trim()) {
      toast.error('สินค้าที่ขายบนเว็บต้องใส่น้ำหนัก เพื่อคิดค่าจัดส่ง')
      return
    }

    setLoading(true)

    // อัปโหลดรูปใหม่ (ถ้ามี) ก่อนบันทึกสินค้า
    let imageUrl = product?.image_url ?? null
    if (imageBlob) {
      const fd = new FormData()
      fd.append('file', new File([imageBlob], 'product', { type: imageBlob.type }))
      const res = await fetch('/api/product-image', { method: 'POST', body: fd })
      const data = await res.json()
      if (!res.ok) {
        toast.error('อัปโหลดรูปไม่สำเร็จ: ' + (data.error ?? ''))
        setLoading(false)
        return
      }
      imageUrl = data.url
    } else if (!imagePreview) {
      imageUrl = null
    }

    // ลบไฟล์รูปเดิมออกจาก storage ถ้าถูกเปลี่ยนหรือลบ (ไม่ต้องรอผล)
    if (product?.image_url && imageUrl !== product.image_url) {
      fetch('/api/product-image', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: product.image_url }),
      }).catch(() => {})
    }

    const supabase = createClient()
    const payload = {
      name: form.name,
      image_url: imageUrl,
      sku: form.sku.trim() || null,
      barcode: form.barcode || null,
      category_id: form.category_id || null,
      supplier_id: form.supplier_id || null,
      price: parseFloat(form.price),
      // เว้นว่าง = ขายที่บูธราคาเดียวกับหน้าร้าน
      booth_price: form.booth_price.trim() ? parseFloat(form.booth_price) : null,
      cost: form.cost ? parseFloat(form.cost) : null,
      unit: form.unit,
      min_stock: parseInt(form.min_stock),
      vat_applicable: form.vat === '' ? null : form.vat === 'yes',
      clinic_only: form.clinic === '' ? null : form.clinic === 'yes',
      is_vaccine: form.vaccine === '' ? null : form.vaccine === 'yes',
      earns_points: form.points === '' ? null : form.points === 'yes',
      booster_type: form.boosterType || null,
      booster_interval_days: form.boosterType === 'custom' && form.booster.trim() ? parseInt(form.booster) : null,
      is_service: form.is_service,
      weight_grams: form.weight_grams.trim() ? parseInt(form.weight_grams) : null,
      online_available: form.online_available,
      on_shopee: form.on_shopee,
      // งดจำหน่าย = ปิด active ซึ่งเป็นสวิตช์ที่ทุกช่องทางขายกรองออกให้อยู่แล้ว
      active: !form.discontinued,
      online_description: form.online_description.trim() || null,
      label_name: form.label_name.trim() || null,
      label_name_en: form.label_name_en.trim() || null,
      indication: form.indication.trim() || null,
      indication_en: form.indication_en.trim() || null,
      brand: form.brand.trim() || null,
      drug_form: form.drug_form || null,
      search_keywords: form.search_keywords.trim() || null,
    }

    const { error } = product
      ? await supabase.from('products').update(payload).eq('id', product.id)
      : await supabase.from('products').insert(payload)

    if (error) {
      toast.error(
        error.code === '23505'
          ? 'SKU หรือบาร์โค้ดนี้มีอยู่แล้ว กรุณาใช้ค่าอื่น'
          : 'เกิดข้อผิดพลาด: ' + error.message
      )
      setLoading(false)
      return
    }

    toast.success(product ? 'แก้ไขสินค้าแล้ว' : 'เพิ่มสินค้าแล้ว')
    router.push('/admin/products')
    router.refresh()
  }

  const selectedCat = catList.find((c) => c.id === form.category_id)
  const categoryVatLabel = !selectedCat
    ? 'ไม่ระบุหมวด = ไม่มี VAT'
    : selectedCat.vat_applicable ? 'มี VAT' : 'ไม่มี VAT'
  const categoryClinicLabel = !selectedCat
    ? 'ไม่ระบุหมวด = ขายหน้าร้านได้'
    : selectedCat.clinic_only ? 'ของคลินิก' : 'ขายหน้าร้านได้'
  const categoryVaccineLabel = !selectedCat
    ? 'ไม่ระบุหมวด = ไม่ใช่วัคซีน'
    : selectedCat.is_vaccine ? 'เป็นวัคซีน' : 'ไม่ใช่วัคซีน'
  const categoryPointsLabel = !selectedCat
    ? 'ไม่ระบุหมวด = สะสมแต้ม'
    : selectedCat.earns_points ? 'สะสมแต้ม' : 'ไม่สะสมแต้ม'
  // ตีความว่าสินค้านี้เป็นวัคซีนไหม (ค่ารายสินค้าชนะหมวด) — ใช้ตัดสินว่าจะโชว์ช่องนัดกระตุ้น
  const effectiveVaccine = form.vaccine === 'yes' || (form.vaccine === '' && !!selectedCat?.is_vaccine)

  const inputClass = 'w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500'
  const labelClass = 'block text-sm font-medium text-gray-700 mb-1'
  const addBtnClass = 'shrink-0 flex items-center gap-1 text-xs text-blue-600 hover:text-blue-700 font-medium'
  const inlineAddClass = 'flex gap-2 mt-2'
  const inlineInputClass = 'flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500'
  const inlineSaveClass = 'px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-medium'
  const inlineCancelClass = 'px-3 py-2 border border-gray-300 rounded-lg text-xs text-gray-600'

  return (
    <form onSubmit={handleSubmit} className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 max-w-xl">
      <div className="space-y-4">
        <ImageInput
          label="รูปสินค้า"
          hint="รูปจะถูก crop สี่เหลี่ยมจัตุรัสและย่อขนาดอัตโนมัติ"
          preview={imagePreview}
          onChange={(blob, previewUrl) => {
            setImageBlob(blob)
            setImagePreview(previewUrl)
          }}
        />

        <div>
          <label className={labelClass}>ชื่อสินค้า *</label>
          <input
            type="text"
            required
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
            className={inputClass}
            placeholder="เช่น อาหารแมว Royal Canin 1kg"
          />
        </div>

        {/* บนมือถือเรียงลงมาทีละช่อง — ช่องบาร์โค้ดเสียที่ให้ปุ่มกล้องไป เหลือครึ่งคอลัมน์แล้วเลขไม่พอโชว์ */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className={labelClass}>SKU (รหัสสินค้า — ห้ามซ้ำ)</label>
            <input
              type="text"
              value={form.sku}
              onChange={(e) => set('sku', e.target.value)}
              className={inputClass}
              placeholder="เช่น LB-CAT-001"
            />
          </div>
          <div>
            <label className={labelClass}>บาร์โค้ด</label>
            <BarcodeField
              value={form.barcode}
              onChange={(code) => set('barcode', code)}
              className={inputClass}
              placeholder="8850xxxxxxx"
              title={form.name ? `บาร์โค้ดของ ${form.name}` : 'ยิงบาร์โค้ดสินค้า'}
            />
          </div>
        </div>

        <div>
          <label className={labelClass}>คำค้นสำรอง</label>
          <input
            type="text"
            value={form.search_keywords}
            onChange={(e) => set('search_keywords', e.target.value)}
            className={inputClass}
            placeholder="เช่น ซองฟ้า ตัวที่หมอสั่ง อาหารแมวแก่"
          />
          <p className="mt-1 text-xs text-gray-500">
            คำที่พนักงานพิมพ์หาแต่ไม่มีในชื่อสินค้า พิมพ์ต่อกันคั่นด้วยช่องว่าง — ยี่ห้อดังกับคำว่า
            เปียก/เม็ด/แมว/หมา ระบบเติมให้เองอยู่แล้ว ไม่ต้องใส่ซ้ำ
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-sm font-medium text-gray-700">หน่วย *</label>
              <button type="button" onClick={() => setAddingUnit(!addingUnit)} className={addBtnClass}>
                <Plus size={12} /> เพิ่มหน่วย
              </button>
            </div>
            <select
              required
              value={form.unit}
              onChange={(e) => set('unit', e.target.value)}
              className={inputClass}
            >
              {/* กันค่า unit เดิมของสินค้าที่ไม่อยู่ในตาราง units หาย */}
              {form.unit && !unitList.some((u) => u.name === form.unit) && (
                <option value={form.unit}>{form.unit}</option>
              )}
              {unitList.map((u) => (
                <option key={u.id} value={u.name}>{u.name}</option>
              ))}
            </select>
            {addingUnit && (
              <div className={inlineAddClass}>
                <input
                  type="text"
                  value={newUnit}
                  onChange={(e) => setNewUnit(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addUnit() } }}
                  className={inlineInputClass}
                  placeholder="เช่น กระสอบ"
                  autoFocus
                />
                <button type="button" onClick={addUnit} className={inlineSaveClass}>บันทึก</button>
                <button type="button" onClick={() => { setAddingUnit(false); setNewUnit('') }} className={inlineCancelClass}>ยกเลิก</button>
              </div>
            )}
          </div>
          <div>
            <label className={labelClass}>ซัพพลายเออร์</label>
            <select
              value={form.supplier_id}
              onChange={(e) => set('supplier_id', e.target.value)}
              className={inputClass}
            >
              <option value="">— ไม่ระบุ —</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-sm font-medium text-gray-700">หมวดหมู่</label>
            <button type="button" onClick={() => setAddingCat(!addingCat)} className={addBtnClass}>
              <Plus size={12} /> เพิ่มหมวดหมู่
            </button>
          </div>
          <select
            value={form.category_id}
            onChange={(e) => set('category_id', e.target.value)}
            className={inputClass}
          >
            <option value="">— ไม่ระบุ —</option>
            {catList.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          {addingCat && (
            <div className={inlineAddClass}>
              <input
                type="text"
                value={newCat}
                onChange={(e) => setNewCat(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCategory() } }}
                className={inlineInputClass}
                placeholder="เช่น อาหารเสริม"
                autoFocus
              />
              <button type="button" onClick={addCategory} className={inlineSaveClass}>บันทึก</button>
              <button type="button" onClick={() => { setAddingCat(false); setNewCat('') }} className={inlineCancelClass}>ยกเลิก</button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className={labelClass}>ราคาขาย (บาท) *</label>
            <input
              type="number"
              required
              min="0"
              step="0.01"
              value={form.price}
              onChange={(e) => set('price', e.target.value)}
              className={inputClass}
              placeholder="0.00"
            />
          </div>
          <div>
            <label className={labelClass}>ราคาทุนล่าสุด (บาท)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.cost}
              onChange={(e) => set('cost', e.target.value)}
              className={inputClass}
              placeholder="0.00"
            />
            {/* ทุนเฉลี่ยคิดจากล็อตที่ยังมีของ ฐานข้อมูลอัปเดตให้เอง แก้มือไม่ได้ */}
            <p className="mt-1 text-xs text-gray-400">
              {product?.avg_cost != null
                ? <>ทุนเฉลี่ยของสต็อคที่เหลือ ฿{product.avg_cost.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</>
                : <>ยังไม่มีทุนเฉลี่ย — จะคิดให้หลังรับของเข้าครั้งแรก</>}
            </p>
          </div>
        </div>

        {!form.is_service && (
          <div>
            <label className={labelClass}>ราคาตอนออกบูธ (บาท)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.booth_price}
              onChange={(e) => set('booth_price', e.target.value)}
              className={inputClass}
              placeholder="เว้นว่าง = ใช้ราคาขายปกติ"
            />
            <p className="text-xs text-gray-400 mt-1">
              ใช้เฉพาะตอนเปิดโหมดบูธในหน้าขาย — หน้าร้านกับเว็บยังขายราคาปกติ
            </p>
          </div>
        )}

        <div>
          <label className={labelClass}>VAT</label>
          <select value={form.vat} onChange={(e) => set('vat', e.target.value)} className={inputClass}>
            <option value="">ตามหมวดหมู่ ({categoryVatLabel})</option>
            <option value="yes">มี VAT</option>
            <option value="no">ไม่มี VAT</option>
          </select>
          <p className="text-xs text-gray-400 mt-1">
            ตอนนี้ร้านยังไม่ได้จดทะเบียน VAT — ค่านี้เก็บไว้เฉยๆ ยังไม่กระทบราคาขายหรือใบเสร็จ
          </p>
        </div>

        <div>
          <label className={labelClass}>ของคลินิก</label>
          <select value={form.clinic} onChange={(e) => set('clinic', e.target.value)} className={inputClass}>
            <option value="">ตามหมวดหมู่ ({categoryClinicLabel})</option>
            <option value="yes">ใช่ — ไม่ขึ้นในหน้าขาย</option>
            <option value="no">ไม่ใช่ — ขายหน้าร้านได้</option>
          </select>
          <p className="text-xs text-gray-400 mt-1">
            ยา/เวชภัณฑ์ที่ต้องให้หมอสั่งจ่าย — จะไม่ขึ้นในหน้าขาย แต่เลือกจ่ายได้จากหน้าตรวจรักษา
          </p>
        </div>

        <div>
          <label className={labelClass}>แต้มสะสม</label>
          <select value={form.points} onChange={(e) => set('points', e.target.value)} className={inputClass}>
            <option value="">ตามหมวดหมู่ ({categoryPointsLabel})</option>
            <option value="yes">สะสมแต้ม</option>
            <option value="no">ไม่สะสมแต้ม</option>
          </select>
          <p className="text-xs text-gray-400 mt-1">
            {form.is_service
              ? 'ค่าบริการไม่สะสมแต้มอยู่แล้ว ไม่ต้องตั้งค่านี้'
              : 'ยากันเห็บหมัด/ยาถ่ายพยาธิ ตั้งเป็น "ไม่สะสมแต้ม" — ลูกค้ายังใช้แต้มมาหักค่ายาได้ตามปกติ'}
          </p>
        </div>

        <div>
          <label className={labelClass}>วัคซีน</label>
          <select value={form.vaccine} onChange={(e) => set('vaccine', e.target.value)} className={inputClass}>
            <option value="">ตามหมวดหมู่ ({categoryVaccineLabel})</option>
            <option value="yes">ใช่ — เป็นวัคซีน</option>
            <option value="no">ไม่ใช่</option>
          </select>
          <p className="text-xs text-gray-400 mt-1">
            จ่ายในหน้าตรวจรักษาแล้วจะลงประวัติวัคซีนของสัตว์ให้อัตโนมัติ
          </p>
          {effectiveVaccine && (
            <div className="mt-2 space-y-2">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">นัดกระตุ้นเข็มถัดไป</label>
                <select value={form.boosterType} onChange={(e) => set('boosterType', e.target.value)} className={inputClass}>
                  <option value="">ไม่ตั้งวันนัด</option>
                  <option value="4w">ห่าง 4 สัปดาห์ (ชุดเข็มลูกสัตว์)</option>
                  <option value="annual">ประจำปี (วันเดิมของปีถัดไป)</option>
                  <option value="custom">กำหนดเอง (จำนวนวัน)</option>
                </select>
              </div>
              {form.boosterType === 'custom' && (
                <div className="flex items-center gap-2">
                  <span className="text-sm text-gray-600">ทุก</span>
                  <input
                    type="number"
                    min="0"
                    value={form.booster}
                    onChange={(e) => set('booster', e.target.value)}
                    className="w-24 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    placeholder="เช่น 180"
                  />
                  <span className="text-sm text-gray-600">วัน</span>
                </div>
              )}
              <p className="text-xs text-gray-400">ระบบจะตั้งวันนัดให้ตอนจ่ายวัคซีน — เลื่อนวันเองได้ทีหลังในประวัติวัคซีน</p>
            </div>
          )}
        </div>

        {/* ฉลากยา — ชื่อ/สรรพคุณ/ยี่ห้อ ที่เจ้าของสัตว์อ่าน คนละอันกับชื่อในสต็อกที่มักมีขนาด/รหัสติดมา */}
        {!form.is_service && (
          <div className="border border-gray-200 rounded-lg p-4 space-y-3">
            <div>
              <p className="text-sm font-medium text-gray-700">ฉลากยา</p>
              <p className="text-xs text-gray-400 mt-0.5">
                ใช้ตอนหมอสั่งพิมพ์ฉลาก 80 × 50 มม. — ไม่กรอกก็ใช้ชื่อสินค้าตามสต็อก
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">ชื่อบนฉลาก (ไทย)</label>
                <input
                  type="text"
                  value={form.label_name}
                  onChange={(e) => set('label_name', e.target.value)}
                  className={inputClass}
                  placeholder="เช่น ยาแก้อักเสบ"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">ชื่อบนฉลาก (English)</label>
                <input
                  type="text"
                  value={form.label_name_en}
                  onChange={(e) => set('label_name_en', e.target.value)}
                  className={inputClass}
                  placeholder="e.g. Amoxicillin 250 mg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">ยี่ห้อ</label>
              <input
                type="text"
                value={form.brand}
                onChange={(e) => set('brand', e.target.value)}
                className={inputClass}
                placeholder="เช่น Bayer"
              />
              <p className="text-xs text-gray-400 mt-1">ขึ้นใต้ชื่อยาบนฉลาก ใช้ช่องเดียวทั้งฉลากไทยและอังกฤษ</p>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">วิธีใช้ยา</label>
              <select
                value={form.drug_form}
                onChange={(e) => set('drug_form', e.target.value)}
                className={inputClass}
              >
                <option value="">ตามหน่วยขาย (เม็ด / ยาน้ำ ml / ยาทา / ยาฉีด)</option>
                <option value="eye">ยาหยอดตา — กี่หยด + ตาข้างไหน</option>
                <option value="ear">ยาหยอดหู — กี่หยด + หูข้างไหน</option>
              </select>
              <p className="text-xs text-gray-400 mt-1">ยาหยอดขายเป็นขวด ระบบจะนึกว่าเป็นยาน้ำ (ครั้งละกี่ ml) ถ้าไม่ตั้งตรงนี้</p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">สรรพคุณ (ไทย)</label>
                <textarea
                  rows={2}
                  value={form.indication}
                  onChange={(e) => set('indication', e.target.value)}
                  className={inputClass}
                  placeholder="เช่น ยาฆ่าเชื้อแบคทีเรีย"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">สรรพคุณ (English)</label>
                <textarea
                  rows={2}
                  value={form.indication_en}
                  onChange={(e) => set('indication_en', e.target.value)}
                  className={inputClass}
                  placeholder="e.g. Antibiotic"
                />
              </div>
            </div>
          </div>
        )}

        <div>
          <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
            <input
              type="checkbox"
              checked={form.is_service}
              onChange={(e) => setForm((prev) => ({ ...prev, is_service: e.target.checked }))}
              className="w-4 h-4 accent-blue-600"
            />
            เป็นค่าบริการ (ไม่มีสต็อค)
          </label>
          <p className="text-xs text-gray-400 mt-1">
            เช่น ค่าตรวจ ค่าหัตถการ ค่าผ่าตัด — ขายได้ไม่จำกัดจำนวน ไม่ต้องรับเข้าสต็อค
          </p>
        </div>

        {!form.is_service && (
          <div>
            <label className={labelClass}>น้ำหนักต่อหน่วย (กรัม)</label>
            <input
              type="number"
              min="0"
              value={form.weight_grams}
              onChange={(e) => set('weight_grams', e.target.value)}
              className={inputClass}
              placeholder="เช่น 1500"
            />
            <p className="text-xs text-gray-400 mt-1">
              ใช้คิดค่าจัดส่งบนเว็บ — รวมน้ำหนักกล่อง/ถุงด้วยจะแม่นกว่า
            </p>
          </div>
        )}

        <div className="rounded-lg border border-gray-200 p-4">
          <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
            <input
              type="checkbox"
              checked={form.discontinued}
              onChange={(e) => setForm((prev) => ({ ...prev, discontinued: e.target.checked }))}
              className="w-4 h-4 accent-red-600"
            />
            งดจำหน่าย
          </label>
          <p className="text-xs text-gray-400 mt-1">
            เอาออกจากทุกช่องทางขาย (หน้าขาย เว็บร้านค้า หน้าคลินิก โปรโมชั่น นำเข้าสินค้า)
            — บิลเดิมและรายงานย้อนหลังยังอยู่ครบ
          </p>
        </div>

        <label className="flex items-center gap-2 text-sm font-medium text-gray-700 rounded-lg border border-gray-200 p-4">
          <input
            type="checkbox"
            checked={form.on_shopee}
            onChange={(e) => setForm((prev) => ({ ...prev, on_shopee: e.target.checked }))}
            className="w-4 h-4 accent-orange-600"
          />
          ลงขายบน Shopee แล้ว
          <span className="font-normal text-xs text-gray-400">— ใช้คัดรายการตอนออกไฟล์ไปอัปเดตฝั่ง Shopee</span>
        </label>

        <div className="rounded-lg border border-gray-200 p-4 space-y-3">
          <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
            <input
              type="checkbox"
              checked={form.online_available}
              onChange={(e) => setForm((prev) => ({ ...prev, online_available: e.target.checked }))}
              className="w-4 h-4 accent-blue-600"
            />
            ขายบนเว็บร้านค้าออนไลน์
          </label>
          <p className="text-xs text-gray-400">
            ลูกค้าจะเห็นสินค้านี้ที่หน้าเว็บและสั่งซื้อได้เอง (ของคลินิกจะไม่ขึ้นเว็บถึงจะติ๊กไว้)
          </p>

          {form.online_available && (
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">รายละเอียดสำหรับหน้าเว็บ</label>
              <textarea
                value={form.online_description}
                onChange={(e) => set('online_description', e.target.value)}
                className={inputClass}
                rows={3}
                placeholder="ส่วนผสม / วิธีใช้ / ขนาดบรรจุ"
              />
            </div>
          )}
        </div>

        {!form.is_service && (
          <div>
            <label className={labelClass}>แจ้งเตือนเมื่อสต็อคต่ำกว่า</label>
            <input
              type="number"
              min="0"
              value={form.min_stock}
              onChange={(e) => set('min_stock', e.target.value)}
              className={inputClass}
              placeholder="5"
            />
          </div>
        )}
      </div>

      <div className="flex gap-3 mt-6">
        <button
          type="submit"
          disabled={loading}
          className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-medium py-2.5 rounded-lg text-sm transition-colors"
        >
          {loading ? 'กำลังบันทึก...' : product ? 'บันทึกการแก้ไข' : 'เพิ่มสินค้า'}
        </button>
        <button
          type="button"
          onClick={() => router.back()}
          className="px-4 py-2.5 border border-gray-300 rounded-lg text-sm text-gray-700 hover:bg-gray-50 transition-colors"
        >
          ยกเลิก
        </button>
      </div>
    </form>
  )
}
