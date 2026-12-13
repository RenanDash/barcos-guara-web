function LoadingScreen({ message = 'Carregando...', inline = false }) {
  return (
    <div className={`app-loading${inline ? ' app-loading--inline' : ''}`} role="status" aria-live="polite">
      <span className="app-loading__spinner" aria-hidden="true">
        <span className="app-loading__anchor">⚓︎</span>
      </span>
      <span>{message}</span>
    </div>
  );
}

export default LoadingScreen;
