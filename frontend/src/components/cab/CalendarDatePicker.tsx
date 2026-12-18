import React, { useState } from "react";
import { format, parseISO, isValid, startOfDay } from "date-fns";
import { Calendar as CalendarIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

interface CalendarDatePickerProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  minDate?: Date;
  disablePast?: boolean;
  className?: string;
  modalPopover?: boolean;
}

/**
 * Safely parses a string (such as "2026-12-25" or "2026-12-25 at 09:00 AM") into a Date object.
 * Returns undefined for non-date text values like "Tomorrow" or "Same Day".
 */
export function parseSafeDate(val: string): Date | undefined {
  if (!val) return undefined;
  const match = val.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  if (!match) return undefined;
  const parsed = parseISO(match[1]);
  return isValid(parsed) ? parsed : undefined;
}

export default function CalendarDatePicker({
  value,
  onChange,
  placeholder = "Pick date",
  minDate,
  disablePast = false,
  className,
  modalPopover = false,
}: CalendarDatePickerProps) {
  const [open, setOpen] = useState(false);
  const selectedDate = parseSafeDate(value);

  const todayStart = startOfDay(new Date());
  const minDateStart = minDate ? startOfDay(minDate) : undefined;

  return (
    <Popover open={open} onOpenChange={setOpen} modal={modalPopover}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn(
            "h-8 justify-start text-left font-medium text-xs px-2.5 gap-1.5",
            !selectedDate && "text-muted-foreground",
            className
          )}
        >
          <CalendarIcon className="h-3.5 w-3.5 text-primary shrink-0" />
          <span className="truncate">
            {selectedDate ? format(selectedDate, "yyyy-MM-dd") : placeholder}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0 z-[100]" align="start">
        <Calendar
          mode="single"
          selected={selectedDate}
          onSelect={(date) => {
            if (date) {
              onChange(format(date, "yyyy-MM-dd"));
              setOpen(false);
            }
          }}
          disabled={(date) => {
            const d = startOfDay(date);
            if (disablePast && d < todayStart) return true;
            if (minDateStart && d < minDateStart) return true;
            return false;
          }}
          initialFocus
        />
      </PopoverContent>
    </Popover>
  );
}
