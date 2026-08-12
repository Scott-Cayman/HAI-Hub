"use client";

import { useState } from "react";

export function EmployeeAvatar({ name, src, className = "", title }: { name: string; src?: string | null | undefined; className?: string; title?: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const initial = name.trim().slice(0, 1).toUpperCase() || "AI";
  return (
    <span className={`employee-portrait ${className}`} title={title ?? name} aria-label={name}>
      {src && failedSrc !== src ? <img src={src} alt={`${name}的头像`} onError={() => setFailedSrc(src)} /> : <b aria-hidden="true">{initial}</b>}
    </span>
  );
}
