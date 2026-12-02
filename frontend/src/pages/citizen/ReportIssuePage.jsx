import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LocationPickerMap } from '../../components/map/LocationPickerMap.jsx';
import { isValidCoordinate } from '../../components/map/PublicIssueMap.jsx';
import { createCitizenIssue } from '../../services/citizenService.js';
import {
  listPublicOrgCategories,
  listPublicOrganizations,
} from '../../services/publicService.js';
import { validateImageFile } from '../../utils/imageValidation.js';

export function ReportIssuePage() {
  const navigate = useNavigate();
  const photoInputRef = useRef(null);

  const [organizations, setOrganizations] = useState([]);
  const [orgsLoading, setOrgsLoading] = useState(true);
  const [orgsError, setOrgsError] = useState('');

  const [organizationId, setOrganizationId] = useState('');
  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);

  const [categoryId, setCategoryId] = useState('');
  const [customCategoryLabel, setCustomCategoryLabel] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [locationLabel, setLocationLabel] = useState('');
  const [photoFile, setPhotoFile] = useState(null);
  const [photoError, setPhotoError] = useState('');

  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const selectedOrg = useMemo(
    () => organizations.find((org) => org.id === organizationId) || null,
    [organizations, organizationId],
  );

  const selectedCategory = useMemo(
    () => categories.find((cat) => cat.id === categoryId) || null,
    [categories, categoryId],
  );

  useEffect(() => {
    let cancelled = false;
    setOrgsLoading(true);
    listPublicOrganizations({ page: 1, page_size: 100 })
      .then((list) => {
        if (!cancelled) {
          setOrganizations(list);
          setOrgsError('');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setOrgsError(err.userMessage || 'Unable to load active organizations.');
        }
      })
      .finally(() => {
        if (!cancelled) setOrgsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!organizationId) {
      setCategories([]);
      setCategoryId('');
      setCustomCategoryLabel('');
      setCategoriesLoading(false);
      return () => {
        cancelled = true;
      };
    }

    setCategoriesLoading(true);
    listPublicOrgCategories(organizationId)
      .then((list) => {
        if (!cancelled) {
          setCategories(list);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setCategories([]);
          setErrorMessage(err.userMessage || 'Unable to load organization categories.');
        }
      })
      .finally(() => {
        if (!cancelled) setCategoriesLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [organizationId]);

  const handleOrganizationChange = (nextOrgId) => {
    setOrganizationId(nextOrgId);
    setCategoryId('');
    setCustomCategoryLabel('');
    const nextOrg = organizations.find((o) => o.id === nextOrgId);
    if (nextOrg && isValidCoordinate(nextOrg.center_lat, nextOrg.center_lng)) {
      setLatitude(String(nextOrg.center_lat));
      setLongitude(String(nextOrg.center_lng));
    }
  };

  const handleCategoryChange = (nextCategoryId) => {
    setCategoryId(nextCategoryId);
    const nextCat = categories.find((c) => c.id === nextCategoryId);
    if (!nextCat?.is_other) {
      setCustomCategoryLabel('');
    }
  };

  const handlePhotoChange = async (event) => {
    setPhotoError('');
    const file = event.target.files?.[0] || null;
    if (!file) {
      setPhotoFile(null);
      return;
    }

    const result = await validateImageFile(file);
    if (!result.valid) {
      setPhotoFile(null);
      setPhotoError(result.error);
      return;
    }

    setPhotoFile(file);
  };

  const handleClearPhoto = () => {
    setPhotoFile(null);
    setPhotoError('');
    if (photoInputRef.current) {
      photoInputRef.current.value = '';
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (isSubmitting) return;
    setErrorMessage('');

    if (!organizationId) {
      setErrorMessage('Please select an organization.');
      return;
    }
    if (!categoryId) {
      setErrorMessage('Please select an issue category.');
      return;
    }

    const cleanedTitle = title.trim();
    if (cleanedTitle.length < 3 || cleanedTitle.length > 200) {
      setErrorMessage('Issue title must be between 3 and 200 characters.');
      return;
    }

    const cleanedDescription = description.trim();
    if (cleanedDescription.length < 10 || cleanedDescription.length > 5000) {
      setErrorMessage('Issue description must be between 10 and 5000 characters.');
      return;
    }

    const cleanedLocationLabel = locationLabel.trim();
    if (cleanedLocationLabel.length > 255) {
      setErrorMessage('Location label cannot exceed 255 characters.');
      return;
    }

    const cleanedCustomLabel = customCategoryLabel.trim();
    if (cleanedCustomLabel.length > 120) {
      setErrorMessage('Custom category label cannot exceed 120 characters.');
      return;
    }

    const numLat = latitude === '' ? NaN : Number(latitude);
    const numLng = longitude === '' ? NaN : Number(longitude);
    if (!isValidCoordinate(numLat, numLng)) {
      setErrorMessage(
        'Please select or enter valid coordinates (latitude -90..90, longitude -180..180).',
      );
      return;
    }

    if (photoError) {
      setErrorMessage(photoError);
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await createCitizenIssue({
        organization_id: organizationId,
        category_id: categoryId,
        custom_category_label: selectedCategory?.is_other ? cleanedCustomLabel : null,
        title: cleanedTitle,
        description: cleanedDescription,
        latitude: numLat,
        longitude: numLng,
        location_label: cleanedLocationLabel || null,
        photo: photoFile,
      });
      navigate(`/citizen/issues/${created.id}`, {
        replace: true,
        state: { createdSuccess: true },
      });
    } catch (err) {
      setErrorMessage(err.userMessage || 'Unable to submit issue report.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <section className="rounded-2xl bg-gradient-to-r from-[#087A50] to-[#075B3D] p-6 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-0.5 text-xs font-semibold uppercase tracking-wider text-[#FACC15]">
              New Citizen Report
            </span>
            <h2 className="mt-2 text-2xl font-extrabold tracking-tight">Report an Issue</h2>
            <p className="mt-1 text-sm text-emerald-50/90">
              Submit a civic or campus maintenance issue to any participating organization.
            </p>
          </div>
          <Link
            to="/citizen"
            className="rounded-xl border border-white/40 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/20"
          >
            Back to My Issues
          </Link>
        </div>
      </section>

      {orgsError && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          {orgsError}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          {errorMessage}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs sm:p-7 space-y-6"
        noValidate
      >
        {/* 1. Organization & Category */}
        <div className="space-y-4">
          <div className="flex items-center gap-2 border-b border-emerald-900/10 pb-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#087A50] text-xs font-bold text-white">
              1
            </span>
            <h3 className="text-sm font-bold text-[#172B24]">Organization &amp; Category</h3>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="report-org" className="block text-sm font-semibold text-[#172B24]">
                Organization
              </label>
              <select
                id="report-org"
                required
                disabled={orgsLoading || isSubmitting}
                value={organizationId}
                onChange={(e) => handleOrganizationChange(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
              >
                <option value="">
                  {orgsLoading ? 'Loading organizations...' : 'Select an organization'}
                </option>
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name} ({org.type})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="report-category" className="block text-sm font-semibold text-[#172B24]">
                Category
              </label>
              <select
                id="report-category"
                required
                disabled={!organizationId || categoriesLoading || isSubmitting}
                value={categoryId}
                onChange={(e) => handleCategoryChange(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20 disabled:bg-slate-100 disabled:text-slate-500"
              >
                <option value="">
                  {!organizationId
                    ? 'Select organization first'
                    : categoriesLoading
                      ? 'Loading categories...'
                      : 'Select a category'}
                </option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {selectedCategory?.is_other && (
            <div>
              <label
                htmlFor="report-custom-category"
                className="block text-sm font-semibold text-[#172B24]"
              >
                Custom Category Label (optional, max 120 chars)
              </label>
              <input
                id="report-custom-category"
                type="text"
                maxLength={120}
                disabled={isSubmitting}
                value={customCategoryLabel}
                onChange={(e) => setCustomCategoryLabel(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                placeholder="e.g., Damaged cycle stand"
              />
            </div>
          )}
        </div>

        {/* 2. Issue Details */}
        <div className="space-y-4">
          <div className="flex items-center gap-2 border-b border-emerald-900/10 pb-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#087A50] text-xs font-bold text-white">
              2
            </span>
            <h3 className="text-sm font-bold text-[#172B24]">Issue Details</h3>
          </div>

          <div>
            <label htmlFor="report-title" className="block text-sm font-semibold text-[#172B24]">
              Title (3–200 characters)
            </label>
            <input
              id="report-title"
              type="text"
              required
              maxLength={200}
              disabled={isSubmitting}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
              placeholder="Broken streetlight near North Gate"
            />
          </div>

          <div>
            <label
              htmlFor="report-description"
              className="block text-sm font-semibold text-[#172B24]"
            >
              Description (10–5000 characters)
            </label>
            <textarea
              id="report-description"
              rows={4}
              required
              maxLength={5000}
              disabled={isSubmitting}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
              placeholder="Describe the exact issue, severity, and nearby landmarks..."
            />
          </div>

          <div>
            <label
              htmlFor="report-location-label"
              className="block text-sm font-semibold text-[#172B24]"
            >
              Location Label (optional, max 255 chars)
            </label>
            <input
              id="report-location-label"
              type="text"
              maxLength={255}
              disabled={isSubmitting}
              value={locationLabel}
              onChange={(e) => setLocationLabel(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
              placeholder="Block B Entrance Walkway"
            />
          </div>
        </div>

        {/* 3. Pin Exact Location */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 border-b border-emerald-900/10 pb-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#087A50] text-xs font-bold text-white">
              3
            </span>
            <h3 className="text-sm font-bold text-[#172B24]">Pin Exact Location</h3>
          </div>
          <LocationPickerMap
            latitude={latitude}
            longitude={longitude}
            centerLat={selectedOrg?.center_lat ?? null}
            centerLng={selectedOrg?.center_lng ?? null}
            onChange={(nextLat, nextLng) => {
              setLatitude(nextLat);
              setLongitude(nextLng);
            }}
            disabled={isSubmitting}
          />
        </div>

        {/* 4. Evidence Photo */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 border-b border-emerald-900/10 pb-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#087A50] text-xs font-bold text-white">
              4
            </span>
            <h3 className="text-sm font-bold text-[#172B24]">Evidence Photo</h3>
          </div>

          <div className="rounded-2xl border-2 border-dashed border-[#087A50]/25 bg-[#F5F8F6] p-4 sm:p-5">
            <label htmlFor="report-photo" className="block text-sm font-semibold text-[#172B24]">
              Evidence Photo (optional — .jpg, .jpeg, .png, .webp, max 5 MB)
            </label>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <input
                ref={photoInputRef}
                id="report-photo"
                type="file"
                accept=".jpg,.jpeg,.png,.webp"
                disabled={isSubmitting}
                onChange={handlePhotoChange}
                className="block flex-1 text-sm text-slate-600 file:mr-3 file:rounded-lg file:border file:border-[#087A50]/25 file:bg-white file:px-3.5 file:py-2 file:text-xs file:font-semibold file:text-[#075B3D] hover:file:bg-emerald-50"
              />
              {(photoFile || photoError) && (
                <button
                  type="button"
                  onClick={handleClearPhoto}
                  disabled={isSubmitting}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Clear Photo
                </button>
              )}
            </div>
            {photoFile && !photoError && (
              <p className="mt-2 text-xs font-semibold text-[#075B3D]">
                Selected: {photoFile.name} ({Math.max(1, Math.round(photoFile.size / 1024))} KB)
              </p>
            )}
            {photoError && (
              <p role="alert" className="mt-2 text-xs font-medium text-rose-700">
                {photoError}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-emerald-900/10 pt-4">
          <Link
            to="/citizen"
            className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-xl bg-[#FACC15] px-6 py-2.5 text-sm font-bold text-[#172B24] shadow-sm transition-colors hover:bg-yellow-300 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? 'Submitting Report...' : 'Submit Issue Report'}
          </button>
        </div>
      </form>
    </div>
  );
}
