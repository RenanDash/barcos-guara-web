import { useEffect, useId, useRef, useState } from 'react';

function AccountMenu({
  name,
  onSignOut,
  onClose,
  wide = false,
  closeOnAction = false,
  signOutLabel = 'Sair',
  children,
}) {
  const menuRef = useRef(null);
  const buttonRef = useRef(null);
  const menuId = useId();
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (!isOpen) return undefined;

    const closeMenu = () => {
      setIsOpen(false);
      onClose?.();
    };
    const closeOnOutsidePointer = (event) => {
      if (!menuRef.current?.contains(event.target)) closeMenu();
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') {
        closeMenu();
        buttonRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', closeOnOutsidePointer);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [isOpen, onClose]);

  const closeMenu = () => {
    setIsOpen(false);
    onClose?.();
  };

  return (
    <div className="account-menu" ref={menuRef}>
      <button
        className="button button--secondary account-menu__button"
        type="button"
        ref={buttonRef}
        onClick={() => {
          if (isOpen) closeMenu();
          else setIsOpen(true);
        }}
        aria-label={`Opções da conta de ${name}`}
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
      >
        <svg className="account-menu__icon" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="8" r="3.25" />
          <path d="M5.5 20a6.5 6.5 0 0 1 13 0" />
        </svg>
        <span className="account-menu__name">{name}</span>
      </button>
      {isOpen && (
        <div
          className={`account-menu__options${wide ? ' account-menu__options--wide' : ''}`}
          id={menuId}
          onClick={(event) => {
            if (
              closeOnAction
              && event.target instanceof Element
              && event.target.closest('.account-menu__action')
            ) {
              closeMenu();
            }
          }}
        >
          {children}
          <button
            className="account-menu__logout"
            type="button"
            onClick={() => {
              closeMenu();
              onSignOut();
            }}
          >
            {signOutLabel}
          </button>
        </div>
      )}
    </div>
  );
}

export default AccountMenu;
