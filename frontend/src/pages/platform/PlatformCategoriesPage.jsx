import { useCallback, useEffect, useState } from 'react';
import { formatTimestamp } from '../../components/issues/StatusTimeline.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import {
  createGlobalCategory,
  deleteGlobalCategory,
  listGlobalCategories,
  updateGlobalCategory,
} from '../../services/platformService.js';

function validateGlobalCategoryFields(name, description) {
  const cleanedName = (name || '').trim();
  if (cleanedName.length < 2) {
    return 'Category name must be at least 2 characters long.';
  }
  if (cleanedName.length > 120) {
    return 'Category name must not exceed 120 characters.';
  }
  if (cleanedName.toLowerCase() === 'other') {
    return "The 'Other' category is reserved as a global system category.";
  }
  if ((description || '').trim().length > 500) {
    return 'Category description must not exceed 500 characters.';
  }
  return '';
}

export function PlatformCategoriesPage() {
  const { hasPermission } = useAuth();
  const canManageGlobalCategories = hasPermission('category:manage_global');

  const [includeInactive, setIncludeInactive] = useState(true);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(Boolean(canManageGlobalCategories));
  const [loadError, setLoadError] = useState('');

  // Create form state
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  // Row edit / toggle / delete state
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editIsActive, setEditIsActive] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [busyRowId, setBusyRowId] = useState(null);

  const [actionError, setActionError] = useState('');
  const [successBanner, setSuccessBanner] = useState('');

  const fetchCategories = useCallback(async () => {
    if (!canManageGlobalCategories) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError('');
    try {
      const rows = await listGlobalCategories({ include_inactive: includeInactive });
      setCategories(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setLoadError(err.userMessage || 'Unable to load global categories.');
      setCategories([]);
    } finally {
      setLoading(false);
    }
  }, [canManageGlobalCategories, includeInactive]);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  const handleCreate = async (event) => {
    event.preventDefault();
    if (!canManageGlobalCategories || creating) return;

    setCreateError('');
    setActionError('');
    setSuccessBanner('');

    const validationMsg = validateGlobalCategoryFields(newName, newDescription);
    if (validationMsg) {
      setCreateError(validationMsg);
      return;
    }

    setCreating(true);
    try {
      const created = await createGlobalCategory({
        name: newName,
        description: newDescription,
      });
      setNewName('');
      setNewDescription('');
      setSuccessBanner(`Global category "${created.name}" created.`);
      await fetchCategories();
    } catch (err) {
      setCreateError(err.userMessage || 'Unable to create global category.');
    } finally {
      setCreating(false);
    }
  };

  const startEdit = (category) => {
    if (category.is_other) return;
    setActionError('');
    setSuccessBanner('');
    setConfirmDeleteId(null);
    setEditingId(category.id);
    setEditName(category.name);
    setEditDescription(category.description || '');
    setEditIsActive(Boolean(category.is_active));
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditName('');
    setEditDescription('');
    setEditIsActive(true);
  };

  const handleSaveEdit = async (event, category) => {
    event.preventDefault();
    if (!canManageGlobalCategories || category.is_other || savingEdit) return;

    setActionError('');
    setSuccessBanner('');

    const validationMsg = validateGlobalCategoryFields(editName, editDescription);
    if (validationMsg) {
      setActionError(validationMsg);
      return;
    }

    setSavingEdit(true);
    try {
      const updated = await updateGlobalCategory(category.id, {
        name: editName,
        description: editDescription,
        is_active: editIsActive,
      });
      cancelEdit();
      setSuccessBanner(`Global category "${updated.name}" updated.`);
      await fetchCategories();
    } catch (err) {
      setActionError(err.userMessage || 'Unable to update global category.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleActive = async (category) => {
    if (!canManageGlobalCategories || category.is_other || busyRowId) return;

    setActionError('');
    setSuccessBanner('');
    setConfirmDeleteId(null);
    setBusyRowId(category.id);

    try {
      const updated = await updateGlobalCategory(category.id, {
        is_active: !category.is_active,
      });
      setSuccessBanner(
        `Global category "${updated.name}" is now ${updated.is_active ? 'active' : 'inactive'}.`,
      );
      await fetchCategories();
    } catch (err) {
      setActionError(err.userMessage || 'Unable to update category status.');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleDelete = async (category) => {
    if (!canManageGlobalCategories || category.is_other || busyRowId) return;

    setActionError('');
    setSuccessBanner('');
    setBusyRowId(category.id);

    try {
      const deleted = await deleteGlobalCategory(category.id);
      setConfirmDeleteId(null);
      setSuccessBanner(`Global category "${deleted.name}" was deleted.`);
      await fetchCategories();
    } catch (err) {
      setConfirmDeleteId(null);
      setActionError(err.userMessage || 'Unable to delete global category.');
    } finally {
      setBusyRowId(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <section className="rounded-2xl bg-gradient-to-r from-[#087A50] to-[#075B3D] p-6 text-white shadow-sm">
        <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-0.5 text-xs font-semibold uppercase tracking-wider text-[#FACC15]">
          Platform Administration
        </span>
        <h2 className="mt-2 text-2xl font-extrabold tracking-tight">Global Categories</h2>
        <p className="mt-1 text-sm text-emerald-50/90">
          Manage platform-wide issue categories shared by all organizations. The reserved{' '}
          &ldquo;Other&rdquo; system category is protected from renaming, deactivation, and
          deletion.
        </p>
      </section>

      {successBanner && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-[#075B3D]"
        >
          {successBanner}
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          {actionError}
        </div>
      )}

      {canManageGlobalCategories && (
        <section
          aria-label="Create global category"
          className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs sm:p-6"
        >
          <h3 className="text-base font-bold text-[#172B24]">Create Global Category</h3>
          <p className="mt-1 text-xs text-slate-500">
            Names must be unique across global categories (2–120 characters). &ldquo;Other&rdquo;
            is reserved.
          </p>

          {createError && (
            <div
              role="alert"
              className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
            >
              {createError}
            </div>
          )}

          <form onSubmit={handleCreate} className="mt-4 space-y-3" noValidate>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="global-cat-create-name"
                  className="mb-1 block text-xs font-semibold text-[#172B24]"
                >
                  Category Name
                </label>
                <input
                  id="global-cat-create-name"
                  type="text"
                  maxLength={120}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g., Public Transit"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                />
              </div>

              <div>
                <label
                  htmlFor="global-cat-create-desc"
                  className="mb-1 block text-xs font-semibold text-[#172B24]"
                >
                  Description (Optional)
                </label>
                <input
                  id="global-cat-create-desc"
                  type="text"
                  maxLength={500}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Short description for citizens and staff"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={creating}
                className="rounded-xl bg-[#FACC15] px-5 py-2 text-sm font-bold text-[#172B24] shadow-xs transition-colors hover:bg-yellow-300 disabled:opacity-60"
              >
                {creating ? 'Creating...' : 'Create Global Category'}
              </button>
            </div>
          </form>
        </section>
      )}

      <section
        aria-label="Global categories list"
        className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-xs space-y-4 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#172B24]">Global Category Directory</h3>
            <p className="text-xs text-slate-500">
              {canManageGlobalCategories
                ? `Showing ${categories.length} global categor${categories.length === 1 ? 'y' : 'ies'}. Referenced categories must be deactivated instead of deleted.`
                : 'Managing global categories requires category:manage_global permission.'}
            </p>
          </div>

          {canManageGlobalCategories && (
            <label className="inline-flex items-center gap-1.5 text-xs text-[#172B24] cursor-pointer">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
                className="rounded border-slate-300 text-[#087A50] focus:ring-[#087A50]"
              />
              <span>Include inactive</span>
            </label>
          )}
        </div>

        {!canManageGlobalCategories ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            You do not have <code className="font-mono">category:manage_global</code> permission.
          </div>
        ) : loading ? (
          <div className="py-8 text-center text-sm font-medium text-[#075B3D]" role="status">
            Loading global categories...
          </div>
        ) : loadError ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 p-4 flex flex-wrap items-center justify-between gap-3"
          >
            <p className="text-sm text-rose-800">{loadError}</p>
            <button
              type="button"
              onClick={fetchCategories}
              className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
            >
              Retry
            </button>
          </div>
        ) : categories.length === 0 ? (
          <div className="rounded-xl border border-dashed border-emerald-900/20 bg-[#F5F8F6] p-6 text-center text-sm text-slate-600">
            No global categories match the current filter.
          </div>
        ) : (
          <ul className="divide-y divide-slate-200">
            {categories.map((category) => {
              const isProtectedOther = Boolean(category.is_other);
              const canMutateRow = canManageGlobalCategories && !isProtectedOther;
              const isEditing = editingId === category.id;
              const isBusy = busyRowId === category.id;

              return (
                <li key={category.id} className="py-4 space-y-3">
                  {isEditing ? (
                    <form
                      onSubmit={(e) => handleSaveEdit(e, category)}
                      className="rounded-xl border border-emerald-900/15 bg-[#F5F8F6] p-4 space-y-3"
                      noValidate
                    >
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor={`edit-global-cat-name-${category.id}`}
                            className="mb-1 block text-xs font-semibold text-[#172B24]"
                          >
                            Edit Name
                          </label>
                          <input
                            id={`edit-global-cat-name-${category.id}`}
                            type="text"
                            maxLength={120}
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`edit-global-cat-desc-${category.id}`}
                            className="mb-1 block text-xs font-semibold text-[#172B24]"
                          >
                            Edit Description
                          </label>
                          <input
                            id={`edit-global-cat-desc-${category.id}`}
                            type="text"
                            maxLength={500}
                            value={editDescription}
                            onChange={(e) => setEditDescription(e.target.value)}
                            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#172B24] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editIsActive}
                            onChange={(e) => setEditIsActive(e.target.checked)}
                            className="rounded border-slate-300 text-[#087A50]"
                          />
                          <span>Active category</span>
                        </label>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={cancelEdit}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={savingEdit}
                            className="rounded-lg bg-[#087A50] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#075B3D] disabled:opacity-60"
                          >
                            {savingEdit ? 'Saving...' : 'Save Changes'}
                          </button>
                        </div>
                      </div>
                    </form>
                  ) : (
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-[#172B24]">{category.name}</span>

                          <span className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-800">
                            Global
                          </span>

                          {isProtectedOther && (
                            <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                              Reserved System
                            </span>
                          )}

                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                              category.is_active
                                ? 'border-emerald-200 bg-emerald-50 text-[#075B3D]'
                                : 'border-slate-200 bg-slate-100 text-slate-600'
                            }`}
                          >
                            {category.is_active ? 'Active' : 'Inactive'}
                          </span>
                        </div>

                        {category.description && (
                          <p className="text-sm text-slate-600">{category.description}</p>
                        )}
                        <p className="text-xs text-slate-400">
                          Created {formatTimestamp(category.created_at)}
                        </p>
                      </div>

                      {canMutateRow ? (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => startEdit(category)}
                            className="rounded-lg border border-emerald-900/15 bg-white px-3 py-1.5 text-xs font-semibold text-[#172B24] hover:bg-emerald-50 disabled:opacity-60"
                          >
                            Edit
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleActive(category)}
                            className="rounded-lg border border-emerald-900/15 bg-white px-3 py-1.5 text-xs font-semibold text-[#172B24] hover:bg-emerald-50 disabled:opacity-60"
                          >
                            {category.is_active ? 'Deactivate' : 'Activate'}
                          </button>

                          {confirmDeleteId === category.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDelete(category)}
                                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60"
                              >
                                {isBusy ? 'Deleting...' : 'Confirm Delete'}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setActionError('');
                                setConfirmDeleteId(category.id);
                              }}
                              className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-500 shrink-0">
                          Protected (cannot rename, deactivate, or delete)
                        </span>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
