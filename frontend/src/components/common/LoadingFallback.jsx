import "./SkeletonLoader.css";

const LoadingFallback = ({ embedded = false }) => {
  return (
    <div
      className={`ld-route-loader ${embedded ? "" : "ld-route-loader--fullscreen"}`}
      role="status"
      aria-live="polite"
    >
      {embedded && <div className="ld-route-loader__bar" aria-hidden="true" />}
      <div className="ld-route-loader__spinner" aria-hidden="true" />
      <span className="ld-route-loader__label">
        {embedded ? "Loading view..." : "Loading Guideline IQ..."}
      </span>
    </div>
  );
};

export default LoadingFallback;
