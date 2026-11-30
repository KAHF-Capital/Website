export default function BrandMark({ className = 'h-9 w-9' }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 bg-current ${className}`}
      style={{
        WebkitMask: 'url(/brand-mark.png) center / contain no-repeat',
        mask: 'url(/brand-mark.png) center / contain no-repeat'
      }}
    />
  );
}
