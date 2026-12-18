import React from "react";
import "./SkeletonLoader.css";

const ShimmerBlock = ({ className = "", style }) => (
  <div className={`ld-skel ${className}`} style={style} aria-hidden="true" />
);

export const TableSkeleton = ({ rows = 6, columns = 6, showHeader = false }) => {
  return (
    <div className="w-full space-y-3 ld-skel-container">
      {showHeader && (
        <div className="flex justify-between items-center">
          <ShimmerBlock style={{ width: 200, height: 32 }} />
          <ShimmerBlock style={{ width: 130, height: 32 }} />
        </div>
      )}
      <div className="border border-[var(--ld-gray-border)] rounded-lg overflow-hidden bg-[var(--ld-surface)]">
        <div className="bg-[var(--ld-table-header-bg)] px-4 py-3 grid gap-4" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
          {[...Array(columns)].map((_, i) => (
            <div
              key={i}
              className="h-3 rounded bg-white/25"
              style={{ width: i === 0 ? "70%" : "60%" }}
            />
          ))}
        </div>
        <div className="divide-y divide-[var(--ld-gray-border)]">
          {[...Array(rows)].map((_, rowIdx) => (
            <div
              key={rowIdx}
              className="px-4 py-3.5 grid gap-4 items-center"
              style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
            >
              {[...Array(columns)].map((_, colIdx) => (
                <ShimmerBlock
                  key={colIdx}
                  style={{
                    height: 12,
                    width: colIdx === columns - 1 ? "55%" : `${68 + ((rowIdx + colIdx) % 3) * 10}%`,
                  }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const FormSkeleton = ({ items = 4 }) => {
  return (
    <div className="space-y-5 ld-skel-container">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {[...Array(items)].map((_, i) => (
          <div key={i} className="space-y-2">
            <ShimmerBlock style={{ width: 96, height: 11 }} />
            <ShimmerBlock style={{ width: "100%", height: 34 }} />
          </div>
        ))}
      </div>
    </div>
  );
};

export const CardSkeleton = ({ count = 3 }) => {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 ld-skel-container">
      {[...Array(count)].map((_, i) => (
        <div key={i} className="border border-[var(--ld-gray-border)] rounded-lg bg-[var(--ld-surface)] p-4 space-y-3">
          <div className="flex items-center gap-3">
            <ShimmerBlock className="ld-skel--circle shrink-0" style={{ width: 32, height: 32 }} />
            <ShimmerBlock style={{ width: "55%", height: 14 }} />
          </div>
          <ShimmerBlock style={{ width: "100%", height: 11 }} />
          <ShimmerBlock style={{ width: "80%", height: 11 }} />
        </div>
      ))}
    </div>
  );
};

export const DashboardSkeleton = () => {
  return (
    <div className="space-y-5 ld-skel-container">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <ShimmerBlock style={{ width: 220, height: 28 }} />
        <div className="flex items-center gap-2.5">
          <ShimmerBlock style={{ width: 148, height: 32 }} />
          <ShimmerBlock style={{ width: 160, height: 32 }} />
        </div>
      </div>

      <div className="flex items-center justify-between gap-4 border-b border-[var(--ld-gray-border)] pb-2.5">
        <div className="flex gap-2">
          <ShimmerBlock className="ld-skel--pill" style={{ width: 112, height: 30 }} />
          <ShimmerBlock className="ld-skel--pill" style={{ width: 120, height: 30 }} />
        </div>
        <ShimmerBlock style={{ width: 220, height: 32 }} />
      </div>

      <TableSkeleton rows={7} columns={6} />
    </div>
  );
};

export const IngestSkeleton = () => {
  return (
    <div className="space-y-4 ld-skel-container">
      <div className="flex justify-between items-center gap-3">
        <ShimmerBlock style={{ width: 210, height: 28 }} />
        <ShimmerBlock style={{ width: 132, height: 32 }} />
      </div>

      <div className="border border-[var(--ld-gray-border)] rounded-lg p-4 bg-[var(--ld-surface)] space-y-4">
        <ShimmerBlock style={{ width: 150, height: 14 }} />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="space-y-1.5">
              <ShimmerBlock style={{ width: 88, height: 10 }} />
              <ShimmerBlock style={{ width: "100%", height: 34 }} />
            </div>
          ))}
        </div>
      </div>

      <div className="border border-[var(--ld-gray-border)] rounded-lg p-4 bg-[var(--ld-surface)] space-y-3">
        <ShimmerBlock style={{ width: 170, height: 14 }} />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[...Array(4)].map((_, i) => (
            <ShimmerBlock key={i} style={{ width: "100%", height: 36 }} />
          ))}
        </div>
      </div>

      <div className="border-2 border-dashed border-[var(--ld-gray-border)] rounded-lg p-10 flex flex-col items-center justify-center gap-3 bg-[var(--ld-surface)]">
        <ShimmerBlock className="ld-skel--circle" style={{ width: 42, height: 42 }} />
        <ShimmerBlock style={{ width: 210, height: 14 }} />
        <ShimmerBlock style={{ width: 140, height: 11 }} />
      </div>
    </div>
  );
};

export const CompareSkeleton = () => {
  return (
    <div className="space-y-4 ld-skel-container">
      <div className="flex justify-between items-center gap-3">
        <ShimmerBlock style={{ width: 220, height: 28 }} />
        <div className="flex gap-2">
          <ShimmerBlock style={{ width: 110, height: 32 }} />
          <ShimmerBlock style={{ width: 165, height: 32 }} />
        </div>
      </div>

      <div className="border border-[var(--ld-gray-border)] rounded-lg p-4 bg-[var(--ld-surface)]">
        <FormSkeleton items={2} />
      </div>

      <TableSkeleton rows={6} columns={6} />
    </div>
  );
};

export const PromptsSkeleton = () => {
  return (
    <div className="space-y-5 ld-skel-container">
      <div className="border border-[var(--ld-gray-border)] rounded-lg bg-[var(--ld-surface)] p-5 space-y-6">
        <div className="flex gap-3 border-b border-[var(--ld-gray-border)] pb-3">
          <ShimmerBlock style={{ width: 120, height: 28 }} />
          <ShimmerBlock style={{ width: 120, height: 28 }} />
        </div>

        <div className="space-y-5">
          <div className="space-y-2">
            <ShimmerBlock style={{ width: 115, height: 12 }} />
            <ShimmerBlock style={{ width: "100%", height: 140 }} />
          </div>
          <div className="space-y-2">
            <ShimmerBlock style={{ width: 115, height: 12 }} />
            <ShimmerBlock style={{ width: "100%", height: 220 }} />
          </div>
        </div>

        <div className="flex justify-end gap-2.5 pt-2">
          <ShimmerBlock style={{ width: 140, height: 32 }} />
          <ShimmerBlock style={{ width: 128, height: 32 }} />
        </div>
      </div>
    </div>
  );
};

export const SettingsSkeleton = () => {
  return (
    <div className="max-w-screen-2xl mx-auto space-y-6 ld-skel-container">
      {[...Array(3)].map((_, i) => (
        <div key={i} className="border border-[var(--ld-gray-border)] rounded-lg bg-[var(--ld-surface)] p-5 space-y-5">
          <ShimmerBlock style={{ width: 240, height: 20 }} />
          <FormSkeleton items={2} />
        </div>
      ))}
      <div className="flex justify-end gap-2.5">
        <ShimmerBlock style={{ width: 100, height: 32 }} />
        <ShimmerBlock style={{ width: 148, height: 32 }} />
      </div>
    </div>
  );
};
