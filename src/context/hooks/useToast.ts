import { useCallback, useState } from 'react';
import { ToastMessage } from '../../components/common/ToastContainer';
import { newClientId } from '../contextUtils';

export type ShowToastFn = (
  message: string,
  type?: 'success' | 'error' | 'warning' | 'info',
  title?: string,
  duration?: number
) => void;

export function useToast() {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast: ShowToastFn = useCallback(
    (
      message: string,
      type: 'success' | 'error' | 'warning' | 'info' = 'info',
      title?: string,
      duration: number = 3500
    ) => {
      const id = newClientId('toast');
      const newToast: ToastMessage = { id, message, type, title, duration };
      setToasts((prev) => [...prev, newToast]);

      if (duration > 0) {
        setTimeout(() => {
          dismissToast(id);
        }, duration);
      }
    },
    [dismissToast]
  );

  return { toasts, dismissToast, showToast };
}
