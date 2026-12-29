import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Store,
  Trash2,
  Truck,
} from 'lucide-react';
import { BottomSheet } from '../BottomSheet';
import { FIELD_LIMITS, formatARS } from '../../lib/format';
import { isValidGoogleMapsUrl } from '../../lib/googleMaps';
import { sanitizeIntegerInput } from '../../lib/numericInput';
import { SHIPPING_MAX_PRICE } from '../../lib/shippingRates';
import {
  createShippingZoneAdmin,
  deleteShippingZoneAdmin,
  getAllShippingZonesAdmin,
  getPublicSettings,
  saveSellerPickupAdmin,
  updateShippingZoneAdmin,
} from '../../services/storeService';
import type { SellerPickup, ShippingZone } from '../../types/store';

interface ShippingTabProps {
  onNotify: (message: string, tone?: 'ok' | 'error') => void;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    try {
      const parsed = JSON.parse(error.message) as { error?: unknown; code?: unknown };
      if (typeof parsed.error === 'string' && parsed.error) return parsed.error;
      if (typeof parsed.code === 'string' && parsed.code) return `${fallback} (${parsed.code})`;
    } catch {
      return error.message;
    }
  }
  return fallback;
}

function normalizeZoneKey(name: string): string {
  return name.trim().toLocaleLowerCase('es-AR');
}

export function ShippingTab({ onNotify }: ShippingTabProps) {
  const [zones, setZones] = useState<ShippingZone[]>([]);
  const [zonesLoading, setZonesLoading] = useState(true);
  const [zonesError, setZonesError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingZone, setEditingZone] = useState<ShippingZone | null>(null);
  const [zoneName, setZoneName] = useState('');
  const [zoneCostText, setZoneCostText] = useState('');
  const [zoneActive, setZoneActive] = useState(true);
  const [zoneFormError, setZoneFormError] = useState<string | null>(null);
  const [savingZone, setSavingZone] = useState(false);
  const [initialZoneSnapshot, setInitialZoneSnapshot] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyZoneId, setBusyZoneId] = useState<string | null>(null);

  const [pickupLoading, setPickupLoading] = useState(true);
  const [pickupLoadError, setPickupLoadError] = useState<string | null>(null);
  const [pickupEnabled, setPickupEnabled] = useState(false);
  const [pickupAddress, setPickupAddress] = useState('');
  const [pickupMapsUrl, setPickupMapsUrl] = useState('');
  const [pickupError, setPickupError] = useState<string | null>(null);
  const [savingPickup, setSavingPickup] = useState(false);

  const zoneFormId = 'shipping-zone-editor-form';

  const loadZones = useCallback(async () => {
    setZonesLoading(true);
    setZonesError(null);
    try {
      const data = await getAllShippingZonesAdmin();
      setZones(data);
    } catch (error) {
      setZonesError(getErrorMessage(error, 'No se pudieron cargar las zonas de envío.'));
    } finally {
      setZonesLoading(false);
    }
  }, []);

  const loadPickup = useCallback(async () => {
    setPickupLoading(true);
    setPickupLoadError(null);
    try {
      const settings = await getPublicSettings();
      const pickup: SellerPickup = settings.sellerPickup ?? {
        enabled: false,
        address: '',
        mapsUrl: '',
      };
      setPickupEnabled(Boolean(pickup.enabled));
      setPickupAddress(pickup.address ?? '');
      setPickupMapsUrl(pickup.mapsUrl ?? '');
    } catch (error) {
      setPickupLoadError(
        getErrorMessage(error, 'No se pudo cargar la configuración del punto de retiro.')
      );
    } finally {
      setPickupLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadZones();
    void loadPickup();
  }, [loadZones, loadPickup]);

  const currentZoneSnapshot = useMemo(
    () =>
      JSON.stringify({
        name: zoneName,
        costText: zoneCostText,
        active: zoneActive,
      }),
    [zoneActive, zoneCostText, zoneName]
  );

  const isZoneFormDirty = Boolean(
    formOpen && initialZoneSnapshot && currentZoneSnapshot !== initialZoneSnapshot
  );

  const handleOpenCreateZone = () => {
    setEditingZone(null);
    setZoneName('');
    setZoneCostText('');
    setZoneActive(true);
    setZoneFormError(null);
    setInitialZoneSnapshot(JSON.stringify({ name: '', costText: '', active: true }));
    setFormOpen(true);
  };

  const handleOpenEditZone = (zone: ShippingZone) => {
    const costStr = String(zone.cost);
    setEditingZone(zone);
    setZoneName(zone.name);
    setZoneCostText(costStr);
    setZoneActive(zone.active);
    setZoneFormError(null);
    setInitialZoneSnapshot(
      JSON.stringify({
        name: zone.name,
        costText: costStr,
        active: zone.active,
      })
    );
    setFormOpen(true);
  };

  const handleSubmitZone = async (e: React.FormEvent) => {
    e.preventDefault();
    setZoneFormError(null);

    const cleanName = zoneName.trim();
    if (!cleanName) {
      const msg = 'Ingresá el nombre del pueblo o ciudad de Misiones.';
      setZoneFormError(msg);
      onNotify(msg, 'error');
      return;
    }
    if (cleanName.length > FIELD_LIMITS.shippingZoneName) {
      const msg = `El nombre no puede superar ${FIELD_LIMITS.shippingZoneName} caracteres.`;
      setZoneFormError(msg);
      onNotify(msg, 'error');
      return;
    }

    const normalizedCandidate = normalizeZoneKey(cleanName);
    const duplicate = zones.find(
      (z) => z.id !== editingZone?.id && normalizeZoneKey(z.name) === normalizedCandidate
    );
    if (duplicate) {
      const msg = `Ya existe una zona llamada "${duplicate.name}".`;
      setZoneFormError(msg);
      onNotify(msg, 'error');
      return;
    }

    const cleanCostDigits = zoneCostText.trim();
    if (cleanCostDigits === '' || !/^\d+$/.test(cleanCostDigits)) {
      const msg = 'Ingresá un costo de envío entero válido (podés usar 0 para envío sin cargo).';
      setZoneFormError(msg);
      onNotify(msg, 'error');
      return;
    }
    const parsedCost = Number(cleanCostDigits);
    if (
      !Number.isSafeInteger(parsedCost) ||
      parsedCost < 0 ||
      parsedCost > SHIPPING_MAX_PRICE
    ) {
      const msg = `El costo de envío debe ser un número entero entre 0 y ${formatARS(SHIPPING_MAX_PRICE)}.`;
      setZoneFormError(msg);
      onNotify(msg, 'error');
      return;
    }

    setSavingZone(true);
    try {
      const payload = {
        name: cleanName,
        cost: parsedCost,
        active: zoneActive,
      };
      if (editingZone) {
        await updateShippingZoneAdmin(editingZone.id, payload);
      } else {
        await createShippingZoneAdmin(payload);
      }
      setFormOpen(false);
      await loadZones();
      onNotify(editingZone ? 'Zona actualizada' : 'Zona creada');
    } catch (error) {
      const msg = getErrorMessage(error, 'No se pudo guardar la zona de envío.');
      setZoneFormError(msg);
      onNotify(msg, 'error');
    } finally {
      setSavingZone(false);
    }
  };

  const handleToggleZoneActive = async (zone: ShippingZone) => {
    setBusyZoneId(zone.id);
    try {
      await updateShippingZoneAdmin(zone.id, {
        name: zone.name,
        cost: zone.cost,
        active: !zone.active,
      });
      await loadZones();
      onNotify(zone.active ? 'Zona desactivada' : 'Zona activada');
    } catch (error) {
      onNotify(getErrorMessage(error, 'No se pudo actualizar la zona.'), 'error');
    } finally {
      setBusyZoneId(null);
    }
  };

  const handleDeleteZone = async (zoneId: string) => {
    setBusyZoneId(zoneId);
    try {
      await deleteShippingZoneAdmin(zoneId);
      if (editingZone?.id === zoneId) {
        setFormOpen(false);
      }
      setConfirmDeleteId(null);
      await loadZones();
      onNotify('Zona eliminada');
    } catch (error) {
      onNotify(getErrorMessage(error, 'No se pudo eliminar la zona.'), 'error');
    } finally {
      setBusyZoneId(null);
    }
  };

  const cleanPickupMapsUrl = pickupMapsUrl.trim();
  const hasValidMapsPreview =
    cleanPickupMapsUrl.length > 0 && isValidGoogleMapsUrl(cleanPickupMapsUrl);

  const handleSavePickup = async (e: React.FormEvent) => {
    e.preventDefault();
    setPickupError(null);

    const cleanAddress = pickupAddress.trim();
    const cleanUrl = pickupMapsUrl.trim();

    if (pickupEnabled) {
      if (!cleanAddress) {
        const msg = 'Ingresá la dirección del punto de retiro para habilitar esta opción.';
        setPickupError(msg);
        onNotify(msg, 'error');
        return;
      }
      if (!cleanUrl || !isValidGoogleMapsUrl(cleanUrl)) {
        const msg =
          'Ingresá un enlace válido de Google Maps (https) para habilitar el retiro.';
        setPickupError(msg);
        onNotify(msg, 'error');
        return;
      }
    } else if (cleanUrl && !isValidGoogleMapsUrl(cleanUrl)) {
      const msg =
        'El enlace de Google Maps debe ser una URL válida de Google Maps (https).';
      setPickupError(msg);
      onNotify(msg, 'error');
      return;
    }

    setSavingPickup(true);
    try {
      await saveSellerPickupAdmin({
        enabled: pickupEnabled,
        address: cleanAddress,
        mapsUrl: cleanUrl,
      });
      setPickupAddress(cleanAddress);
      setPickupMapsUrl(cleanUrl);
      onNotify('Punto de retiro guardado');
    } catch (error) {
      const msg = getErrorMessage(
        error,
        'No se pudo guardar la configuración del punto de retiro.'
      );
      setPickupError(msg);
      onNotify(msg, 'error');
    } finally {
      setSavingPickup(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-white/10 bg-[#131614] px-5 py-3.5 flex items-start gap-3">
        <Truck className="w-4 h-4 text-[#A1A8A3] mt-0.5 shrink-0" />
        <p className="text-xs text-[#C3CBC5] leading-relaxed">
          Correo Argentino y Andreani se activan o desactivan en la pestaña{' '}
          <span className="font-semibold text-[#F3F4F1]">Ajustes</span>. Acá gestionás las
          zonas de envío propias en Misiones y el punto de retiro del vendedor.
        </p>
      </div>

      {/* Zonas de envío (Misiones) */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="text-base font-bold text-[#F3F4F1] inline-flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#A1A8A3]" />
              <span>Zonas de envío (Misiones)</span>
            </h2>
            <p className="text-xs text-[#A1A8A3]">
              Definí el costo fijo por pedido para cada pueblo o ciudad. Editar o eliminar una
              zona no modifica pedidos existentes.
            </p>
          </div>
          <button
            type="button"
            onClick={handleOpenCreateZone}
            className="h-11 px-4 rounded-xl bg-[#F3F4F1] text-[#0B0D0C] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Nueva zona</span>
          </button>
        </div>

        {zonesError && (
          <div
            role="alert"
            className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-red-200"
          >
            <span>{zonesError}</span>
            <button
              type="button"
              onClick={() => void loadZones()}
              className="px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 font-semibold"
            >
              Reintentar
            </button>
          </div>
        )}

        {zonesLoading ? (
          <div className="rounded-2xl border border-white/8 bg-[#131614] py-14 px-6 flex items-center justify-center gap-2 text-xs text-[#A1A8A3]">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Cargando zonas de envío...</span>
          </div>
        ) : zones.length === 0 ? (
          <div className="rounded-2xl border border-white/8 bg-[#131614] py-14 px-6 text-center space-y-2">
            <MapPin className="w-7 h-7 mx-auto text-[#A1A8A3]/70" />
            <p className="text-sm text-[#A1A8A3]">
              Todavía no creaste zonas de envío en Misiones.
            </p>
          </div>
        ) : (
          <div className="rounded-2xl border border-white/10 bg-[#131614] overflow-hidden divide-y divide-white/8">
            {zones.map((zone) => {
              const isConfirming = confirmDeleteId === zone.id;
              const isBusy = busyZoneId === zone.id;

              return (
                <div
                  key={zone.id}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#F3F4F1] truncate">
                        {zone.name}
                      </span>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                          zone.active
                            ? 'border-emerald-400/30 bg-emerald-400/12 text-emerald-200'
                            : 'border-white/12 bg-white/5 text-[#A1A8A3]'
                        }`}
                      >
                        {zone.active ? 'Activa' : 'Inactiva'}
                      </span>
                    </div>
                    <p className="text-xs text-[#A1A8A3] tabular-nums">
                      Costo por pedido:{' '}
                      <span className="text-[#D5E0D7] font-semibold">
                        {formatARS(zone.cost)}
                      </span>
                      {zone.cost === 0 && (
                        <span className="ml-1.5 text-emerald-300 font-medium">
                          (Sin cargo)
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleZoneActive(zone)}
                      title={zone.active ? 'Desactivar zona' : 'Activar zona'}
                      aria-label={
                        zone.active ? `Desactivar ${zone.name}` : `Activar ${zone.name}`
                      }
                      className="w-9 h-9 rounded-full border border-white/10 bg-white/4 flex items-center justify-center text-[#C3CBC5] hover:text-[#F3F4F1] hover:bg-white/10 disabled:opacity-40"
                    >
                      {zone.active ? (
                        <Eye className="w-4 h-4" />
                      ) : (
                        <EyeOff className="w-4 h-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenEditZone(zone)}
                      title="Editar"
                      aria-label={`Editar ${zone.name}`}
                      className="w-9 h-9 rounded-full border border-white/10 bg-white/4 flex items-center justify-center text-[#C3CBC5] hover:text-[#F3F4F1] hover:bg-white/10"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>

                    {isConfirming ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteZone(zone.id)}
                          className="px-3 h-9 rounded-full bg-red-500/20 text-red-200 text-xs font-semibold hover:bg-red-500/30 disabled:opacity-40"
                        >
                          Confirmar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2.5 h-9 rounded-full text-xs text-[#A1A8A3] hover:text-[#F3F4F1]"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(zone.id)}
                        title="Eliminar"
                        aria-label={`Eliminar ${zone.name}`}
                        className="w-9 h-9 rounded-full border border-white/10 bg-white/4 flex items-center justify-center text-red-300 hover:bg-red-500/15"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Retiro en punto del vendedor */}
      <form
        onSubmit={handleSavePickup}
        className="max-w-2xl rounded-2xl border border-white/10 bg-[#131614] p-5 sm:p-6 space-y-5"
      >
        <div className="space-y-0.5">
          <h2 className="text-base font-bold text-[#F3F4F1] inline-flex items-center gap-2">
            <Store className="w-4 h-4 text-[#A1A8A3]" />
            <span>Retiro en punto del vendedor</span>
          </h2>
          <p className="text-xs text-[#A1A8A3]">
            Permití que los clientes retiren su pedido sin costo en la dirección que
            indiques.
          </p>
        </div>

        {pickupLoadError && (
          <div
            role="alert"
            className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-red-200"
          >
            <span>{pickupLoadError}</span>
            <button
              type="button"
              onClick={() => void loadPickup()}
              className="px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 font-semibold"
            >
              Reintentar
            </button>
          </div>
        )}

        {pickupLoading ? (
          <div className="py-6 flex items-center gap-2 text-xs text-[#A1A8A3]">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Cargando punto de retiro...</span>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl border border-white/10 bg-[#0B0D0C] px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#F3F4F1]">Habilitar retiro</p>
                <p className="text-xs text-[#A1A8A3]">
                  {pickupEnabled
                    ? 'Visible como opción de entrega en el carrito'
                    : 'Oculto en el carrito'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={pickupEnabled}
                aria-label="Habilitar retiro en punto del vendedor"
                onClick={() => {
                  setPickupEnabled((prev) => !prev);
                  setPickupError(null);
                }}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                  pickupEnabled
                    ? 'bg-emerald-500 border-emerald-400'
                    : 'bg-white/10 border-white/15'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    pickupEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-[#C3CBC5]">Dirección</span>
              <input
                type="text"
                maxLength={200}
                value={pickupAddress}
                onChange={(e) => {
                  setPickupAddress(e.target.value);
                  setPickupError(null);
                }}
                placeholder="Ej. Av. Mitre 1234, Posadas, Misiones"
                className="w-full h-11 px-4 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1] placeholder:text-[#A1A8A3]/60"
              />
            </label>

            <div className="space-y-1.5">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-[#C3CBC5]">
                  Link de Google Maps
                </span>
                <input
                  type="url"
                  maxLength={1000}
                  value={pickupMapsUrl}
                  onChange={(e) => {
                    setPickupMapsUrl(e.target.value);
                    setPickupError(null);
                  }}
                  placeholder="https://maps.app.goo.gl/..."
                  className="w-full h-11 px-4 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1] placeholder:text-[#A1A8A3]/60"
                />
              </label>

              {hasValidMapsPreview ? (
                <a
                  href={cleanPickupMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D5E0D7] hover:underline pt-0.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Ver en Google Maps</span>
                </a>
              ) : (
                cleanPickupMapsUrl.length > 0 && (
                  <p className="text-[11px] text-amber-200/90">
                    Ingresá un enlace válido de Google Maps (https).
                  </p>
                )
              )}
            </div>

            {pickupError && (
              <p
                role="alert"
                className="rounded-xl border border-red-400/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200"
              >
                {pickupError}
              </p>
            )}

            <div className="pt-1">
              <button
                type="submit"
                disabled={savingPickup}
                className="px-6 py-2.5 rounded-full bg-[#F3F4F1] text-[#0B0D0C] text-xs font-semibold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-2"
              >
                {savingPickup && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Guardar retiro</span>
              </button>
            </div>
          </div>
        )}
      </form>

      {/* BottomSheet crear/editar zona */}
      <BottomSheet
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingZone ? 'Editar zona de envío' : 'Nueva zona de envío'}
        variant="dark"
        zIndexClass="z-[70]"
        maxWidthClass="sm:max-w-lg"
        maxHeightClass="max-h-[90dvh]"
        bodyClassName="px-5 pt-4 pb-6 space-y-5"
        confirmClose={isZoneFormDirty}
        footer={
          <div className="px-5 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-white/10 bg-[#131614]">
            <button
              type="submit"
              form={zoneFormId}
              disabled={savingZone}
              className="w-full h-11 rounded-xl bg-[#F3F4F1] text-[#0B0D0C] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-50"
            >
              {savingZone ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : editingZone ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              <span>{editingZone ? 'Guardar cambios' : 'Crear zona'}</span>
            </button>
          </div>
        }
      >
        <form id={zoneFormId} onSubmit={handleSubmitZone} className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-[#C3CBC5]">Pueblo / ciudad</span>
            <input
              type="text"
              required
              maxLength={FIELD_LIMITS.shippingZoneName}
              value={zoneName}
              onChange={(e) => {
                setZoneName(e.target.value);
                setZoneFormError(null);
              }}
              placeholder="Ej. Posadas"
              className="w-full h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1] placeholder:text-[#A1A8A3]/60"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-[#C3CBC5]">
              Costo de envío (ARS)
            </span>
            <div className="relative flex items-center">
              <span
                aria-hidden="true"
                className="pointer-events-none select-none absolute left-3.5 text-sm text-[#A1A8A3] tabular-nums"
              >
                $
              </span>
              <input
                type="text"
                inputMode="numeric"
                required
                value={zoneCostText}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  const clean = sanitizeIntegerInput(e.target.value);
                  setZoneCostText(clean);
                  setZoneFormError(null);
                }}
                placeholder="0"
                className="w-full h-11 pl-7 pr-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm tabular-nums text-[#F3F4F1] placeholder:text-[#A1A8A3]/60"
              />
            </div>
            <span className="block text-[11px] text-[#A1A8A3]">
              Entero entre 0 y {formatARS(SHIPPING_MAX_PRICE)}. Usá 0 para envío sin cargo.
            </span>
          </label>

          <label className="flex items-start gap-2.5 text-xs text-[#C3CBC5] cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={zoneActive}
              onChange={(e) => setZoneActive(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#D5E0D7] shrink-0"
            />
            <span className="space-y-0.5">
              <span className="block font-medium text-[#F3F4F1]">Activa</span>
              <span className="block text-[11px] text-[#A1A8A3]">
                Las zonas inactivas quedan ocultas en el carrito.
              </span>
            </span>
          </label>

          {zoneFormError && (
            <p
              role="alert"
              className="rounded-xl border border-red-400/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200"
            >
              {zoneFormError}
            </p>
          )}
        </form>
      </BottomSheet>
    </div>
  );
}
