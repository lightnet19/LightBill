import { AlertTriangle } from 'lucide-react';

/** Why a save failed, inside the dialog: the page's own notice is hidden behind it. */
export default function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div className="alert alert-error text-xs mb-3" role="alert">
      <AlertTriangle size={14} />
      <span>{message}</span>
    </div>
  );
}
