'use client'

import { useState, useEffect, useMemo, useRef, useCallback, useDeferredValue, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Search, X, Plus, Minus, ShoppingCart, User, MonitorPlay, Stethoscope, ScanBarcode, Store, AlertTriangle, Gift, RotateCcw } from 'lucide-react'
import toast from 'react-hot-toast'
import type { Product, ProductUnit, CartItem, Promotion, PointsConfig, Customer, ClinicQueueVisit, RoundingMode, Reward } from '@/lib/types'
import { keptIdForMergedPhone } from '@/lib/merge'
import { applyPromotions, promotionInChannel } from '@/lib/promotions'
import { baseQty, factorOf, findByBarcode, posUnitChoices, unitNameOf, unitPriceOf } from '@/lib/productUnits'
import { POS_DISPLAY_CHANNEL, type PosDisplayMessage } from '@/lib/posDisplay'
import PaymentModal from './PaymentModal'
import { confirmDialog } from '@/lib/confirm'
import BarcodeScanner, { type ScanFeedback } from '@/components/BarcodeScanner'
import { parseMemberCode } from '@/lib/member-code'
import ScanList from '@/components/ScanList'
import OpenShiftModal from '@/components/OpenShiftModal'
import ReturnModal from '@/components/ReturnModal'
import { withBoothPrices, getBoothTrip, getBoothTripOnServer, setBoothTrip, subscribeBoothTrip } from '@/lib/booth'
import { buildHaystacks, haystackOf, matchesTokens, scoreOf, tokenize } from '@/lib/productSearch'
import { openCustomerDisplay } from '@/lib/posDisplayWindow'
import { clearSavedCart, loadSavedCart, saveCart } from '@/lib/posCart'
import { earnedPointsFor } from '@/lib/points'

// เครื่องที่ใช้เมาส์ยิงด้วยเครื่องยิงบาร์โค้ดอยู่แล้ว ไม่ต้องมีปุ่มกล้อง
// อ่านผ่าน useSyncExternalStore เพื่อให้ฝั่ง server ได้ false เสมอ html จะได้ไม่ต่างกับฝั่ง client
const canScanOnThisDevice = () =>
  Boolean(navigator.mediaDevices?.getUserMedia) && window.matchMedia('(pointer: coarse)').matches
// ค่าไม่เปลี่ยนระหว่างใช้งาน ไม่ต้อง subscribe อะไร
const neverChanges = () => () => {}
const noCameraOnServer = () => false

/** รอบออกบูธที่เปิดอยู่ — ไม่มีรอบเปิด (null) ก็กดโหมดบูธไม่ได้ */
export interface BoothContext {
  id: string
  trip_number: string
  label: string
  /** สินค้าที่อยู่ในใบเบิกของรอบนี้ */
  productIds: string[]
  /** ยกไปงานกี่ชิ้นต่อสินค้าหนึ่งตัว */
  takenByProduct: Record<string, number>
}

/** ของแลกที่หน้าขายต้องรู้ — เท่าที่ page.tsx ดึงมา */
export type PosReward = Pick<Reward, 'product_id' | 'points_cost' | 'max_per_bill' | 'note'>

interface Props {
  products: Product[]
  booth: BoothContext | null
  /** มีกะเปิดอยู่ไหม — ไม่มีแล้วขายหน้าร้านจะขึ้นแถบเตือน (โหมดบูธไม่เกี่ยว เงินบูธแยกจากเก๊ะร้าน) */
  shiftOpen: boolean
  /** กะที่เปิดอยู่เปิดเมื่อไหร่ — คีย์บิลย้อนหลังไปก่อนเวลานี้ เงินสดจะไม่เข้ากะนี้ (เตือนในโมดอลชำระเงิน) */
  shiftOpenedAt: string | null
  /** ชื่อคนที่ล็อกอิน — เขียนลง notes ของกะตอนย้อนเวลาเปิดกะ */
  cashierName: string
  promotions: Promotion[]
  pointsConfig: PointsConfig | null
  /** ของแลกแต้มที่เปิดใช้อยู่ — สินค้าตัวจริงหาจาก products ด้วย product_id */
  rewards: PosReward[]
  cashierId: string
  promptpayId: string | null
  roundingMode: RoundingMode
  clinicQueue: ClinicQueueVisit[]
}

// ความยาวต่ำสุดของหางข้อความที่จะยอมมองว่าเป็นบาร์โค้ดที่ยิงทับเข้ามา
// (บาร์โค้ดที่สั้นที่สุดในร้านคือ 5 ตัว เผื่อไว้ที่ 4)
const SCAN_MIN_LEN = 4

const isScannable = (code: string | null | undefined) => /^\d{8,14}$/.test((code ?? '').trim())

/**
 * คีย์ของบรรทัดในตะกร้า — สินค้าตัวเดียวอยู่ได้หลายบรรทัดถ้าขายคนละหน่วย
 * ของแลกแต้มต้องแยกคีย์ด้วย ลูกค้าซื้อขนมตัวเดียวกันแล้วแลกอีกชิ้นได้ในบิลเดียว
 */
const lineKey = (item: Pick<CartItem, 'product' | 'unit' | 'reward_points'>) =>
  `${item.product.id}:${item.unit?.id ?? 'base'}${item.reward_points ? ':reward' : ''}`

/**
 * รวมรายการจากคลินิกเข้าตะกร้าที่มีอยู่
 *
 * ของซ้ำกันที่ราคาเท่ากันรวมเป็นบรรทัดเดียว — ราคาต่างกันต้องแยก (หมอตั้งราคารายใบได้)
 * อยู่นอกคอมโพเนนต์เพราะต้องเรียกจากใน setCart(prev => ...) ที่ต้องอ่านตะกร้าค่าล่าสุดเสมอ
 */
function mergeIntoCart(current: CartItem[], incoming: CartItem[]): CartItem[] {
  const next = [...current]
  for (const add of incoming) {
    const at = next.findIndex(
      (c) =>
        !c.reward_points &&
        c.product.id === add.product.id &&
        c.unit == null &&
        c.unit_price === add.unit_price &&
        c.discount_value === 0,
    )
    if (at >= 0) {
      const qty = next[at].quantity + add.quantity
      next[at] = { ...next[at], quantity: qty, subtotal: next[at].unit_price * qty }
    } else {
      next.push(add)
    }
  }
  return next
}

// จำนวนสินค้าที่วาดบนกริด — วาดครบสองพันตัวทำให้ทุกตัวอักษรที่พิมพ์หน่วงเป็นสิบ ms
const GRID_LIMIT = 60

export default function POSClient({ products: allProducts, booth, shiftOpen, shiftOpenedAt, promotions, pointsConfig, rewards, cashierId, cashierName, promptpayId, roundingMode, clinicQueue }: Props) {
  const router = useRouter()
  // เวชระเบียนที่กำลังเก็บเงินอยู่ — จ่ายเสร็จแล้วจะถูก mark เป็น paid พร้อมผูกเลขที่บิล
  // เจ้าของคนเดียวพาสัตว์มาหลายตัว (หรือตัวเดิมหลายใบ) รวมเก็บเงินทีเดียวได้ เลยเก็บเป็นรายการ
  const [activeVisits, setActiveVisits] = useState<ClinicQueueVisit[]>([])
  const [showQueue, setShowQueue] = useState(false)
  // แผงตะกร้าบนมือถือ — จอใหญ่โชว์ตลอดอยู่แล้ว ไม่สนค่านี้
  const [cartOpen, setCartOpen] = useState(false)
  // รับคืน/เปลี่ยนสินค้า — ทำจากหน้าขายได้เลย ลูกค้ายืนอยู่ตรงหน้า ไม่ต้องเดินไปหลังร้าน
  const [showReturn, setShowReturn] = useState(false)
  // เวชระเบียนที่เพิ่งเก็บเงินไป — ซ่อนออกจากคิวทันที ไม่ต้องรอ router.refresh() ตามมาทัน
  // (เก็บเป็นรายการ id แทนการ copy คิวมาเป็น state เพราะถ้า refresh คืนข้อมูลเก่ามา ตัวที่จ่ายแล้วจะโผล่ซ้ำ)
  const [paidVisitIds, setPaidVisitIds] = useState<string[]>([])
  // คิวคลินิกที่ติดมากับหน้าเป็นภาพนิ่ง ณ ตอนเปิดหน้า — ใบที่หมอส่งมาทีหลังจะไม่โผล่
  // แคชเชียร์เลยต้องรีโหลดหน้า แล้วของที่ยิงไว้ครึ่งบิลก็หายหมด ต้องยิงใหม่
  // ตรงนี้จึงถามคิวซ้ำเองเป็นระยะ โดยไม่แตะตะกร้า
  // (ค่าที่ติดมากับหน้าใช้เป็นค่าตั้งต้นเท่านั้น หลังจากนั้นถือตามที่ถามเอง)
  const [liveQueue, setLiveQueue] = useState<ClinicQueueVisit[]>(clinicQueue)
  // แถวในตะกร้าที่กำลังเปิดช่องลดราคา + โหมดลด (บาท/%) ของแถวนั้น
  const [discountRow, setDiscountRow] = useState<string | null>(null)
  const [discountMode, setDiscountMode] = useState<'amount' | 'percent'>('amount')
  const [discountInput, setDiscountInput] = useState('')
  const [search, setSearch] = useState('')
  const [cart, setCart] = useState<CartItem[]>([])
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [customerPhone, setCustomerPhone] = useState('')
  const [showAddCustomer, setShowAddCustomer] = useState(false)
  const [newCustomerName, setNewCustomerName] = useState('')
  const [showPayment, setShowPayment] = useState(false)
  const [showRewards, setShowRewards] = useState(false)
  const [categoryFilter, setCategoryFilter] = useState('')
  // โหมดบูธ — จำไว้ที่เครื่อง ไม่ใช่ที่บัญชี: เครื่องที่ไปงานเปิดไว้ ส่วนเครื่องที่ร้านยังขายราคาปกติ
  // อ่านจาก localStorage ตรงๆ ผ่าน store (ดู lib/booth) ไม่ต้องมี state ให้ sync กันสองทาง
  const boothTrip = useSyncExternalStore(subscribeBoothTrip, getBoothTrip, getBoothTripOnServer)
  // รอบปิดไปแล้วโหมดก็ปิดเอง ไม่งั้นวันรุ่งขึ้นที่ร้านจะขายราคาบูธโดยไม่รู้ตัว
  const boothMode = Boolean(booth) && boothTrip === booth?.id
  // ในโหมดบูธปกติโชว์เฉพาะของในใบเบิก — ติ๊กอันนี้ถ้าต้องขายตัวที่ลืมลงใบ
  const [boothShowAll, setBoothShowAll] = useState(false)
  // เปิดกะจากหน้าขายได้เลย — เดินไปหน้าปิดกะตอนลูกค้ายืนรอแล้วตะกร้าหาย คนก็เลยข้ามการเปิดกะ
  const [showOpenShift, setShowOpenShift] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const [showScanner, setShowScanner] = useState(false)
  // บรรทัดที่เพิ่งกด/ยิงเข้ามา — ไฮไลต์ทั้งในตะกร้าและในรายการใต้กล้อง ให้เห็นว่าเลขไหนเพิ่งขยับ
  const [lastAddedKey, setLastAddedKey] = useState<string | null>(null)
  // ปุ่มกล้องโชว์เฉพาะมือถือ/แท็บเล็ตที่เปิดกล้องได้
  const canScan = useSyncExternalStore(neverChanges, canScanOnThisDevice, noCameraOnServer)

  // ตะกร้าค้างไว้ที่เครื่อง — ออกจากหน้าขายไปคีย์ใบตรวจตัวถัดไปแล้วกลับมา ของต้องยังอยู่
  // (state ของหน้าหายตั้งแต่ออกจาก /pos ไม่ว่าจะกดลิงก์ รีเฟรช หรือแท็บโดนเบราว์เซอร์ทิ้ง)
  const cartRestored = useRef(false)
  /* eslint-disable react-hooks/set-state-in-effect --
     อ่าน localStorage ตอน render ไม่ได้ ฝั่ง server ไม่มี localStorage แล้ว html จะไม่ตรงกัน
     (เหตุผลเดียวกับ lib/booth) — กู้ค่าทีเดียวตอน mount แล้วไม่แตะอีกเลย */
  useEffect(() => {
    if (cartRestored.current) return
    cartRestored.current = true
    const saved = loadSavedCart(cashierId, boothTrip)
    if (!saved) return
    setCart(saved.cart)
    setActiveVisits(saved.activeVisits ?? [])
    if (saved.customer) {
      setCustomer(saved.customer)
      setCustomerPhone(saved.customerPhone ?? '')
    }
    // บอกให้รู้ว่าของในตะกร้ามาจากไหน ไม่งั้นเปิดหน้ามาเจอของค้างแล้วงงว่าใครใส่ไว้
    toast(`กู้ตะกร้าที่ค้างไว้ ${saved.cart.length} รายการ — ไม่ใช่บิลนี้กด "ล้างตะกร้า" ได้เลย`, {
      icon: '🧺',
      duration: 6000,
    })
  }, [cashierId, boothTrip])
  /* eslint-enable react-hooks/set-state-in-effect */

  // เขียนทุกครั้งที่ตะกร้าขยับ — ข้ามรอบแรกไว้ ไม่งั้นค่าว่างตอนเปิดหน้าจะไปลบของที่เพิ่งกู้มา
  const skipFirstSave = useRef(true)
  useEffect(() => {
    if (skipFirstSave.current) {
      skipFirstSave.current = false
      return
    }
    saveCart({ cart, activeVisits, customer, customerPhone, boothTrip, cashierId })
  }, [cart, activeVisits, customer, customerPhone, boothTrip, cashierId])

  const refreshQueue = useCallback(async () => {
    try {
      const res = await fetch('/api/pos/clinic-queue', { cache: 'no-store' })
      if (!res.ok) return
      const { visits } = (await res.json()) as { visits: ClinicQueueVisit[] }
      setLiveQueue(visits)
    } catch {
      // เน็ตร้านสะดุดเป็นเรื่องปกติ — รอบหน้าค่อยเอาใหม่ ไม่ต้องขึ้นเตือนให้ตกใจ
    }
  }, [])

  // ถามคิวซ้ำเฉพาะตอนแท็บนี้ถูกมองอยู่ — เครื่องที่ร้านเปิดหน้าขายค้างทั้งวันเป็นเรื่องปกติ
  useEffect(() => {
    if (boothMode) return // ที่บูธไม่มีคลินิก
    const tick = () => { if (document.visibilityState === 'visible') refreshQueue() }
    // 30 วิ — เปิดค้างทั้งวันถามวันละเป็นพันครั้ง แต่ละครั้งกิน egress ของ Supabase (โควตา 5 GB/เดือน)
    // สลับกลับมาที่แท็บนี้ก็ถามทันทีอยู่แล้ว
    const timer = setInterval(tick, 30000)
    window.addEventListener('focus', tick)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', tick)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [refreshQueue, boothMode])

  function toggleBoothMode(on: boolean) {
    if (cart.length > 0) {
      toast.error('เคลียร์ตะกร้าก่อนสลับโหมด — ราคาในตะกร้าจะไม่เปลี่ยนตาม')
      return
    }
    setBoothTrip(on && booth ? booth.id : null)
    setCategoryFilter('')
  }

  // บอกให้รู้ทุกครั้งว่าทำไมไม่ไปจอที่สอง — ไม่งั้นกดแล้วหน้าต่างโผล่ที่เดิมโดยไม่รู้สาเหตุ
  const DISPLAY_MESSAGE: Record<string, string> = {
    'one-screen': 'เครื่องนี้ไม่ได้ต่อจอที่สอง — เปิดเป็นหน้าต่างธรรมดาให้แทน',
    'just-allowed': 'อนุญาตเรียบร้อย — กดปุ่มนี้อีกครั้ง หน้าต่างจะไปโผล่ที่จอลูกค้าเลย',
    denied: 'Chrome ปิดสิทธิ์ "จัดการหน้าต่างบนจอทั้งหมด" ไว้ — กดไอคอนซ้ายช่อง URL แล้วเปิดให้เว็บนี้',
    unsupported: 'เบราว์เซอร์นี้ย้ายหน้าต่างข้ามจอไม่ได้ — ลากไปจอที่สองแล้วกดปุ่มเต็มจอเอง',
  }

  async function showCustomerDisplay() {
    const result = await openCustomerDisplay()
    if (result === 'blocked') {
      toast.error('เบราว์เซอร์บล็อกหน้าต่างใหม่ — กดอนุญาตป๊อปอัปของเว็บนี้แล้วลองอีกครั้ง')
      return
    }
    const message = DISPLAY_MESSAGE[result]
    if (message) toast(message, { icon: '🖥️', duration: 8000 })
  }

  // เครื่องยิงบาร์โค้ดทำงานเหมือนคีย์บอร์ด ต้องมี focus อยู่ที่ช่องค้นหาตลอดถึงจะยิงได้เลยโดยไม่ต้องคลิกก่อน
  // เฉพาะเครื่องที่ใช้เมาส์ — มือถือ/แท็บเล็ตจะเด้งคีย์บอร์ดขึ้นมาบังจอ
  const focusSearch = useCallback(() => {
    if (typeof window === 'undefined') return
    if (!window.matchMedia('(pointer: fine)').matches) return
    searchRef.current?.focus()
  }, [])

  // โฟกัสตั้งแต่เปิดหน้า และดึงกลับทุกครั้งที่ modal ปิด (ตอน modal เปิดอย่าไปแย่ง)
  useEffect(() => {
    if (showPayment || showQueue || showScanner) return
    focusSearch()
  }, [showPayment, showQueue, showScanner, focusSearch])

  // สำรองไว้เผื่อ focus หลุดไปอยู่ที่ปุ่มอื่น — ตัวอักษรแรกที่ยิงมาจะไม่หาย
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (showPayment || showScanner) return // อย่าแย่ง focus ตอน modal ชำระเงิน/กล้องเปิดอยู่
      const t = e.target as HTMLElement
      if (
        t.tagName === 'INPUT' ||
        t.tagName === 'TEXTAREA' ||
        t.tagName === 'SELECT' ||
        t.isContentEditable
      ) return
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        searchRef.current?.focus()
        setSearch((prev) => prev + e.key)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showPayment, showScanner])

  // โหมดบูธ: สลับ price เป็นราคาบูธทั้งก้อนตั้งแต่ต้นทาง แทนที่จะไปแก้ทุกจุดที่อ่านราคา
  // (กริด, ตะกร้า, โปรโมชั่น, จอลูกค้า) — พลาดจุดเดียวลูกค้าจ่ายผิดราคา
  const products = useMemo(() => {
    if (!boothMode || !booth) return allProducts
    const inSheet = new Set(booth.productIds)
    const pool = boothShowAll ? allProducts : allProducts.filter((p) => inSheet.has(p.id))
    return withBoothPrices(pool)
  }, [allProducts, booth, boothMode, boothShowAll])

  // โปรที่ใช้ได้ในโหมดที่กำลังขายอยู่ — กรองจุดเดียวเหมือนราคาบูธ ไม่ไล่เช็คทุกที่ที่คิดส่วนลด
  // สลับโหมดต้องเคลียร์ตะกร้าก่อนอยู่แล้ว (toggleBoothMode) ส่วนลดในตะกร้าจึงไม่ค้างข้ามโหมด
  const activePromotions = useMemo(
    () => promotions.filter((p) => promotionInChannel(p, boothMode)),
    [promotions, boothMode],
  )

  // Get unique categories from products
  const categories = Array.from(
    new Map(
      products
        .filter((p) => p.categories)
        .map((p) => [p.categories!.name, p.categories!.name])
    ).values()
  )

  // กริดตามหลังช่องพิมพ์ได้ — เครื่องยิงบาร์โค้ดพ่นตัวอักษรรัวเป็นสิบตัวในเสี้ยววินาที
  // ถ้ากรองสินค้าสองพันตัวแล้ววาดการ์ดใหม่ทุกตัวอักษร ตัวที่พิมพ์มาทีหลังจะตกหล่น
  // (React คืนค่าใน input กลับเป็น state เก่าระหว่างที่ยัง render ไม่ทัน) — ยิงแล้วไม่ติดเพราะแบบนี้
  const deferredSearch = useDeferredValue(search)
  const q = deferredSearch.trim().toLowerCase()
  const tokens = tokenize(q)

  // ข้อความค้นของสินค้าทุกตัว ทำครั้งเดียวต่อชุดสินค้า ไม่ใช่ทุกตัวอักษรที่พิมพ์
  const haystacks = useMemo(() => buildHaystacks(products), [products])

  const filtered = products.filter((p) => {
    const matchCategory = !categoryFilter || p.categories?.name === categoryFilter
    // สินค้าสต็อค 0 ยังโชว์ — ของบนชั้นมักมีจริงแม้ยอดในระบบหมด ขายได้แล้วให้สต็อคติดลบไว้ฟ้องว่าต้องนับใหม่
    return matchesTokens(haystacks.get(p.id) ?? '', tokens) && matchCategory
  })

  // เรียงตามความตรงก่อน แล้วค่อยดันของที่สแกนไม่ได้ขึ้นมาในกลุ่มที่ตรงเท่ากัน
  //
  // สแกนบาร์โค้ดเป็นหลัก — ของที่ยิงไม่ได้คือของที่ต้องกดเลือกเอง เลยดันขึ้นมาก่อน
  // ดู "ยิงได้จริงไหม" ไม่ใช่ "ช่องบาร์โค้ดว่างไหม" เพราะตอนย้ายระบบมีการเติม SKU ตัวเอง
  // (EXT002) และรหัสภายใน (DUCKMUZZLE-L) ลงช่องบาร์โค้ดไว้ด้วย ซึ่งไม่มีอยู่บนกล่องสินค้าจริง
  // ของจริงเป็น EAN/UPC = ตัวเลขล้วน 8-14 หลักเสมอ
  const ordered = [...filtered].sort(
    (a, b) =>
      scoreOf(a, haystacks.get(a.id) ?? '', q, tokens) -
        scoreOf(b, haystacks.get(b.id) ?? '', q, tokens) ||
      Number(isScannable(a.barcode)) - Number(isScannable(b.barcode)),
  )

  function getProductStock(product: Product): number {
    // บริการ (ค่าตรวจ/ค่าหัตถการ) ไม่มีล็อตให้ตัด — ไม่จำกัดจำนวนที่ขายได้
    if (product.is_service) return Infinity
    return (product.product_lots ?? []).reduce((s, l) => s + l.quantity, 0)
  }

  // Pick the lot with the earliest expiry (FEFO) with stock
  function getBestLot(product: Product): string | null {
    const lots = (product.product_lots ?? [])
      .filter((l) => l.quantity > 0)
      .sort((a, b) => {
        if (!a.expiry_date) return 1
        if (!b.expiry_date) return -1
        return a.expiry_date.localeCompare(b.expiry_date)
      })
    return lots[0]?.id ?? null
  }

  /**
   * โปรโมชั่นคิดเป็นหน่วยฐานเสมอ — "ซื้อ 10 แถม 1" ต้องนับซองในกล่องด้วย
   * ไม่งั้นซื้อ 1 กล่อง (12 ซอง) จะไม่เข้าเงื่อนไข
   *
   * คิดทีเดียวทั้งตะกร้า ไม่ใช่ทีละบรรทัด — โปร "คละสินค้า" นับหลายบรรทัดรวมกัน
   * หยิบของชิ้นที่สองลงตะกร้าแล้วบรรทัดแรกต้องลดตามด้วย
   * เข้าหลายโปรพร้อมกัน = เอาอันที่ลดเยอะสุด (ดูเหตุผลใน lib/promotions)
   */
  function withPromotions(items: CartItem[]): CartItem[] {
    // ของแลกแต้มไม่เข้าโปรและไม่นับเข้าเงื่อนไข "ซื้อครบ" ของโปรด้วย — ของที่แลกฟรีไปแล้ว
    // จะวนกลับมาเป็นยอดซื้อที่ทำให้ได้ของแถมเพิ่มอีกชั้นไม่ได้
    const eligible = items.map((item, i) => ({ item, i })).filter(({ item }) => !item.reward_points)
    const picks = applyPromotions(
      activePromotions,
      eligible.map(({ item }) => ({
        product: { id: item.product.id, category_id: item.product.category_id, price: item.product.price },
        baseQuantity: item.quantity * factorOf(item.unit),
        gross: item.unit_price * item.quantity,
      })),
    )
    // picks เรียงตาม eligible ไม่ใช่ตาม items — ต้องแมปกลับด้วย index เดิมของบรรทัด
    const pickOf = new Map(eligible.map(({ i }, n) => [i, picks[n]]))

    return items.map((item, i) => {
      const gross = item.unit_price * item.quantity
      // ของแลกแต้ม: ราคาเต็ม + ส่วนลดเต็มจำนวน = บรรทัด 0 บาท (วิธีเดียวกับของแถมใน "ซื้อ X แถม Y")
      // ใบเสร็จจึงโชว์มูลค่าของที่ลูกค้าได้ไป แต่ยอดขายในรายงานไม่พอง
      if (item.reward_points) {
        return { ...item, manual_discount: 0, discount: gross, subtotal: 0, promo_name: null, promo_discount: 0 }
      }
      const promo = pickOf.get(i)
      // ลดเองทับโปรได้ แต่รวมกันแล้วห้ามเกินราคาของบรรทัด
      const discount = Math.min(gross, (promo?.discount ?? 0) + item.manual_discount)
      return {
        ...item,
        discount,
        subtotal: gross - discount,
        // ไว้ขึ้นชื่อโปรในตะกร้า แคชเชียร์ตอบลูกค้าได้ว่าลดมาจากโปรอะไร
        promo_name: promo?.promo.name ?? null,
        promo_discount: promo?.discount ?? 0,
      }
    })
  }

  /** แก้ตะกร้าต้องผ่านทางนี้เสมอ — คิดโปรใหม่ทั้งใบ ไม่ใช่แค่บรรทัดที่เพิ่งแก้ */
  const commitCart = (items: CartItem[]) => setCart(withPromotions(items))

  // ของเยอะเกินแผงแล้วบรรทัดที่เพิ่งกดจะตกขอบ มองไม่เห็นว่ากดไปกี่ชิ้น — เลื่อนตามให้ทุกครั้งที่หยิบของเข้า
  // ทำเฉพาะตอนหยิบเข้า: กด +/- หรือแก้ราคาในตะกร้า คนกำลังมองบรรทัดนั้นอยู่แล้ว ห้ามเลื่อนหนี
  const lastAddedRow = useRef<HTMLDivElement>(null)
  const scrollPending = useRef(false)
  function markAdded(key: string) {
    setLastAddedKey(key)
    scrollPending.current = true
  }
  useEffect(() => {
    const row = lastAddedRow.current
    // มือถือแผงตะกร้าซ่อนอยู่ตอนกดของ — ค้างไว้ก่อน แล้วค่อยเลื่อนตอนเปิดแผง (cartOpen)
    if (!scrollPending.current || !row || row.offsetParent === null) return
    scrollPending.current = false
    row.scrollIntoView({ block: 'nearest' })
  }, [cart, cartOpen])

  // ส่วนลดที่แคชเชียร์ใส่เอง + ยอดของบรรทัด — คิดใหม่จาก mode/value ทุกครั้ง
  // (ถ้าเก็บแต่ยอดบาทไว้ พอแก้จำนวนแล้ว % จะค้างอยู่ที่จำนวนเดิม)
  // โปรโมชั่นไม่คิดที่นี่ ปล่อยให้ commitCart คิดทั้งตะกร้าทีหลัง
  function lineTotals(unitPrice: number, qty: number, mode: 'amount' | 'percent', value: number) {
    const gross = unitPrice * qty
    const manual = !value || value <= 0
      ? 0
      : mode === 'percent'
        ? (gross * Math.min(value, 100)) / 100
        : Math.min(gross, value)
    return { manual_discount: manual, discount: manual, subtotal: gross - manual }
  }

  /** เตือนตอนจำนวนในตะกร้าเกินสต็อค — เทียบเป็นหน่วยฐานเสมอ (1 กล่อง = factor ซอง) */
  function warnOverStock(product: Product, unit: ProductUnit | null, qty: number) {
    const maxStock = getProductStock(product)
    const need = qty * factorOf(unit)
    if (need > maxStock) {
      toast(`ขายเกินสต็อค — คงเหลือในระบบ ${maxStock} ${product.unit}`, { icon: '⚠️' })
    }
  }

  function addToCart(product: Product, unit: ProductUnit | null = null) {
    // บรรทัดเดิมต้องเป็นหน่วยเดียวกันด้วย — ขายกล่องกับขายซองคนละราคา รวมบรรทัดกันไม่ได้
    const existing = cart.findIndex(
      (c) => !c.reward_points && c.product.id === product.id && (c.unit?.id ?? null) === (unit?.id ?? null),
    )
    if (existing >= 0) {
      const newCart = [...cart]
      const item = newCart[existing]
      const newQty = item.quantity + 1
      warnOverStock(product, unit, newQty)
      newCart[existing] = {
        ...item,
        quantity: newQty,
        ...lineTotals(item.unit_price, newQty, item.discount_mode, item.discount_value),
      }
      commitCart(newCart)
    } else {
      const lot_id = getBestLot(product)
      const price = unitPriceOf(product, unit)
      warnOverStock(product, unit, 1)
      commitCart([
        ...cart,
        {
          product,
          unit,
          quantity: 1,
          unit_price: price,
          discount_mode: 'amount',
          discount_value: 0,
          ...lineTotals(price, 1, 'amount', 0),
          lot_id,
        },
      ])
    }
    markAdded(lineKey({ product, unit }))
    // กดการ์ดสินค้าแล้ว focus จะไปติดอยู่ที่ปุ่ม — ดึงกลับช่องค้นหาให้ยิงตัวต่อไปได้เลย
    focusSearch()
  }

  /**
   * ของแลกแต้มที่หยิบได้จริงตอนนี้ — สินค้าต้องยังอยู่ในลิสต์ของหน้าขาย
   * (สินค้าถูกปิด/เป็นของคลินิก จะไม่อยู่ใน products ตั้งแต่ต้น — ของแลกตัวนั้นก็หายไปด้วย)
   */
  const rewardOptions = useMemo(
    () =>
      rewards
        .map((r) => ({ reward: r, product: products.find((p) => p.id === r.product_id) }))
        .filter((o): o is { reward: PosReward; product: Product } => Boolean(o.product)),
    [rewards, products],
  )

  /** แต้มที่ถูกจับจองไว้กับของแลกในตะกร้าใบนี้แล้ว */
  const rewardPointsUsed = cart.reduce((s, i) => s + (i.reward_points ?? 0) * i.quantity, 0)
  const pointsLeftForRewards = customer ? customer.points - rewardPointsUsed : 0

  // ── แต้มก้อนที่จะหมดอายุก่อน ────────────────────────────────────────────
  // ไว้บอกลูกค้าตรงเคาน์เตอร์ว่าแต้มใช้ได้ถึงเมื่อไหร่ ก่อนจะปล่อยให้หมดไปเฉย ๆ
  // เก็บ customerId ไว้ในก้อนเดียวกัน ตอนเรนเดอร์จะได้รู้ว่าข้อมูลนี้ของลูกค้าคนที่เลือกอยู่จริงไหม
  // (เปลี่ยนลูกค้าแล้วค่าเก่ายังค้าง แต่จะไม่ถูกแสดงเพราะ id ไม่ตรง)
  const [pointsExpiry, setPointsExpiry] = useState<{ customerId: string; points: number; day: string } | null>(null)
  const customerId = customer?.id ?? null
  const customerPoints = customer?.points ?? 0
  const hasPoints = Boolean(pointsConfig)

  useEffect(() => {
    if (!customerId || !hasPoints) return
    let cancelled = false
    createClient()
      .from('point_lots')
      .select('points, used, expires_at')
      .eq('customer_id', customerId)
      .gt('expires_at', new Date().toISOString())
      .order('expires_at')
      .limit(50)
      .then(({ data }) => {
        if (cancelled || !data) return
        // expires_at คือเที่ยงคืนของวันถัดจากวันสุดท้าย — ถอยหนึ่งมิลลิวินาทีให้ได้วันที่ใช้ได้จริง
        const lots = data
          .map((l) => ({ remaining: l.points - l.used, at: Date.parse(l.expires_at) }))
          .filter((l) => l.remaining > 0 && Number.isFinite(l.at))
        if (lots.length === 0) return
        const first = Math.min(...lots.map((l) => l.at))
        const day = new Date(first - 1).toLocaleDateString('th-TH', {
          timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: '2-digit',
        })
        // ก้อนที่หมดวันเดียวกันรวมเป็นยอดเดียว
        const points = lots.filter((l) => l.at === first).reduce((n, l) => n + l.remaining, 0)
        setPointsExpiry({ customerId, points, day })
      })
    return () => { cancelled = true }
    // customerPoints อยู่ใน deps เพื่อให้ดึงใหม่หลังปิดบิล (แต้มขยับแล้วก้อนเปลี่ยน)
  }, [customerId, customerPoints, hasPoints])

  /** หยิบของแลกลงตะกร้า — บรรทัดแยกจากของที่ซื้อจริง และแต้มถูกตัดตอนปิดบิล */
  function addReward(reward: PosReward, product: Product) {
    if (!customer) {
      toast.error('ใส่เบอร์ลูกค้าก่อน — ของแลกต้องตัดแต้มจากสมาชิก')
      return
    }
    const index = cart.findIndex((c) => c.reward_points && c.product.id === product.id && !c.unit)
    const current = index >= 0 ? cart[index].quantity : 0

    if (current + 1 > reward.max_per_bill) {
      toast.error(`ของชิ้นนี้แลกได้สูงสุด ${reward.max_per_bill} ชิ้นต่อบิล`)
      return
    }
    if (reward.points_cost > pointsLeftForRewards) {
      toast.error(`แต้มไม่พอ — เหลือใช้ได้ ${pointsLeftForRewards} แต้ม`)
      return
    }
    // สต็อกหมดยังให้แลกได้เหมือนการขาย (ของมีจริงบนชั้นแต่ยอดในระบบไม่ตรง) แค่เตือนไว้
    warnOverStock(product, null, current + 1)

    if (index >= 0) {
      const newCart = [...cart]
      newCart[index] = { ...newCart[index], quantity: current + 1 }
      commitCart(newCart)
    } else {
      const price = unitPriceOf(product, null)
      commitCart([
        ...cart,
        {
          product,
          unit: null,
          quantity: 1,
          unit_price: price,
          discount_mode: 'amount',
          discount_value: 0,
          manual_discount: 0,
          discount: price,
          subtotal: 0,
          reward_points: reward.points_cost,
          lot_id: getBestLot(product),
        },
      ])
    }
    markAdded(lineKey({ product, unit: null, reward_points: reward.points_cost }))
    toast.success(`แลก ${product.name} — ${reward.points_cost} แต้ม`)
  }

  /**
   * เอาลูกค้าออกจากบิล — ของแลกในตะกร้าต้องออกไปด้วย
   * ไม่งั้นบิลจะแจกของฟรีโดยไม่มีใครถูกตัดแต้ม
   */
  function clearCustomer() {
    const rewardLines = cart.filter((c) => c.reward_points).length
    if (rewardLines > 0) {
      commitCart(cart.filter((c) => !c.reward_points))
      toast('เอาของแลกแต้มออกจากตะกร้าแล้ว — ไม่มีลูกค้าให้ตัดแต้ม', { icon: '⚠️' })
    }
    setCustomer(null)
    setCustomerPhone('')
    setShowAddCustomer(false)
  }

  // ดึงรายการที่หมอสั่งจ่ายเข้าตะกร้า — ราคาใช้ตามที่บันทึกไว้ในเวชระเบียน ไม่ใช่ราคาสินค้าปัจจุบัน
  async function loadVisit(visit: ClinicQueueVisit) {
    // ใบที่สองขึ้นไปต้องเป็นเจ้าของคนเดียวกัน ไม่งั้นเงินของคนหนึ่งจะไปอยู่ในบิลของอีกคน
    const merging = activeVisits.length > 0
    if (merging) {
      const owner = activeVisits[0].customer?.id ?? null
      if ((visit.customer?.id ?? null) !== owner) {
        toast.error('คนละเจ้าของกัน — ต้องเก็บเงินแยกบิล')
        return
      }
    } else if (cart.length > 0) {
      // เดิมปุ่มนี้แทนที่ตะกร้าทิ้ง — ของที่ยิงไว้ก่อนหน้าหายหมดต้องยิงใหม่
      // เติมต่อท้ายแทน ไม่มีเหตุผลอะไรที่ของหน้าร้านกับของคลินิกจะอยู่บิลเดียวกันไม่ได้
      const { confirmed } = await confirmDialog({
        title: 'เพิ่มเข้าตะกร้าเดิม?',
        message: 'ตะกร้ามีของอยู่แล้ว — รายการจากคลินิกจะถูกเพิ่มต่อท้าย ของเดิมไม่หาย',
        confirmLabel: 'เพิ่มเข้าตะกร้า',
        tone: 'primary',
      })
      if (!confirmed) return
    }

    const short = visit.items.filter((i) => !i.product.is_service && getProductStock(i.product) < i.quantity)
    if (short.length > 0) {
      toast(`ขายเกินสต็อค: ${short.map((i) => i.product.name).join(', ')}`, { icon: '⚠️' })
    }

    const incoming = visit.items.map((i) => ({
      product: i.product,
      unit: null,
      quantity: i.quantity,
      unit_price: i.unit_price,
      discount: 0,
      manual_discount: 0,
      discount_mode: 'amount' as const,
      discount_value: 0,
      subtotal: i.unit_price * i.quantity,
      lot_id: getBestLot(i.product),
    }))

    // ต่อท้ายตะกร้า "ค่าล่าสุด" เสมอ ไม่ใช่ค่าที่ติดมากับตอนกดปุ่ม — ระหว่างรอกล่องยืนยัน
    // แคชเชียร์ยิงของเพิ่มได้ ถ้าเอาค่าเก่ามาทับ ของที่เพิ่งยิงจะหายไปเงียบๆ
    setCart((prev) => withPromotions(mergeIntoCart(prev, incoming)))

    if (merging) {
      // กันใบซ้ำด้วย — กดรวมบิลใบเดิมสองครั้งไม่ควรปิดใบซ้ำตอนจ่ายเงิน
      setActiveVisits((prev) => (prev.some((v) => v.id === visit.id) ? prev : [...prev, visit]))
      toast.success(`รวมใบ ${visit.visit_number} (${visit.pet_name || 'ไม่ระบุสัตว์'}) เข้าบิลแล้ว`)
    } else {
      // ใบแรก — เจ้าของใบคือลูกค้าของบิลนี้ (ใบไม่มีเจ้าของก็ไม่ไปลบคนที่แคชเชียร์เลือกไว้เองแล้ว)
      if (visit.customer) {
        setCustomer(visit.customer)
        setCustomerPhone(visit.customer.phone ?? '')
        setShowAddCustomer(false)
      }
      setActiveVisits([visit])
    }
    setShowQueue(false)
  }

  function changeQty(index: number, delta: number) {
    const newCart = [...cart]
    const item = newCart[index]
    const newQty = item.quantity + delta
    if (newQty <= 0) {
      newCart.splice(index, 1)
    } else {
      // เตือนตอนเพิ่มเกินสต็อค แต่ไม่บล็อก — ร้านเลือกให้ขายได้แล้วค่อยไปนับสต็อคใหม่
      if (delta > 0) warnOverStock(item.product, item.unit, newQty)
      newCart[index] = {
        ...item,
        quantity: newQty,
        ...lineTotals(item.unit_price, newQty, item.discount_mode, item.discount_value),
      }
    }
    commitCart(newCart)
  }

  // พิมพ์จำนวนตรงๆ ในตะกร้า — เกินสต็อคได้ แค่เตือน ห้ามต่ำกว่า 1
  // ค่าบริการบางอย่างราคาไม่คงที่ (ค่าส่งพัสดุคิดตามน้ำหนัก/ปลายทาง) — ให้พิมพ์ราคาได้ตอนขาย
  // เฉพาะ is_service เท่านั้น สินค้าจริงยังใช้ราคาที่ตั้งไว้ จะได้ไม่มีใครเผลอขายผิดราคา
  function setUnitPrice(index: number, raw: string) {
    const item = cart[index]
    const parsed = parseFloat(raw)
    const price = isNaN(parsed) || parsed < 0 ? 0 : parsed
    const newCart = [...cart]
    newCart[index] = {
      ...item,
      unit_price: price,
      ...lineTotals(price, item.quantity, item.discount_mode, item.discount_value),
    }
    commitCart(newCart)
  }

  function setQty(index: number, raw: string) {
    if (raw === '') return
    let n = parseInt(raw)
    if (isNaN(n)) return
    const item = cart[index]
    warnOverStock(item.product, item.unit, n)
    if (n < 1) n = 1
    const newCart = [...cart]
    newCart[index] = {
      ...item,
      quantity: n,
      ...lineTotals(item.unit_price, n, item.discount_mode, item.discount_value),
    }
    commitCart(newCart)
  }

  async function searchCustomer() {
    if (!customerPhone) return
    const supabase = createClient()
    const { data } = await supabase
      .from('customers')
      .select('*')
      .eq('phone', customerPhone)
      .single()

    if (data) {
      setCustomer(data)
      setShowAddCustomer(false)
      toast.success(pointsConfig ? `พบลูกค้า: ${data.name} (${data.points} แต้ม)` : `พบลูกค้า: ${data.name}`)
      return
    }

    // เบอร์นี้อาจเป็นใบซ้ำที่ถูกรวมไปกับลูกค้าอีกใบแล้ว — ต้องเจอตัวจริง
    // ไม่ใช่ปล่อยให้เพิ่มใหม่ซ้ำอีกรอบ (ดู src/lib/merge.ts)
    const keptId = await keptIdForMergedPhone(supabase, customerPhone)
    if (keptId) {
      const { data: kept } = await supabase.from('customers').select('*').eq('id', keptId).maybeSingle()
      if (kept) {
        setCustomer(kept)
        setShowAddCustomer(false)
        toast.success(`พบลูกค้า: ${kept.name} — เบอร์นี้ถูกรวมมาที่เบอร์ ${kept.phone}`)
        return
      }
    }

    toast.error('ไม่พบลูกค้า — เพิ่มใหม่ได้เลย')
    setShowAddCustomer(true)
    setNewCustomerName('')
  }

  /**
   * ยิง QR บัตรสมาชิกจากมือถือลูกค้า — เลือกลูกค้าให้เลยโดยไม่ต้องคลิกช่องเบอร์
   * สลับไปยิงสินค้าต่อได้ทันที เพราะทั้งคู่เข้าช่องค้นหาช่องเดียวกัน
   */
  async function selectCustomerByCode(id: string) {
    const supabase = createClient()
    const { data } = await supabase.from('customers').select('*').eq('id', id).maybeSingle()
    if (!data) {
      toast.error('ไม่พบลูกค้าจาก QR นี้ — ใช้เบอร์โทรแทน')
      return
    }

    // เปลี่ยนตัวลูกค้ากลางคัน: ของแลกแต้มในตะกร้าเป็นแต้มของคนเดิม ต้องเอาออก
    if (customer && customer.id !== data.id && cart.some((c) => c.reward_points)) {
      commitCart(cart.filter((c) => !c.reward_points))
      toast('เปลี่ยนลูกค้าแล้ว — เอาของแลกแต้มของคนเดิมออกจากตะกร้า', { icon: '⚠️' })
    }

    setCustomer(data)
    setCustomerPhone(data.phone ?? '')
    setShowAddCustomer(false)
    toast.success(pointsConfig ? `${data.name} · ${data.points} แต้ม` : `ลูกค้า: ${data.name}`)
  }

  async function addCustomer() {
    if (!newCustomerName.trim()) {
      toast.error('กรุณาใส่ชื่อลูกค้า')
      return
    }
    const supabase = createClient()
    const { data, error } = await supabase
      .from('customers')
      .insert({ name: newCustomerName.trim(), phone: customerPhone })
      .select('*')
      .single()

    if (error || !data) {
      toast.error(error?.code === '23505' ? 'เบอร์นี้มีลูกค้าอยู่แล้ว' : 'เพิ่มลูกค้าไม่สำเร็จ')
      return
    }
    setCustomer(data)
    setShowAddCustomer(false)
    setNewCustomerName('')
    toast.success('เพิ่มลูกค้าใหม่แล้ว')
  }

  /** หาสินค้า+หน่วยจากรหัสที่ยิง/พิมพ์ — บาร์โค้ดและ SKU ของกล่อง/ลังคนละตัวกับของหน่วยย่อย */
  function findExact(code: string): { product: Product; unit: ProductUnit | null } | null {
    const c = code.trim()
    if (!c) return null
    const byBarcode = findByBarcode(products, c)
    if (byBarcode) return byBarcode

    const lower = c.toLowerCase()
    const bySku = products.find((p) => p.sku?.toLowerCase() === lower)
    if (bySku) return { product: bySku, unit: null }
    for (const p of products) {
      const hit = (p.product_units ?? []).find((u) => u.active && u.sku?.toLowerCase() === lower)
      // SKU ของลังยิงได้ด้วย แม้จะไม่โชว์เป็นตัวเลือกในหน้าขาย (บางทีลูกค้าขอยกลัง)
      if (hit) return { product: p, unit: hit }
    }
    return null
  }

  // เครื่องยิงบาร์โค้ดพิมพ์ต่อท้ายข้อความที่ค้างอยู่ในช่อง ("catty" + "8858788700054")
  // จับด้วยการเทียบตัวอักษร ไม่ใช่จับจังหวะการพิมพ์ — เวลาระหว่างปุ่มเชื่อถือไม่ได้ เพราะตอนกรอง
  // สินค้าหน้าจะหนืดจนช่องว่างระหว่างตัวอักษรยืดออกจนดูเหมือนคนพิมพ์ (เคยจับได้แค่ 4 ตัวท้าย)
  // ไล่จากหางยาวสุดก่อน เพื่อให้ "ทั้งก้อนตรง" ชนะ "หางตรง" เสมอ
  //
  // หางที่มีเว้นวรรคนำหน้าไม่นับ เพราะชื่อสินค้าบางตัวลงท้ายด้วยรหัสของตัวเอง
  // ("ชามอาหารน้องหมีชมพู BL095") ส่วนเครื่องยิงต่อท้ายติดกันเลยไม่มีเว้นวรรค
  // ยกเว้นบาร์โค้ดตัวเลขล้วนยาวๆ ซึ่งยังไงก็ไม่ใช่คำที่คนพิมพ์ จะมีเว้นวรรคนำหน้าก็ยอมรับ
  function findScannedCode(text: string) {
    // ทั้งก้อน (start = 0) ลองเสมอแม้สั้นกว่า SCAN_MIN_LEN — ฉลาก QR ของ SKU สั้น ๆ ยิงแล้วต้องติด
    // ส่วนหางสั้น ๆ ไม่ลอง เพราะคำค้นที่พิมพ์ค้างไว้ลงท้ายด้วยตัวอักษรไม่กี่ตัวที่บังเอิญตรง SKU ได้
    for (let start = 0; start === 0 || start <= text.length - SCAN_MIN_LEN; start++) {
      const code = text.slice(start)
      // ขึ้นต้นด้วยเว้นวรรค = ตำแหน่งนี้ข้ามไป เดี๋ยววนไปเจอที่ตัวอักษรถัดไปเอง
      // (ถ้าไม่ข้าม findExact จะ trim ให้แล้วตรงทันที กฎเว้นวรรคข้างล่างก็ไม่มีผล)
      if (/^\s/.test(code)) continue
      const spaced = start > 0 && /\s/.test(text[start - 1])
      if (spaced && !/^\d{8,}$/.test(code)) continue
      const found = findExact(code)
      if (found) return { ...found, before: text.slice(0, start) }
    }
    return null
  }

  // ยิงจากกล้อง: รหัสที่ได้คือบาร์โค้ดเต็มๆ ตัวเดียว ไม่ต้องเดาหางข้อความเหมือนเครื่องยิงที่พิมพ์ทับช่องค้นหา
  function handleScannedCode(code: string): ScanFeedback {
    const member = parseMemberCode(code)
    if (member) {
      void selectCustomerByCode(member.id)
      return { ok: true, message: 'บัตรสมาชิก — กำลังดึงข้อมูลลูกค้า' }
    }

    const found = findExact(code)
    if (!found) return { ok: false, message: `ไม่พบสินค้าที่ใช้บาร์โค้ด ${code}` }
    addToCart(found.product, found.unit)
    return {
      ok: true,
      message: `+ ${found.product.name}${found.unit ? ` (1 ${found.unit.unit_name})` : ''}`,
    }
  }

  /** ตะกร้าในรูปแบบของแผงใต้กล้อง — ใหม่สุดอยู่บนสุด ติดใต้กล้อง ไม่ต้องเลื่อนหา */
  const scanRows = cart
    .map((item) => ({
      key: lineKey(item),
      name: item.product.name,
      sub: `${unitNameOf(item.product, item.unit)} · ฿${item.unit_price.toLocaleString('th-TH')}`,
      qty: item.quantity,
      unit: unitNameOf(item.product, item.unit),
    }))
    .reverse()

  function setScanQty(key: string, qty: number) {
    const index = cart.findIndex((c) => lineKey(c) === key)
    if (index >= 0) setQty(index, String(qty))
  }

  // ลบผ่าน changeQty เหมือนปุ่มกาในตะกร้า — โปรโมชั่นของทั้งตะกร้าจะถูกคิดใหม่ให้ด้วย
  function removeScanLine(key: string) {
    const index = cart.findIndex((c) => lineKey(c) === key)
    if (index >= 0) changeQty(index, -cart[index].quantity)
  }

  // Enter ในช่องค้นหา: บาร์โค้ด/รหัสสินค้าตรง หรือผลค้นหาเหลือตัวเดียว → เข้าตะกร้าทันที
  function handleSearchEnter() {
    // อ่านจากช่องค้นหาโดยตรง ไม่ใช่จาก state — ตอนยิงรัวๆ state ยังตามมาไม่ครบ
    // แต่ค่าใน input ครบแล้วเสมอ (เคยยิงแล้วขึ้น "ไม่พบสินค้า" ทั้งที่ยิงถูก เพราะอ่าน state เก่า)
    const text = (searchRef.current?.value ?? search).trim()
    if (!text) return

    // บัตรสมาชิกมาก่อน — ไม่งั้นรหัสยาวๆ จะไปตกที่การค้นหาสินค้าแล้วขึ้นว่าไม่พบ
    const member = parseMemberCode(text)
    if (member) {
      setSearch(member.before)
      searchRef.current?.focus()
      void selectCustomerByCode(member.id)
      return
    }

    const scan = findScannedCode(text)
    if (scan) {
      addToCart(scan.product, scan.unit)
      // คืนคำค้นที่พิมพ์ค้างไว้ก่อนโดนยิงทับ — พิมพ์ต่อได้เลยไม่ต้องลบเอง
      setSearch(scan.before)
      searchRef.current?.focus()
      return
    }

    // หาคู่จากข้อความสดในช่อง ไม่ใช้ผลกรองของกริดที่ตั้งใจให้ตามหลัง
    const live = tokenize(text)
    const matches = products.filter(
      (p) =>
        matchesTokens(haystacks.get(p.id) ?? haystackOf(p), live) &&
        (!categoryFilter || p.categories?.name === categoryFilter),
    )
    if (matches.length === 1) {
      addToCart(matches[0])
      setSearch('')
    } else if (matches.length === 0) {
      // ยิงบาร์โค้ดที่ไม่มีในระบบ: ต้องล้างช่องทิ้ง ไม่งั้นรหัสที่ยิงค้างอยู่ แล้วครั้งต่อไป
      // จะไปต่อท้ายของเดิมกลายเป็นข้อความมั่วที่ไม่มีวันตรงกับอะไรเลย — ยิงกี่ทีก็ไม่ติด
      const scanned = text.match(/\d{8,14}$/)?.[0]
      if (scanned) {
        toast.error(`ไม่พบสินค้าที่ใช้บาร์โค้ด ${scanned}`)
        setSearch('')
        searchRef.current?.focus()
      } else {
        toast.error('ไม่พบสินค้า')
      }
    }
  }

  // ลดเองรายบรรทัด — โปรโมชั่นของบรรทัดนั้นยังอยู่ ลดเพิ่มทับลงไป
  // เก็บ mode/value ไว้ด้วย เพื่อให้ % คิดใหม่เองเมื่อจำนวนเปลี่ยน
  function setLineDiscount(index: number, raw: string, mode: 'amount' | 'percent') {
    const item = cart[index]
    const parsed = parseFloat(raw || '0')
    const value = isNaN(parsed) || parsed <= 0 ? 0 : parsed
    const newCart = [...cart]
    newCart[index] = {
      ...item,
      discount_mode: mode,
      discount_value: value,
      ...lineTotals(item.unit_price, item.quantity, mode, value),
    }
    commitCart(newCart)
  }

  // ใช้ unit_price ไม่ใช่ราคาสินค้าปัจจุบัน — บิลจากคลินิกใช้ราคาที่หมอบันทึกไว้
  const subtotal = cart.reduce((s, item) => s + item.unit_price * item.quantity, 0)
  const totalDiscount = cart.reduce((s, item) => s + item.discount, 0)
  const total = subtotal - totalDiscount

  // จอสอง (customer display) — เปิด BroadcastChannel ไว้ตลอด ส่งสถานะตะกร้าปัจจุบันให้จอลูกค้าเห็นแบบเรียลไทม์
  const displayChannelRef = useRef<BroadcastChannel | null>(null)
  useEffect(() => {
    displayChannelRef.current = new BroadcastChannel(POS_DISPLAY_CHANNEL)
    return () => displayChannelRef.current?.close()
  }, [])

  useEffect(() => {
    if (showPayment) return // ตอนจ่ายเงิน ให้ PaymentModal เป็นคนส่งสถานะแทน
    // ต้องใช้สูตรเดียวกับ PaymentModal ไม่งั้นจอลูกค้าโชว์แต้มไม่ตรงกับที่ได้จริง
    const earnedPoints = earnedPointsFor(cart, total, pointsConfig)
    const msg: PosDisplayMessage = {
      stage: 'cart',
      items: cart.map((item) => ({
        name: item.product.name,
        unit: unitNameOf(item.product, item.unit),
        quantity: item.quantity,
        unitPrice: item.unit_price,
        subtotal: item.subtotal,
      })),
      subtotal,
      discount: totalDiscount,
      total,
      customer: customer && pointsConfig
        ? { name: customer.name, pointsBefore: customer.points, pointsEarned: earnedPoints, pointsAfter: customer.points + earnedPoints }
        : null,
    }
    displayChannelRef.current?.postMessage(msg)
  }, [cart, customer, subtotal, totalDiscount, total, pointsConfig, showPayment])

  const cartCount = cart.reduce((n, i) => n + baseQty(i), 0)
  const activeVisitIds = activeVisits.map((v) => v.id)
  const queue = liveQueue.filter(
    (v) => !paidVisitIds.includes(v.id) && !activeVisitIds.includes(v.id),
  )
  // ใบของเจ้าของคนเดียวกับที่กำลังเก็บเงินอยู่ — รวมเข้าบิลเดียวกันได้
  const sameOwnerQueue = activeVisits.length > 0
    ? queue.filter((v) => (v.customer?.id ?? null) === (activeVisits[0].customer?.id ?? null))
    : []

  // หมอส่งใบของเจ้าของคนเดิมมาเพิ่มระหว่างที่กำลังเก็บเงินอยู่ — บอกตรงนั้นเลย
  // ไม่งั้นแคชเชียร์ก้มยิงของอยู่ ไม่ทันเห็นปุ่ม "รวมบิล" ที่เพิ่งโผล่ข้างบน
  const announcedVisitIds = useRef<string[]>([])
  const sameOwnerKey = sameOwnerQueue.map((v) => v.id).join(',')
  useEffect(() => {
    if (activeVisits.length === 0) {
      announcedVisitIds.current = []
      return
    }
    const fresh = sameOwnerKey.split(',').filter((id) => id && !announcedVisitIds.current.includes(id))
    if (fresh.length === 0) return
    announcedVisitIds.current = [...announcedVisitIds.current, ...fresh]
    toast(`เจ้าของคนนี้มีใบรอเก็บเงินอีก ${fresh.length} ใบ — กด "รวมบิล" เพิ่มเข้าบิลนี้ได้เลย`, {
      icon: '🩺',
      duration: 6000,
    })
  }, [sameOwnerKey, activeVisits.length])

  return (
    // มือถือ: สินค้าเต็มจอ ตะกร้าซ่อนอยู่หลังแถบล่าง — จอใหญ่: สองคอลัมน์เหมือนเดิม
    <div className="flex h-[calc(100dvh-56px)]">
      {/* Left: Product Grid */}
      <div className="flex-1 flex flex-col bg-gray-50 overflow-hidden">
        {/* ไม่มีกะเปิดอยู่ — ปิดกะไปแล้วแต่ลูกค้ายังมา หรือเช้ามายังไม่ได้กดเปิดกะ
            ขายได้ทั้งสองกรณี เงินสดเก็บไว้ในเก๊ะแล้วหน้าเปิดกะจะยกบิลพวกนี้มารวมให้เอง
            (ดู findOrphanSales ใน lib/shiftOpen — หักเงินสดก้อนนี้ออกจากยอดตั้งต้นให้ด้วย)
            เดิมแถบนี้เป็นสีแดงว่า "ตอนปิดกะยอดจะไม่ตรงกับเงินในเก๊ะ" ซึ่งไม่จริงอีกแล้ว
            และทำให้คนขายไม่กล้าคิดเงินตอนปิดกะ (ปัญหาที่เจอจริง 7 พ.ย. 69) */}
        {!shiftOpen && !boothMode && (
          <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1.5 text-sm font-bold text-amber-900">
                <AlertTriangle size={16} />
                ยังไม่มีกะเปิดอยู่
              </span>
              <span className="text-xs text-amber-800">
                คิดเงินได้ตามปกติ — เงินสดเก็บไว้ในเก๊ะ ระบบจะยกบิลพวกนี้ไปรวมตอนเปิดกะครั้งถัดไปให้เอง
              </span>
              <button
                onClick={() => setShowOpenShift(true)}
                className="ml-auto shrink-0 inline-flex items-center rounded-lg bg-[#C4865A] px-3 py-1.5 text-sm font-semibold text-white hover:bg-[#7A4E2D]"
              >
                เปิดกะ
              </button>
            </div>
          </div>
        )}

        {/* โหมดบูธ — โชว์เฉพาะตอนมีรอบออกบูธเปิดอยู่ */}
        {booth && (
          <div className={`px-4 py-2 border-b ${boothMode ? 'bg-amber-100 border-amber-300' : 'bg-white border-gray-200'}`}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <button
                onClick={() => toggleBoothMode(!boothMode)}
                className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${
                  boothMode
                    ? 'bg-amber-600 text-white hover:bg-amber-700'
                    : 'border-2 border-amber-300 text-amber-800 hover:bg-amber-50'
                }`}
              >
                <Store size={15} />
                {boothMode ? 'กำลังขายที่บูธ — กดเพื่อกลับหน้าร้าน' : 'เปิดโหมดบูธ'}
              </button>
              <span className={`text-xs ${boothMode ? 'text-amber-900' : 'text-gray-500'}`}>
                {boothMode ? `${booth.label} · ราคาบูธ` : `มีรอบออกบูธเปิดอยู่: ${booth.label}`}
              </span>
              {boothMode && (
                <label className="ml-auto flex items-center gap-1.5 text-xs text-amber-900">
                  <input
                    type="checkbox"
                    checked={boothShowAll}
                    onChange={(e) => setBoothShowAll(e.target.checked)}
                    className="w-3.5 h-3.5 accent-amber-600"
                  />
                  โชว์สินค้าทั้งร้าน (ไม่เฉพาะของในใบเบิก)
                </label>
              )}
            </div>
          </div>
        )}

        {/* Search + Filter */}
        <div className="p-4 bg-white border-b border-gray-200 space-y-2">
          <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              ref={searchRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleSearchEnter() } }}
              placeholder="ค้นหาชื่อ / รหัสสินค้า / บาร์โค้ด หรือสแกน..."
              className={`w-full pl-9 py-2.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 ${canScan ? 'pr-12' : 'pr-4'}`}
            />
            {canScan && (
              <button
                onClick={() => setShowScanner(true)}
                aria-label="สแกนบาร์โค้ดด้วยกล้อง"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 rounded-lg text-blue-600 hover:bg-blue-50 active:bg-blue-100"
              >
                <ScanBarcode size={20} />
              </button>
            )}
          </div>
          {/* ของเดิมทำได้แค่ยกเลิกบิลทั้งใบจากหลังร้าน — ใบคืนทำที่นี่ได้เลย ไม่แตะบิลเดิม */}
          <button
            onClick={() => setShowReturn(true)}
            title="รับคืน / เปลี่ยนสินค้า"
            className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2.5 rounded-lg border-2 border-teal-200 text-teal-700 text-sm font-semibold hover:bg-teal-50 active:bg-teal-100"
          >
            <RotateCcw size={16} />
            <span className="hidden sm:inline">คืน/เปลี่ยน</span>
          </button>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-0.5">
            <button
              onClick={() => setCategoryFilter('')}
              className={`shrink-0 text-xs px-3 py-1.5 rounded-full font-medium transition-colors ${
                !categoryFilter ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              ทั้งหมด
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setCategoryFilter(cat === categoryFilter ? '' : cat)}
                className={`shrink-0 text-xs px-3 py-1.5 rounded-full font-medium transition-colors ${
                  cat === categoryFilter ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Product Grid */}
        <div className="flex-1 overflow-y-auto p-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {ordered.slice(0, GRID_LIMIT).map((product) => {
              const stock = getProductStock(product)
              const inCart = cart.find((c) => c.product.id === product.id)
              // ตัวเลือกยกแพ็ก (ตัวแรกคือหน่วยฐาน = ปุ่มการ์ดอยู่แล้ว)
              const packs = posUnitChoices(product).slice(1)
              return (
                <div key={product.id} className="flex flex-col">
                <button
                  onClick={() => addToCart(product)}
                  className={`bg-white rounded-xl p-3 text-left border-2 transition-all hover:shadow-md active:scale-95 ${
                    inCart ? 'border-blue-500' : 'border-transparent'
                  }`}
                >
                  <div className="w-full aspect-square bg-gray-100 rounded-lg mb-2 flex items-center justify-center text-3xl overflow-hidden">
                    {product.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={product.image_url}
                        alt={product.name}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      '🐾'
                    )}
                  </div>
                  <p className="text-xs font-medium text-gray-900 line-clamp-2">
                    {product.name}
                  </p>
                  {product.sku && (
                    <p className="text-[11px] font-mono text-gray-400 mb-1 truncate">{product.sku}</p>
                  )}
                  {/* ของที่ยกไปออกบูธยังนับอยู่ในสต็อกนี้ — เตือนคนที่ร้านว่าของอาจไม่ได้อยู่บนชั้น */}
                  {!boothMode && booth && booth.takenByProduct[product.id] > 0 && (
                    <p className="text-[11px] font-medium text-amber-700 mb-0.5">
                      เบิกไปบูธ {booth.takenByProduct[product.id]} {product.unit}
                    </p>
                  )}
                  <p className="text-sm font-bold text-blue-600">
                    ฿{product.price.toLocaleString('th-TH', { minimumFractionDigits: 2 })}
                  </p>
                  <p className={`text-xs mt-0.5 ${!product.is_service && stock <= 0 ? 'text-red-500 font-medium' : 'text-gray-400'}`}>
                    {product.is_service ? 'บริการ' : stock <= 0 ? `สต็อคหมด (${stock})` : `คงเหลือ ${stock} ${product.unit}`}
                  </p>
                </button>
                {packs.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {packs.map((choice) => (
                      <button
                        key={choice.unit!.id}
                        onClick={() => addToCart(product, choice.unit)}
                        className="flex-1 bg-white border border-gray-200 hover:border-blue-400 hover:text-blue-600 text-gray-600 rounded-lg px-1.5 py-1 text-[11px] font-medium leading-tight active:scale-95 transition-all"
                        title={`1 ${choice.name} = ${choice.factor} ${product.unit}`}
                      >
                        ยก{choice.name} ฿{choice.price.toLocaleString('th-TH')}
                        <span className="block text-[10px] text-gray-400 font-normal">
                          {choice.factor} {product.unit}
                          {choice.price < product.price * choice.factor
                            ? ` · ลด ${Math.round((1 - choice.price / (product.price * choice.factor)) * 100)}%`
                            : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                </div>
              )
            })}
            {filtered.length === 0 && (
              <div className="col-span-full text-center py-12 text-gray-400 text-sm">
                ไม่พบสินค้า
              </div>
            )}
            {/* บอกตรงๆ ว่ายังมีของที่ตรงแต่ไม่ได้วาด — ไม่งั้นพนักงานเห็นกริดเต็มแล้วนึกว่าไม่มี */}
            {filtered.length > GRID_LIMIT && (
              <div className="col-span-full text-center py-3 text-gray-400 text-xs">
                แสดง {GRID_LIMIT} จาก {filtered.length} รายการ · พิมพ์เพิ่มเพื่อกรองให้แคบลง
              </div>
            )}
          </div>
        </div>

        {/* แถบสรุป + เปิดตะกร้า (เฉพาะมือถือ) */}
        <div className="lg:hidden shrink-0 border-t border-gray-200 bg-white px-3 py-2 flex items-center gap-3">
          <div className="min-w-0">
            <p className="text-xs text-gray-500">{cartCount} ชิ้น</p>
            <p className="font-bold text-gray-900 leading-tight">฿{total.toFixed(2)}</p>
          </div>
          <button
            onClick={() => setCartOpen(true)}
            className="ml-auto flex items-center gap-1.5 bg-blue-600 text-white text-sm font-semibold px-4 py-2.5 rounded-xl"
          >
            <ShoppingCart size={16} />
            ดูตะกร้า
          </button>
        </div>
      </div>

      {/* Right: Cart — มือถือเปิดทับเต็มจอ */}
      <div
        className={`${cartOpen ? 'flex' : 'hidden'} lg:flex fixed lg:static inset-x-0 bottom-0 top-14 z-40 w-full lg:w-96 xl:w-[26rem] lg:z-auto bg-white border-l border-gray-200 flex-col`}
      >
        {/* หัวแผงตะกร้า (เฉพาะมือถือ) */}
        <div className="lg:hidden flex items-center justify-between px-3 py-2 border-b border-gray-100">
          <span className="font-semibold text-gray-900">ตะกร้า ({cartCount} ชิ้น)</span>
          <button onClick={() => setCartOpen(false)} className="p-1.5 text-gray-400 hover:text-gray-600">
            <X size={18} />
          </button>
        </div>
        {/* เลือกของแลกแต้ม */}
      {showRewards && customer && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => setShowRewards(false)}>
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl flex flex-col max-h-[85dvh]" onClick={(e) => e.stopPropagation()}>
            <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <div>
                <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
                  <Gift size={18} className="text-purple-500" /> แลกของด้วยแต้ม
                </h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  {customer.name} · ใช้ได้ {pointsLeftForRewards} แต้ม
                </p>
              </div>
              <button onClick={() => setShowRewards(false)} className="p-1.5 text-gray-400 hover:text-gray-600">
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-gray-50">
              {rewardOptions.map(({ reward, product }) => {
                const stock = getProductStock(product)
                const inCart = cart.find((c) => c.reward_points && c.product.id === product.id && !c.unit)?.quantity ?? 0
                const notEnough = reward.points_cost > pointsLeftForRewards
                const maxed = inCart >= reward.max_per_bill
                return (
                  <button
                    key={reward.product_id}
                    onClick={() => addReward(reward, product)}
                    disabled={notEnough || maxed}
                    className="w-full text-left px-5 py-3 hover:bg-purple-50 disabled:opacity-40 disabled:hover:bg-transparent disabled:cursor-not-allowed"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-900">{product.name}</p>
                        <p className="text-xs text-gray-400 mt-0.5">
                          มูลค่าป้าย ฿{product.price.toFixed(2)} ·{' '}
                          {stock === Infinity ? 'ไม่จำกัด' : stock <= 0 ? 'สต็อกหมด' : `คงเหลือ ${stock} ${product.unit}`}
                        </p>
                        {reward.note && <p className="text-xs text-amber-600 mt-0.5">{reward.note}</p>}
                        {inCart > 0 && (
                          <p className="text-xs text-purple-600 mt-0.5">อยู่ในบิลนี้แล้ว {inCart} ชิ้น</p>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-bold text-purple-700">{reward.points_cost}</p>
                        <p className="text-[11px] text-gray-400">แต้ม/ชิ้น</p>
                        {notEnough && <p className="text-[11px] text-red-500 mt-0.5">แต้มไม่พอ</p>}
                        {!notEnough && maxed && <p className="text-[11px] text-gray-400 mt-0.5">ครบลิมิตบิลนี้</p>}
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>

            <div className="shrink-0 px-5 py-3 border-t border-gray-100">
              <button
                onClick={() => setShowRewards(false)}
                className="w-full bg-gray-900 hover:bg-gray-800 text-white text-sm font-medium py-2.5 rounded-xl"
              >
                เสร็จ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* คิวเก็บเงินจากคลินิก */}
        {queue.length > 0 && activeVisits.length === 0 && !boothMode && (
          <div className="px-3 pt-3">
            <button
              onClick={() => { refreshQueue(); setShowQueue(true) }}
              className="w-full flex items-center justify-center gap-2 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-sm font-medium py-2 rounded-lg transition-colors"
            >
              <Stethoscope size={15} />
              รอเก็บเงินจากคลินิก ({queue.length})
            </button>
          </div>
        )}
        {activeVisits.length > 0 && (
          <div className="px-3 pt-3 space-y-2">
            <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  {activeVisits.map((v) => (
                    <div key={v.id} className="min-w-0">
                      <p className="text-xs font-medium text-amber-800 truncate">
                        คลินิก: {v.pet_name || 'ไม่ระบุสัตว์'}
                      </p>
                      <p className="text-[11px] text-amber-600 font-mono">{v.visit_number}</p>
                    </div>
                  ))}
                </div>
                <button
                  onClick={async () => {
                    // ปุ่มนี้ล้างตะกร้าทั้งใบ รวมของที่ยิงเพิ่มเองด้วย — ถามก่อน ไม่งั้นกดพลาดทีต้องยิงใหม่หมด
                    const { confirmed } = await confirmDialog({
                      title: 'ยกเลิกการเก็บเงินใบนี้?',
                      message: 'ตะกร้าจะถูกล้างทั้งใบ รวมสินค้าที่ยิงเพิ่มเข้ามาเองด้วย',
                      confirmLabel: 'ล้างตะกร้า',
                      tone: 'danger',
                    })
                    if (!confirmed) return
                    setActiveVisits([])
                    setCart([])
                    setDiscountRow(null)
                    setCustomer(null)
                    setCustomerPhone('')
                  }}
                  title="ยกเลิกการเก็บเงินรายการนี้"
                  className="text-amber-500 hover:text-amber-700 shrink-0"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
            {/* เจ้าของคนเดียวกันมีใบอื่นค้างอยู่ — รวมเข้าบิลนี้ได้เลย ไม่ต้องเก็บเงินสองรอบ */}
            {sameOwnerQueue.length > 0 && (
              <button
                onClick={() => { refreshQueue(); setShowQueue(true) }}
                className="w-full flex items-center justify-center gap-2 bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-900 text-sm font-medium py-2 rounded-lg transition-colors"
              >
                <Stethoscope size={15} />
                เจ้าของคนนี้มีอีก {sameOwnerQueue.length} ใบ — รวมบิล
              </button>
            )}
            {/* คนละเจ้าของกันทั้งคิว — ยังให้เปิดดูได้ ไม่งั้นแคชเชียร์ไม่รู้ว่ามีใบค้างอยู่
                แล้วไปกดกากบาทล้างตะกร้าทิ้งเพื่อหาทางเข้าคิว */}
            {sameOwnerQueue.length === 0 && queue.length > 0 && !boothMode && (
              <button
                onClick={() => { refreshQueue(); setShowQueue(true) }}
                className="w-full flex items-center justify-center gap-2 border border-gray-200 hover:bg-gray-50 text-gray-600 text-xs font-medium py-1.5 rounded-lg transition-colors"
              >
                <Stethoscope size={14} />
                คิวคลินิกอีก {queue.length} ใบ (คนละเจ้าของ — ต้องแยกบิล)
              </button>
            )}
          </div>
        )}
        {/* จอสอง */}
        <div className="px-3 pt-3">
          <button
            onClick={showCustomerDisplay}
            className="w-full flex items-center justify-center gap-2 border border-gray-200 hover:bg-gray-50 text-gray-600 text-xs font-medium py-1.5 rounded-lg transition-colors"
          >
            <MonitorPlay size={14} />
            โชว์จอสอง (ให้ลูกค้าดู)
          </button>
        </div>
        {/* Customer */}
        <div className="p-3 border-b border-gray-100">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <User size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="tel"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && searchCustomer()}
                placeholder="เบอร์โทรลูกค้า"
                className="w-full pl-8 pr-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <button
              onClick={searchCustomer}
              className="px-3 py-2 bg-gray-100 hover:bg-gray-200 rounded-lg text-xs font-medium text-gray-700 transition-colors"
            >
              ค้นหา
            </button>
          </div>
          {!customer && (
            <p className="mt-1.5 text-[11px] text-gray-400">
              หรือยิง QR บัตรสมาชิกจากมือถือลูกค้าได้เลย ไม่ต้องคลิกช่องนี้ก่อน
            </p>
          )}
          {customer && (
            <div className="mt-2 flex items-center justify-between bg-blue-50 rounded-lg px-3 py-2">
              <div>
                <p className="text-sm font-medium text-gray-900">
                  {customer.name}
                  {customer.hn && <span className="ml-2 text-xs font-mono text-gray-500">HN {customer.hn}</span>}
                </p>
                {pointsConfig && (
                  <p className="text-xs text-blue-600">
                    {customer.points} แต้ม
                    {pointsExpiry?.customerId === customer.id && (
                      <span className="text-gray-500">
                        {' · '}{pointsExpiry.points} แต้มใช้ได้ถึง {pointsExpiry.day}
                      </span>
                    )}
                  </p>
                )}
              </div>
              <button
                onClick={clearCustomer}
                className="text-gray-400 hover:text-gray-600"
              >
                <X size={14} />
              </button>
            </div>
          )}
          {/* ของแลกแต้ม — ตัดแต้มจากสมาชิก ของออกจากสต็อกเหมือนขาย (ล็อตใกล้หมดอายุก่อน) */}
          {pointsConfig && rewardOptions.length > 0 && !boothMode && (
            <button
              onClick={() => {
                if (!customer) {
                  toast.error('ใส่เบอร์ลูกค้าก่อน — ของแลกต้องตัดแต้มจากสมาชิก')
                  return
                }
                setShowRewards(true)
              }}
              className="mt-2 w-full flex items-center justify-center gap-2 border border-purple-200 bg-purple-50 hover:bg-purple-100 text-purple-800 text-xs font-medium py-2 rounded-lg transition-colors"
            >
              <Gift size={14} />
              แลกของด้วยแต้ม ({rewardOptions.length} รายการ)
              {customer && <span className="text-purple-500">· ใช้ได้ {pointsLeftForRewards} แต้ม</span>}
            </button>
          )}

          {!customer && showAddCustomer && (
            <div className="mt-2 bg-orange-50 rounded-lg p-2.5 space-y-2">
              <p className="text-xs text-orange-700">ไม่พบลูกค้าเบอร์ {customerPhone} — เพิ่มลูกค้าใหม่?</p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newCustomerName}
                  onChange={(e) => setNewCustomerName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addCustomer()}
                  placeholder="ชื่อลูกค้า"
                  className="flex-1 px-2.5 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  autoFocus
                />
                <button
                  onClick={addCustomer}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-medium"
                >
                  บันทึก
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Cart Items */}
        <div className="flex-1 overflow-y-auto">
          {cart.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-gray-300">
              <ShoppingCart size={40} />
              <p className="text-sm mt-2">ยังไม่มีสินค้า</p>
            </div>
          ) : (
            <div className="divide-y divide-gray-50">
              {cart.map((item, i) => (
                <div
                  key={lineKey(item)}
                  ref={lineKey(item) === lastAddedKey ? lastAddedRow : undefined}
                  className={`px-3 py-2.5 ${lineKey(item) === lastAddedKey ? 'bg-[#FDF6EE]' : ''}`}
                >
                  <div className="flex justify-between items-start gap-2">
                    <p className="text-base font-medium text-gray-900 flex-1">
                      {item.product.name}
                      {item.unit && (
                        <span className="ml-1.5 text-xs font-semibold text-blue-600 whitespace-nowrap">
                          ยก{item.unit.unit_name} ({item.unit.factor} {item.product.unit})
                        </span>
                      )}
                      {item.reward_points ? (
                        <span className="ml-1.5 text-xs font-semibold text-purple-600 whitespace-nowrap">
                          🎁 แลกแต้ม
                        </span>
                      ) : null}
                    </p>
                    <button
                      onClick={() => changeQty(i, -item.quantity)}
                      className="text-gray-300 hover:text-red-500 shrink-0"
                    >
                      <X size={14} />
                    </button>
                  </div>
                  <div className="flex items-center justify-between mt-1.5">
                    {item.reward_points ? (
                      <div className="flex items-center gap-1.5 text-sm">
                        <span className="font-semibold text-gray-900">{item.quantity}</span>
                        <span className="text-xs text-gray-400">{unitNameOf(item.product, item.unit)}</span>
                        <span className="text-xs font-medium text-purple-600">
                          · ใช้ {item.reward_points * item.quantity} แต้ม
                        </span>
                      </div>
                    ) : (
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => changeQty(i, -1)}
                        className="w-6 h-6 flex items-center justify-center border border-gray-200 rounded text-gray-600 hover:bg-gray-100"
                      >
                        <Minus size={12} />
                      </button>
                      <input
                        type="number"
                        min={1}
                        value={item.quantity}
                        onChange={(e) => setQty(i, e.target.value)}
                        className="w-14 text-center text-base font-semibold border border-gray-200 rounded py-0.5 focus:outline-none focus:ring-1 focus:ring-blue-400 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      />
                      <button
                        onClick={() => changeQty(i, 1)}
                        className="w-6 h-6 flex items-center justify-center border border-gray-200 rounded text-gray-600 hover:bg-gray-100"
                      >
                        <Plus size={12} />
                      </button>
                      <span className="text-xs text-gray-400 ml-0.5">
                        {unitNameOf(item.product, item.unit)}
                        {item.unit ? ` = ${baseQty(item)} ${item.product.unit}` : ''}
                      </span>
                    </div>
                    )}
                    <div className="text-right">
                      {item.discount > 0 && (
                        <p className="text-xs text-green-600">-฿{item.discount.toFixed(2)}</p>
                      )}
                      <p className="text-lg font-bold text-gray-900 tabular-nums">
                        ฿{item.subtotal.toFixed(2)}
                      </p>
                    </div>
                  </div>

                  {item.product.is_service && !item.reward_points && (
                    <div className="flex items-center gap-1.5 mt-1.5">
                      <span className="text-xs text-gray-500 shrink-0">ราคา</span>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={item.unit_price}
                        onChange={(e) => setUnitPrice(i, e.target.value)}
                        onFocus={(e) => e.target.select()}
                        className="w-24 text-sm font-medium border border-gray-200 rounded px-2 py-0.5 focus:outline-none focus:ring-1 focus:ring-blue-400"
                      />
                      <span className="text-xs text-gray-400">บาท/{unitNameOf(item.product, item.unit)}</span>
                    </div>
                  )}

                  {item.reward_points ? null : discountRow === lineKey(item) ? (
                    <div className="mt-2 flex items-center gap-1.5">
                      <div className="flex bg-gray-100 rounded-lg p-0.5 shrink-0">
                        {(['amount', 'percent'] as const).map((m) => (
                          <button
                            key={m}
                            onClick={() => { setDiscountMode(m); setLineDiscount(i, discountInput, m) }}
                            className={`px-2 py-1 rounded-md text-xs font-medium ${
                              discountMode === m ? 'bg-orange-500 text-white' : 'text-gray-500'
                            }`}
                          >
                            {m === 'amount' ? '฿' : '%'}
                          </button>
                        ))}
                      </div>
                      <input
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="0.01"
                        autoFocus
                        value={discountInput}
                        onChange={(e) => { setDiscountInput(e.target.value); setLineDiscount(i, e.target.value, discountMode) }}
                        placeholder="ลดเท่าไหร่"
                        className="flex-1 min-w-0 border border-gray-200 rounded-lg px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-orange-400"
                      />
                      <button
                        onClick={() => setDiscountRow(null)}
                        className="shrink-0 text-xs font-medium text-gray-500 hover:text-gray-700 px-2 py-1"
                      >
                        เสร็จ
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => {
                        setDiscountRow(lineKey(item))
                        setDiscountMode(item.discount_mode)
                        setDiscountInput(item.discount_value > 0 ? String(item.discount_value) : '')
                      }}
                      className="mt-1 text-xs text-gray-400 hover:text-orange-600"
                    >
                      {item.manual_discount > 0
                        ? item.discount_mode === 'percent'
                          ? `ลดเอง ${item.discount_value}% (฿${item.manual_discount.toFixed(2)}) — แก้`
                          : `ลดเอง ฿${item.manual_discount.toFixed(2)} — แก้`
                        : '+ ลดราคารายการนี้'}
                    </button>
                  )}

                  {/* โปรที่เข้าเงื่อนไขของบรรทัดนี้ — แคชเชียร์ตอบลูกค้าได้ว่าลดมาจากอะไร */}
                  {item.promo_name && (
                    <p className="mt-0.5 text-xs text-green-600">
                      🏷 {item.promo_name} (-฿{(item.promo_discount ?? 0).toFixed(2)})
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Summary + Checkout */}
        <div className="border-t border-gray-100 p-3 space-y-2">
          {/* จำนวนสินค้า — เดิมมีให้ดูแค่บนมือถือ จอใหญ่ที่หน้าร้านใช้จริงไม่มีให้นับทานกับของตรงหน้า */}
          <div className="flex justify-between text-sm text-gray-500">
            <span>จำนวนสินค้า</span>
            <span className="font-medium text-gray-700">
              {cart.length} รายการ · {cartCount} ชิ้น
            </span>
          </div>
          <div className="flex justify-between text-sm text-gray-500">
            <span>ราคาก่อนลด</span>
            <span>฿{subtotal.toFixed(2)}</span>
          </div>
          {totalDiscount > 0 && (
            <div className="flex justify-between text-sm text-green-600">
              <span>ส่วนลดรวม</span>
              <span>-฿{totalDiscount.toFixed(2)}</span>
            </div>
          )}
          {rewardPointsUsed > 0 && (
            <div className="flex justify-between text-sm text-purple-600">
              <span>ของแลกแต้ม</span>
              <span>-{rewardPointsUsed} แต้ม</span>
            </div>
          )}
          <div className="flex justify-between font-bold text-lg text-gray-900">
            <span>รวม</span>
            <span>฿{total.toFixed(2)}</span>
          </div>

          <button
            disabled={cart.length === 0}
            onClick={() => { setCartOpen(false); setShowPayment(true) }}
            className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold py-3 rounded-xl text-base transition-colors"
          >
            ชำระเงิน
          </button>

          {cart.length > 0 && (
            <button
              onClick={() => { setCart([]); setDiscountRow(null) }}
              className="w-full text-sm text-gray-400 hover:text-red-500 py-1 transition-colors"
            >
              ล้างตะกร้า
            </button>
          )}
        </div>
      </div>

      {/* Payment Modal */}
      {showPayment && (
        <PaymentModal
          cart={cart}
          subtotal={subtotal}
          totalDiscount={totalDiscount}
          total={total}
          customer={customer}
          pointsConfig={pointsConfig}
          rewardPoints={rewardPointsUsed}
          cashierId={cashierId}
          promptpayId={promptpayId}
          roundingMode={roundingMode}
          visitIds={activeVisitIds}
          boothTripId={boothMode && booth ? booth.id : null}
          shiftOpen={shiftOpen}
          shiftOpenedAt={shiftOpenedAt}
          onClose={() => setShowPayment(false)}
          onSuccess={(info) => {
            // ตัดสต็อกออกก็ปิดใบเหมือนกัน — ของออกจากสต็อกไปแล้ว ไม่ต้องค้างในคิวให้เก็บเงินอีก
            if (activeVisitIds.length > 0) setPaidVisitIds((ids) => [...ids, ...activeVisitIds])
            clearSavedCart()
            setCart([])
            setDiscountRow(null)
            setCustomer(null)
            setCustomerPhone('')
            setShowAddCustomer(false)
            setShowPayment(false)
            setActiveVisits([])
            toast.success(info?.writeoff ? 'ตัดสต็อกออกแล้ว' : 'บันทึกการขายแล้ว')
            // สต็อกที่เพิ่งถูกตัดอยู่ฝั่ง server — ต้อง refresh ไม่งั้นหน้าขายยังโชว์ยอดเดิม
            router.refresh()
            refreshQueue()
          }}
        />
      )}

      {/* คิวเก็บเงินจากคลินิก */}
      {showQueue && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => setShowQueue(false)}>
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
                <Stethoscope size={18} className="text-gray-400" /> รอเก็บเงินจากคลินิก
              </h2>
              <button onClick={() => setShowQueue(false)} className="p-1.5 text-gray-400 hover:text-gray-600">
                <X size={18} />
              </button>
            </div>

            <div className="max-h-96 overflow-y-auto divide-y divide-gray-50">
              {queue.map((v) => {
                const visitTotal = v.items.reduce((sum, i) => sum + i.unit_price * i.quantity, 0)
                const otherOwner = activeVisits.length > 0
                  && (v.customer?.id ?? null) !== (activeVisits[0].customer?.id ?? null)
                return (
                  <button
                    key={v.id}
                    onClick={() => loadVisit(v)}
                    disabled={otherOwner}
                    title={otherOwner ? 'คนละเจ้าของกับบิลที่กำลังเก็บเงินอยู่' : undefined}
                    className="w-full text-left px-2 py-3 hover:bg-gray-50 disabled:opacity-40 disabled:hover:bg-transparent disabled:cursor-not-allowed"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-900">
                          {v.pet_name || 'ไม่ระบุสัตว์'}
                          <span className="ml-2 text-xs text-gray-400">{v.customer?.name ?? 'ไม่มีเจ้าของในระบบ'}</span>
                        </p>
                        <p className="text-xs text-gray-400 font-mono">{v.visit_number} · {v.items.length} รายการ</p>
                        {otherOwner && (
                          <p className="text-[11px] text-red-500">คนละเจ้าของกับบิลที่เปิดอยู่ — เก็บเงินบิลนี้ให้จบก่อน</p>
                        )}
                      </div>
                      <p className="text-sm font-semibold text-gray-900 shrink-0">
                        ฿{visitTotal.toLocaleString('th-TH', { minimumFractionDigits: 2 })}
                      </p>
                    </div>
                  </button>
                )
              })}
              {queue.length === 0 && (
                <p className="py-8 text-center text-sm text-gray-400">ไม่มีรายการรอเก็บเงิน</p>
              )}
            </div>
          </div>
        </div>
      )}

      {showReturn && (
        <ReturnModal
          currentUserId={cashierId}
          onClose={() => setShowReturn(false)}
          // ของคืนเข้าสต็อก/ของใหม่ถูกตัดออกแล้ว — ดึงหน้าใหม่ให้ยอดสต็อกบนการ์ดสินค้าตรง
          onDone={() => router.refresh()}
        />
      )}

      {showOpenShift && (
        <OpenShiftModal
          userId={cashierId}
          userName={cashierName}
          onClose={() => setShowOpenShift(false)}
          onOpened={() => { setShowOpenShift(false); router.refresh() }}
        />
      )}

      {showScanner && (
        <BarcodeScanner
          onDetect={handleScannedCode}
          onClose={() => setShowScanner(false)}
          hint="จ่อบาร์โค้ดให้อยู่ในกรอบ — ยิงต่อกันได้เรื่อยๆ · ยิงเกินก็แก้จำนวนที่รายการข้างล่างได้เลย"
          panel={
            <ScanList
              rows={scanRows}
              empty="ยังไม่ได้ยิงอะไร — ที่ยิงเข้าตะกร้าจะมาโชว์ที่นี่ แก้จำนวนได้เลย"
              onSetQty={setScanQty}
              onRemove={removeScanLine}
              activeKey={lastAddedKey}
            />
          }
        />
      )}
    </div>
  )
}
