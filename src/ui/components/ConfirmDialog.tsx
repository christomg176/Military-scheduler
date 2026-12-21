import { useState, type ReactNode } from 'react';
import { el } from '../../i18n/el';
import { Button } from './Button';
import { Modal } from './Modal';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  /** When set, the user must type this exact word before confirming. */
  requireText?: string;
  requireTextLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({ open, title, children, confirmLabel = el.common.confirm, danger, requireText, requireTextLabel, busy, onConfirm, onCancel }: ConfirmDialogProps) {
  const [typed, setTyped] = useState('');
  const blocked = !!requireText && typed.trim() !== requireText;
  const close = () => {
    setTyped('');
    onCancel();
  };
  return (
    <Modal
      open={open}
      onClose={close}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={busy}>{el.common.cancel}</Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            disabled={blocked || busy}
            onClick={() => {
              setTyped('');
              onConfirm();
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {children}
        {requireText && (
          <label className="block">
            <span className="mb-1 block text-sm font-medium">{requireTextLabel}</span>
            <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </label>
        )}
      </div>
    </Modal>
  );
}
