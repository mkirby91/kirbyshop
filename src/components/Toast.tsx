import { CheckCircle2, AlertCircle, Info } from 'lucide-react';

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'error';
}

export function ToastContainer({ toasts }: { toasts: ToastMessage[] }) {
  if (toasts.length === 0) return null;
  return (
    <div className="toast-container" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`}>
          {t.tone === 'success' && <CheckCircle2 size={20} />}
          {t.tone === 'error' && <AlertCircle size={20} />}
          {t.tone === 'info' && <Info size={20} />}
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}
