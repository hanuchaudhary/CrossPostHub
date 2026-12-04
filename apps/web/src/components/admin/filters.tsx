import { Icon, type IconName } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";

export function SearchInput({
  label = "Search by name or email",
  value,
  onChange,
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="relative w-full sm:w-72">
      <Icon
        name="search"
        size={14}
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        maxLength={100}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 rounded-lg pl-9"
      />
    </div>
  );
}

export function FilterSelect<T extends string>({
  label,
  icon,
  value,
  options,
  onChange,
}: {
  label: string;
  icon: IconName;
  value: T;
  options: readonly { id: T; label: string; icon?: IconName }[];
  onChange: (value: T) => void;
}) {
  const current = options.find((option) => option.id === value);
  return (
    <Select
      value={value}
      onValueChange={(next) => onChange((next ?? "") as T)}
    >
      <SelectTrigger
        aria-label={label}
        className="min-w-36 rounded-lg px-3 data-[size=default]:h-9"
      >
        <span className="flex items-center gap-2">
          <Icon name={current?.icon ?? icon} size={14} />
          {current?.label}
        </span>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        {options.map((option) => (
          <SelectItem key={option.id} value={option.id}>
            {option.icon && <Icon name={option.icon} size={14} />}
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
