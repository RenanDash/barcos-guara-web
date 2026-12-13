import { useEffect, useId, useRef, useState } from 'react';
import SectionHeading from './SectionHeading';

function ManagementError({ message }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && !dialog.open) dialog.showModal();
    if (!isOpen && dialog.open) dialog.close();
  }, [isOpen]);

  if (typeof message !== 'string' || !message.trim()) return null;

  const openDialog = () => {
    setCopyStatus('');
    setIsOpen(true);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('failed');
    }
  };

  return (
    <>
      <div className="management-error-notice" role="alert">
        <span className="management-error">{message}</span>
        <button
          className="management-error__details"
          type="button"
          aria-label="Abrir detalhes do erro"
          title="Detalhes do erro"
          onClick={openDialog}
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M12 3.5 21 20H3l9-16.5Z" />
            <path d="M12 9v5m0 3h.01" />
          </svg>
        </button>
      </div>

      <dialog
        className="booking-dialog booking-dialog--closable management-error-dialog"
        ref={dialogRef}
        aria-labelledby={titleId}
        onCancel={(event) => {
          event.preventDefault();
          setIsOpen(false);
        }}
        onClose={() => setIsOpen(false)}
      >
        <div className="management-dialog__header">
          <div className="section-head">
            <SectionHeading
              id={titleId}
              label="Detalhes do erro"
              info="Copie esta mensagem para compartilhar ou guardar os detalhes."
              usePortal={false}
            >
              Detalhes do erro
            </SectionHeading>
          </div>
          <button
            className="booking-dialog__close"
            type="button"
            aria-label="Fechar detalhes do erro"
            onClick={() => setIsOpen(false)}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        <pre className="management-error-dialog__message">{message}</pre>
        {copyStatus === 'failed' && (
          <p className="management-error" role="alert">
            Não foi possível copiar automaticamente. Selecione a mensagem e copie manualmente.
          </p>
        )}
        <div className="dialog-actions">
          <button className="button button--primary" type="button" onClick={handleCopy}>
            {copyStatus === 'copied' ? 'Erro copiado' : 'Copiar erro'}
          </button>
        </div>
      </dialog>
    </>
  );
}

export default ManagementError;
