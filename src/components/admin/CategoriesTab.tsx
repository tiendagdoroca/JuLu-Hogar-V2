import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  Eye,
  EyeOff,
  FolderTree,
  Loader2,
  Package,
  Pencil,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { BottomSheet, OptionPickerSheet } from '../BottomSheet';
import {
  buildCategoryCascadeDeletePlan,
  buildCategoryTree,
  canDeleteCategory,
  getCategoryDeleteBlockers,
  getCategoryDescendantIds,
  getCategoryDisplayInfo,
  getValidMoveTargetCategories,
} from '../../lib/categories';
import { buildCloudinaryUrl } from '../../lib/cloudinary';
import { FIELD_LIMITS, isValidSlug, slugify } from '../../lib/format';
import { parseIntegerInput, sanitizeIntegerInput } from '../../lib/numericInput';
import { clearLastHero } from '../../lib/heroStorage';
import {
  CategoryCascadeBlockedError,
  createCategoryAdmin,
  deleteCategoryAdmin,
  deleteCategoryCascadeAdmin,
  moveProductsToCategoryAdmin,
  setCategoryHeroProductAdmin,
  updateCategoryAdmin,
} from '../../services/storeService';
import type { Category, InventoryItem, Product, Promo } from '../../types/store';

interface CategoriesTabProps {
  categories: Category[];
  products: Product[];
  inventory: InventoryItem[];
  promos: Promo[];
  onRefresh: () => Promise<void>;
  onNotify: (message: string, tone?: 'ok' | 'error') => void;
}

export function CategoriesTab({
  categories,
  products,
  inventory,
  promos,
  onRefresh,
  onNotify,
}: CategoriesTabProps) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [orderText, setOrderText] = useState('0');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingParentId, setEditingParentId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [initialFormState, setInitialFormState] = useState({
    name: '',
    slug: '',
    orderText: '0',
    active: true,
    parentId: null as string | null,
  });
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deleteStep, setDeleteStep] = useState<'default' | 'cascade-preview' | 'cascade-confirm'>('default');
  const [returnToParentId, setReturnToParentId] = useState<string | null>(null);
  const [moveTargetCategoryId, setMoveTargetCategoryId] = useState('');
  const [movePickerOpen, setMovePickerOpen] = useState(false);
  const [movingProducts, setMovingProducts] = useState(false);
  const [deletingCategory, setDeletingCategory] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [heroPickerCatId, setHeroPickerCatId] = useState<string | null>(null);
  const [collapsedParentIds, setCollapsedParentIds] = useState<Set<string>>(() => new Set());

  const formId = 'category-editor-form';

  const tree = buildCategoryTree(categories, { includeOrphansAsRoot: true });
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  const productCountByCat = new Map<string, number>();
  for (const p of products) {
    productCountByCat.set(p.categoryId, (productCountByCat.get(p.categoryId) ?? 0) + 1);
  }

  const toggleCollapse = (parentId: string) => {
    setCollapsedParentIds((prev) => {
      const next = new Set(prev);
      if (next.has(parentId)) {
        next.delete(parentId);
      } else {
        next.add(parentId);
      }
      return next;
    });
  };

  const handleOpenCreateRoot = () => {
    const rootCount = tree.filter((node) => !node.parent.parentId).length;
    const nextOrderText = String(rootCount);
    setEditingId(null);
    setEditingParentId(null);
    setName('');
    setSlug('');
    setSlugTouched(false);
    setOrderText(nextOrderText);
    setActive(true);
    setInitialFormState({
      name: '',
      slug: '',
      orderText: nextOrderText,
      active: true,
      parentId: null,
    });
    setFormOpen(true);
  };

  const handleOpenCreateSubcategory = (parent: Category, siblingCount: number) => {
    const nextOrderText = String(siblingCount);
    setCollapsedParentIds((prev) => {
      if (!prev.has(parent.id)) return prev;
      const next = new Set(prev);
      next.delete(parent.id);
      return next;
    });
    setEditingId(null);
    setEditingParentId(parent.id);
    setName('');
    setSlug('');
    setSlugTouched(false);
    setOrderText(nextOrderText);
    setActive(true);
    setInitialFormState({
      name: '',
      slug: '',
      orderText: nextOrderText,
      active: true,
      parentId: parent.id,
    });
    setFormOpen(true);
  };

  const handleStartEdit = (cat: Category) => {
    const nextOrderText = String(cat.order);
    const parentId = cat.parentId ?? null;
    setEditingId(cat.id);
    setEditingParentId(parentId);
    setName(cat.name);
    setSlug(cat.slug);
    setSlugTouched(true);
    setOrderText(nextOrderText);
    setActive(cat.active);
    setInitialFormState({
      name: cat.name,
      slug: cat.slug,
      orderText: nextOrderText,
      active: cat.active,
      parentId,
    });
    setFormOpen(true);
  };

  const handleCloseForm = () => {
    setFormOpen(false);
  };

  const isDirty =
    name !== initialFormState.name ||
    slug !== initialFormState.slug ||
    orderText !== initialFormState.orderText ||
    active !== initialFormState.active;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanSlug = slugify(slug || cleanName);
    const parsedOrder = Math.min(FIELD_LIMITS.categoryMaxOrder, parseIntegerInput(orderText));

    if (!cleanName) {
      onNotify(
        editingParentId
          ? 'Ingresá el nombre de la subcategoría.'
          : 'Ingresá el nombre de la categoría.',
        'error'
      );
      return;
    }
    if (!isValidSlug(cleanSlug, FIELD_LIMITS.categorySlug)) {
      onNotify('El enlace (slug) no es válido.', 'error');
      return;
    }

    setSaving(true);
    try {
      if (editingId) {
        await updateCategoryAdmin(editingId, {
          name: cleanName,
          slug: cleanSlug,
          order: parsedOrder,
          active,
          parentId: editingParentId ?? null,
        });
      } else {
        await createCategoryAdmin({
          name: cleanName,
          slug: cleanSlug,
          order: parsedOrder,
          active,
          ...(editingParentId ? { parentId: editingParentId } : {}),
        });
      }
      setFormOpen(false);
      onNotify('Cambios aplicados');
      await onRefresh();
    } catch {
      onNotify(
        editingParentId
          ? 'No se pudo guardar la subcategoría.'
          : 'No se pudo guardar la categoría.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (cat: Category) => {
    setBusyId(cat.id);
    try {
      await updateCategoryAdmin(cat.id, {
        name: cat.name,
        slug: cat.slug,
        order: cat.order,
        active: !cat.active,
        parentId: cat.parentId ?? null,
      });
      await onRefresh();
      onNotify('Cambios aplicados');
    } catch {
      onNotify('No se pudo actualizar la categoría.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const openDeleteSheet = (catId: string, parentToReturn: string | null = null) => {
    const validTargets = getValidMoveTargetCategories(catId, categories);
    setDeleteTargetId(catId);
    setDeleteStep('default');
    setReturnToParentId(parentToReturn);
    setMoveTargetCategoryId(validTargets[0]?.id ?? '');
    setMovePickerOpen(false);
  };

  const closeDeleteSheet = () => {
    if (movingProducts || deletingCategory) return;
    setMovePickerOpen(false);
    setDeleteTargetId(null);
    setDeleteStep('default');
    setReturnToParentId(null);
    setMoveTargetCategoryId('');
  };

  const handleMoveBlockedProducts = async (cat: Category, targetCatId: string) => {
    const blockers = getCategoryDeleteBlockers(cat.id, categories, products);
    const validTargets = getValidMoveTargetCategories(cat.id, categories);
    const targetCat = validTargets.find((c) => c.id === targetCatId);

    if (!targetCat) {
      onNotify('Seleccioná una categoría destino válida.', 'error');
      return;
    }
    if (blockers.products.length === 0) return;

    setMovingProducts(true);
    try {
      const movedCount = await moveProductsToCategoryAdmin(
        blockers.products.map((p) => p.id),
        targetCat.id
      );
      await onRefresh();
      const targetLabel = getCategoryDisplayInfo(targetCat.id, categoryMap).fullLabel || targetCat.name;
      onNotify(
        movedCount === 1
          ? `Se movió 1 producto a "${targetLabel}".`
          : `Se movieron ${movedCount} productos a "${targetLabel}".`
      );
    } catch {
      onNotify('No se pudieron mover los productos a la categoría destino.', 'error');
    } finally {
      setMovingProducts(false);
    }
  };

  const handleConfirmDelete = async (cat: Category) => {
    const check = canDeleteCategory(cat.id, categories, products);
    if (!check.allowed) {
      onNotify(
        check.reason === 'has_subcategories'
          ? 'Eliminá sus subcategorías antes de borrar esta categoría.'
          : 'Mové sus productos a otra categoría antes de borrarla.',
        'error'
      );
      return;
    }
    setDeletingCategory(true);
    setBusyId(cat.id);
    try {
      await deleteCategoryAdmin(cat.id);
      await onRefresh();
      onNotify(cat.parentId ? 'Subcategoría eliminada.' : 'Categoría eliminada.');
      if (returnToParentId && categories.some((c) => c.id === returnToParentId)) {
        const validTargets = getValidMoveTargetCategories(returnToParentId, categories);
        setDeleteTargetId(returnToParentId);
        setDeleteStep('default');
        setReturnToParentId(null);
        setMoveTargetCategoryId(validTargets[0]?.id ?? '');
      } else {
        setDeleteTargetId(null);
        setDeleteStep('default');
        setReturnToParentId(null);
        setMoveTargetCategoryId('');
      }
    } catch {
      onNotify('No se pudo eliminar la categoría.', 'error');
    } finally {
      setDeletingCategory(false);
      setBusyId(null);
    }
  };

  const handleConfirmCascadeDelete = async (cat: Category) => {
    setDeletingCategory(true);
    setBusyId(cat.id);
    try {
      const result = await deleteCategoryCascadeAdmin(cat.id);
      clearLastHero();
      await onRefresh();
      onNotify(
        `Eliminado: ${result.deletedCategoriesCount} ${result.deletedCategoriesCount === 1 ? 'categoría' : 'categorías'}, ${result.deletedProductsCount} ${result.deletedProductsCount === 1 ? 'producto' : 'productos'} y ${result.deletedInventoryCount} ${result.deletedInventoryCount === 1 ? 'registro' : 'registros'} de stock.`
      );
      if (
        returnToParentId &&
        returnToParentId !== cat.id &&
        categories.some((c) => c.id === returnToParentId)
      ) {
        const validTargets = getValidMoveTargetCategories(returnToParentId, categories);
        setDeleteTargetId(returnToParentId);
        setDeleteStep('default');
        setReturnToParentId(null);
        setMoveTargetCategoryId(validTargets[0]?.id ?? '');
      } else {
        setDeleteTargetId(null);
        setDeleteStep('default');
        setReturnToParentId(null);
        setMoveTargetCategoryId('');
      }
    } catch (err) {
      if (err instanceof CategoryCascadeBlockedError) {
        setDeleteStep('default');
        onNotify(err.message, 'error');
      } else {
        onNotify('No se pudo completar el borrado con productos incluidos.', 'error');
      }
    } finally {
      setDeletingCategory(false);
      setBusyId(null);
    }
  };

  const handleSelectHeroProduct = async (catId: string, selectedProductId: string) => {
    setBusyId(catId);
    try {
      const targetIds = getCategoryDescendantIds(categories, catId);
      await setCategoryHeroProductAdmin(targetIds, selectedProductId || null);
      clearLastHero();
      await onRefresh();
      onNotify('Cambios aplicados');
    } catch {
      onNotify('No se pudo actualizar el producto en portada.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const editingParentCategory = editingParentId
    ? categoryMap.get(editingParentId) ?? null
    : null;

  const sheetTitle = editingId
    ? editingParentId
      ? 'Editar subcategoría'
      : 'Editar categoría'
    : editingParentId
      ? 'Nueva subcategoría'
      : 'Nueva categoría';

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-end">
        <button
          type="button"
          onClick={handleOpenCreateRoot}
          className="h-11 px-4 rounded-xl bg-[#F3F4F1] text-[#0B0D0C] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90"
        >
          <Plus className="w-4 h-4" />
          <span>Nueva categoría</span>
        </button>
      </div>

      {categories.length === 0 ? (
        <div className="rounded-2xl border border-white/8 bg-[#131614] py-16 px-6 text-center">
          <p className="text-sm text-[#A1A8A3]">Todavía no creaste categorías.</p>
        </div>
      ) : (
        <div className="rounded-2xl border border-white/10 bg-[#131614] overflow-hidden divide-y divide-white/8">
          {tree.map(({ parent, subcategories }) => {
            const directCount = productCountByCat.get(parent.id) ?? 0;
            const descendantIds = new Set(getCategoryDescendantIds(categories, parent.id));
            const totalWithSubsCount = products.filter((p) =>
              descendantIds.has(p.categoryId)
            ).length;
            const activeProducts = products.filter(
              (p) => descendantIds.has(p.categoryId) && p.active
            );
            const hasAnyFeaturedInCat = products.some(
              (p) => descendantIds.has(p.categoryId) && p.featured
            );
            const currentHeroProduct = activeProducts.find((p) => p.featured) ?? null;
            const isBusy = busyId === parent.id;
            const isCollapsed = collapsedParentIds.has(parent.id);
            const hasSubcategories = subcategories.length > 0;
            const deleteCheck = canDeleteCategory(parent.id, categories, products);
            const deleteBlockedTitle =
              deleteCheck.reason === 'has_subcategories'
                ? 'Ver subcategorías y productos antes de eliminar'
                : deleteCheck.reason === 'has_products'
                  ? 'Mover productos antes de eliminar'
                  : 'Eliminar categoría';

            return (
              <div key={parent.id} className="px-5 py-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {hasSubcategories && (
                      <button
                        type="button"
                        onClick={() => toggleCollapse(parent.id)}
                        aria-expanded={!isCollapsed}
                        aria-label={
                          isCollapsed
                            ? `Expandir subcategorías de ${parent.name}`
                            : `Plegar subcategorías de ${parent.name}`
                        }
                        className="mt-0.5 w-7 h-7 rounded-lg border border-white/10 bg-white/4 flex items-center justify-center text-[#C3CBC5] hover:text-[#F3F4F1] hover:bg-white/10 shrink-0 transition-colors"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </button>
                    )}

                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-base font-semibold text-[#F3F4F1] truncate">
                          {parent.name}
                        </span>
                        <span className="text-xs text-[#A1A8A3] tabular-nums">
                          {parent.active ? 'Visible' : 'Oculta'}
                        </span>
                        {hasSubcategories && (
                          <span className="text-[11px] font-medium text-[#C3CBC5] bg-white/6 px-2 py-0.5 rounded-md tabular-nums">
                            {subcategories.length}{' '}
                            {subcategories.length === 1 ? 'subcategoría' : 'subcategorías'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#A1A8A3] tabular-nums">
                        /{parent.slug} · Orden {parent.order} · {directCount}{' '}
                        {directCount === 1 ? 'producto directo' : 'productos directos'}
                        {hasSubcategories ? ` (${totalWithSubsCount} en total)` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!parent.parentId && (
                      <button
                        type="button"
                        onClick={() => handleOpenCreateSubcategory(parent, subcategories.length)}
                        className="h-9 px-3 rounded-full border border-white/12 bg-white/5 hover:bg-white/12 text-xs font-semibold text-[#F3F4F1] inline-flex items-center gap-1.5 transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Agregar subcategoría</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleActive(parent)}
                      title={parent.active ? 'Ocultar categoría' : 'Mostrar categoría'}
                      className="w-9 h-9 rounded-full border border-white/10 bg-white/4 flex items-center justify-center text-[#C3CBC5] hover:text-[#F3F4F1] hover:bg-white/10 disabled:opacity-40"
                    >
                      {parent.active ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartEdit(parent)}
                      title="Editar"
                      className="w-9 h-9 rounded-full border border-white/10 bg-white/4 flex items-center justify-center text-[#C3CBC5] hover:text-[#F3F4F1] hover:bg-white/10"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => openDeleteSheet(parent.id)}
                      title={deleteBlockedTitle}
                      aria-label={`Eliminar ${parent.name}`}
                      className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors ${
                        deleteCheck.allowed
                          ? 'border-white/10 bg-white/4 text-red-300 hover:bg-red-500/15'
                          : 'border-amber-400/25 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                      }`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2.5 border-t border-white/6">
                  <span className="text-xs font-semibold text-[#C3CBC5] shrink-0">
                    Producto en portada
                  </span>
                  <div className="flex items-center gap-2 sm:w-72">
                    <button
                      type="button"
                      disabled={isBusy || (activeProducts.length === 0 && !hasAnyFeaturedInCat)}
                      onClick={() => setHeroPickerCatId(parent.id)}
                      aria-haspopup="dialog"
                      aria-expanded={heroPickerCatId === parent.id}
                      className="w-full h-10 px-3 rounded-xl bg-[#0B0D0C] border border-white/12 hover:border-white/28 text-xs font-medium text-[#F3F4F1] disabled:opacity-50 flex items-center justify-between gap-2 text-left transition-colors"
                    >
                      <span className="truncate">
                        {activeProducts.length === 0 && !hasAnyFeaturedInCat
                          ? 'Sin productos activos'
                          : currentHeroProduct?.name ?? 'Ninguno'}
                      </span>
                      <ChevronDown className="w-4 h-4 text-[#A1A8A3] shrink-0" />
                    </button>
                    {isBusy && (
                      <Loader2 className="w-4 h-4 animate-spin text-[#A1A8A3] shrink-0" />
                    )}
                  </div>
                </div>

                {hasSubcategories && !isCollapsed && (
                  <div className="mt-3 ml-2 sm:ml-4 pl-3.5 sm:pl-4 border-l-2 border-white/12 space-y-2.5">
                    {subcategories.map((sub) => {
                      const subCount = productCountByCat.get(sub.id) ?? 0;
                      const subBusy = busyId === sub.id;
                      const subDeleteCheck = canDeleteCategory(sub.id, categories, products);
                      const subDeleteTitle =
                        subDeleteCheck.reason === 'has_products'
                          ? 'Mover productos antes de eliminar'
                          : 'Eliminar subcategoría';

                      return (
                        <div
                          key={sub.id}
                          className="rounded-xl border border-white/8 bg-[#0B0D0C]/70 px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            <CornerDownRight className="w-3.5 h-3.5 text-[#A1A8A3] shrink-0 mt-1" />
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-[#F3F4F1] truncate">
                                  {sub.name}
                                </span>
                                <span className="text-[11px] text-[#A1A8A3]">
                                  {sub.active ? 'Visible' : 'Oculta'}
                                </span>
                              </div>
                              <p className="text-[11px] text-[#A1A8A3] tabular-nums">
                                /{sub.slug} · Orden {sub.order} · {subCount}{' '}
                                {subCount === 1 ? 'producto' : 'productos'}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                            <button
                              type="button"
                              disabled={subBusy}
                              onClick={() => handleToggleActive(sub)}
                              title={
                                sub.active ? 'Ocultar subcategoría' : 'Mostrar subcategoría'
                              }
                              className="w-8 h-8 rounded-full border border-white/10 bg-white/4 flex items-center justify-center text-[#C3CBC5] hover:text-[#F3F4F1] hover:bg-white/10 disabled:opacity-40"
                            >
                              {sub.active ? (
                                <Eye className="w-3.5 h-3.5" />
                              ) : (
                                <EyeOff className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStartEdit(sub)}
                              title="Editar subcategoría"
                              className="w-8 h-8 rounded-full border border-white/10 bg-white/4 flex items-center justify-center text-[#C3CBC5] hover:text-[#F3F4F1] hover:bg-white/10"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => openDeleteSheet(sub.id)}
                              title={subDeleteTitle}
                              aria-label={`Eliminar ${sub.name}`}
                              className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors ${
                                subDeleteCheck.allowed
                                  ? 'border-white/10 bg-white/4 text-red-300 hover:bg-red-500/15'
                                  : 'border-amber-400/25 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                              }`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {(() => {
        const pickerCat = heroPickerCatId
          ? categories.find((c) => c.id === heroPickerCatId) ?? null
          : null;
        const pickerIds = pickerCat
          ? new Set(getCategoryDescendantIds(categories, pickerCat.id))
          : new Set<string>();
        const pickerProducts = pickerCat
          ? products.filter((p) => pickerIds.has(p.categoryId) && p.active)
          : [];
        const pickerCurrent = pickerProducts.find((p) => p.featured) ?? null;

        return (
          <OptionPickerSheet
            open={Boolean(pickerCat)}
            onClose={() => setHeroPickerCatId(null)}
            title={
              pickerCat ? `Portada · ${pickerCat.name}` : 'Producto en portada'
            }
            variant="dark"
            zIndexClass="z-[70]"
            selectedValue={pickerCurrent?.id ?? ''}
            onSelect={(val) => {
              if (pickerCat) {
                void handleSelectHeroProduct(pickerCat.id, val);
              }
            }}
            options={[
              { value: '', label: 'Ninguno' },
              ...pickerProducts.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
        );
      })()}

      <BottomSheet
        open={formOpen}
        onClose={handleCloseForm}
        title={sheetTitle}
        variant="dark"
        zIndexClass="z-[70]"
        confirmClose={isDirty}
        bodyClassName="px-5 py-4"
        footer={
          <div className="px-5 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-white/10 bg-[#131614]">
            <button
              type="submit"
              form={formId}
              disabled={saving}
              className="w-full h-11 rounded-xl bg-[#F3F4F1] text-[#0B0D0C] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : editingId ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              <span>{editingId ? 'Guardar' : 'Agregar'}</span>
            </button>
          </div>
        }
      >
        <form id={formId} onSubmit={handleSubmit} className="space-y-4">
          {editingParentCategory && (
            <div className="rounded-xl border border-white/10 bg-white/4 px-3.5 py-2.5 text-xs text-[#C3CBC5]">
              Categoría principal:{' '}
              <span className="font-semibold text-[#F3F4F1]">
                {editingParentCategory.name}
              </span>
            </div>
          )}

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-[#C3CBC5]">Nombre</span>
            <input
              type="text"
              required
              maxLength={FIELD_LIMITS.categoryName}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!slugTouched) setSlug(slugify(e.target.value));
              }}
              placeholder={
                editingParentId ? 'Ej. Ventiladores de pie' : 'Ej. Ventiladores'
              }
              className="w-full h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1]"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-[#C3CBC5]">Enlace (slug)</span>
            <input
              type="text"
              required
              maxLength={FIELD_LIMITS.categorySlug}
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(slugify(e.target.value));
              }}
              placeholder={editingParentId ? 'ventiladores-de-pie' : 'ventiladores'}
              className="w-full h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm font-mono text-[#F3F4F1]"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-[#C3CBC5]">Orden</span>
            <input
              type="text"
              inputMode="numeric"
              value={orderText}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setOrderText(sanitizeIntegerInput(e.target.value))}
              className="w-full h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm tabular-nums text-[#F3F4F1]"
            />
          </label>

          <label className="inline-flex items-center gap-2 text-xs text-[#C3CBC5] cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="w-4 h-4 accent-[#D5E0D7]"
            />
            <span>Visible en la tienda</span>
          </label>
        </form>
      </BottomSheet>

      {(() => {
        const deleteCat = deleteTargetId ? categoryMap.get(deleteTargetId) ?? null : null;
        const blockers = deleteCat
          ? getCategoryDeleteBlockers(deleteCat.id, categories, products)
          : { subcategories: [] as Category[], products: [] as Product[], canDelete: false };
        const cascadePlan = deleteCat
          ? buildCategoryCascadeDeletePlan(
              deleteCat.id,
              categories,
              products,
              inventory,
              promos
            )
          : null;
        const validMoveTargets = deleteCat
          ? getValidMoveTargetCategories(deleteCat.id, categories)
          : [];
        const validMoveTargetIds = new Set(validMoveTargets.map((c) => c.id));
        const effectiveMoveTargetId = validMoveTargetIds.has(moveTargetCategoryId)
          ? moveTargetCategoryId
          : validMoveTargets[0]?.id ?? '';
        const selectedMoveTarget = effectiveMoveTargetId
          ? categoryMap.get(effectiveMoveTargetId) ?? null
          : null;
        const selectedMoveLabel = selectedMoveTarget
          ? getCategoryDisplayInfo(selectedMoveTarget.id, categoryMap).fullLabel ||
            selectedMoveTarget.name
          : '';
        const returnParentCat =
          returnToParentId && categoryMap.has(returnToParentId)
            ? categoryMap.get(returnToParentId) ?? null
            : null;
        const deleteItemLabel = deleteCat?.parentId ? 'subcategoría' : 'categoría';
        const effectiveStep = blockers.canDelete ? 'default' : deleteStep;

        const sheetTitle = deleteCat
          ? effectiveStep === 'cascade-confirm'
            ? 'Confirmación final'
            : effectiveStep === 'cascade-preview'
              ? 'Borrar con productos'
              : `Eliminar ${deleteItemLabel}`
          : 'Eliminar categoría';

        const isCascadeBlocked =
          Boolean(cascadePlan && cascadePlan.reservedBlockers.length > 0);

        return (
          <>
            <BottomSheet
              open={Boolean(deleteCat)}
              onClose={closeDeleteSheet}
              title={sheetTitle}
              variant="dark"
              zIndexClass="z-[75]"
              disableBackdropBlur
              bodyClassName="px-5 py-4 space-y-4"
              footer={
                deleteCat ? (
                  <div className="px-5 pt-3.5 pb-[max(1.25rem,env(safe-area-inset-bottom))] border-t border-white/10 bg-[#131614] flex flex-col gap-2.5">
                    {blockers.canDelete ? (
                      <>
                        <button
                          type="button"
                          disabled={deletingCategory}
                          onClick={() => void handleConfirmDelete(deleteCat)}
                          className="w-full h-14 shrink-0 px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
                        >
                          {deletingCategory ? (
                            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          ) : (
                            <Trash2 className="w-4 h-4 shrink-0" />
                          )}
                          <span>Confirmar eliminación</span>
                        </button>
                        <button
                          type="button"
                          disabled={deletingCategory}
                          onClick={closeDeleteSheet}
                          className="w-full h-14 shrink-0 px-4 rounded-xl border border-white/12 bg-white/5 text-sm font-semibold text-[#F3F4F1] hover:bg-white/10 disabled:opacity-50 transition-colors"
                        >
                          Cancelar
                        </button>
                      </>
                    ) : effectiveStep === 'cascade-preview' ? (
                      <>
                        <button
                          type="button"
                          disabled={deletingCategory || isCascadeBlocked}
                          onClick={() => setDeleteStep('cascade-confirm')}
                          className="w-full h-14 shrink-0 px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-45 transition-colors"
                        >
                          <Trash2 className="w-4 h-4 shrink-0" />
                          <span>Continuar con el borrado</span>
                        </button>
                        <button
                          type="button"
                          disabled={deletingCategory}
                          onClick={() => setDeleteStep('default')}
                          className="w-full h-14 shrink-0 px-4 rounded-xl border border-white/12 bg-white/5 text-sm font-semibold text-[#F3F4F1] hover:bg-white/10 disabled:opacity-50 transition-colors"
                        >
                          Volver
                        </button>
                      </>
                    ) : effectiveStep === 'cascade-confirm' ? (
                      <>
                        <button
                          type="button"
                          disabled={deletingCategory || isCascadeBlocked}
                          onClick={() => void handleConfirmCascadeDelete(deleteCat)}
                          className="w-full h-14 shrink-0 px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-45 transition-colors"
                        >
                          {deletingCategory ? (
                            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          ) : (
                            <Trash2 className="w-4 h-4 shrink-0" />
                          )}
                          <span>Eliminar todo definitivamente</span>
                        </button>
                        <button
                          type="button"
                          disabled={deletingCategory}
                          onClick={() => setDeleteStep('cascade-preview')}
                          className="w-full h-14 shrink-0 px-4 rounded-xl border border-white/12 bg-white/5 text-sm font-semibold text-[#F3F4F1] hover:bg-white/10 disabled:opacity-50 transition-colors"
                        >
                          Cancelar
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={movingProducts || deletingCategory || isCascadeBlocked}
                          onClick={() => setDeleteStep('cascade-preview')}
                          className="w-full h-14 shrink-0 px-4 rounded-xl border border-red-500/35 bg-red-500/12 hover:bg-red-500/20 text-red-100 text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-45 transition-colors"
                        >
                          <Trash2 className="w-4 h-4 shrink-0" />
                          <span>Borrar con productos incluidos</span>
                        </button>
                        <button
                          type="button"
                          disabled={movingProducts || deletingCategory}
                          onClick={closeDeleteSheet}
                          className="w-full h-14 shrink-0 px-4 rounded-xl border border-white/12 bg-white/5 text-sm font-semibold text-[#F3F4F1] hover:bg-white/10 disabled:opacity-50 transition-colors"
                        >
                          Cerrar
                        </button>
                      </>
                    )}
                  </div>
                ) : null
              }
            >
              {deleteCat && (
                <>
                  {returnParentCat && effectiveStep === 'default' && (
                    <button
                      type="button"
                      disabled={movingProducts || deletingCategory}
                      onClick={() => openDeleteSheet(returnParentCat.id, null)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C3CBC5] hover:text-[#F3F4F1] disabled:opacity-50"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Volver a {returnParentCat.name}</span>
                    </button>
                  )}

                  <div className="rounded-xl border border-white/10 bg-[#0B0D0C] px-3.5 py-3">
                    <p className="text-[11px] uppercase tracking-wider text-[#A1A8A3]">
                      {deleteItemLabel === 'subcategoría'
                        ? 'Subcategoría seleccionada'
                        : 'Categoría seleccionada'}
                    </p>
                    <p className="font-display text-base font-bold text-[#F3F4F1] truncate mt-0.5">
                      {getCategoryDisplayInfo(deleteCat.id, categoryMap).fullLabel ||
                        deleteCat.name}
                    </p>
                    <p className="text-xs text-[#A1A8A3] tabular-nums">
                      /{deleteCat.slug}
                    </p>
                  </div>

                  {blockers.canDelete ? (
                    <div className="rounded-2xl border border-red-500/25 bg-red-500/10 p-4 space-y-1.5">
                      <p className="text-sm font-semibold text-red-100">
                        ¿Confirmás eliminar «{deleteCat.name}»?
                      </p>
                      <p className="text-xs text-red-200/85 leading-relaxed">
                        No tiene productos ni subcategorías asociadas. Esta acción es
                        permanente y no se puede deshacer.
                      </p>
                    </div>
                  ) : effectiveStep === 'cascade-preview' && cascadePlan ? (
                    <div className="space-y-4">
                      <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-3.5 space-y-1.5">
                        <p className="text-xs font-semibold text-red-100">
                          Se va a eliminar todo lo listado a continuación:
                        </p>
                        <ul className="text-xs text-red-100/90 space-y-1 tabular-nums">
                          <li>
                            • {cascadePlan.categoryIds.length}{' '}
                            {cascadePlan.categoryIds.length === 1
                              ? deleteItemLabel
                              : 'categorías (incluye subcategorías)'}
                          </li>
                          <li>
                            • {cascadePlan.products.length}{' '}
                            {cascadePlan.products.length === 1
                              ? 'producto'
                              : 'productos'}
                          </li>
                          <li>
                            • {cascadePlan.inventoryProductIds.length}{' '}
                            {cascadePlan.inventoryProductIds.length === 1
                              ? 'registro de stock (inventory)'
                              : 'registros de stock (inventory)'}
                          </li>
                          {cascadePlan.affectedPromos.length > 0 && (
                            <li>
                              • Se quitarán estos productos de{' '}
                              {cascadePlan.affectedPromos.length}{' '}
                              {cascadePlan.affectedPromos.length === 1
                                ? 'promo'
                                : 'promos'}
                            </li>
                          )}
                          {cascadePlan.featuredProductIds.length > 0 && (
                            <li>
                              • Se quitarán {cascadePlan.featuredProductIds.length}{' '}
                              {cascadePlan.featuredProductIds.length === 1
                                ? 'producto destacado'
                                : 'productos destacados'}{' '}
                              de portada
                            </li>
                          )}
                        </ul>
                      </div>

                      <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/8 px-3.5 py-2.5 text-xs text-emerald-100 leading-relaxed">
                        El historial de pedidos no se borra: todos los documentos de
                        pedidos se conservan intactos.
                      </div>

                      {cascadePlan.subcategories.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="text-xs font-semibold text-[#F3F4F1] flex items-center gap-1.5">
                            <FolderTree className="w-3.5 h-3.5 text-red-300" />
                            <span>
                              Subcategorías a borrar ({cascadePlan.subcategories.length})
                            </span>
                          </h3>
                          <div className="rounded-2xl border border-white/10 bg-[#0B0D0C] divide-y divide-white/8 overflow-hidden">
                            {cascadePlan.subcategories.map((sub) => (
                              <div key={sub.id} className="px-3.5 py-2.5">
                                <p className="text-sm font-medium text-[#F3F4F1] truncate">
                                  {sub.name}
                                </p>
                                <p className="text-[11px] text-[#A1A8A3]">/{sub.slug}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {cascadePlan.products.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="text-xs font-semibold text-[#F3F4F1] flex items-center gap-1.5">
                            <Package className="w-3.5 h-3.5 text-red-300" />
                            <span>
                              Productos a borrar ({cascadePlan.products.length})
                            </span>
                          </h3>
                          <div className="rounded-2xl border border-white/10 bg-[#0B0D0C] divide-y divide-white/8 overflow-hidden">
                            {cascadePlan.products.map((prod) => {
                              const rawUrl = prod.images[0]?.secureUrl ?? '';
                              const thumbUrl = rawUrl
                                ? buildCloudinaryUrl(rawUrl, 160)
                                : '';
                              const catLabel =
                                categoryMap.get(prod.categoryId)?.name ?? '';
                              return (
                                <div
                                  key={prod.id}
                                  className="px-3.5 py-2.5 flex items-center gap-3"
                                >
                                  <div className="w-9 h-9 rounded-lg border border-white/10 bg-white/5 overflow-hidden shrink-0 flex items-center justify-center">
                                    {thumbUrl ? (
                                      <img
                                        src={thumbUrl}
                                        alt=""
                                        loading="lazy"
                                        decoding="async"
                                        className="w-full h-full object-contain"
                                      />
                                    ) : (
                                      <Package className="w-4 h-4 text-[#A1A8A3]" />
                                    )}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-sm font-medium text-[#F3F4F1] truncate">
                                      {prod.name}
                                    </p>
                                    <p className="text-[11px] text-[#A1A8A3] truncate">
                                      {catLabel}
                                      {prod.featured ? ' · En portada' : ''}
                                    </p>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {cascadePlan.affectedPromos.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="text-xs font-semibold text-[#F3F4F1]">
                            Promos a actualizar ({cascadePlan.affectedPromos.length})
                          </h3>
                          <div className="rounded-2xl border border-white/10 bg-[#0B0D0C] divide-y divide-white/8 overflow-hidden">
                            {cascadePlan.affectedPromos.map((pr) => (
                              <div key={pr.promoId} className="px-3.5 py-2.5">
                                <p className="text-xs font-semibold text-[#F3F4F1] truncate">
                                  {pr.promoName}
                                </p>
                                <p className="text-[11px] text-[#A1A8A3] tabular-nums">
                                  Se quitarán {pr.removedProductIds.length}{' '}
                                  {pr.removedProductIds.length === 1
                                    ? 'producto'
                                    : 'productos'}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : effectiveStep === 'cascade-confirm' && cascadePlan ? (
                    <div className="rounded-2xl border border-red-500/40 bg-red-500/15 p-4 space-y-2.5">
                      <div className="flex items-start gap-2.5">
                        <ShieldAlert className="w-5 h-5 text-red-300 shrink-0 mt-0.5" />
                        <div className="space-y-1.5">
                          <p className="text-sm font-bold text-red-100">
                            Segunda confirmación obligatoria
                          </p>
                          <p className="text-xs text-red-100/90 leading-relaxed">
                            Vas a eliminar definitivamente «{deleteCat.name}»,{' '}
                            {cascadePlan.subcategories.length}{' '}
                            {cascadePlan.subcategories.length === 1
                              ? 'subcategoría'
                              : 'subcategorías'}
                            , {cascadePlan.products.length}{' '}
                            {cascadePlan.products.length === 1
                              ? 'producto'
                              : 'productos'}{' '}
                            y {cascadePlan.inventoryProductIds.length}{' '}
                            {cascadePlan.inventoryProductIds.length === 1
                              ? 'registro'
                              : 'registros'}{' '}
                            de stock. Esta acción no se puede deshacer.
                          </p>
                          <p className="text-xs text-emerald-100/90 leading-relaxed">
                            El historial de pedidos se conserva sin cambios.
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 p-3.5 flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                        <p className="text-xs text-amber-100 leading-relaxed">
                          Todavía no se puede eliminar sola porque tiene elementos
                          asociados. Podés mover los productos a otra categoría o usar
                          «Borrar con productos incluidos».
                        </p>
                      </div>

                      {isCascadeBlocked && cascadePlan && (
                        <div className="rounded-2xl border border-red-500/35 bg-red-500/12 p-3.5 space-y-2">
                          <div className="flex items-start gap-2">
                            <ShieldAlert className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
                            <p className="text-xs font-semibold text-red-100 leading-relaxed">
                              «Borrar con productos incluidos» está bloqueado porque
                              hay stock reservado en pedidos sin entregar ni cancelar:
                            </p>
                          </div>
                          <ul className="text-xs text-red-100/90 space-y-1 pl-6 list-disc tabular-nums">
                            {cascadePlan.reservedBlockers.map((blocker) => (
                              <li key={blocker.productId}>
                                <span className="font-semibold">
                                  {blocker.productName}
                                </span>{' '}
                                ({blocker.reserved}{' '}
                                {blocker.reserved === 1 ? 'unidad reservada' : 'unidades reservadas'})
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {blockers.subcategories.length > 0 && (
                        <div className="space-y-2.5">
                          <div className="flex items-center gap-2">
                            <FolderTree className="w-4 h-4 text-amber-300 shrink-0" />
                            <h3 className="text-xs font-semibold text-[#F3F4F1]">
                              Subcategorías ({blockers.subcategories.length})
                            </h3>
                          </div>
                          <p className="text-xs text-[#A1A8A3] leading-relaxed">
                            Eliminá estas subcategorías antes de borrar la categoría
                            principal.
                          </p>
                          <div className="rounded-2xl border border-white/10 bg-[#0B0D0C] divide-y divide-white/8 overflow-hidden">
                            {blockers.subcategories.map((sub) => {
                              const subProdCount = productCountByCat.get(sub.id) ?? 0;
                              return (
                                <div
                                  key={sub.id}
                                  className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <p className="text-sm font-semibold text-[#F3F4F1] truncate">
                                      {sub.name}
                                    </p>
                                    <p className="text-[11px] text-[#A1A8A3] tabular-nums">
                                      /{sub.slug} · {subProdCount}{' '}
                                      {subProdCount === 1 ? 'producto' : 'productos'}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={movingProducts || deletingCategory}
                                    onClick={() => openDeleteSheet(sub.id, deleteCat.id)}
                                    className="h-8 px-3 rounded-lg border border-white/12 bg-white/6 hover:bg-white/12 text-[11px] font-semibold text-[#F3F4F1] inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
                                  >
                                    <span>Gestionar</span>
                                    <ArrowRight className="w-3 h-3" />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {blockers.products.length > 0 && (
                        <div className="space-y-3">
                          <div className="flex items-center gap-2">
                            <Package className="w-4 h-4 text-amber-300 shrink-0" />
                            <h3 className="text-xs font-semibold text-[#F3F4F1]">
                              Productos asignados ({blockers.products.length})
                            </h3>
                          </div>
                          <p className="text-xs text-[#A1A8A3] leading-relaxed">
                            Mové estos productos a otra categoría para que ninguno
                            quede sin categoría antes de eliminar.
                          </p>

                          <div className="rounded-2xl border border-white/10 bg-[#0B0D0C] divide-y divide-white/8 overflow-hidden">
                            {blockers.products.map((prod) => {
                              const rawUrl = prod.images[0]?.secureUrl ?? '';
                              const thumbUrl = rawUrl
                                ? buildCloudinaryUrl(rawUrl, 160)
                                : '';
                              return (
                                <div
                                  key={prod.id}
                                  className="px-3.5 py-2.5 flex items-center gap-3"
                                >
                                  <div className="w-9 h-9 rounded-lg border border-white/10 bg-white/5 overflow-hidden shrink-0 flex items-center justify-center">
                                    {thumbUrl ? (
                                      <img
                                        src={thumbUrl}
                                        alt=""
                                        loading="lazy"
                                        decoding="async"
                                        className="w-full h-full object-contain"
                                      />
                                    ) : (
                                      <Package className="w-4 h-4 text-[#A1A8A3]" />
                                    )}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-sm font-medium text-[#F3F4F1] truncate">
                                      {prod.name}
                                    </p>
                                    <p className="text-[11px] text-[#A1A8A3]">
                                      {prod.active ? 'Activo' : 'Inactivo'}
                                    </p>
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {validMoveTargets.length === 0 ? (
                            <div className="rounded-xl border border-red-500/25 bg-red-500/10 px-3.5 py-3 text-xs text-red-100 leading-relaxed">
                              No hay otra categoría disponible para mover estos
                              productos. Creá una nueva categoría primero.
                            </div>
                          ) : (
                            <div className="rounded-2xl border border-white/10 bg-white/4 p-3.5 space-y-3">
                              <div className="space-y-1.5 min-w-0">
                                <span className="block text-xs font-semibold text-[#C3CBC5]">
                                  Categoría destino
                                </span>
                                <button
                                  type="button"
                                  disabled={movingProducts}
                                  onClick={() => setMovePickerOpen(true)}
                                  aria-haspopup="dialog"
                                  aria-expanded={movePickerOpen}
                                  className="w-full min-w-0 h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 hover:border-white/28 text-xs font-medium text-[#F3F4F1] flex items-center justify-between gap-2 text-left disabled:opacity-50"
                                >
                                  <span className="truncate">
                                    {selectedMoveLabel || 'Seleccionar categoría'}
                                  </span>
                                  <ChevronDown className="w-4 h-4 text-[#A1A8A3] shrink-0" />
                                </button>
                              </div>

                              <button
                                type="button"
                                disabled={movingProducts || !effectiveMoveTargetId}
                                onClick={() =>
                                  void handleMoveBlockedProducts(
                                    deleteCat,
                                    effectiveMoveTargetId
                                  )
                                }
                                className="w-full h-11 px-4 rounded-xl bg-[#F3F4F1] text-[#0B0D0C] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-50"
                              >
                                {movingProducts ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                  <ArrowRight className="w-4 h-4" />
                                )}
                                <span className="truncate">
                                  {movingProducts
                                    ? 'Moviendo productos...'
                                    : blockers.products.length === 1
                                      ? 'Mover 1 producto'
                                      : `Mover ${blockers.products.length} productos`}
                                </span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </BottomSheet>

            <OptionPickerSheet
              open={Boolean(deleteCat) && movePickerOpen}
              onClose={() => setMovePickerOpen(false)}
              title="Elegir categoría destino"
              variant="dark"
              zIndexClass="z-[85]"
              disableBackdropBlur
              selectedValue={effectiveMoveTargetId}
              onSelect={(val) => setMoveTargetCategoryId(val)}
              emptyText="No hay otras categorías disponibles."
              options={validMoveTargets.map((target) => ({
                value: target.id,
                label:
                  getCategoryDisplayInfo(target.id, categoryMap).fullLabel ||
                  target.name,
                subtitle: `/${target.slug}`,
              }))}
            />
          </>
        );
      })()}
    </div>
  );
}
