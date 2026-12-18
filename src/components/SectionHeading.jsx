import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

function SectionHeading({
  as: Heading = 'h2',
  id,
  label,
  children,
  info,
  showInfo = true,
  usePortal = true,
}) {
  const infoId = useId();
  const triggerRef = useRef(null);
  const contentRef = useRef(null);
  const [isInfoOpen, setIsInfoOpen] = useState(false);
  const [position, setPosition] = useState(null);

  useLayoutEffect(() => {
    if (!isInfoOpen || !usePortal) return undefined;

    const updatePosition = () => {
      const trigger = triggerRef.current;
      const content = contentRef.current;
      if (!trigger || !content) return;

      const triggerRect = trigger.getBoundingClientRect();
      const contentRect = content.getBoundingClientRect();
      const margin = 16;
      const width = Math.min(340, window.innerWidth - margin * 2);
      const left = Math.max(
        margin,
        Math.min(triggerRect.left, window.innerWidth - width - margin),
      );
      let top = triggerRect.bottom + 8;
      if (top + contentRect.height > window.innerHeight - margin) {
        top = Math.max(margin, triggerRect.top - contentRect.height - 8);
      }

      setPosition({ top, left, width });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isInfoOpen, usePortal]);

  useEffect(() => {
    if (!isInfoOpen) return undefined;

    const closeOnOutsidePointer = (event) => {
      if (
        !triggerRef.current?.contains(event.target)
        && !contentRef.current?.contains(event.target)
      ) {
        setIsInfoOpen(false);
      }
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') {
        setIsInfoOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', closeOnOutsidePointer);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [isInfoOpen]);

  const contentStyle = position
    ? {
      top: `${position.top}px`,
      left: `${position.left}px`,
      width: `${position.width}px`,
    }
    : { top: '-9999px' };

  return (
    <div className="section-head__title-row">
      <Heading id={id}>{children}</Heading>
      {showInfo && (
        <>
          <button
            className="section-info__trigger"
            type="button"
            ref={triggerRef}
            aria-label={`Mostrar informação sobre ${label}`}
            aria-expanded={isInfoOpen}
            aria-describedby={isInfoOpen ? infoId : undefined}
            onClick={() => setIsInfoOpen((isOpen) => !isOpen)}
          >
            <svg className="section-info__icon" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 11v5" />
              <circle className="section-info__icon-dot" cx="12" cy="7.5" r="0.7" />
            </svg>
          </button>
          {isInfoOpen && (usePortal
            ? createPortal(
              <div
                className="section-info__content"
                id={infoId}
                ref={contentRef}
                role="tooltip"
                style={contentStyle}
              >
                {info}
              </div>,
              document.body,
            )
            : (
              <div
                className="section-info__content section-info__content--local"
                id={infoId}
                ref={contentRef}
                role="tooltip"
              >
                {info}
              </div>
            ))}
        </>
      )}
    </div>
  );
}

export default SectionHeading;
