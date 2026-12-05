interface ToggleSwitchProps {
  checked: boolean;
  onChange: () => void;
  label: string;
  disabled?: boolean;
}

export function ToggleSwitch({
  checked,
  onChange,
  label,
  disabled = false,
}: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className="group inline-flex cursor-pointer items-center gap-2.5 rounded-md text-xs select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400/60 disabled:cursor-not-allowed disabled:opacity-50 dark:focus-visible:ring-white/30"
    >
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150 ${
          checked
            ? 'border-emerald-700 bg-emerald-600 group-hover:bg-emerald-700 dark:border-emerald-500/80 dark:bg-emerald-600 dark:group-hover:bg-emerald-500'
            : 'border-red-700 bg-red-600 group-hover:bg-red-700 dark:border-red-500/80 dark:bg-red-600 dark:group-hover:bg-red-500'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform duration-150 ${
            checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
          }`}
        />
      </span>
      <span
        className={
          checked
            ? 'font-medium text-emerald-700 dark:text-emerald-400'
            : 'font-medium text-red-700 dark:text-red-400'
        }
      >
        {label}
      </span>
    </button>
  );
}
