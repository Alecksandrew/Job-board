"use client";

export interface ConfirmationNoticeProps {
  title: string;
  description: string;
}

export function ConfirmationNotice({ title, description }: ConfirmationNoticeProps) {
  return (
    <div
      role="status"
      className="flex flex-col gap-1.5 border border-status-success-stroke bg-status-success-soft p-4"
    >
      <p className="type-label text-status-success">{title}</p>
      <p className="text-xs leading-5 text-fg-secondary">{description}</p>
    </div>
  );
}
