import { useEffect, useState } from 'react';

export function useBlobImage(fetchBlob, enabled = true, deps = []) {
  const [objectUrl, setObjectUrl] = useState(null);
  const [loading, setLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let cancelled = false;
    let createdUrl = null;

    if (!enabled || typeof fetchBlob !== 'function') {
      setObjectUrl(null);
      setLoading(false);
      setNotFound(false);
      setErrorMessage('');
      return () => {
        cancelled = true;
      };
    }

    setLoading(true);
    setNotFound(false);
    setErrorMessage('');

    fetchBlob()
      .then((blob) => {
        if (cancelled) return;
        if (!blob) {
          setNotFound(true);
          setObjectUrl(null);
          return;
        }
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
      })
      .catch((err) => {
        if (cancelled) return;
        const status = err?.response?.status ?? err?.normalized?.status;
        if (status === 404) {
          setNotFound(true);
          setObjectUrl(null);
          setErrorMessage('');
        } else {
          setObjectUrl(null);
          setErrorMessage(err?.userMessage || 'Unable to load private image.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ...deps]);

  return { objectUrl, loading, notFound, errorMessage };
}
