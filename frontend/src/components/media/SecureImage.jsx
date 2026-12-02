import { useBlobImage } from '../../hooks/useBlobImage.js';

export function SecureImage({
  fetchBlob,
  enabled = true,
  deps = [],
  alt,
  missingText = 'No image available.',
  className = 'max-h-80 w-full rounded-xl border border-emerald-900/10 object-contain bg-[#F5F8F6]',
}) {
  const { objectUrl, loading, notFound, errorMessage } = useBlobImage(fetchBlob, enabled, deps);

  if (!enabled || notFound) {
    return (
      <div className="rounded-xl border border-dashed border-emerald-900/15 bg-[#F5F8F6] p-4 text-center text-xs text-slate-500">
        {missingText}
      </div>
    );
  }

  if (loading) {
    return (
      <div
        role="status"
        className="rounded-xl border border-emerald-900/10 bg-[#F5F8F6] p-6 text-center text-xs font-medium text-[#075B3D]"
      >
        Loading private image...
      </div>
    );
  }

  if (errorMessage) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800"
      >
        {errorMessage}
      </div>
    );
  }

  if (!objectUrl) {
    return null;
  }

  return <img src={objectUrl} alt={alt} className={className} />;
}
