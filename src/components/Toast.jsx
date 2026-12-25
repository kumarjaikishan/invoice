import { LuCheck, LuCircleAlert, LuInfo, LuX } from 'react-icons/lu';
import { useStore } from '../context/StoreContext';

const toneClasses = {
  success: 'border-emerald-500/30 bg-surface text-foreground',
  error: 'border-rose-500/30 bg-surface text-foreground',
  default: 'border-border bg-surface text-foreground',
};

const iconMap = {
  success: <LuCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />,
  error: <LuCircleAlert className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />,
  default: <LuInfo className="h-4 w-4 shrink-0 text-muted" />,
};

export function ToastStack() {
  const { toasts, dismissToast } = useStore();

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed right-4 bottom-4 z-50 flex flex-col gap-2 print:hidden"
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm shadow-sm transition-all ${
            toneClasses[toast.tone] || toneClasses.default
          }`}
        >
          {iconMap[toast.tone] || iconMap.default}
          <span className="max-w-xs truncate font-medium">{toast.message}</span>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            className="ml-1 rounded p-0.5 text-muted hover:bg-subtle hover:text-foreground transition-colors cursor-pointer"
            aria-label="Dismiss notification"
          >
            <LuX className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
