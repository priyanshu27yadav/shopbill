import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';

/**
 * Formats a Date (or date-like string) into local YYYY-MM-DD without UTC shift.
 */
export const toLocalDateStr = (input: Date | string): string => {
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

/**
 * Converts local YYYY-MM-DD start/end strings into UTC ISO boundary timestamps
 * so server queries match the user's local calendar day accurately.
 */
export const getLocalDayBoundsIso = (startDate: string, endDate: string) => {
  let start_at: string | undefined;
  let end_at: string | undefined;

  if (startDate) {
    const [y, m, d] = startDate.split('-').map(Number);
    start_at = new Date(y, m - 1, d, 0, 0, 0, 0).toISOString();
  }
  if (endDate) {
    const [y, m, d] = endDate.split('-').map(Number);
    end_at = new Date(y, m - 1, d, 23, 59, 59, 999).toISOString();
  }
  return { start_at, end_at };
};

interface DateRangeCalendarProps {
  startDate: string;
  endDate: string;
  onChange: (startDate: string, endDate: string) => void;
  placeholder?: string;
  align?: 'left' | 'right';
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const DateRangeCalendar: React.FC<DateRangeCalendarProps> = ({
  startDate,
  endDate,
  onChange,
  placeholder = 'All Dates',
  align = 'right',
}) => {
  const [open, setOpen] = useState(false);
  const [pickingEnd, setPickingEnd] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const initialAnchor = useMemo(() => {
    if (startDate) {
      const [y, m] = startDate.split('-').map(Number);
      if (y && m) return new Date(y, m - 1, 1);
    }
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  }, [startDate]);

  const [viewMonth, setViewMonth] = useState<Date>(initialAnchor);

  useEffect(() => {
    if (open) {
      setViewMonth(initialAnchor);
      setPickingEnd(false);
    }
  }, [open, initialAnchor]);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const todayStr = toLocalDateStr(new Date());

  const formatShort = (dateStr: string) => {
    if (!dateStr) return '';
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: y !== new Date().getFullYear() ? 'numeric' : undefined,
    });
  };

  const buttonLabel = useMemo(() => {
    if (!startDate && !endDate) return placeholder;
    if (startDate === todayStr && endDate === todayStr) return `Today (${formatShort(todayStr)})`;
    if (startDate && endDate && startDate === endDate) return formatShort(startDate);
    if (startDate && endDate) return `${formatShort(startDate)} – ${formatShort(endDate)}`;
    if (startDate) return `From ${formatShort(startDate)}`;
    return `Up to ${formatShort(endDate)}`;
  }, [startDate, endDate, placeholder, todayStr]);

  const calendarDays = useMemo(() => {
    const year = viewMonth.getFullYear();
    const month = viewMonth.getMonth();
    const firstDayIndex = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells: Array<{ dateStr: string; day: number } | null> = [];
    for (let i = 0; i < firstDayIndex; i++) {
      cells.push(null);
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const mm = String(month + 1).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
      cells.push({ dateStr: `${year}-${mm}-${dd}`, day });
    }
    return cells;
  }, [viewMonth]);

  const handleDayClick = (dateStr: string) => {
    if (!pickingEnd || !startDate) {
      onChange(dateStr, dateStr);
      setPickingEnd(true);
    } else {
      if (dateStr < startDate) {
        onChange(dateStr, startDate);
      } else {
        onChange(startDate, dateStr);
      }
      setPickingEnd(false);
    }
  };

  const applyPreset = (preset: 'all' | 'today' | 'yesterday' | 'last7' | 'thisMonth' | 'lastMonth') => {
    const now = new Date();
    const today = toLocalDateStr(now);

    if (preset === 'all') {
      onChange('', '');
      setOpen(false);
      return;
    }
    if (preset === 'today') {
      onChange(today, today);
      setOpen(false);
      return;
    }
    if (preset === 'yesterday') {
      const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      const yStr = toLocalDateStr(y);
      onChange(yStr, yStr);
      setOpen(false);
      return;
    }
    if (preset === 'last7') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
      onChange(toLocalDateStr(start), today);
      setOpen(false);
      return;
    }
    if (preset === 'thisMonth') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      onChange(toLocalDateStr(start), today);
      setOpen(false);
      return;
    }
    if (preset === 'lastMonth') {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const end = new Date(now.getFullYear(), now.getMonth(), 0);
      onChange(toLocalDateStr(start), toLocalDateStr(end));
      setOpen(false);
    }
  };

  const isActive = Boolean(startDate || endDate);

  return (
    <div ref={containerRef} className="relative">
      <div
        className={`flex items-center rounded-xl border text-xs transition-colors ${
          isActive
            ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 font-semibold'
            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
        }`}
      >
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="flex items-center gap-2 px-3 py-2 w-full text-left cursor-pointer whitespace-nowrap"
          aria-expanded={open}
          aria-label="Filter by calendar date"
        >
          <Calendar className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`} />
          <span className="truncate">{buttonLabel}</span>
        </button>

        {isActive && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange('', '');
              setPickingEnd(false);
            }}
            title="Clear date filter"
            className="pr-2.5 pl-1 py-2 text-emerald-600 hover:text-rose-600 dark:text-emerald-300 dark:hover:text-rose-400 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div
          className={`z-50 mt-2 w-[310px] max-w-[calc(100vw-24px)] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-3.5 space-y-3 sm:absolute ${
            align === 'right' ? 'sm:right-0' : 'sm:left-0'
          } fixed left-1/2 -translate-x-1/2 sm:translate-x-0 sm:left-auto top-24 sm:top-full`}
        >
          {/* Quick Presets */}
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: 'All Dates' },
              { id: 'today', label: 'Today' },
              { id: 'yesterday', label: 'Yesterday' },
              { id: 'last7', label: 'Last 7 Days' },
              { id: 'thisMonth', label: 'This Month' },
              { id: 'lastMonth', label: 'Last Month' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id as any)}
                className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-emerald-50 hover:text-emerald-700 dark:bg-slate-800 dark:hover:bg-emerald-950/50 dark:text-slate-300 dark:hover:text-emerald-300 transition-colors cursor-pointer"
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Month Header */}
          <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1))}
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
              aria-label="Previous month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-extrabold text-slate-800 dark:text-white">
              {MONTHS[viewMonth.getMonth()]} {viewMonth.getFullYear()}
            </span>
            <button
              type="button"
              onClick={() => setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1))}
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
              aria-label="Next month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Weekday Headers */}
          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS.map((w) => (
              <div key={w} className="text-[10px] font-bold text-slate-400 py-1">
                {w}
              </div>
            ))}

            {/* Calendar Days */}
            {calendarDays.map((cell, idx) => {
              if (!cell) {
                return <div key={`empty-${idx}`} className="h-8" />;
              }

              const { dateStr, day } = cell;
              const isStart = startDate === dateStr;
              const isEnd = endDate === dateStr;
              const isEndpoint = isStart || isEnd;
              const inRange = Boolean(startDate && endDate && dateStr > startDate && dateStr < endDate);
              const isToday = dateStr === todayStr;

              return (
                <button
                  key={dateStr}
                  type="button"
                  onClick={() => handleDayClick(dateStr)}
                  className={`h-8 rounded-lg text-xs font-semibold transition-all cursor-pointer relative ${
                    isEndpoint
                      ? 'bg-emerald-600 text-white font-bold shadow-xs'
                      : inRange
                      ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-200'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  } ${isToday && !isEndpoint ? 'ring-1 ring-emerald-500' : ''}`}
                >
                  {day}
                </button>
              );
            })}
          </div>

          <p className="text-[10px] text-slate-400 text-center">
            {pickingEnd
              ? 'Select an end date for range, or click Done for 1 day'
              : 'Click a date, or click two dates for a range'}
          </p>

          {/* Exact From / To Date Inputs */}
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">From</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  const val = e.target.value;
                  onChange(val, endDate && val && val > endDate ? val : endDate);
                }}
                className="w-full px-2 py-1.5 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">To</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  const val = e.target.value;
                  onChange(startDate && val && val < startDate ? val : startDate, val);
                }}
                className="w-full px-2 py-1.5 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white font-mono"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => {
                onChange('', '');
                setPickingEnd(false);
                setOpen(false);
              }}
              className="px-3 py-1.5 text-xs font-semibold text-slate-500 hover:text-rose-600 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="px-4 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
