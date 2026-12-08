import React, { useState, useEffect, useMemo } from 'react';
import {
  FileText,
  Search,
  Eye,
  CheckCircle,
  XCircle,
  Clock,
  Share2,
  Package,
  Loader2,
  Ban,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  RotateCcw,
} from 'lucide-react';
import { invoiceApi } from '../../api';
import { Invoice, InvoiceSetting } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { PrintInvoiceModal } from '../Billing/PrintInvoiceModal';
import {
  DateRangeCalendar,
  toLocalDateStr,
  getLocalDayBoundsIso,
} from '../Common/DateRangeCalendar';

export const InvoiceHistory: React.FC = () => {
  const { shop, permissions } = useAuth();
  const [invoices, setInvoices] = useState<Invoice[]>(() => {
    try {
      const cached = localStorage.getItem('shopbill_cached_invoices');
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });
  const [loading, setLoading] = useState(() => !localStorage.getItem('shopbill_cached_invoices'));
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterMode, setFilterMode] = useState<string>('all');
  const [filterPayment, setFilterPayment] = useState<string>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [sortBy, setSortBy] = useState<'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc' | 'due_desc'>('date_desc');

  // Modals
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [loadingInvoiceId, setLoadingInvoiceId] = useState<number | null>(null);
  const [invoiceSettings, setInvoiceSettings] = useState<InvoiceSetting | null>(null);
  const [cancellingInvoice, setCancellingInvoice] = useState<Invoice | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [submittingCancel, setSubmittingCancel] = useState(false);

  useEffect(() => {
    loadInvoices();

    // Read cached settings if available to avoid blocking network roundtrips
    try {
      const cachedCat = localStorage.getItem('shopbill_cached_catalogue');
      if (cachedCat) {
        const parsed = JSON.parse(cachedCat);
        if (parsed.invoice_setting) {
          setInvoiceSettings(parsed.invoice_setting);
        }
      }
    } catch {}

    const handleSynced = () => {
      loadInvoices();
    };
    window.addEventListener('shopbill_bills_synced', handleSynced);
    return () => {
      window.removeEventListener('shopbill_bills_synced', handleSynced);
    };
  }, [shop, startDate, endDate]);

  const loadInvoices = async () => {
    if (invoices.length === 0) setLoading(true);
    try {
      const hasDateFilter = Boolean(startDate || endDate);
      const { start_at, end_at } = getLocalDayBoundsIso(startDate, endDate);
      const res = await invoiceApi.list({
        per_page: hasDateFilter ? 200 : 50,
        start_date: startDate || undefined,
        end_date: endDate || undefined,
        start_at,
        end_at,
      });
      const serverData = res.data.data || [];
      // Retain pending offline bills that haven't been pushed to server yet
      const pendingBills = JSON.parse(localStorage.getItem('shopbill_pending_bills') || '[]');
      const cached = JSON.parse(localStorage.getItem('shopbill_cached_invoices') || '[]');
      const pendingIds = new Set(pendingBills.map((b: any) => b.sync_id));
      const offlinePending = cached.filter((c: any) => c.is_offline && pendingIds.has(c.sync_id));

      const merged = [...offlinePending, ...serverData.filter((s: any) => !pendingIds.has(s.sync_id))];
      setInvoices(merged);
      if (!hasDateFilter) {
        try {
          localStorage.setItem('shopbill_cached_invoices', JSON.stringify(merged));
        } catch (e) {
          // storage quota
        }
      }
    } catch (err) {
      console.warn('Network unreachable, showing cached invoices:', err);
      try {
        const cached = JSON.parse(localStorage.getItem('shopbill_cached_invoices') || '[]');
        if (cached.length > 0) setInvoices(cached);
      } catch {}
    } finally {
      setLoading(false);
    }
  };

  // View full invoice with all items and payments list identical to checkout bill
  const handleViewInvoice = async (inv: Invoice) => {
    if (inv.is_offline || !navigator.onLine) {
      setSelectedInvoice(inv);
      return;
    }
    setLoadingInvoiceId(inv.id);
    try {
      const res = await invoiceApi.get(inv.id);
      setSelectedInvoice(res.data.invoice);
      if (res.data.settings) {
        setInvoiceSettings(res.data.settings);
      }
    } catch (e) {
      console.error('Error fetching full invoice items:', e);
      setSelectedInvoice(inv);
    } finally {
      setLoadingInvoiceId(null);
    }
  };

  const handleWhatsAppQuickShare = (inv: Invoice, e: React.MouseEvent) => {
    e.stopPropagation();
    const phone = inv.customer_phone ? inv.customer_phone.replace(/\D/g, '') : '';
    const text = encodeURIComponent(
      `Hello ${inv.customer_name || 'Customer'},\nThank you for shopping at *${shop?.name}*!\n\n` +
      `*Bill No:* ${inv.invoice_number}\n` +
      `*Date:* ${new Date(inv.invoice_date).toLocaleDateString('en-IN')}\n` +
      `*Total Amount:* Rs. ${Number(inv.final_amount).toFixed(2)}\n` +
      `*Payment:* ${inv.payment_method?.toUpperCase()} (${inv.payment_status?.toUpperCase()})\n` +
      (Number(inv.balance_due) > 0 ? `*Balance Due (Udhaar):* Rs. ${Number(inv.balance_due).toFixed(2)}\n` : `*Status:* Paid\n`) +
      `\nWe appreciate your business!`
    );
    window.open(`https://wa.me/${phone ? '91' + phone : ''}?text=${text}`, '_blank');
  };

  const handleOpenCancel = (inv: Invoice) => {
    setCancellingInvoice(inv);
    setCancelReason('');
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancellingInvoice || !cancelReason.trim()) return;

    setSubmittingCancel(true);
    try {
      const res = await invoiceApi.cancel(cancellingInvoice.id, cancelReason.trim());
      alert('Invoice cancelled successfully.');
      setCancellingInvoice(null);
      loadInvoices();
    } catch (err: any) {
      alert(err.response?.data?.message || 'Failed to cancel invoice.');
    } finally {
      setSubmittingCancel(false);
    }
  };

  const filtered = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    const list = invoices.filter((inv) => {
      const matchSearch =
        q === '' ||
        inv.invoice_number.toLowerCase().includes(q) ||
        (inv.customer_name && inv.customer_name.toLowerCase().includes(q)) ||
        (inv.customer_phone && inv.customer_phone.includes(q));
      const matchStatus = filterStatus === 'all' || inv.status === filterStatus;
      const matchMode = filterMode === 'all' || inv.billing_mode === filterMode;

      const dueAmt = Number(inv.balance_due || 0);
      let matchPayment = true;
      if (filterPayment === 'paid') {
        matchPayment = inv.payment_status === 'paid' && dueAmt <= 0;
      } else if (filterPayment === 'due') {
        matchPayment = dueAmt > 0;
      } else if (filterPayment !== 'all') {
        matchPayment = inv.payment_method === filterPayment;
      }

      let matchDate = true;
      if (startDate || endDate) {
        const invDay = toLocalDateStr(inv.invoice_date);
        if (startDate && (!invDay || invDay < startDate)) matchDate = false;
        if (endDate && (!invDay || invDay > endDate)) matchDate = false;
      }

      return matchSearch && matchStatus && matchMode && matchPayment && matchDate;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'date_asc') {
        return new Date(a.invoice_date).getTime() - new Date(b.invoice_date).getTime() || a.id - b.id;
      }
      if (sortBy === 'amount_desc') {
        return Number(b.final_amount || 0) - Number(a.final_amount || 0);
      }
      if (sortBy === 'amount_asc') {
        return Number(a.final_amount || 0) - Number(b.final_amount || 0);
      }
      if (sortBy === 'due_desc') {
        return Number(b.balance_due || 0) - Number(a.balance_due || 0);
      }
      return new Date(b.invoice_date).getTime() - new Date(a.invoice_date).getTime() || b.id - a.id;
    });
  }, [invoices, searchTerm, filterStatus, filterMode, filterPayment, startDate, endDate, sortBy]);

  const summary = useMemo(() => {
    const valid = filtered.filter((inv) => inv.status !== 'cancelled');
    return {
      count: filtered.length,
      totalBilled: valid.reduce((sum, inv) => sum + Number(inv.final_amount || 0), 0),
      totalPaid: valid.reduce((sum, inv) => sum + Number(inv.amount_paid || 0), 0),
      totalDue: valid.reduce((sum, inv) => sum + Number(inv.balance_due || 0), 0),
    };
  }, [filtered]);

  const hasActiveFilters = Boolean(
    searchTerm ||
      filterStatus !== 'all' ||
      filterMode !== 'all' ||
      filterPayment !== 'all' ||
      startDate ||
      endDate ||
      sortBy !== 'date_desc'
  );

  const resetFilters = () => {
    setSearchTerm('');
    setFilterStatus('all');
    setFilterMode('all');
    setFilterPayment('all');
    setStartDate('');
    setEndDate('');
    setSortBy('date_desc');
  };

  const currency = shop?.currency_symbol || '₹';

  return (
    <div className="p-3 sm:p-6 max-w-7xl mx-auto space-y-4 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <FileText className="w-5 h-5 text-emerald-600" />
            <span>Invoice & Billing History (बिल हिस्ट्री)</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Click any invoice to view the complete bill with all item details, prices, taxes & print receipt.
          </p>
        </div>
      </div>

      {/* Filters & Calendar */}
      <div className="bg-white dark:bg-slate-900 p-3 sm:p-4 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 space-y-2.5">
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search by invoice number, customer name or phone..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <DateRangeCalendar
              startDate={startDate}
              endDate={endDate}
              onChange={(s, e) => {
                setStartDate(s);
                setEndDate(e);
              }}
              placeholder="Select Date / Range"
              align="right"
            />

            <select
              value={filterPayment}
              onChange={(e) => setFilterPayment(e.target.value)}
              aria-label="Filter by payment"
              className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white"
            >
              <option value="all">All Payments</option>
              <option value="paid">Paid Only</option>
              <option value="due">Due / Udhaar</option>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="card">Card</option>
              <option value="credit">Credit Mode</option>
            </select>

            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              aria-label="Filter by invoice status"
              className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white"
            >
              <option value="all">All Statuses</option>
              <option value="completed">Completed (Valid)</option>
              <option value="cancelled">Cancelled</option>
            </select>

            <select
              value={filterMode}
              onChange={(e) => setFilterMode(e.target.value)}
              aria-label="Filter by billing mode"
              className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white"
            >
              <option value="all">All Modes</option>
              <option value="catalogue">1. Catalogue Bill</option>
              <option value="custom">2. Custom / Personal Bill</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              aria-label="Sort invoices and payments"
              className="px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white"
            >
              <option value="date_desc">Sort: Newest First</option>
              <option value="date_asc">Sort: Oldest First</option>
              <option value="amount_desc">Sort: Amount High → Low</option>
              <option value="amount_asc">Sort: Amount Low → High</option>
              <option value="due_desc">Sort: Highest Due First</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="flex items-center gap-1 px-2.5 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-xl transition-colors cursor-pointer"
                title="Reset all filters"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Summary Totals Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="bg-white dark:bg-slate-900 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <p className="text-[10px] font-bold uppercase text-slate-400">Invoices Shown</p>
          <p className="text-base font-black font-mono text-slate-900 dark:text-white mt-0.5">
            {summary.count}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <p className="text-[10px] font-bold uppercase text-slate-400">Total Billed</p>
          <p className="text-base font-black font-mono text-slate-900 dark:text-white mt-0.5">
            {currency}{summary.totalBilled.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <p className="text-[10px] font-bold uppercase text-emerald-600">Collected (Paid)</p>
          <p className="text-base font-black font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
            {currency}{summary.totalPaid.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <p className="text-[10px] font-bold uppercase text-rose-600">Pending Due</p>
          <p className="text-base font-black font-mono text-rose-600 dark:text-rose-400 mt-0.5">
            {currency}{summary.totalDue.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>
      </div>

      {/* Invoices List: Mobile Cards + Desktop Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* Mobile View: Clean, Responsive Receipt Cards (< sm) */}
        <div className="sm:hidden divide-y divide-slate-100 dark:divide-slate-800">
          {loading && invoices.length === 0 ? (
            <div className="py-12 text-center text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin mx-auto text-emerald-500 mb-2" />
              <p className="text-xs">Loading bills...</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs">
              No invoices found.
            </div>
          ) : (
            filtered.map((inv) => {
              const isRowLoading = loadingInvoiceId === inv.id;
              const itemsCount = inv.items_count ?? inv.items?.length ?? 0;
              const finalAmt = Number(inv.final_amount || 0);
              const paidAmt = Number(inv.amount_paid || 0);
              const dueAmt = Number(inv.balance_due || 0);
              const hasDueCleared = dueAmt === 0 && (inv.payments && inv.payments.length > 1);

              return (
                <div
                  key={inv.id}
                  onClick={() => handleViewInvoice(inv)}
                  className={`p-3.5 space-y-2 active:bg-slate-50 dark:active:bg-slate-800/60 transition-colors cursor-pointer ${
                    inv.status === 'cancelled' ? 'opacity-60 bg-slate-50/50' : ''
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 font-bold font-mono text-emerald-600 text-xs flex-wrap">
                      {isRowLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{inv.invoice_number}</span>
                      {inv.is_offline && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                          ⚡ Offline (Pending Sync)
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] font-mono text-slate-400">
                      {new Date(inv.invoice_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                    </span>
                  </div>

                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-extrabold text-xs text-slate-800 dark:text-slate-100">
                        {inv.customer_name || 'Walk-in Customer'}
                      </p>
                      {inv.customer_phone && (
                        <p className="text-[10px] text-slate-400 font-mono">📞 {inv.customer_phone}</p>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      <Package className="w-3 h-3" />
                      <span>{itemsCount} {itemsCount === 1 ? 'item' : 'items'}</span>
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <div>
                      <p className="text-sm font-black font-mono text-slate-900 dark:text-white">
                        {currency}{finalAmt.toFixed(2)}
                      </p>
                      {dueAmt > 0 ? (
                        <p className="text-[10px] font-bold text-rose-600">
                          Due: {currency}{dueAmt.toFixed(2)}
                        </p>
                      ) : hasDueCleared ? (
                        <p className="text-[10px] font-bold text-emerald-600 flex items-center gap-0.5">
                          <CheckCircle className="w-3 h-3" />
                          <span>Due Cleared</span>
                        </p>
                      ) : (
                        <p className="text-[10px] font-semibold text-slate-400 uppercase">
                          {inv.payment_method} • Paid
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => handleViewInvoice(inv)}
                        className="flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg border border-emerald-200"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleWhatsAppQuickShare(inv, e)}
                        className="p-1.5 text-slate-500 hover:text-emerald-600 rounded-lg hover:bg-slate-100"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop View: Full Table (hidden on mobile sm:block) */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase text-slate-500">
                <th className="py-3 px-4">Invoice #</th>
                <th
                  onClick={() => setSortBy((prev) => (prev === 'date_desc' ? 'date_asc' : 'date_desc'))}
                  className="py-3 px-4 cursor-pointer select-none hover:text-emerald-600 transition-colors"
                  title="Sort by date & time"
                >
                  <span className="inline-flex items-center gap-1">
                    <span>Date & Time</span>
                    {sortBy === 'date_desc' ? (
                      <ArrowDown className="w-3 h-3 text-emerald-600" />
                    ) : sortBy === 'date_asc' ? (
                      <ArrowUp className="w-3 h-3 text-emerald-600" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 opacity-40" />
                    )}
                  </span>
                </th>
                <th className="py-3 px-4">Buyer / Customer</th>
                <th className="py-3 px-4">Items in Bill</th>
                <th className="py-3 px-4">Mode</th>
                <th
                  onClick={() => setSortBy((prev) => (prev === 'amount_desc' ? 'amount_asc' : 'amount_desc'))}
                  className="py-3 px-4 text-right cursor-pointer select-none hover:text-emerald-600 transition-colors"
                  title="Sort by final amount"
                >
                  <span className="inline-flex items-center justify-end gap-1">
                    <span>Final Amount</span>
                    {sortBy === 'amount_desc' ? (
                      <ArrowDown className="w-3 h-3 text-emerald-600" />
                    ) : sortBy === 'amount_asc' ? (
                      <ArrowUp className="w-3 h-3 text-emerald-600" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 opacity-40" />
                    )}
                  </span>
                </th>
                <th
                  onClick={() => setSortBy((prev) => (prev === 'due_desc' ? 'date_desc' : 'due_desc'))}
                  className="py-3 px-4 text-center cursor-pointer select-none hover:text-emerald-600 transition-colors"
                  title="Sort due payments first"
                >
                  <span className="inline-flex items-center justify-center gap-1">
                    <span>Payment</span>
                    {sortBy === 'due_desc' ? (
                      <ArrowDown className="w-3 h-3 text-rose-500" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 opacity-40" />
                    )}
                  </span>
                </th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading && invoices.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    <Loader2 className="w-6 h-6 animate-spin text-emerald-500 mx-auto mb-2" />
                    <span>Loading invoices...</span>
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    No invoices found.
                  </td>
                </tr>
              ) : (
                filtered.map((inv) => {
                  const isRowLoading = loadingInvoiceId === inv.id;
                  const itemsCount = inv.items_count ?? inv.items?.length ?? 0;
                  const finalAmt = Number(inv.final_amount || 0);
                  const paidAmt = Number(inv.amount_paid || 0);
                  const dueAmt = Number(inv.balance_due || 0);
                  const hasDueCleared = dueAmt === 0 && (inv.payments && inv.payments.length > 1);

                  return (
                    <tr
                      key={inv.id}
                      onClick={() => handleViewInvoice(inv)}
                      className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/50 cursor-pointer transition-colors ${
                        inv.status === 'cancelled' ? 'opacity-60 bg-slate-50/50' : ''
                      }`}
                    >
                      <td className="py-3 px-4 font-bold font-mono text-emerald-600 dark:text-emerald-400 hover:underline">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {isRowLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>{inv.invoice_number}</span>
                          {inv.is_offline && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                              ⚡ Offline
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-500 font-mono">
                        {new Date(inv.invoice_date).toLocaleString('en-IN', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-bold text-slate-900 dark:text-slate-100">
                          {inv.customer_name || 'Walk-in Customer'}
                        </p>
                        {inv.customer_phone && (
                          <p className="text-[10px] text-slate-400 font-mono mt-0.5">📞 {inv.customer_phone}</p>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60">
                          <Package className="w-3.5 h-3.5" />
                          <span>{itemsCount} {itemsCount === 1 ? 'item' : 'items'}</span>
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 capitalize">
                          {inv.billing_mode}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <p className="font-extrabold font-mono text-slate-900 dark:text-white text-sm">
                          {currency}{finalAmt.toFixed(2)}
                        </p>
                        {dueAmt > 0 ? (
                          <p className="text-[10px] font-bold font-mono text-rose-600 dark:text-rose-400 mt-0.5">
                            Paid: {currency}{paidAmt.toFixed(2)} • Due: {currency}{dueAmt.toFixed(2)}
                          </p>
                        ) : hasDueCleared ? (
                          <p className="text-[10px] font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5 flex items-center justify-end gap-1">
                            <CheckCircle className="w-3 h-3" />
                            <span>Due Cleared (Paid {currency}{finalAmt.toFixed(2)})</span>
                          </p>
                        ) : null}
                      </td>
                      <td className="py-3 px-4 text-center">
                        {inv.payment_status === 'paid' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded uppercase bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                            <CheckCircle className="w-3 h-3" />
                            <span>{hasDueCleared ? 'Paid (Due Cleared)' : 'Paid'}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded uppercase bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300">
                            <Clock className="w-3 h-3" />
                            <span>Due {currency}{dueAmt.toFixed(2)}</span>
                          </span>
                        )}
                        <p className="text-[9px] text-slate-400 uppercase font-semibold mt-0.5">
                          {inv.payment_method}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-center">
                        {inv.is_offline ? (
                          <span className="text-amber-700 dark:text-amber-400 font-bold flex items-center justify-center gap-1 text-[11px] bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded border border-amber-200 dark:border-amber-800">
                            <span>⚡ Pending Sync</span>
                          </span>
                        ) : inv.status === 'completed' ? (
                          <span className="text-emerald-600 font-semibold flex items-center justify-center gap-1">
                            <CheckCircle className="w-3.5 h-3.5" />
                            <span>Valid</span>
                          </span>
                        ) : (
                          <span className="text-rose-600 font-semibold flex items-center justify-center gap-1">
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Cancelled</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleViewInvoice(inv)}
                            title="View Full Bill & Print Receipt"
                            className="flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 rounded-lg border border-emerald-200 dark:border-emerald-800 transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">View Bill</span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => handleWhatsAppQuickShare(inv, e)}
                            title="Share on WhatsApp"
                            className="p-1.5 text-slate-500 hover:text-emerald-600 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                          </button>

                          {inv.status === 'completed' && permissions.can_cancel_bills && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenCancel(inv);
                              }}
                              title="Cancel Bill with Credit Note"
                              className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Cancellation Modal */}
      {cancellingInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl max-w-md w-full p-6 border border-slate-200 dark:border-slate-800">
            <h3 className="font-bold text-slate-900 dark:text-white text-base mb-1">
              Cancel Invoice {cancellingInvoice.invoice_number}
            </h3>
            <p className="text-xs text-slate-400 mb-4">
              Issued bills are not silently deleted. Cancellation logs an official reason and adjusts customer balances.
            </p>

            <form onSubmit={handleConfirmCancel} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Cancellation Reason *
                </label>
                <textarea
                  required
                  rows={3}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="e.g. Customer returned items / entered wrong customer number..."
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCancellingInvoice(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={submittingCancel}
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-sm disabled:opacity-50"
                >
                  {submittingCancel ? 'Cancelling...' : 'Confirm Cancellation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Print & View Modal */}
      {selectedInvoice && (
        <PrintInvoiceModal
          invoice={selectedInvoice}
          shop={shop}
          settings={invoiceSettings}
          onClose={() => setSelectedInvoice(null)}
        />
      )}
    </div>
  );
};
