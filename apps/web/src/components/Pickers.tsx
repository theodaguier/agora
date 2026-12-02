import { useRef, useState, type ReactNode } from "react";
import { ClockIcon } from "@/components/icons";
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from "@/components/ui/combobox";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { InputGroupAddon } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SettingsItem } from "@/components/settings/parts";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { defineMessages, useT } from "@/i18n";

const messages = defineMessages({
  en: { noResults: "No results." },
  fr: { noResults: "Aucun résultat." },
});

/** `icon`: leading mark of the option, repeated in the trigger when it is the selected one. */
export type Option = { value: string; label: string; icon?: ReactNode };

/** A select that sits with the inputs of a form: the full width of its field. */
export const fieldLook = "w-full";

/** Every half hour, plus `current` if it falls between; `end` adds midnight at the end of the day. */
export function timeOptions(current: string, end = false) {
  const at = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const times = Array.from({ length: 48 }, (_, i) => at(i * 30));
  if (end) times.push("24:00");
  if (!times.includes(current)) times.push(current);
  return times.sort().map((v) => ({ value: v, label: v, icon: <ClockIcon /> }));
}

/** Short list (language, access, time…): shadcn Select, controlled or uncontrolled value. */
export function OptionSelect({
  options,
  value,
  defaultValue,
  onValueChange,
  name,
  id,
  disabled,
  title,
  "aria-label": ariaLabel,
  className,
}: {
  options: Option[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  name?: string;
  id?: string;
  disabled?: boolean;
  title?: string;
  "aria-label"?: string;
  className?: string;
}) {
  return (
    <Select
      items={options}
      value={value}
      defaultValue={defaultValue}
      name={name}
      disabled={disabled}
      onValueChange={(v) => v != null && onValueChange?.(v as string)}
    >
      <SelectTrigger id={id} aria-label={ariaLabel} title={title} className={cn(fieldLook, className)}>
        <SelectValue>
          {options.some((o) => o.icon)
            ? (v: string | null) => {
                const o = options.find((x) => x.value === v);
                return o ? (
                  <>
                    {o.icon}
                    {o.label}
                  </>
                ) : null;
              }
            : undefined}
        </SelectValue>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="end">
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.icon}
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Long list (time zones, models): shadcn Combobox with search. `icon`: leading mark of an option, also shown in the field for the current value. */
export function SearchSelect({
  options,
  value,
  onValueChange,
  id,
  placeholder,
  label = (v) => v,
  icon,
  className,
}: {
  options: string[];
  value: string;
  onValueChange: (value: string) => void;
  id?: string;
  placeholder?: string;
  label?: (value: string) => string;
  icon?: (value: string) => ReactNode;
  className?: string;
}) {
  const t = useT(messages);
  // With an icon, the list hangs from the whole field rather than from the text input beside the icon.
  const field = useRef<HTMLDivElement>(null);
  return (
    <Combobox items={options} value={value} onValueChange={(v) => v != null && onValueChange(v as string)} itemToStringLabel={(v) => label(v as string)}>
      {/* Selecting the text on focus lets typing replace the current value instead of appending to it. */}
      <div ref={field} className="w-full">
        <ComboboxInput id={id} placeholder={placeholder} onFocus={(e) => e.currentTarget.select()} className={cn("w-full", className)}>
          {icon && value && <InputGroupAddon>{icon(value)}</InputGroupAddon>}
        </ComboboxInput>
      </div>
      <ComboboxContent anchor={icon ? field : undefined}>
        <ComboboxEmpty>{t.noResults}</ComboboxEmpty>
        <ComboboxList>
          {(item: string) => (
            <ComboboxItem key={item} value={item}>
              {icon?.(item)}
              {label(item)}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

/**
 * A row of a settings card whose value is picked from a long list (time zone, model): the row opens a
 * popover with a search over the list (Figma « Installation · Langue et fuseau »).
 */
export function SearchRow({
  label,
  options,
  value,
  onValueChange,
  placeholder,
  optionLabel = (v) => v,
  icon,
  disabled,
}: {
  label: ReactNode;
  options: string[];
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  optionLabel?: (value: string) => string;
  icon?: (value: string) => ReactNode;
  disabled?: boolean;
}) {
  const t = useT(messages);
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<SettingsItem interactive disabled={disabled} label={label} value={value ? optionLabel(value) : undefined} />} />
      <PopoverContent align="end" className="w-72 p-0">
        <Command>
          <CommandInput placeholder={placeholder} />
          <CommandList>
            <CommandEmpty>{t.noResults}</CommandEmpty>
            {options.map((o) => (
              <CommandItem
                key={o}
                value={o}
                keywords={[optionLabel(o)]}
                data-checked={o === value ? "true" : undefined}
                onSelect={() => {
                  onValueChange(o);
                  setOpen(false);
                }}
              >
                {icon?.(o)}
                {optionLabel(o)}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
