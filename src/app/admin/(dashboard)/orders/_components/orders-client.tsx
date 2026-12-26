'use client'

import { useState, useMemo, useEffect, useCallback, Fragment } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  Search,
  ChevronDown,
  ChevronUp,
  Package,
  CheckCircle2,
  Copy,
  Download,
  Printer,
  X,
  Calendar,
  Tag,
  Filter,
  Phone,
  MapPin,
  Bell,
  RefreshCw,
} from 'lucide-react'

type Order = any

const STATUS_OPTIONS = [
  { value: 'pending', label: 'Pending' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'preparing', label: 'Preparing' },
  { value: 'shipped', label: 'Shipped' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
]

function getStatusBadgeClasses(status: string) {
  switch (status) {
    case 'delivered':
      return 'bg-emerald-100 text-emerald-900 ring-emerald-700/25'
    case 'cancelled':
      return 'bg-rose-100 text-rose-900 ring-rose-700/25'
    case 'pending':
      return 'bg-amber-100 text-amber-900 ring-amber-700/30'
    case 'confirmed':
      return 'bg-sky-100 text-sky-900 ring-sky-700/25'
    case 'preparing':
      return 'bg-indigo-100 text-indigo-900 ring-indigo-700/25'
    case 'shipped':
      return 'bg-purple-100 text-purple-900 ring-purple-700/25'
    default:
      return 'bg-slate-100 text-slate-900 ring-slate-600/25'
  }
}

function escapeCsvCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value)
  // Protect against spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`
  }
  return `"${str.replace(/"/g, '""')}"`
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function getOfferLabel(order: Order): string {
  return String(order.offer_name_snapshot || order.offers?.name || 'Unknown Offer')
}

function toLocalDateInputValue(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function formatDateTime(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return { date: '', time: '', full: value }
  return {
    date: date.toLocaleDateString('en-GB'),
    time: date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
    full: date.toLocaleString('en-GB'),
  }
}

export function OrdersClient({ initialOrders }: { initialOrders: Order[] }) {
  const [orders, setOrders] = useState<Order[]>(initialOrders)
  const [searchTerm, setSearchTerm] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [offerFilter, setOfferFilter] = useState('all')
  const [datePreset, setDatePreset] = useState('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [updating, setUpdating] = useState<string | null>(null)
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [unreadIds, setUnreadIds] = useState<Set<string>>(new Set())
  const [pendingNewCount, setPendingNewCount] = useState(0)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [refreshNotice, setRefreshNotice] = useState<string | null>(null)
  const [filtersOpenMobile, setFiltersOpenMobile] = useState(false)

  const supabase = useMemo(() => createClient(), [])

  // Load persisted unread IDs from localStorage on mount
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('tm_orders_unread_ids')
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed)) {
          setUnreadIds(new Set(parsed.filter((id) => typeof id === 'string')))
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, [])

  const persistUnreadIds = useCallback((next: Set<string>) => {
    try {
      window.localStorage.setItem('tm_orders_unread_ids', JSON.stringify(Array.from(next)))
    } catch {
      // Ignore storage errors
    }
  }, [])

  const markOrderAsRead = useCallback(
    (orderId: string) => {
      setUnreadIds((prev) => {
        if (!prev.has(orderId)) return prev
        const next = new Set(prev)
        next.delete(orderId)
        persistUnreadIds(next)
        return next
      })
    },
    [persistUnreadIds]
  )

  const markAllAsRead = useCallback(() => {
    setUnreadIds(new Set())
    persistUnreadIds(new Set())
  }, [persistUnreadIds])

  // Check Supabase for new orders not yet loaded in the table (lightweight ID-only check)
  const checkForNewOrders = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('id')
        .order('created_at', { ascending: false })
        .limit(100)

      if (error || !data) return
      const existingIds = new Set(orders.map((o) => o.id))
      const newCount = data.filter((row: any) => !existingIds.has(row.id)).length
      setPendingNewCount(newCount)
    } catch {
      // Ignore transient network errors
    }
  }, [supabase, orders])

  // Gently check for new orders every 30s while the admin tab is open
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        checkForNewOrders()
      }
    }, 30000)
    // Run one initial check shortly after mount
    const timeout = window.setTimeout(() => {
      checkForNewOrders()
    }, 5000)
    return () => {
      window.clearInterval(interval)
      window.clearTimeout(timeout)
    }
  }, [checkForNewOrders])

  // Load new orders from Supabase and highlight newly arrived ones with a shadow/badge
  async function handleRefreshOrders() {
    if (isRefreshing) return
    setIsRefreshing(true)
    setRefreshNotice(null)

    try {
      const { data, error } = await supabase
        .from('orders')
        .select(`
          *,
          wilayas ( name ),
          offers ( id, name, short_description, full_description, price, old_price, quantity_included, gifts )
        `)
        .order('created_at', { ascending: false })

      if (!error && data) {
        const existingIds = new Set(orders.map((o) => o.id))
        const newlyAddedIds = data
          .filter((row: any) => !existingIds.has(row.id))
          .map((row: any) => row.id as string)

        setOrders(data)
        setPendingNewCount(0)

        if (newlyAddedIds.length > 0) {
          setUnreadIds((prev) => {
            const next = new Set(prev)
            for (const id of newlyAddedIds) next.add(id)
            persistUnreadIds(next)
            return next
          })
          setRefreshNotice(
            `Loaded ${newlyAddedIds.length} new ${newlyAddedIds.length === 1 ? 'order' : 'orders'}! Click any highlighted order to mark it as read.`
          )
        } else {
          setRefreshNotice("You're up to date — no new orders yet.")
        }

        window.setTimeout(() => setRefreshNotice(null), 5000)
      }
    } finally {
      setIsRefreshing(false)
    }
  }

  // Unique offer names derived from loaded orders
  const offerOptions = useMemo(() => {
    const names = new Set<string>()
    for (const order of orders) {
      names.add(getOfferLabel(order))
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b))
  }, [orders])

  function applyDatePreset(preset: string) {
    setDatePreset(preset)
    const today = new Date()
    today.setHours(0, 0, 0, 0)

    if (preset === 'all') {
      setDateFrom('')
      setDateTo('')
      return
    }
    if (preset === 'today') {
      const val = toLocalDateInputValue(today)
      setDateFrom(val)
      setDateTo(val)
      return
    }
    if (preset === 'yesterday') {
      const y = new Date(today)
      y.setDate(y.getDate() - 1)
      const val = toLocalDateInputValue(y)
      setDateFrom(val)
      setDateTo(val)
      return
    }
    if (preset === 'last7') {
      const start = new Date(today)
      start.setDate(start.getDate() - 6)
      setDateFrom(toLocalDateInputValue(start))
      setDateTo(toLocalDateInputValue(today))
      return
    }
    if (preset === 'last30') {
      const start = new Date(today)
      start.setDate(start.getDate() - 29)
      setDateFrom(toLocalDateInputValue(start))
      setDateTo(toLocalDateInputValue(today))
      return
    }
    if (preset === 'thisMonth') {
      const start = new Date(today.getFullYear(), today.getMonth(), 1)
      setDateFrom(toLocalDateInputValue(start))
      setDateTo(toLocalDateInputValue(today))
    }
  }

  function clearFilters() {
    setSearchTerm('')
    setStatusFilter('all')
    setOfferFilter('all')
    setDatePreset('all')
    setDateFrom('')
    setDateTo('')
  }

  const hasActiveFilters =
    searchTerm.trim() !== '' ||
    statusFilter !== 'all' ||
    offerFilter !== 'all' ||
    dateFrom !== '' ||
    dateTo !== ''

  const filteredOrders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    const fromTime = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null
    const toTime = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null

    return orders.filter((order) => {
      const customerName = String(order.customer_name || '').toLowerCase()
      const phone = String(order.phone || '').toLowerCase()
      const id = String(order.id || '').toLowerCase()
      const wilaya = String(order.wilaya_name_snapshot || '').toLowerCase()
      const offerName = getOfferLabel(order)

      const matchesSearch =
        !q ||
        customerName.includes(q) ||
        phone.includes(q) ||
        id.includes(q) ||
        wilaya.includes(q) ||
        offerName.toLowerCase().includes(q)

      const matchesStatus = statusFilter === 'all' || order.status === statusFilter
      const matchesOffer = offerFilter === 'all' || offerName === offerFilter

      let matchesDate = true
      if (fromTime !== null || toTime !== null) {
        const orderTime = new Date(order.created_at).getTime()
        if (Number.isNaN(orderTime)) {
          matchesDate = false
        } else {
          if (fromTime !== null && orderTime < fromTime) matchesDate = false
          if (toTime !== null && orderTime > toTime) matchesDate = false
        }
      }

      return matchesSearch && matchesStatus && matchesOffer && matchesDate
    })
  }, [orders, searchTerm, statusFilter, offerFilter, dateFrom, dateTo])

  const totalFilteredRevenue = useMemo(() => {
    return filteredOrders.reduce((sum, o) => sum + (Number(o.total_price) || 0), 0)
  }, [filteredOrders])

  // Orders targeted for export: selected (within filtered) or all filtered
  const selectedInFiltered = useMemo(
    () => filteredOrders.filter((o) => selectedIds.has(o.id)),
    [filteredOrders, selectedIds]
  )

  const exportOrders = selectedInFiltered.length > 0 ? selectedInFiltered : filteredOrders
  const allFilteredSelected =
    filteredOrders.length > 0 && selectedInFiltered.length === filteredOrders.length

  function toggleSelectAll() {
    if (allFilteredSelected) {
      const next = new Set(selectedIds)
      for (const o of filteredOrders) next.delete(o.id)
      setSelectedIds(next)
    } else {
      const next = new Set(selectedIds)
      for (const o of filteredOrders) next.add(o.id)
      setSelectedIds(next)
    }
  }

  function toggleSelectOne(orderId: string) {
    const next = new Set(selectedIds)
    if (next.has(orderId)) next.delete(orderId)
    else next.add(orderId)
    setSelectedIds(next)
  }

  async function updateStatus(orderId: string, newStatus: string) {
    setUpdating(orderId)
    const { error } = await supabase
      .from('orders')
      .update({ status: newStatus })
      .eq('id', orderId)

    if (!error) {
      setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status: newStatus } : o)))
    }
    setUpdating(null)
  }

  async function updateNotes(orderId: string, notes: string) {
    setUpdating(orderId)
    const { error } = await supabase
      .from('orders')
      .update({ admin_notes: notes })
      .eq('id', orderId)

    if (!error) {
      setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, admin_notes: notes } : o)))
    }
    setUpdating(null)
  }

  function copyOrderDetails(order: Order) {
    const text = `Order Code: ${String(order.id).split('-')[0]}
Name: ${order.customer_name}
Phone: ${order.phone}
City: ${order.wilaya_name_snapshot}
Delivery: ${order.delivery_method === 'home' ? 'Home' : 'Office (Stop Desk)'}
Offer: ${getOfferLabel(order)}
Quantity: ${order.quantity}
Delivery Price: ${order.delivery_price} ألف
Total Order: ${order.total_price} ألف`
    navigator.clipboard.writeText(text)
    setCopiedId(order.id)
    setTimeout(() => setCopiedId((prev) => (prev === order.id ? null : prev)), 2000)
  }

  function handleExportCsv() {
    if (exportOrders.length === 0) return

    const headers = [
      'Order ID',
      'Date',
      'Time',
      'Customer Name',
      'Phone',
      'Wilaya',
      'Address',
      'Delivery Method',
      'Offer',
      'Quantity',
      'Offer Subtotal (ألف)',
      'Delivery Fee (ألف)',
      'Total Price (ألف)',
      'Total Price (DZD)',
      'Status',
      'Admin Notes',
    ]

    const rows = exportOrders.map((order) => {
      const dt = formatDateTime(order.created_at)
      const total = Number(order.total_price) || 0
      const delivery = Number(order.delivery_price) || 0
      const subtotal = Number((total - delivery).toFixed(2))
      const totalDzd = Number((total * 10).toFixed(2))

      return [
        String(order.id).split('-')[0],
        dt.date,
        dt.time,
        order.customer_name || '',
        order.phone || '',
        order.wilaya_name_snapshot || '',
        order.address || '',
        order.delivery_method === 'home' ? 'Home' : 'Office (Stop Desk)',
        getOfferLabel(order),
        order.quantity ?? 1,
        subtotal,
        delivery,
        total,
        totalDzd,
        order.status || '',
        order.admin_notes || '',
      ].map(escapeCsvCell).join(',')
    })

    // UTF-8 BOM so Microsoft Excel renders Arabic text cleanly
    const csvContent = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    const stamp = toLocalDateInputValue(new Date())
    link.href = url
    link.download = `orders-${stamp}-${exportOrders.length}.csv`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  function handlePrintTable() {
    if (exportOrders.length === 0) return

    const totalSum = exportOrders.reduce((s, o) => s + (Number(o.total_price) || 0), 0)
    const totalSumDzd = Number((totalSum * 10).toFixed(2))
    const printDate = new Date().toLocaleString('en-GB')

    const rowsHtml = exportOrders
      .map((order, idx) => {
        const dt = formatDateTime(order.created_at)
        const total = Number(order.total_price) || 0
        const delivery = Number(order.delivery_price) || 0
        return `
          <tr>
            <td>${idx + 1}</td>
            <td>${escapeHtml(String(order.id).split('-')[0])}</td>
            <td>${escapeHtml(dt.date)}<br><small>${escapeHtml(dt.time)}</small></td>
            <td>${escapeHtml(order.customer_name)}</td>
            <td dir="ltr">${escapeHtml(order.phone)}</td>
            <td>${escapeHtml(order.wilaya_name_snapshot)}<br><small>${order.delivery_method === 'home' ? 'Home' : 'Office'}</small></td>
            <td>${escapeHtml(getOfferLabel(order))} (x${escapeHtml(order.quantity ?? 1)})</td>
            <td>${escapeHtml(delivery)} ألف</td>
            <td><strong>${escapeHtml(total)} ألف</strong></td>
            <td>${escapeHtml(order.status)}</td>
            <td>${escapeHtml(order.admin_notes || '')}</td>
          </tr>`
      })
      .join('')

    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Orders Export (${exportOrders.length})</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: Arial, Tahoma, sans-serif; color: #0f172a; margin: 20px; background: #fff; }
    h1 { font-size: 20px; margin: 0 0 6px; }
    .meta { color: #475569; font-size: 12px; margin-bottom: 14px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #0f172a; color: #fff; font-weight: 700; }
    tr:nth-child(even) td { background: #f8fafc; }
    small { color: #475569; }
    .summary { margin-top: 12px; font-size: 13px; font-weight: 700; text-align: right; }
    @media print {
      body { margin: 8px; }
      @page { size: landscape; margin: 10mm; }
    }
  </style>
</head>
<body>
  <h1>TopMarkah — Orders Table (${exportOrders.length} orders)</h1>
  <div class="meta">Exported: ${escapeHtml(printDate)}${dateFrom || dateTo ? ` | Date range: ${escapeHtml(dateFrom || 'Any')} to ${escapeHtml(dateTo || 'Any')}` : ''}${offerFilter !== 'all' ? ` | Offer: ${escapeHtml(offerFilter)}` : ''}${statusFilter !== 'all' ? ` | Status: ${escapeHtml(statusFilter)}` : ''}</div>
  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>ID</th>
        <th>Date</th>
        <th>Customer</th>
        <th>Phone</th>
        <th>Wilaya</th>
        <th>Offer</th>
        <th>Delivery</th>
        <th>Total</th>
        <th>Status</th>
        <th>Notes</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <div class="summary">Total Orders: ${exportOrders.length} &nbsp;|&nbsp; Total Amount: ${totalSum.toFixed(2).replace(/\.00$/, '')} ألف (${totalSumDzd} DZD)</div>
  <script>window.onload = function(){ window.print(); };</script>
</body>
</html>`

    const printWindow = window.open('', '_blank', 'width=1200,height=800')
    if (printWindow) {
      printWindow.document.open()
      printWindow.document.write(html)
      printWindow.document.close()
    }
  }

  function renderExpandedDetails(order: Order) {
    const subtotal = Number(((Number(order.total_price) || 0) - (Number(order.delivery_price) || 0)).toFixed(2))
    return (
      <div className="space-y-4 sm:space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
          <h4 className="font-bold text-slate-900 flex items-center gap-2 text-sm sm:text-base">
            <Package className="w-4 h-4 sm:w-5 sm:h-5 text-blue-600" />
            Order Details
          </h4>
          <button
            type="button"
            onClick={() => copyOrderDetails(order)}
            className="text-xs flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg transition-colors font-semibold active:scale-95"
          >
            <Copy className="w-3.5 h-3.5" />
            {copiedId === order.id ? 'Copied!' : 'Copy Details'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Customer Info Card */}
          <div className="bg-white rounded-xl p-4 sm:p-5 border border-slate-200 shadow-sm">
            <h5 className="text-sm font-bold text-slate-900 mb-3">Customer Information</h5>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-slate-600 shrink-0">Name:</span>
                <span className="font-semibold text-slate-900 text-right">{order.customer_name}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-600 shrink-0">Phone:</span>
                <a
                  href={`tel:${order.phone}`}
                  className="font-semibold text-blue-700 hover:underline"
                  dir="ltr"
                >
                  {order.phone}
                </a>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-600 shrink-0">Wilaya:</span>
                <span className="font-semibold text-slate-900 text-right">{order.wilaya_name_snapshot}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-600 shrink-0">Address:</span>
                <span className="font-medium text-slate-900 text-right">{order.address || 'N/A'}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-600 shrink-0">Delivery:</span>
                <span className="font-semibold text-slate-900 text-right">
                  {order.delivery_method === 'home' ? 'Home Delivery' : 'Stop Desk (Office)'}
                </span>
              </div>
            </div>
          </div>

          {/* Offer Snapshot Card */}
          {order.offers ? (
            <div className="bg-blue-50 rounded-xl p-4 sm:p-5 border border-blue-200 shadow-sm">
              <h5 className="text-sm font-bold text-blue-950 mb-3">Selected Offer Details</h5>

              <div className="mb-2">
                <span className="font-bold text-slate-900 text-base sm:text-lg leading-tight">
                  {order.offers.name}
                </span>
              </div>
              {order.offers.short_description && (
                <p className="text-slate-700 text-sm whitespace-pre-line mb-3">
                  {order.offers.short_description}
                </p>
              )}

              <ul className="space-y-2 text-sm">
                <li className="flex items-center text-slate-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 mr-2 shrink-0" />
                  <span>
                    Included Quantity: <span className="font-bold">{order.offers.quantity_included}</span>{' '}
                    (Ordered x{order.quantity})
                  </span>
                </li>
                {order.offers.gifts && (
                  <li className="flex items-center text-slate-800">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 mr-2 shrink-0" />
                    <span>Gifts: {order.offers.gifts}</span>
                  </li>
                )}
                {order.offers.full_description && (
                  <li className="flex items-start text-slate-800 mt-1">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 mr-2 shrink-0 mt-0.5" />
                    <span className="whitespace-pre-line text-xs">{order.offers.full_description}</span>
                  </li>
                )}
              </ul>

              <div className="mt-4 pt-3 border-t border-blue-200 flex items-baseline gap-2">
                <span className="text-xl font-bold text-blue-800">{order.offers.price} ألف</span>
                {order.offers.old_price > 0 && (
                  <span className="text-sm text-slate-600 line-through">{order.offers.old_price} ألف</span>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-xl p-4 sm:p-5 border border-slate-200 shadow-sm flex items-center justify-center text-slate-600 text-sm italic">
              Offer details unavailable (Offer may have been deleted)
            </div>
          )}
        </div>

        {/* Payment Summary */}
        <div className="bg-slate-900 text-white rounded-xl p-4 sm:p-5 shadow-sm">
          <h5 className="text-sm font-bold text-slate-100 mb-3 border-b border-slate-700 pb-2">
            Payment Summary
          </h5>
          <div className="space-y-1.5 text-sm sm:max-w-sm sm:ml-auto">
            <div className="flex justify-between items-center text-slate-200">
              <span>Offer Price ({order.quantity}x):</span>
              <span className="font-semibold text-white">{subtotal} ألف</span>
            </div>
            <div className="flex justify-between items-center text-slate-200">
              <span>Delivery Fee:</span>
              <span className="font-semibold text-white">{order.delivery_price} ألف</span>
            </div>
            <div className="flex justify-between items-center font-bold text-emerald-300 text-base pt-2 mt-2 border-t border-slate-700">
              <span>Total:</span>
              <span>{order.total_price} ألف</span>
            </div>
          </div>
        </div>

        {/* Admin Notes */}
        <div className="bg-white rounded-xl p-4 sm:p-5 border border-slate-200 shadow-sm">
          <h5 className="text-sm font-bold text-slate-900 mb-2">Admin Notes</h5>
          <textarea
            className="w-full h-24 p-3 border border-slate-300 rounded-lg text-sm bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            placeholder="Add internal notes about this order..."
            defaultValue={order.admin_notes || ''}
            onBlur={(e) => updateNotes(order.id, e.target.value)}
          />
          <p className="text-xs text-slate-600 mt-1.5">
            Notes save automatically when you click outside the box.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4 text-slate-900">
      {/* ── NEW ORDERS NOTIFICATION & REFRESH BAR ── */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-white border border-slate-200 rounded-xl px-3 py-2.5 sm:px-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
          <button
            type="button"
            onClick={handleRefreshOrders}
            disabled={isRefreshing}
            className={`relative inline-flex items-center gap-2 h-10 px-4 rounded-xl font-bold text-sm transition-all shadow-sm active:scale-95 ${
              pendingNewCount > 0
                ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-500/35 shadow-md ring-2 ring-blue-300/60'
                : 'bg-slate-900 hover:bg-slate-800 text-white'
            } disabled:opacity-75`}
          >
            <span className="relative flex items-center">
              <Bell className={`w-4 h-4 ${pendingNewCount > 0 ? 'animate-bounce' : ''}`} />
            </span>
            <span>
              {isRefreshing
                ? 'Refreshing...'
                : pendingNewCount > 0
                ? `Load ${pendingNewCount} New ${pendingNewCount === 1 ? 'Order' : 'Orders'}`
                : 'Refresh Orders'}
            </span>
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            {pendingNewCount > 0 && (
              <span className="absolute -top-2 -right-2 min-w-[22px] h-[22px] px-1.5 rounded-full bg-rose-600 text-white text-[11px] font-black flex items-center justify-center shadow-md ring-2 ring-white">
                {pendingNewCount > 99 ? '99+' : pendingNewCount}
              </span>
            )}
          </button>

          {unreadIds.size > 0 && (
            <div className="inline-flex items-center gap-2 bg-blue-50 border border-blue-200 text-blue-900 px-3 py-1.5 rounded-lg text-xs font-bold">
              <span className="inline-block w-2 h-2 rounded-full bg-blue-600 animate-pulse" />
              <span>{unreadIds.size} unread</span>
              <button
                type="button"
                onClick={markAllAsRead}
                className="underline hover:text-blue-700 font-semibold ml-1"
              >
                Mark all read
              </button>
            </div>
          )}
        </div>

        {refreshNotice && (
          <div className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg">
            {refreshNotice}
          </div>
        )}
      </div>

      {/* ── FILTERS BAR (Collapsible dropdown on phones, always open on desktop) ── */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 sm:p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          {/* Mobile dropdown toggle */}
          <button
            type="button"
            onClick={() => setFiltersOpenMobile((prev) => !prev)}
            className="md:hidden flex-1 flex items-center justify-between gap-2 text-sm font-bold text-slate-900 py-0.5"
            aria-expanded={filtersOpenMobile}
          >
            <span className="flex items-center gap-2">
              <Filter className="w-4 h-4 text-blue-700" />
              <span>Filters & Export</span>
              {hasActiveFilters && (
                <span className="text-[10px] font-bold bg-blue-600 text-white px-2 py-0.5 rounded-full">
                  Active
                </span>
              )}
            </span>
            {filtersOpenMobile ? (
              <ChevronUp className="w-4 h-4 text-slate-600" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-600" />
            )}
          </button>

          {/* Desktop static heading */}
          <div className="hidden md:flex items-center gap-2 text-sm font-bold text-slate-900">
            <Filter className="w-4 h-4 text-blue-700" />
            <span>Filters & Export</span>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:text-rose-900 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2.5 py-1 rounded-lg transition-colors shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
        </div>

        <div className={`${filtersOpenMobile ? 'block' : 'hidden'} md:block space-y-3`}>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Search */}
          <div className="relative">
            <label htmlFor="orders-search" className="block text-xs font-semibold text-slate-700 mb-1">
              Search
            </label>
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-500" />
              <input
                id="orders-search"
                type="text"
                placeholder="Name, phone, wilaya, ID..."
                className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>

          {/* Status */}
          <div>
            <label htmlFor="orders-status" className="block text-xs font-semibold text-slate-700 mb-1">
              Status
            </label>
            <select
              id="orders-status"
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All Statuses</option>
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Offer */}
          <div>
            <label htmlFor="orders-offer" className="flex items-center gap-1 text-xs font-semibold text-slate-700 mb-1">
              <Tag className="w-3.5 h-3.5 text-slate-500" />
              Offer
            </label>
            <select
              id="orders-offer"
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              value={offerFilter}
              onChange={(e) => setOfferFilter(e.target.value)}
            >
              <option value="all">All Offers</option>
              {offerOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          {/* Date Preset */}
          <div>
            <label htmlFor="orders-date-preset" className="flex items-center gap-1 text-xs font-semibold text-slate-700 mb-1">
              <Calendar className="w-3.5 h-3.5 text-slate-500" />
              Date Range
            </label>
            <select
              id="orders-date-preset"
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              value={datePreset}
              onChange={(e) => applyDatePreset(e.target.value)}
            >
              <option value="all">All Dates</option>
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="last7">Last 7 Days</option>
              <option value="last30">Last 30 Days</option>
              <option value="thisMonth">This Month</option>
              <option value="custom">Custom Range</option>
            </select>
          </div>
        </div>

        {/* Custom From / To date inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 lg:max-w-md">
          <div>
            <label htmlFor="orders-date-from" className="block text-xs font-semibold text-slate-700 mb-1">
              From Date
            </label>
            <input
              id="orders-date-from"
              type="date"
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value)
                setDatePreset('custom')
              }}
            />
          </div>
          <div>
            <label htmlFor="orders-date-to" className="block text-xs font-semibold text-slate-700 mb-1">
              To Date
            </label>
            <input
              id="orders-date-to"
              type="date"
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value)
                setDatePreset('custom')
              }}
            />
          </div>
        </div>

        {/* Summary & Bulk Export Buttons */}
        <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-slate-700">
            <span>
              Showing <strong className="text-slate-900">{filteredOrders.length}</strong> of{' '}
              <strong className="text-slate-900">{orders.length}</strong> orders
            </span>
            <span>
              Total:{' '}
              <strong className="text-emerald-800">
                {totalFilteredRevenue.toFixed(2).replace(/\.00$/, '')} ألف
              </strong>
            </span>
            {selectedInFiltered.length > 0 && (
              <span className="inline-flex items-center gap-1.5 bg-blue-100 text-blue-900 font-semibold px-2 py-0.5 rounded-full text-xs">
                {selectedInFiltered.length} selected
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="hover:text-blue-700"
                  aria-label="Clear selection"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={exportOrders.length === 0}
              className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 disabled:text-slate-600 text-white text-sm font-semibold shadow-sm transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>
                {selectedInFiltered.length > 0
                  ? `Export Selected (${selectedInFiltered.length}) CSV`
                  : `Export Excel/CSV (${exportOrders.length})`}
              </span>
            </button>
            <button
              type="button"
              onClick={handlePrintTable}
              disabled={exportOrders.length === 0}
              className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-600 text-white text-sm font-semibold shadow-sm transition-colors"
            >
              <Printer className="w-4 h-4" />
              <span>Print / PDF Table ({exportOrders.length})</span>
            </button>
          </div>
        </div>
        </div>
      </div>

      {/* ── MOBILE CARDS VIEW (< md) ── */}
      <div className="md:hidden space-y-3">
        {filteredOrders.length > 0 && (
          <label className="flex items-center gap-2.5 px-3 py-2 bg-slate-100 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 cursor-pointer select-none">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-slate-400 text-blue-700 focus:ring-blue-600"
              checked={allFilteredSelected}
              onChange={toggleSelectAll}
            />
            <span>Select all shown orders ({filteredOrders.length})</span>
          </label>
        )}

        {filteredOrders.length > 0 ? (
          filteredOrders.map((order) => {
            const dt = formatDateTime(order.created_at)
            const isExpanded = expandedOrder === order.id
            const isSelected = selectedIds.has(order.id)
            const isUnread = unreadIds.has(order.id)

            return (
              <div
                key={order.id}
                onClick={() => {
                  if (isUnread) markOrderAsRead(order.id)
                }}
                className={`rounded-xl border transition-all duration-300 overflow-hidden ${
                  isUnread
                    ? 'border-blue-500 bg-blue-50/70 ring-2 ring-blue-400/40 shadow-[0_8px_22px_rgba(37,99,235,0.22)] cursor-pointer'
                    : isSelected
                    ? 'border-blue-500 bg-white ring-1 ring-blue-500/40 shadow-sm'
                    : 'border-slate-200 bg-white shadow-sm'
                }`}
              >
                <div className="p-3.5 space-y-3">
                  {/* Top Row: Checkbox + ID/Date + Status */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 rounded border-slate-400 text-blue-700 focus:ring-blue-600 shrink-0"
                        checked={isSelected}
                        onChange={() => {
                          if (isUnread) markOrderAsRead(order.id)
                          toggleSelectOne(order.id)
                        }}
                        aria-label={`Select order ${order.id}`}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-bold text-slate-900 text-sm font-mono">
                          <span>#{String(order.id).split('-')[0]}</span>
                          {isUnread && (
                            <span className="font-sans text-[10px] font-black uppercase tracking-wide bg-blue-600 text-white px-1.5 py-0.5 rounded-full shadow-sm">
                              NEW
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-600">
                          {dt.date} • {dt.time}
                        </div>
                      </div>
                    </div>

                    <select
                      className={`text-xs font-bold rounded-full px-2.5 py-1.5 border-0 ring-1 ring-inset shrink-0 focus:outline-none focus:ring-2 focus:ring-blue-600 ${getStatusBadgeClasses(order.status)}`}
                      value={order.status}
                      disabled={updating === order.id}
                      onChange={(e) => {
                        if (isUnread) markOrderAsRead(order.id)
                        updateStatus(order.id, e.target.value)
                      }}
                    >
                      {STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value} className="bg-white text-slate-900">
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Customer & Offer Info */}
                  <div className="space-y-1.5 text-sm">
                    <div className="font-bold text-slate-900">{order.customer_name}</div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700">
                      <a
                        href={`tel:${order.phone}`}
                        className="inline-flex items-center gap-1 font-semibold text-blue-700"
                        dir="ltr"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        {order.phone}
                      </a>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-slate-500" />
                        {order.wilaya_name_snapshot} ({order.delivery_method === 'home' ? 'Home' : 'Office'})
                      </span>
                    </div>
                  </div>

                  {/* Offer & Price Row */}
                  <div className="flex items-end justify-between gap-3 pt-2.5 border-t border-slate-100">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-800 truncate">
                        {getOfferLabel(order)}
                      </div>
                      <div className="text-xs text-slate-600">
                        Qty: {order.quantity} • Del: {order.delivery_price} ألف
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-base font-extrabold text-slate-900">
                        {order.total_price} ألف
                      </div>
                    </div>
                  </div>

                  {/* Expand Toggle */}
                  <button
                    type="button"
                    onClick={() => setExpandedOrder(isExpanded ? null : order.id)}
                    className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-bold transition-colors"
                  >
                    {isExpanded ? (
                      <>
                        <ChevronUp className="w-4 h-4" />
                        Hide Details
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-4 h-4" />
                        View Details & Notes
                      </>
                    )}
                  </button>
                </div>

                {isExpanded && (
                  <div className="px-3.5 pb-4 pt-3 bg-slate-50 border-t border-slate-200">
                    {renderExpandedDetails(order)}
                  </div>
                )}
              </div>
            )
          })
        ) : (
          <div className="py-10 text-center text-slate-700 bg-slate-50 rounded-xl border border-slate-200 text-sm font-medium">
            No orders match your filters.
          </div>
        )}
      </div>

      {/* ── DESKTOP TABLE VIEW (>= md) ── */}
      <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-sm text-left text-slate-900">
          <thead className="text-xs font-bold text-slate-800 uppercase bg-slate-100 border-b border-slate-200">
            <tr>
              <th className="px-3 py-3 w-10">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-slate-400 text-blue-700 focus:ring-blue-600 cursor-pointer"
                  checked={allFilteredSelected}
                  onChange={toggleSelectAll}
                  aria-label="Select all filtered orders"
                />
              </th>
              <th className="px-2 py-3 w-10"></th>
              <th className="px-4 py-3">Order ID / Date</th>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3">Offer</th>
              <th className="px-4 py-3">Total</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 bg-white">
            {filteredOrders.length > 0 ? (
              filteredOrders.map((order) => {
                const dt = formatDateTime(order.created_at)
                const isExpanded = expandedOrder === order.id
                const isSelected = selectedIds.has(order.id)
                const isUnread = unreadIds.has(order.id)

                return (
                  <Fragment key={order.id}>
                    <tr
                      onClick={() => {
                        if (isUnread) markOrderAsRead(order.id)
                      }}
                      className={`transition-all duration-300 ${
                        isUnread
                          ? 'bg-blue-50/95 shadow-[inset_4px_0_0_0_#2563eb,0_4px_14px_rgba(37,99,235,0.18)] relative z-10 cursor-pointer'
                          : isExpanded
                          ? 'bg-blue-50/70'
                          : isSelected
                          ? 'bg-blue-50/40'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded border-slate-400 text-blue-700 focus:ring-blue-600 cursor-pointer"
                          checked={isSelected}
                          onChange={() => {
                            if (isUnread) markOrderAsRead(order.id)
                            toggleSelectOne(order.id)
                          }}
                          aria-label={`Select order ${order.id}`}
                        />
                      </td>
                      <td className="px-2 py-3">
                        <button
                          type="button"
                          onClick={() => {
                            if (isUnread) markOrderAsRead(order.id)
                            setExpandedOrder(isExpanded ? null : order.id)
                          }}
                          className="p-1.5 rounded-md hover:bg-slate-200 text-slate-700 transition-colors"
                          aria-label={isExpanded ? 'Collapse details' : 'Expand details'}
                        >
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </button>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 font-bold text-slate-900 font-mono text-xs">
                          <span>#{String(order.id).split('-')[0]}</span>
                          {isUnread && (
                            <span className="font-sans text-[10px] font-black uppercase tracking-wide bg-blue-600 text-white px-1.5 py-0.5 rounded-full shadow-sm">
                              NEW
                            </span>
                          )}
                        </div>
                        <div className="text-slate-600 text-xs">{dt.full}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{order.customer_name}</div>
                        <div className="text-slate-700 text-xs font-medium" dir="ltr">
                          {order.phone}
                        </div>
                        <div className="text-slate-600 text-xs">
                          {order.wilaya_name_snapshot} ({order.delivery_method === 'home' ? 'Home' : 'Office'})
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{getOfferLabel(order)}</div>
                        <div className="text-slate-600 text-xs">Qty: {order.quantity}</div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-bold text-slate-900">{order.total_price} ألف</div>
                        <div className="text-slate-600 text-xs">Del: {order.delivery_price} ألف</div>
                      </td>
                      <td className="px-4 py-3">
                        <select
                          className={`text-xs font-bold rounded-full px-2.5 py-1.5 border-0 ring-1 ring-inset cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-600 ${getStatusBadgeClasses(order.status)}`}
                          value={order.status}
                          disabled={updating === order.id}
                          onChange={(e) => updateStatus(order.id, e.target.value)}
                        >
                          {STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value} className="bg-white text-slate-900">
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr>
                        <td colSpan={7} className="px-5 py-6 bg-slate-50 border-b border-slate-200">
                          <div className="max-w-3xl mx-auto">{renderExpandedDetails(order)}</div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })
            ) : (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-700 font-medium">
                  No orders match your filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
