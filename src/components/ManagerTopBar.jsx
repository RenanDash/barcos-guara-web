import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import AccountMenu from './AccountMenu';
import ManagementError from './ManagementError';
import { updateManagerPassword } from '../data/supabaseData';

function ManagerTopBar({ client, onLogout, profileRequested = 0 }) {
  const passwordDialogRef = useRef(null);
  const [isPasswordChangeOpen, setIsPasswordChangeOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [isSavingPassword, setIsSavingPassword] = useState(false);

  useEffect(() => {
    const dialog = passwordDialogRef.current;
    if (!dialog) return;

    if (isPasswordChangeOpen && !dialog.open) dialog.showModal();
    if (!isPasswordChangeOpen && dialog.open) dialog.close();
  }, [isPasswordChangeOpen]);

  useEffect(() => {
    if (profileRequested > 0) {
      setPasswordError('');
      setIsPasswordChangeOpen(true);
    }
  }, [profileRequested]);

  const closePasswordForm = () => {
    setIsPasswordChangeOpen(false);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPasswordError('');
  };

  const changePassword = async (event) => {
    event.preventDefault();
    setPasswordError('');
    if (newPassword !== confirmPassword) {
      setPasswordError('As senhas não coincidem.');
      return;
    }

    setIsSavingPassword(true);
    try {
      await updateManagerPassword(currentPassword, newPassword);
      closePasswordForm();
    } catch (changeError) {
      setPasswordError(changeError.message);
    } finally {
      setIsSavingPassword(false);
    }
  };

  return (
    <>
      <header className="topbar manager-topbar--desktop">
        <div className="container topbar__inner customer-topbar__inner">
          <Link className="brand" to="/gerenciamento">
            <span className="brand__mark">⚓︎</span>
            <span>Táxi Náutico</span>
          </Link>
          <nav className="nav" aria-label="Conta do gerente">
            <AccountMenu
              name={client.name}
              onSignOut={onLogout}
              closeOnAction
              signOutLabel="Sair da conta"
            >
              <button
                className="account-menu__action"
                type="button"
                aria-haspopup="dialog"
                aria-controls="manager-password-change-dialog"
                onClick={() => {
                  setPasswordError('');
                  setIsPasswordChangeOpen(true);
                }}
              >
                Trocar senha
              </button>
            </AccountMenu>
          </nav>
        </div>
      </header>

      <dialog
        className="booking-dialog booking-dialog--closable manager-password-dialog"
        id="manager-password-change-dialog"
        ref={passwordDialogRef}
        aria-labelledby="manager-password-change-title"
        onCancel={(event) => {
          event.preventDefault();
          closePasswordForm();
        }}
        onClose={closePasswordForm}
      >
        <div className="management-dialog__header">
          <div className="section-head">
            <h2 id="manager-password-change-title">Alterar senha</h2>
          </div>
          <button
            className="booking-dialog__close"
            type="button"
            aria-label="Fechar diálogo de alteração de senha"
            onClick={closePasswordForm}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        <form className="manager-password-dialog__form" onSubmit={changePassword}>
          <label>
            Senha atual
            <input
              type="password"
              name="managerCurrentPassword"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              required
            />
          </label>
          <label>
            Nova senha
            <input
              type="password"
              name="managerNewPassword"
              autoComplete="new-password"
              minLength={8}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              required
            />
          </label>
          <label>
            Confirmar nova senha
            <input
              type="password"
              name="managerConfirmPassword"
              autoComplete="new-password"
              minLength={8}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              required
            />
          </label>
          {passwordError && <ManagementError message={passwordError} />}
          <button
            className="button button--primary manager-password-dialog__save"
            type="submit"
            disabled={isSavingPassword}
          >
            {isSavingPassword ? 'Salvando...' : 'Salvar senha'}
          </button>
          <p className="manager-password-dialog__hint">
            Se esquecer a senha, solicite uma redefinição ao responsável pelo gerenciamento.
          </p>
        </form>
      </dialog>
    </>
  );
}

export default ManagerTopBar;
