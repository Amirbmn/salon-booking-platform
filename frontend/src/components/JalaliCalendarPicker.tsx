import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  JALALI_MONTH_NAMES,
  JALALI_WEEKDAY_SHORT,
  formatJalaliIso,
  getTodayJalali,
  jalaliDayOfWeek,
  jalaliMonthLength,
  toPersianDigits,
} from "../utils/jalali";

interface Props {
  selectedJalali: string;
  onSelect: (jalaliIso: string) => void;
}

export function JalaliCalendarPicker({ selectedJalali, onSelect }: Props) {
  const [initY, initM] = (() => {
    const parts = selectedJalali.split("-").map(Number);
    if (parts.length === 3 && parts[0] > 1300) return [parts[0], parts[1]];
    const [ty, tm] = getTodayJalali();
    return [ty, tm];
  })();

  const [year, setYear] = useState(initY);
  const [month, setMonth] = useState(initM);

  const daysInMonth = jalaliMonthLength(year, month);
  const firstDow = jalaliDayOfWeek(year, month, 1);

  const goPrevMonth = () => {
    if (month === 1) {
      setYear((y) => y - 1);
      setMonth(12);
    } else {
      setMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (month === 12) {
      setYear((y) => y + 1);
      setMonth(1);
    } else {
      setMonth((m) => m + 1);
    }
  };

  const blanks = Array.from({ length: firstDow }, (_, idx) => <div key={`b-${idx}`} />);
  const days = Array.from({ length: daysInMonth }, (_, i) => {
    const day = i + 1;
    const iso = formatJalaliIso(year, month, day);
    const dow = (firstDow + i) % 7;
    const isFriday = dow === 6;
    const isSelected = iso === selectedJalali;

    return (
      <button
        key={iso}
        type="button"
        onClick={() => onSelect(iso)}
        className={`jalali-cal-day ${isSelected ? "selected" : ""} ${isFriday ? "friday" : ""}`}
        aria-label={`انتخاب ${day} ${JALALI_MONTH_NAMES[month - 1]} ${year}`}
        aria-pressed={isSelected}
      >
        {toPersianDigits(day)}
      </button>
    );
  });

  return (
    <div className="jalali-cal">
      <div className="jalali-cal-header">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={goPrevMonth}
          aria-label="ماه قبل"
          title="ماه قبل"
        >
          <ChevronRight size={16} />
          <span>ماه قبل</span>
        </button>
        <span>
          {JALALI_MONTH_NAMES[month - 1]} {toPersianDigits(year)}
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={goNextMonth}
          aria-label="ماه بعد"
          title="ماه بعد"
        >
          <span>ماه بعد</span>
          <ChevronLeft size={16} />
        </button>
      </div>
      <div className="jalali-cal-grid">
        {JALALI_WEEKDAY_SHORT.map((w) => (
          <div key={w} className="jalali-cal-dow">
            {w}
          </div>
        ))}
        {blanks}
        {days}
      </div>
    </div>
  );
}
