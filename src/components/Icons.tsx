import type { ReactNode, SVGProps } from 'react';

interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  size?: number;
}

function Stroke({ size = 15, children, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

export function PlayIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M5 3.2 12.8 8 5 12.8Z" fill="currentColor" stroke="none" />
    </Stroke>
  );
}

export function PauseIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <rect x="4" y="3" width="3" height="10" fill="currentColor" stroke="none" />
      <rect x="9" y="3" width="3" height="10" fill="currentColor" stroke="none" />
    </Stroke>
  );
}

export function ResetIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M3.2 8a4.8 4.8 0 1 0 1.4-3.4" />
      <path d="M3 2.8v3.4h3.4" />
    </Stroke>
  );
}

export function BurstIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M4.5 2.5v4.2M8 2.5v6.6M11.5 2.5v4.2" />
      <circle cx="4.5" cy="10" r="1.35" fill="currentColor" stroke="none" />
      <circle cx="8" cy="12.3" r="1.35" fill="currentColor" stroke="none" />
      <circle cx="11.5" cy="10" r="1.35" fill="currentColor" stroke="none" />
    </Stroke>
  );
}

export function AudioOnIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M2 6h2.8L8.2 3v10L4.8 10H2Z" />
      <path d="M10.6 5.7a3.3 3.3 0 0 1 0 4.6M12.7 4.1a5.8 5.8 0 0 1 0 7.8" />
    </Stroke>
  );
}

export function AudioOffIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M2 6h2.8L8.2 3v10L4.8 10H2Z" />
      <path d="m10.8 6 3.4 4M14.2 6l-3.4 4" />
    </Stroke>
  );
}

export function RecordIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <circle cx="8" cy="8" r="4" fill="currentColor" stroke="none" />
    </Stroke>
  );
}

export function ShareIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M6.7 9.3 9.3 6.7" />
      <path d="M4.9 11.1 4 12a2.4 2.4 0 0 1-3.4-3.4l2.3-2.3a2.4 2.4 0 0 1 3.4 0" />
      <path d="m11.1 4.9.9-.9a2.4 2.4 0 0 1 3.4 3.4l-2.3 2.3a2.4 2.4 0 0 1-3.4 0" />
    </Stroke>
  );
}

export function GalleryIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <rect x="1.8" y="1.8" width="5" height="5" />
      <rect x="9.2" y="1.8" width="5" height="5" />
      <rect x="1.8" y="9.2" width="5" height="5" />
      <rect x="9.2" y="9.2" width="5" height="5" />
    </Stroke>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="m4 6 4 4 4-4" />
    </Stroke>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="m4 4 8 8M12 4l-8 8" />
    </Stroke>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <rect x="5.5" y="5.5" width="8" height="8" rx="0.8" />
      <path d="M3.5 10.5v-7a1 1 0 0 1 1-1h7" />
    </Stroke>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M3 4.5h10M6 4.5V2.8h4v1.7M4.5 4.5 5 13h6l.5-8.5M7 7v3.8M9 7v3.8" />
    </Stroke>
  );
}

export function LockIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <rect x="3.3" y="7" width="9.4" height="6.2" rx="0.8" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </Stroke>
  );
}

export function UnlockIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <rect x="3.3" y="7" width="9.4" height="6.2" rx="0.8" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 4.8-1" />
    </Stroke>
  );
}

export function DuplicateIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <rect x="5.2" y="5.2" width="8" height="8" rx="0.8" />
      <path d="M3.2 10.6V3.6a1 1 0 0 1 1-1h7" />
      <path d="M9.2 7.2v4M7.2 9.2h4" />
    </Stroke>
  );
}

export function DownloadIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M8 2v8M5 7l3 3 3-3M3 13.2h10" />
    </Stroke>
  );
}

export function UploadIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M8 10V2M5 5l3-3 3 3M3 13.2h10" />
    </Stroke>
  );
}

export function PanelRightIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <rect x="2" y="2.5" width="12" height="11" rx="0.8" />
      <path d="M10.4 2.5v11" />
    </Stroke>
  );
}

export function ArrowUpRightIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M4.2 11.8 11.8 4.2M6 4.2h5.8V10" />
    </Stroke>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="m3 8.4 3.1 3.1L13 4.6" />
    </Stroke>
  );
}

export function SlidersIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M2 4.2h7M12 4.2h2M2 11.8h2M7 11.8h7" />
      <circle cx="10.5" cy="4.2" r="1.5" />
      <circle cx="5.5" cy="11.8" r="1.5" />
    </Stroke>
  );
}

export function LinkIcon(props: IconProps) {
  return <ShareIcon {...props} />;
}

export function KeyboardIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <rect x="1.6" y="4" width="12.8" height="8" rx="1" />
      <path d="M4.2 6.6h.1M6.6 6.6h.1M9 6.6h.1M11.4 6.6h.1M5 9.4h6" />
    </Stroke>
  );
}
